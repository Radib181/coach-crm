// Postgres schema (idempotent). Mirrors the PRD data model; tables not yet
// used by the UI (sequences, automations) arrive with their features.
export const SCHEMA_SQL = /* sql */ `
create table if not exists contacts (
  id            serial primary key,
  email         text not null unique,
  first_name    text not null default '',
  last_name     text not null default '',
  phone         text not null default '',
  source        text not null default 'manual',
  lifecycle     text not null default 'lead',
  email_status  text not null default 'subscribed',
  consent_at    timestamptz,
  utm           jsonb not null default '{}'::jsonb,
  custom        jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists tags (
  id    serial primary key,
  name  text not null unique
);

create table if not exists contact_tags (
  contact_id int not null references contacts(id) on delete cascade,
  tag_id     int not null references tags(id) on delete cascade,
  primary key (contact_id, tag_id)
);

create table if not exists stages (
  id       serial primary key,
  name     text not null unique,
  position int  not null,
  is_won   boolean not null default false
);

create table if not exists deals (
  id          serial primary key,
  contact_id  int not null references contacts(id) on delete cascade,
  stage_id    int not null references stages(id),
  title       text not null,
  value_cents int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Append-only log: powers the contact timeline, dashboard counts and automations.
create table if not exists events (
  id          serial primary key,
  contact_id  int references contacts(id) on delete cascade,
  type        text not null,
  payload     jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);
create index if not exists events_contact_idx on events (contact_id, occurred_at desc);
create index if not exists events_type_idx on events (type, occurred_at);

create table if not exists funnels (
  id          serial primary key,
  slug        text not null unique,
  name        text not null,
  headline    text not null,
  subheadline text not null default '',
  bullets     text not null default '',
  cta_label   text not null default 'Get access',
  tag         text not null default 'funnel-optin',
  thank_you   text not null default 'Thanks! Check your inbox.',
  booking_url text not null default '',
  views       int  not null default 0,
  created_at  timestamptz not null default now()
);

-- ---------- Email engine ----------
create table if not exists settings (
  key   text primary key,
  value text not null
);

create table if not exists broadcasts (
  id          serial primary key,
  subject     text not null,
  body        text not null,
  segment_tag text,                       -- null = everyone subscribed
  status      text not null default 'sending',
  recipients  int  not null default 0,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);

create table if not exists sequences (
  id          serial primary key,
  name        text not null,
  trigger_tag text not null,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists sequence_steps (
  id          serial primary key,
  sequence_id int  not null references sequences(id) on delete cascade,
  position    int  not null,
  delay_hours real not null default 0,    -- wait after the previous step (or after enrolling)
  subject     text not null,
  body        text not null
);

create table if not exists enrollments (
  id          serial primary key,
  sequence_id int not null references sequences(id) on delete cascade,
  contact_id  int not null references contacts(id) on delete cascade,
  step_index  int not null default 0,
  next_run_at timestamptz,
  status      text not null default 'active', -- active | completed | stopped
  created_at  timestamptz not null default now(),
  unique (sequence_id, contact_id)
);
create index if not exists enrollments_due_idx on enrollments (status, next_run_at);

create table if not exists email_sends (
  id           serial primary key,
  contact_id   int  not null references contacts(id) on delete cascade,
  broadcast_id int  references broadcasts(id) on delete set null,
  step_id      int  references sequence_steps(id) on delete set null,
  subject      text not null,
  body         text not null,             -- source text; rendered per contact at send time
  html         text,
  status       text not null default 'queued', -- queued | sent | failed | skipped
  provider     text,
  provider_id  text,
  error        text,
  created_at   timestamptz not null default now(),
  sent_at      timestamptz,
  opened_at    timestamptz,
  clicked_at   timestamptz
);
create index if not exists email_sends_status_idx on email_sends (status, id);
create index if not exists email_sends_broadcast_idx on email_sends (broadcast_id);

-- ---------- Automations ----------
create table if not exists automations (
  id          serial primary key,
  name        text not null,
  active      boolean not null default false,
  trigger     jsonb not null,               -- { type, tag?, stage?, funnel?, source? }
  conditions  jsonb not null default '[]',  -- [{ type, ... }] all must pass
  actions     jsonb not null default '[]',  -- [{ type, ... }] run in order; "wait" pauses
  run_once    boolean not null default true, -- at most one run per contact
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists automation_runs (
  id            serial primary key,
  automation_id int  not null references automations(id) on delete cascade,
  contact_id    int  not null references contacts(id) on delete cascade,
  status        text not null default 'running', -- running | waiting | completed | failed
  step_index    int  not null default 0,
  next_run_at   timestamptz,
  log           jsonb not null default '[]',
  error         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists automation_runs_due_idx on automation_runs (status, next_run_at);
create index if not exists automation_runs_auto_idx on automation_runs (automation_id, contact_id);

alter table email_sends add column if not exists automation_id int references automations(id) on delete set null;

-- Drag-and-drop flows: { nodes: [...], edges: [...] }. Null = older straight-line rule.
alter table automations add column if not exists graph jsonb;
-- Node ids still to run (set when a run pauses at a Wait). A Wait on one branch
-- while other branches continue becomes a child run that resumes on its own.
alter table automation_runs add column if not exists cursor jsonb;
alter table automation_runs add column if not exists parent_run_id int references automation_runs(id) on delete cascade;

-- ---------- Login ----------
create table if not exists users (
  id            serial primary key,
  email         text not null unique,
  name          text not null default '',
  password_hash text not null,
  role          text not null default 'member', -- owner | member
  created_at    timestamptz not null default now(),
  last_login_at timestamptz
);

-- Only a SHA-256 of the session token is stored, so a leaked database can't be used to log in.
create table if not exists sessions (
  id          serial primary key,
  token_hash  text not null unique,
  user_id     int  not null references users(id) on delete cascade,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);
create index if not exists sessions_user_idx on sessions (user_id);

create table if not exists login_attempts (
  key          text not null,             -- 'email:…' or 'ip:…'
  attempted_at timestamptz not null default now()
);
create index if not exists login_attempts_idx on login_attempts (key, attempted_at);
`;
