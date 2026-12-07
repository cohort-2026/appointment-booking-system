import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import prisma from "../lib/prisma.js";

type Workspace = { businessId?: string; soleProviderId?: string };

async function getWorkspace(userId: string, kind: "business" | "provider"): Promise<Workspace | null> {
  if (kind === "business") {
    const business = await prisma.business.findUnique({ where: { ownerUserId: userId }, select: { id: true } });
    return business ? { businessId: business.id } : null;
  }
  const provider = await prisma.soleProvider.findUnique({ where: { userId }, select: { id: true } });
  return provider ? { soleProviderId: provider.id } : null;
}

function scopeWhere(workspace: Workspace) {
  return workspace.businessId ? { businessId: workspace.businessId } : { soleProviderId: workspace.soleProviderId! };
}

function getRouteParam(req: AuthenticatedRequest, name: string) {
  const value = req.params[name];
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function listClients(kind: "business" | "provider") {
  return async (req: AuthenticatedRequest, res: Response) => {
    try {
      const allowed = new Set(["search", "filter", "sort", "page", "pageSize"]);
      if (Object.keys(req.query).some(key => !allowed.has(key) || typeof req.query[key] !== "string"))
        return res.status(400).json({ success: false, message: "Use one value for each supported client filter" });
      const search = String(req.query.search ?? "").trim().toLocaleLowerCase();
      const filter = String(req.query.filter ?? "all");
      const sort = String(req.query.sort ?? "lastVisit");
      const pageValue = String(req.query.page ?? "1"), sizeValue = String(req.query.pageSize ?? "7");
      const page = Number(pageValue), pageSize = Number(sizeValue);
      if (search.length > 200 || !["all", "regulars", "no-shows", "inactive-90"].includes(filter) ||
          !["spend", "lastVisit"].includes(sort) || !/^[1-9]\d*$/.test(pageValue) || !/^[1-9]\d*$/.test(sizeValue) ||
          !Number.isSafeInteger(page) || !Number.isSafeInteger(pageSize) || pageSize > 50)
        return res.status(400).json({ success: false, message: "Choose valid client filters, a positive page and a page size from 1 to 50" });
      const workspace = await getWorkspace(req.user!.userId, kind);
      if (!workspace) return res.status(404).json({ success: false, message: "Provider profile not found" });
      const scope = scopeWhere(workspace);
      const [visits, lastVisits, completed, noShows, upcoming] = await Promise.all([
        prisma.appointment.groupBy({ by: ["customerId"], where: scope, _count: { _all: true } }),
        prisma.appointment.groupBy({ by: ["customerId"], where: { ...scope, scheduledStart: { lt: new Date() }, status: "COMPLETED" }, _max: { scheduledStart: true } }),
        prisma.appointment.groupBy({ by: ["customerId"], where: { ...scope, status: "COMPLETED" }, _sum: { priceAtBooking: true }, _count: { _all: true, priceAtBooking: true } }),
        prisma.appointment.groupBy({ by: ["customerId"], where: { ...scope, status: "NO_SHOW" }, _count: { _all: true } }),
        prisma.appointment.findMany({ where: { ...scope, status: { in: ["CONFIRMED", "RESCHEDULED"] }, scheduledStart: { gt: new Date() } }, orderBy: { scheduledStart: "asc" }, select: { customerId: true, scheduledStart: true } }),
      ]);
      const ids = visits.map((row) => row.customerId);
      const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true, email: true, phone: true } });
      const completedById = new Map(completed.map((row) => [row.customerId, row]));
      const lastVisitById = new Map(lastVisits.map((row) => [row.customerId, row._max.scheduledStart]));
      const noShowsById = new Map(noShows.map((row) => [row.customerId, row._count._all]));
      const counts = {
        all: visits.length,
        regulars: completed.filter((row) => row._count._all >= 5).length,
        "no-shows": noShows.filter((row) => row._count._all >= 2).length,
        "inactive-90": visits.filter((row) => {
          const lastVisit = lastVisitById.get(row.customerId);
          return !lastVisit || lastVisit.getTime() <= Date.now() - 90 * 86_400_000;
        }).length,
      };
      const nextById = new Map<string, Date>();
      for (const appointment of upcoming) if (!nextById.has(appointment.customerId)) nextById.set(appointment.customerId, appointment.scheduledStart);
      const userById = new Map(users.map((user) => [user.id, user]));
      let rows = visits.flatMap((row) => {
        const user = userById.get(row.customerId);
        if (!user) return [];
        const done = completedById.get(row.customerId);
        const noShowCount = noShowsById.get(row.customerId) ?? 0;
        const next = nextById.get(row.customerId) ?? null;
        const name = `${user.firstName} ${user.lastName ?? ""}`.trim();
        if (search && !`${name} ${user.email} ${user.phone ?? ""}`.toLocaleLowerCase().includes(search)) return [];
        if (filter === "regulars" && (done?._count._all ?? 0) < 5) return [];
        if (filter === "no-shows" && noShowCount < 2) return [];
        const lastVisit = lastVisitById.get(row.customerId) ?? null;
        if (filter === "inactive-90" && lastVisit && lastVisit.getTime() > Date.now() - 90 * 86_400_000) return [];
        return [{ id: user.id, name, email: user.email, phone: user.phone, visits: done?._count._all ?? 0,
          completedVisits: done?._count._all ?? 0, lastVisit, spend: done?._sum.priceAtBooking?.toString() ?? "0",
          unknownCompletedPrices: (done?._count._all ?? 0) - (done?._count.priceAtBooking ?? 0),
          noShows: noShowCount, nextAppointment: next }];
      });
      rows.sort((a, b) => sort === "spend" ? Number(b.spend) - Number(a.spend) : (b.lastVisit?.getTime() ?? 0) - (a.lastVisit?.getTime() ?? 0));
      const total = rows.length;
      rows = rows.slice((page - 1) * pageSize, page * pageSize);
      // Only workspace owners/providers can call these routes; phone and spend are not sent to staff routes.
      return res.json({ success: true, clients: rows, page, pageSize, total, totalPages: Math.ceil(total / pageSize), counts });
    } catch (error) {
      console.error("Client list error:", error);
      return res.status(500).json({ success: false, message: "Unable to load clients" });
    }
  };
}

