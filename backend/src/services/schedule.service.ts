import prisma from "../lib/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { AvailabilityRulePayload, StaffAvailabilityPayload } from "../lib/phase1-validation.js";
import { ACTIVE_APPOINTMENT_STATUSES } from "../lib/appointment-status.js";
import { bookedDurationMinutes } from "../lib/booking-snapshot.js";
import { MIN_RECOVERY_MINUTES } from "../lib/booking-buffer.js";
import { BOOKING_TIME_ZONE, bookingWeekday } from "../lib/time.js";
import { appointmentFitsAvailability, intersectAvailabilityWindows, type AvailabilityWindow } from "./availability.service.js";

type Tx = Prisma.TransactionClient;
type Scope = { kind: "business" | "sole"; id: string };
type Conflict = { id: string; startsAt: Date; endsAt: Date | null; staffId: string | null; occupiedUntil?: Date };
export class ScheduleError extends Error {
  constructor(message: string, readonly status: number, readonly conflicts: Conflict[] = []) {
    super(message); this.name = "ScheduleError";
  }
}

/** Scheduling writes and booking/moves share this lock inside Serializable txs. */
export async function lockProviderSchedule(tx: Tx, scope: Scope): Promise<void> {
  if (scope.kind === "business") {
    await tx.$queryRaw`SELECT "id" FROM "Business" WHERE "id" = ${scope.id} FOR UPDATE`;
  } else {
    await tx.$queryRaw`SELECT "id" FROM "SoleProvider" WHERE "id" = ${scope.id} FOR UPDATE`;
  }
}

function supportedZone(zone: string) {
  if (zone !== BOOKING_TIME_ZONE) throw new ScheduleError("This provider's booking timezone is not supported yet", 422);
}
const hoursOrder = [{ dayOfWeek: "asc" }, { startTime: "asc" }, { id: "asc" }] as const;
const txOptions = { isolationLevel: "Serializable", maxWait: 15_000, timeout: 20_000 } as const;

async function protectAppointments(tx: Tx, where: Prisma.AppointmentWhereInput,
  hoursFor: (appointment: { staffId: string | null; scheduledStart: Date }) => AvailabilityWindow[]) {
  const appointments = await tx.appointment.findMany({
    where: { ...where, status: { in: ACTIVE_APPOINTMENT_STATUSES }, scheduledStart: { gte: new Date() } },
    orderBy: [{ scheduledStart: "asc" }, { id: "asc" }],
    include: { service: { select: { durationMinutes: true } } },
  });
  const conflicts = appointments.filter(appointment => !appointmentFitsAvailability(
    appointment.scheduledStart, bookedDurationMinutes(appointment),
    Math.max(appointment.bufferAfterMinutesAtBooking, MIN_RECOVERY_MINUTES), hoursFor(appointment),
  ));
  if (conflicts.length) throw new ScheduleError(
    "These hours would leave existing appointments outside the working schedule. Move or cancel them first.", 409,
    conflicts.slice(0, 20).map(a => ({ id: a.id, startsAt: a.scheduledStart, endsAt: a.scheduledEnd, staffId: a.staffId })),
  );
}

export async function replaceBusinessHours(userId: string, rules: AvailabilityRulePayload[]) {
  return prisma.$transaction(async tx => {
    const business = await tx.business.findUnique({ where: { ownerUserId: userId }, select: { id: true, timeZone: true } });
    if (!business) throw new ScheduleError("Business profile not found", 404);
    await lockProviderSchedule(tx, { kind: "business", id: business.id });
    supportedZone(business.timeZone);
    const members = await tx.businessStaff.findMany({ where: { businessId: business.id },
      select: { id: true, inheritsBusinessHours: true, availability: true } });
    const byId = new Map(members.map(member => [member.id, member]));
    await protectAppointments(tx, { businessId: business.id }, appointment => {
      const member = appointment.staffId ? byId.get(appointment.staffId) : null;
      return member ? intersectAvailabilityWindows(rules, member.availability,
        bookingWeekday(appointment.scheduledStart), member.inheritsBusinessHours) : [];
    });
    await tx.businessAvailability.deleteMany({ where: { businessId: business.id } });
    if (rules.length) await tx.businessAvailability.createMany({ data: rules.map(rule => ({ ...rule, businessId: business.id })) });
    return tx.businessAvailability.findMany({ where: { businessId: business.id }, orderBy: [...hoursOrder] });
  }, txOptions);
}

export async function replaceProviderHours(userId: string, rules: AvailabilityRulePayload[]) {
  return prisma.$transaction(async tx => {
    const provider = await tx.soleProvider.findUnique({ where: { userId }, select: { id: true, timeZone: true } });
    if (!provider) throw new ScheduleError("Sole provider profile not found", 404);
    await lockProviderSchedule(tx, { kind: "sole", id: provider.id });
    supportedZone(provider.timeZone);
    await protectAppointments(tx, { soleProviderId: provider.id }, () => rules);
    await tx.availability.deleteMany({ where: { soleProviderId: provider.id } });
    if (rules.length) await tx.availability.createMany({ data: rules.map(rule => ({ ...rule, soleProviderId: provider.id })) });
    return tx.availability.findMany({ where: { soleProviderId: provider.id }, orderBy: [...hoursOrder] });
  }, txOptions);
}

export async function readStaffHours(userId: string, ownerStaffId?: string) {
  const staff = await prisma.businessStaff.findFirst({
    where: ownerStaffId ? { id: ownerStaffId, business: { ownerUserId: userId } } : { userId },
    select: { inheritsBusinessHours: true, availability: { orderBy: [...hoursOrder] },
      business: { select: { availability: { orderBy: [...hoursOrder] } } } },
  });
  if (!staff) throw new ScheduleError("Staff member not found", 404);
  return { schedule: staff.availability, businessSchedule: staff.business.availability,
    inheritsBusinessSchedule: staff.inheritsBusinessHours };
}

/** ownerStaffId is only provided by the authenticated business-owner route. */
export async function replaceStaffHours(userId: string, payload: StaffAvailabilityPayload, ownerStaffId?: string) {
  return prisma.$transaction(async tx => {
    const staff = await tx.businessStaff.findFirst({
      where: ownerStaffId ? { id: ownerStaffId, business: { ownerUserId: userId } } : { userId },
      select: { id: true, businessId: true, business: { select: { timeZone: true, availability: true } } },
    });
    if (!staff) throw new ScheduleError("Staff member not found", 404);
    await lockProviderSchedule(tx, { kind: "business", id: staff.businessId });
    supportedZone(staff.business.timeZone);
    await protectAppointments(tx, { staffId: staff.id }, appointment => intersectAvailabilityWindows(
      staff.business.availability, payload.availability, bookingWeekday(appointment.scheduledStart), payload.inheritsBusinessHours,
    ));
    await tx.availability.deleteMany({ where: { staffId: staff.id } });
    if (payload.availability.length) await tx.availability.createMany({ data: payload.availability.map(rule => ({ ...rule, staffId: staff.id })) });
    await tx.businessStaff.update({ where: { id: staff.id }, data: { inheritsBusinessHours: payload.inheritsBusinessHours } });
    return { schedule: await tx.availability.findMany({ where: { staffId: staff.id }, orderBy: [...hoursOrder] }),
      businessSchedule: staff.business.availability, inheritsBusinessSchedule: payload.inheritsBusinessHours };
  }, txOptions);
}
