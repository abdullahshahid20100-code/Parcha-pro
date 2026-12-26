-- =============================================================================
-- Auto Paper Maker — Complete Supabase PostgreSQL Schema, RLS & Storage Policies
-- Reference SQL schema for deploying against an external Supabase project.
-- Run inside the Supabase SQL Editor (Project -> SQL Editor -> New Query).
-- =============================================================================

create extension if not exists "pgcrypto";

-- 1. Profiles (linked to auth.users with role-based access)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text not null,
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Automatically create a profile row on new user signup (always role = 'user')
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)),
    'user'
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Helper function to check admin status safely
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- 2. School Branding
create table if not exists public.school_branding (
  user_id uuid primary key references auth.users (id) on delete cascade,
  school_name text not null,
  tagline text default '',
  address text not null default '',
  phone text not null default '',
  contact_email text default '',
  logo_url text default '',
  updated_at timestamptz not null default now()
);

-- 3. Classes
create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text default '',
  order_index integer not null default 1,
  is_active boolean not null default true,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Subjects
create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes (id) on delete cascade,
  name text not null,
  language text not null default 'en' check (language in ('en', 'ur', 'bilingual')),
  order_index integer not null default 1,
  is_active boolean not null default true,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Chapters
create table if not exists public.chapters (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes (id) on delete cascade,
  subject_id uuid not null references public.subjects (id) on delete cascade,
  chapter_number integer not null default 1,
  title text not null,
  title_ur text default '',
  is_active boolean not null default true,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 6. Questions Bank (MCQs, Short, Long, English Grammar, Urdu Grammar)
create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes (id) on delete cascade,
  subject_id uuid not null references public.subjects (id) on delete cascade,
  chapter_id uuid not null references public.chapters (id) on delete cascade,
  type text not null check (type in ('mcq', 'short', 'long', 'grammar_en', 'grammar_ur')),
  language text not null default 'en' check (language in ('en', 'ur', 'bilingual')),
  question_text text not null,
  question_text_ur text default '',
  options jsonb default '[]'::jsonb,
  correct_option_index smallint check (correct_option_index between 0 and 3),
  answer_text text default '',
  marks numeric(5,2) not null default 1,
  difficulty text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  visibility text not null default 'private' check (visibility in ('shared', 'private')),
  owner_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_questions_filter
  on public.questions (class_id, subject_id, chapter_id, type);

-- 7. Saved Papers
create table if not exists public.saved_papers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  class_id uuid not null references public.classes (id),
  class_name text not null,
  subject_id uuid not null references public.subjects (id),
  subject_name text not null,
  chapter_ids uuid[] not null default '{}',
  chapter_names text[] not null default '{}',
  exam_date text not null default '',
  time_allowed text not null default '2 Hours',
  total_marks numeric(6,2) not null default 0,
  instructions text default '',
  language text not null default 'bilingual' check (language in ('en', 'ur', 'bilingual')),
  include_answer_key boolean not null default false,
  questions jsonb not null default '[]'::jsonb,
  previous_question_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_saved_papers_owner on public.saved_papers (owner_id, updated_at desc);

-- =============================================================================
-- Row Level Security (RLS)
-- =============================================================================
alter table public.profiles enable row level security;
alter table public.school_branding enable row level security;
alter table public.classes enable row level security;
alter table public.subjects enable row level security;
alter table public.chapters enable row level security;
alter table public.questions enable row level security;
alter table public.saved_papers enable row level security;

-- Profiles policies
create policy "Users can view own profile or admin views all"
  on public.profiles for select
  using (auth.uid() = id or public.is_admin());

create policy "Users can update own display name only"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id and role = (select role from public.profiles where id = auth.uid()));

create policy "Admins can update any profile"
  on public.profiles for update
  using (public.is_admin());

-- School Branding policies
create policy "Owner or admin reads branding"
  on public.school_branding for select
  using (auth.uid() = user_id or public.is_admin());

create policy "Owner inserts own branding"
  on public.school_branding for insert
  with check (auth.uid() = user_id);

create policy "Owner updates own branding"
  on public.school_branding for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Catalog (classes / subjects / chapters): authenticated read, admin write
create policy "Authenticated read classes"
  on public.classes for select using (auth.role() = 'authenticated' and (is_active or public.is_admin()));
create policy "Admin manage classes"
  on public.classes for all using (public.is_admin()) with check (public.is_admin());

create policy "Authenticated read subjects"
  on public.subjects for select using (auth.role() = 'authenticated' and (is_active or public.is_admin()));
create policy "Admin manage subjects"
  on public.subjects for all using (public.is_admin()) with check (public.is_admin());

create policy "Authenticated read chapters"
  on public.chapters for select using (auth.role() = 'authenticated' and (is_active or public.is_admin()));
create policy "Admin manage chapters"
  on public.chapters for all using (public.is_admin()) with check (public.is_admin());

-- Questions: shared visible to all authenticated; private visible to owner/admin
create policy "Read shared or own questions"
  on public.questions for select
  using (
    auth.role() = 'authenticated' and (
      visibility = 'shared' or owner_id = auth.uid() or public.is_admin()
    )
  );

create policy "Insert private question or admin shared"
  on public.questions for insert
  with check (
    owner_id = auth.uid() and (
      visibility = 'private' or public.is_admin()
    )
  );

create policy "Update own private question or admin any"
  on public.questions for update
  using (
    (owner_id = auth.uid() and visibility = 'private') or public.is_admin()
  )
  with check (
    (owner_id = auth.uid() and visibility = 'private') or public.is_admin()
  );

create policy "Delete own private question or admin any"
  on public.questions for delete
  using (
    (owner_id = auth.uid() and visibility = 'private') or public.is_admin()
  );

-- Saved papers: strictly owner or admin
create policy "Owner or admin manages saved papers"
  on public.saved_papers for all
  using (owner_id = auth.uid() or public.is_admin())
  with check (owner_id = auth.uid() or public.is_admin());

-- =============================================================================
-- Supabase Storage Bucket & Policies (school-logos)
-- =============================================================================
insert into storage.buckets (id, name, public)
values ('school-logos', 'school-logos', true)
on conflict (id) do nothing;

create policy "Public read school logos"
  on storage.objects for select
  using (bucket_id = 'school-logos');

create policy "Users upload own school logo"
  on storage.objects for insert
  with check (
    bucket_id = 'school-logos' and
    auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "Users update own school logo"
  on storage.objects for update
  using (
    bucket_id = 'school-logos' and
    auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "Users delete own school logo"
  on storage.objects for delete
  using (
    bucket_id = 'school-logos' and
    auth.uid()::text = (storage.foldername(name))[1]
  );