export function getClient(kind: "business" | "provider") {
  return async (req: AuthenticatedRequest, res: Response) => {
    const customerId = getRouteParam(req, "customerId");
    if (!customerId) return res.status(400).json({ success: false, message: "Customer ID is required" });
    try {
      const workspace = await getWorkspace(req.user!.userId, kind);
      if (!workspace) return res.status(404).json({ success: false, message: "Provider profile not found" });
      const scope = scopeWhere(workspace);
      const customer = await prisma.user.findFirst({
        where: { id: customerId, appointments: { some: scope } },
        select: { id: true, firstName: true, lastName: true, email: true, phone: true },
      });
      if (!customer) return res.status(404).json({ success: false, message: "Client not found" });
      const [appointments, notes] = await Promise.all([
        prisma.appointment.findMany({ where: { ...scope, customerId: customer.id }, orderBy: { scheduledStart: "desc" },
          include: { service: { select: { name: true } }, staff: { select: { user: { select: { firstName: true, lastName: true } } } } } }),
        prisma.clientNote.findMany({ where: { ...scope, customerId: customer.id }, orderBy: { createdAt: "desc" },
          include: { author: { select: { firstName: true, lastName: true } } } }),
      ]);
      const completed = appointments.filter((appointment) => appointment.status === "COMPLETED");
      const spend = completed.reduce((sum, appointment) => sum + Number(appointment.priceAtBooking ?? 0), 0);
      const clientSince = appointments.length ? appointments.reduce((earliest, appointment) =>
        appointment.scheduledStart < earliest ? appointment.scheduledStart : earliest, appointments[0]!.scheduledStart) : null;
      return res.json({ success: true, client: { ...customer, clientSince }, stats: { visits: completed.length, completedVisits: completed.length,
        spend: spend.toFixed(2), unknownCompletedPrices: completed.filter(appointment => appointment.priceAtBooking === null).length, noShows: appointments.filter((appointment) => appointment.status === "NO_SHOW").length,
        lastVisit: completed.find((appointment) => appointment.scheduledStart < new Date())?.scheduledStart ?? null,
        nextAppointment: appointments.filter((appointment) => appointment.scheduledStart > new Date() && ["CONFIRMED", "RESCHEDULED"].includes(appointment.status))
          .sort((a, b) => a.scheduledStart.getTime() - b.scheduledStart.getTime())[0]?.scheduledStart ?? null },
        visits: appointments.map((appointment) => ({ id: appointment.id, service: appointment.service.name, status: appointment.status,
          startsAt: appointment.scheduledStart, endsAt: appointment.scheduledEnd, price: appointment.priceAtBooking?.toString() ?? null,
          customerNotes: appointment.customerNotes,
          staff: appointment.staff ? `${appointment.staff.user.firstName} ${appointment.staff.user.lastName ?? ""}`.trim() : null })),
        notes: notes.map((note) => ({ id: note.id, body: note.body, createdAt: note.createdAt,
          author: `${note.author.firstName} ${note.author.lastName ?? ""}`.trim(), authorUserId: note.authorUserId })) });
    } catch (error) {
      console.error("Client detail error:", error);
      return res.status(500).json({ success: false, message: "Unable to load client details" });
    }
  };
}

