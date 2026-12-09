import type { RequestHandler, Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import { parseTimeOffPayload, parseTimeOffRange } from "../lib/phase1-validation.js";
import { ScheduleError } from "../services/schedule.service.js";
import { isBookingWriteConflict } from "../services/booking.service.js";
import { createTimeOff, deleteTimeOff, listTimeOff, type TimeOffTarget } from "../services/time-off.service.js";

function targetFor(kind: "business" | "staff" | "sole" | "own-staff", req: AuthenticatedRequest): TimeOffTarget {
  if (kind !== "staff") return { kind };
  const staffId = req.params.staffId;
  if (typeof staffId !== "string" || !staffId) throw new ScheduleError("A staff ID is required", 400);
  return { kind, staffId };
}
function failure(error: unknown, res: Response) {
  if (error instanceof ScheduleError) return res.status(error.status).json({ success: false, message: error.message,
    ...(error.conflicts.length ? { conflicts: error.conflicts } : {}) });
  if (isBookingWriteConflict(error)) return res.status(409).json({ success: false, message: "The schedule changed while saving. Refresh and try again." });
  if (error && typeof error === "object" && "code" in error && error.code === "P2028") {
    return res.status(503).json({ success: false, message: "Scheduling is temporarily busy. Please try again." });
  }
  console.error("Time-off operation failed");
  return res.status(500).json({ success: false, message: "Unable to complete time-off operation" });
}

/** Route factories retain the existing role routers, with explicit portable Express types. */
export function getTimeOff(kind: "business" | "staff" | "sole" | "own-staff"): RequestHandler {
  return async (req: AuthenticatedRequest, res: Response) => {
    const parsed = parseTimeOffRange(req.query);
    if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.error });
    try { return res.json({ success: true, ...await listTimeOff(req.user!.userId, targetFor(kind, req), parsed.data) }); }
    catch (error) { return failure(error, res); }
  };
}
export function postTimeOff(kind: "business" | "staff" | "sole" | "own-staff"): RequestHandler {
  return async (req: AuthenticatedRequest, res: Response) => {
    const parsed = parseTimeOffPayload(req.body);
    if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.error });
    try { return res.status(201).json({ success: true, ...await createTimeOff(req.user!.userId, targetFor(kind, req), parsed.data) }); }
    catch (error) { return failure(error, res); }
  };
}
export function removeTimeOff(kind: "business" | "staff" | "sole" | "own-staff"): RequestHandler {
  return async (req: AuthenticatedRequest, res: Response) => {
    const id = req.params.id;
    if (typeof id !== "string" || !id) return res.status(400).json({ success: false, message: "A time-off ID is required" });
    try { await deleteTimeOff(req.user!.userId, targetFor(kind, req), id); return res.json({ success: true }); }
    catch (error) { return failure(error, res); }
  };
}
