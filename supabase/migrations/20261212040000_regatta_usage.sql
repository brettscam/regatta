-- Regatta's website: who came, what they did, and what they thought of it.
--
--   events       one row for each thing the game records: a visit, a sail begun, a report a minute while sailing,
--                the first use of each key, running aground, a race joined, the page closing. Written by every
--                visitor's browser, signed in or not. `data` is a few numbers and short ids, never anything typed.
--   ratings      "How is it so far?": one to five stars and an optional line, sent from the card that comes up
--                during a sail. Works signed out.
--   subscribers  one row per signed-in person who has answered "Email me about scheduled races and updates".
--   admins       who may read any of it. It starts empty: see "Making yourself an admin" at the end.
--
-- Rules, enforced by row-level security:
--   events, ratings  anyone may add a row, within limits on its size and shape. Only an admin may read.
--   subscribers      a signed-in person reads, adds and changes only their own row.
--   admins           nobody, through the API. Rows are added in the dashboard's SQL editor.
-- Nobody may change or delete an event or a rating through the API.
--
-- The dashboard never pulls rows in bulk. It calls the functions below, each of which checks is_admin() and
-- returns totals for a range of dates.
--
-- No IP address, email address or name is stored in events or ratings. `device` is a random id the game keeps in the
-- browser, `session` a random id for one page load, `uid` the signed-in person where there is one.
--
-- Safe to run more than once, and on a project that already has votes, feedback and profiles. Drops no table.

-- ---- who may read -------------------------------------------------------------------------------------

create table if not exists public.admins (
  uid uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);

comment on table public.admins is 'Regatta: who may read usage, ratings and the email list. No API access: add rows in the SQL editor.';

alter table public.admins enable row level security;
revoke all on table public.admins from anon, authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins a where a.uid = (select auth.uid()));
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- ---- events -------------------------------------------------------------------------------------------

create table if not exists public.events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  device text not null,
  session text not null,
  uid uuid references auth.users (id) on delete set null,
  kind text not null,
  data jsonb not null default '{}'::jsonb,
  v text not null default ''
);

comment on table public.events is 'Regatta: anonymous usage. kind = visit | home | join | choice | sail | beat | first | moment | error | rating | end. Insert-only for visitors, readable by admins.';

create index if not exists events_at on public.events (at);
create index if not exists events_kind_at on public.events (kind, at);
create index if not exists events_session on public.events (session);

-- `at` is the database's clock, whatever the page's clock says. Events are sent a few at a time, so each says in
-- data._ago how many seconds before the insert it happened, up to a quarter of an hour. That is taken off here and
-- then removed from the data.
create or replace function public.regatta_event_time()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  ago numeric := 0;
begin
  if jsonb_typeof(new.data -> '_ago') = 'number' then
    ago := least(900, greatest(0, (new.data ->> '_ago')::numeric));
  end if;
  new.at := now() - make_interval(secs => ago::double precision);
  new.data := new.data - '_ago';
  return new;
end;
$$;

revoke all on function public.regatta_event_time() from public, anon, authenticated;

create or replace trigger events_time before insert on public.events
  for each row execute function public.regatta_event_time();

alter table public.events enable row level security;

-- Visitors may fill in these columns and no others: not the id, and not the time.
revoke all on table public.events from anon, authenticated;
grant insert (device, session, uid, kind, data, v) on table public.events to anon, authenticated;
grant select on table public.events to authenticated;

drop policy if exists "Anyone adds a usage event" on public.events;
create policy "Anyone adds a usage event" on public.events
  for insert to anon, authenticated
  with check (
    kind ~ '^[a-z][a-z0-9-]{0,23}$'
    and char_length(device) between 4 and 40
    and char_length(session) between 8 and 40
    and char_length(v) <= 16
    and jsonb_typeof(data) = 'object'
    and pg_column_size(data) <= 2048
    and (uid is null or uid = (select auth.uid()))
  );

drop policy if exists "Admins read usage events" on public.events;
create policy "Admins read usage events" on public.events
  for select to authenticated using ((select public.is_admin()));

-- ---- ratings ------------------------------------------------------------------------------------------

create table if not exists public.ratings (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  device text not null,
  session text not null,
  uid uuid references auth.users (id) on delete set null,
  stars smallint not null,
  comment text not null default '',
  v text not null default '',
  constraint ratings_stars check (stars between 1 and 5),
  constraint ratings_comment_short check (char_length(comment) <= 280)
);

comment on table public.ratings is 'Regatta: "How is it so far?" from the card shown during a sail. Insert-only for visitors, readable by admins.';

