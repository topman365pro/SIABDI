# SiAbdi — Sistem Absensi Digital

**SiAbdi** is a full-stack digital school attendance Progressive Web App (PWA) built for **SMA Negeri 1 Surakarta**, combining **on-device 128-D face recognition**, **anti-spoof head-turn liveness verification**, **server-validated GPS geofencing**, **offline-resilient submission queuing**, and **academic calendar & rollover management** in a clean TypeScript **pnpm monorepo**.

---

## Key Features

- **Biometric Face Recognition + Liveness Check** — Runs `@vladmandic/face-api` locally in the browser (`TinyFaceDetector`, `FaceLandmark68`, `FaceRecognitionNet`) with a 3-pose enrollment consistency check and a server-issued random head-turn (`LEFT` / `RIGHT`) liveness challenge validated via 68-point facial landmark yaw geometry.
- **Server-Side GPS Geofencing** — Computes Haversine distance against configurable school coordinates, radius, and maximum GPS accuracy tolerance, visualized with an interactive Leaflet + OpenStreetMap zone editor.
- **Offline-Resilient Student PWA** — Dynamic build-versioned Service Worker (`/sw.js`) caches the student app shell, static assets, and face-api model weights (`~7 MB`); failed check-ins due to flaky mobile signal are persisted in IndexedDB (`siabdi-attendance`) and retried automatically with exponential backoff and server-side idempotent deduplication within a 15-minute window.
- **Three Role-Scoped Portals** — Strict JWT (`HS256`, `HttpOnly` cookie) edge middleware (`proxy.ts`) and per-endpoint RBAC separating **Siswa** (student), **Guru** (homeroom teacher), and **Admin**.
- **Flexible School Calendar & Academic Year Rollover** — Supports per-weekday schedules (e.g. Friday early dismissal), Indonesian SKB 3 Menteri national holiday presets (2025–2027), one-click daily holiday/lock overrides, and atomic dry-run + hash-verified academic year student promotion/graduation rollover.
- **Streaming Reports & Leave Workflow** — Multi-sheet Excel (`.xlsx`) and CSV exports via `ExcelJS`, plus sick/leave request submission with attachment uploads and homeroom/admin review.
- **External Roster Sync & Self-Hosted Deployment** — Optional PostgreSQL intake database sync (`INTAKE_DATABASE_URL`) and turnkey multi-stage Docker / CasaOS deployment backed by SQLite in WAL mode.

---

## Screenshots

### Authentication Portal
Editorial login screen supporting NIS, NIP, or email credentials across all roles.

![SiAbdi Login Page](docs/screenshots/01-login.png)

### Student Portal (`SISWA`)
Daily attendance status, biometric enrollment prompt, live Surakarta (WIB) clock, monthly breakdown, and recent attendance log.

![Student Portal Dashboard](docs/screenshots/07-siswa-dashboard.png)

### Homeroom Teacher Workspace (`GURU`)
Real-time daily class attendance monitoring, pending leave alert, and inline manual correction per student.

![Homeroom Teacher Dashboard](docs/screenshots/06-guru-dashboard.png)

### Administrator Panel (`ADMIN`)

#### School-Wide Overview & Quick Daily Controls
Live attendance metrics, quick holiday/time-lock toggles, bulk status corrections for absent students, and upcoming school agenda.

![Admin Overview Dashboard](docs/screenshots/02-admin-dashboard.png)

#### Attendance Recap & Streaming Export (Excel / CSV)
Filter by academic year, semester, date range, grade level, class, or student search across Class Summary, Per-Student Recap, and Daily Log tabs.

![Admin Attendance Recap and Export](docs/screenshots/03-admin-rekap.png)

#### Interactive Geofence Zone, Schedule & Face Threshold Configuration
Draggable Leaflet geofence radius map, timezone/hours setup, per-day custom schedules, and tunable Euclidean face-match threshold.

![Admin Geofence and Rules Configuration](docs/screenshots/04-admin-geofence.png)

#### School Calendar & National Holiday Presets
Monthly school calendar with one-click Indonesian national holiday & collective leave preset imports and custom schedule event management.

![Admin School Calendar and Holidays](docs/screenshots/05-admin-calendar.png)

---

## Monorepo Architecture

SiAbdi is organized as an acyclic **pnpm workspace** monorepo separating pure domain rules, SQLite persistence & CLI scripts, and the Next.js App Router web application:

