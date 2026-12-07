import { useEffect, useState, type FormEvent } from "react";
import { Search, X, ChevronLeft, ChevronRight, UsersRound, CalendarDays, Sparkles } from "lucide-react";
import { apiFetch } from "../../services/api";

type Kind = "business" | "provider";
type Filter = "all" | "regulars" | "no-shows" | "inactive-90";
type ClientRow = { id: string; name: string; email: string; phone: string | null; visits: number; lastVisit: string | null; spend: string; noShows: number; nextAppointment: string | null };
type Visit = { id: string; service: string; status: string; startsAt: string; endsAt: string | null; staff: string | null };
type Note = { id: string; body: string; createdAt: string; author: string; authorUserId: string };
type ClientDetail = { client: { id: string; firstName: string; lastName: string | null; email: string; phone: string | null; clientSince: string | null }; stats: { visits: number; spend: string; noShows: number; lastVisit: string | null; nextAppointment: string | null }; visits: Visit[]; notes: Note[] };
type ClientListResponse = { clients: ClientRow[]; total: number; totalPages: number; page: number; counts: Record<Filter, number> };
const apiRoot = (kind: Kind) => `/${kind}`;
const money = (value: string | null) => value === null ? "—" : `R${Number(value).toLocaleString("en-ZA", { maximumFractionDigits: 0 })}`;
const dateOnly = (value: string | null) => value ? new Date(value).toLocaleDateString("en-ZA", { day: "2-digit", month: "short", timeZone: "Africa/Johannesburg" }) : "—";
const monthYear = (value: string | null) => value ? new Date(value).toLocaleDateString("en-ZA", { month: "short", year: "numeric", timeZone: "Africa/Johannesburg" }) : "—";
const initials = (name: string) => name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
const badgeClass = (status: string) => status === "COMPLETED" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : status === "NO_SHOW" ? "border-rose-200 bg-rose-50 text-rose-700" : status === "CANCELLED" ? "border-slate-200 bg-slate-100 text-slate-600" : "border-sky-200 bg-sky-50 text-sky-700";