export function addClientNote(kind: "business" | "provider") {
  return async (req: AuthenticatedRequest, res: Response) => {
    const customerId = getRouteParam(req, "customerId");
    if (!customerId) return res.status(400).json({ success: false, message: "Customer ID is required" });
    const body = req.body?.body;
    if (typeof body !== "string" || !body.trim() || Array.from(body.trim()).length > 1000)
      return res.status(400).json({ success: false, message: "A note of up to 1,000 characters is required" });
    try {
      const workspace = await getWorkspace(req.user!.userId, kind);
      if (!workspace) return res.status(404).json({ success: false, message: "Provider profile not found" });
      const scope = scopeWhere(workspace);
      const hasBooking = await prisma.appointment.findFirst({ where: { ...scope, customerId }, select: { id: true } });
      if (!hasBooking) return res.status(404).json({ success: false, message: "Client not found" });
      const note = await prisma.clientNote.create({ data: { ...workspace, customerId, authorUserId: req.user!.userId, body: body.trim() },
        include: { author: { select: { firstName: true, lastName: true } } } });
      return res.status(201).json({ success: true, note: { id: note.id, body: note.body, createdAt: note.createdAt,
        author: `${note.author.firstName} ${note.author.lastName ?? ""}`.trim(), authorUserId: note.authorUserId } });
    } catch (error) {
      console.error("Client note create error:", error);
      return res.status(500).json({ success: false, message: "Unable to save note" });
    }
  };
}

export function deleteClientNote(kind: "business" | "provider") {
  return async (req: AuthenticatedRequest, res: Response) => {
    const customerId = getRouteParam(req, "customerId");
    const noteId = getRouteParam(req, "noteId");
    if (!customerId || !noteId) return res.status(400).json({ success: false, message: "Customer and note IDs are required" });
    try {
      const workspace = await getWorkspace(req.user!.userId, kind);
      if (!workspace) return res.status(404).json({ success: false, message: "Provider profile not found" });
      const note = await prisma.clientNote.findFirst({ where: { id: noteId, ...workspace,
        customerId }, select: { id: true, authorUserId: true } });
      if (!note) return res.json({ success: true });
      if (note.authorUserId !== req.user!.userId && kind !== "business") return res.status(403).json({ success: false, message: "Only the author can remove this note" });
      await prisma.clientNote.deleteMany({ where: { id: note.id, ...workspace, customerId } });
      return res.json({ success: true });
    } catch (error) {
      console.error("Client note delete error:", error);
      return res.status(500).json({ success: false, message: "Unable to delete note" });
    }
  };
}
