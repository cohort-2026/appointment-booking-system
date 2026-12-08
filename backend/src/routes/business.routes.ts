import { getAppointmentEvents, updateAppointmentStatus } from "../controllers/appointment-status.controller.js";
import { Router } from "express";
import {
	getBusinessDashboard,
	getBusinessAppointments,
	getBusinessAvailability,
	getBusinessServices,
	getBusinessStaff,
	getBusinessStaffAvailability,
	replaceBusinessStaffAvailability,
	getBusinessProfile,
	inviteBusinessStaff,
	updateBusinessProfile,
	replaceBusinessAvailability,
	createBusinessService,
	setBusinessServiceActive,
	updateBusinessService,
} from "../controllers/business.controller.js";
import { authenticate, requireRole } from "../middleware/auth.middleware.js";
import { getPackageCatalogue, getUpgradeRequests, requestUpgrade } from "../controllers/upgrade.controller.js";
import { getBusinessStaffDetails, updateBusinessStaffDetails, replaceBusinessStaffServices } from "../controllers/team.controller.js";
import { getTimeOff, postTimeOff, removeTimeOff } from "../controllers/time-off.controller.js";
import { getBusinessCalendar, getBusinessStaffCalendar } from "../controllers/calendar.controller.js";
import { getSetupReadiness, updatePublicSlug } from "../controllers/setup-readiness.controller.js";
import { getOwnerRescheduleOptions, rescheduleOwnerAppointment } from "../controllers/owner-appointment.controller.js";

const router: ReturnType<typeof Router> = Router();

router.get("/dashboard", authenticate, requireRole("BUSINESS_OWNER"), getBusinessDashboard);
router.get("/packages", authenticate, requireRole("BUSINESS_OWNER"), getPackageCatalogue("business"));
router.get("/upgrade-requests", authenticate, requireRole("BUSINESS_OWNER"), getUpgradeRequests("business"));
router.post("/upgrade-requests", authenticate, requireRole("BUSINESS_OWNER"), requestUpgrade("business"));
router.get("/appointments", authenticate, requireRole("BUSINESS_OWNER"), getBusinessAppointments);
router.get("/calendar", authenticate, requireRole("BUSINESS_OWNER"), getBusinessCalendar);
router.patch("/appointments/:id/status", authenticate, requireRole("BUSINESS_OWNER"), updateAppointmentStatus("OWNER"));
router.get("/appointments/:id/reschedule-options", authenticate, requireRole("BUSINESS_OWNER"), getOwnerRescheduleOptions("OWNER"));
router.patch("/appointments/:id/reschedule", authenticate, requireRole("BUSINESS_OWNER"), rescheduleOwnerAppointment("OWNER"));
router.get("/availability", authenticate, requireRole("BUSINESS_OWNER"), getBusinessAvailability);
router.put("/availability", authenticate, requireRole("BUSINESS_OWNER"), replaceBusinessAvailability);
router.get("/time-off", authenticate, requireRole("BUSINESS_OWNER"), getTimeOff("business"));
router.post("/time-off", authenticate, requireRole("BUSINESS_OWNER"), postTimeOff("business"));
router.delete("/time-off/:id", authenticate, requireRole("BUSINESS_OWNER"), removeTimeOff("business"));
router.get("/services", authenticate, requireRole("BUSINESS_OWNER"), getBusinessServices);
router.post("/services", authenticate, requireRole("BUSINESS_OWNER"), createBusinessService);
router.put("/services/:serviceId", authenticate, requireRole("BUSINESS_OWNER"), updateBusinessService);
router.patch("/services/:serviceId/toggle", authenticate, requireRole("BUSINESS_OWNER"), setBusinessServiceActive);
router.get("/staff", authenticate, requireRole("BUSINESS_OWNER"), getBusinessStaff);
router.get("/staff/:staffId", authenticate, requireRole("BUSINESS_OWNER"), getBusinessStaffDetails);
router.patch("/staff/:staffId", authenticate, requireRole("BUSINESS_OWNER"), updateBusinessStaffDetails);
router.put("/staff/:staffId/services", authenticate, requireRole("BUSINESS_OWNER"), replaceBusinessStaffServices);
router.get("/staff/:staffId/time-off", authenticate, requireRole("BUSINESS_OWNER"), getTimeOff("staff"));
router.post("/staff/:staffId/time-off", authenticate, requireRole("BUSINESS_OWNER"), postTimeOff("staff"));
router.delete("/staff/:staffId/time-off/:id", authenticate, requireRole("BUSINESS_OWNER"), removeTimeOff("staff"));
router.get("/staff/:staffId/calendar", authenticate, requireRole("BUSINESS_OWNER"), getBusinessStaffCalendar);
router.get("/staff/:staffId/availability", authenticate, requireRole("BUSINESS_OWNER"), getBusinessStaffAvailability);
router.put("/staff/:staffId/availability", authenticate, requireRole("BUSINESS_OWNER"), replaceBusinessStaffAvailability);
router.post("/staff/invitations", authenticate, requireRole("BUSINESS_OWNER"), inviteBusinessStaff);
router.get("/profile", authenticate, requireRole("BUSINESS_OWNER"), getBusinessProfile);
router.patch("/profile", authenticate, requireRole("BUSINESS_OWNER"), updateBusinessProfile);
router.get("/setup-readiness", authenticate, requireRole("BUSINESS_OWNER"), getSetupReadiness("business"));
router.patch("/public-link", authenticate, requireRole("BUSINESS_OWNER"), updatePublicSlug("business"));

router.get("/appointments/:id/events", authenticate, requireRole("BUSINESS_OWNER"), getAppointmentEvents("OWNER"));

export default router;
