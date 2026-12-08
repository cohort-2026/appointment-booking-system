import { appointmentCalendarUid } from "../lib/appointment-calendar.js";
import { customerChangePolicy } from "../services/appointment-lifecycle.service.js";
import {
  changeCustomerAppointment, customerAppointmentDetails, findCustomerAppointment, getReplacementOptions,
} from "../services/customer-appointment.service.js";
import { bookingDate, parseBookingDate, DAY_MS } from "../lib/time.js";
import { bookedDurationMinutes, bookedPrice } from "../lib/booking-snapshot.js";
import { MIN_RECOVERY_MINUTES } from "../lib/booking-buffer.js";
import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import prisma from "../lib/prisma.js";
import { BookingError, createBooking, createMultipleBookings, MAX_BOOKING_SLOTS } from "../services/booking.service.js";

import { notifyAppointmentCreated, notifyAppointmentChanged } from "../services/appointment-notification.service.js";

export const getCustomerDashboard = async (
  req: AuthenticatedRequest,
  res: Response,
) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const now = new Date();
    const startOfToday = parseBookingDate(bookingDate(now))!;
    const startOfTomorrow = new Date(startOfToday.getTime() + DAY_MS);

    const [stats, upcomingAppointments, upcomingCount] = await Promise.all([
      prisma.appointment.groupBy({
        by: ["status"],
        where: { customerId: req.user.userId },
        _count: { _all: true },
      }),
      prisma.appointment.findMany({
        where: {
          customerId: req.user.userId,
          scheduledStart: { gte: now },
          status: { in: ["CONFIRMED", "RESCHEDULED"] },
        },
        orderBy: { scheduledStart: "asc" },
        take: 5,
        include: {
          service: { select: { name: true, durationMinutes: true, expectedPrice: true } },
          soleProvider: { select: { displayName: true, cancellationCutoffHours: true } },
          business: { select: { name: true, cancellationCutoffHours: true } },
          staff: {
            select: {
              title: true,
              user: { select: { firstName: true, lastName: true } },
            },
          },
        },
      }),
      prisma.appointment.count({
        where: { customerId: req.user.userId, scheduledStart: { gte: now }, status: { in: ["CONFIRMED", "RESCHEDULED"] } },
      }),
    ]);

    const countByStatus = Object.fromEntries(
      stats.map((entry) => [entry.status, entry._count._all]),
    ) as Record<string, number>;

    return res.status(200).json({
      success: true,
      stats: {
        upcomingAppointments: upcomingCount,
        todayAppointments: await prisma.appointment.count({
          where: {
            customerId: req.user.userId,
            status: { not: "CANCELLED" }, scheduledStart: { gte: startOfToday, lt: startOfTomorrow },
          },
        }),
        completedAppointments: countByStatus.COMPLETED ?? 0,
        cancelledAppointments: countByStatus.CANCELLED ?? 0,
      },
      upcomingAppointments: upcomingAppointments.map((appointment) => ({
        id: appointment.id,
        time: appointment.scheduledStart,
        endsAt: appointment.scheduledEnd,
        providerId: appointment.soleProviderId ? `sole:${appointment.soleProviderId}` : appointment.businessId ? `business:${appointment.businessId}` : null,
        staffId: appointment.staffId,
        bufferAfterMinutes: Math.max(appointment.bufferAfterMinutesAtBooking, MIN_RECOVERY_MINUTES),
        calendarUid: appointmentCalendarUid(appointment.id),
        canReschedule: customerChangePolicy(appointment, now).canReschedule,
        service: appointment.service.name,
        providerName:
          appointment.soleProvider?.displayName ??
          appointment.business?.name ??
          "Provider",
        staffName: appointment.staff
          ? `${appointment.staff.user.firstName}${appointment.staff.user.lastName ? ` ${appointment.staff.user.lastName}` : ""}`
          : null,
        staffTitle: appointment.staff?.title ?? null,
        durationMinutes: bookedDurationMinutes(appointment),
        price: bookedPrice(appointment)?.toString() ?? null,
        status: appointment.status,
      })),
    });
  } catch (error) {
    console.error("Customer dashboard error:", error);
    return res.status(500).json({
      success: false,
      message: "Something went wrong while loading the dashboard",
    });
  }
};

