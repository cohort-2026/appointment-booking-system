import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import prisma from "../lib/prisma.js";
import { BOOKING_TIME_ZONE, bookingDate, DAY_MS, parseBookingDate } from "../lib/time.js";
import { MIN_RECOVERY_MINUTES } from "../lib/booking-buffer.js";
import { generateAppointmentSlots, intersectAvailabilityWindows, type AvailabilityWindow } from "../services/availability.service.js";

type OwnerKind = "provider" | "business";
const scheduleFields = { dayOfWeek: true, startTime: true, endTime: true, active: true } as const;
const setupServiceFields = { id: true, durationMinutes: true, bufferAfterMinutes: true } as const;

/** Configuration readiness is a recurring service fit, not a reservation or a live free-slot promise. */
function hasServiceHours(service: { durationMinutes: number; bufferAfterMinutes: number }, availability: AvailabilityWindow[]) {
  if (!Number.isInteger(service.durationMinutes) || service.durationMinutes <= 0 ||
      !Number.isInteger(service.bufferAfterMinutes) || service.bufferAfterMinutes < 0) return false;
  const firstDay = parseBookingDate(bookingDate(new Date()))!;
  for (let offset = 0; offset < 7; offset += 1) {
    if (generateAppointmentSlots({ date: bookingDate(new Date(+firstDay + offset * DAY_MS)),
      durationMinutes: service.durationMinutes, bufferAfterMinutes: Math.max(service.bufferAfterMinutes, MIN_RECOVERY_MINUTES),
      availability, bookedRanges: [], now: new Date(+firstDay - 1),
    }).some(slot => slot.status === "AVAILABLE")) return true;
  }
  return false;
}

const RESERVED_SLUGS = new Set(["admin", "api", "book", "dashboard", "login", "providers", "register", "review"]);

function slugBase(value: string): string {
  return value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40).replace(/-$/g, "") || "provider";
}

function isUniqueConflict(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "P2002");
}

async function ensureInitialSlug(kind: OwnerKind, id: string, label: string): Promise<string> {
  const base = slugBase(label);
  for (let suffix = 1; suffix <= 100; suffix += 1) {
    const candidate = suffix === 1 ? base : `${base.slice(0, 40 - String(suffix).length - 1)}-${suffix}`;
    try {
      const result = kind === "provider"
        ? await prisma.soleProvider.updateMany({ where: { id, slug: null }, data: { slug: candidate } })
        : await prisma.business.updateMany({ where: { id, slug: null }, data: { slug: candidate } });
      const row = kind === "provider"
        ? await prisma.soleProvider.findUnique({ where: { id }, select: { slug: true } })
        : await prisma.business.findUnique({ where: { id }, select: { slug: true } });
      if (row?.slug) return row.slug;
      if (result.count > 0) return candidate;
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
    }
  }
  throw new Error("Unable to allocate a unique public link");
}

function checklist(kind: OwnerKind, profile: {
  name: string;
  category: string | null;
  location: string | null;
  verified: boolean;
  activeServiceCount: number;
  hoursReady: boolean;
}) {
  const servicesReady = profile.activeServiceCount > 0;
  const items = [
    { key: "profile", label: "Complete public profile", complete: Boolean(profile.name.trim() && profile.category?.trim() && profile.location?.trim()), href: kind === "provider" ? "/dashboard/provider/profile" : "/dashboard/business/profile" },
    { key: "verified", label: "Verify account email", complete: profile.verified, href: null },
    { key: "services", label: kind === "provider" ? "Add an active service" : "Add a service and assign verified staff", complete: servicesReady, href: kind === "provider" ? "/dashboard/provider/services" : "/dashboard/business/services" },
    { key: "hours", label: kind === "provider" ? "Set working hours that fit a service" : "Set business and assigned staff hours that fit a service", complete: profile.hoursReady, href: kind === "provider" ? "/dashboard/provider/availability" : "/dashboard/business/profile" },
  ];
  return { items, completedCount: items.filter(item => item.complete).length, totalCount: items.length, complete: items.every(item => item.complete) };
}

