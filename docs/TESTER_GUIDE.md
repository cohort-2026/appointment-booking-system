# Appointment Booking System — Tester Guide

## 1. Project overview

The Appointment Booking System is a multi-role platform for customers to discover service providers and book appointments. It supports:

- **Sole providers** managing a public profile, services, availability, appointments, and reviews.
- **Businesses** managing services, staff, schedules, appointments, clients, and reviews.
- **Business staff** managing their own schedule and assigned appointments.
- **Customers** browsing providers, booking appointments, viewing appointment history, and making eligible changes.
- **Administrators** viewing platform information, moderating reviews, deciding upgrade requests, and running permitted jobs.

The core journey is: a provider or business configures bookable services and working hours; a customer selects a provider, service, date and available time; the system confirms the booking and both sides can view and manage it according to their role.

Bookings are free in the MVP. Package and upgrade-request screens do not mean that customer payments or paid subscription activation are available. Do not enter real payment details.

## 2. Before testing

### Use an approved environment

- Use the staging/test URL and test accounts supplied by the team. This guide does not include credentials or a deployment URL.
- Do not use production customer data, real email addresses, or real appointment details. Do not run destructive tests against a shared database.
- Ask the team before triggering manual jobs, sending real emails, changing admin settings, or testing account lockout/rate limits.
- Use a current desktop browser and at least one narrow/mobile viewport. Record browser and operating system with every defect.

### Accounts and sample data

Ask the coordinator for separate verified accounts for customer, sole provider, business owner, business staff, and admin roles. Test role boundaries with separate accounts; do not promote or modify shared accounts.

The checked-in regular seed script creates package records, not demo users. The admin seed requires private `ADMIN_EMAIL` and `ADMIN_PASSWORD` configuration. Do not assume that test accounts exist in a newly reset environment.

For booking scenarios, prepare:

1. A verified sole-provider account or business with a complete public profile.
2. At least one active service with a duration and, if relevant, recovery/buffer time.
3. Future weekly availability in the configured timezone; for a business, an active staff member assigned to that service with eligible availability.
4. A customer account that can sign in.
5. A second customer or staff/provider account for permission and booking-conflict checks.

Do not share OTPs, reset codes, invitation tokens, review links, passwords, cookies, or private client notes in bug reports.

### Useful application areas

| Role | Main entry points |
| --- | --- |
| Public visitor | `/`, `/providers`, `/providers/:id`, `/register`, `/login` |
| Customer | `/dashboard/customer`, `/dashboard/customer/book`, `/dashboard/customer/appointments` |
| Sole provider | `/dashboard/provider`, `/dashboard/provider/services`, `/dashboard/provider/availability`, `/dashboard/provider/appointments` |
| Business owner | `/dashboard/business`, `/dashboard/business/services`, `/dashboard/business/staff`, `/dashboard/business/appointments` |
| Business staff | `/accept-staff-invitation`, then `/dashboard/staff` |
| Administrator | `/dashboard/admin` |
| Reviews | Public provider profiles and the role-specific dashboard review pages |

The app also includes profile, calendar, analytics, client, setup-readiness, package, and appointment-detail areas. Use the dashboard navigation to find role-specific pages.

## 3. Test approach

For each scenario:

1. Start from the stated role and prepared data.
2. Follow the visible UI, not a direct API shortcut, unless the coordinator asks for API testing.
3. Capture the expected result and actual result, including any status, error, or confirmation displayed.
4. Repeat once after refresh if persistence is part of the scenario.
5. Use a second role/account for access-control checks.
6. Stop and report if a test could send real messages, change shared data, or affect another tester.

Use the system's configured timezone when comparing availability and appointment times. Do not assume the computer's local timezone is the business timezone.

## 4. Manual test scenarios

### A. Registration, sign-in, and session

- Register a test customer, sole provider, and business owner using distinct test emails. Check required fields, validation, duplicate email handling, verification flow, and role-appropriate landing page.
- Sign in with valid and invalid details. Refresh a protected page, then sign out and confirm protected pages no longer open.
- Check that one role cannot use another role's dashboard or actions. For example, a customer should not be able to access provider or admin pages.
- Check registration and verification errors without repeatedly requesting OTPs; rate limits may apply.
- If a session appears stale after an account switch or a temporary network failure, record the steps and do not assume the UI's displayed identity is authoritative.

### B. Provider discovery and public profile

- Open `/providers`; search and filter providers/services, move between pages, and open a provider profile.
- Confirm only visible, active/bookable services are offered for booking; verify profile, service, location and review information matches the configured test data.
- Try a provider with incomplete setup or no eligible availability. The page should explain unavailability rather than inventing times.
- On a narrow viewport, verify search, filters, profile content, and booking controls remain usable.

### C. Sole-provider setup

- Update the provider profile and public link/setup fields; refresh and confirm saved values persist.
- Create a service, edit it, deactivate it, and verify deactivated services are no longer offered publicly. Use only disposable test records.
- Set weekly availability and a future time-off period. Check that available slots fit the complete service duration and do not overlap appointments or time off.
- Check invalid and overlapping schedule input. The system should reject it clearly and preserve the previous valid schedule.
- View the provider dashboard, calendar, appointments, clients, analytics, and reviews; note empty states separately from errors.

### D. Business and staff setup