export const getCustomerAppointments = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }

    const now = new Date();

    const [upcoming, past] = await Promise.all([
      prisma.appointment.findMany({
        where: {
          customerId: req.user.userId,
          scheduledStart: { gte: now },
          status: { in: ["CONFIRMED", "RESCHEDULED"] },
        },
        orderBy: { scheduledStart: "asc" },
        include: {
          service: { select: { name: true, durationMinutes: true, expectedPrice: true } },
          soleProvider: { select: { displayName: true } },
          business: { select: { name: true } },
          staff: { select: { title: true, user: { select: { firstName: true, lastName: true } } } },
        },
      }),
      prisma.appointment.findMany({
        where: {
          customerId: req.user.userId,
          OR: [{ scheduledStart: { lt: now } }, { status: { in: ["COMPLETED", "CANCELLED", "NO_SHOW"] } }],
        },
        orderBy: { scheduledStart: "desc" },
        take: 10,
        include: {
          service: { select: { name: true, durationMinutes: true, expectedPrice: true } },
          soleProvider: { select: { displayName: true } },
          business: { select: { name: true } },
          staff: { select: { title: true, user: { select: { firstName: true, lastName: true } } } },
        },
      }),
    ]);

    const format = (a: (typeof upcoming)[number]) => ({
      id: a.id,
      time: a.scheduledStart,
      endsAt: a.scheduledEnd,
      providerId: a.soleProviderId ? `sole:${a.soleProviderId}` : a.businessId ? `business:${a.businessId}` : null,
      staffId: a.staffId,
      bufferAfterMinutes: Math.max(a.bufferAfterMinutesAtBooking, MIN_RECOVERY_MINUTES),
      service: a.service.name,
      providerName: a.soleProvider?.displayName ?? a.business?.name ?? "Provider",
      staffName: a.staff
        ? `${a.staff.user.firstName}${a.staff.user.lastName ? ` ${a.staff.user.lastName}` : ""}`
        : null,
      staffTitle: a.staff?.title ?? null,
      durationMinutes: bookedDurationMinutes(a),
      price: bookedPrice(a)?.toString() ?? null,
      status: a.status,
    });

    return res.status(200).json({
      success: true,
      upcoming: upcoming.map(format),
      past: past.map(format),
    });
  } catch (error) {
    console.error("Customer appointments error:", error);
    return res.status(500).json({ success: false, message: "Something went wrong while loading your appointments" });
  }
};

export const createCustomerAppointment = async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body as Record<string, unknown>;
  const providerId = typeof body?.providerId === "string" ? body.providerId : "";
  const serviceId = typeof body?.serviceId === "string" ? body.serviceId : "";
  const multiple = Array.isArray(body?.startsAt);
  const startsAtValues: unknown[] = multiple ? body.startsAt as unknown[] : [body?.startsAt];
  const staffId = typeof body?.staffId === "string" ? body.staffId : undefined;
  const separator = providerId.indexOf(":");
  const providerKind = providerId.slice(0, separator);
  const id = providerId.slice(separator + 1);

  if (!id || (providerKind !== "sole" && providerKind !== "business") || !serviceId ||
      startsAtValues.length < 1 || startsAtValues.length > MAX_BOOKING_SLOTS ||
      startsAtValues.some(value => typeof value !== "string" || !value) ||
      (multiple && body.mode !== "separate" && body.mode !== "combined")) {
    return res.status(400).json({ success: false, message: "Provider, service, and appointment time are required" });
  }
  if ((providerKind === "business" && !staffId) || (providerKind === "sole" && staffId)) {
    return res.status(400).json({ success: false, message: "Choose a valid provider for this appointment" });
  }

  if (body.customerNotes !== undefined && body.customerNotes !== null &&
      (typeof body.customerNotes !== "string" || Array.from(body.customerNotes).length > 500)) {
    return res.status(400).json({ success: false, message: "Notes must be text of at most 500 characters" });
  }
  const customerNotes = typeof body.customerNotes === "string" ? body.customerNotes.trim() || null : null;
  const startsAt = startsAtValues.map(value => new Date(value as string));
  if (startsAt.some(value => !Number.isFinite(value.getTime()))) {
    return res.status(400).json({ success: false, message: "Choose a valid appointment time" });
  }
  if (startsAtValues.some(value => !/(Z|[+-]\d{2}:\d{2})$/i.test(value as string))) {
    return res.status(400).json({ success: false, message: "Appointment time must include a timezone offset" });
  }

  try {
    const input = { customerId: req.user!.userId, providerKind: providerKind as "sole" | "business",
      providerId: id, serviceId, customerNotes, ...(staffId ? { staffId } : {}) };
    const appointments = multiple
      ? await createMultipleBookings({ ...input, startsAt, mode: body.mode as "separate" | "combined" })
      : [await createBooking({ ...input, startsAt: startsAt[0]! })];

    await Promise.all(appointments.map(appointment => notifyAppointmentCreated(appointment)));

    const format = (appointment: (typeof appointments)[number]) => ({
        id: appointment.id,
        service: appointment.service.name,
        durationMinutes: bookedDurationMinutes(appointment),
        startsAt: appointment.scheduledStart,
        status: appointment.status,
    });
    return res.status(201).json({ success: true,
      ...(multiple ? { appointments: appointments.map(format) } : { appointment: format(appointments[0]!) }) });
  } catch (error) {
    if (error instanceof BookingError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    if (error && typeof error === "object" && "code" in error && error.code === "P2034") {
      return res.status(409).json({ success: false, message: "That time was just booked. Choose another slot." });
    }
    if (error && typeof error === "object" && "code" in error && error.code === "P2028") {
      return res.status(503).json({ success: false, message: "The booking service is busy. Please try again." });
    }
    console.error("Customer appointment creation error:", error);
    return res.status(500).json({ success: false, message: "Unable to create appointment" });
  }
};


