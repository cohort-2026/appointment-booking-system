import { getAppointmentEvents, updateAppointmentStatus } from "../controllers/appointment-status.controller.js";
import { Router } from "express";
import { getTimeOff, postTimeOff, removeTimeOff } from "../controllers/time-off.controller.js";
import { getOwnStaffCalendar } from "../controllers/calendar.controller.js";
import { getOwnerRescheduleOptions, rescheduleOwnerAppointment } from "../controllers/owner-appointment.controller.js";
import {
  getStaffAppointments,
  getStaffAvailability,
  getStaffDashboard,
  getStaffProfile,
  replaceStaffAvailability,
  updateStaffProfile,
} from "../controllers/staff.controller.js";
import { authenticate, requireRole } from "../middleware/auth.middleware.js";

const router: ReturnType<typeof Router> = Router();
const staffOnly = [authenticate, requireRole("BUSINESS_STAFF")];

router.get("/dashboard", ...staffOnly, getStaffDashboard);
router.get("/appointments", ...staffOnly, getStaffAppointments);
router.get("/calendar", ...staffOnly, getOwnStaffCalendar);
router.get("/appointments/:id/reschedule-options", ...staffOnly, getOwnerRescheduleOptions("STAFF"));
router.patch("/appointments/:id/reschedule", ...staffOnly, rescheduleOwnerAppointment("STAFF"));
router.patch("/appointments/:id/status", ...staffOnly, updateAppointmentStatus("STAFF"));
router.get("/availability", ...staffOnly, getStaffAvailability);
router.put("/availability", ...staffOnly, replaceStaffAvailability);
router.get("/time-off", ...staffOnly, getTimeOff("own-staff"));
router.post("/time-off", ...staffOnly, postTimeOff("own-staff"));
router.delete("/time-off/:id", ...staffOnly, removeTimeOff("own-staff"));
router.get("/profile", ...staffOnly, getStaffProfile);
router.patch("/profile", ...staffOnly, updateStaffProfile);

router.get("/appointments/:id/events", ...staffOnly, getAppointmentEvents("STAFF"));

export default router;