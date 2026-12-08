import { Router } from "express";
import { createReview, createReviewFromRequest, getReviewRequest, updateReview } from "../controllers/review.controller.js";
import { listWorkspaceReviews, replyToReview } from "../controllers/review-management.controller.js";
import { authenticate, requireRole } from "../middleware/auth.middleware.js";

const router: ReturnType<typeof Router> = Router();

router.get("/request/:token", getReviewRequest);
router.post("/request/:token", createReviewFromRequest);
router.post("/", authenticate, requireRole("CUSTOMER"), createReview);
router.patch("/:id", authenticate, requireRole("CUSTOMER"), updateReview);
router.get("/business", authenticate, requireRole("BUSINESS_OWNER"), listWorkspaceReviews("business"));
router.patch("/business/:id/reply", authenticate, requireRole("BUSINESS_OWNER"), replyToReview("business"));
router.get("/provider", authenticate, requireRole("SOLE_PROVIDER"), listWorkspaceReviews("provider"));
router.patch("/provider/:id/reply", authenticate, requireRole("SOLE_PROVIDER"), replyToReview("provider"));

export default router;
