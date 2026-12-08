import { getAppointmentEvents, updateAppointmentStatus } from "../controllers/appointment-status.controller.js";
import { Router } from "express";
import {
	createProviderServicePhase1,
	changeProviderSubscription,
	deactivateProviderService,
	getProviderAvailability,
	getProviderAppointments,
	getProviderDashboard,
	getProviderPackages,
	getProviderProfile,
	getProviderServicesPhase1,
	replaceProviderAvailability,
	updateProviderProfilePhase1,
	updateProviderService,
} from "../controllers/provider.controller.js";
import { authenticate, requireRole } from "../middleware/auth.middleware.js";
import { getUpgradeRequests, requestUpgrade } from "../controllers/upgrade.controller.js";
import { getTimeOff, postTimeOff, removeTimeOff } from "../controllers/time-off.controller.js";
import { getProviderCalendar } from "../controllers/calendar.controller.js";
import { getOwnerRescheduleOptions, rescheduleOwnerAppointment } from "../controllers/owner-appointment.controller.js";
import { getSetupReadiness, updatePublicSlug } from "../controllers/setup-readiness.controller.js";

const router: ReturnType<typeof Router> = Router();

router.get("/dashboard", authenticate, requireRole("SOLE_PROVIDER"), getProviderDashboard);
router.get("/profile", authenticate, requireRole("SOLE_PROVIDER"), getProviderProfile);
router.patch("/profile", authenticate, requireRole("SOLE_PROVIDER"), updateProviderProfilePhase1);
router.get("/setup-readiness", authenticate, requireRole("SOLE_PROVIDER"), getSetupReadiness("provider"));
router.patch("/public-link", authenticate, requireRole("SOLE_PROVIDER"), updatePublicSlug("provider"));
router.get("/services", authenticate, requireRole("SOLE_PROVIDER"), getProviderServicesPhase1);
router.post("/services", authenticate, requireRole("SOLE_PROVIDER"), createProviderServicePhase1);
router.patch("/services/:serviceId", authenticate, requireRole("SOLE_PROVIDER"), updateProviderService);
router.delete("/services/:serviceId", authenticate, requireRole("SOLE_PROVIDER"), deactivateProviderService);
router.get("/availability", authenticate, requireRole("SOLE_PROVIDER"), getProviderAvailability);
router.put("/availability", authenticate, requireRole("SOLE_PROVIDER"), replaceProviderAvailability);
router.get("/time-off", authenticate, requireRole("SOLE_PROVIDER"), getTimeOff("sole"));
router.post("/time-off", authenticate, requireRole("SOLE_PROVIDER"), postTimeOff("sole"));
router.delete("/time-off/:id", authenticate, requireRole("SOLE_PROVIDER"), removeTimeOff("sole"));
router.get("/appointments", authenticate, requireRole("SOLE_PROVIDER"), getProviderAppointments);
router.get("/calendar", authenticate, requireRole("SOLE_PROVIDER"), getProviderCalendar);
router.patch("/appointments/:id/status", authenticate, requireRole("SOLE_PROVIDER"), updateAppointmentStatus("PROVIDER"));
router.get("/appointments/:id/reschedule-options", authenticate, requireRole("SOLE_PROVIDER"), getOwnerRescheduleOptions("PROVIDER"));
router.patch("/appointments/:id/reschedule", authenticate, requireRole("SOLE_PROVIDER"), rescheduleOwnerAppointment("PROVIDER"));
router.get("/packages", authenticate, requireRole("SOLE_PROVIDER"), getProviderPackages);
router.get("/upgrade-requests", authenticate, requireRole("SOLE_PROVIDER"), getUpgradeRequests("provider"));
router.post("/upgrade-requests", authenticate, requireRole("SOLE_PROVIDER"), requestUpgrade("provider"));
router.patch("/subscription", authenticate, requireRole("SOLE_PROVIDER"), changeProviderSubscription);

router.get("/appointments/:id/events", authenticate, requireRole("SOLE_PROVIDER"), getAppointmentEvents("PROVIDER"));

export default router;
