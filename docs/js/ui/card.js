/**
 * The card that tells about whoever or whatever was tapped: a person with the family and the plan of the day, a house with those who live there, a bus with
 * its passengers, or the whole town at this moment. The words come from js/town/story.js; here they are only laid out.
 */
import { drawPerson } from '../living/people.js?v=21.0';
import { PARTS, clockOf } from '../town/story.js?v=21.0';

const COLOURS = { off: '#3987e5', busy: '#c98500', out: '#199e70', home: '#3a475e' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (n) => Math.round(n).toLocaleString('en-US');
const ICON = { close: '<path d="M4 4l8 8M12 4l-8 8"/>', back: '<path d="M10 3L5 8l5 5"/>' };
const icon = (k) => `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square">${ICON[k]}</svg>`;

export function createCard({ host, story, bus, onFollow, isFollowing, onGoTo, onChange }) {
  const el = document.createElement('aside');
  el.className = 'life-card viewport-ui hidden';
  el.id = 'life-card';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-live', 'off');
  el.innerHTML = `<header class="lc-head"><button class="lc-btn lc-back hidden" type="button" aria-label="Back">${icon('back')}</button><canvas class="lc-face hidden" width="88" height="112" aria-hidden="true"></canvas><div class="lc-name"><h2 id="insp-title"></h2><p id="insp-sub"></p></div><button class="lc-btn lc-close" type="button" aria-label="Close">${icon('close')}</button></header><div class="lc-body"><div class="lc-search hidden"><input type="search" placeholder="Find somebody by name, street or job" aria-label="Find a resident" autocomplete="off" spellcheck="false" /><div class="lc-hits"></div></div><div class="lc-main" id="insp-specs"></div></div><footer class="lc-foot hidden"></footer>`;
  host.appendChild(el);
  const $ = (s) => el.querySelector(s), title = $('#insp-title'), sub = $('#insp-sub'), main = $('.lc-main'), foot = $('.lc-foot'), face = $('.lc-face'), search = $('.lc-search'), input = $('input'), hits = $('.lc-hits'), body = $('.lc-body'), back = $('.lc-back');
  let view = null, past = [], shown = '', probe = null, timer = 0, faced = null;

  const person = (p, text, extra = '') => `<button class="lc-row" type="button" data-who="${esc(p.id)}"><span class="lc-row-a">${esc(p.name)}${p.age !== undefined ? ` <i>${p.age}</i>` : ''}${extra}</span><span class="lc-row-b">${esc(text)}</span></button>`;
  const facts = (list) => (list && list.length ? `<dl class="lc-facts">${list.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : '');
  const nowLine = (t, state) => (t ? `<p class="lc-now"><span class="lc-dot ${state === 'away' ? 'is-away' : ''}" aria-hidden="true"></span>${esc(t)}</p>` : '');

  function personHtml(d) {
    const rows = d.plan.map((r) => `<li class="is-${r.state}${r.skipped ? ' is-open' : ''}"><time>${esc(r.at)}</time><div><b>${esc(r.what)}</b>${r.where ? ` <span>${esc(r.where)}</span>` : ''}<small>${esc([r.until ? `until ${r.until}` : '', r.how, r.company, r.skipped].filter(Boolean).join(' · '))}</small></div></li>`).join('');
    return `${nowLine(d.now, d.state)}<h3>Today</h3>${rows ? `<ol class="lc-plan">${rows}</ol>` : `<p class="lc-none">${d.note === 'ill' ? 'Ill today, and staying in bed.' : d.note === 'on holiday' ? 'Away on holiday all day.' : 'No plans. A day at home.'}</p>`}${d.family.length ? `<h3>${d.family.some((f) => f.rel === 'flatmate') ? 'Flatmates' : 'Family'}</h3>${d.family.map((f) => person(f, f.now, `<em>${esc(f.rel)}</em>`)).join('')}` : ''}<h3>About ${esc(d.first === 'Visitor' ? 'the visitor' : d.first)}</h3>${facts(d.facts)}${d.house ? `<p class="lc-none">${esc(d.first)} is invented, like everybody in this Kilchberg.</p><button class="lc-link" type="button" data-house="${esc(d.house)}">Everybody at ${esc(d.house)}</button>` : ''}`;
  }
  function houseHtml(d) {
    const flats = d.flats.map((f) => `<h3>${esc(f.what)}<small>${esc(`${f.door ? `no. ${f.door.replace(/^.* /, '')}, ` : ''}${f.floor}${f.rooms < 10 ? `, ${f.rooms} room${f.rooms === 1 ? '' : 's'}` : ''}`)}</small></h3>${f.people.map((p) => person(p, p.now)).join('')}`).join('');
    const crew = d.crew.length ? `<h3>Work here</h3>${d.crew.slice(0, 40).map((p) => person(p, `${p.title}${p.here ? ', here now' : ''}`)).join('')}${d.crew.length > 40 ? `<p class="lc-none">and ${d.crew.length - 40} more</p>` : ''}` : '';
    const guests = d.guests.length ? `<h3>Inside right now</h3>${d.guests.slice(0, 20).map((p) => person(p, p.now)).join('')}${d.guests.length > 20 ? `<p class="lc-none">and ${d.guests.length - 20} more</p>` : ''}` : '';
    return `${nowLine(d.now)}${d.empty ? '<p class="lc-none">None of the town\'s 2,000 residents lives here. There are more houses than this small Kilchberg can fill.</p>' : ''}${guests && d.crew.length ? guests + crew : crew + guests}${flats}${facts(d.facts)}`;
  }

  // ---- the course of the day as a picture ------------------------------------------------------------------------------------------------------------------
  const W = 312, H = 104;
  function areas(d) {
    const N = d.course.home.length - 1, base = new Array(N + 1).fill(0), x = (k) => (k / N) * W, y = (n) => H - (n / d.total) * H;
    let out = '';
    for (const [key] of PARTS) {
      const low = base.slice(), top = base.map((b, k) => (base[k] = b + d.course[key][k]));
      out += `<path fill="${COLOURS[key]}" d="M${top.map((n, k) => `${x(k).toFixed(1)} ${y(n).toFixed(1)}`).join('L')}L${low.map((n, k) => `${x(k).toFixed(1)} ${y(n).toFixed(1)}`).reverse().join('L')}Z"/>`;
    }
    return out;
  }
  let courseKey = null, coursePaths = '';
  function townHtml(d) {
    if (courseKey !== d.course) { courseKey = d.course; coursePaths = areas(d); }
    const k = probe === null ? null : Math.round(probe * (d.course.home.length - 1)), at = k === null ? d.sec : k * 600, vals = k === null ? d.parts : Object.fromEntries(PARTS.map(([p]) => [p, d.course[p][k]]));
    return `<p class="lc-big"><b>${num(d.here)}</b> people are in town right now</p><h3>Where the ${num(d.total)} residents are<small>${k === null ? `now, ${clockOf(at)}` : `at ${clockOf(at)}, as planned`}</small></h3><div class="lc-chart" role="img" aria-label="Residents out of town, at work or school in Kilchberg, out and about, and at home over the 24 hours of today"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${coursePaths}<line x1="${(at / 86400) * W}" x2="${(at / 86400) * W}" y1="0" y2="${H}" vector-effect="non-scaling-stroke"/></svg><div class="lc-hours" aria-hidden="true"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div></div><ul class="lc-legend">${[...PARTS].reverse().map(([p, name]) => `<li><i style="background:${COLOURS[p]}"></i>${name}<b>${num(vals[p])}</b></li>`).join('')}</ul>${facts(d.facts)}<p class="lc-note">This Kilchberg is a model at 1 : ${d.scale.toFixed(1)}. Its ${num(d.total)} residents are invented; their ages, families, jobs and ways to work follow the official figures for the ${num(d.total * d.scale)} real ones.</p>`;
  }

  function busHtml(d) { return `${nowLine(d.now)}<h3>On board</h3>${d.aboard.length ? d.aboard.map((p) => person(p, p.now)).join('') : '<p class="lc-none">Nobody at the moment.</p>'}${facts(d.facts)}`; }

  function data() {
    const S = story();
    if (!view) return null;
    if (view.kind === 'thing') return { ...view, ...(view.live ? view.live() : null) };
    if (!S) return null;
    if (view.kind === 'person') return S.person(view.id);
    if (view.kind === 'house') return S.house(view.id, view.more);
    if (view.kind === 'town') return S.town();
    if (view.kind === 'bus') return bus(view.id);
    return null;
  }
  function portrait(d) {
    const key = (d.kind === 'person' && d.look) || d.portrait ? d.id : null;
    face.classList.toggle('hidden', !key);
    if (!key || faced === key) return;
    faced = key;
    const g = face.getContext('2d'), a = d.look;
    if (d.portrait) { g.clearRect(0, 0, 88, 112); d.portrait(g, 42, 103, 14.5); return; }
    const tall = d.age < 3 ? 0.55 : d.age < 7 ? 0.68 : d.age < 13 ? 0.82 : 0.92;
    g.clearRect(0, 0, 88, 112);
    drawPerson(g, { scale: 17, offsetX: 40, offsetY: 106, width: 88, height: 112 }, { id: key, pos: { wx: 0, wy: 0, tx: 0.6, ty: 0.35 }, role: 'citizen', state: 'standing', tall, coatCol: a.coat, pantsCol: a.pants, hairCol: a.hair, bagCol: a.bag, stridePhase: 0, alpha: 1 }, 1, 'day', 0);
  }

  function refresh() {
    if (!view) return;
    const d = data();
    if (!d) { if (view.kind !== 'thing' && story()) { if (past.length) goBack(); else close(); } return; }
    const html = d.kind === 'person' ? personHtml(d) : d.kind === 'house' ? houseHtml(d) : d.kind === 'town' ? townHtml(d) : d.kind === 'bus' ? busHtml(d) : `${nowLine(d.now)}${facts(d.specs)}${d.story ? `<p class="lc-note lc-story">${esc(d.story)}</p>` : ''}`;
    const who = d.follow || d.id, moves = d.kind === 'person' || d.kind === 'bus' || !!d.follow, follow = moves && isFollowing(d.kind, who), can = d.kind === 'bus' || !!d.follow || (d.kind === 'person' && d.inTown);
    const end = moves ? `<button class="lc-act${follow ? ' is-on' : ''}" type="button" data-act="follow"${can || follow ? '' : ' disabled'}>${follow ? 'Stop following' : 'Follow'}</button><button class="lc-act" type="button" data-act="goto"${can ? '' : ' disabled'}>${d.kind === 'person' && !can ? 'Out of town' : 'Show on map'}</button>` : '';
    const key = `${d.title}|${d.sub}|${html}|${end}|${past.length}`;
    if (key === shown) return;
    shown = key;
    title.textContent = d.title; sub.textContent = d.sub || '';
    if (main.innerHTML !== html) { const top = body.scrollTop; main.innerHTML = html; body.scrollTop = top; }
    foot.innerHTML = end; foot.classList.toggle('hidden', !end);
    search.classList.toggle('hidden', d.kind !== 'town');
    back.classList.toggle('hidden', !past.length);
    portrait(d);
  }

  const same = (a, b) => a && b && a.kind === b.kind && a.id === b.id;
  function show(next, { keep = false } = {}) {
    if (same(view, next)) { view = next; refresh(); return; }
    if (keep && view) { past.push(view); if (past.length > 12) past.shift(); } else if (!keep) past = [];
    open(next);
  }
  function open(next) {
    view = next; probe = null; shown = ''; body.scrollTop = 0;
    if (next.kind !== 'town') { input.value = ''; hits.innerHTML = ''; }
    el.classList.remove('hidden');
    document.body.classList.add('card-open');
    refresh();
    if (!timer) timer = setInterval(refresh, 1000);
    onChange(view);
  }
  function goBack() { const v = past.pop(); if (v) open(v); else close(); }
  function close() {
    if (!view) return;
    view = null; past = []; shown = '';
    el.classList.add('hidden');
    document.body.classList.remove('card-open');
    clearInterval(timer); timer = 0;
    onChange(null);
  }

  $('.lc-close').addEventListener('click', close);
  back.addEventListener('click', goBack);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !view) return;
    if (b.dataset.who) { const id = b.dataset.who; show({ kind: 'person', id }, { keep: true }); onGoTo('person', id); } else if (b.dataset.house) { show({ kind: 'house', id: b.dataset.house }, { keep: true }); onGoTo('house', b.dataset.house); } else if (b.dataset.act === 'follow') { { const who = view.follow || view.id; onFollow(view.kind, who, !isFollowing(view.kind, who)); } refresh(); } else if (b.dataset.act === 'goto') onGoTo(view.kind, view.follow || view.id);
  });
  input.addEventListener('input', () => {
    const S = story(), found = S ? S.find(input.value) : [];
    hits.innerHTML = found.length ? found.map((p) => person(p, p.sub)).join('') : input.value.trim().length > 1 ? '<p class="lc-none">Nobody of that name, street or job.</p>' : '';
    main.classList.toggle('hidden', input.value.trim().length > 1);
  });
  const move = (e) => { const c = e.target.closest && e.target.closest('.lc-chart'); if (!c) { if (probe !== null) { probe = null; refresh(); } return; } const r = c.getBoundingClientRect(); probe = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); refresh(); };
  main.addEventListener('pointermove', move);
  main.addEventListener('pointerdown', move);
  main.addEventListener('pointerleave', () => { if (probe !== null) { probe = null; refresh(); } });
  for (const k of ['wheel', 'pointerdown', 'dblclick', 'touchmove', 'keydown']) el.addEventListener(k, (e) => { if (k !== 'keydown' || e.key !== 'Escape') e.stopPropagation(); }, { passive: true });

  return { show, close, refresh, back: goBack, get view() { return view; }, el };
}
