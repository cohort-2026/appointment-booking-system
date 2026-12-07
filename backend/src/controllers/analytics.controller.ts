import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import prisma from "../lib/prisma.js";
import { BOOKING_TIME_ZONE } from "../lib/time.js";
import { calculateCancellationRate, calculateNoShowRate, calculatePercentChange, countCancellationsByActor, effectiveAvailabilityMinutes, parseSastDateRange, savedAppointmentMinutes, sumCompletedSavedPrices } from "../lib/analytics.metric.js";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function sastDate(date: Date) {
  const parts = new Intl.DateTimeFormat("en", { timeZone: BOOKING_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}
function parseRange(req: AuthenticatedRequest) {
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
      const profile = kind === "business"
        ? await prisma.business.findUnique({ where: { ownerUserId: req.user!.userId }, select: { id: true, timeZone: true, availability: { select: { dayOfWeek: true, startTime: true, endTime: true, active: true } }, staff: { select: { id: true, title: true, user: { select: { firstName: true, lastName: true } }, availability: { select: { dayOfWeek: true, startTime: true, endTime: true, active: true } } } } } })
        : await prisma.soleProvider.findUnique({ where: { userId: req.user!.userId }, select: { id: true, displayName: true, timeZone: true, availability: { select: { dayOfWeek: true, startTime: true, endTime: true, active: true } } } });
      if (!profile) return res.status(404).json({ success: false, message: "Provider profile not found" });
      const scope = kind === "business" ? { businessId: profile.id } : { soleProviderId: profile.id };
      const periodLength = range.to.getTime() - range.from.getTime();
      const previousFrom = new Date(range.from.getTime() - periodLength);
      const timeOffRows = await prisma.timeOff.findMany({
        where: kind === "business" ? { OR: [{ businessId: profile.id }, { staff: { businessId: profile.id } }] } : { soleProviderId: profile.id },
        select: { staffId: true, startsAt: true, endsAt: true },
      });
      const [appointments, previousAppointments, cancellations] = await Promise.all([
        prisma.appointment.findMany({ where: { ...scope, scheduledStart: { gte: range.from, lt: range.to } },
          select: { status: true, scheduledStart: true, scheduledEnd: true, priceAtBooking: true, serviceId: true, service: { select: { name: true, durationMinutes: true } }, staffId: true, staff: { select: { id: true, title: true, user: { select: { firstName: true, lastName: true } } } } } }),
        prisma.appointment.findMany({ where: { ...scope, scheduledStart: { gte: previousFrom, lt: range.from } },
          select: { status: true, priceAtBooking: true } }),
        prisma.appointment.findMany({ where: { ...scope, status: "CANCELLED", OR: [
          { cancelledAt: { gte: range.from, lt: range.to } },
          { cancelledAt: null, updatedAt: { gte: range.from, lt: range.to } },
        ] }, select: { cancelledBy: true } }),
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
      const minutes = (row: typeof appointments[number]) => savedAppointmentMinutes(row);
      const occupiedAppointments = appointments.filter((row) => row.status !== "CANCELLED");
      const bookedMinutes = occupiedAppointments.reduce((sum, row) => sum + minutes(row), 0);
      const staffRows = "staff" in profile ? profile.staff : [];
      const businessWideTimeOff = timeOffRows.filter((item) => item.staffId === null);
      const timeOffForStaff = (staffId: string | null) => staffId
        ? [...businessWideTimeOff, ...timeOffRows.filter((item) => item.staffId === staffId)]
        : timeOffRows;
      const availableMinutes = kind === "business"
        ? staffRows.reduce((sum, staff) => sum + effectiveAvailabilityMinutes(staff.availability.length ? staff.availability : profile.availability,
          range.from, range.to, timeOffForStaff(staff.id)), 0)
        : effectiveAvailabilityMinutes(profile.availability, range.from, range.to, timeOffForStaff(null));
      const weekdayCounts = Array.from({ length: 7 }, (_, i) => ({ weekday: DAY_NAMES[i]!, appointments: appointments.filter((row) => row.status !== "CANCELLED" && new Date(row.scheduledStart.getTime() + 2 * 3_600_000).getUTCDay() === i).length }));
      const topMap = new Map<string, { bookings: number; revenue: number }>();
      for (const row of appointments) if (row.status !== "CANCELLED") {
        const totals = topMap.get(row.service.name) ?? { bookings: 0, revenue: 0 };
        totals.bookings += 1;
        if (row.status === "COMPLETED") totals.revenue += Number(row.priceAtBooking ?? 0);
        topMap.set(row.service.name, totals);
      }
      const topServices = [...topMap].map(([name, totals]) => ({
        name,
        bookings: totals.bookings,
        revenue: totals.revenue.toFixed(2),
      }))
        .sort((a, b) => b.bookings - a.bookings || a.name.localeCompare(b.name)).slice(0, 5);
      const staffMap = new Map<string, { name: string; bookedMinutes: number; availableMinutes: number }>();
      if (kind === "business") for (const staff of staffRows) {
        const name = `${staff.user.firstName} ${staff.user.lastName ?? ""}`.trim();
        staffMap.set(staff.id, { name, bookedMinutes: 0, availableMinutes: effectiveAvailabilityMinutes(staff.availability.length ? staff.availability : profile.availability,
          range.from, range.to, timeOffForStaff(staff.id)) });
      }
      for (const row of occupiedAppointments) if (row.staffId && staffMap.has(row.staffId)) staffMap.get(row.staffId)!.bookedMinutes += minutes(row);
      if ("displayName" in profile) staffMap.set(profile.id, { name: profile.displayName, bookedMinutes,
        availableMinutes: availableMinutes });
      return res.json({ success: true, range: { from: range.fromValue, to: range.toValue, timeZone: profile.timeZone },
        kpis: { totalAppointments: appointments.length, completedAppointments: completed.length, revenue: revenue.toFixed(2),
          revenueChangePercent: calculatePercentChange(revenue, previousRevenue), expectedRevenue: expected.toFixed(2),
          bookedMinutes, availableMinutes,
          utilisation: availableMinutes ? Math.round(bookedMinutes / availableMinutes * 1000) / 10 : null,
          noShowRate: calculateNoShowRate(completed.length, noShows.length), noShowRateDenominator: denominator,
          previousNoShowRate: calculateNoShowRate(previousCompleted.length, previousNoShows.length),
          noShows: noShows.length, cancellations: cancellations.length,
          cancellationRate: calculateCancellationRate(cancellations.length, appointments.length),
          cancellationsBy: countCancellationsByActor(cancellations) },
        byWeekday: weekdayCounts, byStaff: [...staffMap.values()].map((staff) => ({ ...staff,
          utilisation: staff.availableMinutes ? Math.round(staff.bookedMinutes / staff.availableMinutes * 1000) / 10 : null })), topServices });
    } catch (error) {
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
      const cell = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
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
