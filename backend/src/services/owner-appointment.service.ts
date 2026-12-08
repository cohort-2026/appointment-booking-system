import prisma from "../lib/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { OwnerMovePayload, OwnerMoveQuery } from "../lib/phase1-validation.js";
import { BOOKING_TIME_ZONE, bookingDate } from "../lib/time.js";
import { MIN_RECOVERY_MINUTES } from "../lib/booking-buffer.js";
import { bookedDurationMinutes, bookedPrice } from "../lib/booking-snapshot.js";
import { lockProviderSchedule } from "./schedule.service.js";
import {
  appointmentAvailabilitySnapshot, customerAppointmentInclude, ownerReschedulePolicy,
  saveAppointmentTransition, type CustomerAppointment,
} from "./appointment-lifecycle.service.js";
import {
  BookingError, isBookingWriteConflict, requireCustomerDailyCapacity, requireCustomerTimeAvailable,
  resolveBookingAvailability, restrictCustomerReplacementSlots,
} from "./booking.service.js";

export type AppointmentManager = { role: "OWNER" | "PROVIDER" | "STAFF"; userId: string };
const moveInclude = {
  ...customerAppointmentInclude,
  service: { select: { ...customerAppointmentInclude.service.select, businessId: true, soleProviderId: true } },
  staff: { select: { ...customerAppointmentInclude.staff.select, businessId: true, active: true } },
} satisfies Prisma.AppointmentInclude;

async function findManagedAppointment(db: Prisma.TransactionClient, manager: AppointmentManager, id: string) {
  const appointment = await db.appointment.findFirst({ where: { id, ...(manager.role === "OWNER"
    ? { business: { ownerUserId: manager.userId } } : manager.role === "STAFF"
      ? { staff: { userId: manager.userId } } : { soleProvider: { userId: manager.userId } }) }, include: moveInclude });
  if (!appointment) throw new BookingError("Appointment not found", 404);
  const validScope = manager.role !== "PROVIDER"
    ? Boolean(appointment.businessId) && !appointment.soleProviderId &&
      appointment.service.businessId === appointment.businessId && !appointment.service.soleProviderId &&
      (!appointment.staff || appointment.staff.businessId === appointment.businessId)
    : Boolean(appointment.soleProviderId) && !appointment.businessId && !appointment.staffId &&
      appointment.service.soleProviderId === appointment.soleProviderId && !appointment.service.businessId;
  if (!validScope) throw new BookingError("This appointment's provider assignments need reconciliation before moving it.", 422);
  if (manager.role === "STAFF" && !appointment.staff?.active) {
    throw new BookingError("Your staff account is inactive. Ask the business owner before moving appointments.", 422);
  }
  return appointment;
}

function requireOwnerMove(appointment: CustomerAppointment, now: Date) {
  const policy = ownerReschedulePolicy(appointment, now);
  if (policy.rescheduleBlockReason) throw new BookingError(policy.rescheduleBlockReason, 422);
}

export function ownerAppointmentSummary(appointment: CustomerAppointment, now = new Date(), includePrice = true) {
  return { id: appointment.id, startsAt: appointment.scheduledStart,
    endsAt: new Date(+appointment.scheduledStart + bookedDurationMinutes(appointment) * 60_000),
    status: appointment.status, serviceId: appointment.serviceId, serviceName: appointment.service.name,
    durationMinutes: bookedDurationMinutes(appointment),
    ...(includePrice ? { price: bookedPrice(appointment)?.toString() ?? null } : {}),
    bufferAfterMinutes: Math.max(appointment.bufferAfterMinutesAtBooking, MIN_RECOVERY_MINUTES),
    staffId: appointment.staffId, staffName: appointment.staff
      ? `${appointment.staff.user.firstName} ${appointment.staff.user.lastName ?? ""}`.trim() : null,
    customerName: appointment.customer.firstName, timeZone: BOOKING_TIME_ZONE,
    rescheduleCount: appointment.rescheduleCount, ...ownerReschedulePolicy(appointment, now) };
}

async function replacementAvailability(db: Prisma.TransactionClient, appointment: CustomerAppointment,
  date: string, now: Date, staffId?: string) {
  try {
    return await resolveBookingAvailability(db, {
      ...(appointment.soleProviderId ? { providerKind: "sole" as const, providerId: appointment.soleProviderId }
        : { providerKind: "business" as const, providerId: appointment.businessId!, ...(staffId ? { staffId } : {}) }),
      serviceId: appointment.serviceId, excludeAppointmentId: appointment.id,
      snapshot: appointmentAvailabilitySnapshot(appointment), date, now,
    });
  } catch (error) {
    if (error instanceof BookingError && error.status === 404) throw new BookingError("This provider or service is no longer available for moving the appointment.", 422);
    throw error;
  }
}

