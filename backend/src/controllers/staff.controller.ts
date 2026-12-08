import type { AppointmentStatus } from "../generated/prisma/client.js";
import { ownerReschedulePolicy } from "../services/appointment-lifecycle.service.js";
import { readStaffHours, replaceStaffHours, ScheduleError } from "../services/schedule.service.js";
import { isBookingWriteConflict } from "../services/booking.service.js";
import { bookingDate, bookingWeekday, DAY_MS, parseBookingDate } from "../lib/time.js";
import { bookedDurationMinutes } from "../lib/booking-snapshot.js";
import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import prisma from "../lib/prisma.js";
import { parseStaffAvailabilityPayload } from "../lib/phase1-validation.js";
import { normalizePhone } from "../lib/phone.js";

async function getCurrentStaff(userId: string) {
  return prisma.businessStaff.findUnique({
    where: { userId },
    select: {
      id: true,
      businessId: true,
      title: true,
      active: true,
      business: { select: { name: true, availability: true } },
      availability: { orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }] },
      user: { select: { id: true, email: true, firstName: true, lastName: true, phone: true } },
    },
  });
}

function staffAppointmentInclude(businessId: string) {
  return {
    customer: { select: { firstName: true, lastName: true, privateClientNotes: {
      where: { businessId }, orderBy: { createdAt: "desc" }, select: { body: true },
    } } },
    service: { select: { name: true, durationMinutes: true } },
  } as const;
}

function appointmentSummary(appointment: {
  id: string;
  scheduledStart: Date;
  scheduledEnd: Date | null;
  status: AppointmentStatus;
  staffId: string | null;
  rescheduleCount: number;
  customerNotes: string | null;
  customer: { firstName: string; lastName: string | null; privateClientNotes: Array<{ body: string }> };
  service: { name: string; durationMinutes: number };
}) {
  return {
    id: appointment.id,
    startsAt: appointment.scheduledStart,
    endsAt: new Date(+appointment.scheduledStart + bookedDurationMinutes(appointment) * 60_000),
    staffId: appointment.staffId, rescheduleCount: appointment.rescheduleCount,
    ...ownerReschedulePolicy(appointment),
    status: appointment.status,
    customerName: `${appointment.customer.firstName} ${appointment.customer.lastName ?? ""}`.trim(),
    customerNotes: appointment.customerNotes,
    clientNotes: appointment.customer.privateClientNotes.map(note => note.body),
    service: appointment.service.name,
    durationMinutes: bookedDurationMinutes(appointment),
  };
}

export const getStaffDashboard = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const staff = await getCurrentStaff(req.user!.userId);
    if (!staff) return res.status(404).json({ success: false, message: "Staff profile not found" });

    const now = new Date();
    const startOfToday = parseBookingDate(bookingDate(now))!;
    const startOfTomorrow = new Date(+startOfToday + DAY_MS);
    const startOfWeek = new Date(+startOfToday - ((bookingWeekday(now) + 6) % 7) * DAY_MS);
    const [todayAppointments, upcomingAppointments, completedAppointments, cancelledAppointments, appointments, todayList] = await Promise.all([
      prisma.appointment.count({ where: { staffId: staff.id, businessId: staff.businessId, status: { not: "CANCELLED" }, scheduledStart: { gte: startOfToday, lt: startOfTomorrow } } }),
      prisma.appointment.count({ where: { staffId: staff.id, businessId: staff.businessId, scheduledStart: { gte: now }, status: { in: ["CONFIRMED", "RESCHEDULED"] } } }),
      prisma.appointment.count({ where: { staffId: staff.id, businessId: staff.businessId, scheduledStart: { gte: startOfWeek }, status: "COMPLETED" } }),
      prisma.appointment.count({ where: { staffId: staff.id, businessId: staff.businessId, scheduledStart: { gte: startOfWeek }, status: "CANCELLED" } }),
      prisma.appointment.findMany({
        where: {
          staffId: staff.id,
          businessId: staff.businessId,
          scheduledStart: { gte: now },
          status: { in: ["CONFIRMED", "RESCHEDULED"] },
        },
        orderBy: { scheduledStart: "asc" },
        take: 10,
        include: staffAppointmentInclude(staff.businessId),
      }),
      // Preserve the previous response key with an actual today-only list.
      prisma.appointment.findMany({ where: { staffId: staff.id, businessId: staff.businessId, scheduledStart: { gte: startOfToday, lt: startOfTomorrow },
        status: { in: ["CONFIRMED", "RESCHEDULED"] } }, orderBy: { scheduledStart: "asc" },
        include: staffAppointmentInclude(staff.businessId) }),
    ]);

    return res.status(200).json({
      success: true,
      staff: {
        id: staff.id,
        title: staff.title,
        businessName: staff.business.name,
        firstName: staff.user.firstName,
        lastName: staff.user.lastName,
      },
      stats: { todayAppointments, upcomingAppointments, completedAppointments, cancelledAppointments },
      appointments: appointments.map(appointment => ({ ...appointmentSummary(appointment),
        ...(!staff.active ? { canReschedule: false, rescheduleBlockReason: "Your staff account is inactive." } : {}) })),
      todayAppointments: todayList.map(appointment => ({ ...appointmentSummary(appointment),
        ...(!staff.active ? { canReschedule: false, rescheduleBlockReason: "Your staff account is inactive." } : {}) })),
    });
  } catch (error) {
    console.error("Staff dashboard fetch error:", error);
    return res.status(500).json({ success: false, message: "Unable to load staff dashboard" });
  }
};

