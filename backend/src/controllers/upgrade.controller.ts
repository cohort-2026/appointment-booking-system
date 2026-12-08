import type { Request, Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import prisma from "../lib/prisma.js";
import type { Prisma, ProviderType, UpgradeRequestStatus } from "../generated/prisma/client.js";
import { isBookingWriteConflict } from "../services/booking.service.js";

type Workspace = { kind: "provider" | "business"; id: string; providerType: ProviderType };

async function getWorkspace(userId: string, kind: Workspace["kind"], db: Prisma.TransactionClient | typeof prisma = prisma): Promise<Workspace | null> {
  if (kind === "business") {
    const business = await db.business.findUnique({ where: { ownerUserId: userId }, select: { id: true } });
    return business ? { kind, id: business.id, providerType: "BUSINESS" } : null;
  }
  const provider = await db.soleProvider.findUnique({ where: { userId }, select: { id: true } });
  return provider ? { kind, id: provider.id, providerType: "SOLE_PROVIDER" } : null;
}

function workspaceWhere(workspace: Workspace) {
  return workspace.kind === "business" ? { businessId: workspace.id } : { soleProviderId: workspace.id };
}

function requestSelect() {
  return {
    id: true, status: true, reason: true, createdAt: true, reviewedAt: true,
    fromPackage: { select: { tier: true, monthlyPrice: true } },
    toPackage: { select: { tier: true, monthlyPrice: true } },
  } as const;
}

export function getPackageCatalogue(kind: Workspace["kind"]) {
  return async (_req: AuthenticatedRequest, res: Response) => {
    const providerType: ProviderType = kind === "business" ? "BUSINESS" : "SOLE_PROVIDER";
    try {
      const packages = await prisma.package.findMany({ where: { providerType }, orderBy: { monthlyPrice: "asc" },
        select: { id: true, tier: true, providerType: true, monthlyPrice: true, dailyAppointmentLimit: true, maxStaff: true, featureFlags: true } });
      return res.json({ success: true, packages: packages.map(pkg => ({ ...pkg, monthlyPrice: Number(pkg.monthlyPrice) })) });
    } catch (error) {
      console.error("Package catalogue fetch failed", error);
      return res.status(500).json({ success: false, message: "Unable to load plans" });
    }
  };
}

/** Public catalogue uses the same safe package projection as the owner catalogue. */
export const getPublicPackageCatalogue = async (req: Request, res: Response) => {
  const providerType = req.query.providerType;
  if (providerType !== "BUSINESS" && providerType !== "SOLE_PROVIDER")
    return res.status(400).json({ success: false, message: "Choose BUSINESS or SOLE_PROVIDER pricing" });
  return getPackageCatalogue(providerType === "BUSINESS" ? "business" : "provider")(req, res);
};

export function getUpgradeRequests(kind: Workspace["kind"]) {
  return async (req: AuthenticatedRequest, res: Response) => {
    try {
      const workspace = await getWorkspace(req.user!.userId, kind);
      if (!workspace) return res.status(404).json({ success: false, message: "Provider profile not found" });
      const requests = await prisma.upgradeRequest.findMany({ where: workspaceWhere(workspace), orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: requestSelect() });
      return res.json({ success: true, requests: requests.map(request => ({ ...request,
        fromPackage: { ...request.fromPackage, monthlyPrice: Number(request.fromPackage.monthlyPrice) },
        toPackage: { ...request.toPackage, monthlyPrice: Number(request.toPackage.monthlyPrice) },
      })) });
    } catch (error) {
      console.error("Upgrade request list failed", error);
      return res.status(500).json({ success: false, message: "Unable to load upgrade requests" });
    }
  };
}

export function requestUpgrade(kind: Workspace["kind"]) {
  return async (req: AuthenticatedRequest, res: Response) => {
    const toPackageId = req.body?.toPackageId;
    const reason = req.body?.reason;
    if (typeof toPackageId !== "string" || !toPackageId ||
        (reason !== undefined && (typeof reason !== "string" || Array.from(reason).length > 500))) {
      return res.status(400).json({ success: false, message: "Choose a target plan and an optional reason of at most 500 characters" });
    }
    try {
      const result = await prisma.$transaction(async tx => {
        const workspace = await getWorkspace(req.user!.userId, kind, tx);
        if (!workspace) return { error: { status: 404, message: "Provider profile not found" } } as const;
        const current = await tx.providerSubscription.findFirst({ where: { ...workspaceWhere(workspace), status: { in: ["ACTIVE", "GRACE_PERIOD", "PAST_DUE"] } },
          include: { package: true }, orderBy: { createdAt: "desc" } });
        if (!current) return { error: { status: 409, message: "An active subscription is required before requesting a plan change" } } as const;
        const target = await tx.package.findFirst({ where: { id: toPackageId, providerType: workspace.providerType } });
        if (!target) return { error: { status: 404, message: "Target plan not found" } } as const;
        if (Number(target.monthlyPrice) <= Number(current.package.monthlyPrice))
          return { error: { status: 400, message: "Upgrade requests must target a higher-priced plan" } } as const;
        const pending = await tx.upgradeRequest.findFirst({ where: { ...workspaceWhere(workspace), status: "OPEN" }, select: { id: true } });
        if (pending) return { error: { status: 409, message: "An upgrade request is already awaiting review" } } as const;
        const request = await tx.upgradeRequest.create({ data: { ...workspaceWhere(workspace), fromPackageId: current.packageId,
          toPackageId: target.id, requestedByUserId: req.user!.userId, reason: typeof reason === "string" ? reason.trim() || null : null }, select: requestSelect() });
        return { request } as const;
      }, { isolationLevel: "Serializable" });
      if ("error" in result) return res.status(result.error.status).json({ success: false, message: result.error.message });
      return res.status(201).json({ success: true, request: result.request });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002")
        return res.status(409).json({ success: false, message: "An upgrade request is already awaiting review" });
      if (isBookingWriteConflict(error))
        return res.status(409).json({ success: false, message: "Plan details changed. Refresh and try again." });
      console.error("Upgrade request creation failed", error);
      return res.status(500).json({ success: false, message: "Unable to request a plan upgrade" });
    }
  };
}

export const listAdminUpgradeRequests = async (req: AuthenticatedRequest, res: Response) => {
  const statusValue = typeof req.query.status === "string" ? req.query.status.toUpperCase() : "OPEN";
  const allowed: UpgradeRequestStatus[] = ["OPEN", "APPROVED", "DECLINED"];
  const page = Number(req.query.page ?? 1), pageSize = Number(req.query.pageSize ?? 20);
  if (!allowed.includes(statusValue as UpgradeRequestStatus) || !Number.isSafeInteger(page) || page < 1 ||
      !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100)
    return res.status(400).json({ success: false, message: "Invalid status or pagination" });
  try {
    const where = { status: statusValue as UpgradeRequestStatus };
    const [requests, total] = await Promise.all([
      prisma.upgradeRequest.findMany({ where, orderBy: [{ createdAt: "asc" }, { id: "asc" }], skip: (page - 1) * pageSize, take: pageSize,
        select: { ...requestSelect(), business: { select: { id: true, name: true, owner: { select: { email: true } } } },
          soleProvider: { select: { id: true, displayName: true, user: { select: { email: true } } } },
          requester: { select: { firstName: true, lastName: true, email: true } } } }),
      prisma.upgradeRequest.count({ where }),
    ]);
    return res.json({ success: true, requests, pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } });
  } catch (error) {
    console.error("Admin upgrade request list failed", error);
    return res.status(500).json({ success: false, message: "Unable to load upgrade requests" });
  }
};

