import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import { parseCalendarQuery } from "../lib/phase1-validation.js";
import { ScheduleError } from "../services/schedule.service.js";
import { readBusinessCalendar, readLegacyStaffCalendar, readOwnStaffCalendar, readProviderCalendar } from "../services/calendar.service.js";

function failure(error: unknown, res: Response) {
  if (error instanceof ScheduleError) return res.status(error.status).json({ success: false, message: error.message });
  if (error && typeof error === "object" && "code" in error && error.code === "P2028") {
    return res.status(503).json({ success: false, message: "The calendar is temporarily busy. Please try again." });
  }
  console.error("Calendar read failed");
  return res.status(500).json({ success: false, message: "Unable to load calendar" });
}

export const getBusinessCalendar = async (req: AuthenticatedRequest, res: Response) => {
  res.set("Cache-Control", "private, no-store");
  const parsed = parseCalendarQuery(req.query, true);
  if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.error });
  try { return res.json({ success: true, ...await readBusinessCalendar(req.user!.userId, parsed.data) }); }
  catch (error) { return failure(error, res); }
};

export const getProviderCalendar = async (req: AuthenticatedRequest, res: Response) => {
  res.set("Cache-Control", "private, no-store");
  const parsed = parseCalendarQuery(req.query);
  if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.error });
  try { return res.json({ success: true, ...await readProviderCalendar(req.user!.userId, parsed.data) }); }
  catch (error) { return failure(error, res); }
};

export const getBusinessStaffCalendar = async (req: AuthenticatedRequest, res: Response) => {
  res.set("Cache-Control", "private, no-store");
  const staffId = req.params.staffId;
  if (typeof staffId !== "string" || !staffId) return res.status(400).json({ success: false, message: "A staff ID is required" });
  try {
    if (!Object.keys(req.query).length) return res.json({ success: true, ...await readLegacyStaffCalendar(req.user!.userId, staffId) });
    const parsed = parseCalendarQuery(req.query);
    if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.error });
    return res.json({ success: true, ...await readBusinessCalendar(req.user!.userId, { ...parsed.data, staffId }) });
  } catch (error) { return failure(error, res); }
};

export const getOwnStaffCalendar = async (req: AuthenticatedRequest, res: Response) => {
  res.set("Cache-Control", "private, no-store");
  const parsed = parseCalendarQuery(req.query);
  if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.error });
  try { return res.json({ success: true, ...await readOwnStaffCalendar(req.user!.userId, parsed.data) }); }
  catch (error) { return failure(error, res); }
};
