import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import { useAuth } from "../../../hooks/useAuth";
import { apiFetch } from "../../../services/api";
import { DashboardSkeleton } from "@/components/dashboard/DashboardSkeleton";

type ServiceItem = {
  id: string;
  name: string;
  durationMinutes: number;
  expectedPrice: number | string | null;
  active: boolean;
};

// One block of working time, e.g. 09:00 to 12:00. A day with no intervals is a day off.
type Interval = {
  start: string;
  end: string;
};

type WeeklySchedule = Record<string, Interval[]>;

type StaffMemberDetails = {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  status: "Active" | "On leave" | "Inactive";
  assignedServiceIds: string[];
  schedule: WeeklySchedule;
};

const DAYS_OF_WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const emptySchedule = (): WeeklySchedule =>
  Object.fromEntries(DAYS_OF_WEEK.map((day) => [day, [] as Interval[]]));

const plusHour = (time: string): string => {
  const [h, m] = time.split(":").map(Number);
  return `${String(Math.min(h + 1, 23)).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};

// Quick check before saving. The backend stays the real authority on validation.
const validateSchedule = (schedule: WeeklySchedule): string | null => {
  for (const day of DAYS_OF_WEEK) {
    const sorted = [...(schedule[day] ?? [])].sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 0; i < sorted.length; i++) {
      const { start, end } = sorted[i];
      if (!start || !end) return `${day}: fill in both start and end times.`;
      if (start >= end) return `${day}: each interval must end after it starts.`;
      if (i > 0 && start < sorted[i - 1].end) return `${day}: intervals must not overlap.`;
    }
  }
  return null;
};

export default function StaffDetails() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, loading } = useAuth();

  const [staff, setStaff] = useState<StaffMemberDetails | null>(null);
  const [allServices, setAllServices] = useState<ServiceItem[]>([]);
  const [assignedIds, setAssignedIds] = useState<string[]>([]);
  const [schedule, setSchedule] = useState<WeeklySchedule>(emptySchedule);
  const [fetching, setFetching] = useState(true);
  const [savingServices, setSavingServices] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!user) return;

    if (user.role !== "BUSINESS_OWNER") {
      navigate("/login", { replace: true });
      return;
    }

    const loadData = async () => {
      setFetching(true);
      setLoadError(null);
      try {
        const [svcRes, staffRes] = await Promise.all([
          apiFetch<{ success: boolean; services: ServiceItem[] }>("/business/services"),
          apiFetch<{ success: boolean; staff: StaffMemberDetails }>(`/business/staff/${id}`),
        ]);

        setAllServices(svcRes.services ?? []);
        setStaff(staffRes.staff);
        setAssignedIds(staffRes.staff.assignedServiceIds ?? []);
        setSchedule({ ...emptySchedule(), ...(staffRes.staff.schedule ?? {}) });
      } catch (err) {
        console.error("Staff details fetch error:", err);
        setLoadError("We couldn't load this staff profile. Please try again.");
      } finally {
        setFetching(false);
      }
    };

    void loadData();
  }, [id, user, navigate, reloadKey]);

  const toggleService = (serviceId: string) => {
    setAssignedIds((prev) =>
      prev.includes(serviceId) ? prev.filter((sId) => sId !== serviceId) : [...prev, serviceId]
    );
  };

  const handleSaveServices = async () => {
    if (!staff) return;
    setSavingServices(true);
    try {
      await apiFetch(`/business/staff/${staff.id}/services`, {
        method: "PUT",
        body: JSON.stringify({ serviceIds: assignedIds }),
      });

      toast.success("Service assignments updated. Customers can now book these services.");
    } catch (err) {
      toast.error(
        err instanceof Error && err.message ? err.message : "Could not update service assignments."
      );
    } finally {
      setSavingServices(false);
    }
  };

  const toggleDay = (day: string, working: boolean) => {
    setSchedule((prev) => ({
      ...prev,
      [day]: working ? [{ start: "09:00", end: "17:00" }] : [],
    }));
  };

  const updateInterval = (day: string, index: number, patch: Partial<Interval>) => {
    setSchedule((prev) => ({
      ...prev,
      [day]: (prev[day] ?? []).map((iv, i) => (i === index ? { ...iv, ...patch } : iv)),
    }));
  };

  const addInterval = (day: string) => {
    setSchedule((prev) => {
      const current = prev[day] ?? [];
      const last = current[current.length - 1];
      const next: Interval = last
        ? { start: last.end, end: plusHour(last.end) }
        : { start: "09:00", end: "17:00" };
      return { ...prev, [day]: [...current, next] };
    });
  };

  const removeInterval = (day: string, index: number) => {
    setSchedule((prev) => ({
      ...prev,
      [day]: (prev[day] ?? []).filter((_, i) => i !== index),
    }));
  };

  const handleSaveSchedule = async () => {
    if (!staff) return;

    const problem = validateSchedule(schedule);
    if (problem) {
      toast.error(problem);
      return;
    }

    setSavingSchedule(true);
    try {
      await apiFetch(`/business/staff/${staff.id}/availability`, {
        method: "PUT",
        body: JSON.stringify({ schedule }),
      });

      toast.success("Weekly hours saved.");
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Failed to save schedule.");
    } finally {
      setSavingSchedule(false);
    }
  };

  if (loading || fetching) return <DashboardSkeleton detail label="Loading staff profile" />;
  if (loadError || !staff) {
    return (
      <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-5 text-sm text-red-800">
        <p>{loadError ?? "Staff profile could not be loaded."}</p>
        <button
          onClick={() => setReloadKey((k) => k + 1)}
          className="mt-3 rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold hover:bg-red-100"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F7FB] p-4 sm:p-6 lg:p-10 text-slate-900">
      <div className="mx-auto max-w-5xl">
        {/* Breadcrumb Navigation */}
        <div className="mb-6 flex items-center gap-2 text-sm text-slate-500">
          <Link to="/dashboard/business" className="hover:text-slate-800">Dashboard</Link>
          <span>/</span>
          <Link to="/dashboard/business/staff" className="hover:text-slate-800">Staff</Link>
          <span>/</span>
          <span className="font-semibold text-slate-900">{staff.name}</span>
        </div>

        {/* Staff Header Card */}
        <div className="mb-8 flex flex-col justify-between gap-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:flex-row md:items-center">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0EA5E9] to-[#38BDF8] text-2xl font-bold text-white shadow-sm">
              {staff.name
                .split(" ")
                .map((n) => n[0])
                .join("")
                .slice(0, 2)}
            </div>
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-bold text-slate-900">{staff.name}</h1>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    staff.status === "Active" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                  }`}
                >
                  {staff.status}
                </span>
              </div>
              <p className="text-sm font-medium text-[#0EA5E9]">{staff.role}</p>
              <p className="mt-1 text-xs text-slate-500">{staff.email} • {staff.phone}</p>
            </div>
          </div>

          <button
            onClick={() => navigate("/dashboard/business/staff")}
            className="w-fit rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            ← Back to Team Roster
          </button>
        </div>

        {/* 2-Column Settings Layout */}
        <div className="grid gap-8 lg:grid-cols-2">
          {/* Section 1: Service Qualification (StaffService) */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div>
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Service Qualifications</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Check the services this staff member is authorized to perform.
                  </p>
                </div>
                <span className="rounded-lg bg-sky-50 px-2 py-1 text-xs font-bold text-sky-700">
                  {assignedIds.length} Assigned
                </span>
              </div>

              {allServices.length === 0 ? (
                <p className="mt-6 text-sm text-slate-500">
                  No active business services available. Add services in the Service Catalog first.
                </p>
              ) : (
                <div className="mt-6 space-y-3">
                  {allServices.map((svc) => {
                    const isChecked = assignedIds.includes(svc.id);
                    return (
                      <label
                        key={svc.id}
                        className={`flex cursor-pointer items-center justify-between rounded-xl border p-4 transition ${
                          isChecked
                            ? "border-sky-300 bg-sky-50/50"
                            : "border-slate-200 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleService(svc.id)}
                            className="h-4 w-4 rounded border-slate-300 text-[#0EA5E9] focus:ring-[#0EA5E9]"
                          />
                          <div>
                            <p className="text-sm font-semibold text-slate-800">{svc.name}</p>
                            <p className="text-xs text-slate-500">{svc.durationMinutes} mins • R{svc.expectedPrice ?? 0}</p>
                          </div>
                        </div>

                        <span className="text-xs font-medium text-slate-400">
                          {isChecked ? "Eligible" : "Unassigned"}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              onClick={handleSaveServices}
              disabled={savingServices}
              className="mt-6 w-full rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#38BDF8] py-2.5 text-sm font-semibold text-white shadow-sm transition hover:shadow-md hover:brightness-105 disabled:opacity-50"
            >
              {savingServices ? "Saving..." : "Save Service Assignments"}
            </button>
          </div>

          {/* Section 2: Weekly Working Hours / Schedule (split shifts) */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Weekly Schedule</h2>
              <p className="mt-1 text-xs text-slate-500">
                Set the hours when customers can book this staff member. Add a second interval for a split shift or a break.
              </p>

              <div className="mt-6 divide-y divide-slate-100">
                {DAYS_OF_WEEK.map((day) => {
                  const intervals = schedule[day] ?? [];
                  const working = intervals.length > 0;
                  return (
                    <div key={day} className="flex flex-wrap items-start justify-between gap-3 py-3">
                      <div className="flex w-28 items-center gap-3 pt-1">
                        <input
                          type="checkbox"
                          id={`work-${day}`}
                          checked={working}
                          onChange={(e) => toggleDay(day, e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-[#0EA5E9] focus:ring-[#0EA5E9]"
                        />
                        <label htmlFor={`work-${day}`} className="text-sm font-semibold text-slate-800">
                          {day.slice(0, 3)}
                        </label>
                      </div>

                      {working ? (
                        <div className="flex flex-col items-end gap-2">
                          {intervals.map((iv, index) => (
                            <div key={index} className="flex items-center gap-2">
                              <input
                                type="time"
                                aria-label={`${day} interval ${index + 1} start`}
                                value={iv.start}
                                onChange={(e) => updateInterval(day, index, { start: e.target.value })}
                                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-800 outline-none focus:border-[#0EA5E9]"
                              />
                              <span className="text-xs text-slate-400">to</span>
                              <input
                                type="time"
                                aria-label={`${day} interval ${index + 1} end`}
                                value={iv.end}
                                onChange={(e) => updateInterval(day, index, { end: e.target.value })}
                                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-800 outline-none focus:border-[#0EA5E9]"
                              />
                              <button
                                type="button"
                                aria-label={`Remove ${day} interval ${index + 1}`}
                                onClick={() => removeInterval(day, index)}
                                className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-50 hover:text-red-600"
                              >
                                ✕
                              </button>
                            </div>
                          ))}
                          <button
                            type="button"
                            onClick={() => addInterval(day)}
                            className="text-xs font-semibold text-[#0EA5E9] hover:underline"
                          >
                            + Add interval
                          </button>
                        </div>
                      ) : (
                        <span className="pt-1 text-xs font-medium italic text-slate-400">Day Off</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              onClick={handleSaveSchedule}
              disabled={savingSchedule}
              className="mt-6 w-full rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-50"
            >
              {savingSchedule ? "Saving..." : "Save Working Hours"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}