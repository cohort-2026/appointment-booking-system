import prisma from "../lib/prisma.js";
import { Prisma } from "../generated/prisma/client.js";
import type { CalendarQuery, ScheduleRange } from "../lib/phase1-validation.js";
import { bookedDurationMinutes, bookedPrice } from "../lib/booking-snapshot.js";
import { MIN_RECOVERY_MINUTES } from "../lib/booking-buffer.js";
import { ACTIVE_APPOINTMENT_STATUSES } from "../lib/appointment-status.js";
import { bookingDate, DAY_MS, parseBookingDate } from "../lib/time.js";
import { allowedStaffStatuses, ownerReschedulePolicy } from "./appointment-lifecycle.service.js";
import { readEffectiveSchedule, type ScheduleResource } from "./effective-schedule.service.js";
import { ScheduleError } from "./schedule.service.js";

const MAX_RECORDS = 500;
const txOptions = { isolationLevel: "RepeatableRead", maxWait: 15_000, timeout: 20_000 } as const;
const appointmentSelect = {
  id: true, businessId: true, soleProviderId: true, staffId: true, customerId: true, serviceId: true,
  scheduledStart: true, scheduledEnd: true, priceAtBooking: true, bufferAfterMinutesAtBooking: true, status: true, rescheduleCount: true, customerNotes: true,
  customer: { select: { firstName: true, lastName: true } },
  service: { select: { name: true, durationMinutes: true, expectedPrice: true, businessId: true, soleProviderId: true } },
  staff: { select: { businessId: true, user: { select: { firstName: true, lastName: true } } } },
} satisfies Prisma.AppointmentSelect;
type CalendarAppointment = Prisma.AppointmentGetPayload<{ select: typeof appointmentSelect }>;
type Tx = Prisma.TransactionClient;

function appointmentSummary(appointment: CalendarAppointment, resource: ScheduleResource, now: Date, actor?: "OWNER" | "PROVIDER" | "STAFF") {
  const validScope = resource.kind === "business"
    ? appointment.businessId === resource.id && !appointment.soleProviderId &&
      appointment.service.businessId === resource.id && !appointment.service.soleProviderId &&
      (!appointment.staff || appointment.staff.businessId === resource.id)
    : appointment.soleProviderId === resource.id && !appointment.businessId && !appointment.staffId &&
      appointment.service.soleProviderId === resource.id && !appointment.service.businessId;
  if (!validScope) throw new ScheduleError("An appointment has inconsistent provider assignments. Reconcile it before loading this calendar.", 422);
  const durationMinutes = bookedDurationMinutes(appointment);
  if (!Number.isFinite(durationMinutes) || durationMinutes <= 0 || appointment.bufferAfterMinutesAtBooking < 0) {
    throw new ScheduleError("An appointment has an invalid saved interval. Reconcile it before loading this calendar.", 422);
  }
  const endsAt = new Date(+appointment.scheduledStart + durationMinutes * 60_000);
  const bufferAfterMinutes = Math.max(appointment.bufferAfterMinutesAtBooking, MIN_RECOVERY_MINUTES);
  const blocksAvailability = ACTIVE_APPOINTMENT_STATUSES.includes(appointment.status);
  const price = bookedPrice(appointment);
  return {
    id: appointment.id, startsAt: appointment.scheduledStart, date: appointment.scheduledStart, endsAt,
    occupiedUntil: new Date(+endsAt + (blocksAvailability ? bufferAfterMinutes * 60_000 : 0)),
    durationMinutes, bufferAfterMinutes, price: price?.toString() ?? null,
    serviceId: appointment.serviceId, serviceName: appointment.service.name, status: appointment.status, blocksAvailability,
    customerNotes: appointment.customerNotes,
    staffId: appointment.staffId, staffName: appointment.staff
      ? `${appointment.staff.user.firstName} ${appointment.staff.user.lastName ?? ""}`.trim() : null,
    customerId: appointment.customerId, customerName: `${appointment.customer.firstName} ${appointment.customer.lastName ?? ""}`.trim(),
    allowedStatuses: allowedStaffStatuses(appointment, actor ?? (resource.kind === "business" ? "OWNER" : "PROVIDER"), now),
    rescheduleCount: appointment.rescheduleCount, ...ownerReschedulePolicy(appointment, now),
  };
}

