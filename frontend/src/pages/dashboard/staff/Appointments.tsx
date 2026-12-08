import toast from "react-hot-toast";
import AppointmentHistoryDrawer from "../../../components/booking/AppointmentHistoryDrawer";
import { useEffect, useMemo, useState } from "react";
import {
  fetchStaffAppointments,
  type StaffAppointment,
} from "../../../services/staff";

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  }).format(new Date(value));
}

function formatBookingDate(value: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Johannesburg",
  }).format(new Date(value));
}

const INITIAL_NOW = Date.now();

export default function StaffAppointments() {
  const [appointments, setAppointments] = useState<StaffAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<"UPCOMING" | "HISTORY">("UPCOMING");
  const [refreshKey, setRefreshKey] = useState(0);
  const [now, setNow] = useState(INITIAL_NOW);

  useEffect(() => {
    let active = true;
    void fetchStaffAppointments()
      .then(response => { if (active) { setAppointments(response.appointments ?? []); setLoadError(null); } })
      .catch((error: unknown) => {
        if (!active) return;
        const message = error instanceof Error ? error.message : "Unable to load appointments.";
        setLoadError(message);
        toast.error(message);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refreshKey]);

  useEffect(() => {
    const refreshOnFocus = () => { setLoading(true); setRefreshKey(key => key + 1); };
    window.addEventListener("focus", refreshOnFocus);
    return () => window.removeEventListener("focus", refreshOnFocus);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const filtered = useMemo(() => {
    return appointments.filter((appointment) => {
      const isActive = appointment.status === "CONFIRMED" || appointment.status === "RESCHEDULED";
      return view === "UPCOMING"
        ? isActive && new Date(appointment.startsAt).getTime() >= now
        : !isActive || new Date(appointment.startsAt).getTime() < now;
    }).sort((a, b) => {
      const difference = new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
      return view === "UPCOMING" ? difference : -difference;
    });
  }, [appointments, view, now]);

  const upcomingCount = appointments.filter((appointment) =>
    (appointment.status === "CONFIRMED" || appointment.status === "RESCHEDULED") &&
    new Date(appointment.startsAt).getTime() >= now,
  ).length;
  const historyCount = appointments.length - upcomingCount;

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div><h2 className="font-[Clash_Display] text-2xl font-bold text-slate-950">My appointments</h2><p className="mt-1 text-sm text-slate-600">Appointments assigned to your staff account.</p></div>
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          {(["UPCOMING", "HISTORY"] as const).map((item) => (
            <button key={item} type="button" onClick={() => setView(item)} className={`rounded-md px-3 py-2 text-sm font-semibold ${view === item ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"}`}>
              {item === "UPCOMING" ? `Upcoming (${upcomingCount})` : `History (${historyCount})`}
            </button>
          ))}
        </div>
      </div>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loadError ? (
          <div className="flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-rose-700" role="alert">Could not fetch staff appointments: {loadError}</p>
            <button type="button" onClick={() => { setLoading(true); setRefreshKey(key => key + 1); }} disabled={loading} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              {loading ? "Retrying..." : "Retry"}
            </button>
          </div>
        ) : loading ? <div className="space-y-3 p-6" role="status" aria-label="Loading appointments">{[0, 1, 2].map((item) => <div key={item} className="h-16 animate-pulse rounded-lg bg-slate-100" />)}</div>
          : filtered.length === 0 ? <p className="p-10 text-center text-sm text-slate-500">No {view.toLowerCase()} appointments.</p>
            : <ul className="divide-y divide-slate-100">
              {filtered.map((appointment) => {
                return (
                  <li key={appointment.id} className="flex flex-col gap-4 p-5 md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">{appointment.customerName}</p>
                      {appointment.customerNotes && <p className="mt-1 text-xs text-amber-800">Client booking note · {formatBookingDate(appointment.startsAt)}: {appointment.customerNotes}</p>}
                      {appointment.clientNotes.length > 0 && <p className="mt-1 text-xs text-amber-800">Private client note: {appointment.clientNotes.join(" · ")}</p>}
                      <p className="mt-1 text-sm text-slate-600">{appointment.service} · {appointment.durationMinutes} min</p>
                      <time className="mt-1 block text-xs text-slate-500">{formatDateTime(appointment.startsAt)}</time>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold capitalize">
                        {appointment.status.toLowerCase().replaceAll("_", " ")}
                      </span>
                      <AppointmentHistoryDrawer role="staff" id={appointment.id} startsAt={appointment.startsAt}
                        title={`${appointment.service} · ${appointment.customerName}`} customerNotes={appointment.customerNotes}
                        details={{ customerName: appointment.customerName, service: appointment.service, durationMinutes: appointment.durationMinutes, status: appointment.status }}
                        onSaved={() => { setLoading(true); setRefreshKey(key => key + 1); }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>}
      </section>
    </div>
  );
}
