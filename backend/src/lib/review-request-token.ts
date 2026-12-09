import jwt, { type JwtPayload } from "jsonwebtoken";

const REVIEW_REQUEST_PURPOSE = "appointment-review";

export function signReviewRequestToken(input: { appointmentId: string; customerId: string }) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("Review request signing is not configured");
  return jwt.sign({ purpose: REVIEW_REQUEST_PURPOSE, appointmentId: input.appointmentId, customerId: input.customerId }, secret, { expiresIn: "7d" });
}

export function verifyReviewRequestToken(token: string): { appointmentId: string; customerId: string } | null {
  const secret = process.env.JWT_SECRET;
  if (!secret) return null;
  try {
    const payload = jwt.verify(token, secret) as JwtPayload;
    if (payload.purpose !== REVIEW_REQUEST_PURPOSE || typeof payload.appointmentId !== "string" || typeof payload.customerId !== "string") return null;
    return { appointmentId: payload.appointmentId, customerId: payload.customerId };
  } catch {
    return null;
  }
}