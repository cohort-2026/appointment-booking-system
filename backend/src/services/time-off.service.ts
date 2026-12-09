import prisma from "../lib/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { ScheduleRange, TimeOffPayload } from "../lib/phase1-validation.js";
import { ACTIVE_APPOINTMENT_STATUSES } from "../lib/appointment-status.js";
import { bookedDurationMinutes } from "../lib/booking-snapshot.js";
import { MIN_RECOVERY_MINUTES } from "../lib/booking-buffer.js";
import { BOOKING_TIME_ZONE } from "../lib/time.js";
import { intervalsOverlap } from "./availability.service.js";
import { lockProviderSchedule, ScheduleError } from "./schedule.service.js";

export type TimeOffTarget = { kind: "business" } | { kind: "sole" } | { kind: "staff"; staffId: string } | { kind: "own-staff" };
type Tx = Prisma.TransactionClient;
const recordSelect = { id: true, startsAt: true, endsAt: true, reason: true, createdAt: true } as const;
const txOptions = { isolationLevel: "Serializable", maxWait: 15_000, timeout: 20_000 } as const;

async function ownedScope(db: Tx, userId: string, target: TimeOffTarget) {
  if (target.kind === "own-staff") {
    const staff = await db.businessStaff.findUnique({ where: { userId }, select: {
      id: true, businessId: true, business: { select: { timeZone: true } },
    } });
    if (!staff) throw new ScheduleError("Staff profile not found", 404);
    if (staff.business.timeZone !== BOOKING_TIME_ZONE) throw new ScheduleError("This provider's booking timezone is not supported yet", 422);
    return { lock: { kind: "business" as const, id: staff.businessId },
      where: { staffId: staff.id }, timeZone: staff.business.timeZone };
  }
  if (target.kind === "sole") {
    const provider = await db.soleProvider.findUnique({ where: { userId }, select: { id: true, timeZone: true } });
    if (!provider) throw new ScheduleError("Sole provider profile not found", 404);
    if (provider.timeZone !== BOOKING_TIME_ZONE) throw new ScheduleError("This provider's booking timezone is not supported yet", 422);
    return { lock: { kind: "sole" as const, id: provider.id }, where: { soleProviderId: provider.id }, timeZone: provider.timeZone };
  }
  const business = await db.business.findUnique({ where: { ownerUserId: userId }, select: { id: true, timeZone: true } });
  if (!business) throw new ScheduleError("Business profile not found", 404);
  if (target.kind === "staff" && !await db.businessStaff.findFirst({
    where: { id: target.staffId, businessId: business.id }, select: { id: true },
  })) throw new ScheduleError("Staff member not found", 404);
  if (business.timeZone !== BOOKING_TIME_ZONE) throw new ScheduleError("This provider's booking timezone is not supported yet", 422);
  return { lock: { kind: "business" as const, id: business.id },
    where: target.kind === "staff" ? { staffId: target.staffId } : { businessId: business.id }, timeZone: business.timeZone };
}

export async function listTimeOff(userId: string, target: TimeOffTarget, range: ScheduleRange) {
  const scope = await ownedScope(prisma, userId, target);
  const timeOff = await prisma.timeOff.findMany({ where: { ...scope.where, startsAt: { lt: range.to }, endsAt: { gt: range.from } },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }], take: 501, select: recordSelect });
  if (timeOff.length > 500) throw new ScheduleError("Too many time-off records. Narrow the requested range.", 422);
  return { timeZone: scope.timeZone, timeOff };
}

export async function createTimeOff(userId: string, target: TimeOffTarget, payload: TimeOffPayload) {
  return prisma.$transaction(async tx => {
    const scope = await ownedScope(tx, userId, target);
    await lockProviderSchedule(tx, scope.lock);
    const overlap = await tx.timeOff.findFirst({ where: {
      ...scope.where, startsAt: { lt: payload.endsAt }, endsAt: { gt: payload.startsAt },
    }, select: { id: true } });
    if (overlap) throw new ScheduleError("Time off already overlaps this resource. Refresh and review the existing block.", 409);
    const appointments = await tx.appointment.findMany({ where: {
      ...scope.where, status: { in: ACTIVE_APPOINTMENT_STATUSES }, scheduledStart: { lt: payload.endsAt },
    }, orderBy: [{ scheduledStart: "asc" }, { id: "asc" }], include: { service: { select: { durationMinutes: true } } } });
    const now = new Date();
    const conflicts = appointments.map(appointment => {
      const endsAt = new Date(+appointment.scheduledStart + bookedDurationMinutes(appointment) * 60_000);
      return { id: appointment.id, startsAt: appointment.scheduledStart, endsAt, staffId: appointment.staffId,
        occupiedUntil: new Date(+endsAt + Math.max(appointment.bufferAfterMinutesAtBooking, MIN_RECOVERY_MINUTES) * 60_000) };
    }).filter(appointment => appointment.occupiedUntil > now && intervalsOverlap(payload,
      { startsAt: appointment.startsAt, endsAt: appointment.occupiedUntil }));
    if (conflicts.length) throw new ScheduleError(
      "Time off overlaps active appointments or their recovery. Move or cancel the affected appointments first.", 409, conflicts.slice(0, 20),
    );
    const timeOff = await tx.timeOff.create({ data: { ...scope.where, ...payload, createdByUserId: userId }, select: recordSelect });
    return { timeZone: scope.timeZone, timeOff };
  }, txOptions);
}

export async function deleteTimeOff(userId: string, target: TimeOffTarget, id: string) {
  return prisma.$transaction(async tx => {
    const scope = await ownedScope(tx, userId, target);
    await lockProviderSchedule(tx, scope.lock);
    const deleted = await tx.timeOff.deleteMany({ where: { id, ...scope.where } });
    if (deleted.count !== 1) throw new ScheduleError("Time off not found", 404);
  }, txOptions);
}
