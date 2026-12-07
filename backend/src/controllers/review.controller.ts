import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import prisma from "../lib/prisma.js";

export const createReview = async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body as Record<string, unknown> | null;
  const appointmentId = typeof body?.appointmentId === "string" ? body.appointmentId.trim() : "";
  const rating = body?.rating;
  const comment = body?.comment;

  if (!body || typeof body !== "object" || Array.isArray(body) ||
      !appointmentId || typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5 ||
      (comment !== undefined && comment !== null &&
        (typeof comment !== "string" || Array.from(comment).length > 1000))) {
    return res.status(400).json({ success: false, message: "Provide an appointment, a rating from 1 to 5, and a comment of at most 1000 characters." });
  }

  try {
    const appointment = await prisma.appointment.findFirst({
      where: { id: appointmentId, customerId: req.user!.userId },
      select: { id: true, status: true, businessId: true, soleProviderId: true, staffId: true },
    });
    if (!appointment) return res.status(404).json({ success: false, message: "Appointment not found." });
    if (appointment.status !== "COMPLETED") {
      return res.status(400).json({ success: false, message: "You can only review completed appointments." });
    }

    const review = await prisma.review.create({
      data: {
        appointmentId: appointment.id,
        customerId: req.user!.userId,
        businessId: appointment.businessId,
        soleProviderId: appointment.soleProviderId,
        staffId: appointment.staffId,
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
