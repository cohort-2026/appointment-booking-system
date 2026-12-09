# Sprint 2 database foundation

This is shared data structure, not a new API framework. Extend the existing
role-based routers/controllers and validators as domain work is implemented.
No new route, response wrapper, contracts.ts file, dependency or runtime service
is introduced. Redis is independent. Keep existing named success responses and
{success:false,message} errors. Reuse time.ts and phase1-validation.ts; add focused
domain validation only where needed. Existing package response compatibility stays.

## What stays authoritative

- User: account identity, role and authentication state.
- Business / SoleProvider: existing provider identities. Do not add a generic
  Provider table just to unify controller code.
- BusinessStaff / StaffService: staff membership and service qualification.
- Service: offered duration/price/recovery. Longer sessions can be separate services.
- Appointment: saved visit, duration/price/recovery snapshots and lifecycle state.
- AppointmentEvent: audit history saved atomically with appointment changes.
- Package / ProviderSubscription: catalogue and entitlement/subscription history.

A client is a User linked through a provider's appointments. No new Client or
Booking table is necessary. Calculated readiness, client counts and ratings
averages are not stored as competing sources of truth.

## Additions and owners

| Domain | Data supplied | Endpoint/service work still needed |
| --- | --- | --- |
| Member 1: scheduling | TimeOff; BusinessStaff.active/inheritsBusinessHours; split business hours; AppointmentEvent old/new staff IDs | Effective schedules; safe staff/hour/service edits; clash checks; calendar and owner moves; booking integration |
| Member 3: plans/setup | UpgradeRequest; slugs, slugChangedAt, onboardingCompletedAt | Catalogue/usage; eligibility and decisions; slug allocation/edit rules; readiness |
| Member 4: clients/insights | ClientNote; provider/customer appointment indexes | Scoped clients/history/notes; reporting definitions and CSV |
| Reviews backend owner, with Member 5 frontend | Review; appointment review-request dates; REVIEW_REQUEST kind | Owned-completed-visit eligibility; review/reply/moderation APIs; delivery if agreed |

## Scheduling semantics

TimeOff requires exactly one businessId, staffId or soleProviderId and endsAt >
startsAt. Staff leave uses staffId ONLY; derive the business through BusinessStaff.
Business closures use businessId ONLY. Use UTC instants. createdByUserId is derived
from authentication; reasons remain private to permitted operational users.
The database does not reject overlapping leave or clashes with appointments.

Existing staff remain active. Any previously saved Availability rows, including
inactive ones, set inheritsBusinessHours=false. Staff without rows retain true.
For the future API, preserve the existing inheritsBusinessSchedule response name
and map it to this DB field. Explicit false with no rows means unavailable;
true means inherit the business schedule. Update all writers/readers together.

BusinessAvailability no longer has one unique row per weekday, allowing split
shifts. The existing validator already checks non-overlapping intervals. Existing
business GET/PUT handlers still collapse/restrict rows: extend those handlers and
the editor before claiming split-shift UI support. Do not add parallel hours APIs.

Booking and replacement availability use the shared effective-schedule reader for
time off, active staff and explicit inheritance. Generate fixed starts from weekly
working intervals and then reject leave conflicts; do not shift anchors by turning
leave into new weekly opening times. Provider schedule locks and Serializable
booking/move transactions protect the final write.

oldStaffId/newStaffId are nullable audit strings, not new staff relationships.
Future move code writes them with old/new schedule values in the same transaction.

## Plans and public setup

UpgradeRequest has exactly one provider scope, different from/to packages and at
most one OPEN request per provider. Partial unique indexes enforce the last rule.
An admin decision validates the current subscription and target type, then records
the request decision. Approval does not activate a subscription or prove payment;
the agreed activation step remains separate. Booking capacity reads the latest
subscription and requires ACTIVE, GRACE_PERIOD or PAST_DUE status. A null recorded
limit inherits the package limit; only a resolved null limit is unlimited. A missing,
CANCELLED or EXPIRED subscription returns 503 instead of granting unlimited capacity;
an older active row cannot override a newer cancelled or expired row. Sole-provider capacity is
shared across the provider; business capacity is per assigned staff member. Every
non-cancelled appointment on the SAST calendar day counts, including completed and
no-show appointments. Availability returns no slots with reason FULLY_BOOKED when
the relevant diary has reached that limit. Customer and owner moves use the same
check inside their transaction, excluding the appointment being moved and counting
the destination staff diary. New multi-appointment transactions also validate the
whole batch. Customer daily booking limits remain a separate active-only rule.

The migration backfills existing slugs; setup readiness allocates a normalized,
collision-checked initial slug for new profiles without consuming the one allowed
user edit. Public links include the provider kind and continue to accept legacy IDs.
Readiness is derived from profile details, email verification, services/staff, and
recurring service fit. It uses the existing fixed-start generator and business/staff
intersection rules, including explicit inheritance, active verified assignments,
service duration and minimum recovery. It is a configuration checklist: bookings,
temporary leave and subscription status remain live availability checks. A public
link does not itself bypass the existing visibility rules. Public reviews resolve
slugs to the provider's canonical ID before selecting appointments.