export const getSetupReadiness = (kind: OwnerKind) => async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (kind === "provider") {
      const provider = await prisma.soleProvider.findUnique({
        where: { userId: req.user!.userId },
        select: {
          id: true, slug: true, slugChangedAt: true, displayName: true, category: true, city: true, timeZone: true,
          user: { select: { isVerified: true } },
          services: { where: { active: true }, select: setupServiceFields },
          availability: { select: scheduleFields },
        },
      });
      if (!provider) return res.status(404).json({ success: false, message: "Provider profile not found" });
      const slug = provider.slug ?? await ensureInitialSlug(kind, provider.id, provider.displayName);
      const readiness = checklist(kind, { name: provider.displayName, category: provider.category, location: provider.city,
        verified: provider.user.isVerified, activeServiceCount: provider.services.length,
        hoursReady: provider.timeZone === BOOKING_TIME_ZONE && provider.services.some(service => hasServiceHours(service, provider.availability)) });
      return res.json({ success: true, slug, canChangeSlug: provider.slugChangedAt === null, readiness });
    }

    const business = await prisma.business.findUnique({
      where: { ownerUserId: req.user!.userId },
      select: {
        id: true, slug: true, slugChangedAt: true, name: true, category: true, address: true, timeZone: true,
        owner: { select: { isVerified: true } },
        services: { where: { active: true }, select: { ...setupServiceFields,
          staffAssignments: { where: { staff: { active: true, user: { isVerified: true } } },
            select: { staff: { select: { businessId: true, inheritsBusinessHours: true, availability: { select: scheduleFields } } } } },
        } },
        availability: { select: scheduleFields },
      },
    });
    if (!business) return res.status(404).json({ success: false, message: "Business profile not found" });
    const slug = business.slug ?? await ensureInitialSlug(kind, business.id, business.name);
    const eligibleServices = business.services.map(service => ({ ...service,
      staffAssignments: service.staffAssignments.filter(assignment => assignment.staff.businessId === business.id),
    })).filter(service => service.staffAssignments.length > 0);
    const hoursReady = business.timeZone === BOOKING_TIME_ZONE && eligibleServices.some(service => service.staffAssignments.some(({ staff }) => {
      const effectiveHours = Array.from({ length: 7 }, (_, day) => intersectAvailabilityWindows(
        business.availability, staff.availability, day, staff.inheritsBusinessHours,
      )).flat();
      return hasServiceHours(service, effectiveHours);
    }));
    const readiness = checklist(kind, { name: business.name, category: business.category, location: business.address,
      verified: business.owner.isVerified, activeServiceCount: eligibleServices.length, hoursReady });
    return res.json({ success: true, slug, canChangeSlug: business.slugChangedAt === null, readiness });
  } catch (error) {
    console.error("Setup readiness fetch error:", error);
    return res.status(500).json({ success: false, message: "Unable to load setup readiness" });
  }
};

export const updatePublicSlug = (kind: OwnerKind) => async (req: AuthenticatedRequest, res: Response) => {
  const rawSlug = req.body?.slug;
  if (typeof rawSlug !== "string") return res.status(400).json({ success: false, message: "A public link name is required" });
  const slug = rawSlug.trim().toLowerCase();
  if (slug.length < 3 || slug.length > 40 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || RESERVED_SLUGS.has(slug)) {
    return res.status(400).json({ success: false, message: "Use 3 to 40 lowercase letters, numbers, or single hyphens; that name is unavailable" });
  }

  try {
    const current = kind === "provider"
      ? await prisma.soleProvider.findUnique({ where: { userId: req.user!.userId }, select: { id: true, slug: true, slugChangedAt: true } })
      : await prisma.business.findUnique({ where: { ownerUserId: req.user!.userId }, select: { id: true, slug: true, slugChangedAt: true } });
    if (!current) return res.status(404).json({ success: false, message: "Profile not found" });
    if (current.slug === slug) return res.json({ success: true, slug, canChangeSlug: current.slugChangedAt === null });
    if (current.slugChangedAt) return res.status(409).json({ success: false, message: "Your public link can only be changed once" });

    const collision = kind === "provider"
      ? await prisma.soleProvider.findFirst({ where: { slug, id: { not: current.id } }, select: { id: true } })
      : await prisma.business.findFirst({ where: { slug, id: { not: current.id } }, select: { id: true } });
    if (collision) return res.status(409).json({ success: false, message: "That public link name is already in use" });

    const data = { slug, slugChangedAt: new Date() };
    const updated = kind === "provider"
      ? await prisma.soleProvider.updateMany({ where: { id: current.id, slugChangedAt: null }, data })
      : await prisma.business.updateMany({ where: { id: current.id, slugChangedAt: null }, data });
    if (updated.count === 0) return res.status(409).json({ success: false, message: "Your public link can only be changed once" });
    return res.json({ success: true, slug, canChangeSlug: false });
  } catch (error) {
    if (isUniqueConflict(error)) return res.status(409).json({ success: false, message: "That public link name is already in use" });
    console.error("Public slug update error:", error);
    return res.status(500).json({ success: false, message: "Unable to update public link" });
  }
};
