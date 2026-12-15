-- Run this whole file once in Supabase: SQL Editor, New query, paste, Run.

create table public.surveys (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(title) between 1 and 50),
  author_name  text not null check (char_length(author_name) between 1 and 30),
  description  text not null check (char_length(description) between 1 and 120),
  tag          text not null check (char_length(tag) between 1 and 20),
  link         text not null check (link ~* '^https://' and char_length(link) <= 300),
  close_date   date not null,
  grades       int[] not null check (grades <@ array[9,10,11,12] and cardinality(grades) > 0),
  status       text not null default 'pending' check (status in ('pending','approved','declined')),
  created_by   uuid not null default auth.uid(),
  created_at   timestamptz not null default now()
);

-- One row per student per survey. The unique key is what stops a second take.
create table public.takes (
  survey_id  uuid not null references public.surveys(id) on delete cascade,
  user_id    uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (survey_id, user_id)
);

create or replace function public.is_admin() returns boolean
language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email','')) = '2028aagaskar@franklinjc.org' $$;

create or replace function public.is_franklin() returns boolean
language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email','')) like '%@franklinjc.org' $$;

alter table public.surveys enable row level security;
alter table public.takes   enable row level security;

-- Surveys: students see approved, open ones and their own. Admin sees everything.
create policy "read surveys" on public.surveys for select
  using ( (status = 'approved' and close_date >= current_date) or created_by = auth.uid() or public.is_admin() );
create policy "franklin students submit" on public.surveys for insert to authenticated
  with check ( public.is_franklin() and status = 'pending' and created_by = auth.uid() );
create policy "admin approves" on public.surveys for update to authenticated
  using ( public.is_admin() ) with check ( public.is_admin() );
create policy "admin deletes" on public.surveys for delete to authenticated
  using ( public.is_admin() );

-- Takes: a student can add and see only their own.
create policy "record my take" on public.takes for insert to authenticated
  with check ( public.is_franklin() and user_id = auth.uid() );
create policy "see my takes" on public.takes for select to authenticated
  using ( user_id = auth.uid() );

-- Newer Supabase projects do not give the API roles access to new tables automatically.
-- Row level security above still decides who can do what.
grant usage on schema public to anon, authenticated;
grant select on public.surveys to anon, authenticated;
grant insert, update, delete on public.surveys to authenticated;
grant select, insert on public.takes to authenticated;
revoke truncate, references, trigger on public.surveys, public.takes from anon, authenticated;

-- Minimum lengths apply to new surveys only (a plain check constraint would also block
-- later status updates on older rows).
create or replace function public.check_survey_minimums() returns trigger language plpgsql as $$
begin
  if char_length(new.title) < 5 or char_length(new.author_name) < 2 or char_length(new.description) < 60 or char_length(new.tag) < 2 then
    raise exception 'survey fields are too short' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger survey_minimums before insert on public.surveys for each row execute function public.check_survey_minimums();

-- A student can un-mark a survey they marked as taken.
grant delete on public.takes to authenticated;
create policy "remove my take" on public.takes for delete to authenticated
  using ( user_id = auth.uid() );

