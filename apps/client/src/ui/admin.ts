import { admin as askAdmin, type AdminApi } from '../net/platform';
import { KEY_NAMES } from '../usage/keys';
import { lastName, lessons, pct, type Report } from '../usage/report';

/**
 * The owner's dashboard: who came, from where, how far they got, what they used and where they stopped. Website
 * only, and only for someone the database says is an admin: anyone else is told "Not an admin" and shown nothing.
 *
 * It never reads rows in bulk. Each section is drawn from totals worked out in the database by functions that
 * check the caller themselves (supabase/migrations), so nothing here is what keeps the numbers private.
 * Everything that came from a visitor (a comment, an error message, feedback) goes in as text, never as markup.
 */

type Range = 'today' | '7' | '30';
const RANGES: Array<[Range, string]> = [['today', 'Today'], ['7', '7 days'], ['30', '30 days']];

interface Live { sailing: number; on_page: number; waters: Array<{ id: string; n: number }>; boats: Array<{ id: string; n: number }> }
interface RatingRow { at: string; stars: number; comment: string; v: string; signed_in: boolean; secs: number | null; water: string | null; boat: string | null; last: string | null; dev: string | null; ref: string | null }
interface FeedbackRow {
  updated: string; skipper: string | null;
  items: Array<{ kind?: string; text?: string; at?: string }>;
  usage: { sessions: number; sails: number; minutes: number; waters: string[] | null; boats: string[] | null; devices: string[] | null; last_state: string | null; first_seen: string; last_seen: string } | null;
}
interface Subscriber { email: string; opted_at: string }

