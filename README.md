# HAZRII

**Smart Attendance. Simple & Secure.**

HAZRII is a React application for college attendance, backed by Supabase Authentication, Postgres with row-level security, and Edge Functions. Admins create and operate class sessions; students use the camera or manual session codes to request server-validated attendance. Camera and location access are only requested after a student takes an action.

## What is implemented

- Supabase email/password sign-in and student ID sign-in; role-aware navigation for admins, teachers and students.
- Admin dashboard statistics queried from Postgres, student directory and class assignment, session creation, QR display, session controls, attendance history, CSV export and analytics.
- Student dashboard, subject-wise attendance rates, present/absent history, live class sessions, QR scanning with camera selection and manual code entry.
- `html5-qrcode` camera startup on demand, explicit stop/switch controls, permission/error messages, and camera cleanup on unmount.
- Optional per-session GPS radius checks; the Edge Function calculates distance and rejects out-of-range check-ins.
- Server-side identity, class, status, time-window, registration and duplicate checks. The browser never inserts attendance records directly.
- Database constraints, RLS policies and a restricted RPC keep session codes private from student queries.

## Requirements

- Node.js 20.19+ (or 22.12+) and npm.
- A Supabase project.
- HTTPS for deployed camera/location access; `localhost` is supported for local development.

## Local setup

1. Install frontend packages:

   ```sh
   npm install
   ```

2. Copy `.env.example` to `.env.local` and add the project URL and **public anon/publishable key** from Supabase → Project Settings → API:

   ```sh
   cp .env.example .env.local
   ```

   Never put a Supabase service-role/secret key in a `VITE_` variable or browser code.

3. Apply the database migration. With the Supabase CLI linked to your project:

   ```sh
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   supabase db push
   ```

   Or paste `supabase/migrations/202612190001_initial_schema.sql` into the Supabase SQL Editor and run it once.

4. Deploy the Edge Functions. The Supabase project supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions; these stay server-side:

   ```sh
   supabase functions deploy mark-attendance
   supabase functions deploy student-login
   ```

   Set `APP_ORIGINS` for production to a comma-separated allowlist of exact browser origins (for example `https://attendance.example.edu`). The functions default to `http://localhost:5173` and `http://127.0.0.1:5173` for development. Do not use a wildcard in production.

   ```sh
   supabase secrets set APP_ORIGINS="https://attendance.example.edu"
   ```

5. Start the frontend:

   ```sh
   npm run dev
   ```

The public Supabase key is intended for browser use; access to records is governed by database RLS. The service-role key is only used inside Edge Functions and must never be exposed to the client.

## Demo account provisioning

Demo data is deliberately labelled and does not fabricate attendance. Run `supabase/seed.sql` to add `[DEMO]` classes and subjects. It creates no auth users or attendance records.

Create accounts with clearly labelled addresses such as `admin-demo@example.edu`, `teacher-demo@example.edu`, and `student-demo@example.edu` from Supabase → Authentication → Users. Use test-only passwords and confirm each user if email confirmation is enabled. Then:

1. In the SQL Editor, replace the three `USER_UUID_*` values below with the corresponding Auth user IDs. Set the role for the demo admin explicitly; new users default to `student`.
2. Add the teacher and student records. Replace `CLASS_UUID` with the `[DEMO]` class ID from the seed. Keep IDs and names clearly marked as demo data.
3. Sign in with each account. Admin and teacher use email/password; the student can also use their `student_id` and password.

```sql
update public.profiles set role = 'admin', full_name = 'DEMO Admin'
where id = 'USER_UUID_ADMIN';

update public.profiles set role = 'teacher', full_name = 'DEMO Teacher'
where id = 'USER_UUID_TEACHER';

insert into public.teachers (user_id, employee_id)
values ('USER_UUID_TEACHER', 'DEMO-T-001');

update public.classes
set teacher_id = (select id from public.teachers where user_id = 'USER_UUID_TEACHER')
where name = '[DEMO] Computer Science 1A';

insert into public.students (user_id, student_id, class_id)
select 'USER_UUID_STUDENT', 'DEMO-S-001', id
from public.classes where name = '[DEMO] Computer Science 1A';
```

The migration intentionally limits profile updates to `full_name` for signed-in users. Perform role changes and initial demo provisioning using the trusted Supabase SQL Editor or another server-side admin process.

## Attendance flow and security notes

- An admin creates a scheduled session with class, subject, teacher and time range, then starts it. Each session receives a random UUID code from Postgres. The code is exposed only through an admin-only RPC while that session is active and inside its time window.
- A student scans or enters that code. `mark-attendance` derives the student from the verified Supabase access token; the request cannot select a different student. It checks registration, class, active status, start/end timestamps and (when enabled) GPS distance before inserting.
- Attendance records have a unique `(session_id, student_id)` constraint. The browser has no insert permission on attendance records; a duplicate produces a clear response.
- Closing a session blocks subsequent check-ins. Ended sessions are rejected server-side even if an administrator has not manually closed the row.
- GPS uses browser-reported coordinates, so it is an attendance proximity check, not a tamper-proof location attestation. HTTPS and user permission are required.
- Student ID sign-in resolves the student ID on the server and returns the normal Supabase Auth token pair. Use strong test passwords and Supabase Auth rate limits.

## Scripts

```sh
npm run dev
npm run build
npm run lint
npm run preview
```

For production, deploy the built `dist/` directory to a static host, configure the two Vite environment values there, serve over HTTPS, and allow that exact origin in `APP_ORIGINS`.
