import { useEffect, useState } from "react";
import { CalendarDays, CalendarX2, Clock3, DollarSign, UserX } from "lucide-react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { apiDownload, apiFetch } from "../../services/api";

type Kind = "business" | "provider";
type Payload = {
  range: { from: string; to: string; timeZone: string };
  kpis: { totalAppointments: number; completedAppointments: number; revenue: string; revenueChangePercent: number | null; expectedRevenue: string; bookedMinutes: number; availableMinutes: number; utilisation: number | null; noShowRate: number | null; noShowRateDenominator: number; previousNoShowRate: number | null; noShows: number; cancellations: number; cancelledAppointments: number; unknownCompletedPrices: number; unknownSavedDurations: number; cancellationRate: number | null; cancellationsBy: { customer: number; staff: number; owner: number; provider: number; system: number; unknown: number } };
  byWeekday: Array<{ weekday: string; appointments: number }>;
  byStaff: Array<{ name: string; bookedMinutes: number; availableMinutes: number; utilisation: number | null }>;
  topServices: Array<{ id: string; name: string; bookings: number; revenue: string }>;
};
type Preset = "7" | "30" | "month" | "custom";
const isoDay = (date: Date) => {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
};
const shiftDays = (value: string, count: number) => {
  const [year, month, date] = value.split("-").map(Number);
  const next = new Date(Date.UTC(year!, month! - 1, date!));
  next.setUTCDate(next.getUTCDate() + count);
  return next.toISOString().slice(0, 10);
};
const money = (value: string) => `R${Number(value).toLocaleString("en-ZA", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
const initials = (value: string) => value.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();

export function AnalyticsPage({ kind, businessName, email }: { kind: Kind; businessName: string; email: string }) {
  const today = isoDay(new Date());
  const [from, setFrom] = useState(shiftDays(today, -29));
  const [to, setTo] = useState(today);
  const [preset, setPreset] = useState<Preset>("30");
  const [result, setResult] = useState<{ key: string; data?: Payload; error?: string }>({ key: "" });
  const [downloadError, setDownloadError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const refresh = () => setRefreshKey((current) => current + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  const requestPath = `/${kind}/analytics?${new URLSearchParams({ from, to })}`;
  const requestKey = `${requestPath}|${refreshKey}`;
  useEffect(() => {
    const controller = new AbortController();
    void apiFetch<Payload>(requestPath, { signal: controller.signal, cache: "no-store" })
      .then(data => { if (!controller.signal.aborted) setResult({ key: requestKey, data }); })
      .catch(reason => { if (!controller.signal.aborted) setResult({ key: requestKey, error: reason instanceof Error ? reason.message : "Analytics could not be loaded" }); });
    return () => controller.abort();
  }, [requestPath, requestKey]);
  const data = result.key === requestKey ? result.data : undefined;
  const loadError = result.key === requestKey ? result.error : undefined;
  const loadingCurrent = result.key !== requestKey;
  const error = loadError || downloadError;

  function chooseRange(value: Exclude<Preset, "custom">) {
    const end = isoDay(new Date());
    setTo(end); setPreset(value);
    if (value === "7") setFrom(shiftDays(end, -6));
    if (value === "30") setFrom(shiftDays(end, -29));
    if (value === "month") setFrom(`${end.slice(0, 7)}-01`);
  }
  function changeFrom(value: string) { setFrom(value); setPreset("custom"); }
  function changeTo(value: string) { setTo(value); setPreset("custom"); }
  async function downloadCsv() {
    setDownloadError("");
    try { await apiDownload(`/${kind}/analytics.csv?${new URLSearchParams({ from, to })}`, `appointments-${from}-to-${to}.csv`); }
    catch (reason) { setDownloadError(reason instanceof Error ? reason.message : "CSV export failed"); }
  }

  const kpis = data?.kpis;
  const hasData = !!data && kpis!.totalAppointments > 0;
  const maxDay = Math.max(1, ...(data?.byWeekday.map((row) => row.appointments) ?? []));
  const maxBookings = Math.max(1, ...(data?.topServices.map((row) => row.bookings) ?? []));
  const revenueChange = kpis?.revenueChangePercent ?? null;
  const noShowTrend = kpis && kpis.noShowRate !== null && kpis.previousNoShowRate !== null
    ? `${kpis.noShowRate < kpis.previousNoShowRate ? "down" : kpis.noShowRate > kpis.previousNoShowRate ? "up" : "unchanged"} from ${kpis.previousNoShowRate.toFixed(1)}%`
    : "";
  const noShowSummary = kpis
    ? `${kpis.noShows} of ${kpis.noShowRateDenominator} ${kpis.noShowRateDenominator === 1 ? "visit" : "visits"}${noShowTrend ? ` · ${noShowTrend}` : ""}`
    : "";
  const topDay = data?.byWeekday.reduce((best, row) => row.appointments > best.appointments ? row : best, { weekday: "", appointments: -1 });
  return <div className="space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-sky-700">{kind === "business" ? "Business account" : "Provider account"}</p>
        <h1 className="mt-2 font-heading text-3xl font-bold tracking-tight text-slate-950">Analytics</h1>
      </div>
      <div className="hidden min-w-0 items-center gap-3 sm:flex">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-sky-100 text-sm font-bold text-sky-800">{initials(businessName) || "B"}</span>
        <div className="min-w-0"><p className="max-w-56 truncate text-sm font-semibold text-slate-800">{businessName || "Business"}</p><p className="max-w-56 truncate text-xs text-slate-500">{email}</p></div>
      </div>
    </header>
    <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Analytics date presets">
        {([{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "month", label: "This month" }] as const).map((item) => <Button key={item.value} type="button" variant="outline" aria-pressed={preset === item.value} onClick={() => chooseRange(item.value)}
          className={`h-10 px-4 text-sm ${preset === item.value ? "border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100" : "text-slate-600"}`}>{item.label}</Button>)}
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 space-y-2" role="group" aria-label="Analytics date range">
          <p className="text-xs font-medium text-slate-500">Date range · SAST</p>
          <div className="grid grid-cols-2 gap-3">
            <Input aria-label="Analytics start date (SAST)" type="date" value={from} max={to} onChange={(e) => changeFrom(e.target.value)} className="h-10 min-w-0 text-base sm:w-44 sm:text-sm" />
            <Input aria-label="Analytics end date (SAST)" type="date" value={to} min={from} onChange={(e) => changeTo(e.target.value)} className="h-10 min-w-0 text-base sm:w-44 sm:text-sm" />
          </div>
        </div>
        <Button type="button" onClick={() => void downloadCsv()} className="h-10 px-4">Export CSV</Button>
      </div>
    </div>
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    {loadingCurrent ? <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Loading analytics…</div> : loadError ? <div className="rounded-xl border border-red-200 bg-white p-6 text-sm"><p>Analytics could not be loaded for these dates.</p><button type="button" onClick={() => setRefreshKey(value => value + 1)} className="mt-3 font-semibold underline">Retry analytics</button></div> : !hasData ? <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center"><CalendarDays className="mx-auto h-7 w-7 text-slate-300"/><h2 className="mt-3 text-base font-bold text-slate-800">No analytics for this date range</h2><p className="mt-1 text-sm text-slate-500">Choose another range or return when appointments have been recorded.</p></div> : <>
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between"><p className="text-xs font-extrabold uppercase tracking-[0.12em] text-slate-500">Completed appointment value</p><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-sky-50 text-sky-700"><DollarSign className="size-4"/></span></div>
          <div className="mt-3 flex flex-wrap items-center gap-2"><p className="text-3xl font-bold tracking-tight text-slate-950">{money(kpis!.revenue)}</p>{revenueChange !== null && <span title="Compared with the previous equal-length period" className={`rounded-full px-1.5 py-0.5 text-xs font-bold ${revenueChange >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{revenueChange > 0 ? "+" : ""}{revenueChange}%</span>}</div>
          <p title={kpis!.unknownCompletedPrices > 0 ? `${kpis!.unknownCompletedPrices} appointments are missing a saved price.` : undefined} className="mt-1 text-xs text-slate-500">{kpis!.completedAppointments} completed {kpis!.completedAppointments === 1 ? "appointment" : "appointments"}</p>
        </article>
        <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between"><p className="text-xs font-extrabold uppercase tracking-[0.12em] text-slate-500">Utilisation</p><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-sky-50 text-sky-700"><Clock3 className="size-4"/></span></div>
          <p className="mt-1 text-3xl font-bold tracking-tight text-slate-950">{kpis!.utilisation === null ? "N/A" : `${kpis!.utilisation}%`}</p>
          <p title={kpis!.unknownSavedDurations > 0 ? `${kpis!.unknownSavedDurations} appointments are missing a saved duration.` : undefined} className="mt-1 text-xs text-slate-500">{kpis!.bookedMinutes} minutes booked</p>
        </article>
        <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between"><p className="text-xs font-extrabold uppercase tracking-[0.12em] text-slate-500">No-show rate</p><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-sky-50 text-sky-700"><UserX className="size-4"/></span></div>
          <p className="mt-1 text-3xl font-bold tracking-tight text-slate-950">{kpis!.noShowRate === null ? "N/A" : `${kpis!.noShowRate}%`}</p>
          <p className="mt-1 text-xs text-slate-500">{noShowSummary}</p>
        </article>
        <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between"><p className="text-xs font-extrabold uppercase tracking-[0.12em] text-slate-500">Cancellations</p><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-sky-50 text-sky-700"><CalendarX2 className="size-4"/></span></div>
          <p title="Cancelled appointments scheduled in these dates divided by all appointments scheduled in these dates" className="mt-1 text-3xl font-bold tracking-tight text-slate-950">{kpis!.cancellationRate === null ? "N/A" : `${kpis!.cancellationRate.toFixed(1)}%`}</p>
          <p className="mt-1 text-xs text-slate-500">{kpis!.cancelledAppointments} of {kpis!.totalAppointments} scheduled {kpis!.totalAppointments === 1 ? "appointment" : "appointments"}</p>
        </article>
      </section>
        <section className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(280px,1fr)]">
          <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-heading text-base font-semibold text-slate-900">Busiest days</h2><p className="mt-1 text-xs text-slate-500">Appointments by weekday</p></div>{topDay && topDay.appointments > 0 && <span className="rounded-full bg-sky-50 px-2 py-1 text-xs font-bold text-sky-800">Peak: {topDay.weekday}</span>}</div>
            <div className="mt-6 flex h-44 items-end justify-around gap-2 border-b border-slate-100 px-2">{data!.byWeekday.map((row) => <div key={row.weekday} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"><span className="text-xs font-semibold text-slate-500">{row.appointments}</span><div title={`${row.weekday}: ${row.appointments} non-cancelled appointments`} className={`w-5 shrink-0 sm:w-8 rounded-t-md transition-all ${topDay?.weekday === row.weekday && row.appointments > 0 ? "bg-sky-500" : "bg-sky-200"}`} style={{ height: `${Math.max(row.appointments ? 8 : 2, row.appointments / maxDay * 100)}%` }}/><span className="mb-[-16px] mt-2 text-xs text-slate-500">{row.weekday.slice(0, 3)}</span></div>)}</div>
          </article>
          <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-heading text-base font-semibold text-slate-900">{kind === "business" ? "Utilisation by staff" : "Your utilisation"}</h2>
            <div className="mt-4 space-y-3">{data!.byStaff.map((staff) => <div key={staff.name} className="grid grid-cols-[32px_minmax(80px,1fr)_minmax(40px,1fr)_52px] items-center gap-3"><span className="grid size-8 place-items-center rounded-full bg-sky-50 text-xs font-extrabold text-sky-800">{initials(staff.name)}</span><span className="min-w-0 truncate text-sm font-semibold text-slate-700">{staff.name}</span><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-sky-500" style={{ width: `${Math.min(100, staff.utilisation ?? 0)}%` }}/></div><span className="text-right text-sm font-bold text-slate-800">{staff.utilisation === null ? "N/A" : `${Number(staff.utilisation.toFixed(1))}%`}</span></div>)}{data!.byStaff.length === 0 && <p className="py-6 text-center text-sm text-slate-500">No scheduled provider availability in this range.</p>}</div>
          </article>
        </section>
        <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-heading text-base font-semibold text-slate-900">Top services by bookings</h2>
          <div className="mt-3 space-y-2.5">{data!.topServices.map((service) => <div key={service.id} className="grid grid-cols-[minmax(0,1fr)_minmax(40px,1fr)_auto] items-center gap-3"><p className="truncate text-sm font-semibold text-slate-800">{service.name}</p><div className="h-2 overflow-hidden rounded-full bg-slate-100" title={`${service.bookings} non-cancelled bookings`}><div className="h-full rounded-full bg-sky-500" style={{ width: `${service.bookings / maxBookings * 100}%` }}/></div><strong className="min-w-[68px] text-right text-sm text-slate-800">{money(service.revenue)}</strong></div>)}{data!.topServices.length === 0 && <p className="py-5 text-center text-sm text-slate-500">No service bookings in this date range.</p>}</div>
        </article>
    </>}
  </div>;
}
