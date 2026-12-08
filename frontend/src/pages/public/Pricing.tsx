import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch } from "../../services/api";
import { Button } from "../../components/ui/button";
import { Skeleton } from "../../components/ui/skeleton";

type ProviderType = "BUSINESS" | "SOLE_PROVIDER";
type Plan = {
  id: string;
  tier: "BASIC" | "GROWTH";
  providerType: ProviderType;
  monthlyPrice: number;
  dailyAppointmentLimit: number | null;
  maxStaff: number | null;
};
const currency = new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", minimumFractionDigits: 0, maximumFractionDigits: 2 });

export default function Pricing() {
  const [providerType, setProviderType] = useState<ProviderType>("BUSINESS");
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; plans: Plan[]; error: string | null } | null>(null);
  const key = `${providerType}:${retry}`;

  useEffect(() => {
    let active = true;
    void apiFetch<{ success: boolean; packages: Plan[] }>(`/providers/packages?${new URLSearchParams({ providerType })}`)
      .then(response => { if (active) setResult({ key, plans: response.packages, error: null }); })
      .catch(error => { if (active) setResult({ key, plans: [], error: error instanceof Error ? error.message : "Unable to load pricing." }); });
    return () => { active = false; };
  }, [providerType, key]);

  const current = result?.key === key ? result : null;
  const business = providerType === "BUSINESS";
  return (
    <section className="bg-[#F8FAFC] py-20 sm:py-24">
      <div className="mx-auto max-w-7xl px-6 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full bg-sky-50 px-4 py-2 text-sm font-semibold text-[#0EA5E9]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0EA5E9]" />Flexible plans
          </span>
          <h1 className="mt-6 font-[Clash_Display] text-4xl font-bold tracking-tight text-[#0F172A] sm:text-5xl">Simple, transparent pricing</h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-8 text-[#334155]">View the current plans and limits for your provider type.</p>
          <div role="group" aria-label="Provider type" className="mt-6 inline-flex flex-wrap justify-center gap-2 rounded-xl border border-slate-200 bg-white p-1.5">
            {([['BUSINESS', 'Businesses'], ['SOLE_PROVIDER', 'Sole providers']] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={providerType === value} onClick={() => setProviderType(value)}
                className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${providerType === value ? "bg-sky-600 text-white" : "text-slate-600 hover:bg-sky-50"}`}>{label}</button>
            ))}
          </div>
        </div>

        {!current ? <div role="status" aria-label="Loading pricing" className="mx-auto mt-14 grid max-w-4xl gap-8 md:grid-cols-2">
          {[0, 1].map(item => <div key={item} className="space-y-5 rounded-3xl border border-slate-200 bg-white p-8"><Skeleton className="h-7 w-24" /><Skeleton className="h-12 w-32" /><Skeleton className="h-24 w-full" /></div>)}
        </div> : current.error ? <div role="alert" className="mx-auto mt-10 max-w-2xl rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-800">
          <p>{current.error}</p><Button type="button" variant="outline" className="mt-3" onClick={() => setRetry(value => value + 1)}>Retry pricing</Button>
        </div> : current.plans.length === 0 ? <p role="status" className="mx-auto mt-10 max-w-2xl rounded-xl border border-slate-200 bg-white p-6 text-center text-slate-600">No plans are currently configured for this provider type.</p>
          : <div className="mx-auto mt-14 grid max-w-4xl gap-8 md:grid-cols-2">
            {current.plans.map(plan => {
              const growth = plan.tier === "GROWTH";
              const features = [
                plan.dailyAppointmentLimit === null ? "No daily appointment limit" : `Up to ${plan.dailyAppointmentLimit} appointments ${business ? "per staff member per day" : "per day"}`,
                ...(business ? [plan.maxStaff === null ? "No staff-seat limit" : `${plan.maxStaff} staff seats`] : []),
                "Online booking page", "Appointment management",
              ];
              return <article key={plan.id} className={`relative flex flex-col rounded-3xl bg-white p-8 transition duration-200 hover:-translate-y-1 ${growth ? "border-2 border-[#0EA5E9] shadow-xl shadow-sky-100" : "border border-slate-200 hover:shadow-xl hover:shadow-slate-200/60"}`}>
                <h2 className="text-2xl font-semibold text-[#0F172A]">{growth ? "Growth" : "Basic"}</h2>
                <p className="mt-4 text-sm leading-7 text-[#334155]">{growth ? "Request a plan change from your subscription page." : "The starting plan for every new provider account."}</p>
                <div className="mt-8 flex items-end gap-2"><span className="font-[Clash_Display] text-4xl font-bold tracking-tight text-[#0F172A]">{plan.monthlyPrice === 0 ? "Free" : currency.format(plan.monthlyPrice)}</span><span className="pb-1 text-sm text-slate-500">/month</span></div>
                <ul className="mt-8 flex-1 space-y-4">{features.map(feature => <li key={feature} className="flex items-start gap-3 text-sm text-[#334155]"><span aria-hidden="true" className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0EA5E9]/15 text-xs font-bold text-[#0EA5E9]">✓</span><span>{feature}</span></li>)}</ul>
                <Link to={growth ? business ? "/dashboard/business/package" : "/dashboard/provider/subscription" : business ? "/register/business" : "/register/provider"}
                  className={`mt-9 block w-full rounded-xl px-5 py-3.5 text-center text-sm font-semibold transition-colors ${growth ? "bg-[#0EA5E9] text-white hover:bg-[#38BDF8]" : "border border-slate-300 bg-white text-[#0F172A] hover:border-[#0EA5E9] hover:text-[#0EA5E9]"}`}>
                  {growth ? "Manage upgrade requests" : "Start on Basic"}
                </Link>
              </article>;
            })}
          </div>}

        <p className="mx-auto mt-8 max-w-3xl text-center text-sm leading-6 text-slate-600">All new business and sole-provider accounts start on Basic. Growth requests are reviewed separately; current limits remain unchanged until plan activation. No card details are collected here.</p>
      </div>
    </section>
  );
}
