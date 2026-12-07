import { Router } from "express";
import { exportAnalyticsCsv, getAnalytics } from "../controllers/analytics.controller.js";
import { authenticate, requireRole } from "../middleware/auth.middleware.js";

export function analyticsRoutes(kind: "business" | "provider"): ReturnType<typeof Router> {
  const router: ReturnType<typeof Router> = Router();
  router.get("/analytics.csv", authenticate, requireRole(kind === "business" ? "BUSINESS_OWNER" : "SOLE_PROVIDER"), exportAnalyticsCsv(kind));
  router.get("/analytics", authenticate, requireRole(kind === "business" ? "BUSINESS_OWNER" : "SOLE_PROVIDER"), getAnalytics(kind));
  return router;
}