-- Email alerts: who opted in, and a marker so each approved survey is emailed only once.
create table public.email_prefs (
  user_id    uuid primary key default auth.uid(),
  email      text not null,
  opted_in   boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.email_prefs enable row level security;
create policy "see my email pref" on public.email_prefs for select to authenticated
  using ( user_id = auth.uid() );
create policy "add my email pref" on public.email_prefs for insert to authenticated
  with check ( user_id = auth.uid() and public.is_franklin() and lower(email) = lower(auth.jwt() ->> 'email') );
create policy "change my email pref" on public.email_prefs for update to authenticated
  using ( user_id = auth.uid() ) with check ( user_id = auth.uid() and lower(email) = lower(auth.jwt() ->> 'email') );
grant select, insert, update on public.email_prefs to authenticated;

alter table public.surveys add column if not exists notified_at timestamptz;

-- The email function runs with the service role.
grant select, update on public.surveys to service_role;
grant select on public.email_prefs to service_role;

-- Students can read surveys they took, even after those close (for the "already done" tab).
create policy "read surveys i took" on public.surveys for select to authenticated
  using ( exists (select 1 from public.takes t where t.survey_id = surveys.id and t.user_id = auth.uid()) );
create index if not exists surveys_status_close_idx on public.surveys (status, close_date);

-- ===== v3: class, completion time, featured, strict "taken" tracking, teacher-only exclusions =====
alter table public.surveys add column if not exists class_name text not null default '';
alter table public.surveys add column if not exists completion_time text not null default '';
alter table public.surveys add column if not exists featured boolean not null default false;
alter table public.surveys add column if not exists tracked boolean not null default false;

-- Teachers (the admin fills this in later). Nobody can read it from the browser.
create table if not exists public.teachers (email text primary key);
alter table public.teachers enable row level security;
create or replace function public.is_teacher() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.teachers t where lower(t.email) = lower(coalesce(auth.jwt() ->> 'email','')))
$$;

-- Things only the admin team should see: the research question, the do-not-send list, the tracking secret.
create table if not exists public.survey_private (
  survey_id         uuid primary key references public.surveys(id) on delete cascade,
  research_question text not null default '',
  exclude_emails    text[] not null default '{}',
  secret            text
);
alter table public.survey_private enable row level security;
drop policy if exists "admin reads private" on public.survey_private;
drop policy if exists "admin writes private" on public.survey_private;
create policy "admin reads private" on public.survey_private for select to authenticated using ( public.is_admin() );
create policy "admin writes private" on public.survey_private for update to authenticated using ( public.is_admin() ) with check ( public.is_admin() );
grant select, update on public.survey_private to authenticated;
grant select on public.survey_private to service_role;

create or replace function public.is_excluded(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.survey_private p where p.survey_id = sid and lower(coalesce(auth.jwt() ->> 'email','')) = any (p.exclude_emails))
$$;

drop policy if exists "read surveys" on public.surveys;
create policy "read surveys" on public.surveys for select
  using ( (status = 'approved' and close_date >= current_date and not public.is_excluded(id)) or created_by = auth.uid() or public.is_admin() );