create index if not exists ratings_at on public.ratings (at);

alter table public.ratings enable row level security;

revoke all on table public.ratings from anon, authenticated;
grant insert (device, session, uid, stars, comment, v) on table public.ratings to anon, authenticated;
grant select on table public.ratings to authenticated;

drop policy if exists "Anyone adds a rating" on public.ratings;
create policy "Anyone adds a rating" on public.ratings
  for insert to anon, authenticated
  with check (
    char_length(device) between 4 and 40
    and char_length(session) between 8 and 40
    and char_length(v) <= 16
    and (uid is null or uid = (select auth.uid()))
  );

drop policy if exists "Admins read ratings" on public.ratings;
create policy "Admins read ratings" on public.ratings
  for select to authenticated using ((select public.is_admin()));

-- ---- email about scheduled races ----------------------------------------------------------------------

create table if not exists public.subscribers (
  uid uuid primary key references auth.users (id) on delete cascade,
  updates boolean not null default false,
  updated_at timestamptz not null default now()
);

comment on table public.subscribers is 'Regatta: "Email me about scheduled races and updates". One row per person who has answered; updates = true means yes.';

create or replace trigger subscribers_touch before insert or update on public.subscribers
  for each row execute function public.regatta_touch();

alter table public.subscribers enable row level security;

revoke all on table public.subscribers from anon, authenticated;
grant select, insert, update on table public.subscribers to authenticated;

drop policy if exists "A person reads their own answer" on public.subscribers;
create policy "A person reads their own answer" on public.subscribers
  for select to authenticated using ((select auth.uid()) = uid);
drop policy if exists "A person gives their own answer" on public.subscribers;
create policy "A person gives their own answer" on public.subscribers
  for insert to authenticated with check ((select auth.uid()) = uid);
drop policy if exists "A person changes their own answer" on public.subscribers;
create policy "A person changes their own answer" on public.subscribers
  for update to authenticated using ((select auth.uid()) = uid) with check ((select auth.uid()) = uid);

-- ---- reading: helpers ---------------------------------------------------------------------------------

