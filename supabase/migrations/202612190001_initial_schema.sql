create extension if not exists pgcrypto with schema extensions;

create type public.app_role as enum ('admin', 'teacher', 'student');
create type public.session_status as enum ('scheduled', 'active', 'closed');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (length(trim(full_name)) between 2 and 120),
  email text not null,
  role public.app_role not null default 'student',
  created_at timestamptz not null default now()
);

create table public.teachers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  employee_id text not null unique,
  created_at timestamptz not null default now()
);

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  teacher_id uuid references public.teachers (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  student_id text not null unique,
  class_id uuid references public.classes (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  session_code uuid not null unique default gen_random_uuid(),
  class_id uuid not null references public.classes (id) on delete restrict,
  subject_id uuid not null references public.subjects (id) on delete restrict,
  teacher_id uuid not null references public.teachers (id) on delete restrict,
  created_by uuid not null references public.profiles (id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status public.session_status not null default 'scheduled',
  gps_enabled boolean not null default false,
  classroom_latitude double precision,
  classroom_longitude double precision,
  allowed_radius_meters integer,
  created_at timestamptz not null default now(),
  constraint attendance_sessions_valid_window check (ends_at > starts_at),
  constraint attendance_sessions_valid_gps check (
    (gps_enabled = false and classroom_latitude is null and classroom_longitude is null and allowed_radius_meters is null)
    or
    (gps_enabled = true and classroom_latitude is not null and classroom_longitude is not null and allowed_radius_meters is not null
      and classroom_latitude between -90 and 90 and classroom_longitude between -180 and 180 and allowed_radius_meters between 1 and 50000)
  )
);

create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.attendance_sessions (id) on delete restrict,
  student_id uuid not null references public.students (id) on delete restrict,
  marked_at timestamptz not null default now(),
  unique (session_id, student_id)
);

create index students_class_id_idx on public.students (class_id);
create index attendance_sessions_class_window_idx on public.attendance_sessions (class_id, starts_at desc);
create index attendance_sessions_status_window_idx on public.attendance_sessions (status, starts_at, ends_at);
create index attendance_records_student_marked_idx on public.attendance_records (student_id, marked_at desc);
create index attendance_records_session_marked_idx on public.attendance_records (session_id, marked_at desc);

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'attendance_records'
    ) then
      alter publication supabase_realtime add table public.attendance_records;
    end if;
  end if;
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email, role)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1)),
    lower(new.email),
    'student'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

create or replace function public.is_class_teacher(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.classes c
    join public.teachers t on t.id = c.teacher_id
    where c.id = p_class_id and t.user_id = (select auth.uid())
  );
$$;