- Update the business profile and setup readiness. Add a service, change its details/status, and verify public visibility follows its active/bookable state.
- Invite a staff test account. Complete the invitation using the supplied test email and verify the staff member reaches the staff dashboard.
- Assign and unassign services for staff, edit staff details, and configure staff availability/time off. Confirm only eligible assigned staff are offered for a business service.
- Check the business calendar and staff calendar after creating a booking. Confirm an owner cannot view or edit another business's staff or appointments.
- Test boundary conditions such as inactive staff, unassigned service, missing availability, split business hours, and staff inheriting versus not inheriting business hours.

### E. Customer booking and appointment management

- Sign in as a customer and book a future slot for a sole provider. Repeat with a business service and select an eligible staff member.
- Confirm the booking details, provider/service/staff, date/time, and status on the confirmation page and appointment detail page. Refresh and verify that the saved appointment remains available.
- Try an unavailable/past slot, a slot taken by another test customer, and a booking beyond an applicable package limit. The server should reject invalid bookings and let the customer choose again; do not treat a displayed slot as a guarantee.
- View upcoming and past appointments. Check details, status, history, and any available calendar download.
- Cancel and reschedule only eligible future appointments. Verify the cutoff and status rules, refresh the list/detail, and confirm the history reflects the change.
- Check that a customer cannot open or change another customer's appointment by changing a URL or selecting another account's data.

### F. Provider, business, and staff appointment actions

- Open an appointment from the relevant provider/business/staff calendar or list.
- Change status only through actions the current role is allowed to perform. Verify completion/no-show and cancellation/reschedule outcomes are reflected in the calendar, customer view, and appointment history.
- Move an appointment to an available slot and try a conflicting slot. Confirm a failed move leaves the original booking intact.
- Verify staff only sees appointments assigned to that staff member and business, and cannot manage another business's records.

### G. Reviews and review requests

- After an eligible completed appointment, check the review-request experience if the test environment supports sending/processing review messages.
- Submit one review, check rating/comment validation, then verify the review appears on the public provider profile.
- Test duplicate submission and an eligible review edit. Confirm a customer cannot review a visit they do not own or one that is not eligible.
- As a provider/business owner, reply to an eligible review. As admin, hide and restore a review using a test record and confirm public visibility changes.
- Do not reuse or publish review-request tokens. If no email arrives, record mail configuration and job timing as environment dependencies rather than assuming the UI flow is broken.

### H. Clients, analytics, packages, and admin

- As a provider/business owner, search and filter client records and check the permitted appointment history and private notes. Verify a customer cannot see internal notes and staff sees only notes permitted by its assigned-business context.
- Check analytics date filters, totals, CSV export, and empty-data behavior against the test appointments. Record discrepancies with the selected dates and timezone.
- Review package catalogue, current package, usage/capacity, and upgrade-request flow. An approved upgrade request is not proof that payment or subscription activation occurred.
- As admin, check dashboard totals and review moderation/upgrade-request actions. If manual job controls are in scope, run only against approved test data and record the time and result.
- Check admin outbox/message visibility separately from review-request delivery. The existence of an API endpoint or outbox record does not prove every booking email was sent.

### I. Responsive and recovery checks

- Repeat high-value customer and provider journeys at mobile width and keyboard-only where practical.
- Check loading, empty, error, retry, validation, conflict, and success states.
- Refresh during navigation and after successful changes. Retry only when the UI indicates it is safe; avoid duplicate submissions.
- Note any control that appears enabled when the server rejects the action, or any success message that appears despite a failed save.

## 5. Known limitations to account for

These are known from the checked-in code/review and should be recorded as expected gaps until the team confirms a fix:

- `/manage/:token` currently redirects to the customer appointments page. The logged-out token-based management experience should not be marked as passing.
- The Sprint 1 review identified gaps around durable booking/cancellation/reschedule email delivery, the admin sent-message UI, reminder batching/recovery, cross-tab/session edge cases, and account-aware/concurrent authentication limits. Recheck current behavior and issue status before treating any as resolved.
- Sprint 2 review-request outbox processing is a distinct flow; it does not by itself prove booking notification delivery is durable.
- Local unit/UI tests use mocks and do not demonstrate deployed email, cron, cookie, or production database behavior.
- No production deployment or live service behavior is verified by this guide.

If a test depends on a feature marked incomplete, document the observed behavior and report it as a gap; do not work around the missing feature or change shared records to force a pass.

## 6. Defect report template

Include:

- **Title:** short description and affected role/area
- **Environment:** test URL, build/commit if known, browser/OS, viewport
- **Role and setup:** test role and the relevant service/availability/appointment state (no credentials)
- **Steps to reproduce:** numbered, minimal, repeatable steps
- **Expected result:**
- **Actual result:** include exact visible error/status and whether data changed
- **Frequency:** every time / intermittent / once
- **Evidence:** screenshot or short recording with names, emails, tokens and customer details removed
- **Impact:** blocks booking / data or permission concern / incorrect state / visual issue

Report suspected data exposure, cross-role access, lost appointments, or unauthorized changes promptly to the project coordinator. Do not try to access real users' data to confirm a suspicion.

## 7. Automated test coverage note

The checked-in frontend has `frontend/tests/booking.test.tsx`, which exercises mocked booking journeys. The backend package does not expose a standard test script in `backend/package.json`; database foundation verification scripts are separate. These checks are useful but do not replace the manual role, integration, email, migration, and deployment scenarios above. Ask the coordinator for the approved commands and environment before running database verification against a shared database.
