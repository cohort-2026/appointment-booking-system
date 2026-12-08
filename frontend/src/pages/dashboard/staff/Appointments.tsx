import { useSearchParams } from "react-router-dom";
import { StatusBadge, type AppointmentStatus } from "../../../components/appointment/status-badge";
import toast from "react-hot-toast";
import BusinessCalendar from "../../../components/calendar/BusinessCalendar";
import AppointmentDialog from "../../../components/calendar/AppointmentDialog";
import AppointmentHistoryDrawer from "../../../components/booking/AppointmentHistoryDrawer";
import { useEffect, useMemo, useState } from "react";
import {
  fetchStaffAppointments,
  type StaffAppointment,
} from "../../../services/staff";

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    timeZone: "Africa/Johannesburg", hourCycle: "h23",
  }).format(new Date(value)) + " SAST";
}

function formatBookingDate(value: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Johannesburg",
  }).format(new Date(value));
}

const INITIAL_NOW = Date.now();

export default function StaffAppointments() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [appointments, setAppointments] = useState<StaffAppointment[]>([]);
  const display = searchParams.get("view") === "calendar" ? "CALENDAR" : "LIST";
  const [selected, setSelected] = useState<StaffAppointment | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<"UPCOMING" | "HISTORY">("UPCOMING");
  const [refreshKey, setRefreshKey] = useState(0);
  const [now, setNow] = useState(INITIAL_NOW);
  function refreshAppointments() { setLoading(true); setRefreshKey(key => key + 1); }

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
        <div><p className="text-xs font-semibold uppercase tracking-widest text-sky-700">Staff account</p><h1 className="mt-2 font-heading text-3xl font-bold tracking-tight">My diary</h1><p className="mt-1 text-sm text-slate-600">Appointments assigned to your staff account.</p></div>
        <div className="flex flex-wrap gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1" role="group" aria-label="Diary view">
            {(["LIST", "CALENDAR"] as const).map(item => <button key={item} type="button" aria-pressed={display === item} onClick={() => { setSearchParams(item === "CALENDAR" ? { view: "calendar" } : {}, { replace: true }); }}
              className={`rounded-md px-3 py-2 text-sm font-semibold ${display === item ? "bg-sky-50 text-sky-800 ring-1 ring-sky-200" : "text-slate-600"}`}>{item === "LIST" ? "List" : "Calendar"}</button>)}
          </div>
          {display === "LIST" && <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          {(["UPCOMING", "HISTORY"] as const).map((item) => (
            <button key={item} type="button" onClick={() => setView(item)} className={`rounded-md px-3 py-2 text-sm font-semibold ${view === item ? "bg-sky-50 text-sky-800 ring-1 ring-sky-200" : "text-slate-600 hover:bg-slate-50"}`}>
              {item === "UPCOMING" ? `Upcoming (${upcomingCount})` : `History (${historyCount})`}
            </button>
          ))}
          </div>}
        </div>
      </div>

      {display === "CALENDAR" ? <BusinessCalendar role="staff" onChanged={refreshAppointments} /> : <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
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
                      <StatusBadge status={appointment.status.toLowerCase().replaceAll("_", "-") as AppointmentStatus} />
                      <button type="button" disabled={!appointment.canReschedule} title={appointment.rescheduleBlockReason ?? undefined}
                        onClick={() => setSelected(appointment)} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50">Reschedule</button>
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
      </section>}
      {selected && <AppointmentDialog role="staff" appointment={{ ...selected, staffId: selected.staffId ?? "", serviceName: selected.service }}
        staffName="You" onClose={() => setSelected(null)} onChanged={refreshAppointments} />}
    </div>
  );
}