create or replace function public.get_admin_session_code(p_session_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  session_code_value uuid;
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required.';
  end if;

  select s.session_code into session_code_value
  from public.attendance_sessions s
  where s.id = p_session_id
    and s.status = 'active'
    and now() >= s.starts_at
    and now() < s.ends_at;

  if session_code_value is null then
    raise exception 'This session is not currently accepting attendance.';
  end if;

  return session_code_value;
end;
$$;

create or replace function public.get_admin_dashboard_stats()
returns table(total_students bigint, present_today bigint, absent_today bigint, active_sessions bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  day_start timestamptz := date_trunc('day', now());
  day_end timestamptz := date_trunc('day', now()) + interval '1 day';
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required.';
  end if;

  return query
  select
    (select count(*) from public.students),
    (select count(distinct ar.student_id)
     from public.attendance_records ar
     where ar.marked_at >= day_start and ar.marked_at < day_end),
    (select count(distinct st.id)
     from public.students st
     where exists (
       select 1 from public.attendance_sessions s
       where s.class_id = st.class_id and s.starts_at < day_end and s.ends_at >= day_start
         and s.starts_at <= now() and s.status in ('active', 'closed')
     )
       and not exists (
         select 1
         from public.attendance_records ar
         join public.attendance_sessions s on s.id = ar.session_id
         where ar.student_id = st.id and s.class_id = st.class_id
           and s.starts_at < day_end and s.ends_at >= day_start
           and s.starts_at <= now() and s.status in ('active', 'closed')
       )),
    (select count(*)
     from public.attendance_sessions s
     where s.status = 'active' and s.starts_at <= now() and s.ends_at > now());
end;
$$;

create or replace function public.get_admin_report_stats()
returns table(
  subject_name text,
  completed_sessions bigint,
  expected_checkins bigint,
  attendance_count bigint,
  check_ins_today bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required.';
  end if;

  return query
  with completed as (
    select s.id, s.subject_id, s.class_id
    from public.attendance_sessions s
    where s.ends_at <= now() and s.status in ('active', 'closed')
  ),
  session_totals as (
    select
      c.subject_id,
      count(*)::bigint as completed_sessions,
      sum((select count(*) from public.students st where st.class_id = c.class_id))::bigint as expected_checkins
    from completed c
    group by c.subject_id
  ),
  record_totals as (
    select
      c.subject_id,
      count(ar.id)::bigint as attendance_count,
      count(ar.id) filter (
        where ar.marked_at >= date_trunc('day', now())
          and ar.marked_at < date_trunc('day', now()) + interval '1 day'
      ) as check_ins_today
    from completed c
    left join public.attendance_records ar on ar.session_id = c.id
    group by c.subject_id
  )
  select
    sub.name,
    totals.completed_sessions,
    totals.expected_checkins,
    coalesce(records.attendance_count, 0),
    coalesce(records.check_ins_today, 0)
  from session_totals totals
  join public.subjects sub on sub.id = totals.subject_id
  left join record_totals records on records.subject_id = totals.subject_id
  order by sub.name;
end;
$$;

create or replace function public.get_teacher_dashboard_stats()
returns table(total_students bigint, present_today bigint, absent_today bigint, active_sessions bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  teacher_record_id uuid;
  day_start timestamptz := date_trunc('day', now());
  day_end timestamptz := date_trunc('day', now()) + interval '1 day';
begin
  if not exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'teacher'
  ) then
    raise exception 'Teacher access is required.';
  end if;

  select t.id into teacher_record_id
  from public.teachers t
  where t.user_id = (select auth.uid());

  return query
  select
    (select count(*) from public.students st
     where exists (select 1 from public.classes c where c.id = st.class_id and c.teacher_id = teacher_record_id)),
    (select count(distinct ar.student_id)
     from public.attendance_records ar
     join public.attendance_sessions s on s.id = ar.session_id
     where s.teacher_id = teacher_record_id
       and ar.marked_at >= day_start and ar.marked_at < day_end),
    (select count(distinct st.id)
     from public.students st
     where exists (
       select 1 from public.attendance_sessions s
       where s.teacher_id = teacher_record_id and s.class_id = st.class_id
         and s.starts_at < day_end and s.ends_at >= day_start
         and s.starts_at <= now() and s.status in ('active', 'closed')
     )
       and not exists (
         select 1
         from public.attendance_records ar
         join public.attendance_sessions s on s.id = ar.session_id
         where ar.student_id = st.id and s.teacher_id = teacher_record_id and s.class_id = st.class_id
           and s.starts_at < day_end and s.ends_at >= day_start
           and s.starts_at <= now() and s.status in ('active', 'closed')
       )),
    (select count(*)
     from public.attendance_sessions s
     where s.teacher_id = teacher_record_id
       and s.status = 'active' and s.starts_at <= now() and s.ends_at > now());
end;
$$;

create or replace function public.mark_attendance_secure(
  p_user_id uuid,
  p_session_code uuid,
  p_latitude double precision,
  p_longitude double precision
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  student_record public.students%rowtype;
  attendance_session public.attendance_sessions%rowtype;
  distance_meters double precision;
  latitude_delta double precision;
  longitude_delta double precision;
  haversine_value double precision;
begin
  if not exists (
    select 1 from public.profiles p where p.id = p_user_id and p.role = 'student'
  ) then
    raise exception using errcode = 'P0001', message = 'STUDENT_ACCOUNT_REQUIRED';
  end if;

  select st.* into student_record
  from public.students st
  where st.user_id = p_user_id;

  if not found then
    raise exception using errcode = 'P0001', message = 'STUDENT_NOT_REGISTERED';
  end if;

  select s.* into attendance_session
  from public.attendance_sessions s
  where s.session_code = p_session_code
  for share;

  if not found then
    raise exception using errcode = 'P0001', message = 'SESSION_NOT_FOUND';
  end if;
  if attendance_session.status <> 'active' then
    raise exception using errcode = 'P0001', message = 'SESSION_INACTIVE';
  end if;
  if now() < attendance_session.starts_at then
    raise exception using errcode = 'P0001', message = 'SESSION_NOT_STARTED';
  end if;
  if now() >= attendance_session.ends_at then
    raise exception using errcode = 'P0001', message = 'SESSION_EXPIRED';
  end if;
  if student_record.class_id is distinct from attendance_session.class_id then
    raise exception using errcode = 'P0001', message = 'WRONG_CLASS';
  end if;

  if attendance_session.gps_enabled then
    if p_latitude is null or p_longitude is null then
      raise exception using errcode = 'P0001', message = 'GPS_REQUIRED';
    end if;
    if p_latitude < -90 or p_latitude > 90 or p_longitude < -180 or p_longitude > 180 then
      raise exception using errcode = 'P0001', message = 'INVALID_LOCATION';
    end if;

    latitude_delta := radians(p_latitude - attendance_session.classroom_latitude);
    longitude_delta := radians(p_longitude - attendance_session.classroom_longitude);
    haversine_value := sin(latitude_delta / 2) ^ 2
      + cos(radians(attendance_session.classroom_latitude))
      * cos(radians(p_latitude))
      * sin(longitude_delta / 2) ^ 2;
    distance_meters := 6371000 * 2 * asin(sqrt(least(1, haversine_value)));

    if distance_meters > attendance_session.allowed_radius_meters then
      raise exception using errcode = 'P0001', message = 'OUTSIDE_ALLOWED_RADIUS';
    end if;
  end if;

  insert into public.attendance_records (session_id, student_id)
  values (attendance_session.id, student_record.id);
end;
$$;

alter table public.profiles enable row level security;
alter table public.teachers enable row level security;
alter table public.classes enable row level security;
alter table public.subjects enable row level security;
alter table public.students enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_records enable row level security;

create policy "Profiles are visible to their owner and administrators"
  on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or (select public.is_admin())
    or exists (
      select 1
      from public.students st
      join public.attendance_sessions s on s.class_id = st.class_id
      join public.teachers t on t.id = s.teacher_id
      where st.user_id = (select auth.uid()) and t.user_id = profiles.id
    )
    or exists (
      select 1
      from public.students st
      join public.classes c on c.id = st.class_id
      join public.teachers t on t.id = c.teacher_id
      where st.user_id = profiles.id and t.user_id = (select auth.uid())
    )
  );

create policy "Administrators manage profiles"
  on public.profiles for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Authenticated users can view teachers"
  on public.teachers for select to authenticated using (true);
create policy "Administrators manage teachers"
  on public.teachers for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Authenticated users can view classes"
  on public.classes for select to authenticated using (true);
create policy "Administrators manage classes"
  on public.classes for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Authenticated users can view subjects"
  on public.subjects for select to authenticated using (true);
create policy "Administrators manage subjects"
  on public.subjects for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Students can view their own record and administrators can view all"
  on public.students for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.is_admin())
    or (select public.is_class_teacher(class_id))
  );
create policy "Administrators manage students"
  on public.students for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Users can view sessions for their role and class"
  on public.attendance_sessions for select to authenticated
  using (
    (select public.is_admin())
    or created_by = (select auth.uid())
    or exists (
      select 1 from public.teachers t
      where t.id = attendance_sessions.teacher_id and t.user_id = (select auth.uid())
    )
    or exists (
      select 1 from public.students st
      where st.user_id = (select auth.uid()) and st.class_id = attendance_sessions.class_id
    )
  );
create policy "Administrators create sessions"
  on public.attendance_sessions for insert to authenticated
  with check ((select public.is_admin()) and created_by = (select auth.uid()));
create policy "Administrators update sessions"
  on public.attendance_sessions for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));
