import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import { parseStaffManagementPayload, parseStaffServicesPayload } from "../lib/phase1-validation.js";
import { isBookingWriteConflict } from "../services/booking.service.js";
import { ScheduleError } from "../services/schedule.service.js";
import { readBusinessStaff, replaceStaffServices, updateBusinessStaff } from "../services/team.service.js";

function failure(error: unknown, res: Response) {
  if (error instanceof ScheduleError) return res.status(error.status).json({ success: false, message: error.message,
    ...(error.conflicts.length ? { conflicts: error.conflicts } : {}) });
  if (isBookingWriteConflict(error)) return res.status(409).json({ success: false,
    message: "The staff, service or appointment changed while saving. Refresh and try again." });
  console.error("Business staff operation failed");
  return res.status(500).json({ success: false, message: "Unable to complete staff operation" });
}

export const getBusinessStaffDetails = async (req: AuthenticatedRequest, res: Response) => {
  const staffId = req.params.staffId;
  if (typeof staffId !== "string" || !staffId) return res.status(400).json({ success: false, message: "A staff ID is required" });
  try { return res.json({ success: true, staff: await readBusinessStaff(req.user!.userId, staffId) }); }
  catch (error) { return failure(error, res); }
};

export const updateBusinessStaffDetails = async (req: AuthenticatedRequest, res: Response) => {
  const staffId = req.params.staffId;
  if (typeof staffId !== "string" || !staffId) return res.status(400).json({ success: false, message: "A staff ID is required" });
  const parsed = parseStaffManagementPayload(req.body);
  if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.error });
  try { return res.json({ success: true, staff: await updateBusinessStaff(req.user!.userId, staffId, parsed.data) }); }
  catch (error) { return failure(error, res); }
};

export const replaceBusinessStaffServices = async (req: AuthenticatedRequest, res: Response) => {
  const staffId = req.params.staffId;
  if (typeof staffId !== "string" || !staffId) return res.status(400).json({ success: false, message: "A staff ID is required" });
  const parsed = parseStaffServicesPayload(req.body);
  if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.error });
  try { return res.json({ success: true, staff: await replaceStaffServices(req.user!.userId, staffId, parsed.data) }); }
  catch (error) { return failure(error, res); }
};
