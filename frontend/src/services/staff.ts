import { apiFetch } from "./api";

export type StaffAppointmentStatus = "CONFIRMED" | "RESCHEDULED" | "COMPLETED" | "CANCELLED" | "NO_SHOW";

export type StaffAppointment = {
  id: string;
  startsAt: string;
  endsAt: string;
  staffId: string | null;
  rescheduleCount: number;
  canReschedule: boolean;
  rescheduleBlockReason: string | null;
  status: StaffAppointmentStatus;
  customerName: string;
  customerNotes: string | null;
  clientNotes: string[];
  service: string;
  durationMinutes: number;
};

export type StaffAvailabilityRule = {
  id?: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  active: boolean;
};

export type StaffProfile = {
  id: string;
  email: string;
  firstName: string;
  lastName: string | null;
  phone: string | null;
  title: string | null;
  businessName: string;
};

export type StaffDashboardResponse = {
  success: boolean;
  staff: { id: string; title: string | null; businessName: string; firstName: string; lastName: string | null };
  stats: {
    todayAppointments: number;
    upcomingAppointments: number;
    completedAppointments: number;
    cancelledAppointments: number;
  };
  appointments: StaffAppointment[];
  todayAppointments: StaffAppointment[];
};

export function fetchStaffDashboard() {
  return apiFetch<StaffDashboardResponse>("/staff/dashboard");
}

export function fetchStaffAppointments() {
  return apiFetch<{ success: boolean; appointments: StaffAppointment[] }>("/staff/appointments");
}

export function updateStaffAppointmentStatus(id: string, status: "COMPLETED" | "NO_SHOW") {
  return apiFetch<{ success: boolean; message: string }>(`/staff/appointments/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export type StaffHoursResponse = {
  success: boolean;
  schedule: StaffAvailabilityRule[];
  businessSchedule: StaffAvailabilityRule[];
  inheritsBusinessSchedule: boolean;
};

export function fetchStaffAvailability() {
  return apiFetch<StaffHoursResponse>("/staff/availability");
}

export function saveStaffAvailability(availability: StaffAvailabilityRule[], inheritsBusinessSchedule = availability.length === 0) {
  return apiFetch<StaffHoursResponse>("/staff/availability", {
    method: "PUT",
    body: JSON.stringify({ availability, inheritsBusinessSchedule }),
  });
}

export function fetchStaffProfile() {
  return apiFetch<{ success: boolean; profile: StaffProfile }>("/staff/profile");
}

export function updateStaffProfile(payload: Pick<StaffProfile, "firstName" | "lastName" | "phone">) {
  return apiFetch<{ success: boolean; profile: StaffProfile }>("/staff/profile", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export type StaffTimeOffEntry = { id: string; startsAt: string; endsAt: string; reason: string | null };

export function fetchStaffTimeOff(from: string, to: string) {
  return apiFetch<{ success: boolean; timeZone: string; timeOff: StaffTimeOffEntry[] }>(
    `/staff/time-off?${new URLSearchParams({ from, to })}`,
  );
}

export function createStaffTimeOff(payload: { startsAt: string; endsAt: string; reason: string }) {
  return apiFetch<{ success: boolean; timeOff: StaffTimeOffEntry }>("/staff/time-off", { method: "POST", body: JSON.stringify(payload) });
}

export function deleteStaffTimeOff(id: string) {
  return apiFetch<{ success: boolean }>(`/staff/time-off/${encodeURIComponent(id)}`, { method: "DELETE" });
}