-- Uploads go through one function so the private fields land together with the survey.
drop policy if exists "franklin students submit" on public.surveys;
revoke insert on public.surveys from authenticated;
create or replace function public.add_survey(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid; excl text[] := '{}'; rq text := coalesce(p ->> 'research_question','');
begin
  if not public.is_franklin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if not (p ->> 'tag') = any (array['Advocacy','Arts','Business','Climate','Data Science','Education','Health','Policy','School Life','Science','Sports','Technology']) then
    raise exception 'pick a tag from the list' using errcode = '23514'; end if;
  if public.is_teacher() then
    select coalesce(array_agg(lower(trim(x))), '{}') into excl from jsonb_array_elements_text(coalesce(p -> 'exclude','[]'::jsonb)) x;
  elsif char_length(rq) < 15 or char_length(rq) > 300 then
    raise exception 'research question is required' using errcode = '23514'; end if;
  if (p ->> 'tracked')::boolean and (p ->> 'secret') is null then raise exception 'missing secret' using errcode = '23514'; end if;
  insert into public.surveys (title, author_name, description, tag, link, close_date, grades, class_name, completion_time, tracked, status, created_by)
  values (p ->> 'title', p ->> 'author_name', p ->> 'description', p ->> 'tag', p ->> 'link', (p ->> 'close_date')::date,
          (select array_agg(x::int) from jsonb_array_elements_text(p -> 'grades') x), coalesce(p ->> 'class_name',''),
          coalesce(p ->> 'completion_time',''), coalesce((p ->> 'tracked')::boolean, false), 'pending', auth.uid())
  returning id into sid;
  insert into public.survey_private (survey_id, research_question, exclude_emails, secret) values (sid, rq, excl, p ->> 'secret');
  return sid;
end $$;

-- At most three featured surveys.
create or replace function public.featured_cap() returns trigger language plpgsql as $$
begin
  if new.featured and (select count(*) from public.surveys s where s.featured and s.id <> new.id) >= 3 then
    raise exception 'only 3 surveys can be featured' using errcode = '23514'; end if;
  return new;
end $$;
drop trigger if exists survey_featured_cap on public.surveys;
create trigger survey_featured_cap before insert or update of featured on public.surveys for each row execute function public.featured_cap();

-- A take now counts only when the form's own Submit fires the tracking script (record_submission).
create table if not exists public.opens (
  code         uuid primary key default gen_random_uuid(),
  survey_id    uuid not null references public.surveys(id) on delete cascade,
  user_id      uuid not null,
  opened_at    timestamptz not null default now(),
  submitted_at timestamptz
);
alter table public.opens enable row level security;
drop policy if exists "record my take" on public.takes;
drop policy if exists "remove my take" on public.takes;
revoke insert, delete on public.takes from authenticated;

create or replace function public.start_take(sid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare s public.surveys; c uuid;
begin
  if not public.is_franklin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into s from public.surveys where id = sid and status = 'approved' and close_date >= current_date;
  if not found or public.is_excluded(sid) then raise exception 'not available' using errcode = '42501'; end if;
  if not s.tracked then
    insert into public.takes (survey_id, user_id) values (sid, auth.uid()) on conflict do nothing;
    return null;
  end if;
  select code into c from public.opens where survey_id = sid and user_id = auth.uid() and submitted_at is null order by opened_at desc limit 1;
  if c is null then insert into public.opens (survey_id, user_id) values (sid, auth.uid()) returning code into c; end if;
  return c::text;
end $$;

-- Called by the Apps Script inside the Google Form, once per submitted response.
create or replace function public.record_submission(p_secret text, p_code text, p_email text) returns boolean
language plpgsql security definer set search_path = public, auth as $$
declare sid uuid; uid uuid;
begin
  if coalesce(p_secret,'') = '' then return false; end if;
  select survey_id into sid from public.survey_private where secret = p_secret;
  if sid is null then return false; end if;
  if coalesce(p_code,'') ~* '^[0-9a-f-]{36}$' then
    select user_id into uid from public.opens where code = p_code::uuid and survey_id = sid;
  end if;
  if uid is null and coalesce(p_email,'') <> '' then
    select id into uid from auth.users where lower(email) = lower(p_email) and lower(email) like '%@franklinjc.org';
  end if;
  if uid is null then return false; end if;
  insert into public.takes (survey_id, user_id) values (sid, uid) on conflict do nothing;
  update public.opens set submitted_at = now() where survey_id = sid and user_id = uid and submitted_at is null;
  return true;
end $$;
grant execute on function public.record_submission(text, text, text) to anon, authenticated;

-- Surveys that were never set up for tracking can still be un-marked by the student.
create or replace function public.untake(sid uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.takes t using public.surveys s where t.survey_id = sid and t.user_id = auth.uid() and s.id = t.survey_id and not s.tracked
$$;

-- How many students submitted each open survey (counts only, no names).
create or replace function public.survey_counts() returns table (survey_id uuid, n bigint)
language sql stable security definer set search_path = public as $$
  select t.survey_id, count(*) from public.takes t join public.surveys s on s.id = t.survey_id where s.status = 'approved' group by t.survey_id
$$;
-- Admin only: opened vs submitted.
create or replace function public.survey_stats() returns table (survey_id uuid, opened bigint, submitted bigint)
language sql stable security definer set search_path = public as $$
  select s.id, (select count(distinct o.user_id) from public.opens o where o.survey_id = s.id),
         (select count(*) from public.takes t where t.survey_id = s.id) from public.surveys s where public.is_admin()
$$;
grant select on public.takes to authenticated;

grant insert on public.survey_private to authenticated;
drop policy if exists "admin adds private" on public.survey_private;
create policy "admin adds private" on public.survey_private for insert to authenticated with check ( public.is_admin() );

-- Teacher and student lists. The data is loaded in Supabase directly and is not stored in this repo.
alter table public.teachers add column if not exists name text not null default '';
create table if not exists public.students (email text primary key, name text not null);
alter table public.students enable row level security;
create or replace function public.student_directory() returns table (name text, email text)
language sql stable security definer set search_path = public as $f$
  select s.name, s.email from public.students s where public.is_teacher() order by s.name
$f$;

-- ===== v4: no Apps Script. The embedded form's own reload after Submit is the signal. =====

update public.surveys set tracked = true;
alter table public.surveys alter column tracked set default true;
alter table public.opens add column if not exists method text;

create or replace function public.confirm_take(sid uuid, how text) returns boolean
language plpgsql security definer set search_path = public as $$
declare o public.opens; wait interval;
begin
  if not public.is_franklin() then raise exception 'not allowed' using errcode = '42501'; end if;
  wait := case when how = 'self' then interval '30 seconds' else interval '8 seconds' end;
  select * into o from public.opens where survey_id = sid and user_id = auth.uid() order by opened_at desc limit 1;
  if not found or o.opened_at > now() - wait then return false; end if;
  insert into public.takes (survey_id, user_id) values (sid, auth.uid()) on conflict do nothing;
  update public.opens set submitted_at = now(), method = case when how = 'self' then 'self' else 'embed' end where code = o.code and submitted_at is null;
  return true;
end $$;

-- Uploads: whole-number minutes, no tracking secret needed any more.
create or replace function public.add_survey(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid; excl text[] := '{}'; rq text := coalesce(p ->> 'research_question','');
begin
  if not public.is_franklin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if not (p ->> 'tag') = any (array['Advocacy','Arts','Business','Climate','Data Science','Education','Health','Policy','School Life','Science','Sports','Technology']) then
    raise exception 'pick a tag from the list' using errcode = '23514'; end if;
  if coalesce(p ->> 'completion_time','') !~ '^[0-9]{1,3}$' then raise exception 'minutes must be a whole number' using errcode = '23514'; end if;
  if public.is_teacher() then
    select coalesce(array_agg(lower(trim(x))), '{}') into excl from jsonb_array_elements_text(coalesce(p -> 'exclude','[]'::jsonb)) x;
  elsif char_length(rq) < 15 or char_length(rq) > 300 then
    raise exception 'research question is required' using errcode = '23514'; end if;
  insert into public.surveys (title, author_name, description, tag, link, close_date, grades, class_name, completion_time, tracked, status, created_by)
  values (p ->> 'title', p ->> 'author_name', p ->> 'description', p ->> 'tag', p ->> 'link', (p ->> 'close_date')::date,
          (select array_agg(x::int) from jsonb_array_elements_text(p -> 'grades') x), coalesce(p ->> 'class_name',''),
          p ->> 'completion_time', true, 'pending', auth.uid())
  returning id into sid;
  insert into public.survey_private (survey_id, research_question, exclude_emails, secret) values (sid, rq, excl, null);
  return sid;
end $$;

drop function if exists public.survey_stats();
create or replace function public.survey_stats() returns table (survey_id uuid, opened bigint, submitted bigint, self_reported bigint)
language sql stable security definer set search_path = public as $$
  select s.id, (select count(distinct o.user_id) from public.opens o where o.survey_id = s.id),
         (select count(*) from public.takes t where t.survey_id = s.id),
         (select count(*) from public.opens o where o.survey_id = s.id and o.method = 'self')
  from public.surveys s where public.is_admin()
$$;

-- v5: the form-proxy function records takes with the service role.
grant insert, select on public.takes to service_role;
grant select, update on public.opens to service_role;
