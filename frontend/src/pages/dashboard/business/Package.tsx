import { ErrorState } from "../../../components/ui/error-state";
import { useBusinessDashboard } from "@/context/BusinessDashboardContext";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { DashboardSkeleton } from "@/components/dashboard/DashboardSkeleton";
import UpgradeRequestPanel from "@/components/subscriptions/UpgradeRequestPanel";

export default function BusinessPackage() {
  const { data, loading, error } = useBusinessDashboard();
  if (loading) return <DashboardSkeleton detail label="Loading subscription" />;
  if (error) return <ErrorState message={error} onRetry={() => window.location.reload()} />;
  const subscription = data?.subscription;

  return <div className="mx-auto max-w-3xl space-y-6">
    <div><p className="text-xs font-semibold uppercase tracking-widest text-sky-700">Business account</p><h1 className="mt-2 font-heading text-3xl font-bold tracking-tight">Subscription</h1><p className="mt-2 text-sm text-muted-foreground">Your plan and upgrade requests.</p></div>
    <Card className="gap-0 overflow-hidden rounded-xl py-0 shadow-sm">
      <div aria-hidden="true" className="h-1.5 shrink-0 bg-primary" />
      <CardHeader className="rounded-none border-b border-slate-100 bg-sky-50/50 p-6"><CardTitle>Your subscription</CardTitle></CardHeader>
      <CardContent className="p-6">
        {subscription ? <dl className="grid gap-4 sm:grid-cols-2">
          <div><dt className="text-muted-foreground">Plan</dt><dd>{subscription.tier}</dd></div>
          <div><dt className="text-muted-foreground">Status</dt><dd>{subscription.status}</dd></div>
          <div><dt className="text-muted-foreground">Payment status</dt><dd>{subscription.tier === "BASIC" ? "Free — no payment required" : subscription.paymentStatus}</dd></div>
          <div><dt className="text-muted-foreground">Staff limit</dt><dd>{subscription.maxStaff ?? "Not specified"}</dd></div>
          <div><dt className="text-muted-foreground">Daily appointment limit per staff member</dt><dd>{subscription.dailyAppointmentLimit ?? "Not specified"}</dd></div>
        </dl> : <p>No active subscription was returned for this account.</p>}
      </CardContent>
    </Card>
      <UpgradeRequestPanel kind="business" currentTier={subscription?.tier ?? null} />
  </div>;
}
