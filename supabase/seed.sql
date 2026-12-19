-- Optional, clearly labelled catalog fixtures only; this file never creates
-- users, attendance sessions, or attendance records.
insert into public.classes (name)
values ('[DEMO] Computer Science 1A')
on conflict (name) do nothing;

insert into public.subjects (name)
values
  ('[DEMO] Introduction to Programming'),
  ('[DEMO] Discrete Mathematics'),
  ('[DEMO] Database Fundamentals')
on conflict (name) do nothing;