```mermaid
flowchart LR
    Web["@siabdi/web<br/>apps/web<br/>Next.js 16 App Router PWA<br/>UI, API Routes, SW, Face-API"]
    Db["@siabdi/db<br/>packages/db<br/>Drizzle ORM + better-sqlite3<br/>Schema, WAL Init, Calendar &amp; Sync"]
    Core["@siabdi/core<br/>packages/core<br/>Pure Domain Logic &amp; Math<br/>Rules, Face Math, Geofence, Validation"]

    Web --> Db
    Web --> Core
    Db --> Core
```

### Workspace Layout

```text
.
├── apps/
│   └── web/                         # @siabdi/web — Next.js 16 App Router PWA
│       ├── public/
│       │   ├── icons/               # PWA & SMANSA brand icons
│       │   └── models/              # Copied at postinstall/build from @vladmandic/face-api
│       ├── scripts/
│       │   └── copy-models.mjs      # Copies face-api model weights into public/models/
│       └── src/
│           ├── proxy.ts             # JWT session & role route guard (/siswa, /guru, /admin)
│           ├── app/
│           │   ├── login/           # Unified login page
│           │   ├── siswa/           # Student portal (dashboard, face check-in, enroll, leave, history, password)
│           │   ├── guru/            # Homeroom portal (today, leave review, recap)
│           │   ├── admin/           # Admin panel (overview, recap, leaves, users, classes, calendar, academic years, settings)
│           │   ├── api/             # REST API route handlers (auth, attendance, face, leaves, dashboard, admin, uploads)
│           │   ├── manifest.ts      # PWA web app manifest
│           │   └── sw.js/           # Dynamic build-stamped Service Worker route (with kill switch)
│           ├── components/          # Reusable UI (FaceAttendanceCamera, FaceEnrollCamera, GeofenceMap, AppShell, etc.)
│           └── lib/                 # Server services (attendance-service, academic-service, auth, export, uploads, sw, pending-attendance)
├── packages/
│   ├── core/                        # @siabdi/core — Zero-DB, framework-agnostic domain package
│   │   └── src/
│   │       ├── types.ts             # Shared role, status, calendar, and schedule types
│   │       ├── attendance-rules.ts  # Timezone math, schedule resolution, check-in/out evaluation
│   │       ├── attendance-session.ts# Submission payload types & 15-minute offline retry constant
│   │       ├── face-math.ts         # 128-D Euclidean matching, enrollment consistency, 68-landmark yaw liveness tracker
│   │       ├── geo.ts               # Haversine distance & GPS geofence + accuracy validator
│   │       ├── calendar-validation.ts # Zod schemas for school calendar events
│   │       ├── id-holidays-presets.ts # Indonesian SKB 3 Menteri holiday presets (2025-2027)
│   │       ├── class-sort.ts        # Natural class sorting (X.1..X.11, XI.1..XII.11)
│   │       ├── password.ts          # Node-only subpath (@siabdi/core/password): async scrypt + legacy bcrypt fallback
│   │       └── __tests__/           # Pure unit tests (24 tests)
│   └── db/                          # @siabdi/db — Persistence layer & operational CLI scripts
│       ├── drizzle.config.ts        # Drizzle Kit SQLite config
│       ├── src/
│       │   ├── index.ts             # WAL-mode SQLite singleton, workspace root resolver, idempotent schema bootstrap
│       │   ├── schema.ts            # 10 Drizzle SQLite tables & indexes
│       │   ├── calendar-service.ts  # Cached calendar/year reader, enrollment snapshots & roster queries
│       │   └── student-sync.ts      # PostgreSQL intake database roster synchronizer
│       └── scripts/
│           ├── seed.ts              # Idempotent demo seed for SMA Negeri 1 Surakarta
│           ├── seed-class-accounts.ts # Provisions 33 homeroom accounts (X.1–XII.11)
│           └── sync-students.ts     # CLI runner for PostgreSQL student sync
├── docs/
│   └── screenshots/                 # Documentation UI screenshots
├── Dockerfile                       # Multi-stage pnpm monorepo Docker build
├── docker-compose.yml               # Docker Compose + CasaOS app store definition
├── docker-entrypoint.sh             # Boot-time auto-seed & optional intake roster sync
├── pnpm-workspace.yaml              # pnpm workspace definition
├── tsconfig.base.json               # Shared strict TypeScript base config
└── package.json                     # Root workspace script orchestrator
```

> **Bundle-safety design note:** `@siabdi/core` exports only browser-safe pure TypeScript from its root entry (`@siabdi/core`) so `'use client'` camera and geofence components can import `face-math`, `geo`, and `attendance-rules` directly without pulling Node built-ins into client bundles. Node-only cryptographic password hashing (`node:crypto` `scrypt` + `bcryptjs`) is isolated under the dedicated subpath `@siabdi/core/password`.

