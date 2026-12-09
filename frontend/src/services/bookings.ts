import { apiFetch } from "./api";

export type BookingStaffOption = { id: string; name: string };
export type BookingSlot = { 
  startsAt: string; 
  endsAt: string; 
  label: string; 
  status: "AVAILABLE" | "BOOKED"; 
  recoveryUntil?: string 
};

export type ProviderAvailabilityResponse = {
  success: boolean;
  timeZone: string;
  cancellationCutoffHours: number;
  service: { id: string; name: string; durationMinutes: number; bufferAfterMinutes: number; expectedPrice: string | null };
  staff: BookingStaffOption[];
  selectedStaffId: string | null;
  slots: BookingSlot[];
  reason?: "FULLY_BOOKED";
  unavailableReason?: string;
};

export function fetchProviderAvailability(input: {
  providerId: string;
  serviceId: string;
  date: string;
  staffId?: string;
}) {
  const query = new URLSearchParams({ serviceId: input.serviceId, date: input.date });
  if (input.staffId) query.set("staffId", input.staffId);

  return apiFetch<ProviderAvailabilityResponse>(
    `/providers/${encodeURIComponent(input.providerId)}/availability?${query.toString()}`,
  );
}

export function createAppointment(input: {
  customerNotes?: string;
  providerId: string;
  serviceId: string;
  startsAt: string;
  staffId?: string;
}) {
  return apiFetch<{
    success: boolean;
    appointment: { id: string; service: string; durationMinutes: number; startsAt: string; status: string };
  }>("/customer/appointments", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function createMultipleAppointments(input: {
  customerNotes?: string;
  providerId: string;
  serviceId: string;
  startsAt: string[];
  mode: "separate" | "combined";
  staffId?: string;
}) {
  return apiFetch<{
    success: boolean;
    appointments: { id: string; service: string; durationMinutes: number; startsAt: string; status: string }[];
  }>("/customer/appointments", { method: "POST", body: JSON.stringify(input) });
}

export type AppointmentEvent = {
  id: string; 
  type: string; 
  actor: string; 
  createdAt: string; 
  reason: string | null;
  actorUser?: { firstName: string; lastName: string | null } | null;
  oldScheduledStart: string | null; 
  newScheduledStart: string;
};

export type SavedAppointment = {
  id: string; 
  calendarUid?: string; 
  time: string; 
  endsAt: string | null; 
  service: string; 
  durationMinutes: number;
  price: string | null; 
  status: string; 
  timeZone: string; 
  customerNotes: string | null;
  providerName: string; 
  providerId: string | null; 
  staffName: string | null;
  address: string | null; 
  phone: string | null; 
  cancellationCutoffHours: number; 
  changeDeadline: string;
  canCancel: boolean; 
  canReschedule: boolean; 
  changeBlockReason: string | null; 
  events: AppointmentEvent[];
  // NEW: Added Review type for S11
  review?: {
    id: string;
    rating: number;
    comment: string | null;
    createdAt: string;
  } | null;
};

export function fetchAppointment(id: string) {
  return apiFetch<{ success: boolean; appointment: SavedAppointment }>(`/customer/appointments/${encodeURIComponent(id)}`);
}

export function fetchRescheduleOptions(id: string, date: string) {
  return apiFetch<{ success: boolean; timeZone: string; slots: BookingSlot[]; unavailableReason?: string | null }>(
    `/customer/appointments/${encodeURIComponent(id)}/reschedule-options?${new URLSearchParams({ date })}`,
  );
}

export function updateAppointment(id: string, change: { startsAt: string } | { reason?: string }) {
  const action = "startsAt" in change ? "reschedule" : "cancel";
  return apiFetch<{ success: boolean; appointment: SavedAppointment }>(
    `/customer/appointments/${encodeURIComponent(id)}/${action}`,
    { method: "PATCH", body: JSON.stringify(change) },
  );
}

// --- NEW REVIEW API FUNCTIONS ---

export function createReview(input: { appointmentId: string; rating: number; comment?: string }) {
  return apiFetch<{ success: boolean; review: { id: string; rating: number; comment: string | null } }>("/reviews", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateReview(id: string, input: { rating: number; comment?: string }) {
  return apiFetch<{ success: boolean; review: { id: string; rating: number; comment: string | null; createdAt: string; updatedAt: string } }>(
    `/reviews/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) },
  );
}

export function fetchReviewRequest(token: string) {
  return apiFetch<{ success: boolean; appointment: { id: string; service: string; provider: string; startsAt: string } }>(
    `/reviews/request/${encodeURIComponent(token)}`,
  );
}

export function submitReviewRequest(token: string, input: { rating: number; comment?: string }) {
  return apiFetch<{ success: boolean; review: { id: string; rating: number; comment: string | null } }>(
    `/reviews/request/${encodeURIComponent(token)}`, { method: "POST", body: JSON.stringify(input) },
  );
}

export function fetchProviderReviews(providerId: string) {
  return apiFetch<{
    success: boolean;
    reviews: Array<{
      id: string;
      rating: number;
      comment: string | null;
      ownerReply: string | null;
      repliedAt: string | null;
      createdAt: string;
      customer: { firstName: string; lastName: string | null };
    }>;
    averageRating: number | null;
    totalReviews: number;
  }>(`/providers/${encodeURIComponent(providerId)}/reviews`);
}