create policy "Administrators delete sessions"
  on public.attendance_sessions for delete to authenticated
  using ((select public.is_admin()));

create policy "Users can view their attendance records"
  on public.attendance_records for select to authenticated
  using (
    (select public.is_admin())
    or exists (
      select 1 from public.students st
      where st.id = attendance_records.student_id and st.user_id = (select auth.uid())
    )
    or exists (
      select 1
      from public.attendance_sessions s
      join public.teachers t on t.id = s.teacher_id
      where s.id = attendance_records.session_id and t.user_id = (select auth.uid())
    )
    or exists (
      select 1
      from public.attendance_sessions s
      where s.id = attendance_records.session_id and (select public.is_class_teacher(s.class_id))
    )
  );

revoke all on public.profiles, public.teachers, public.classes, public.subjects,
  public.students, public.attendance_sessions, public.attendance_records
  from anon, authenticated;

grant select on public.profiles, public.teachers, public.classes, public.subjects,
  public.students, public.attendance_records to authenticated;
grant update (full_name) on public.profiles to authenticated;
grant insert, update, delete on public.teachers, public.classes, public.subjects, public.students,
  public.attendance_sessions to authenticated;
grant select (id, class_id, subject_id, teacher_id, created_by, starts_at, ends_at, status, gps_enabled, created_at)
  on public.attendance_sessions to authenticated;
grant execute on function public.get_admin_session_code(uuid) to authenticated;
revoke all on function public.get_admin_session_code(uuid) from public, anon;
grant execute on function public.get_admin_dashboard_stats() to authenticated;
revoke all on function public.get_admin_dashboard_stats() from public, anon;
grant execute on function public.get_teacher_dashboard_stats() to authenticated;
revoke all on function public.get_teacher_dashboard_stats() from public, anon;
grant execute on function public.get_admin_report_stats() to authenticated;
revoke all on function public.get_admin_report_stats() from public, anon;
revoke all on function public.mark_attendance_secure(uuid, uuid, double precision, double precision) from public, anon, authenticated;
grant execute on function public.mark_attendance_secure(uuid, uuid, double precision, double precision) to service_role;

