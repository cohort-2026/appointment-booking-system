# Hours and explicit inheritance: first scheduling increment

Base: feature/sprint2 at 550a7058b58084d2dc50a56a30f22af4417a578a.
Requires the existing Sprint 2 database foundation migration. No new migration,
package dependency, frontend layout or general API contract layer is introduced.
Test scripts are deliberately not included in this patch.

## Existing routes extended

- GET/PUT /api/business/availability: retain {success,availability}; save/read
  split shifts. GET still supplies inactive defaults for missing weekdays and
  now preserves EVERY saved interval instead of collapsing by weekday.
- GET/PUT /api/provider/availability: retain {success,availability}; save protects
  future active appointments.
- GET/PUT /api/staff/availability: retain schedule/businessSchedule and return the
  stored explicit inheritance flag as inheritsBusinessSchedule.
- GET /api/business/staff/:staffId/calendar: uses explicit inheritance.
- Existing booking and customer rescheduling paths consume the same flag.

New owner routes (BUSINESS_OWNER plus same-business ownership):
- GET /api/business/staff/:staffId/availability
- PUT /api/business/staff/:staffId/availability

They use the same staff response as self-service. Wrong role is 403; missing or
other-owner staff is 404. No body-provided owner/business IDs authorize changes.

## Staff PUT requests

Follow business hours; discard any old personal rows:

```json
{"inheritsBusinessSchedule":true}
```

Explicitly unavailable (this is different from inheriting):

```json
{"inheritsBusinessSchedule":false,"availability":[]}
```

Explicit split hours:

```json
{"inheritsBusinessSchedule":false,"availability":[{"dayOfWeek":1,"startTime":"08:00","endTime":"12:00","active":true},{"dayOfWeek":1,"startTime":"13:00","endTime":"16:00","active":true}]}
```

A PUT replaces the whole weekly schedule. Omitted weekdays have no personal hours.
Business and provider PUTs keep the same availability array without an inheritance
flag. Day 0 is Sunday; times are SAST HH:mm. The existing validator rejects invalid
or overlapping intervals. Staff windows are intersected with business windows.

Legacy compatibility: the current staff screen sends {availability:[]} for its
"Use business hours" button. That unflagged request STILL means inherit. An
unflagged nonempty availability array means explicit mode. New clients should
always send the boolean; false+[] is how they explicitly close the schedule.
Null/nonboolean flags, unknown staff payload fields, and true+nonempty personal
hours are rejected. Switching inheritance updates flag and rows atomically.
The DB field remains inheritsBusinessHours; the API property keeps the existing
inheritsBusinessSchedule name. Read the flag, not merely schedule.length.

## Protecting future bookings

Hours writes inspect future CONFIRMED/RESCHEDULED appointments using saved service
end/duration/recovery (documented legacy fallback only when snapshots are missing).
A change that leaves a visit outside effective hours returns 409 and up to 20 safe
conflict summaries. The entire edit is rolled back. Cancelled visits do not block
hours edits. Existing historical rows are not rewritten or deleted.

Existing appointments need not match a newly shifted fixed-slot anchor: their
saved interval must fit. New bookings still use the fixed-start engine. Recovery
must fit before an internal break; the existing exception allowing recovery after
the final closing is preserved. This increment protects future visits, not a
retroactive audit/correction of past or already-started visits.

Provider row locks plus Serializable transactions coordinate hours writes with
booking and customer moves/cancellation. A competing write may return 409; refresh
and retry after reviewing. No automatic retry of uncertain booking creation is
added. The provider lock is intentionally broad; different staff writes within a
business can wait on each other. Older status/service/invitation paths have not
all been converted into a universal scheduling-write protocol by this increment.

## Existing frontend and remaining work

The current staff "Use business hours" request remains compatible. Current
one-interval-per-day editors do NOT fully support split shifts: business/staff
editors can flatten split rows if they load and resave them. Exercise split-shift
changes through these APIs until Member 2 updates the editors. No full split-shift
frontend or owner control screen is claimed by this backend patch.

Staff activation/deactivation, assignment editing, TimeOff APIs/enforcement,
business-wide calendar range reads, owner moves and subscription capacity remain
later increments. No new activity setting is exposed here. Invitation acceptance
already creates staff with no personal rows and the schema's inherits=true default;
that path needs no new hours algorithm. Fixed starts, booking modes, cutoff,
notifications and appointment history semantics otherwise remain in place.

Reuse schedule.service.ts for schedule write/protection operations and the
existing availability.service.ts for pure interval calculations. Extend existing
role routers; preserve named responses and phase1-validation.ts style. Do not
introduce another generic contracts/framework layer for the next increment.
