import { useEffect, useState } from "react";
import { Check, Clock3, X } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "../../../services/api";

 type UpgradeRequest = {
  id: string;
  status: "OPEN" | "APPROVED" | "DECLINED";
  reason: string | null;
  createdAt: string;
  fromPackage: { tier: string; monthlyPrice: number | string };
  toPackage: { tier: string; monthlyPrice: number | string };
  business: { name: string; owner: { email: string } } | null;
  soleProvider: { displayName: string; user: { email: string } } | null;
  requester: { firstName: string; lastName: string | null; email: string };
};

export default function UpgradeRequests() {
  const [requests, setRequests] = useState<UpgradeRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<{ page: number; totalPages: number } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true); setError(null);
    void apiFetch<{ requests: UpgradeRequest[]; pagination: { page: number; totalPages: number } }>(`/admin/upgrade-requests?status=OPEN&page=${page}&pageSize=20`)
      .then(response => {
        if (!active) return;
        if (page > Math.max(1, response.pagination.totalPages)) { active = false; setPage(Math.max(1, response.pagination.totalPages)); return; }
        setRequests(response.requests); setPagination(response.pagination); setError(null);
      })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "Unable to load upgrade requests."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, retry]);

  async function decide(id: string, decision: "APPROVED" | "DECLINED") {
    if (busyId !== null) return;
    setBusyId(id);
    setError(null);
    try {
      await apiFetch(`/admin/upgrade-requests/${encodeURIComponent(id)}`, {
        method: "PATCH", body: JSON.stringify({ decision }),
      });
      setRequests(current => current.filter(request => request.id !== id));
      setRetry(value => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to review this request.");
    } finally { setBusyId(null); }
  }

  return <div className="space-y-6">
    <header><h1 className="text-2xl font-bold tracking-tight text-slate-950">Upgrade requests</h1></header>
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}<Button variant="link" onClick={() => { setLoading(true); setRetry(value => value + 1); }}>Retry</Button></div>}
    <Card className="gap-0 overflow-hidden rounded-lg py-0 shadow-sm"><div className="h-1.5 bg-primary" /><CardHeader className="border-b border-slate-100 bg-sky-50/50"><CardTitle>Awaiting review</CardTitle></CardHeader>
      {loading ? <CardContent className="space-y-3 p-5" role="status" aria-label="Loading upgrade requests">{[0, 1, 2].map(item => <Skeleton key={item} className="h-24 w-full" />)}</CardContent>
        : error ? null
        : requests.length === 0 ? <CardContent className="p-8 text-center text-sm text-muted-foreground">No open upgrade requests.</CardContent>
          : <CardContent className="space-y-3 p-5">{requests.map(request => {
            const name = request.business?.name ?? request.soleProvider?.displayName ?? "Provider";
            const email = request.business?.owner.email ?? request.soleProvider?.user.email ?? request.requester.email;
            return <article key={request.id} className="flex flex-col justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50/60 p-4 sm:flex-row sm:items-center">
              <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold text-slate-900">{name}</h2><span className="rounded-md bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800"><Clock3 className="mr-1 inline size-3.5" aria-hidden="true" />Open</span></div>
                <p className="mt-1 text-sm text-slate-600">{email}</p><p className="mt-2 text-sm text-slate-700">{request.fromPackage.tier} → {request.toPackage.tier} · R{Number(request.toPackage.monthlyPrice).toFixed(2)} / month</p>
                {request.reason && <p className="mt-2 break-words text-sm text-muted-foreground">Reason: {request.reason}</p>}
                <time dateTime={request.createdAt} className="mt-2 block text-xs text-slate-500">Requested {new Date(request.createdAt).toLocaleString()}</time>
              </div><div className="flex shrink-0 gap-2"><Button variant="outline" disabled={busyId !== null} onClick={() => void decide(request.id, "DECLINED")}><X aria-hidden="true" />Decline</Button><Button disabled={busyId !== null} onClick={() => void decide(request.id, "APPROVED")}><Check aria-hidden="true" />{busyId === request.id ? "Saving…" : "Approve"}</Button></div>
            </article>;
          })}</CardContent>}
    </Card>
    {!loading && !error && pagination && pagination.totalPages > 1 && <nav aria-label="Upgrade request pages" className="flex items-center justify-between gap-3">
      <Button type="button" variant="outline" disabled={page <= 1 || busyId !== null} onClick={() => setPage(value => value - 1)}>Previous</Button>
      <span className="text-sm text-muted-foreground">Page {pagination.page} of {pagination.totalPages}</span>
      <Button type="button" variant="outline" disabled={page >= pagination.totalPages || busyId !== null} onClick={() => setPage(value => value + 1)}>Next</Button>
    </nav>}
  </div>;
}
