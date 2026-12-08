import type { RequestHandler, Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import { parseOwnerMovePayload, parseOwnerMoveQuery } from "../lib/phase1-validation.js";
import { BookingError } from "../services/booking.service.js";
import { getOwnerReplacementOptions, moveOwnerAppointment, ownerAppointmentSummary } from "../services/owner-appointment.service.js";
import { notifyAppointmentChanged } from "../services/appointment-notification.service.js";

function failure(error: unknown, res: Response) {
  if (error instanceof BookingError) return res.status(error.status).json({ success: false, message: error.message });
  if (error && typeof error === "object" && "code" in error && error.code === "P2028") {
    return res.status(503).json({ success: false, message: "Scheduling is temporarily busy. Please try again." });
  }
  console.error("Appointment operation failed");
  return res.status(500).json({ success: false, message: "Unable to complete appointment operation" });
}

export function getOwnerRescheduleOptions(role: "OWNER" | "PROVIDER" | "STAFF"): RequestHandler {
  return async (req: AuthenticatedRequest, res: Response) => {
    res.set("Cache-Control", "private, no-store");
    const id = req.params.id;
    if (typeof id !== "string" || !id) return res.status(400).json({ success: false, message: "An appointment ID is required" });
    const parsed = parseOwnerMoveQuery(req.query, role === "OWNER");
    if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.error });
    try { return res.json({ success: true, ...await getOwnerReplacementOptions({ role, userId: req.user!.userId }, id, parsed.data) }); }
    catch (error) { return failure(error, res); }
  };
}

export function rescheduleOwnerAppointment(role: "OWNER" | "PROVIDER" | "STAFF"): RequestHandler {
  return async (req: AuthenticatedRequest, res: Response) => {
    res.set("Cache-Control", "private, no-store");
    const id = req.params.id;
    if (typeof id !== "string" || !id) return res.status(400).json({ success: false, message: "An appointment ID is required" });
    const parsed = parseOwnerMovePayload(req.body, role === "OWNER");
    if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.error });
    try {
      const saved = await moveOwnerAppointment({ role, userId: req.user!.userId }, id, parsed.data);
      if (saved.changed) await notifyAppointmentChanged(saved.appointment, "RESCHEDULED", saved.previousStart, undefined, undefined,
        { notifyCustomer: parsed.data.notifyCustomer, previousStaffEmail: saved.previousStaffEmail });
      return res.json({ success: true, changed: saved.changed, appointment: ownerAppointmentSummary(saved.appointment, new Date(), role !== "STAFF"),
        notifyCustomerRequested: saved.changed && parsed.data.notifyCustomer });
    } catch (error) { return failure(error, res); }
  };
}