function appointmentOwner(req: AuthenticatedRequest) {
  return { id: typeof req.params.id === "string" ? req.params.id : "", customerId: req.user!.userId };
}

function appointmentError(res: Response, error: unknown) {
  if (error instanceof BookingError) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  if (error && typeof error === "object" && "code" in error && error.code === "P2028") {
    return res.status(503).json({ success: false, message: "The booking service is busy. Please try again." });
  }
  console.error("Customer appointment request failed");
  return res.status(500).json({ success: false, message: "Unable to complete the appointment request" });
}

export const getCustomerAppointment = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const appointment = await findCustomerAppointment(appointmentOwner(req));
    const review = appointment.status === "COMPLETED"
      ? await prisma.review.findUnique({
        where: { appointmentId: appointment.id },
        select: { id: true, rating: true, comment: true, createdAt: true },
      })
      : null;
    return res.json({ success: true, appointment: customerAppointmentDetails(appointment, review) });
  } catch (error) {
    return appointmentError(res, error);
  }
};

export const getCustomerRescheduleOptions = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const options = await getReplacementOptions(appointmentOwner(req), typeof req.query.date === "string" ? req.query.date : "");
    return res.json({ success: true, ...options });
  } catch (error) {
    return appointmentError(res, error);
  }
};

export const cancelCustomerAppointment = async (req: AuthenticatedRequest, res: Response) => {
  const reason: unknown = req.body?.reason;
  if (reason !== undefined && (typeof reason !== "string" || Array.from(reason).length > 500)) {
    return res.status(400).json({ success: false, message: "The reason must be text of at most 500 characters" });
  }
  try {
    const { appointment, previousStart } = await changeCustomerAppointment(appointmentOwner(req), {
      action: "cancel", reason: typeof reason === "string" ? reason.trim() || null : null,
    });
    await notifyAppointmentChanged(appointment, "CANCELLED", previousStart);
    return res.json({ success: true, appointment: customerAppointmentDetails(appointment) });
  } catch (error) {
    return appointmentError(res, error);
  }
};

export const rescheduleCustomerAppointment = async (req: AuthenticatedRequest, res: Response) => {
  const value: unknown = req.body?.startsAt;
  if (typeof value !== "string" || !/(Z|[+-]\d{2}:\d{2})$/i.test(value) || !Number.isFinite(Date.parse(value))) {
    return res.status(400).json({ success: false, message: "Choose a valid appointment time with a timezone offset" });
  }
  try {
    const { appointment, previousStart } = await changeCustomerAppointment(appointmentOwner(req), { action: "reschedule", startsAt: new Date(value) });
    await notifyAppointmentChanged(appointment, "RESCHEDULED", previousStart);
    return res.json({ success: true, appointment: customerAppointmentDetails(appointment) });
  } catch (error) {
    return appointmentError(res, error);
  }
};
