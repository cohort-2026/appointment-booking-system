import { Router } from "express";
import { createReview } from "../controllers/review.controller.js";
import { authenticate, requireRole } from "../middleware/auth.middleware.js";

const router: ReturnType<typeof Router> = Router();

router.post("/", authenticate, requireRole("CUSTOMER"), createReview);

export default router;