-- A number out of an event's data, or null. Events are written by anyone, so nothing in them is trusted to be the
-- right type: a word where a number should be must not break the dashboard.
create or replace function public.usage_num(j jsonb)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(j) = 'number' then least(1e9, greatest(-1e9, (j #>> '{}')::numeric)) end;
$$;

-- One row for each page load with an event in the range: where it came from, how far it got, how it ended.
-- Not callable through the API. The functions below read it.
create or replace function public.usage_sessions(since timestamptz, until timestamptz)
returns table (
  session text, device text, uid uuid, started timestamptz, v text,
  dev text, ref text, src text, came_back boolean, gl boolean,
  home boolean, joined boolean, sailed boolean,
  water text, boat text, lesson boolean,
  secs integer, metres integer, last text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    e.session,
    min(e.device),
    (array_agg(e.uid) filter (where e.uid is not null))[1],
    min(e.at),
    max(e.v),
    coalesce(left(max(e.data ->> 'dev') filter (where e.kind = 'visit'), 12), 'unknown'),
    coalesce(nullif(left(max(e.data ->> 'ref') filter (where e.kind = 'visit'), 60), ''), 'direct'),
    coalesce(left(max(e.data ->> 'us') filter (where e.kind = 'visit'), 40), ''),
    coalesce(bool_or(public.usage_num(e.data -> 'ret') = 1) filter (where e.kind = 'visit'), false),
    coalesce(bool_and(public.usage_num(e.data -> 'gl') = 1) filter (where e.kind = 'visit'), true),
    bool_or(e.kind = 'home'),
    bool_or(e.kind = 'join'),
    bool_or(e.kind in ('sail', 'beat')),
    left((array_agg(e.data ->> 'w' order by e.at) filter (where e.kind in ('sail', 'beat') and e.data ? 'w'))[1], 24),
    left((array_agg(e.data ->> 'b' order by e.at) filter (where e.kind in ('sail', 'beat') and e.data ? 'b'))[1], 24),
    coalesce(bool_or(public.usage_num(e.data -> 'les') = 1) filter (where e.kind = 'choice'), false),
    least(86400, greatest(
      coalesce(max(public.usage_num(e.data -> 's')) filter (where e.kind = 'beat'), 0),
      coalesce(max(public.usage_num(e.data -> 'sail')) filter (where e.kind = 'end'), 0), 0))::integer,
    least(1e7, greatest(
      coalesce(max(public.usage_num(e.data -> 'm')) filter (where e.kind in ('beat', 'end')), 0), 0))::integer,
    -- How it ended: what the page said as it closed, or failing that the last report from the boat.
    left(coalesce(
      (array_agg(coalesce(e.data ->> 'last', e.data ->> 'st') order by e.at desc)
        filter (where e.kind in ('end', 'beat') and (e.data ? 'last' or e.data ? 'st')))[1],
      case when bool_or(e.kind in ('sail', 'beat')) then 'sailing'
           when bool_or(e.kind = 'join') then 'on-join-screen'
           when bool_or(e.kind = 'home') then 'on-home-screen'
           else 'left-at-once' end), 24)
  from public.events e
  where e.at >= since and e.at < until
  group by e.session;
$$;

revoke all on function public.usage_num(jsonb) from public, anon, authenticated;
revoke all on function public.usage_sessions(timestamptz, timestamptz) from public, anon, authenticated;

-- ---- reading: the dashboard ---------------------------------------------------------------------------

-- Everything the dashboard draws for a range of dates, as one document of totals. `tz` is the time zone days are
-- counted in (an IANA name such as America/Los_Angeles).
create or replace function public.usage_report(since timestamptz, until timestamptz, tz text default 'UTC')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'not an admin' using errcode = '42501';
  end if;

  with s as materialized (
    select * from public.usage_sessions(since, until)
  ),
  sailed as (
    select * from s where s.sailed
  ),
  e as materialized (
    select ev.session, ev.kind, ev.data, ev.at from public.events ev
    where ev.at >= since and ev.at < until and ev.kind in ('first', 'moment', 'error')
  ),
  minutes as (
    select date_trunc('minute', ev.at) as minute, count(distinct ev.session) as n
    from public.events ev
    where ev.kind = 'beat' and ev.at >= since and ev.at < until
    group by 1
  ),
  peaks as (
    select (m.minute at time zone tz)::date as day, max(m.n) as peak from minutes m group by 1
  ),
  days as (
    select (s.started at time zone tz)::date as day,
      count(distinct s.device) as visitors, count(*) as sessions, count(*) filter (where s.sailed) as sailed
    from s group by 1
  ),
  r as (
    select * from public.ratings ra where ra.at >= since and ra.at < until
  )
  select jsonb_build_object(
    'since', since, 'until', until,
    'totals', (select jsonb_build_object(
        'visitors', count(distinct s.device),
        'sessions', count(*),
        'sailed', count(*) filter (where s.sailed),
        'signed_in', count(distinct s.uid),
        'returning_devices', count(distinct s.device) filter (where s.came_back),
        'no_webgl', count(*) filter (where not s.gl),
        'lessons', count(*) filter (where s.lesson),
        'median_secs', coalesce((select percentile_cont(0.5) within group (order by sailed.secs) from sailed), 0),
        'devices_two_days', (select count(*) from (
            select s2.device from s s2 group by s2.device having count(distinct (s2.started at time zone tz)::date) >= 2) d2),
        'peak', coalesce((select max(m.n) from minutes m), 0),
        'peak_ever', coalesce((select max(a.n) from (
            select count(distinct ev.session) as n from public.events ev where ev.kind = 'beat' group by date_trunc('minute', ev.at)) a), 0)
      ) from s),
    'days', coalesce((select jsonb_agg(jsonb_build_object(
        'day', d.day, 'visitors', d.visitors, 'sessions', d.sessions, 'sailed', d.sailed, 'peak', coalesce(p.peak, 0)) order by d.day)
      from days d left join peaks p on p.day = d.day), '[]'::jsonb),
    'funnel', (select jsonb_build_object(
        'visit', count(*),
        'home', count(*) filter (where s.home or s.joined or s.sailed),
        'join', count(*) filter (where s.joined),
        'sail', count(*) filter (where s.sailed),
        'm1', count(*) filter (where s.sailed and s.secs >= 60),
        'm5', count(*) filter (where s.sailed and s.secs >= 300),
        'm15', count(*) filter (where s.sailed and s.secs >= 900),
        'm30', count(*) filter (where s.sailed and s.secs >= 1800)
      ) from s),
    'referrers', coalesce((select jsonb_agg(to_jsonb(x) order by x.sessions desc) from (
        select s.ref, s.src, count(*) as sessions, count(*) filter (where s.sailed) as sailed,
          count(*) filter (where s.sailed and s.secs >= 300) as m5
        from s group by s.ref, s.src order by count(*) desc limit 30) x), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(to_jsonb(x) order by x.sessions desc) from (
        select s.dev, count(*) as sessions, count(*) filter (where s.sailed) as sailed,
          count(*) filter (where s.sailed and s.secs >= 300) as m5, count(*) filter (where not s.gl) as no_webgl,
          coalesce(percentile_cont(0.5) within group (order by s.secs) filter (where s.sailed), 0) as median_secs
        from s group by s.dev) x), '[]'::jsonb),
    'waters', coalesce((select jsonb_agg(to_jsonb(x) order by x.sessions desc) from (
        select coalesce(sailed.water, 'unknown') as id, count(*) as sessions,
          percentile_cont(0.5) within group (order by sailed.secs) as median_secs
        from sailed group by 1) x), '[]'::jsonb),
    'boats', coalesce((select jsonb_agg(to_jsonb(x) order by x.sessions desc) from (
        select coalesce(sailed.boat, 'unknown') as id, count(*) as sessions,
          percentile_cont(0.5) within group (order by sailed.secs) as median_secs
        from sailed group by 1) x), '[]'::jsonb),
    'aboard', (select jsonb_agg(jsonb_build_object('id', b.id, 'sessions', b.n) order by b.i) from (
        select k.i, k.id, count(sailed.session) as n
        from (values (1, 'under-1', 0, 60), (2, '1-5', 60, 300), (3, '5-15', 300, 900), (4, '15-30', 900, 1800),
                     (5, '30-60', 1800, 3600), (6, 'over-60', 3600, 1000000000)) as k (i, id, lo, hi)
        left join sailed on sailed.secs >= k.lo and sailed.secs < k.hi
        group by k.i, k.id) b),
    'last', coalesce((select jsonb_agg(to_jsonb(x) order by x.sessions desc) from (
        select s.last as id, s.sailed, s.dev, count(*) as sessions from s group by s.last, s.sailed, s.dev) x), '[]'::jsonb),
    'keys', coalesce((select jsonb_agg(to_jsonb(x) order by x.sessions desc) from (
        select left(e.data ->> 'id', 24) as id, count(distinct e.session) as sessions,
          percentile_cont(0.5) within group (order by public.usage_num(e.data -> 's')) as median_s
        from e where e.kind = 'first' and e.data ? 'id' group by 1 order by 2 desc limit 80) x), '[]'::jsonb),
    'moments', coalesce((select jsonb_agg(to_jsonb(x) order by x.sessions desc) from (
        select left(e.data ->> 'id', 24) as id, count(distinct e.session) as sessions, count(*) as n,
          coalesce(sum(public.usage_num(e.data -> 'n')), 0) as times, coalesce(sum(public.usage_num(e.data -> 's')) filter (where e.data ->> 'id' = 'radio'), 0) as secs
        from e where e.kind = 'moment' and e.data ? 'id' group by 1 order by 2 desc limit 60) x), '[]'::jsonb),
    'board', coalesce((select jsonb_agg(to_jsonb(x) order by x.sessions desc) from (
        select left(e.data ->> 'tab', 16) as tab, count(distinct e.session) as sessions
        from e where e.kind = 'moment' and e.data ->> 'id' = 'board' group by 1) x), '[]'::jsonb),
    'errors', coalesce((select jsonb_agg(to_jsonb(x) order by x.n desc) from (
        select left(e.data ->> 'msg', 200) as msg, left(e.data ->> 'at', 80) as loc, count(*) as n,
          count(distinct e.session) as sessions, max(e.at) as last_seen
        from e where e.kind = 'error' group by 1, 2 order by 3 desc limit 30) x), '[]'::jsonb),
    'ratings', (select jsonb_build_object(
        'n', count(*), 'average', coalesce(round(avg(r.stars), 2), 0),
        'stars', jsonb_build_array(count(*) filter (where r.stars = 1), count(*) filter (where r.stars = 2),
          count(*) filter (where r.stars = 3), count(*) filter (where r.stars = 4), count(*) filter (where r.stars = 5))
      ) from r)
  ) into result;
  return result;
end;
$$;

-- Each rating in the range with how that visit went: minutes aboard, water, boat, how it ended. Newest first.
create or replace function public.usage_ratings(since timestamptz, until timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.at desc) from (
      select r.at, r.stars, r.comment, r.v, (r.uid is not null) as signed_in,
        s.secs, s.water, s.boat, s.last, s.dev, s.ref
      from public.ratings r
      left join public.usage_sessions(since - interval '1 day', until + interval '1 day') s on s.session = r.session
      where r.at >= since and r.at < until
      order by r.at desc limit 300) x), '[]'::jsonb);
end;
$$;

-- Feedback, each sender's notes beside how they have used the game in the last 180 days. Newest first.
create or replace function public.usage_feedback()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  return coalesce((
    with s as materialized (
      select * from public.usage_sessions(now() - interval '180 days', now() + interval '1 hour') us where us.uid is not null
    ),
    u as (
      select s.uid, count(*) as sessions, count(*) filter (where s.sailed) as sails, round(sum(s.secs) / 60.0) as minutes,
        array_agg(distinct s.water) filter (where s.water is not null) as waters,
        array_agg(distinct s.boat) filter (where s.boat is not null) as boats,
        array_agg(distinct s.dev) as devices,
        (array_agg(s.last order by s.started desc))[1] as last_state,
        min(s.started) as first_seen, max(s.started) as last_seen
      from s group by s.uid
    )
    select jsonb_agg(jsonb_build_object(
        'updated', f.updated_at,
        'skipper', left(p.doc ->> 'skipper', 20),
        'items', coalesce(f.doc -> 'items', '[]'::jsonb),
        'usage', to_jsonb(u) - 'uid') order by f.updated_at desc)
    from public.feedback f
    left join u on u.uid = f.uid
    left join public.profiles p on p.uid = f.uid), '[]'::jsonb);
end;
$$;

-- Who is sailing now: page loads that reported from a boat in the last two minutes, and where.
create or replace function public.usage_live()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  return (
    with live as (
      select distinct on (e.session) e.session, left(e.data ->> 'w', 24) as water, left(e.data ->> 'b', 24) as boat
      from public.events e
      where e.kind = 'beat' and e.at > now() - interval '2 minutes'
      order by e.session, e.at desc
    )
    select jsonb_build_object(
      'sailing', (select count(*) from live),
      'on_page', (select count(distinct e.session) from public.events e where e.at > now() - interval '2 minutes'),
      'waters', coalesce((select jsonb_agg(to_jsonb(x) order by x.n desc) from (
          select coalesce(live.water, 'unknown') as id, count(*) as n from live group by 1) x), '[]'::jsonb),
      'boats', coalesce((select jsonb_agg(to_jsonb(x) order by x.n desc) from (
          select coalesce(live.boat, 'unknown') as id, count(*) as n from live group by 1) x), '[]'::jsonb)));
end;
$$;

-- The email addresses of everyone who has asked to be told about scheduled races and updates.
create or replace function public.usage_subscribers()
returns table (email text, opted_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  return query
    select u.email::text, sub.updated_at
    from public.subscribers sub
    join auth.users u on u.id = sub.uid
    where sub.updates and u.email is not null
    order by sub.updated_at desc;
end;
$$;

revoke all on function public.usage_report(timestamptz, timestamptz, text) from public, anon;
revoke all on function public.usage_ratings(timestamptz, timestamptz) from public, anon;
revoke all on function public.usage_feedback() from public, anon;
revoke all on function public.usage_live() from public, anon;
revoke all on function public.usage_subscribers() from public, anon;
grant execute on function public.usage_report(timestamptz, timestamptz, text) to authenticated;
grant execute on function public.usage_ratings(timestamptz, timestamptz) to authenticated;
grant execute on function public.usage_feedback() to authenticated;
grant execute on function public.usage_live() to authenticated;
grant execute on function public.usage_subscribers() to authenticated;

-- ---- Making yourself an admin -------------------------------------------------------------------------
--
-- Sign in on the website once, then in the SQL editor:
--
--   insert into public.admins (uid) select id from auth.users where email = 'you@example.com' on conflict do nothing;
--
-- The dashboard is at /admin on the website (or ?admin=1).
--
-- ---- Pruning ------------------------------------------------------------------------------------------
--
-- A sail writes about one `beat` row a minute, so a busy month is some hundreds of thousands of rows. Nothing here
-- deletes them. When the table is large enough to matter, drop the minute-by-minute reports that are older than
-- the dashboard looks back, and keep the rest:
--
--   delete from public.events where kind = 'beat' and at < now() - interval '90 days';
--   delete from public.events where at < now() - interval '400 days';
--
-- With pg_cron (see the spike alert migration) that can run by itself every night:
--
--   select cron.schedule('regatta-prune', '17 9 * * *',
--     $$delete from public.events where kind = 'beat' and at < now() - interval '90 days'$$);
--
-- Note that the all-time peak on the dashboard is read from the `beat` rows that are still there.