GET /api/providers/packages?providerType=BUSINESS or SOLE_PROVIDER exposes the same
safe Package projection used by the business catalogue. The Pricing page reads it
instead of maintaining separate prices and limits. Existing owner endpoints remain
protected; the sole-provider catalogue keeps its array response and includes the
package IDs needed for upgrade requests. New accounts still start on Basic.

## Member 4: database handoff

Query provider-scoped Appointment relationships to derive clients. Do not return
all users, add a second customer store, or expose notes through customer APIs.
ClientNote stores one businessId/soleProviderId, customerId, authorUserId, body
(max 1000) and createdAt. Body must be nonempty. Derive provider and author from
the session, validate the customer's provider relationship, and select safe fields.
Foreign keys do not enforce that relationship or user roles. Owners manage private
client notes within their own business or sole-provider workspace. Staff can read
business-scoped client notes only through appointments assigned to them in that
business; staff appointment queries filter by both staffId and businessId. Customer
booking notes remain a separate field. Customer responses never include internal
client notes, and ADMIN is not blanket private-note access.

Reuse bookedDurationMinutes/bookedPrice for documented legacy snapshot fallbacks.
Use saved values for historical reports; unknown price remains unknown. Recorded
service value is not collected payment. Pagination can use the existing admin
response shape with a domain-specific array such as clients or notes. Parse query
values strictly. Reports/CSV share scope, filters and metric definitions. Use time.ts
for SAST boundaries. Utilisation consumes Member 1's effective schedule/time-off
reader; it does not create a second slot engine. Historical weekly schedule
versions are not stored. Record this limitation in the reporting documentation;
keep interface help concise and relevant to the current action.

## Reviews and notifications

Review belongs to Appointment; a unique appointmentId rejects duplicates. Rating
must be 1..5. Comment/reply/moderation text is capped at 500. The database does NOT
check completed status, customer ownership, edit deadlines, reply rights or hiding
permissions. Domain services enforce them. Public review feeds exclude contact
details and hidden reviews. Customers can edit their completed-visit review for
30 days, owners can update replies, and admins can hide/restore with scoped APIs.

Completion writes history and a REVIEW_REQUEST outbox row in the same transaction,
due 24 hours after the completion action. The daily/manual job claims due records,
rechecks eligibility, issues a purpose-bound seven-day signed review link, and
records success or a retry delay. The next job run determines actual send time.
Normal concurrent workers are claim protected; provider acceptance followed by a
lost response can still lead to another send attempt. This is not an exactly-once
external delivery guarantee. OutboxMessage is not a booking group or checkout store.

Review forms preserve drafts after recoverable submission failures; duplicate
submission conflicts have an already-reviewed state. Admin lists consume their
existing pagination metadata. Upgrade transaction conflicts return 409 so clients
can refresh the current request. These changes do not activate subscriptions.

Keep operational caveats and implementation detail in documentation. Product
screens should use short loading/error states and contextual status messages;
retain the booking terms and required action fields rather than adding repeated
implementation disclaimers.

## Constraints, indexes and migration discipline

The shared SQL includes foreign keys, scope checks, time/rating/note checks, review
uniqueness, one-open-upgrade indexes and provider/customer query indexes. Some SQL
checks/partial indexes are not expressible in schema.prisma; keep the migration.
Do not db push/reset the shared database. Keep Prisma migrations authoritative;
database/schema.sql is older reference, not an alternative setup script.

Existing models have nullable provider references. Before adding stronger legacy
scope constraints, audit real data and use a NEW reviewed migration. Endpoints must
already ensure same-business service/staff assignments and matching appointment
provider/service/staff ownership. A set of independent foreign keys is insufficient.
No legacy cleanup, delete, reseed or new automatic plan assignment is performed here.

The schema and migration SQL are byte-identical to earlier foundation patch 01 and
the refined schema/contracts pack. Migration:
20261202090000_sprint2_shared_foundations. Never edit it if already applied.
The upgrade patches remove unused helpers/docs and improve the isolated test;
they do not undo or replay a migration. Stop if old endpoint patches 02/03 were
applied: those depend on the removed helpers and need separate reconciliation.

## Handoff without new abstractions

Keep existing domain routers and response keys; add only genuinely missing paths.
Simple CRUD may stay in controllers. Put shared business rules and multi-record
transactions in focused domain services. Each issue records method/path, roles,
small request/response examples, relevant models and acceptance checks.

The coordinator applies the reviewed migration once to the intended TEST branch.
Teammates pull the schema commit, regenerate Prisma Client and use an approved dev
connection or their own migrated local DB. Git does not carry .env. Share access
privately; never publish credentials in issues. New schema needs get a new reviewed
migration rather than editing this one independently in several branches.