---

## System Architecture

```mermaid
flowchart TB
    subgraph Client["Browser / Mobile PWA (Client)"]
        UI["Next.js App Router UI<br/>Siswa · Guru · Admin"]
        FaceAI["@vladmandic/face-api<br/>TinyFaceDetector + 68 Landmarks + 128-D Descriptor"]
        Liveness["Head-Yaw Liveness Tracker<br/>@siabdi/core/face-math"]
        GPS["Browser Geolocation API<br/>Lat / Lng / Accuracy"]
        IDB["IndexedDB Queue<br/>siabdi-attendance (15m retry)"]
        SW["Dynamic Service Worker (/sw.js)<br/>Caches: shell, static, models, profile"]
    end

    subgraph Server["Next.js 16 Server (@siabdi/web)"]
        Proxy["proxy.ts Route Guard<br/>HS256 JWT Cookie Verification"]
        API["REST API Route Handlers<br/>/api/auth · /api/attendance · /api/face · /api/leaves · /api/admin"]
        Services["Domain &amp; Application Services<br/>attendance-service · academic-service · export (ExcelJS/CSV)"]
        Uploads["Local Upload Storage<br/>/data/uploads (faces, attendance, leaves)"]
    end

    subgraph Data["Persistence &amp; External Integrations (@siabdi/db)"]
        SQLite["SQLite (better-sqlite3, WAL Mode)<br/>Drizzle ORM · 10 Tables"]
        IntakePG[("Optional PostgreSQL Intake DB<br/>INTAKE_DATABASE_URL")]
    end

    UI --> FaceAI
    FaceAI --> Liveness
    UI --> GPS
    UI <--> IDB
    UI <--> SW
    UI -->|"HTTPS + HttpOnly JWT"| Proxy
    Proxy --> API
    IDB -->|"Auto-flush on reconnect"| API
    API --> Services
    Services --> Uploads
    Services --> SQLite
    API -.->|"Admin / Boot Sync"| IntakePG
    IntakePG -.->|"Upsert classes &amp; students"| SQLite
```

---

## Biometric Attendance & Offline-Resilient Flow

Every attendance check-in/check-out pairs **client-side neural inference** (keeping video frames on-device) with **authoritative server-side verification** (geofence, liveness token, biometric distance, and schedule window) inside an atomic SQLite transaction.

```mermaid
sequenceDiagram
    actor Student as Student (PWA)
    participant Cam as FaceAttendanceCamera + face-api
    participant IDB as IndexedDB Queue
    participant API as Next.js API (/api/attendance/*)
    participant DB as SQLite (WAL)

    Student->>API: POST /api/attendance/challenge
    API->>DB: Verify face_profiles exists &amp; insert 3-min liveness_challenges (LEFT or RIGHT)
    API-->>Student: { challengeId, requiredTurn, expiresAt, todayStatus }

    Student->>Cam: Open front camera &amp; acquire GPS fix
    Cam->>Cam: Calibrate neutral baseline yaw (4 frames)
    Cam->>Cam: Track 68 landmarks until requiredTurn held (2 frames)
    Cam->>Cam: Extract 128-D face descriptor &amp; compressed JPEG snapshot

    Student->>API: POST /api/attendance/check (challengeId, descriptor, lat, lng, accuracy, capturedAt)
    alt Network unavailable / timeout
        Student->>IDB: Save AttendanceSubmission (TTL = 15 min)
        Note over Student,IDB: Exponential backoff (2s → 30s) &amp; window 'online' listener
        IDB->>API: Automatic retry with original challengeId &amp; capturedAt
    end

    API->>DB: Load school_settings, liveness_challenges, face_profiles, calendar events
    API->>API: Validate liveness token (or return idempotent success on duplicate retry)
    API->>API: Validate Haversine geofence &amp; GPS accuracy (@siabdi/core/geo)
    API->>API: Verify 128-D Euclidean distance &lt;= threshold (@siabdi/core/face-math)
    API->>API: Evaluate day schedule &amp; lateMinutes (@siabdi/core/attendance-rules)
    API->>DB: Atomic Transaction: mark challenge used + insert/update attendance_records
    API-->>Student: 200 OK { status: HADIR | TERLAMBAT, distanceMeters, confidencePercent }
```

---

## Schedule Resolution Priority

School hours and attendance availability are resolved deterministically for any date (`YYYY-MM-DD`) in `@siabdi/core/attendance-rules` (`resolveDaySchedule`):

