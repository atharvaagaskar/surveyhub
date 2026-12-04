-- For later. Run in the Supabase SQL editor, then write js/store.js against it.
create table surveys (
  code text primary key,
  title text not null, description text not null, link text not null,
  course text not null, purpose text not null, grades int[] not null,
  minutes int not null, close date not null, keywords text[] not null,
  author text not null, teacher text, research_question text,
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  created_at timestamptz default now()
);
create table completions (
  id bigint generated always as identity primary key,
  code text not null references surveys(code) on delete cascade,
  client_id uuid not null,            -- random id kept in each browser, stops double counting
  created_at timestamptz default now(),
  unique (code, client_id)
);
alter table surveys enable row level security;
alter table completions enable row level security;
create policy "read approved" on surveys for select using (status = 'approved');
create policy "students submit pending" on surveys for insert with check (status = 'pending');
create policy "anyone can count a completion" on completions for insert with check (true);
-- Teacher approve/decline and the research_question column should go through
-- Supabase Auth (teacher accounts) and an RPC or a view that hides research_question from anon.
create view survey_counts as select code, count(*) as n from completions group by code;
