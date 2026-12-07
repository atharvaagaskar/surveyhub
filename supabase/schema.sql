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
