# CommunityLink

CommunityLink is a web platform connecting South Sudanese students, youth, and job-seekers with opportunities — scholarships, internships, fellowships, jobs, mentorships, and events — posted by verified organisations and approved by an admin, plus live jobs pulled from the JSearch API via RapidAPI.

Built by **Andrew Thon Riem Alier** — African Leadership University.

---

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [User Roles](#user-roles)
- [UI & Frontend](#ui--frontend)
- [Background Jobs](#background-jobs)
- [API Reference](#api-reference)
- [Changelog](#changelog)

---

## Overview

CommunityLink addresses South Sudan's opportunity information gap, only 15.7% (approximately 1.9 million people) of the population has access to internet, yet scholarships, jobs, and training programmes exist. This platform makes them visible, searchable, and accessible in one place.

The Flask backend serves both the REST API (`/api/...`) and the static frontend (`user.html`, `user.js`, `styles.css`) from the same process. There is no separate frontend build step. The admin dashboard is not a separate page, it's a role-gated view inside the same single-page app (`user.js`), reachable by logging in with an admin account, or via the **Ctrl+Shift+A** shortcut.

---

## Features

**Discovery & catalogue**
- Public catalogue: browse community-posted listings and live JSearch jobs in one place
- Search & filters: keyword, category, location, and deadline (open / closing in 7 days / closing in 30 days)
- Personalised recommendations based on profile interests, goals, and location
- Bookmarks with automatic 7-day deadline reminders
- Reviews & ratings (one per user per listing; requires ~30s viewing the listing first)
- Discussion forum on every listing, and peer-to-peer sharing by email
- Deadline enforcement: expired listings are automatically hidden from the public catalogue

**Accounts & security**
- JWT authentication with 7-day access tokens
- Email verification on signup (dev mode logs the link to the console; swap in real SMTP creds for production)
- Account lockout after 5 failed logins within 10 minutes
- Forgot/reset password flow (1-hour expiring token)
- Self-service account deletion (GDPR right to erasure)
- Notification preferences (opt out of email, keep in-app alerts)

**Organisations**
- Organisation registration with admin approval workflow
- Post listings with poster image upload, edit, deactivate/reactivate
- Engagement analytics dashboard (views, saves, ratings per listing)
- Up to 5 staff accounts per organisation, invited by email

**Administration**
- Approve/reject organisations and listings
- User management; suspend, unsuspend, permanently delete accounts
- Moderate flagged reviews and reported listings
- Platform-wide broadcast notifications (all users, by account type, or by country)
- Admin audit log of every administrative action

**Notifications**
- In-app notification bell with unread badge
- New-match alerts when a listing goes live matching a member's profile
- Deadline reminders and a weekly digest, both run as background jobs
- All of the above optionally mirrored to email (dev mode: printed to console)

**Other**
- Live jobs: JSearch/RapidAPI integration with automatic retry on transient failures
- Responsive design: works on desktop and mobile

---

## Tech Stack

| Layer     | Technology                                      |
|-----------|-------------------------------------------------|
| Backend   | Python 3, Flask 3, Flask-SQLAlchemy, Flask-JWT-Extended, Flask-Bcrypt, Flask-Mail, Flask-Migrate, Flask-CORS, APScheduler |
| Database  | SQLite (development) / MySQL via PyMySQL (production) |
| Frontend  | Vanilla JavaScript (ES6+), HTML5, CSS3          |
| Live Jobs | JSearch API via RapidAPI                        |
| Server    | Gunicorn (production)                           |

---

## Project Structure

```
COMMUNITYLINK/
├── assets/
│   ├── illustrations/       # SVG illustrations used in the UI
│   └── images/               # Static images (choir.jpeg, mentor.jpeg)
├── communitylink-backend/
│   ├── app/
│   │   ├── routes/
│   │   │   ├── admin.py         # Approvals, user management, broadcast, audit log
│   │   │   ├── auth.py          # Register, login, verify email, password reset, account deletion
│   │   │   ├── community.py     # Bookmarks
│   │   │   ├── jobs.py          # JSearch proxy with retry
│   │   │   ├── notifications.py # In-app notifications, unread count
│   │   │   ├── opportunities.py # Listings CRUD, filters, reviews, forum, sharing
│   │   │   └── organizations.py # Org registration, listings, analytics, staff accounts
│   │   ├── __init__.py      # App factory, blueprint registration, scheduler bootstrap
│   │   ├── extensions.py    # db, bcrypt, jwt, mail, migrate
│   │   ├── models.py        # SQLAlchemy models (7 core entities + staff/audit tables)
│   │   ├── scheduler.py     # Background jobs: deadline reminders, weekly digest
│   │   └── utils.py         # require_role, notify(), send_mail(), audit(), user_org()
│   ├── uploads/              # Uploaded poster images (auto-created)
│   ├── .env.example          # Template for .env
│   ├── .gitignore
│   ├── config.py             # DevelopmentConfig / ProductionConfig
│   ├── requirements.txt
│   ├── run.py                # Entry point — seeds admin and starts server
│   └── seed.py
├── user.html                 # Single-page app shell (public / community / org / admin)
├── user.js                   # Main frontend logic (SPA — all roles, including admin)
└── styles.css                # Design system — Forest Green / Cream / Peach
```

---

## Getting Started

### Prerequisites

- Python 3.10+
- pip

### 1. Clone the repository

```powershell
git clone https://github.com/andrewthonriem/Community_Link.git
cd Community_Link
```

### 2. Create a virtual environment and install dependencies

```powershell
cd communitylink-backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

> **Important:** Always use this `venv`. If your IDE auto-activates a different `.venv` from another project, you will get `ModuleNotFoundError` for packages that are installed — just not in the right environment. Your prompt should show `(venv)`.

### 3. Create your `.env` file

```powershell
copy .env.example .env
```

Then open `.env` and fill in your values (see [Environment Variables](#environment-variables) below).

### 4. Get a free JSearch API key

The live jobs feature requires a RapidAPI key. This takes about 2 minutes and is completely free — no credit card needed.

1. Go to [rapidapi.com](https://rapidapi.com) and create a free account
2. Open the JSearch API page: https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch
3. Click **"Subscribe to Test"** and select the **Basic (free)** plan — 200 requests/month
4. On the same page, scroll to **"Header Parameters"** and copy the value next to `x-rapidapi-key`
5. Paste it into your `.env` file as `JSEARCH_KEY=your-copied-key`

> **Why isn't the key included in the repo?**
> API keys are credentials — committing them to a public GitHub repository exposes them to automated bots that scrape and abuse them within minutes. The `.env` file is listed in `.gitignore` so it is never committed. This is standard practice for all real-world projects. Each developer (or evaluator) uses their own free key.

### 5. About email

CommunityLink sends email for verification, password resets, staff invites, approvals, and notifications. If `MAIL_USERNAME` is left blank in `.env`, the app **does not fail** — it prints the email (subject + body + link) to the terminal instead, so every flow is fully testable without a real mailbox. To send real email, fill in `MAIL_SERVER` / `MAIL_USERNAME` / `MAIL_PASSWORD` (e.g. a Gmail app password) — no code changes required.

### 6. Check that port 5000 is free

The frontend is hardcoded to call `http://127.0.0.1:5000`. If anything else is already on port 5000, API calls will silently fail.

```powershell
netstat -ano | findstr :5000
```

Stop whatever is there, or change the port.

### 7. Run the server

```powershell
python run.py
```

This seeds a default admin account (using your `.env` credentials) and starts the dev server at **http://127.0.0.1:5000**.

---

## Environment Variables

Copy `.env.example` to `.env` and set these values:

| Variable              | Description                                                                 | Default / Example                  |
|------------------------|-----------------------------------------------------------------------------|------------------------------------|
| `SECRET_KEY`           | Flask session secret                                                        | `change-me-in-production`          |
| `JWT_SECRET_KEY`       | JWT signing secret                                                          | `jwt-change-me`                    |
| `DATABASE_URL`         | Leave blank for local SQLite. Set a full URI for MySQL in production.       | _(blank → uses `instance/dev.db`)_ |
| `MAIL_SERVER`          | SMTP server for outgoing email                                              | `smtp.gmail.com`                   |
| `MAIL_PORT`            | SMTP port                                                                   | `587`                              |
| `MAIL_USERNAME`        | SMTP login email — leave blank to print emails to the console instead       | `your@email.com`                   |
| `MAIL_PASSWORD`        | SMTP password or app password                                               | `yourpassword`                     |
| `MAIL_DEFAULT_SENDER`  | From address for outgoing emails                                            | `noreply@communitylink.org`        |
| `JSEARCH_KEY`          | Your RapidAPI key for JSearch                                               | _(set in `.env` only)_             |
| `ADMIN_EMAIL`          | Email for the seeded admin account                                          | _(set in `.env`)_                  |
| `ADMIN_PASSWORD`       | Password for the seeded admin account                                       | _(set in `.env`)_                  |
| `ADMIN_NAME`           | Display name for the seeded admin account                                   | _(set in `.env`)_                  |
| `FRONTEND_ORIGIN`      | Allowed CORS origin(s) in production                                        | `*`                                |
| `FRONTEND_URL`         | Base URL used to build verification/reset links in emails                   | `http://127.0.0.1:5000`            |
| `SCHEDULER_ENABLED`    | Set to `false` to disable the background reminder/digest jobs               | `true`                             |

---

## User Roles

| Role        | What they can do                                                                                  |
|-------------|-----------------------------------------------------------------------------------------------------|
| `guest`     | Browse the first 5 listings, search, view the public catalogue (limited)                            |
| `community` | Full catalogue access, bookmarks, reviews, forum posts, sharing, personalised recommendations       |
| `org`       | Everything a community member can do + register an organisation, post listings, view analytics, manage staff |
| `admin`     | Approve/reject organisations and listings, manage users, broadcast notifications, view the audit log |

### Admin login shortcut

Press **Ctrl + Shift + A** anywhere on the page to open the admin login modal.

---

## UI & Frontend

The entire frontend is a single-page application rendered by `user.js` into `<div id="cl-root">` inside `user.html`. There is no build step — the browser loads the JS directly.

### Design system (`styles.css`)

The design uses three core colour tokens:

| Token | Value | Usage |
|---|---|---|
| `--forest` | `#0D530E` | Primary brand, nav, headings |
| `--peach` | `#306D29` | Accent, buttons, tags |
| `--cream` | `#FBF5DD` | Page background |

### Search panel

The hero search panel (`.cl-float-panel`) sits below the nav bar and contains:

- **Keyword** — full-text search across title, org, and type (debounced 400ms)
- **Category** — dropdown filter by opportunity type
- **Location** — All / Juba / Remote
- **Listings count** — live total of community + JSearch results
- **Search button** — scrolls to the full catalogue

The panel uses a `flex` layout with thin dividers between fields and no extra gap, so all fields sit flush and evenly spaced. On screens ≤ 900px the dividers are hidden and fields wrap into a 2-column grid.

### Role-gated views

All four role views (`guest`, `community`, `org`, `admin`) are rendered by the same `user.js` file. The admin dashboard is not a separate page — it renders in place when the logged-in user's `user_type` is `admin`. Use **Ctrl + Shift + A** to open the admin login modal from any page.

---

## Background Jobs

Two jobs run automatically via APScheduler inside the Flask process (`app/scheduler.py`):

| Job                | Frequency | What it does |
|---------------------|-----------|---------------|
| Deadline reminders  | Every 24h | Notifies (in-app + email) anyone who bookmarked a listing closing within 7 days. Fires once per bookmark. |
| Weekly digest       | Every 7d  | Emails/notifies community members a summary of new listings from the past week that match their profile. |

Disable both by setting `SCHEDULER_ENABLED=false` in `.env` (recommended for automated tests).

---

## API Reference

All endpoints are prefixed with `/api`. Endpoints marked **JWT** require an `Authorization: Bearer <token>` header.

### Auth — `/api/auth`

| Method | Path                     | Auth | Description                                    |
|--------|--------------------------|------|-------------------------------------------------|
| POST   | `/register`              | —    | Register a new user, sends a verification email |
| POST   | `/login`                 | —    | Login, returns JWT token (locks after 5 failed attempts / 10 min) |
| GET    | `/me`                    | JWT  | Get current user profile                        |
| PUT    | `/profile`               | JWT  | Update profile fields / notification preference |
| POST   | `/verify-email`          | —    | Verify an account with its emailed token         |
| POST   | `/resend-verification`   | JWT  | Resend the verification email                    |
| POST   | `/forgot-password`       | —    | Request a password-reset email                   |
| POST   | `/reset-password`        | —    | Set a new password using a reset token            |
| DELETE | `/account`               | JWT  | Permanently delete the current account            |

### Opportunities — `/api/opportunities`

| Method | Path                    | Auth          | Description                                                  |
|--------|-------------------------|---------------|----------------------------------------------------------------|
| GET    | `/`                     | —             | List approved, non-expired listings (supports `q`, `type`, `location`, `deadline_status`) |
| GET    | `/<id>`                 | —             | Get a single listing with reviews                             |
| POST   | `/`                     | org / admin   | Create a listing (multipart/form-data)                        |
| PUT    | `/<id>`                 | org / admin   | Edit a listing                                                 |
| POST   | `/<id>/deactivate`      | org / admin   | Deactivate a listing                                           |
| POST   | `/<id>/reactivate`      | org / admin   | Send a listing back through moderation                         |
| POST   | `/<id>/bookmark`        | JWT           | Toggle bookmark on a listing                                   |
| POST   | `/<id>/reviews`         | JWT           | Add/update a review (requires ~30s viewing time)                |
| GET    | `/<id>/forum`           | —             | List discussion posts on a listing                             |
| POST   | `/<id>/forum`           | JWT           | Post to the discussion forum                                    |
| POST   | `/<id>/share`           | JWT           | Share a listing with another user by email                      |
| POST   | `/<id>/report`          | JWT           | Report a listing                                                 |
| GET    | `/recommended`          | JWT           | Personalised recommendations                                     |

### Organisations — `/api/organizations`

| Method | Path              | Auth        | Description                                     |
|--------|-------------------|-------------|---------------------------------------------------|
| POST   | `/register`       | JWT         | Register an organisation                          |
| GET    | `/mine`           | org / admin | Get the current user's organisation                |
| GET    | `/my-listings`    | org / admin | Get all listings for current org                   |
| GET    | `/`               | —           | List all approved organisations                    |
| GET    | `/analytics`      | org / admin | Per-listing engagement analytics (views/saves/ratings) |
| GET    | `/staff`          | org / admin | List staff on the current organisation              |
| POST   | `/staff/invite`   | org / admin | Invite a staff member by email (max 5)              |
| DELETE | `/staff/<id>`     | org / admin | Remove a staff member                                |

### Admin — `/api/admin`

| Method | Path                          | Auth  | Description                       |
|--------|-------------------------------|-------|-------------------------------------|
| GET    | `/stats`                      | admin | Platform statistics                 |
| GET    | `/orgs/pending`                | admin | List pending organisations          |
| POST   | `/orgs/<id>/approve`           | admin | Approve an organisation             |
| POST   | `/orgs/<id>/reject`            | admin | Reject an organisation              |
| GET    | `/listings/pending`            | admin | List pending listings               |
| POST   | `/listings/<id>/approve`       | admin | Approve a listing (triggers match notifications) |
| POST   | `/listings/<id>/reject`        | admin | Reject a listing                    |
| GET    | `/reviews/flagged`             | admin | List all reviews for moderation     |
| DELETE | `/reviews/<id>`                | admin | Remove a review                     |
| GET    | `/reports`                     | admin | List open reported listings         |
| POST   | `/reports/<id>/resolve`        | admin | Resolve a report                    |
| POST   | `/reports/<id>/dismiss`        | admin | Dismiss a report                    |
| GET    | `/users`                       | admin | List all registered users           |
| POST   | `/users/<id>/suspend`          | admin | Suspend a user account              |
| POST   | `/users/<id>/unsuspend`        | admin | Restore a suspended account         |
| DELETE | `/users/<id>`                  | admin | Permanently delete a user           |
| POST   | `/broadcast`                   | admin | Send a platform-wide notification   |
| GET    | `/audit-logs`                  | admin | View the admin action audit log     |
| GET    | `/export`                      | admin | CSV-ready platform summary          |

### Notifications — `/api/notifications`

| Method | Path              | Auth | Description                        |
|--------|-------------------|------|--------------------------------------|
| GET    | `/`               | JWT  | List the current user's notifications |
| GET    | `/unread-count`   | JWT  | Unread count for the bell badge       |
| POST   | `/<id>/read`      | JWT  | Mark one notification as read         |
| POST   | `/read-all`       | JWT  | Mark all notifications as read        |

### Jobs — `/api/jobs`

| Method | Path      | Auth | Description                              |
|--------|-----------|------|--------------------------------------------|
| GET    | `/search` | —    | Proxy JSearch with auto-retry on failure   |

### Other

| Method | Path                        | Description                        |
|--------|-----------------------------|--------------------------------------|
| GET    | `/api/health`               | Health check                        |
| GET    | `/uploads/<filename>`       | Serve uploaded poster images        |
| GET    | `/api/community/bookmarks`  | User's bookmarked listings (JWT)    |

---

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for a full history of changes.

---

## License

This project was built as an academic project at African Leadership University. All rights reserved by the author.
