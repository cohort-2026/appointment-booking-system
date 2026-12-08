import { useEffect, useState } from "react";
import { CheckCircle2, Clock3, Send } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "../../services/api";

type Plan = { id: string; tier: string; monthlyPrice: number; dailyAppointmentLimit: number | null; maxStaff: number | null; featureFlags: Record<string, boolean> | null };
type UpgradeRequest = { id: string; status: "OPEN" | "APPROVED" | "DECLINED"; reason: string | null; createdAt: string; reviewedAt: string | null; fromPackage: { tier: string; monthlyPrice: number }; toPackage: { tier: string; monthlyPrice: number } };

const featureNames: Record<string, string> = { standardPlacement: "Standard placement", featuredPlacement: "Featured placement", repeatCustomerAnalytics: "Repeat-customer analytics", customBranding: "Custom profile branding", advancedAnalytics: "Advanced analytics", reEngagement: "Customer re-engagement" };
const currency = new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", maximumFractionDigits: 0 });

export default function UpgradeRequestPanel({ kind, currentTier }: { kind: "provider" | "business"; currentTier: string | null }) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [requests, setRequests] = useState<UpgradeRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const base = kind === "business" ? "/business" : "/provider";
  const [reason, setReason] = useState("");
  const openRequest = requests.find(request => request.status === "OPEN");
  const approvedRequest = requests.find(request => request.status === "APPROVED" && request.toPackage.tier !== currentTier);

  useEffect(() => {
    let active = true;
    setLoading(true); setLoadError(null);
    void Promise.all([
      apiFetch<Plan[] | { success: boolean; packages: Plan[] }>(`${base}/packages`),
      apiFetch<{ success: boolean; requests: UpgradeRequest[] }>(`${base}/upgrade-requests`),
    ]).then(([catalogue, history]) => {
      if (active) { setPlans(Array.isArray(catalogue) ? catalogue : catalogue.packages); setRequests(history.requests); setError(null); }
    }).catch(failure => {
      if (active) setLoadError(failure instanceof Error ? failure.message : "Unable to load plans.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [base, retry]);

  async function submit(plan: Plan) {
    setBusyPlan(plan.id);
    setError(null);
    try {
      const result = await apiFetch<{ request: UpgradeRequest }>(`${base}/upgrade-requests`, {
        method: "POST", body: JSON.stringify({ toPackageId: plan.id, reason: reason.trim() || undefined }),
      });
      setRequests(current => [result.request, ...current]);
      setReason("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Upgrade request could not be submitted.");
    } finally { setBusyPlan(null); }
  }

  return <section className="space-y-4">
    <header><h2 className="text-lg font-semibold text-slate-900">Plans and upgrades</h2></header>
    {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {loading ? <div role="status" aria-label="Loading plans" className="grid gap-4 md:grid-cols-2"><Skeleton className="h-56" /><Skeleton className="h-56" /></div>
      : loadError ? <Card><CardContent className="p-5"><p role="alert" className="text-sm text-red-800">{loadError}</p><Button type="button" variant="outline" className="mt-3" onClick={() => setRetry(value => value + 1)}>Retry plans</Button></CardContent></Card> : <>
      {openRequest && <Card className="gap-0 rounded-lg border-sky-200 py-0"><div className="h-1 bg-primary" /><CardContent className="flex items-start gap-3 p-4"><Clock3 className="mt-0.5 size-4 text-sky-700" /><p className="text-sm text-slate-700">Your request to move from <strong>{openRequest.fromPackage.tier}</strong> to <strong>{openRequest.toPackage.tier}</strong> is awaiting review.</p></CardContent></Card>}
      {approvedRequest && <Card className="gap-0 rounded-lg border-emerald-200 py-0"><div className="h-1 bg-emerald-500" /><CardContent className="flex items-start gap-3 p-4"><CheckCircle2 className="mt-0.5 size-4 text-emerald-700" /><p className="text-sm text-slate-700">Upgrade approved. Current plan: <strong>{currentTier ?? "Unavailable"}</strong>.</p></CardContent></Card>}
      {plans.length === 0 ? <Card className="rounded-lg"><CardContent className="p-6 text-sm text-muted-foreground">No plans are configured for this account.</CardContent></Card> : <div className="grid gap-4 md:grid-cols-2">{plans.map(plan => {
        const isCurrent = currentTier === plan.tier;
        const isUpgrade = currentTier !== null && plan.monthlyPrice > (plans.find(item => item.tier === currentTier)?.monthlyPrice ?? Number.POSITIVE_INFINITY);
        const features = Object.entries(plan.featureFlags ?? {}).filter(([key, enabled]) => enabled && featureNames[key]).map(([key]) => featureNames[key]);
        return <Card key={plan.id} className={`gap-0 overflow-hidden rounded-lg py-0 ${isCurrent ? "ring-1 ring-sky-300" : ""}`}><div className="h-1.5 bg-primary" /><CardHeader className="bg-sky-50/50"><CardTitle className="flex items-center justify-between">{plan.tier}{isCurrent && <span className="rounded-md bg-sky-100 px-2 py-1 text-xs text-sky-800">Current plan</span>}</CardTitle><p className="text-2xl font-bold">{plan.monthlyPrice === 0 ? "Free" : `${currency.format(plan.monthlyPrice)} / month`}</p></CardHeader><CardContent className="space-y-4 p-5"><p className="text-sm text-muted-foreground">{plan.dailyAppointmentLimit === null ? "No daily appointment limit" : `Up to ${plan.dailyAppointmentLimit} appointments per day`}{kind === "business" && plan.maxStaff !== null ? ` · ${plan.maxStaff} staff seats` : ""}</p>{features.length > 0 && <ul className="space-y-1 text-sm text-slate-600">{features.map(feature => <li key={feature}>✓ {feature}</li>)}</ul>}{isUpgrade && <><label className="block text-xs font-medium text-slate-600">Reason (optional)<textarea value={reason} maxLength={500} onChange={event => setReason(event.target.value)} className="mt-1.5 min-h-16 w-full rounded-md border border-slate-300 p-2 text-sm" /></label><Button type="button" className="w-full" disabled={Boolean(openRequest) || busyPlan !== null} onClick={() => void submit(plan)}><Send aria-hidden="true" />{busyPlan === plan.id ? "Submitting…" : openRequest ? "Request pending" : "Request upgrade"}</Button></>}</CardContent></Card>;
      })}</div>}
    </>}
  </section>;
}
