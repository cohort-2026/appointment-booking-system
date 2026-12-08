import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { apiFetch } from "../../../services/api";
import { Card, CardContent } from "@/components/ui/card";
import UpgradeRequestPanel from "@/components/subscriptions/UpgradeRequestPanel";

type PlanTier = "BASIC" | "GROWTH";

type SubscriptionInfo = {
  tier: PlanTier;
  status: string;
  paymentStatus: string;
  dailyAppointmentLimit?: number | null;
  monthlyPrice: number;
  nextBillingDate?: string | null;
};

type DashboardResponse = {
  subscription: SubscriptionInfo | null;
};

const formatPrice = (price: number) =>
  new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "ZAR",
    maximumFractionDigits: 0,
  }).format(price);

export default function Package() {
  const [subscription, setSubscription] = useState<SubscriptionInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchDetails = async () => {
      try {
        const dashboard = await apiFetch<DashboardResponse>("/provider/dashboard");
        setSubscription(dashboard.subscription);
      } catch (error) {
        console.error("Provider subscription fetch failed:", error);
        toast.error(error instanceof Error ? error.message : "Unable to load subscription details.");
      } finally {
        setIsLoading(false);
      }
    };

    void fetchDetails();
  }, []);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-5xl animate-pulse space-y-6" role="status" aria-label="Loading subscription plans">
        <div className="h-8 w-48 rounded bg-slate-200" />
        <div className="grid gap-5 md:grid-cols-2">
          {[0, 1].map((plan) => <div key={plan} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6"><div className="h-6 w-1/3 rounded bg-slate-200" /><div className="h-8 w-1/2 rounded bg-slate-100" /><div className="h-4 w-full rounded bg-slate-100" /><div className="h-4 w-4/5 rounded bg-slate-100" /><div className="h-10 w-full rounded-lg bg-slate-100" /></div>)}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-slate-900">Subscription</h1>
        <p className="mt-1 text-slate-500">Review your plan or switch to another plan.</p>
      </div>

      {subscription ? (
        <Card className="mb-8 gap-0 overflow-hidden rounded-lg py-0 shadow-sm">
          <div className="h-1.5 bg-primary" />
          <div className="flex flex-col justify-between gap-4 border-b border-slate-100 bg-sky-50/50 p-6 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm text-slate-500">Current plan</p>
              <h2 className="mt-1 text-2xl font-bold text-slate-900">{subscription.tier}</h2>
            </div>
            <span className="w-fit rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-700">
              {subscription.status}
            </span>
          </div>

          <dl className="grid gap-6 p-6 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-slate-500">Monthly price</dt>
              <dd className="mt-1 font-semibold text-slate-900">{subscription.tier === "BASIC" ? "Free" : formatPrice(subscription.monthlyPrice)}</dd>
            </div>
            <div>
              <dt className="text-sm text-slate-500">Payment status</dt>
              <dd className="mt-1 font-semibold text-slate-900">{subscription.tier === "BASIC" ? "Free" : subscription.paymentStatus}</dd>
            </div>
            <div>
              <dt className="text-sm text-slate-500">Daily appointment limit</dt>
              <dd className="mt-1 font-semibold text-slate-900">
                {subscription.dailyAppointmentLimit ?? "No limit specified"}
              </dd>
            </div>
            {subscription.tier === "GROWTH" && <div>
              <dt className="text-sm text-slate-500">Next billing date</dt>
              <dd className="mt-1 font-semibold text-slate-900">
                {subscription.nextBillingDate ? new Date(subscription.nextBillingDate).toLocaleDateString() : "Not scheduled"}
              </dd>
            </div>}
          </dl>
        </Card>
      ) : (
        <Card className="mb-8 gap-0 overflow-hidden rounded-lg py-0 shadow-sm"><div className="h-1.5 bg-primary" /><CardContent className="p-6">
          <h2 className="font-semibold text-slate-900">No active subscription</h2>
          <p className="mt-2 text-sm text-slate-500">Choose a plan below to activate your provider subscription.</p>
        </CardContent></Card>
      )}

      <UpgradeRequestPanel kind="provider" currentTier={subscription?.tier ?? null} />
    </div>
  );
}
