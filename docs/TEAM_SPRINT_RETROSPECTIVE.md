# Team Feedback: Sprint Planning and Delivery

## Purpose and evidence

This retrospective compares the team's sprint setup and the implementation currently checked into this repository. It is intended to help the team improve planning, handoffs, and verification; it is not a replacement for checking GitHub issue acceptance criteria or deployment status.

The repository contains:

- The Week 4 authentication and authorization feedback PDF (`docs/feedback/appointment-booking-system-feedback.pdf`, dated 11 September 2026).
- Planning-presentation feedback (`docs/planing-presentation-feedback.md`).
- The Sprint 1 plan and the code review dated 25 November 2026 (`SPRINT_1_PLAN.md`, `SPRINT_1_FEEDBACK_REVIEW.md`).
- The M3–M5 team plan (`docs/Core Features Plan M3 to M5 (Upload Version).md`) and Sprint 2 database handoff (`backend/docs/database-foundation.md`).
- Merged Sprint 2 work visible in the current branch, including the schedule UI and the platform migration/review-request-processing changes.

There is **no dedicated Sprint 2 feedback report** in the checked-in documentation. `docs/feedback/f.md` is empty. Sprint 2 observations below are therefore based on the plan and current code, not attributed to a mentor or presented as formal Sprint 2 feedback. Confirm these findings with the Sprint 2 reviewers and GitHub issue history.

## What the team did well

1. **Planned around real dependencies.** The M3 → M4 → M5 sequence correctly recognizes that service setup and provider availability are prerequisites for useful booking. The later Sprint 2 handoff also maps shared database work to scheduling, setup, client, and review responsibilities.
2. **Made work more actionable.** The M3–M5 plan breaks work into owned issues, names a reviewer, calls for acceptance criteria, and asks for an API contract before frontend integration. Pairing, stand-ups, small PRs, and review within 24 hours are good safeguards against integration surprises.
3. **Built beyond the early demo baseline.** The current repository includes role-specific account flows, provider discovery, services and schedules, customer bookings and appointment changes, staff invitations, reviews, analytics, and administration. The initial Week 4 feedback's main session-storage and shared-auth concerns were followed by cookie-based authentication, credential-aware CORS, a shared auth flow, and a server logout route.
4. **Treated domain rules as shared data, not just screens.** The Sprint 2 database handoff records appointment snapshots and events, time-off and schedule inheritance, package capacity, upgrade requests, client notes, and review-request processing. It also calls out transaction and data-ownership requirements that are easy to miss in a UI-only plan.
5. **Included testing and demo work in the plan.** Manual checklists, authorization checks, integration days, and release/demo milestones are better than treating testing as an optional final task.

## Feedback on how the two sprints were configured

### Sprint 1: a strong backlog, but verification and security work needed more depth

The Sprint 1 plan gives issues a clear sequence and surfaces dependencies. The 25 November review is particularly useful because it distinguishes “code exists” from “acceptance criteria are proven.”

The main lesson is to make security and failure behavior part of the issue's acceptance criteria, not a follow-up review. The review identified concerns including cross-tab identity and stale sessions, token revocation after logout/password reset, distributed login attempts, concurrent OTP attempts, customer-history pagination, and truthfulness of page states. Several of these cannot be validated by confirming that login or booking works once; they need explicit negative, concurrent, and recovery scenarios.

The review also marked several items incomplete or unverified: secure logged-out appointment management, reliable booking-notification delivery and the admin message view, reminder batching/recovery, and deployment/schema verification. Treat those statuses as items to re-check against the current branch and issue history, not as evidence that they have since been fixed.

### Sprint 2: better shared planning, but close the loop with evidence

The M3–M5 plan improves task ownership and handoff discipline. The database-foundation document is also a useful contract for migration scope and scheduling/review semantics. Current code confirms that the work is not just planned: relevant domain routers are mounted, role-specific screens exist, and the migration/review-request work is present.

The next improvement is to connect each sprint goal to one observable exit result: the issue and its acceptance criteria, the tested role and data setup, the test evidence, and any known limitation. “Merged” or “the page exists” should not be the same as “the user journey is verified.” For shared database work, record which migration was applied to the intended test environment and avoid treating the older `database/schema.sql` as the current migration source; the Sprint 2 database handoff identifies Prisma migrations as authoritative.

## Gaps and risks to resolve

| Finding | Why it matters | Recommended team action |
| --- | --- | --- |
| Sprint 2 feedback is absent from this checkout | The team cannot reliably say which Sprint 2 feedback was accepted, deferred, or rejected. | Ask the reviewer for the report or meeting notes; add a dated response log linked to the issues it affects. Until then, label repository observations as an internal audit. |
| Planning documents disagree on team size and status | The working plan describes a 3-member team, while the M3–M5 plan assigns five members. The root README still describes the project as planning-only, and `CORE_PLATFORM_FEATURES_PLAN.md` describes an earlier, largely unimplemented baseline. | Select a current plan and update or clearly archive older plans. Put the current status, sprint scope, owners, and plan date near the top. |
| Not every planned item has visible test evidence | There is a frontend booking test file and database-foundation verification material, but the package scripts do not expose a normal test command and no backend `*.test.*` files were found in this checkout. A green build alone cannot prove authorization, migrations, or real delivery. | Publish a repeatable test entry point and record API, role-isolation, migration, and end-to-end results per sprint. Keep mock UI tests distinct from live integration tests. |
| Some important journeys remain incomplete or need re-verification | `/manage/:token` currently redirects to the customer dashboard rather than providing logged-out management. The Sprint 1 review also flagged booking-email outbox delivery, the admin sent-message UI, reminder reliability, and auth edge cases. | Track each gap to an issue and owner. Test the current behavior before marking anything done; never report an unimplemented path as passing. |
| Feature names can hide different scopes | Sprint 2 includes review-request outbox processing, which is not by itself proof that booking/cancellation/reschedule notifications use a durable outbox. Similarly, upgrade requests do not prove that paid subscription activation or customer payments exist. | State the exact event, actor, and outcome in acceptance criteria; test each notification type and package lifecycle separately. |
| The QA plan should represent all roles and data boundaries | A customer booking happy path will not exercise staff invitations, owner/staff permissions, cross-business isolation, admin moderation, or privacy of client notes. | Use the role-based matrix in `TESTER_GUIDE.md`; include negative authorization tests using separate test accounts and workspaces. |

## Suggested improvements for the next sprint

1. At sprint kickoff, identify one current scope document and the issue acceptance criteria; explicitly mark older plans as historical.
2. Confirm product rules before implementation: actors, state transitions, cancellation cutoff, timezone, package limits, notification expectations, and what is deliberately out of scope.
3. Keep the API contract and database migration plan reviewable before dependent frontend work begins.
4. Make issue acceptance criteria testable across success, validation, authorization, conflict, empty, retry, and recovery cases.
5. Reserve time during the sprint for the test team to get stable accounts and representative data, then test integrated journeys before the demo.
6. At sprint close, record: merged work, tests run and results, known gaps, deployment checked, feedback disposition, and who owns follow-up.

## Current-scope caveat

This document reviews checked-in artifacts and code only. It does not confirm production deployment, email delivery, cron execution, real database contents, or the state of GitHub issues. Verify those independently before using this retrospective as a release sign-off.