export async function getOwnerReplacementOptions(manager: AppointmentManager, id: string, query: OwnerMoveQuery) {
  return prisma.$transaction(async tx => {
    const appointment = await findManagedAppointment(tx, manager, id), now = new Date();
    requireOwnerMove(appointment, now);
    if (manager.role === "STAFF" && query.staffId !== undefined && query.staffId !== appointment.staffId) {
      throw new BookingError("Staff can view replacement times only for their own diary.", 403);
    }
    let availability = await replacementAvailability(tx, appointment, query.date, now,
      manager.role === "STAFF" ? appointment.staffId! : undefined);
    if (manager.role === "OWNER") {
      const selectedStaffId = query.staffId ?? (availability.staff.some(member => member.id === appointment.staffId)
        ? appointment.staffId! : undefined);
      if (selectedStaffId) availability = await replacementAvailability(tx, appointment, query.date, now, selectedStaffId);
    }
    const slots = availability.slots.filter(slot => !(slot.startsAt === appointment.scheduledStart.toISOString() &&
      availability.selectedStaffId === appointment.staffId));
    const constrained = await restrictCustomerReplacementSlots(tx, appointment.customerId, query.date,
      slots, availability.service.durationMinutes, appointment.id);
    return { timeZone: availability.timeZone, appointment: ownerAppointmentSummary(appointment, now, manager.role !== "STAFF"),
      staff: manager.role === "STAFF" ? availability.staff.filter(member => member.id === appointment.staffId) : availability.staff,
      selectedStaffId: availability.selectedStaffId, slots: constrained.slots,
      unavailableReason: availability.unavailableReason ?? constrained.unavailableReason ?? (manager.role === "OWNER" && !availability.selectedStaffId
        ? "Choose an active staff member assigned to this service." : null) };
  }, { isolationLevel: "RepeatableRead", maxWait: 15_000, timeout: 20_000 });
}

export async function moveOwnerAppointment(manager: AppointmentManager, id: string, move: OwnerMovePayload) {
  try {
    return await prisma.$transaction(async tx => {
      const appointment = await findManagedAppointment(tx, manager, id);
      await lockProviderSchedule(tx, appointment.soleProviderId
        ? { kind: "sole", id: appointment.soleProviderId } : { kind: "business", id: appointment.businessId! });
      const now = new Date(); requireOwnerMove(appointment, now);
      if (manager.role === "STAFF" && move.staffId !== undefined && move.staffId !== appointment.staffId) {
        throw new BookingError("Staff can move only their own assigned appointments.", 403);
      }
      if (appointment.rescheduleCount !== move.expectedRescheduleCount) {
        throw new BookingError("This appointment moved since you opened it. Refresh and review its current details.", 409);
      }
      const staffId = manager.role === "PROVIDER" ? null
        : manager.role === "OWNER" ? move.staffId ?? appointment.staffId : appointment.staffId;
      const previous = { previousStart: appointment.scheduledStart, previousStaffEmail: appointment.staff?.user.email ?? null };
      if (+move.startsAt === +appointment.scheduledStart && staffId === appointment.staffId) {
        return { appointment, changed: false, ...previous };
      }
      if (manager.role === "OWNER" && !staffId) throw new BookingError("Choose an active staff member assigned to this service.", 422);
      const availability = await replacementAvailability(tx, appointment, bookingDate(move.startsAt), now, staffId ?? undefined);
      if (availability.unavailableReason) throw new BookingError(availability.unavailableReason, 409);
      const slot = availability.slots.find(candidate => candidate.startsAt === move.startsAt.toISOString());
      if (slot?.status !== "AVAILABLE") throw new BookingError("That time is no longer available. Choose another slot.", 409);
      await requireCustomerDailyCapacity(tx, appointment.customerId, move.startsAt, 1, appointment.id);
      await requireCustomerTimeAvailable(tx, appointment.customerId, move.startsAt, availability.service.durationMinutes, appointment.id);
      const saved = await saveAppointmentTransition(tx, appointment, { type: "RESCHEDULED", startsAt: move.startsAt,
        endsAt: new Date(slot.endsAt), ...(staffId ? { staffId } : {}) }, now, manager);
      return { appointment: saved.appointment, changed: true, ...previous };
    }, { isolationLevel: "Serializable", maxWait: 15_000, timeout: 20_000 });
  } catch (error) {
    if (isBookingWriteConflict(error)) throw new BookingError("The appointment or schedule changed while saving. Refresh and try again.", 409);
    throw error;
  }
}
