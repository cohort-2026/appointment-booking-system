import type { Request, Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import prisma from "../lib/prisma.js";
import { verifyReviewRequestToken } from "../lib/review-request-token.js";

const REVIEW_EDIT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export const createReview = async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body as Record<string, unknown> | null;
  const appointmentId = typeof body?.appointmentId === "string" ? body.appointmentId.trim() : "";
  const rating = body?.rating;
  const comment = body?.comment;

  if (!body || typeof body !== "object" || Array.isArray(body) ||
      !appointmentId || typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5 ||
      (comment !== undefined && comment !== null &&
        (typeof comment !== "string" || Array.from(comment).length > 500))) {
    return res.status(400).json({ success: false, message: "Provide an appointment, a rating from 1 to 5, and a comment of at most 500 characters." });
  }

  try {
    const appointment = await prisma.appointment.findFirst({
      where: { id: appointmentId, customerId: req.user!.userId },
      select: { id: true, status: true },
    });
    if (!appointment) return res.status(404).json({ success: false, message: "Appointment not found." });
    if (appointment.status !== "COMPLETED") {
      return res.status(400).json({ success: false, message: "You can only review completed appointments." });
    }

    const review = await prisma.review.create({
      data: {
        appointmentId: appointment.id,
        rating,
        comment: typeof comment === "string" ? comment.trim() || null : null,
      },
      select: { id: true, rating: true, comment: true, createdAt: true },
    });

    return res.status(201).json({ success: true, review });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      return res.status(409).json({ success: false, message: "You have already reviewed this appointment." });
    }
    console.error("Review creation error:", error);
    return res.status(500).json({ success: false, message: "Could not create review." });
  }
};

export const updateReview = async (req: AuthenticatedRequest, res: Response) => {
  const id = typeof req.params.id === "string" ? req.params.id : "";
  const rating = req.body?.rating;
  const comment = req.body?.comment;
  if (!id || typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5 ||
      (comment !== undefined && comment !== null && (typeof comment !== "string" || Array.from(comment).length > 500)))
    return res.status(400).json({ success: false, message: "Provide a rating from 1 to 5 and a comment of at most 500 characters." });
  try {
    const review = await prisma.review.findFirst({ where: { id, appointment: { customerId: req.user!.userId } },
      include: { appointment: { select: { status: true } } } });
    if (!review) return res.status(404).json({ success: false, message: "Review not found." });
    if (review.appointment.status !== "COMPLETED")
      return res.status(409).json({ success: false, message: "Only reviews of completed appointments can be edited." });
    if (Date.now() - review.createdAt.getTime() > REVIEW_EDIT_WINDOW_MS)
      return res.status(409).json({ success: false, message: "The 30-day review editing window has ended." });
    const updated = await prisma.review.update({ where: { id }, data: { rating, comment: typeof comment === "string" ? comment.trim() || null : null },
      select: { id: true, rating: true, comment: true, createdAt: true, updatedAt: true } });
    return res.json({ success: true, review: updated });
  } catch (error) {
    console.error("Review update failed", error);
    return res.status(500).json({ success: false, message: "Could not update review." });
  }
};

export const getReviewRequest = async (req: Request, res: Response) => {
  const token = typeof req.params.token === "string" ? req.params.token : "";
  const claims = verifyReviewRequestToken(token);
  if (!claims) return res.status(410).json({ success: false, message: "This review link is invalid or has expired." });
  try {
    const appointment = await prisma.appointment.findFirst({ where: { id: claims.appointmentId, customerId: claims.customerId,
      status: "COMPLETED", reviewRequestSentAt: { not: null } }, select: { id: true, scheduledStart: true, review: { select: { id: true } },
      service: { select: { name: true } }, business: { select: { name: true } }, soleProvider: { select: { displayName: true } } } });
    if (!appointment) return res.status(410).json({ success: false, message: "This review link is no longer available." });
    if (appointment.review) return res.status(409).json({ success: false, message: "This appointment has already been reviewed." });
    return res.json({ success: true, appointment: { id: appointment.id, service: appointment.service.name,
      provider: appointment.business?.name ?? appointment.soleProvider?.displayName ?? "Provider", startsAt: appointment.scheduledStart } });
  } catch (error) {
    console.error("Review link lookup failed", error);
    return res.status(500).json({ success: false, message: "Unable to load this review link." });
  }
};

export const createReviewFromRequest = async (req: Request, res: Response) => {
  const token = typeof req.params.token === "string" ? req.params.token : "";
  const claims = verifyReviewRequestToken(token);
  const rating = req.body?.rating;
  const comment = req.body?.comment;
  if (!claims) return res.status(410).json({ success: false, message: "This review link is invalid or has expired." });
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5 ||
      (comment !== undefined && comment !== null && (typeof comment !== "string" || Array.from(comment).length > 500)))
    return res.status(400).json({ success: false, message: "Provide a rating from 1 to 5 and a comment of at most 500 characters." });
  try {
    const appointment = await prisma.appointment.findFirst({ where: { id: claims.appointmentId, customerId: claims.customerId,
      status: "COMPLETED", reviewRequestSentAt: { not: null } }, select: { id: true, review: { select: { id: true } } } });
    if (!appointment) return res.status(410).json({ success: false, message: "This review link is no longer available." });
    if (appointment.review) return res.status(409).json({ success: false, message: "This appointment has already been reviewed." });
    const review = await prisma.review.create({ data: { appointmentId: appointment.id, rating, comment: typeof comment === "string" ? comment.trim() || null : null },
      select: { id: true, rating: true, comment: true, createdAt: true } });
    return res.status(201).json({ success: true, review });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002")
      return res.status(409).json({ success: false, message: "This appointment has already been reviewed." });
    console.error("Review request submission failed", error);
    return res.status(500).json({ success: false, message: "Could not submit review." });
  }
};
