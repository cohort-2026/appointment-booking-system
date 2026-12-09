import { useEffect, useState } from "react";
import { Button } from "../../../components/ui/button";
import { StatusBadge, type AppointmentStatus } from "../../../components/appointment/status-badge";
import { Link } from "react-router-dom";
import AppointmentHistoryDrawer from "../../../components/booking/AppointmentHistoryDrawer";
import { fetchStaffDashboard, type StaffDashboardResponse } from "../../../services/staff";

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
    timeZone: "Africa/Johannesburg",
  }).format(new Date(value));
}

function formatBookingDate(value: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Johannesburg",
  }).format(new Date(value));
}

export default function StaffOverview() {
  const [data, setData] = useState<StaffDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void fetchStaffDashboard()
      .then((response) => { if (active) setData(response); })
      .catch((failure: unknown) => { if (active) setError(failure instanceof Error ? failure.message : "Unable to load your dashboard."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload]);

  if (loading) return <div className="animate-pulse space-y-4" role="status" aria-label="Loading staff dashboard"><div className="h-28 rounded-xl bg-white" /><div className="h-48 rounded-xl bg-white" /></div>;

  if (error || !data) return <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-900">
    <p>{error ?? "Unable to load your dashboard."}</p><button type="button" onClick={() => setReload(value => value + 1)} className="mt-3 rounded-md border border-red-300 px-3 py-2 text-sm font-semibold">Retry</button>
  </div>;

  return (
    <div className="mx-auto max-w-7xl">
      <section className="mb-6 rounded-2xl bg-gradient-to-r from-[#071827] via-[#09243a] to-[#064b5c] p-6 text-white sm:p-8">
        <p className="text-sm font-semibold text-sky-300">{data?.staff.title ?? "Team member"} · {data?.staff.businessName}</p>
        <h1 className="mt-2 font-heading text-3xl font-bold tracking-tight">Welcome back, {data?.staff.firstName}</h1>
        <p className="mt-2 text-sm text-slate-300">Your appointments and working hours at a glance.</p>
        <div className="mt-5 flex flex-wrap gap-2"><Button asChild className="bg-sky-400 text-slate-950 hover:bg-sky-300"><Link to="/dashboard/staff/appointments?view=calendar">Open my diary</Link></Button><Button asChild variant="outline" className="border-white/20 bg-white/5 text-white hover:bg-white/15 hover:text-white"><Link to="/dashboard/staff/availability">Working hours</Link></Button></div>
      </section>

      <section className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Today's appointments", data?.stats.todayAppointments ?? 0],
          ["Upcoming", data?.stats.upcomingAppointments ?? 0],
          ["Completed this week", data?.stats.completedAppointments ?? 0],
          ["Cancelled this week", data?.stats.cancelledAppointments ?? 0],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-sm text-slate-500">{label}</p>
            <p className="mt-2 text-3xl font-bold text-slate-900">{value}</p>
          </div>
        ))}
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-100 p-5">
          <div><h2 className="font-bold text-slate-900">Upcoming schedule</h2><p className="mt-1 text-sm text-slate-500">Your next appointments</p></div>
          <Link to="/dashboard/staff/appointments" className="text-sm font-semibold text-sky-700 hover:underline">All appointments</Link>
        </div>
        {!data?.appointments.length ? (
          <p className="p-8 text-center text-sm text-slate-500">No upcoming appointments assigned to you.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.appointments.map((appointment) => (
              <li key={appointment.id} className="flex flex-col gap-2 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{appointment.customerName}</p>
                  <p className="text-sm text-slate-500">{appointment.service} · {appointment.durationMinutes} min</p>
                  <time className="mt-1 block text-xs text-slate-500">{formatDateTime(appointment.startsAt)}</time>
                  {appointment.customerNotes && <p className="mt-1 text-xs text-amber-800">Customer booking note · {formatBookingDate(appointment.startsAt)}: {appointment.customerNotes}</p>}
                  {appointment.clientNotes.length > 0 && <p className="mt-1 text-xs text-amber-800">Private client note: {appointment.clientNotes.join(" · ")}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={appointment.status.toLowerCase().replaceAll("_", "-") as AppointmentStatus} />
                  <AppointmentHistoryDrawer role="staff" id={appointment.id} startsAt={appointment.startsAt}
                    title={`${appointment.service} · ${appointment.customerName}`} customerNotes={appointment.customerNotes}
                    details={{ customerName: appointment.customerName, service: appointment.service, durationMinutes: appointment.durationMinutes, status: appointment.status }}
                    onSaved={() => setReload(value => value + 1)}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