```mermaid
flowchart TD
    Date["Input: dateKey (YYYY-MM-DD) + school_settings + school_calendar_events"]
    Override{"Daily Admin Override?<br/>sourceKey: daily:lock-hours:* or daily:open-hours:*"}
    Event{"Calendar Event covers date?<br/>(Closures win; narrower date range wins)"}
    Weekly{"Per-Weekday Schedule defined?<br/>(e.g. Friday check-out 11:30)"}
    Default["Default School Settings<br/>checkInStart · lateThreshold · checkOutStart · activeDays"]

    Date --> Override
    Override -->|"daily:lock-hours"| Locked["Attendance Manually Locked"]
    Override -->|"daily:open-hours"| Bypass["Time Window Bypassed (open all day)"]
    Override -->|"None"| Event
    Bypass --> Event
    Event -->|"isAttendanceClosed = true"| Holiday["Closed (Holiday / School Break)"]
    Event -->|"Custom hours set"| CustomHours["Apply Event Custom Hours"]
    Event -->|"No event"| Weekly
    Weekly -->|"Yes"| WeeklyHours["Apply Weekday Override Hours"]
    Weekly -->|"No"| Default
```

---

## Database Schema

All persistent data lives in a single SQLite file configured with `WAL`, `busy_timeout = 5000`, `foreign_keys = ON`, and idempotent startup schema bootstrap (`initSchemaSql` in `packages/db/src/index.ts`).

```mermaid
erDiagram
    school_settings {
        int id PK
        text school_name
        real latitude
        real longitude
        int radius_meters
        int max_gps_accuracy_meters
        text timezone
        text check_in_start
        text late_threshold
        text check_out_start
        text weekly_schedules_json
        real face_match_threshold
        int enforce_time_window
    }

    academic_years {
        int id PK
        text name UK
        text start_date
        text end_date
        int active_semester
        text status
    }

    school_calendar_events {
        int id PK
        text title
        text start_date
        text end_date
        text category
        int is_attendance_closed
        int academic_year_id FK
        text source_key UK
    }

    classes {
        int id PK
        text name UK
        text grade_level
        text academic_year
        int homeroom_teacher_id
    }

    users {
        int id PK
        text name
        text email UK
        text identifier UK
        text password_hash
        text role
        int class_id FK
        text alumni_year
        int is_active
    }

    student_enrollments {
        int user_id FK
        int academic_year_id FK
        int class_id
        text class_name_snapshot
        text grade_level_snapshot
        text status
    }

    face_profiles {
        int id PK
        int user_id FK
        text descriptors_json
        int sample_count
        text thumbnail_path
    }

    liveness_challenges {
        text id PK
        int user_id FK
        text required_turn
        text expires_at
        text used_at
        text used_type
    }

    attendance_records {
        int id PK
        int user_id FK
        text date
        int academic_year_id FK
        text status
        text check_in_at
        real check_in_distance_m
        real check_in_face_distance
        int late_minutes
        text check_out_at
        text recorded_by
    }

    leave_requests {
        int id PK
        int user_id FK
        text type
        text start_date
        text end_date
        text status
        int reviewed_by_id FK
        text attachment_path
    }

    classes ||--o{ users : "contains"
    users ||--o| face_profiles : "enrolls"
    users ||--o{ liveness_challenges : "solves"
    users ||--o{ attendance_records : "logs"
    users ||--o{ leave_requests : "submits"
    users ||--o{ student_enrollments : "enrolled in"
    academic_years ||--o{ student_enrollments : "tracks"
    academic_years ||--o{ school_calendar_events : "scopes"
    academic_years ||--o{ attendance_records : "archives"
```

---

## Role-Based Routes & API Surface

| Role | UI Routes | Key Capabilities |
| :--- | :--- | :--- |
| **Public** | `/login`, `/manifest.webmanifest`, `/sw.js` | Unified sign-in, PWA manifest, dynamic build-versioned Service Worker |
| **Siswa** | `/siswa`, `/siswa/absen`, `/siswa/daftar-wajah`, `/siswa/riwayat`, `/siswa/izin`, `/siswa/kata-sandi` | 3-pose face enrollment, biometric + GPS check-in/check-out with offline queue, attendance history, sick/leave request with attachment, password update |
| **Guru** | `/guru`, `/guru/izin`, `/guru/rekap` | Homeroom class daily monitor, inline manual attendance correction, leave approval/rejection for assigned class, class Excel/CSV export |
| **Admin** | `/admin`, `/admin/rekap`, `/admin/izin`, `/admin/pengguna`, `/admin/kelas`, `/admin/kalender`, `/admin/tahun-ajaran`, `/admin/pengaturan` | School-wide dashboard & daily lock/holiday controls, user & biometric reset management, class management, calendar & Indonesian holiday import, academic year rollover (dry-run + commit), geofence & schedule settings, PostgreSQL roster sync |

