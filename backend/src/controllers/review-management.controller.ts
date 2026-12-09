import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import prisma from "../lib/prisma.js";

type WorkspaceKind = "business" | "provider";
const reviewSelect = {
  id: true, rating: true, comment: true, ownerReply: true, repliedAt: true, hidden: true, hiddenReason: true, createdAt: true,
  appointment: { select: { id: true, scheduledStart: true, service: { select: { name: true } }, customer: { select: { firstName: true, lastName: true } } } },
} as const;

async function workspaceWhere(userId: string, kind: WorkspaceKind) {
  if (kind === "business") {
    const business = await prisma.business.findUnique({ where: { ownerUserId: userId }, select: { id: true } });
    return business ? { businessId: business.id } : null;
  }
  const provider = await prisma.soleProvider.findUnique({ where: { userId }, select: { id: true } });
  return provider ? { soleProviderId: provider.id } : null;
}

export function listWorkspaceReviews(kind: WorkspaceKind) {
  return async (req: AuthenticatedRequest, res: Response) => {
    try {
      const scope = await workspaceWhere(req.user!.userId, kind);
      if (!scope) return res.status(404).json({ success: false, message: "Provider profile not found" });
      const reviews = await prisma.review.findMany({ where: { appointment: scope }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 200, select: reviewSelect });
      return res.json({ success: true, reviews });
    } catch (error) {
      console.error("Workspace review list failed", error);
      return res.status(500).json({ success: false, message: "Unable to load reviews" });
    }
  };
}

export function replyToReview(kind: WorkspaceKind) {
  return async (req: AuthenticatedRequest, res: Response) => {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    const body = req.body?.reply;
    if (typeof body !== "string" || !body.trim() || Array.from(body.trim()).length > 500)
      return res.status(400).json({ success: false, message: "A reply of 1 to 500 characters is required" });
    try {
      const scope = await workspaceWhere(req.user!.userId, kind);
      if (!scope) return res.status(404).json({ success: false, message: "Provider profile not found" });
      const existing = await prisma.review.findFirst({ where: { id, hidden: false, appointment: scope }, select: { id: true } });
      if (!existing) return res.status(404).json({ success: false, message: "Review not found" });
      const review = await prisma.review.update({ where: { id }, data: { ownerReply: body.trim(), repliedAt: new Date() }, select: { id: true, ownerReply: true, repliedAt: true } });
      return res.json({ success: true, review });
    } catch (error) {
      console.error("Review reply failed", error);
      return res.status(500).json({ success: false, message: "Unable to save review reply" });
    }
  };
}

export const listAdminReviews = async (req: AuthenticatedRequest, res: Response) => {
  const page = Number(req.query.page ?? 1), pageSize = Number(req.query.pageSize ?? 20);
  const hiddenValue = req.query.hidden;
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 ||
      (hiddenValue !== undefined && hiddenValue !== "true" && hiddenValue !== "false"))
    return res.status(400).json({ success: false, message: "Invalid review pagination or hidden filter" });
  try {
    const where = hiddenValue === undefined ? {} : { hidden: hiddenValue === "true" };
    const [reviews, total] = await Promise.all([
      prisma.review.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize, select: reviewSelect }),
      prisma.review.count({ where }),
    ]);
    return res.json({ success: true, reviews, pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } });
  } catch (error) {
    console.error("Admin review list failed", error);
    return res.status(500).json({ success: false, message: "Unable to load reviews" });
  }
};

export const moderateReview = async (req: AuthenticatedRequest, res: Response) => {
  const id = typeof req.params.id === "string" ? req.params.id : "";
  const hidden = req.body?.hidden;
  const reason = req.body?.reason;
  if (typeof hidden !== "boolean" || (reason !== undefined && (typeof reason !== "string" || Array.from(reason).length > 500)) ||
      (hidden && (typeof reason !== "string" || !reason.trim())))
    return res.status(400).json({ success: false, message: "Choose a hidden state and provide a reason when hiding a review" });
  try {
    const existing = await prisma.review.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return res.status(404).json({ success: false, message: "Review not found" });
    const review = await prisma.review.update({ where: { id }, data: {
      hidden, hiddenReason: hidden ? (reason as string).trim() : null, hiddenByUserId: hidden ? req.user!.userId : null,
    }, select: { id: true, hidden: true, hiddenReason: true, hiddenByUserId: true, updatedAt: true } });
    return res.json({ success: true, review });
  } catch (error) {
    console.error("Review moderation failed", error);
    return res.status(500).json({ success: false, message: "Unable to moderate review" });
  }
};