import { randomUUID } from "node:crypto";
import prisma from "../lib/prisma.js";
import { signReviewRequestToken } from "../lib/review-request-token.js";
import { emailFrontendOrigin } from "./appointment-notification.service.js";
import { sendReviewRequestEmail } from "./email.service.js";

type Database = Pick<typeof prisma, "outboxMessage" | "appointment" | "$transaction">;

export async function processReviewRequestOutbox(
  now = new Date(),
  db: Database = prisma,
  send = sendReviewRequestEmail,
): Promise<{ attempted: number; accepted: number; failed: number; skipped: number }> {
  await db.outboxMessage.updateMany({
    where: { kind: "REVIEW_REQUEST", status: "PROCESSING", lockedAt: { lt: new Date(now.getTime() - 15 * 60_000) } },
    data: { status: "PENDING", lockedAt: null, lockToken: null, availableAt: now, lastError: "Recovered stale review request claim" },
  });
  const pending = await db.outboxMessage.findMany({
    where: { kind: "REVIEW_REQUEST", status: { in: ["PENDING", "FAILED"] }, availableAt: { lte: now } },
    orderBy: [{ availableAt: "asc" }, { id: "asc" }], take: 50,
    select: { id: true, appointmentId: true, recipient: true, scheduledStart: true, attempts: true },
  });
  let attempted = 0, accepted = 0, failed = 0, skipped = 0;
  if (!pending.length) return { attempted, accepted, failed, skipped };
  const origin = emailFrontendOrigin();
  for (const message of pending) {
    const lockToken = randomUUID();
    const claim = await db.outboxMessage.updateMany({ where: { id: message.id, kind: "REVIEW_REQUEST",
      status: { in: ["PENDING", "FAILED"] }, availableAt: { lte: now } },
    data: { status: "PROCESSING", lockedAt: now, lockToken, attempts: { increment: 1 }, lastError: null } });
    if (claim.count !== 1) continue;
    attempted++;
    try {
      const appointment = await db.appointment.findUnique({ where: { id: message.appointmentId }, select: {
        id: true, customerId: true, status: true, scheduledStart: true,
        customer: { select: { firstName: true, email: true } }, service: { select: { name: true } },
        business: { select: { name: true } }, soleProvider: { select: { displayName: true } }, review: { select: { id: true } },
      } });
      if (!appointment || appointment.status !== "COMPLETED" || appointment.review ||
          appointment.scheduledStart.getTime() !== message.scheduledStart.getTime()) {
        await db.outboxMessage.updateMany({ where: { id: message.id, status: "PROCESSING", lockToken },
          data: { status: "SKIPPED", lockedAt: null, lockToken: null, lastError: null } });
        skipped++;
        continue;
      }
      const token = signReviewRequestToken({ appointmentId: appointment.id, customerId: appointment.customerId });
      const url = new URL(`/review/${encodeURIComponent(token)}`, origin).toString();
      await send({ to: appointment.customer.email, firstName: appointment.customer.firstName,
        serviceName: appointment.service.name, providerName: appointment.business?.name ?? appointment.soleProvider?.displayName ?? "Provider", reviewUrl: url });
      await db.$transaction(async tx => {
        await tx.appointment.updateMany({ where: { id: appointment.id, status: "COMPLETED", scheduledStart: message.scheduledStart, review: { is: null } }, data: { reviewRequestSentAt: now } });
        await tx.outboxMessage.updateMany({ where: { id: message.id, status: "PROCESSING", lockToken },
          data: { status: "SENT", sentAt: now, lockedAt: null, lockToken: null, lastError: null } });
      });
      accepted++;
    } catch (error) {
      const delayMinutes = Math.min(60, 2 ** Math.min(message.attempts, 6));
      await db.outboxMessage.updateMany({ where: { id: message.id, status: "PROCESSING", lockToken }, data: {
        status: "FAILED", lockedAt: null, lockToken: null, availableAt: new Date(now.getTime() + delayMinutes * 60_000),
        lastError: error instanceof Error ? error.message.slice(0, 1000) : "Review request delivery failed",
      } });
      failed++;
    }
  }
  return { attempted, accepted, failed, skipped };
}