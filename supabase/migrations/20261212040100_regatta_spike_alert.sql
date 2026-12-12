-- Regatta's website: a message when the water gets busy.
--
-- Every five minutes the database counts the boats sailing now (page loads that reported in the last two minutes,
-- from the events table) and, when the count reaches a threshold, posts a short message to a webhook: how many,
-- on which waters, and where most of them came from.
--
--   The threshold starts at 15 (settings.spike_threshold). After a message at 15 the next is at 30, then 60, and
--   so on at each doubling, so a climb is reported as it climbs and a steady crowd is reported once. When the count
--   has been back under the threshold and an hour has passed since the last message, it starts again from 15.
--
-- The webhook address is a secret and is not in this file or anywhere in the repository. It is read from Supabase
-- Vault under the name regatta_spike_webhook. Until that secret exists, the job counts and does nothing else.
--
-- THE OWNER'S STEP, once, in the SQL editor (the address is a Slack "incoming webhook" URL for the channel that
-- should get the message):
--
--   select vault.create_secret('https://hooks.slack.com/services/XXX/YYY/ZZZ', 'regatta_spike_webhook',
--     'Where Regatta posts when the water gets busy');
--
-- To change it later:   select vault.update_secret((select id from vault.secrets where name = 'regatta_spike_webhook'), 'https://...');
-- To change the level:  update public.settings set value = '25' where key = 'spike_threshold';
-- To try it now:        select public.regatta_spike_check();   -- returns what it did, in a word or two
-- To stop it:           select cron.unschedule('regatta-spike');
--
-- Needs the usage migration (the events table). Safe to run more than once.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create table if not exists public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

comment on table public.settings is 'Regatta: a few numbers the database''s own jobs read. No API access.';

alter table public.settings enable row level security;
revoke all on table public.settings from anon, authenticated;

insert into public.settings (key, value) values
  ('spike_threshold', '15'::jsonb),
  ('spike_next', 'null'::jsonb),
  ('spike_last', 'null'::jsonb)
on conflict (key) do nothing;

create or replace function public.regatta_spike_check()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  base integer;
  next_at integer;
  last_at timestamptz;
  n integer;
  url text;
  waters text;
  ref text;
  message text;
begin
  select public.usage_num(s.value)::integer into base from public.settings s where s.key = 'spike_threshold';
  base := greatest(1, coalesce(base, 15));
  select public.usage_num(s.value)::integer into next_at from public.settings s where s.key = 'spike_next';
  select (s.value #>> '{}')::timestamptz into last_at from public.settings s where s.key = 'spike_last' and jsonb_typeof(s.value) = 'string';

  select count(distinct e.session) into n
  from public.events e
  where e.kind = 'beat' and e.at > now() - interval '2 minutes';

  -- Quiet again, and long enough since the last message: start from the bottom.
  if n < base and next_at is not null and (last_at is null or now() - last_at >= interval '1 hour') then
    update public.settings set value = 'null'::jsonb, updated_at = now() where key = 'spike_next';
    next_at := null;
  end if;
  next_at := greatest(base, coalesce(next_at, base));
  if n < next_at then
    return 'quiet: ' || n || ' sailing, next message at ' || next_at;
  end if;

  -- Somewhere to send it? Without the secret, or without the extensions, nothing more happens.
  if to_regclass('vault.decrypted_secrets') is null
     or not exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace ns on ns.oid = p.pronamespace
                    where ns.nspname = 'net' and p.proname = 'http_post') then
    return 'busy: ' || n || ' sailing, but Vault or pg_net is not installed';
  end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into url using 'regatta_spike_webhook';
  if url is null or url !~ '^https://' then
    return 'busy: ' || n || ' sailing, but there is no regatta_spike_webhook secret in Vault';
  end if;

  select string_agg(x.water || ' ' || x.c, ', ' order by x.c desc) into waters from (
    select coalesce(nullif(left(e.data ->> 'w', 24), ''), 'unknown') as water, count(distinct e.session) as c
    from public.events e
    where e.kind = 'beat' and e.at > now() - interval '2 minutes'
    group by 1 order by 2 desc limit 3) x;

  select x.ref || ' (' || x.c || ')' into ref from (
    select coalesce(nullif(left(v.data ->> 'us', 40), ''), nullif(left(v.data ->> 'ref', 60), ''), 'direct') as ref, count(*) as c
    from public.events v
    where v.kind = 'visit' and v.at > now() - interval '1 day' and v.session in (
      select e.session from public.events e where e.kind = 'beat' and e.at > now() - interval '2 minutes')
    group by 1 order by 2 desc limit 1) x;

  message := 'Regatta: ' || n || ' boats sailing now. Waters: ' || coalesce(waters, 'unknown')
    || '. Top source: ' || coalesce(ref, 'unknown') || '.';
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using url, jsonb_build_object('text', message), jsonb_build_object('Content-Type', 'application/json');

  -- The next message is at the first doubling above where the count stands.
  while next_at <= n loop
    next_at := next_at * 2;
  end loop;
  update public.settings set value = to_jsonb(next_at), updated_at = now() where key = 'spike_next';
  update public.settings set value = to_jsonb(now()), updated_at = now() where key = 'spike_last';
  return 'sent: ' || message;
end;
$$;

revoke all on function public.regatta_spike_check() from public, anon, authenticated;

-- Every five minutes. Scheduling under the same name again replaces the job.
select cron.schedule('regatta-spike', '*/5 * * * *', $$select public.regatta_spike_check();$$);