export const getStaffAppointments = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const staff = await prisma.businessStaff.findUnique({
      where: { userId: req.user!.userId },
      select: { id: true, businessId: true, active: true },
    });
    if (!staff) return res.status(404).json({ success: false, message: "Staff profile not found" });

    const appointments = await prisma.appointment.findMany({
      where: { staffId: staff.id, businessId: staff.businessId },
      orderBy: { scheduledStart: "desc" },
      take: 300,
      include: staffAppointmentInclude(staff.businessId),
    });

    return res.status(200).json({ success: true, appointments: appointments.map(appointment => ({ ...appointmentSummary(appointment),
      ...(!staff.active ? { canReschedule: false, rescheduleBlockReason: "Your staff account is inactive." } : {}) })) });
  } catch (error) {
    console.error("Staff appointments fetch error:", error);
    return res.status(500).json({ success: false, message: "Unable to load your appointments" });
  }
};

export const getStaffAvailability = async (req: AuthenticatedRequest, res: Response) => {
  try { return res.json({ success: true, ...await readStaffHours(req.user!.userId) }); }
  catch (error) {
    if (error instanceof ScheduleError) return res.status(error.status).json({ success: false, message: error.message });
    console.error("Staff availability fetch failed");
    return res.status(500).json({ success: false, message: "Unable to load your availability" });
  }
};

export const replaceStaffAvailability = async (req: AuthenticatedRequest, res: Response) => {
  const parsed = parseStaffAvailabilityPayload(req.body);
  if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.error });
  try { return res.json({ success: true, ...await replaceStaffHours(req.user!.userId, parsed.data) }); }
  catch (error) {
    if (error instanceof ScheduleError) return res.status(error.status).json({ success: false, message: error.message,
      ...(error.conflicts.length ? { conflicts: error.conflicts } : {}) });
    if (isBookingWriteConflict(error)) return res.status(409).json({ success: false, message: "The schedule changed while saving. Refresh and try again." });
    console.error("Staff availability update failed");
    return res.status(500).json({ success: false, message: "Unable to update your availability" });
  }
};

export const getStaffProfile = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const staff = await getCurrentStaff(req.user!.userId);
    if (!staff) return res.status(404).json({ success: false, message: "Staff profile not found" });
    return res.status(200).json({
      success: true,
      profile: {
        id: staff.user.id,
        email: staff.user.email,
        firstName: staff.user.firstName,
        lastName: staff.user.lastName,
        phone: staff.user.phone,
        title: staff.title,
        businessName: staff.business.name,
      },
    });
  } catch (error) {
    console.error("Staff profile fetch error:", error);
    return res.status(500).json({ success: false, message: "Unable to load your profile" });
  }
};

export const updateStaffProfile = async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body as Record<string, unknown>;
  const allowedFields = new Set(["firstName", "lastName", "phone"]);
  const invalidField = Object.keys(body ?? {}).find((field) => !allowedFields.has(field));
  if (!body || typeof body !== "object" || Array.isArray(body) || invalidField) {
    return res.status(400).json({ success: false, message: invalidField ? `Unsupported profile field: ${invalidField}` : "A profile object is required" });
  }

  const data: { firstName?: string; lastName?: string | null; phone?: string | null } = {};
  if (Object.hasOwn(body, "firstName")) {
    if (typeof body.firstName !== "string" || !/^[\p{L}][\p{L}\p{M} .'-]{0,49}$/u.test(body.firstName.trim())) {
      return res.status(400).json({ success: false, message: "Enter a valid first name" });
    }
    data.firstName = body.firstName.trim();
  }
  if (Object.hasOwn(body, "lastName")) {
    if (body.lastName !== null && (typeof body.lastName !== "string" || body.lastName.trim().length > 80)) {
      return res.status(400).json({ success: false, message: "Last name must be 80 characters or fewer" });
    }
    data.lastName = typeof body.lastName === "string" ? body.lastName.trim() || null : null;
  }
  if (Object.hasOwn(body, "phone")) {
    if (body.phone !== null && typeof body.phone !== "string") {
      return res.status(400).json({ success: false, message: "Phone must be a string or null" });
    }
    const rawPhone = typeof body.phone === "string" ? body.phone.trim() : "";
    const phone = rawPhone ? normalizePhone(rawPhone) : null;
    if (rawPhone && !phone) return res.status(400).json({ success: false, message: "Enter a valid South African phone number" });
    data.phone = phone;
  }
  if (Object.keys(data).length === 0) return res.status(400).json({ success: false, message: "At least one profile field is required" });

  try {
    await prisma.user.update({ where: { id: req.user!.userId }, data });
    return getStaffProfile(req, res);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      return res.status(409).json({ success: false, message: "That phone number is already in use" });
    }
    console.error("Staff profile update error:", error);
    return res.status(500).json({ success: false, message: "Unable to update your profile" });
  }
};
