import prisma from "../lib/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { StaffManagementPayload } from "../lib/phase1-validation.js";
import { ACTIVE_APPOINTMENT_STATUSES } from "../lib/appointment-status.js";
import { bookedDurationMinutes } from "../lib/booking-snapshot.js";
import { lockProviderSchedule, ScheduleError } from "./schedule.service.js";

type Tx = Prisma.TransactionClient;
const txOptions = { isolationLevel: "Serializable", maxWait: 15_000, timeout: 20_000 } as const;
const staffSelect = {
  id: true, title: true, active: true, inheritsBusinessHours: true,
  user: { select: { firstName: true, lastName: true, email: true, phone: true } },
  services: { orderBy: { serviceId: "asc" }, select: {
    service: { select: { id: true, name: true, active: true } },
  } },
} satisfies Prisma.BusinessStaffSelect;

function staffDetails(staff: Prisma.BusinessStaffGetPayload<{ select: typeof staffSelect }>) {
  return {
    id: staff.id, name: `${staff.user.firstName} ${staff.user.lastName ?? ""}`.trim(),
    email: staff.user.email, phone: staff.user.phone, title: staff.title, role: staff.title ?? "Staff",
    active: staff.active, status: staff.active ? "Active" : "Inactive",
    inheritsBusinessSchedule: staff.inheritsBusinessHours,
    assignedServiceIds: staff.services.map(row => row.service.id),
    assignedServices: staff.services.map(row => row.service.name),
    services: staff.services.map(row => row.service),
  };
}

async function ownedBusiness(tx: Tx, userId: string) {
  const business = await tx.business.findUnique({ where: { ownerUserId: userId }, select: { id: true } });
  if (!business) throw new ScheduleError("Business profile not found", 404);
  await lockProviderSchedule(tx, { kind: "business", id: business.id });
  return business;
}

async function ownedStaff(tx: Tx, businessId: string, staffId: string) {
  const staff = await tx.businessStaff.findFirst({ where: { id: staffId, businessId }, select: staffSelect });
  if (!staff) throw new ScheduleError("Staff member not found", 404);
  return staff;
}

/** Removed qualification/activity must not strand upcoming or ongoing visits. */
async function protectStaffAppointments(tx: Tx, businessId: string, where: Prisma.AppointmentWhereInput) {
  const now = new Date();
  const appointments = await tx.appointment.findMany({
    where: { ...where, businessId, status: { in: ACTIVE_APPOINTMENT_STATUSES } },
    orderBy: [{ scheduledStart: "asc" }, { id: "asc" }],
    include: { service: { select: { durationMinutes: true } } },
  });
  const conflicts = appointments.map(appointment => ({
    id: appointment.id, startsAt: appointment.scheduledStart,
    endsAt: new Date(+appointment.scheduledStart + bookedDurationMinutes(appointment) * 60_000),
    staffId: appointment.staffId,
  })).filter(appointment => appointment.endsAt > now);
  if (conflicts.length) throw new ScheduleError(
    "This change affects upcoming or ongoing appointments. Move or cancel them first.", 409, conflicts.slice(0, 20),
  );
}

export async function assertBusinessStaffIds(tx: Tx, businessId: string, staffIds: string[]) {
  if (staffIds.length && await tx.businessStaff.count({ where: { businessId, id: { in: staffIds } } }) !== staffIds.length) {
    throw new ScheduleError("One or more selected staff do not belong to this business", 400);
  }
}

/** Caller holds the business scheduling lock in a Serializable transaction. */
export async function replaceServiceStaff(tx: Tx, businessId: string, serviceId: string, staffIds: string[]) {
  await assertBusinessStaffIds(tx, businessId, staffIds);
  const previous = await tx.staffService.findMany({ where: { serviceId }, select: { staffId: true } });
  const removed = previous.filter(row => !staffIds.includes(row.staffId)).map(row => row.staffId);
  if (removed.length) await protectStaffAppointments(tx, businessId, { serviceId, staffId: { in: removed } });
  await tx.staffService.deleteMany({ where: { serviceId } });
  if (staffIds.length) await tx.staffService.createMany({ data: staffIds.map(staffId => ({ staffId, serviceId })) });
}

export async function readBusinessStaff(userId: string, staffId: string) {
  const staff = await prisma.businessStaff.findFirst({
    where: { id: staffId, business: { ownerUserId: userId } }, select: staffSelect,
  });
  if (!staff) throw new ScheduleError("Staff member not found", 404);
  return staffDetails(staff);
}

export async function updateBusinessStaff(userId: string, staffId: string, payload: StaffManagementPayload) {
  return prisma.$transaction(async tx => {
    const business = await ownedBusiness(tx, userId);
    const current = await ownedStaff(tx, business.id, staffId);
    if (payload.active === false && current.active) await protectStaffAppointments(tx, business.id, { staffId });
    const saved = await tx.businessStaff.update({ where: { id: current.id }, data: payload, select: staffSelect });
    return staffDetails(saved);
  }, txOptions);
}

export async function replaceStaffServices(userId: string, staffId: string, serviceIds: string[]) {
  return prisma.$transaction(async tx => {
    const business = await ownedBusiness(tx, userId);
    const current = await ownedStaff(tx, business.id, staffId);
    if (serviceIds.length && await tx.service.count({
      where: { businessId: business.id, id: { in: serviceIds } },
    }) !== serviceIds.length) throw new ScheduleError("One or more selected services do not belong to this business", 400);
    const previousIds = current.services.map(row => row.service.id);
    const removed = previousIds.filter(id => !serviceIds.includes(id));
    if (removed.length) await protectStaffAppointments(tx, business.id, { staffId, serviceId: { in: removed } });
    const affected = [...new Set([...previousIds, ...serviceIds])];
    const before = await tx.service.findMany({ where: { businessId: business.id, id: { in: affected } },
      select: { id: true, active: true, _count: { select: { staffAssignments: true } } } });
    await tx.staffService.deleteMany({ where: { staffId } });
    if (serviceIds.length) await tx.staffService.createMany({ data: serviceIds.map(serviceId => ({ staffId, serviceId })) });
    const after = await tx.service.findMany({ where: { businessId: business.id, id: { in: affected } },
      select: { id: true, _count: { select: { staffAssignments: true } } } });
    // Match the existing service editor: first assignment enables; last removal pauses.
    // A paused service that already had assignments stays paused.
    for (const service of before) {
      const count = after.find(row => row.id === service.id)!._count.staffAssignments;
      const active = count > 0 && (service.active || service._count.staffAssignments === 0);
      if (active !== service.active) await tx.service.update({ where: { id: service.id }, data: { active } });
    }
    return staffDetails(await ownedStaff(tx, business.id, staffId));
  }, txOptions);
}
