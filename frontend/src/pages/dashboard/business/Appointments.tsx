import { ErrorState } from "../../../components/ui/error-state";
import { sastDate, formatSast } from "../../../lib/bookingTime";
import AppointmentHistoryDrawer from "../../../components/booking/AppointmentHistoryDrawer";
import BusinessCalendar from "../../../components/calendar/BusinessCalendar";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { useAuth } from "../../../hooks/useAuth";
import { apiFetch } from "../../../services/api";
import { Card } from "@/components/ui/card";


// --- Vector Icons ---
const Icons = {
  Search: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" x2="16.65" y1="21" y2="16.65" />
    </svg>
  ),
};

export type AppointmentStatus = "CONFIRMED" | "COMPLETED" | "CANCELLED" | "NO_SHOW" | "RESCHEDULED";

export type BusinessAppointment = {
  id: string;
  time: string;
  customerName: string;
  customerPhone?: string;
  service: string;
  staffName: string | null;
  status: AppointmentStatus;
  price?: number;
  durationMinutes?: number;
  customerNotes?: string | null;
};


export default function BusinessAppointments() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, loading } = useAuth();

  const [appointments, setAppointments] = useState<BusinessAppointment[]>([]);
  const [activeTab, setActiveTab] = useState<"TODAY" | "UPCOMING" | "HISTORY">("TODAY");
  const [selectedStaff, setSelectedStaff] = useState<string>("ALL");
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fetching, setFetching] = useState(true);
  const view = searchParams.get("view") === "calendar" ? "CALENDAR" : "LIST";
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!user) return;

    if (user.role !== "BUSINESS_OWNER") {
      navigate("/login", { replace: true });
      return;
    }

    const fetchAppointments = async () => {
      setFetching(true);
      setLoadError(null);
      try {
        const response = await apiFetch<{
          success: boolean;
          appointments?: BusinessAppointment[];
        }>("/business/appointments");

        setAppointments(response.appointments ?? []);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : "Unable to load this page.");
        console.warn("Could not load appointments from backend:", err);
        toast.error(err instanceof Error ? err.message : "Could not load appointments.");
      } finally {
        setFetching(false);
      }
    };

    void fetchAppointments();
  }, [user, navigate, reloadKey]);

  // Unique staff list for filter
  const staffOptions = useMemo(() => {
    const names = new Set<string>();
    appointments.forEach((a) => {
      if (a.staffName) names.add(a.staffName);
    });
    return ["ALL", ...Array.from(names)];
  }, [appointments]);

  // Filtered Appointments
  const filteredAppointments = useMemo(() => {
    const startOfToday = Date.parse(sastDate() + "T00:00:00+02:00");
    const endOfToday = startOfToday + 86400000;
    const query = searchQuery.toLowerCase().trim();

    return appointments.filter((a) => {
      const apptTime = new Date(a.time).getTime();

      // Tab filter
      let matchesTab = true;
      if (activeTab === "TODAY") {
        matchesTab = a.status !== "CANCELLED" && apptTime >= startOfToday && apptTime < endOfToday;
      } else if (activeTab === "UPCOMING") {
        matchesTab = apptTime >= endOfToday && ["CONFIRMED", "RESCHEDULED"].includes(a.status);
      } else if (activeTab === "HISTORY") {
        matchesTab = apptTime < startOfToday || !["CONFIRMED", "RESCHEDULED"].includes(a.status);
      }

      // Staff filter
      const matchesStaff = selectedStaff === "ALL" || a.staffName === selectedStaff;

      // Status filter dropdown
      const matchesStatus =
        selectedStatusFilter === "ALL" || a.status === selectedStatusFilter;

      // Text search
      const matchesSearch =
        a.customerName.toLowerCase().includes(query) ||
        a.service.toLowerCase().includes(query) ||
        (a.staffName ?? "").toLowerCase().includes(query);

      return matchesTab && matchesStaff && matchesStatus && matchesSearch;
    });
  }, [appointments, activeTab, selectedStaff, selectedStatusFilter, searchQuery]);

  // Non-blocking guard
  if (loading || !user) {
    return null;
  }

  if (loadError) return <ErrorState message={loadError} onRetry={() => setReloadKey(value => value + 1)} />;

  return (
    <div className="text-foreground">
      <div>
        <div className="space-y-6">
          <div><p className="text-xs font-semibold uppercase tracking-widest text-sky-700">Business account</p><h1 className="mt-2 font-heading text-3xl font-bold tracking-tight">Appointments</h1><p className="mt-2 text-sm text-muted-foreground">Manage your team’s appointments and calendar.</p></div>
          {/* View toggle: list or calendar */}
          <div className="mb-4 inline-flex rounded-lg bg-slate-100 p-1" role="group" aria-label="Appointments view">
            {(["LIST", "CALENDAR"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => { setSearchParams(v === "CALENDAR" ? { view: "calendar" } : {}, { replace: true }); }}
                aria-pressed={view === v}
                className={`rounded-lg px-4 py-2 text-xs font-bold transition ${
                  view === v ? "bg-white text-slate-900 shadow-xs" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {v === "LIST" ? "List" : "Calendar"}
              </button>
            ))}
          </div>

          {view === "CALENDAR" ? (
            <BusinessCalendar onChanged={() => setReloadKey((key) => key + 1)} />
          ) : (
            <>
              {/* Filter Bar */}
              <Card className="mb-6 gap-0 overflow-hidden rounded-lg py-0 shadow-sm">
                <div aria-hidden="true" className="h-1.5 shrink-0 bg-primary" />
                <section className="flex flex-col gap-4 bg-sky-50/50 p-4 md:flex-row md:items-center md:justify-between">
                  {/* View Tabs */}
                  <div className="flex flex-wrap gap-1.5 rounded-lg bg-slate-100 p-1">
                    {(["TODAY", "UPCOMING", "HISTORY"] as const).map((tab) => (
                      <button
                        key={tab}
                        onClick={() => setActiveTab(tab)}
                        className={`rounded-lg px-4 py-2 text-xs font-bold transition ${
                          activeTab === tab
                            ? "bg-white text-slate-900 shadow-xs"
                            : "text-slate-500 hover:text-slate-800"
                        }`}
                      >
                        {tab === "TODAY" ? "Today" : tab === "UPCOMING" ? "Upcoming" : "Past & History"}
                      </button>
                    ))}
                  </div>

                  {/* Staff, Status, & Search Controls */}
                  <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
                    {/* Staff Filter */}
                    <div className="w-full sm:w-44">
                      <select
                        value={selectedStaff}
                        onChange={(e) => setSelectedStaff(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-[#0EA5E9]"
                      >
                        {staffOptions.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt === "ALL" ? "All Providers" : opt}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Status Filter */}
                    <div className="w-full sm:w-36">
                      <select
                        value={selectedStatusFilter}
                        onChange={(e) => setSelectedStatusFilter(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-[#0EA5E9]"
                      >
                        <option value="ALL">All Statuses</option>
                        <option value="CONFIRMED">Confirmed</option>
                        <option value="COMPLETED">Completed</option>
                        <option value="NO_SHOW">No-Show</option>
                        <option value="CANCELLED">Cancelled</option>
                      </select>
                    </div>

                    {/* Search Bar */}
                    <div className="relative w-full sm:w-56">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
                        <Icons.Search />
                      </span>
                      <input
                        type="text"
                        placeholder="Search customer..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/60 py-2 pl-9 pr-3 text-sm text-slate-800 outline-none focus:border-[#0EA5E9]"
                      />
                    </div>
                  </div>
                </section>
              </Card>

              {/* Appointments Table with Skeletons */}
              <Card className="gap-0 overflow-hidden rounded-lg py-0 shadow-sm">
                <div aria-hidden="true" className="h-1.5 shrink-0 bg-primary" />
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-sky-50/50 text-xs font-bold uppercase tracking-wider text-slate-500">
                        <th className="px-6 py-4">Time &amp; Date</th>
                        <th className="px-6 py-4">Customer</th>
                        <th className="px-6 py-4">Service</th>
                        <th className="px-6 py-4">Assigned Provider</th>
                        <th className="px-6 py-4 text-right">Status / Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {fetching ? (
                        // Skeleton Rows
                        Array.from({ length: 4 }).map((_, i) => (
                          <tr key={i} className="animate-pulse">
                            <td className="px-6 py-4">
                              <div className="space-y-1.5">
                                <div className="h-4 w-16 rounded bg-slate-200" />
                                <div className="h-3 w-24 rounded bg-slate-100" />
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <div className="space-y-1.5">
                                <div className="h-4 w-28 rounded bg-slate-200" />
                                <div className="h-3 w-20 rounded bg-slate-100" />
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <div className="space-y-1.5">
                                <div className="h-4 w-24 rounded bg-slate-200" />
                                <div className="h-3 w-14 rounded bg-slate-100" />
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <div className="h-4 w-24 rounded bg-slate-200" />
                            </td>
                            <td className="px-6 py-4 text-right">
                              <div className="ml-auto h-8 w-32 rounded-xl bg-slate-200" />
                            </td>
                          </tr>
                        ))
                      ) : filteredAppointments.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-12 text-center text-sm text-slate-500">
                            No appointments found in this view.
                          </td>
                        </tr>
                      ) : (
                        filteredAppointments.map((appt) => {
                          return (
                            <tr key={appt.id} className="transition hover:bg-slate-50/50">
                              {/* Time */}
                              <td className="px-6 py-4">
                                <p className="font-bold text-slate-900">
                                  {formatSast(appt.time)}
                                </p>
                              </td>

                              {/* Customer */}
                              <td className="px-6 py-4">
                                <p className="font-semibold text-slate-900">{appt.customerName}</p>
                                <p className="text-xs text-slate-400">{appt.customerPhone || "Online Client"}</p>
                              </td>

                              {/* Service */}
                              <td className="px-6 py-4">
                                <p className="font-medium text-slate-800">{appt.service}</p>
                                <p className="text-xs text-slate-400">R{appt.price ?? 0}</p>
                                {appt.customerNotes && <p className="mt-1 max-w-xs whitespace-pre-wrap text-xs text-amber-800">Customer booking note: {appt.customerNotes}</p>}
                              </td>

                              {/* Provider */}
                              <td className="px-6 py-4">
                                <div className="flex items-center gap-2">
                                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-sky-100 text-xs font-bold text-sky-800">
                                    {appt.staffName ? appt.staffName.charAt(0) : "?"}
                                  </span>
                                  <span className="text-xs font-semibold text-slate-700">
                                    {appt.staffName ?? "Unassigned"}
                                  </span>
                                </div>
                              </td>

                              <td className="px-6 py-4 text-right">
                                <div className="inline-flex items-center gap-2">
                                  <span className="capitalize">{appt.status.toLowerCase().replaceAll("_", " ")}</span>
                                  <AppointmentHistoryDrawer role="business" id={appt.id} startsAt={appt.time}
                                    title={`${appt.service} · ${appt.customerName}`} customerNotes={appt.customerNotes} onSaved={status =>
                                      setAppointments(current => current.map(item => item.id === appt.id ? { ...item, status } : item))}
                                  />
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}
        </div>

      </div>
    </div>
  );
}