const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const mins = (secs: unknown): string => (n(secs) < 90 ? `${Math.round(n(secs))} s` : `${Math.round(n(secs) / 60)} min`);
const when = (iso: unknown): string => {
  const d = new Date(String(iso));
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/** A bar, as a share of the widest in its list. */
function bar(value: number, most: number, colour = 'var(--sea)'): string {
  const w = most > 0 ? Math.max(0.5, (value / most) * 100) : 0;
  return `<svg class="bar" viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="12" rx="2" fill="rgba(238,243,244,0.06)"/><rect width="${w.toFixed(1)}" height="12" rx="2" fill="${colour}"/></svg>`;
}

/** A list of labelled bars with the number beside each. */
function bars(rows: Array<{ label: string; value: number; note?: string }>, colour?: string): string {
  if (!rows.length) return '<p class="dim">Nothing yet.</p>';
  const most = Math.max(...rows.map((r) => r.value));
  return `<div class="bars">${rows.map((r) => `<span>${esc(r.label)}</span>${bar(r.value, most, colour)}<span class="v">${r.value}${r.note ? ` · ${esc(r.note)}` : ''}</span>`).join('')}</div>`;
}

const ABOARD: Record<string, string> = { 'under-1': 'Under 1 min', '1-5': '1 to 5 min', '5-15': '5 to 15 min', '15-30': '15 to 30 min', '30-60': '30 to 60 min', 'over-60': 'Over an hour' };
const MOMENTS: Record<string, string> = {
  aground: 'Ran aground', capsize: 'Capsized', knockdown: 'Knocked down', tow: 'Asked for a tow', 'race-join': 'Joined a race', 'race-start': 'Started a race',
  'race-finish': 'Finished a race', 'race-abandon': 'Left a race unfinished', hail: 'Sent a hail', radio: 'Talked on the radio', tender: 'Launched the tender', dive: 'Went diving',
  ashore: 'Went ashore', board: 'Opened the board', feedback: 'Sent feedback', 'signin-start': 'Began signing in', 'signin-done': 'Signed in', 'gfx-drop': 'Graphics stepped down by itself',
};

export async function openAdmin(root: HTMLElement): Promise<void> {
  const refuse = (): void => { root.textContent = 'Not an admin.'; };
  let api: AdminApi | null = null;
  try {
    api = await askAdmin();
    if (!api || !(await api.is())) return refuse();
  } catch {
    return refuse();
  }
  const ask = api;

  let range: Range = '7';
  let report: Report | null = null;
  let live: Live | null = null;
  let ratings: RatingRow[] = [];
  let feedback: FeedbackRow[] = [];
  let subscribers: Subscriber[] = [];
  let note = 'Loading';
  let copied = '';

  const span = (): { since: string; until: string; tz: string } => {
    const now = new Date();
    const since = new Date(now);
    if (range === 'today') since.setHours(0, 0, 0, 0);
    else since.setTime(now.getTime() - Number(range) * 86400e3);
    let tz = 'UTC';
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch { /* UTC it is */ }
    return { since: since.toISOString(), until: new Date(now.getTime() + 60e3).toISOString(), tz };
  };

  const load = async (): Promise<void> => {
    note = 'Loading';
    render();
    const s = span();
    try {
      const [r, l, ra, fb, subs] = await Promise.all([
        ask.ask('usage_report', s), ask.ask('usage_live'), ask.ask('usage_ratings', { since: s.since, until: s.until }),
        ask.ask('usage_feedback'), ask.ask('usage_subscribers'),
      ]);
      report = r as Report;
      live = l as Live;
      ratings = (ra as RatingRow[]) ?? [];
      feedback = (fb as FeedbackRow[]) ?? [];
      subscribers = (subs as Subscriber[]) ?? [];
      note = '';
    } catch (e) {
      note = `The numbers could not be fetched${(e as { message?: string } | null)?.message ? `: ${(e as { message: string }).message}` : ''}. Have the usage migrations been applied?`;
    }
    render();
  };

  /** The days of the range: visits and sails side by side. */
  const daysChart = (r: Report): string => {
    const days = r.days ?? [];
    if (days.length < 2) return '';
    const most = Math.max(1, ...days.map((d) => n(d.sessions)));
    const w = 100 / days.length;
    const cols = days.map((d, i) => {
      const h1 = (n(d.sessions) / most) * 100;
      const h2 = (n(d.sailed) / most) * 100;
      const x = i * w;
      return `<rect x="${(x + w * 0.12).toFixed(2)}" y="${(112 - h1).toFixed(1)}" width="${(w * 0.36).toFixed(2)}" height="${h1.toFixed(1)}" fill="var(--sea)"><title>${esc(d.day)}: ${n(d.sessions)} visits</title></rect>
        <rect x="${(x + w * 0.52).toFixed(2)}" y="${(112 - h2).toFixed(1)}" width="${(w * 0.36).toFixed(2)}" height="${h2.toFixed(1)}" fill="var(--amber)"><title>${esc(d.day)}: ${n(d.sailed)} sails</title></rect>`;
    }).join('');
    const every = Math.ceil(days.length / 10);
    const labels = days.map((d, i) => `<span>${i % every === 0 ? esc(String(d.day).slice(5)) : ''}</span>`).join('');
    return `<div class="days"><svg viewBox="0 0 100 112" preserveAspectRatio="none" role="img" aria-label="Visits and sails by day">${cols}</svg><div class="daylabels">${labels}</div>
      <p class="note"><span style="color:var(--sea)">■</span> visits <span style="color:var(--amber)">■</span> sails · most in a day ${most}</p></div>`;
  };

  const sections = (r: Report): string => {
    const t = r.totals;
    const sails = n(t.sailed);
    const f = r.funnel;
    const steps: Array<[string, number]> = [
      ['Opened the page', n(f.visit)], ['Saw the home screen or the way in', n(f.home)], ['Cast off', n(f.sail)],
      ['1 minute aboard', n(f.m1)], ['5 minutes aboard', n(f.m5)], ['15 minutes aboard', n(f.m15)], ['30 minutes aboard', n(f.m30)],
    ];
    const funnel = `<div class="bars">${steps.map(([label, v], i) => {
      const before = i ? steps[i - 1][1] : v;
      const lost = i && before > v ? `<span class="lost">−${pct(before - v, before)}%</span> · ` : '';
      return `<span>${label}</span>${bar(v, steps[0][1])}<span class="v">${lost}${v} · ${pct(v, steps[0][1])}%</span>`;
    }).join('')}</div><p class="note">The way in (where, lesson, boat) was opened on ${n(f.join)} visits. Returning players cast off from the home screen without it.</p>`;

    const sources = `<table><thead><tr><th>From</th><th class="n">Visits</th><th class="n">Cast off</th><th class="n">5 min aboard</th></tr></thead><tbody>${(r.referrers ?? []).map((x) =>
      `<tr><td>${esc(x.src ? `${x.src} (tag)${x.ref !== 'direct' ? `, ${x.ref}` : ''}` : x.ref)}</td><td class="n">${x.sessions}</td><td class="n">${x.sailed} · ${pct(x.sailed, x.sessions)}%</td><td class="n">${x.m5}</td></tr>`).join('')}</tbody></table>`;

    const devices = `<table><thead><tr><th>Device</th><th class="n">Visits</th><th class="n">Cast off</th><th class="n">5 min aboard</th><th class="n">Median aboard</th><th class="n">No 3D</th></tr></thead><tbody>${(r.devices ?? []).map((d) =>
      `<tr><td>${esc(d.dev)}</td><td class="n">${d.sessions} · ${pct(d.sessions, n(t.sessions))}%</td><td class="n">${d.sailed} · ${pct(d.sailed, d.sessions)}%</td><td class="n">${d.m5}</td><td class="n">${d.sailed ? mins(d.median_secs) : ''}</td><td class="n">${d.no_webgl || ''}</td></tr>`).join('')}</tbody></table>`;

    const ended = (sailed: boolean): string => {
      const by = new Map<string, number>();
      for (const l of r.last ?? []) if (l.sailed === sailed) by.set(l.id, (by.get(l.id) ?? 0) + n(l.sessions));
      const total = [...by.values()].reduce((a, b) => a + b, 0);
      return bars([...by].sort((a, b) => b[1] - a[1]).map(([id, v]) => ({ label: lastName(id), value: v, note: `${pct(v, total)}%` })), sailed ? 'var(--amber)' : 'var(--sea)');
    };

    const keys = `<table><thead><tr><th>Key or feature</th><th class="n">Sails</th><th class="n">Share</th><th></th><th class="n">First used after</th></tr></thead><tbody>${(r.keys ?? []).map((k) =>
      `<tr><td>${esc(KEY_NAMES[k.id] ?? k.id)}</td><td class="n">${k.sessions}</td><td class="n">${pct(k.sessions, sails)}%</td><td style="width:34%">${bar(k.sessions, sails)}</td><td class="n">${k.median_s === null ? '' : mins(k.median_s)}</td></tr>`).join('')}</tbody></table>
      <p class="note">Share of the ${sails} sails in this range on which each was used at least once. A part of the boat moved with the pointer counts as its key.</p>`;

    const moments = `<table><thead><tr><th>What happened</th><th class="n">Visits</th><th class="n">Times</th></tr></thead><tbody>${(r.moments ?? []).map((m) =>
      `<tr><td>${esc(MOMENTS[m.id] ?? m.id)}</td><td class="n">${m.sessions}</td><td class="n">${m.id === 'radio' ? `${n(m.times)} · ${mins(m.secs)} on air` : m.n}</td></tr>`).join('')}</tbody></table>
      ${(r.board ?? []).length ? `<p class="note">Board tabs opened: ${r.board.map((b) => `${esc(b.tab ?? '?')} ${b.sessions}`).join(', ')}.</p>` : ''}`;

    const rate = r.ratings;
    const stars = (k: number): string => `<span class="stars">${'★'.repeat(Math.max(0, Math.min(5, k)))}<span class="dim">${'★'.repeat(5 - Math.max(0, Math.min(5, k)))}</span></span>`;
    const ratingRows = ratings.map((x) => `<tr><td>${stars(x.stars)}</td><td>${esc(x.comment)}</td><td>${x.secs === null ? '' : mins(x.secs)}</td><td>${esc([x.water, x.boat].filter(Boolean).join(', '))}</td><td>${esc(x.last ? lastName(x.last) : '')}</td><td class="dim">${esc(when(x.at))}${x.dev ? ` · ${esc(x.dev)}` : ''}</td></tr>`).join('');

    const errors = (r.errors ?? []).length
      ? `<table><thead><tr><th>Error</th><th>Where</th><th class="n">Times</th><th class="n">Visits</th><th>Last seen</th></tr></thead><tbody>${r.errors.map((x) => `<tr><td>${esc(x.msg)}</td><td>${esc(x.loc)}</td><td class="n">${x.n}</td><td class="n">${x.sessions}</td><td class="dim">${esc(when(x.last_seen))}</td></tr>`).join('')}</tbody></table>`
      : '<p class="dim">None recorded.</p>';

    const fb = feedback.length ? `<div class="fb">${feedback.map((x) => {
      const u = x.usage;
      const items = (Array.isArray(x.items) ? x.items : []).slice(-6).reverse().map((it) => `<q><span class="dim">${esc(it.kind ?? 'note')} · ${esc(when(it.at))}</span><br>${esc(it.text ?? '')}</q>`).join('');
      const usage = u
        ? `<p>${u.sessions} visits, ${u.sails} sails, ${n(u.minutes)} min aboard</p><p class="note">${esc((u.waters ?? []).join(', ') || 'no water')} · ${esc((u.boats ?? []).join(', ') || 'no boat')} · ${esc((u.devices ?? []).join(', '))}<br>last seen ${esc(when(u.last_seen))}${u.last_state ? `, ${esc(lastName(u.last_state).toLowerCase())}` : ''}</p>`
        : '<p class="dim">No usage recorded for this person (recording switched off, or signed in only since).</p>';
      return `<article><div><b>${esc(x.skipper || 'A skipper')}</b>${items}</div><div>${usage}</div></article>`;
    }).join('')}</div>` : '<p class="dim">No feedback yet.</p>';

    const emails = subscribers.map((s) => s.email).join(', ');

    return `
      <section class="wide"><div class="tiles">
        <div class="tile live"><b>${n(live?.sailing)}</b><span>on the water now${live?.waters?.length ? ` · ${live.waters.map((w) => `${esc(w.id)} ${w.n}`).join(', ')}` : ''}</span></div>
        <div class="tile"><b>${n(live?.on_page)}</b><span>pages open in the last 2 min</span></div>
        <div class="tile"><b>${n(t.visitors)}</b><span>visitors (devices)</span></div>
        <div class="tile"><b>${n(t.sessions)}</b><span>visits</span></div>
        <div class="tile"><b>${sails}</b><span>sails · ${pct(sails, n(t.sessions))}% of visits</span></div>
        <div class="tile"><b>${mins(t.median_secs)}</b><span>median time aboard</span></div>
        <div class="tile"><b>${n(t.peak)}</b><span>most sailing at once · ever ${n(t.peak_ever)}</span></div>
        <div class="tile"><b>${n(t.returning_devices)}</b><span>returning devices · ${n(t.devices_two_days)} came on 2+ days</span></div>
        <div class="tile"><b>${n(t.signed_in)}</b><span>signed in</span></div>
        <div class="tile"><b>${n(rate?.n) ? Number(rate.average).toFixed(1) : '–'}</b><span>stars from ${n(rate?.n)} ratings</span></div>
      </div>${daysChart(r)}</section>
      <section class="wide"><h2>Lessons</h2><ul class="lessons">${lessons(r).map((l) => `<li class="${l.tone}">${esc(l.text)}</li>`).join('')}</ul></section>
      <section><h2>Funnel</h2>${funnel}</section>
      <section><h2>Time aboard</h2>${bars((r.aboard ?? []).map((a) => ({ label: ABOARD[a.id] ?? a.id, value: n(a.sessions), note: `${pct(n(a.sessions), sails)}%` })), 'var(--amber)')}<p class="note">Sails by how long they lasted. ${n(t.lessons)} first sails took the lesson.</p></section>
      <section><h2>Sources</h2>${sources}</section>
      <section><h2>Phone and desktop</h2>${devices}</section>
      <section><h2>Waters</h2>${bars((r.waters ?? []).map((w) => ({ label: w.id, value: n(w.sessions), note: `median ${mins(w.median_secs)}` })))}</section>
      <section><h2>Boats</h2>${bars((r.boats ?? []).map((b) => ({ label: b.id, value: n(b.sessions), note: `median ${mins(b.median_secs)}` })))}</section>
      <section><h2>Where sails end</h2>${ended(true)}</section>
      <section><h2>Where visits that never sailed end</h2>${ended(false)}</section>
      <section class="wide"><h2>Keys and features</h2>${keys}</section>
      <section><h2>Moments</h2>${moments}</section>
      <section><h2>Errors</h2>${errors}</section>
      <section class="wide"><h2>Ratings</h2>${n(rate?.n) ? bars([5, 4, 3, 2, 1].map((k) => ({ label: `${k} ★`, value: n(rate.stars?.[k - 1]) })), 'var(--amber)') : ''}
        ${ratingRows ? `<table style="margin-top:10px"><thead><tr><th>Stars</th><th>Comment</th><th>Aboard</th><th>Water, boat</th><th>Ended</th><th>When</th></tr></thead><tbody>${ratingRows}</tbody></table>` : '<p class="dim">No ratings in this range.</p>'}</section>
      <section class="wide"><h2>Feedback, beside each sender's usage</h2>${fb}</section>
      <section class="wide"><h2>Asked to be emailed about races and updates · ${subscribers.length}</h2>
        ${subscribers.length ? `<textarea class="emails" readonly aria-label="Email addresses">${esc(emails)}</textarea><p><button type="button" data-act="copy">Copy emails</button> <span class="note">${esc(copied)}</span></p>` : '<p class="dim">Nobody yet.</p>'}</section>`;
  };

  const render = (): void => {
    root.innerHTML = `<header><h1>Regatta · usage</h1>
      <div class="range" role="group" aria-label="Range">${RANGES.map(([id, name]) => `<button type="button" data-range="${id}" aria-pressed="${id === range}">${name}</button>`).join('')}</div>
      <button type="button" data-act="reload">Refresh</button></header>
      ${note ? `<p class="dim" role="status">${esc(note)}</p>` : ''}
      ${report ? `<div class="grid">${sections(report)}</div>` : ''}`;
  };

  root.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b.dataset.range) {
      range = b.dataset.range as Range;
      void load();
    } else if (b.dataset.act === 'reload') void load();
    else if (b.dataset.act === 'copy') {
      void navigator.clipboard.writeText(subscribers.map((s) => s.email).join(', ')).then(() => { copied = 'Copied.'; }, () => { copied = 'Copying is blocked here. Select the box and copy it by hand.'; }).then(render);
    }
  });

  // Who is out now moves by itself, while the page is being looked at.
  setInterval(() => {
    if (document.visibilityState === 'hidden' || !report) return;
    void ask.ask('usage_live').then((l) => { live = l as Live; render(); }).catch(() => {});
  }, 60000);

  await load();
}
