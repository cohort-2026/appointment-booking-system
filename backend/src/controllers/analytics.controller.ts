import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import prisma from "../lib/prisma.js";
import { BOOKING_TIME_ZONE } from "../lib/time.js";
import { calculateCancellationRate, calculateNoShowRate, calculatePercentChange, countCancellationsByActor, parseSastDateRange, savedAppointmentMinutes, sumCompletedSavedPrices } from "../lib/analytics.metric.js";

import { readEffectiveSchedule } from "../services/effective-schedule.service.js";
import { ScheduleError } from "../services/schedule.service.js";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function sastDate(date: Date) {
  const parts = new Intl.DateTimeFormat("en", { timeZone: BOOKING_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}
function parseRange(req: AuthenticatedRequest) {
  if (Object.keys(req.query).some(key => key !== "from" && key !== "to") ||
      (req.query.from !== undefined && typeof req.query.from !== "string") ||
      (req.query.to !== undefined && typeof req.query.to !== "string")) return null;
  const toDay = sastDate(new Date());
  const fromDefault = sastDate(new Date(Date.now() - 29 * 86_400_000));
  const fromValue = typeof req.query.from === "string" ? req.query.from : fromDefault;
  const toValue = typeof req.query.to === "string" ? req.query.to : toDay;
  return parseSastDateRange(fromValue, toValue);
}

export function getAnalytics(kind: "business" | "provider") {
  return async (req: AuthenticatedRequest, res: Response) => {
    const range = parseRange(req);
    if (!range) return res.status(400).json({ success: false, message: "Use valid from/to dates within a 12-month range" });
    try {
      const payload = await prisma.$transaction(async db => {
      const profile = kind === "business"
        ? await db.business.findUnique({ where: { ownerUserId: req.user!.userId }, select: { id: true, timeZone: true, staff: { take: 101, select: { id: true, user: { select: { firstName: true, lastName: true } } } } } })
        : await db.soleProvider.findUnique({ where: { userId: req.user!.userId }, select: { id: true, displayName: true, timeZone: true } });
      if (!profile) throw new ScheduleError("Provider profile not found", 404);
      if ("staff" in profile && profile.staff.length > 100) throw new ScheduleError("Too many staff for one analytics report.", 422);
      const scope = kind === "business" ? { businessId: profile.id } : { soleProviderId: profile.id };
      const periodLength = range.to.getTime() - range.from.getTime();
      const previousFrom = new Date(range.from.getTime() - periodLength);
      const [appointments, previousAppointments, cancellations, occupiedAppointments] = await Promise.all([
        db.appointment.findMany({ where: { ...scope, scheduledStart: { gte: range.from, lt: range.to } },
          select: { status: true, scheduledStart: true, scheduledEnd: true, priceAtBooking: true, serviceId: true, service: { select: { name: true, durationMinutes: true } }, staffId: true, staff: { select: { id: true, title: true, user: { select: { firstName: true, lastName: true } } } } } }),
        db.appointment.findMany({ where: { ...scope, scheduledStart: { gte: previousFrom, lt: range.from } },
          select: { status: true, priceAtBooking: true } }),
        db.appointment.findMany({ where: { ...scope, status: "CANCELLED", OR: [
          { cancelledAt: { gte: range.from, lt: range.to } },
          { cancelledAt: null, updatedAt: { gte: range.from, lt: range.to } },
        ] }, select: { cancelledBy: true } }),
        // Occupancy is selected by interval overlap, including visits starting before this range.
        db.appointment.findMany({ where: { ...scope, status: { not: "CANCELLED" },
          scheduledStart: { lt: range.to }, scheduledEnd: { gt: range.from } },
          select: { staffId: true, scheduledStart: true, scheduledEnd: true } }),
      ]);
      const completed = appointments.filter((row) => row.status === "COMPLETED");
      const noShows = appointments.filter((row) => row.status === "NO_SHOW");
      const previousCompleted = previousAppointments.filter((row) => row.status === "COMPLETED");
      const previousNoShows = previousAppointments.filter((row) => row.status === "NO_SHOW");
      const futureExpected = appointments.filter((row) => ["CONFIRMED", "RESCHEDULED"].includes(row.status) && row.scheduledStart >= new Date());
      const revenue = sumCompletedSavedPrices(appointments);
      const previousRevenue = sumCompletedSavedPrices(previousAppointments);
      const expected = futureExpected.reduce((sum, row) => sum + Number(row.priceAtBooking ?? 0), 0);
      const denominator = completed.length + noShows.length;
      const minutes = (row: { scheduledStart: Date; scheduledEnd: Date | null }) => savedAppointmentMinutes(row, range);
      const bookedMinutes = occupiedAppointments.reduce((sum, row) => sum + minutes(row), 0);
      const staffMap = new Map<string, { name: string; bookedMinutes: number; availableMinutes: number }>();
      // Use the SAME effective-hours reader as booking/calendar. Never infer inheritance from row count.
      if ("staff" in profile) for (const staff of profile.staff) {
        const schedule = await readEffectiveSchedule(db, { kind: "business", id: profile.id, staffId: staff.id }, range);
        const availableMinutes = schedule.effectiveIntervals.reduce((sum, interval) => sum + (+interval.endsAt - +interval.startsAt) / 60_000, 0);
        staffMap.set(staff.id, { name: `${staff.user.firstName} ${staff.user.lastName ?? ""}`.trim(), bookedMinutes: 0, availableMinutes });
      }
      else {
        const schedule = await readEffectiveSchedule(db, { kind: "sole", id: profile.id }, range);
        const availableMinutes = schedule.effectiveIntervals.reduce((sum, interval) => sum + (+interval.endsAt - +interval.startsAt) / 60_000, 0);
        staffMap.set(profile.id, { name: profile.displayName, bookedMinutes, availableMinutes });
      }
      const availableMinutes = [...staffMap.values()].reduce((sum, staff) => sum + staff.availableMinutes, 0);
      if (kind === "business") for (const row of occupiedAppointments) if (row.staffId && staffMap.has(row.staffId)) staffMap.get(row.staffId)!.bookedMinutes += minutes(row);
      const weekdayCounts = Array.from({ length: 7 }, (_, i) => ({ weekday: DAY_NAMES[i]!, appointments: appointments.filter((row) => row.status !== "CANCELLED" && new Date(row.scheduledStart.getTime() + 2 * 3_600_000).getUTCDay() === i).length }));
      const topMap = new Map<string, { name: string; bookings: number; revenue: number }>();
      for (const row of appointments) if (row.status !== "CANCELLED") {
        const totals = topMap.get(row.serviceId) ?? { name: row.service.name, bookings: 0, revenue: 0 };
        totals.bookings += 1;
        if (row.status === "COMPLETED") totals.revenue += Number(row.priceAtBooking ?? 0);
        topMap.set(row.serviceId, totals);
      }
      const topServices = [...topMap].map(([id, totals]) => ({
        id, name: totals.name,
        bookings: totals.bookings,
        revenue: totals.revenue.toFixed(2),
      }))
        .sort((a, b) => b.bookings - a.bookings || a.name.localeCompare(b.name)).slice(0, 5);
      return { success: true, range: { from: range.fromValue, to: range.toValue, timeZone: profile.timeZone },
        kpis: { totalAppointments: appointments.length, completedAppointments: completed.length, revenue: revenue.toFixed(2),
          revenueChangePercent: calculatePercentChange(revenue, previousRevenue), expectedRevenue: expected.toFixed(2),
          bookedMinutes, availableMinutes,
          utilisation: availableMinutes ? Math.round(bookedMinutes / availableMinutes * 1000) / 10 : null,
          noShowRate: calculateNoShowRate(completed.length, noShows.length), noShowRateDenominator: denominator,
          previousNoShowRate: calculateNoShowRate(previousCompleted.length, previousNoShows.length),
          noShows: noShows.length, cancellations: cancellations.length,
          cancelledAppointments: appointments.filter(row => row.status === "CANCELLED").length,
          unknownCompletedPrices: completed.filter(row => row.priceAtBooking === null).length,
          unknownSavedDurations: appointments.filter(row => row.status !== "CANCELLED" && row.scheduledEnd === null).length,
          cancellationRate: calculateCancellationRate(appointments.filter(row => row.status === "CANCELLED").length, appointments.length),
          cancellationsBy: countCancellationsByActor(cancellations) },
        byWeekday: weekdayCounts, byStaff: [...staffMap.values()].map((staff) => ({ ...staff,
          utilisation: staff.availableMinutes ? Math.round(staff.bookedMinutes / staff.availableMinutes * 1000) / 10 : null })), topServices };
      }, { isolationLevel: "RepeatableRead", maxWait: 15_000, timeout: 30_000 });
      return res.json(payload);
    } catch (error) {
      if (error instanceof ScheduleError) return res.status(error.status).json({ success: false, message: error.message });
      if (error && typeof error === "object" && "code" in error && error.code === "P2028") return res.status(503).json({ success: false, message: "Analytics is busy. Please retry." });
      console.error("Analytics query error:", error);
      return res.status(500).json({ success: false, message: "Unable to load analytics" });
    }
  };
}

export function exportAnalyticsCsv(kind: "business" | "provider") {
  return async (req: AuthenticatedRequest, res: Response) => {
    const range = parseRange(req);
    if (!range) return res.status(400).json({ success: false, message: "Use valid from/to dates within a 12-month range" });
    try {
      const profile = kind === "business"
        ? await prisma.business.findUnique({ where: { ownerUserId: req.user!.userId }, select: { id: true } })
        : await prisma.soleProvider.findUnique({ where: { userId: req.user!.userId }, select: { id: true } });
      if (!profile) return res.status(404).json({ success: false, message: "Provider profile not found" });
      const scope = kind === "business" ? { businessId: profile.id } : { soleProviderId: profile.id };
      const appointments = await prisma.appointment.findMany({ where: { ...scope, scheduledStart: { gte: range.from, lt: range.to } },
        orderBy: { scheduledStart: "asc" }, include: { customer: { select: { firstName: true, lastName: true } },
          service: { select: { name: true } }, staff: { select: { user: { select: { firstName: true, lastName: true } } } } } });
      const cell = (value: unknown) => {
        const text = String(value ?? "");
        const safe = /^[=+@\-\t\r]/.test(text) ? `'${text}` : text;
        return `"${safe.replaceAll('"', '""')}"`;
      };
      const rows = [
        ["Date (SAST)", "Client", "Service", "Staff", "Status", "Price at booking (ZAR)", "Cancelled by"],
        ...appointments.map((appointment) => [appointment.scheduledStart.toLocaleString("en-ZA", { timeZone: BOOKING_TIME_ZONE }),
          `${appointment.customer.firstName} ${appointment.customer.lastName ?? ""}`.trim(), appointment.service.name,
          appointment.staff ? `${appointment.staff.user.firstName} ${appointment.staff.user.lastName ?? ""}`.trim() : "",
          appointment.status, appointment.priceAtBooking?.toString() ?? "", appointment.cancelledBy ?? ""]),
      ];
      const csv = rows.map((row) => row.map(cell).join(",")).join("\r\n");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="appointments-${range.fromValue}-to-${range.toValue}.csv"`);
      return res.send(`\uFEFF${csv}`);
    } catch (error) {
      console.error("Analytics CSV export error:", error);
      return res.status(500).json({ success: false, message: "Unable to export appointments" });
    }
  };
}
