import { Router } from "express";
import { createAdminControllers } from "../controllers/admin.controller.js";
import { authenticate, requireRole } from "../middleware/auth.middleware.js";
import { decideAdminUpgradeRequest, listAdminUpgradeRequests } from "../controllers/upgrade.controller.js";
import { listAdminReviews, moderateReview } from "../controllers/review-management.controller.js";

export function createAdminRoutes(controllers = createAdminControllers()): ReturnType<typeof Router> {
const router: ReturnType<typeof Router> = Router();

router.use(authenticate, requireRole("ADMIN"));
router.get("/dashboard", controllers.getAdminDashboard);
router.get("/outbox", controllers.getAdminOutbox);
router.get("/upgrade-requests", listAdminUpgradeRequests);
router.patch("/upgrade-requests/:id", decideAdminUpgradeRequest);
router.get("/reviews", listAdminReviews);
router.patch("/reviews/:id/moderation", moderateReview);
router.post("/jobs/run", controllers.runAdminJobs);

return router;
}

const adminRoutes: ReturnType<typeof Router> = createAdminRoutes();
export default adminRoutes;