/** Compute overlap in PostgreSQL BEFORE limiting, including legacy ends and active recovery.
 * No arbitrary look-back and no fetching all provider history into application memory.
 */
async function rangeAppointments(tx: Tx, resource: ScheduleResource, range: ScheduleRange, now: Date, actor?: "STAFF") {
  const scope = resource.kind === "sole" ? Prisma.sql`a."soleProviderId" = ${resource.id}`
    : Prisma.sql`a."businessId" = ${resource.id}${resource.staffId ? Prisma.sql` AND a."staffId" = ${resource.staffId}` : Prisma.empty}`;
  const ids = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT a."id" FROM "Appointment" a JOIN "Service" s ON s."id" = a."serviceId"
    WHERE ${scope} AND a."scheduledStart" < ${range.to}
      AND COALESCE(a."scheduledEnd", a."scheduledStart" + s."durationMinutes" * INTERVAL '1 minute')
        + CASE WHEN a."status" IN ('CONFIRMED', 'RESCHEDULED')
          THEN GREATEST(a."bufferAfterMinutesAtBooking", ${MIN_RECOVERY_MINUTES}) ELSE 0 END * INTERVAL '1 minute' > ${range.from}
    ORDER BY a."scheduledStart", a."id" LIMIT 501`);
  if (ids.length > MAX_RECORDS) throw new ScheduleError("Too many appointments. Narrow the calendar range or select one staff member.", 422);
  const appointments = await tx.appointment.findMany({
    where: { id: { in: ids.map(row => row.id) }, ...(resource.kind === "sole"
      ? { soleProviderId: resource.id } : { businessId: resource.id, ...(resource.staffId ? { staffId: resource.staffId } : {}) }) },
    orderBy: [{ scheduledStart: "asc" }, { id: "asc" }], select: { ...appointmentSelect,
      customer: { select: { ...appointmentSelect.customer.select, privateClientNotes: {
        where: resource.kind === "business" ? { businessId: resource.id } : { soleProviderId: resource.id },
        orderBy: { createdAt: "desc" }, select: { body: true },
      } } },
    },
  });
  return appointments.map(appointment => ({ ...appointmentSummary(appointment, resource, now, actor),
    clientNotes: appointment.customer.privateClientNotes.map(note => note.body) }));
}

function calendarSchedule(schedule: Awaited<ReturnType<typeof readEffectiveSchedule>>, staffId: string | null) {
  return {
    workingIntervals: schedule.workingIntervals.map(interval => ({ ...interval, staffId })),
    effectiveIntervals: schedule.effectiveIntervals.map(interval => ({ ...interval, staffId })),
    timeOff: schedule.timeOff.map(block => ({ ...block, staffId: block.scope === "STAFF" ? staffId : null })),
  };
}

export async function readBusinessCalendar(userId: string, query: CalendarQuery) {
  return prisma.$transaction(async tx => {
    const now = new Date();
    const business = await tx.business.findUnique({ where: { ownerUserId: userId }, select: { id: true } });
    if (!business) throw new ScheduleError("Business profile not found", 404);
    const staff = await tx.businessStaff.findMany({ where: { businessId: business.id, ...(query.staffId ? { id: query.staffId } : {}) },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 101,
      select: { id: true, title: true, active: true, inheritsBusinessHours: true, user: { select: { firstName: true, lastName: true } } } });
    if (query.staffId && !staff.length) throw new ScheduleError("Staff member not found", 404);
    if (staff.length > 100) throw new ScheduleError("Too many staff for one calendar. Select one staff member.", 422);
    const resource = { kind: "business" as const, id: business.id, ...(query.staffId ? { staffId: query.staffId } : {}) };
    const base = await readEffectiveSchedule(tx, { kind: "business", id: business.id }, query);
    const workingIntervals: Array<{ startsAt: Date; endsAt: Date; staffId: string | null }> = [];
    const effectiveIntervals: typeof workingIntervals = [];
    const timeOff = new Map(calendarSchedule(base, null).timeOff.map(block => [block.id, block]));
    let availability = base.weeklyAvailability;
    for (const member of staff) {
      const schedule = await readEffectiveSchedule(tx, { kind: "business", id: business.id, staffId: member.id }, query);
      const mapped = calendarSchedule(schedule, member.id);
      workingIntervals.push(...mapped.workingIntervals); effectiveIntervals.push(...mapped.effectiveIntervals);
      for (const block of mapped.timeOff) timeOff.set(block.id, block);
      if (query.staffId) availability = schedule.weeklyAvailability;
    }
    if (timeOff.size > MAX_RECORDS) throw new ScheduleError("Too many time-off records. Narrow the calendar range or select one staff member.", 422);
    return { timeZone: base.timeZone, range: { from: query.from, to: query.to }, availability,
      staff: staff.map(member => ({ id: member.id, name: `${member.user.firstName} ${member.user.lastName ?? ""}`.trim(),
        title: member.title, active: member.active, inheritsBusinessSchedule: member.inheritsBusinessHours })),
      appointments: await rangeAppointments(tx, resource, query, now), workingIntervals, effectiveIntervals,
      timeOff: [...timeOff.values()].sort((a, b) => +a.startsAt - +b.startsAt || a.id.localeCompare(b.id)) };
  }, txOptions);
}

export async function readProviderCalendar(userId: string, range: ScheduleRange) {
  return prisma.$transaction(async tx => {
    const now = new Date();
    const provider = await tx.soleProvider.findUnique({ where: { userId }, select: { id: true } });
    if (!provider) throw new ScheduleError("Sole provider profile not found", 404);
    const resource = { kind: "sole" as const, id: provider.id };
    const schedule = await readEffectiveSchedule(tx, resource, range);
    return { timeZone: schedule.timeZone, range: { from: range.from, to: range.to },
      availability: schedule.weeklyAvailability, staff: [], appointments: await rangeAppointments(tx, resource, range, now),
      ...calendarSchedule(schedule, null) };
  }, txOptions);
}

/** Existing no-query weekly browser needs its complete active list; cap rather than silently truncate.
 * New clients use explicit range mode, which includes dated hours/time off and all statuses.
 */
export async function readLegacyStaffCalendar(userId: string, staffId: string) {
  return prisma.$transaction(async tx => {
    const staff = await tx.businessStaff.findFirst({ where: { id: staffId, business: { ownerUserId: userId } },
      select: { id: true, businessId: true } });
    if (!staff) throw new ScheduleError("Staff member not found", 404);
    const resource = { kind: "business" as const, id: staff.businessId, staffId };
    const now = new Date(), from = parseBookingDate(bookingDate(now))!;
    const schedule = await readEffectiveSchedule(tx, resource, { from, to: new Date(+from + DAY_MS) });
    const appointments = await tx.appointment.findMany({ where: {
      businessId: staff.businessId, staffId, status: { in: ACTIVE_APPOINTMENT_STATUSES },
    }, orderBy: [{ scheduledStart: "asc" }, { id: "asc" }], take: 501, select: appointmentSelect });
    if (appointments.length > MAX_RECORDS) throw new ScheduleError("Too many appointments. Request this staff calendar with from and to.", 422);
    return { availability: schedule.weeklyAvailability,
      appointments: appointments.map(appointment => appointmentSummary(appointment, resource, now)) };
  }, txOptions);
}

/** Staff identity comes exclusively from the authenticated session, never a query ID. */
export async function readOwnStaffCalendar(userId: string, range: ScheduleRange) {
  return prisma.$transaction(async tx => {
    const member = await tx.businessStaff.findUnique({ where: { userId }, select: {
      id: true, businessId: true, title: true, active: true, inheritsBusinessHours: true,
      user: { select: { firstName: true, lastName: true } },
    } });
    if (!member) throw new ScheduleError("Staff profile not found", 404);
    const resource = { kind: "business" as const, id: member.businessId, staffId: member.id };
    const schedule = await readEffectiveSchedule(tx, resource, range);
    const appointments = await rangeAppointments(tx, resource, range, new Date(), "STAFF");
    return { timeZone: schedule.timeZone, range: { from: range.from, to: range.to },
      availability: schedule.weeklyAvailability,
      staff: [{ id: member.id, name: `${member.user.firstName} ${member.user.lastName ?? ""}`.trim(),
        title: member.title, active: member.active, inheritsBusinessSchedule: member.inheritsBusinessHours }],
      appointments: appointments.map(({ price: _price, customerId: _customerId, ...appointment }) => ({ ...appointment,
        ...(!member.active ? { canReschedule: false, rescheduleBlockReason: "Your staff account is inactive." } : {}) })),
      ...calendarSchedule(schedule, member.id) };
  }, txOptions);
}
