/**
 * The card that tells about whoever or whatever was tapped: a person with the family and the plan of the day, a bus with its passengers, a
 * thing or an animal, or the Kilchberg riddles album. The residents are invented: houses tell nothing, and nobody can be searched for. The words come from js/town/story.js; here they are only laid out.
 */
import { drawPerson } from '../living/people.js?v=33.13';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ICON = { close: '<path d="M4 4l8 8M12 4l-8 8"/>', back: '<path d="M10 3L5 8l5 5"/>' };
const icon = (k) => `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;

export function createCard({ host, story, bus, album, onFollow, isFollowing, onGoTo, onChange }) {
  const el = document.createElement('aside');
  el.className = 'life-card viewport-ui hidden';
  el.id = 'life-card';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-live', 'off');
  el.innerHTML = `<header class="lc-head"><button class="lc-btn lc-back hidden" type="button" aria-label="Back">${icon('back')}</button><canvas class="lc-face hidden" width="88" height="112" aria-hidden="true"></canvas><div class="lc-name"><h2 id="insp-title"></h2><p id="insp-sub"></p></div><button class="lc-btn lc-close" type="button" aria-label="Close">${icon('close')}</button></header><div class="lc-body"><div class="lc-main" id="insp-specs"></div></div><footer class="lc-foot hidden"></footer>`;
  host.appendChild(el);
  const $ = (s) => el.querySelector(s), title = $('#insp-title'), sub = $('#insp-sub'), main = $('.lc-main'), foot = $('.lc-foot'), face = $('.lc-face'), body = $('.lc-body'), back = $('.lc-back');
  let view = null, past = [], shown = '', timer = 0, faced = null;

  const person = (p, text) => `<button class="lc-row" type="button" data-who="${esc(p.id)}"><span class="lc-row-a">${esc(p.name)}</span><span class="lc-row-b">${esc(text)}</span></button>`;
  const facts = (list) => (list && list.length ? `<dl class="lc-facts">${list.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : '');
  const nowLine = (t, state) => (t ? `<p class="lc-now"><span class="lc-dot ${state === 'away' ? 'is-away' : ''}" aria-hidden="true"></span>${esc(t)}</p>` : '');

  function personHtml(d) {
    const rows = d.plan.map((r) => `<li class="is-${r.state}${r.skipped ? ' is-open' : ''}"><time>${esc(r.at)}</time><div><b>${esc(r.what)}</b>${r.where ? ` <span>${esc(r.where)}</span>` : ''}<small>${esc([r.until ? `until ${r.until}` : '', r.how, r.company, r.skipped].filter(Boolean).join(' · '))}</small></div></li>`).join('');
    return `${nowLine(d.now, d.state)}<h3>Today</h3>${rows ? `<ol class="lc-plan">${rows}</ol>` : `<p class="lc-none">${d.note === 'ill' ? 'Ill today, and staying in bed.' : d.note === 'on holiday' ? 'Away on holiday all day.' : 'No plans. A day at home.'}</p>`}<p class="lc-none">Everybody in this Kilchberg is invented.</p>`;
  }

  function busHtml(d) { return `${nowLine(d.now)}<h3>On board</h3>${d.aboard.length ? d.aboard.map((p) => person(p, p.now)).join('') : '<p class="lc-none">Nobody at the moment.</p>'}${facts(d.facts)}`; }

  function data() {
    const S = story();
    if (!view) return null;
    if (view.kind === 'album') return album.page();
    if (view.kind === 'stamp') return album.one(view.id);
    if (view.kind === 'thing') return { ...view, ...(view.live ? view.live() : null) };
    if (!S) return null;
    if (view.kind === 'person') return S.person(view.id);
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
    const html = d.html ? d.html : d.kind === 'person' ? personHtml(d) : d.kind === 'bus' ? busHtml(d) : `${nowLine(d.now)}${facts(d.specs)}${d.story ? `<p class="lc-note lc-story">${esc(d.story)}</p>` : ''}`;
    const who = d.follow || d.id, moves = d.kind === 'person' || d.kind === 'bus' || !!d.follow, follow = moves && isFollowing(d.kind, who), can = d.kind === 'bus' || !!d.follow || (d.kind === 'person' && d.inTown && d.seen);
    const end = moves ? `<button class="lc-act${follow ? ' is-on' : ''}" type="button" data-act="follow"${can || follow ? '' : ' disabled'}>${follow ? 'Stop following' : 'Follow'}</button><button class="lc-act" type="button" data-act="goto"${can ? '' : ' disabled'}>${d.kind === 'person' && !can ? (d.inTown ? 'Not outside' : 'Out of town') : 'Show on map'}</button>` : d.go ? '<button class="lc-act" type="button" data-act="goto">Take me there</button>' : '';
    const key = `${d.title}|${d.sub}|${html}|${end}|${past.length}`;
    if (key === shown) return;
    shown = key;
    title.textContent = d.title; sub.textContent = d.sub || '';
    if (main.innerHTML !== html) { const top = body.scrollTop; main.innerHTML = html; body.scrollTop = top; }
    foot.innerHTML = end; foot.classList.toggle('hidden', !end);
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
    view = next; shown = ''; body.scrollTop = 0;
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
    if (b.dataset.hint) { album.hint(b.dataset.hint); refresh(); return; }
    if (b.dataset.stamp) { show({ kind: 'stamp', id: b.dataset.stamp }, { keep: true }); return; }
    if (b.dataset.who) { const id = b.dataset.who; show({ kind: 'person', id }, { keep: true }); onGoTo('person', id); } else if (b.dataset.act === 'follow') { { const who = view.follow || view.id; onFollow(view.kind, who, !isFollowing(view.kind, who)); } refresh(); } else if (b.dataset.act === 'goto') onGoTo(view.kind, view.follow || view.id);
  });
  for (const k of ['wheel', 'pointerdown', 'dblclick', 'touchmove', 'keydown']) el.addEventListener(k, (e) => { if (k !== 'keydown' || e.key !== 'Escape') e.stopPropagation(); }, { passive: true });

  return { show, close, refresh, back: goBack, get view() { return view; }, el };
}