---

## Getting Started

### Prerequisites

- **Node.js** `>= 22`
- **pnpm** `10.x` (`corepack enable`)

### Local Development

```bash
# 1. Install all workspace dependencies (also copies face-api models into apps/web/public/models/)
pnpm install

# 2. Create environment configuration
cp .env.example .env.local

# 3. Push SQLite schema and seed demo SMA Negeri 1 Surakarta data
pnpm db:setup

# 4. Start the Next.js development server
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Default Demo Accounts (`pnpm db:seed`)

| Role | Identifier / Email | Password | Scope |
| :--- | :--- | :--- | :--- |
| **Admin** | `ADM001` or `admin@smansaska.sch.id` | `admin123` | Full school administration |
| **Guru** | `19840512001` or `budi.guru@smansaska.sch.id` | `guru123` | Homeroom teacher for `X.1` |
| **Guru** | `19870920002` or `siti.guru@smansaska.sch.id` | `guru123` | Homeroom teacher for `XI.1` |
| **Siswa** | `2026001` or `siswa1@smansaska.sch.id` | `siswa123` | Student (`Alya Putri Pratama`, `X.1`) |

> Synced production students receive their NIS as username and `NIS_NIS` as initial password (never overwritten on subsequent syncs once changed).

### Workspace Commands

| Command | Description |
| :--- | :--- |
| `pnpm dev` | Run `@siabdi/web` in Next.js development mode |
| `pnpm build` | Copy face-api models and build `@siabdi/web` for production |
| `pnpm start` | Start the built production server |
| `pnpm typecheck` | Run strict `tsc --noEmit` across all workspaces (`core`, `db`, `web`) |
| `pnpm test` | Run Vitest unit & integration suites across `@siabdi/core` and `@siabdi/web` (48 tests) |
| `pnpm db:push` | Push Drizzle schema to SQLite |
| `pnpm db:seed` | Seed initial SMA Negeri 1 Surakarta demo data |
| `pnpm db:setup` | Run `db:push` followed by `db:seed` |
| `pnpm db:seed-class-accounts` | Provision homeroom teacher accounts for classes `X.1`–`XII.11` |
| `pnpm db:sync-students` | Sync active student roster from `INTAKE_DATABASE_URL` |

---

## Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `AUTH_SECRET` | *(dev fallback)* | Secret key (32+ chars) used to sign `HS256` JWT session cookies. **Must be set in production.** |
| `DATABASE_PATH` | `./data/absensi.db` | SQLite database file path (resolved from monorepo root if relative). |
| `UPLOAD_DIR` | `./data/uploads` | Directory for face thumbnails, check-in/out photos, and leave attachments. |
| `ATTENDANCE_TRACKING_START_DATE` | *(empty)* | Optional `YYYY-MM-DD` floor date for automatic `ALPHA` calculation in reports. |
| `INTAKE_DATABASE_URL` | *(empty)* | Optional PostgreSQL connection URL for syncing student rosters (`intake_dashboard.survey_profiles`). |
| `ALLOW_INSECURE_COOKIE` | `false` | Set `"true"` only for LAN HTTP deployments; keep `"false"` behind HTTPS. |
| `SIABDI_SW_DISABLED` | `false` | Kill switch that serves an unregistering Service Worker at `/sw.js` and clears client caches. |
| `AUTO_SEED` | `true` | (Docker) Automatically run `seed.ts` on container boot if the database file does not exist. |
| `AUTO_SYNC_STUDENTS` | `false` | (Docker) Automatically run `sync-students.ts` on container boot when `INTAKE_DATABASE_URL` is configured. |

---

## Production Deployment (Docker / CasaOS)

The root [Dockerfile](Dockerfile) builds all pnpm workspaces in a multi-stage Node 22 image (compiling native `better-sqlite3`, pruning devDependencies, and running as non-root user `nextjs`).

```bash
# Build and start in detached mode
AUTH_SECRET="$(openssl rand -hex 32)" docker compose up -d --build
```

> **HTTPS required on mobile devices:** Browsers restrict `getUserMedia` (camera) and `navigator.geolocation` (GPS) to secure contexts (`https://` or `localhost`). Expose port `3000` behind HTTPS (such as a Cloudflare Tunnel or reverse proxy with TLS) for student mobile attendance.