export const decideAdminUpgradeRequest = async (req: AuthenticatedRequest, res: Response) => {
  const decision = req.body?.decision;
  const reason = req.body?.reason;
  if ((decision !== "APPROVED" && decision !== "DECLINED") ||
      (reason !== undefined && (typeof reason !== "string" || Array.from(reason).length > 500)))
    return res.status(400).json({ success: false, message: "Choose APPROVED or DECLINED and an optional reason of at most 500 characters" });
  const id = typeof req.params.id === "string" ? req.params.id : "";
  try {
    const request = await prisma.$transaction(async tx => {
      const current = await tx.upgradeRequest.findUnique({ where: { id }, include: { fromPackage: true, toPackage: true } });
      if (!current) return { error: { status: 404, message: "Upgrade request not found" } } as const;
      if (current.status !== "OPEN") return { error: { status: 409, message: "This upgrade request has already been reviewed" } } as const;
      if (current.fromPackage.providerType !== current.toPackage.providerType ||
          (current.businessId && current.toPackage.providerType !== "BUSINESS") ||
          (current.soleProviderId && current.toPackage.providerType !== "SOLE_PROVIDER"))
        return { error: { status: 409, message: "The request no longer matches its provider type" } } as const;
      const workspace = current.businessId ? { businessId: current.businessId } : { soleProviderId: current.soleProviderId! };
      const subscription = await tx.providerSubscription.findFirst({ where: { ...workspace, status: { in: ["ACTIVE", "GRACE_PERIOD", "PAST_DUE"] } }, include: { package: true }, orderBy: { createdAt: "desc" } });
      if (!subscription || subscription.packageId !== current.fromPackageId)
        return { error: { status: 409, message: "The provider's current plan changed; the request must be resubmitted" } } as const;
      return tx.upgradeRequest.update({ where: { id, status: "OPEN" }, data: { status: decision, reviewedByUserId: req.user!.userId,
        reviewedAt: new Date(), reason: typeof reason === "string" ? reason.trim() || null : current.reason }, select: { id: true, status: true, reviewedAt: true, reason: true } });
    }, { isolationLevel: "Serializable" });
    if ("error" in request) return res.status(request.error.status).json({ success: false, message: request.error.message });
    return res.json({ success: true, request, paymentRequired: request.status === "APPROVED", subscriptionActivated: false });
  } catch (error) {
    if (isBookingWriteConflict(error) || (error && typeof error === "object" && "code" in error && error.code === "P2025"))
      return res.status(409).json({ success: false, message: "This request changed. Refresh and try again." });
    console.error("Admin upgrade request decision failed", error);
    return res.status(500).json({ success: false, message: "Unable to review upgrade request" });
  }
};
