# CHANGELOG — SRS Gap-Closure Pass

This update brings the CommunityLink implementation in line with the Software Requirements
Specification (Assignment 1, Part A) — specifically the functional requirements (FR-1 to FR-7),
business rules (BR-1 to BR-6), the notification pipeline shown in Appendix B's diagrams
(Use Case, Class, Activity, Sequence), and NFR-18 (audit logging).

## Backend (`communitylink-backend/`)

### Models (`app/models.py`)
- `User`: added `is_verified`, `verification_token`, `failed_login_attempts`, `locked_until`,
  `reset_token` (+ expiry), `is_suspended`, `notify_email`, plus profile fields already present.
- New `OrgStaff` model — up to 5 staff accounts per organisation (FR-4.5).
- New `ForumPost` model — discussion threads per listing (FR-5.4).
- New `AdminAuditLog` model — every admin action, timestamped (NFR-18).
- `Notification` gained `type` and `link` fields to support the notification bell UI.
- `Opportunity` gained `match_notified` (guards duplicate FR-3.4 notifications) and a
  `forum_posts` relationship.

### New shared helpers (`app/utils.py`)
- `send_mail()` — sends via Flask-Mail if SMTP creds are configured; otherwise **prints the
  email to the console** so every flow is testable without a real mailbox.
- `notify()` — creates an in-app `Notification` and optionally emails it, respecting the
  user's `notify_email` preference (FR-7.3).
- `audit()` — writes an `AdminAuditLog` row.
- `user_org()` — resolves a user's organisation whether they're the owner or invited staff.

### Auth (`app/routes/auth.py`)
- FR-1.2 Email verification: `/verify-email`, `/resend-verification`.
- FR-1.3 Login lockout after 5 failed attempts within 10 minutes.
- FR-1.4 Password recovery: `/forgot-password`, `/reset-password` (1-hour token).
- FR-1.6 Account deletion: `DELETE /account` (GDPR / BR-6).
- FR-7.3 Notification preference now settable via `PUT /profile`.

### Opportunities (`app/routes/opportunities.py`)
- FR-2.5 Server-side `deadline_status` filter (the client already filtered locally — this adds
  a backend equivalent for larger datasets).
- FR-5.4 Discussion forum endpoints.
- FR-5.5 Peer-sharing endpoint (direct in-platform share to another user by email).
- BR-3 Reviews now require ≥30 seconds of dwell time on the listing before submission.
- Fixed a pre-existing bug where non-multipart form posts could 415.

### Organisations (`app/routes/organizations.py`)
- FR-4.4 `/analytics` — per-listing views/saves/ratings + totals.
- FR-4.5 `/staff`, `/staff/invite`, `/staff/<id>` — up to 5 staff accounts, invited by email
  (auto-creates an account with a temp password if the invitee doesn't have one yet).
- Listing create/edit/deactivate/reactivate now recognise staff, not just the owner.

### Admin (`app/routes/admin.py`)
- FR-6.3 `/users/<id>/suspend`, `/unsuspend`, `DELETE /users/<id>`.
- FR-6.5 `/broadcast` — notify all users, or filter by account type / country.
- NFR-18 `/audit-logs` — every approval, rejection, suspension, deletion, and broadcast is logged.
- Org/listing approve-reject now actually notify the submitter (email + in-app) — this closes
  the gap against the Sequence Diagram's `sendApprovalEmail()` step.
- Listing approval now triggers FR-3.4 match notifications to community members whose profile
  fits the new listing.

### Notifications (`app/routes/notifications.py`)
- FR-7.4 `unread-count` and `read-all` endpoints to power a notification bell.

### Background jobs (`app/scheduler.py`, new)
- FR-7.1 Deadline reminders — daily job, notifies bookmark-holders 7 days before a deadline.
- FR-7.2 Weekly digest — weekly job, emails/notifies members about new matching listings.
- Wired into the app factory (`app/__init__.py`), toggleable via `SCHEDULER_ENABLED`.

## Frontend (`user.js`)

- **Notification bell** in the nav with unread badge, dropdown, mark-read / mark-all-read.
- **Email verification banner** + resend button; auto-handles `?verify_token=` links from email.
- **Forgot/reset password** flow, including `?reset_token=` deep links.
- **Profile modal** now has an Account tab: notification preference toggle, resend-verification,
  and self-service account deletion.
- **Org dashboard**: new Analytics tab (views/saves/ratings) and Staff tab (invite/remove, max 5).
- **Admin dashboard**: new Users tab (suspend/unsuspend/delete), Broadcast composer, and Audit
  Log tab, alongside the existing approvals Overview.
- **Opportunity detail modal**: discussion forum, peer-sharing by email, and the BR-3 dwell-time
  check before a review can be submitted.

## Removed

- `admin.html` / `admin.js` — an orphaned static mockup (hardcoded numbers, non-functional
  buttons) that wasn't linked from anywhere. The real, backend-wired admin dashboard has always
  lived inside `user.js`'s SPA, reachable via Ctrl+Shift+A or an admin login.
- Two unused illustration SVGs that only `admin.html` referenced.

## Testing

Every new backend endpoint was exercised end-to-end via Flask's test client against a real
SQLite database: registration → email verification → login lockout → password reset →
organisation registration/approval → staff invite → listing creation/approval → FR-3.4 match
notification → discussion forum → analytics → broadcast → audit log → suspend/unsuspend →
account deletion. All passed. Every `/api/...` call in `user.js` was cross-checked against the
live Flask route table for an exact match.