export function ClientsPage({ kind, businessName, email }: { kind: Kind; businessName: string; email: string }) {
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<ClientDetail | null>(null);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("lastVisit");
  const [filter, setFilter] = useState<Filter>("all");
  const [counts, setCounts] = useState<Record<Filter, number>>({ all: 0, regulars: 0, "no-shows": 0, "inactive-90": 0 });
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const api = apiRoot(kind);
  const pageSize = 7;

  async function loadClients() {
    setLoading(true); setError("");
    try {
      const query = new URLSearchParams({ search, sort, page: String(page), filter, pageSize: String(pageSize) });
      const data = await apiFetch<ClientListResponse>(`${api}/clients?${query}`);
      setClients(data.clients); setTotal(data.total); setCounts(data.counts);
      setTotalPages(Math.max(1, data.totalPages));
      setSelectedId((current) => current ?? data.clients[0]?.id ?? null);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load clients"); }
    finally { setLoading(false); }
  }
  useEffect(() => { const timer = window.setTimeout(() => { void loadClients(); }, 180); return () => window.clearTimeout(timer); }, [api, search, sort, filter, page]);

  function openClient(id: string) {
    setSelectedId(id); setSelected(null); setError(""); setNote("");
  }
  useEffect(() => {
    if (!selectedId) { setSelected(null); return; }
    let active = true; setDetailLoading(true);
    apiFetch<ClientDetail>(`${api}/clients/${encodeURIComponent(selectedId)}`)
      .then((data) => { if (active) setSelected(data); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Could not load client"); })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [api, selectedId]);

  async function saveNote(event: FormEvent) {
    event.preventDefault(); if (!selected || !note.trim()) return;
    setSaving(true);
    try {
      await apiFetch(`${api}/clients/${encodeURIComponent(selected.client.id)}/notes`, { method: "POST", body: JSON.stringify({ body: note }) });
      const updated = await apiFetch<ClientDetail>(`${api}/clients/${encodeURIComponent(selected.client.id)}`); setSelected(updated); setNote("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save note"); }
    finally { setSaving(false); }
  }
  async function removeNote(noteId: string) {
    if (!selected) return;
    try {
      await apiFetch(`${api}/clients/${encodeURIComponent(selected.client.id)}/notes/${encodeURIComponent(noteId)}`, { method: "DELETE" });
      const updated = await apiFetch<ClientDetail>(`${api}/clients/${encodeURIComponent(selected.client.id)}`); setSelected(updated);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not delete note"); }
  }
  const title = "Clients";
  const pageStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const pageEnd = Math.min(page * pageSize, total);
  const filters: Array<{ id: Filter; label: string }> = [
    { id: "all", label: `All · ${counts.all}` }, { id: "regulars", label: "Regulars (5+ visits)" },
    { id: "no-shows", label: "No-shows ≥ 2" }, { id: "inactive-90", label: "Not seen in 90 days" },
  ];
  return <main className="space-y-4 px-4 py-5 sm:px-6 lg:px-7">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div><p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-sky-700">{kind === "business" ? "Business console" : "Provider console"}</p><h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-slate-950">{title}</h1><p className="mt-1 text-xs text-slate-500"></p></div>
      <div className="hidden min-w-0 items-center gap-2 sm:flex"><div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-sky-100 text-xs font-extrabold text-sky-800">{initials(businessName) || "B"}</div><div className="min-w-0"><p className="max-w-56 truncate text-xs font-bold text-slate-800">{businessName || "Business"}</p><p className="max-w-56 truncate text-[10px] text-slate-500">{email}</p></div></div>
    </header>
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
    <div className="flex flex-col gap-2 xl:flex-row xl:items-center xl:justify-between">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <label className="relative min-w-[210px] flex-1 lg:max-w-[280px]"><Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"/><input aria-label="Search clients" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search name or phone" className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-100"/></label>
        <div className="flex min-w-0 gap-1.5 overflow-x-auto pb-0.5">{filters.map((item) => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => { setFilter(item.id); setPage(1); }} className={`whitespace-nowrap rounded-full border px-3 py-2 text-[10px] font-bold transition ${filter === item.id ? "border-sky-200 bg-sky-50 text-sky-800" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"}`}>{item.label}</button>)}</div>
      </div>
      <label className="flex items-center gap-2 self-end whitespace-nowrap text-[10px] font-semibold text-slate-500 lg:self-auto">Sort: <select aria-label="Sort clients" value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 outline-none"><option value="lastVisit">Last visit</option><option value="spend">Spend</option></select></label>
    </div>
    <section className="grid min-h-[520px] gap-3 lg:grid-cols-[minmax(0,1.65fr)_minmax(260px,0.92fr)]">
      <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto"><table className="w-full min-w-[610px] table-fixed text-left"><thead><tr className="border-b border-slate-200 bg-slate-50/80 text-[9px] font-bold uppercase tracking-[0.11em] text-slate-500"><th className="w-[30%] px-3 py-3">Client</th><th className="w-[9%] px-2 py-3 text-center">Visits</th><th className="w-[16%] px-2 py-3">Last visit</th><th className="w-[13%] px-2 py-3">Spend</th><th className="w-[12%] px-2 py-3 text-center">No-shows</th><th className="w-[20%] px-2 py-3">Next</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{loading ? <tr><td colSpan={6} className="px-4 py-12 text-center text-xs text-slate-500">Loading client records…</td></tr> : clients.map((client) => <tr key={client.id} onClick={() => openClient(client.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openClient(client.id); } }} tabIndex={0} aria-selected={selectedId === client.id} className={`cursor-pointer transition focus:outline-none focus:ring-2 focus:ring-inset focus:ring-sky-400 ${selectedId === client.id ? "bg-sky-50/80" : "hover:bg-slate-50"}`}>
            <td className="px-3 py-3"><div className="flex min-w-0 items-center gap-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-sky-50 text-[9px] font-extrabold text-sky-700">{initials(client.name)}</span><div className="min-w-0"><p className="truncate text-[11px] font-bold text-slate-900">{client.name}</p><p className="truncate text-[9px] text-slate-500">{client.phone ?? client.email}</p></div></div></td>
            <td className="px-2 py-3 text-center text-[11px] font-semibold text-slate-700">{client.visits}</td><td className="px-2 py-3 text-[10px] text-slate-600">{dateOnly(client.lastVisit)}</td><td className="px-2 py-3 text-[10px] font-bold text-slate-800">{money(client.spend)}</td><td className="px-2 py-3 text-center">{client.noShows ? <span className={`inline-grid h-4 min-w-4 place-items-center rounded-full px-1 text-[9px] font-bold ${client.noShows >= 2 ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700"}`}>{client.noShows}</span> : <span className="text-[10px] text-slate-400">0</span>}</td><td className="px-2 py-3 text-[10px] text-slate-600">{dateOnly(client.nextAppointment)}</td>
          </tr>)}{!loading && clients.length === 0 && <tr><td colSpan={6} className="px-4 py-12 text-center"><UsersRound className="mx-auto h-6 w-6 text-slate-300"/><p className="mt-2 text-xs font-semibold text-slate-600">No clients found</p><p className="mt-1 text-[10px] text-slate-400">Try a different search or filter.</p></td></tr>}</tbody></table></div>
        <footer className="flex items-center justify-between border-t border-slate-100 px-3 py-2.5 text-[10px] text-slate-500"><span>{pageStart}–{pageEnd} of {total} clients</span><div className="flex items-center gap-2"><span>Page {page} of {totalPages}</span><button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage((n) => n - 1)} className="rounded-md p-1 hover:bg-slate-100 disabled:opacity-30"><ChevronLeft className="h-4 w-4"/></button><button type="button" aria-label="Next page" disabled={page >= totalPages} onClick={() => setPage((n) => n + 1)} className="rounded-md p-1 hover:bg-slate-100 disabled:opacity-30"><ChevronRight className="h-4 w-4"/></button></div></footer>
      </div>
      <aside aria-label="Selected client details" className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {!selectedId ? <div className="grid h-full min-h-72 place-items-center p-6 text-center"><div><UsersRound className="mx-auto h-7 w-7 text-slate-300"/><p className="mt-2 text-xs font-semibold text-slate-600">Select a client</p><p className="mt-1 text-[10px] text-slate-400">Their visit history will appear here.</p></div></div>
          : detailLoading && !selected ? <div className="p-6 text-xs text-slate-500">Loading client history…</div>
          : selected && <><div className="flex items-start justify-between border-b border-slate-100 px-3.5 py-3"><div><h2 className="text-xs font-extrabold text-slate-900">Client</h2><p className="mt-0.5 text-[9px] text-slate-400"></p></div><button type="button" aria-label="Close selected client" onClick={() => { setSelectedId(null); setSelected(null); }} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-3.5 w-3.5"/></button></div>
            <div className="p-3.5"><div className="flex items-center gap-2.5"><span className="grid h-9 w-9 place-items-center rounded-full bg-sky-100 text-[10px] font-extrabold text-sky-800">{initials(`${selected.client.firstName} ${selected.client.lastName ?? ""}`)}</span><div className="min-w-0"><h3 className="truncate text-xs font-extrabold text-slate-900">{selected.client.firstName} {selected.client.lastName}</h3><p className="truncate text-[9px] text-slate-500">{selected.client.phone ?? "No phone"} · client since {monthYear(selected.client.clientSince)}</p></div></div>
              <div className="mt-3 grid grid-cols-3 gap-1.5"><div className="rounded-lg bg-slate-50 px-2 py-2 text-center"><b className="block text-sm text-slate-900">{selected.stats.visits}</b><span className="text-[9px] text-slate-500">visits</span></div><div className="rounded-lg bg-slate-50 px-2 py-2 text-center"><b className="block text-sm text-slate-900">{money(selected.stats.spend)}</b><span className="text-[9px] text-slate-500">spent</span></div><div className="rounded-lg bg-slate-50 px-2 py-2 text-center"><b className="block text-sm text-slate-900">{selected.stats.noShows}</b><span className="text-[9px] text-slate-500">no-shows</span></div></div>
              {kind === "business" && <section className="mt-4"><div className="mb-2 flex items-center gap-1.5"><Sparkles className="h-3 w-3 text-amber-600"/><h3 className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-slate-500">Notes · private</h3></div><p className="mb-1.5 text-[9px] text-slate-500"></p><div className="max-h-28 space-y-1.5 overflow-y-auto">{selected.notes.map((item) => <article key={item.id} className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2"><div className="flex items-start justify-between gap-2"><p className="whitespace-pre-wrap text-[10px] leading-4 text-amber-950">{item.body}</p><button type="button" onClick={() => void removeNote(item.id)} aria-label="Delete note" className="shrink-0 text-[9px] font-semibold text-amber-700 hover:text-rose-700">×</button></div><p className="mt-1 text-[9px] font-semibold text-amber-700">{item.author} · {dateOnly(item.createdAt)}</p></article>)}{selected.notes.length === 0 && <p className="rounded-lg border border-dashed border-amber-200 px-2.5 py-2 text-[10px] text-slate-500">No private notes yet.</p>}</div><form onSubmit={(e) => void saveNote(e)} className="mt-1.5 flex gap-1.5"><input maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note…" aria-label="Add a private client note" className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 text-[10px] outline-none focus:border-sky-400"/><button disabled={saving || !note.trim()} className="rounded-lg bg-slate-900 px-2.5 text-[10px] font-bold text-white disabled:opacity-40">{saving ? "…" : "Add"}</button></form></section>}
              <section className="mt-4 border-t border-slate-100 pt-3"><h3 className="mb-2 text-[9px] font-extrabold uppercase tracking-[0.12em] text-slate-500">Visits</h3><ol className="space-y-1.5">{selected.visits.map((visit) => <li key={visit.id} className="flex items-start justify-between gap-2 rounded-md py-1"><div className="min-w-0"><p className="truncate text-[10px] font-bold text-slate-800">{visit.service}</p><p className="mt-0.5 text-[9px] text-slate-500">{dateOnly(visit.startsAt)}{visit.staff ? ` · ${visit.staff}` : ""}</p></div><span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[8px] font-bold ${badgeClass(visit.status)}`}>{visit.status.replaceAll("_", " ").toLowerCase()}</span></li>)}</ol>{selected.visits.length === 0 && <p className="py-4 text-center text-[10px] text-slate-400">No visit history yet.</p>}</section>
            </div></>}
      </aside>
    </section>
  </main>;
}
