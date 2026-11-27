'use strict';

/* =========================================================
   Speicher: immer auch auf dem Handy (damit es offline geht).
   Mit Supabase werden Änderungen zusätzlich geteilt (sync.js).
   ========================================================= */
const STORE_KEY = 'menuplaner-v1';

function emptyState() {
  return { version: 2, settings: { adults: 2, kids: 1 }, recipes: [], weeks: {}, shop: {}, deptOverrides: {} };
}

// Ältere Daten an das neue Format anpassen
function migrate(s) {
  if (!s.version || s.version < 2) {
    // Früher bedeutete eine fehlende Reste-Mahlzeit «bewusst leer» – jetzt wird das ausdrücklich gespeichert
    for (const w of Object.values(s.weeks || {})) {
      w.slots = w.slots || {};
      for (const slot of SLOTS) if (slot.defaultLeftover && !w.slots[slot.id]) w.slots[slot.id] = { type: 'leer' };
    }
    s.version = 2;
  }
  return s;
}

// Jede Änderung läuft hier durch: lokal anwenden, speichern, teilen
function change(...ops) {
  ops.forEach(op => applyOp(state, op));
  save();
  if (Sync.active) ops.forEach(op => Sync.push(op));
}

// Neu zeichnen – aber nicht, während jemand gerade tippt
function requestRender() {
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { ui.renderPending = true; return; }
  render();
}

function sampleState() {
  const s = emptyState();
  s.recipes = SAMPLE_RECIPES.map(r => ({
    id: r.id, name: r.name, portions: r.portions, time: r.time, tags: r.tags.slice(),
    ingredients: r.ingredients.split('\n').map(parseLine).filter(Boolean).map(i => ({ ...i, dept: guessDept(i.name, s) })),
    steps: r.steps, source: '',
  }));
  return s;
}

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return migrate(Object.assign(emptyState(), { version: 1 }, JSON.parse(raw)));
  } catch (e) { /* weiter mit Beispieldaten */ }
  return null;
}

function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
  catch (e) { toast('Speichern hat nicht geklappt'); }
}

/* =========================================================
   Hilfsfunktionen
   ========================================================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function uid(p) { return p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* Zahlen schön anzeigen: 2.5 -> "2½" */
function fmtNum(n) {
  if (n == null || isNaN(n)) return '';
  const whole = Math.floor(n + 1e-9);
  const frac = n - whole;
  const fr = [[0, ''], [0.25, '¼'], [0.5, '½'], [0.75, '¾'], [1, '']];
  for (const [v, sym] of fr) {
    if (Math.abs(frac - v) < 0.02) {
      const w = v === 1 ? whole + 1 : whole;
      return ((w ? String(w) : '') + sym) || '0';
    }
  }
  return fmtDec(n);
}
function fmtDec(n) {
  return String(Math.round(n * 100) / 100).replace('.', ',');
}

/* =========================================================
   Zutaten verstehen ("250 g Hörnli")
   ========================================================= */
const FRAC = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
const num = s => parseFloat(String(s).replace(',', '.'));

function parseLine(raw) {
  let s = String(raw).trim().replace(/^[-•*–]\s*/, '');
  if (!s) return null;
  let qty = null, unit = '', m;

  if ((m = s.match(/^(\d+)\s+(\d+)\/(\d+)\s*/))) { qty = +m[1] + m[2] / m[3]; s = s.slice(m[0].length); }
  else if ((m = s.match(/^(\d+)\/(\d+)\s*/))) { qty = m[1] / m[2]; s = s.slice(m[0].length); }
  else if ((m = s.match(/^(\d+(?:[.,]\d+)?)?\s*([½¼¾⅓⅔])?\s*/)) && (m[1] || m[2])) {
    qty = (m[1] ? num(m[1]) : 0) + (m[2] ? FRAC[m[2]] : 0);
    s = s.slice(m[0].length);
  }
  // Bereich wie "2-3" oder "2 bis 3": die grössere Zahl nehmen
  if (qty !== null && (m = s.match(/^(?:[-–]|bis)\s*(\d+(?:[.,]\d+)?)\s*/))) { qty = num(m[1]); s = s.slice(m[0].length); }

  if ((m = s.match(/^([A-Za-zÄÖÜäöü.]+)\s+/)) && UNITS[m[1].toLowerCase()]) {
    unit = UNITS[m[1].toLowerCase()];
    s = s.slice(m[0].length);
  }
  const name = s.trim();
  if (!name) return null;
  return { raw: String(raw).trim(), qty, unit, name };
}

// "Gruyère, gerieben" -> "gruyère"
function baseName(name) {
  return String(name).split(',')[0].replace(/\(.*?\)/g, '').trim().toLowerCase();
}
// Schlüssel zum Zusammenzählen: "Zwiebeln" und "Zwiebel" gelten als gleich
function ingKey(name) {
  let b = baseName(name);
  if (b.length > 4 && b.endsWith('n')) b = b.slice(0, -1);
  return b;
}
function displayName(name) {
  return String(name).split(',')[0].trim();
}

function guessDept(name, st = state) {
  const key = ingKey(name);
  if (st && st.deptOverrides && st.deptOverrides[key]) return st.deptOverrides[key];
  const base = baseName(name);
  const words = base.split(/[\s,\-()/]+/).filter(Boolean);
  for (const [dept, kws] of DEPT_KEYWORDS) {
    for (const kw of kws) {
      if (kw.length <= 3) {
        if (words.some(w => w === kw || w.endsWith(kw))) return dept;
      } else if (base.includes(kw)) return dept;
    }
  }
  return 'haushalt';
}

const deptName = id => (DEPTS.find(d => d.id === id) || { name: id }).name;

/* Mengen umrechnen und anzeigen */
const PACK_UNITS = ['Pack', 'Beutel', 'Dose', 'Glas', 'Becher', 'Bund', 'Kopf'];
function unitGroup(unit) {
  if (unit === 'g' || unit === 'kg') return 'mass';
  if (['ml', 'cl', 'dl', 'l'].includes(unit)) return 'vol';
  if (unit === '' || unit === 'Stk') return 'count';
  return unit;
}
function toBase(qty, unit) {
  const f = { kg: 1000, cl: 10, dl: 100, l: 1000 }[unit] || 1;
  return qty * f;
}
// Menge für die Einkaufsliste (eher aufrunden)
function fmtShop(amount, group) {
  if (group === 'mass') {
    if (amount >= 1000) return fmtDec(Math.ceil(amount / 50) * 50 / 1000) + ' kg';
    const step = amount < 50 ? 5 : 10;
    return Math.max(step, Math.ceil(amount / step) * step) + ' g';
  }
  if (group === 'vol') {
    if (amount < 100) return Math.ceil(amount / 5) * 5 + ' ml';
    if (amount < 1000) return fmtNum(Math.ceil(amount / 50) * 50 / 100) + ' dl';
    return fmtDec(Math.ceil(amount / 100) * 100 / 1000) + ' l';
  }
  if (group === 'count') return String(Math.max(1, Math.ceil(amount - 0.05)));
  if (PACK_UNITS.includes(group)) return Math.ceil(amount - 1e-9) + ' ' + group;
  return fmtNum(Math.ceil(amount * 2) / 2) + ' ' + group;
}
// Menge im Rezept (normal runden)
function fmtRecipe(qty, unit) {
  if (qty == null) return '';
  if (unit === 'g' || unit === 'ml') {
    if (qty >= 1000) return fmtDec(Math.round(qty / 50) * 50 / 1000) + (unit === 'g' ? ' kg' : ' l');
    const step = qty < 20 ? 1 : 5;
    return Math.max(step, Math.round(qty / step) * step) + ' ' + unit;
  }
  const r = Math.round(qty * 4) / 4;
  const txt = r > 0 ? fmtNum(r) : fmtDec(qty);
  return unit && unit !== 'Stk' ? txt + ' ' + unit : txt;
}

/* =========================================================
   Wochen
   ========================================================= */
const pad = n => String(n).padStart(2, '0');
function isoDate(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function parseISO(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function mondayOf(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return addDays(d, -((d.getDay() + 6) % 7));
}
function weekKey(offset) { return isoDate(addDays(mondayOf(new Date()), 7 * offset)); }
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - y) / 864e5 + 1) / 7);
}
const MONTHS = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.'];
function fmtDay(d) { return `${d.getDate()}. ${MONTHS[d.getMonth()]}`; }

// Die Woche, wie sie angezeigt wird: Gespeichertes + Standard-Reste (Di/Fr Mittag).
// { type: 'leer' } heisst: bewusst nichts geplant.
function getWeek(key) {
  const stored = (state.weeks[key] && state.weeks[key].slots) || {};
  const slots = {};
  for (const s of SLOTS) {
    const e = stored[s.id];
    if (e) { if (e.type !== 'leer') slots[s.id] = e; }
    else if (s.defaultLeftover) slots[s.id] = { type: 'reste', from: s.defaultLeftover };
  }
  return { slots };
}

const slotById = id => SLOTS.find(s => s.id === id);
const recipeById = id => state.recipes.find(r => r.id === id);
const slotLabel = s => `${DAYS_SHORT[s.day]} ${s.meal}`;
const isQuick = r => r.time > 0 && r.time <= 30;

function defaultPortions(slot) {
  const { adults, kids } = state.settings;
  return slot.adultsOnly ? adults : adults + kids * 0.5;
}
function portionsOf(entry, slot) { return entry && entry.portions != null ? entry.portions : defaultPortions(slot); }

// Wer isst Reste von diesem Essen?
function leftoverEaters(week, sourceId) {
  return SLOTS.filter(s => {
    const e = week.slots[s.id];
    return e && e.type === 'reste' && e.from === sourceId;
  });
}
function cookPortions(week, slot) {
  let total = portionsOf(week.slots[slot.id], slot);
  for (const s of leftoverEaters(week, slot.id)) total += portionsOf(week.slots[s.id], s);
  return total;
}

/* =========================================================
   Einkaufsliste berechnen
   ========================================================= */
const listKey = () => weekKey(ui.weekOffset) + '|' + ui.trip;
const currentList = () => state.shop[listKey()] || { checked: {}, extra: [] };

function shoppingItems(key, trip) {
  const week = getWeek(key);
  const map = new Map();
  let meals = 0;
  for (const slot of SLOTS) {
    if (slot.trip !== trip) continue;
    const e = week.slots[slot.id];
    if (!e || e.type !== 'recipe') continue;
    const r = recipeById(e.recipeId);
    if (!r) continue;
    meals++;
    const f = cookPortions(week, slot) / (r.portions || 1);
    for (const ing of r.ingredients) {
      const k = ingKey(ing.name);
      let it = map.get(k);
      if (!it) {
        it = { key: k, name: displayName(ing.name), dept: ing.dept || guessDept(ing.name), parts: new Map(), noQty: false, recipes: new Set() };
        map.set(k, it);
      }
      it.recipes.add(r.name);
      if (ing.qty == null) { it.noQty = true; continue; }
      const g = unitGroup(ing.unit);
      it.parts.set(g, (it.parts.get(g) || 0) + toBase(ing.qty * f, ing.unit));
    }
  }
  const items = [...map.values()].map(it => ({
    ...it,
    amount: [...it.parts.entries()].map(([g, a]) => fmtShop(a, g)).join(' + '),
  }));
  return { items, meals };
}

/* =========================================================
   Zustand der Oberfläche
   ========================================================= */
let state = load() || sampleState();
const today = new Date();
const ui = {
  weekOffset: 0,
  trip: [1, 2, 3, 4].includes(today.getDay()) ? 'mo' : 'fr',
  search: '',
  tagFilter: '',
  detailPortions: {},
  formDept: {},
  hist: [],
};

/* =========================================================
   Darstellung
   ========================================================= */
function route() { return location.hash.replace(/^#\/?/, '').split('/').filter(Boolean); }

function render() {
  const p = route();
  const main = $('#main');
  let tab = p[0] || 'woche';
  let sheet = '';

  // Ohne Anmeldung nur die Anmelde-Seite zeigen
  const locked = Sync.needsLogin();
  document.body.classList.toggle('locked', locked);
  if (locked) {
    main.innerHTML = viewLogin();
    $('#sheet').innerHTML = '';
    $('#title').textContent = 'Menüplaner';
    return;
  }
  updateSyncBadge();

  if (tab === 'woche') { main.innerHTML = viewWeek(); if (p[1] && slotById(p[1])) sheet = viewSlotSheet(p[1]); }
  else if (tab === 'rezepte') main.innerHTML = viewRecipes();
  else if (tab === 'rezept' && p[1] === 'neu') main.innerHTML = viewEdit(null);
  else if (tab === 'rezept' && p[1] === 'import') main.innerHTML = viewImport();
  else if (tab === 'rezept' && p[2] === 'bearbeiten') main.innerHTML = viewEdit(p[1]);
  else if (tab === 'rezept') main.innerHTML = viewDetail(p[1]);
  else if (tab === 'einkauf') main.innerHTML = viewShop();
  else if (tab === 'einstellungen') main.innerHTML = viewSettings();
  else { tab = 'woche'; main.innerHTML = viewWeek(); }

  const navTab = tab === 'rezept' ? 'rezepte' : tab;
  $$('.tabbar a').forEach(a => a.classList.toggle('on', a.dataset.tab === navTab));
  $('#title').textContent = { woche: 'Wochenplan', rezepte: 'Rezepte', rezept: 'Rezepte', einkauf: 'Einkaufsliste', einstellungen: 'Einstellungen' }[tab] || 'Menüplaner';

  $('#sheet').innerHTML = sheet;
  document.body.classList.toggle('noscroll', !!sheet);
  if (tab === 'rezept' && (p[1] === 'neu' || p[2] === 'bearbeiten')) updatePreview();
  if (tab === 'rezepte') applyRecipeFilter();
}

function weekNav() {
  const mon = parseISO(weekKey(ui.weekOffset));
  const sun = addDays(mon, 6);
  const rel = ui.weekOffset === 0 ? 'Diese Woche' : ui.weekOffset === 1 ? 'Nächste Woche' : ui.weekOffset === -1 ? 'Letzte Woche' : '';
  return `
    <div class="weeknav">
      <button data-action="week" data-delta="-1" aria-label="Woche zurück">‹</button>
      <div class="label">KW ${isoWeek(mon)} · ${mon.getDate()}.–${fmtDay(sun)}<small>${rel || '&nbsp;'}</small></div>
      <button data-action="week" data-delta="1" aria-label="Woche vor">›</button>
    </div>
    ${ui.weekOffset !== 0 ? '<a class="today-link" href="javascript:void 0" data-action="week-today">Zur aktuellen Woche</a>' : ''}`;
}

/* ---------- Wochenplan ---------- */
function slotText(week, slot) {
  const e = week.slots[slot.id];
  if (!e) return `<span class="what empty-slot">${slot.stress ? '+ schnell oder Reste' : '+ planen'}</span>`;
  if (e.type === 'text') return `<span class="what"><span class="name">${esc(e.text)}</span></span>`;
  if (e.type === 'reste') {
    const src = slotById(e.from);
    const se = week.slots[e.from];
    const r = se && se.type === 'recipe' ? recipeById(se.recipeId) : null;
    return `<span class="what"><span class="name">↺ Reste: ${r ? esc(r.name) : '<i>noch offen</i>'}</span>
      <span class="meta">von ${esc(slotLabel(src))} · ${fmtNum(portionsOf(e, slot))} Port.</span></span>`;
  }
  const r = recipeById(e.recipeId);
  if (!r) return `<span class="what"><span class="name muted">Rezept gelöscht</span></span>`;
  const extra = leftoverEaters(week, slot.id).length ? ' · inkl. Reste' : '';
  return `<span class="what"><span class="name">${esc(r.name)}</span>
    <span class="meta">${r.time ? r.time + ' Min. · ' : ''}${fmtNum(cookPortions(week, slot))} Port.${extra}</span></span>`;
}

function viewWeek() {
  const key = weekKey(ui.weekOffset);
  const week = getWeek(key);
  const mon = parseISO(key);
  const todayIso = isoDate(new Date());

  // Kleine Übersicht für eine ausgewogene Woche
  const planned = SLOTS.map(s => week.slots[s.id]).filter(e => e && e.type === 'recipe').map(e => recipeById(e.recipeId)).filter(Boolean);
  const count = t => planned.filter(r => r.tags.some(x => x.toLowerCase() === t.toLowerCase())).length;
  const open = SLOTS.filter(s => !week.slots[s.id]).length;
  const parts = [`${planned.length} Rezepte geplant`];
  if (planned.length) parts.push(`${count('vegi')}× vegi`, `${count('Fisch')}× Fisch`, `${count('Fleisch')}× Fleisch`);
  if (open) parts.push(`${open} offen`);

  let html = weekNav() + `<p class="summary">${parts.join(' · ')}</p>`;
  for (let d = 0; d < 7; d++) {
    const date = addDays(mon, d);
    const stress = d === 1 || d === 2;
    const badges = [];
    if (stress) badges.push('<span class="badge warn">stressig</span>');
    if (d === 0) badges.push('<span class="badge">🛒 Einkauf Mo–Do</span>');
    if (d === 4) badges.push('<span class="badge">🛒 Einkauf Fr–So</span>');
    html += `<section class="day ${stress ? 'stress' : ''} ${isoDate(date) === todayIso ? 'today' : ''}">
      <div class="day-head"><b>${DAYS[d]}</b><span class="date">${fmtDay(date)}</span><span class="badges">${badges.join('')}</span></div>
      <div class="day-info">${DAY_INFO[d]}</div>
      ${SLOTS.filter(s => s.day === d).map(s => `
        <a class="slot" href="#/woche/${s.id}">
          <span class="meal">${s.meal}</span>${slotText(week, s)}<span class="chev">›</span>
        </a>`).join('')}
    </section>`;
  }
  return html;
}

function viewSlotSheet(slotId) {
  const slot = slotById(slotId);
  const key = weekKey(ui.weekOffset);
  const week = getWeek(key);
  const e = week.slots[slotId];
  const date = addDays(parseISO(key), slot.day);

  let html = `<div class="sheet-bg" data-action="close-sheet"></div><div class="sheet" role="dialog" aria-label="Mahlzeit planen">
    <div class="grip"></div>
    <h2>${DAYS[slot.day]} ${slot.meal}</h2>
    <div class="muted small">${fmtDay(date)}${slot.stress ? ' · <span class="badge warn">stressig: max. 30 Min. oder Reste</span>' : ''}</div>`;

  // Aktuelle Planung
  if (e) {
    let info = '';
    if (e.type === 'recipe') {
      const eaters = leftoverEaters(week, slotId);
      if (eaters.length) info = `Plus Reste für ${eaters.map(s => esc(slotLabel(s))).join(', ')} → kochen für <b>${fmtNum(cookPortions(week, slot))} Portionen</b>.`;
    } else if (e.type === 'reste') {
      info = `Wird am ${esc(slotLabel(slotById(e.from)))} dazugekocht.`;
    }
    const r = e.type === 'recipe' ? recipeById(e.recipeId) : null;
    html += `<h3>Geplant</h3><div class="card">
      <div><b>${e.type === 'text' ? esc(e.text) : e.type === 'reste' ? 'Reste vom ' + esc(slotLabel(slotById(e.from))) : r ? esc(r.name) : 'Rezept gelöscht'}</b></div>
      ${e.type !== 'text' ? `
        <div class="stepper" style="margin-top:10px">
          <button data-action="portions" data-delta="-0.5" aria-label="weniger">−</button>
          <span class="val">${fmtNum(portionsOf(e, slot))} Port.</span>
          <button data-action="portions" data-delta="0.5" aria-label="mehr">+</button>
        </div>` : ''}
      ${info ? `<p class="small muted">${info}</p>` : ''}
      <div class="btn-row">
        ${r ? `<a class="btn" href="#/rezept/${esc(r.id)}">Rezept öffnen</a>` : ''}
        <button class="btn danger" data-action="clear-slot">Entfernen</button>
      </div>
    </div>`;
  }

  // Reste-Möglichkeiten: frühere Mahlzeiten dieser Woche mit Rezept
  const idx = SLOTS.indexOf(slot);
  const sources = SLOTS.slice(0, idx).filter(s => {
    const se = week.slots[s.id];
    return se && se.type === 'recipe' && recipeById(se.recipeId);
  });
  html += `<h3>${e ? 'Ändern' : 'Auswählen'}</h3>`;
  if (sources.length) {
    html += sources.reverse().slice(0, 3).map(s => `
      <button class="pick" data-action="pick-reste" data-from="${s.id}">
        <span class="name">↺ Reste vom ${esc(slotLabel(s))}<br><span class="meta">${esc(recipeById(week.slots[s.id].recipeId).name)}</span></span>
      </button>`).join('');
  } else if (slot.defaultLeftover) {
    html += `<button class="pick" data-action="pick-reste" data-from="${slot.defaultLeftover}">
      <span class="name">↺ Reste vom ${esc(slotLabel(slotById(slot.defaultLeftover)))}<br><span class="meta">Rezept dort noch offen</span></span></button>`;
  }

  // Rezepte
  const plannedIds = new Set(SLOTS.map(s => week.slots[s.id]).filter(x => x && x.type === 'recipe').map(x => x.recipeId));
  const sorted = state.recipes.slice().sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const pickBtn = r => `<button class="pick" data-action="pick-recipe" data-id="${esc(r.id)}" data-name="${esc(r.name.toLowerCase())}">
      <span class="name">${esc(r.name)}<br><span class="meta">${r.time ? r.time + ' Min.' : ''}${r.tags.length ? ' · ' + esc(r.tags.join(', ')) : ''}</span></span>
      ${plannedIds.has(r.id) ? '<span class="badge plain">schon geplant</span>' : ''}
    </button>`;
  html += `<input type="search" class="search" id="sheet-search" placeholder="Rezept suchen …" autocomplete="off">`;
  if (slot.stress) {
    const quick = sorted.filter(isQuick), rest = sorted.filter(r => !isQuick(r));
    html += `<div class="pick-list"><h3>⚡ Schnell (bis 30 Min.)</h3>${quick.map(pickBtn).join('') || '<p class="small muted">Noch keine schnellen Rezepte.</p>'}
      <h3>Weitere Rezepte</h3>${rest.map(pickBtn).join('')}</div>`;
  } else {
    html += `<div class="pick-list">${sorted.map(pickBtn).join('')}</div>`;
  }

  html += `<h3>Anderes</h3>
    <form class="inline-form" data-form="slot-text">
      <input type="text" name="text" placeholder="z. B. Auswärts, Pizza, bei Grosseltern" autocomplete="off">
      <button class="btn">OK</button>
    </form>
  </div>`;
  return html;
}

/* ---------- Rezepte ---------- */
function allTags() {
  const set = new Set();
  state.recipes.forEach(r => r.tags.forEach(t => set.add(t)));
  return [...set].sort((a, b) => a.localeCompare(b, 'de'));
}

function viewRecipes() {
  ui.draft = null;
  const recipes = state.recipes.slice().sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const chips = ['⚡ schnell', ...allTags()];
  return `
    <a class="btn block" href="#/rezept/import" style="margin-bottom:10px">🔗 Rezept per Link holen</a>
    <input type="search" class="search" id="recipe-search" placeholder="Suchen (Name, Zutat) …" value="${esc(ui.search)}" autocomplete="off">
    <div class="chips">${chips.map(t => `<button class="chip ${ui.tagFilter === t ? 'on' : ''}" data-action="tag-filter" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>
    <div id="recipe-list">
      ${recipes.map(r => `
        <a class="card recipe-card" href="#/rezept/${esc(r.id)}"
           data-search="${esc((r.name + ' ' + r.ingredients.map(i => i.name).join(' ')).toLowerCase())}"
           data-tags="${esc(JSON.stringify(r.tags.concat(isQuick(r) ? ['⚡ schnell'] : [])))}">
          <div class="name">${esc(r.name)}</div>
          <div class="meta">${r.time ? r.time + ' Min.' : 'Zeit offen'} · ${fmtNum(r.portions)} Portionen</div>
          <div class="tags">${isQuick(r) ? '<span class="badge warn">⚡ schnell</span>' : ''}${r.tags.map(t => `<span class="badge plain">${esc(t)}</span>`).join('')}</div>
        </a>`).join('')}
      <p class="empty" id="recipe-empty" hidden>Kein Rezept gefunden.</p>
      ${recipes.length ? '' : '<p class="empty">Noch keine Rezepte. Tippe auf «Neues Rezept».</p>'}
    </div>
    <a class="btn primary fab" href="#/rezept/neu">+ Neues Rezept</a>`;
}

function applyRecipeFilter() {
  const q = ui.search.trim().toLowerCase();
  let shown = 0;
  $$('#recipe-list .recipe-card').forEach(c => {
    const okText = !q || c.dataset.search.includes(q);
    const okTag = !ui.tagFilter || JSON.parse(c.dataset.tags).includes(ui.tagFilter);
    c.hidden = !(okText && okTag);
    if (!c.hidden) shown++;
  });
  const empty = $('#recipe-empty');
  if (empty) empty.hidden = shown > 0 || !state.recipes.length;
}

function viewDetail(id) {
  const r = recipeById(id);
  if (!r) return `<a class="back" href="#/rezepte">‹ Rezepte</a><p class="empty">Rezept nicht gefunden.</p>`;
  const p = ui.detailPortions[id] ?? r.portions;
  const f = p / (r.portions || 1);
  const steps = String(r.steps || '').split('\n').map(s => s.trim()).filter(Boolean);
  return `
    <a class="back" href="#/rezepte">‹ Rezepte</a>
    <div class="detail">
      <h2>${esc(r.name)}</h2>
      <div class="muted">${r.time ? '⏱ ' + r.time + ' Min.' : ''}</div>
      <div class="tags" style="margin:8px 0">${isQuick(r) ? '<span class="badge warn">⚡ schnell</span> ' : ''}${r.tags.map(t => `<span class="badge plain">${esc(t)}</span>`).join(' ')}</div>

      <div class="card">
        <div class="stepper">
          <button data-action="detail-portions" data-id="${esc(r.id)}" data-delta="-0.5" aria-label="weniger">−</button>
          <span class="val">${fmtNum(p)} Port.</span>
          <button data-action="detail-portions" data-id="${esc(r.id)}" data-delta="0.5" aria-label="mehr">+</button>
        </div>
        <ul class="ing-list">
          ${r.ingredients.map(i => `<li><span class="q">${esc(fmtRecipe(i.qty == null ? null : i.qty * f, i.unit))}</span><span>${esc(i.name)}</span></li>`).join('')}
        </ul>
      </div>

      ${steps.length ? `<h3>Zubereitung</h3><ol class="steps">${steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
      ${r.source ? `<p class="small"><a href="${esc(r.source)}" target="_blank" rel="noopener noreferrer">Original-Rezept öffnen ↗</a></p>` : ''}
      <div class="btn-row"><a class="btn" href="#/rezept/${esc(r.id)}/bearbeiten">Bearbeiten</a></div>
    </div>`;
}

function viewEdit(id) {
  const r = id ? recipeById(id) : null;
  if (id && !r) return `<a class="back" href="#/rezepte">‹ Rezepte</a><p class="empty">Rezept nicht gefunden.</p>`;
  ui.formDept = {};
  ui.editId = id;
  const d = r || ui.draft;   // ui.draft = Rezept, das per Link geholt wurde
  const tags = new Set([...TAG_SUGGESTIONS, ...allTags()]);
  const on = new Set(d ? d.tags : []);
  const ingText = r
    ? r.ingredients.map(i => i.raw || [i.qty, i.unit, i.name].filter(x => x != null && x !== '').join(' ')).join('\n')
    : d ? d.ingredientsText : '';
  return `
    <a class="back" href="${r ? '#/rezept/' + esc(r.id) : '#/rezepte'}">‹ Abbrechen</a>
    <h2>${r ? 'Rezept bearbeiten' : d ? 'Geholtes Rezept prüfen' : 'Neues Rezept'}</h2>
    ${!r && d ? '<p class="small muted">Bitte kurz kontrollieren, Tags antippen und dann speichern.</p>' : ''}
    <label class="field"><span>Name</span><input type="text" id="f-name" value="${esc(d ? d.name : '')}" placeholder="z. B. Gemüsewähe"></label>
    <div class="row2">
      <label class="field"><span>Portionen (Rezept ist für …)</span><input type="number" id="f-portions" inputmode="decimal" min="1" step="0.5" value="${d ? d.portions : 4}"></label>
      <label class="field"><span>Zeit in Minuten</span><input type="number" id="f-time" inputmode="numeric" min="0" step="5" value="${d && d.time ? d.time : ''}" placeholder="30"></label>
    </div>
    <div class="field"><span class="muted small">Tags (antippen)</span>
      <div class="chips" style="flex-wrap:wrap" id="tag-box">
        ${[...tags].map(t => `<button type="button" class="chip tag-pick ${on.has(t) ? 'on' : ''}" data-action="toggle-tag" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}
      </div>
      <form class="inline-form" data-form="add-tag"><input type="text" name="tag" placeholder="Eigener Tag" autocomplete="off"><button class="btn">+</button></form>
    </div>
    <label class="field" style="margin-top:14px"><span>Zutaten – eine pro Zeile, z. B. «250 g Hörnli»</span>
      <textarea id="f-ings" rows="10" placeholder="250 g Hörnli&#10;2 dl Milch&#10;1 Zwiebel&#10;Salz">${esc(ingText)}</textarea>
    </label>
    <div class="small muted">So wird es erkannt (Abteilung bei Bedarf ändern):</div>
    <div class="preview" id="ing-preview"></div>
    <label class="field" style="margin-top:14px"><span>Zubereitung – ein Schritt pro Zeile</span>
      <textarea id="f-steps" rows="8">${esc(d ? d.steps : '')}</textarea>
    </label>
    <label class="field"><span>Link zum Original (optional)</span><input type="url" id="f-source" value="${esc(d ? d.source : '')}" placeholder="https://www.swissmilk.ch/…"></label>
    <div class="btn-row"><button class="btn primary" data-action="save-recipe">Speichern</button></div>
    ${r ? '<div class="btn-row"><button class="btn danger" data-action="delete-recipe">Rezept löschen</button></div>' : ''}`;
}

function formDeptFor(ing) {
  const k = ingKey(ing.name);
  if (ui.formDept[k]) return ui.formDept[k];
  const old = ui.editId && recipeById(ui.editId);
  const prev = old && old.ingredients.find(i => ingKey(i.name) === k);
  return prev ? prev.dept : guessDept(ing.name);
}

function updatePreview() {
  const ta = $('#f-ings'), box = $('#ing-preview');
  if (!ta || !box) return;
  const ings = ta.value.split('\n').map(parseLine).filter(Boolean);
  box.innerHTML = ings.map(i => `
    <div class="prow">
      <span><b>${esc(fmtRecipe(i.qty, i.unit))}</b> ${esc(i.name)}</span>
      <select data-dept-for="${esc(ingKey(i.name))}" aria-label="Abteilung">
        ${DEPTS.map(d => `<option value="${d.id}" ${formDeptFor(i) === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}
      </select>
    </div>`).join('') || '<p class="small muted">Noch keine Zutaten.</p>';
}

function saveRecipe() {
  const name = $('#f-name').value.trim();
  if (!name) { toast('Bitte einen Namen eingeben'); $('#f-name').focus(); return; }
  const ingredients = $('#f-ings').value.split('\n').map(parseLine).filter(Boolean).map(i => ({ ...i, dept: formDeptFor(i) }));
  const ops = [];
  if (Object.keys(ui.formDept).length) {
    ops.push({ kind: 'upsert', table: 'einstellungen', row: { key: 'abteilungen', value: { ...state.deptOverrides, ...ui.formDept } } });
  }
  const data = {
    name,
    portions: Math.max(0.5, num($('#f-portions').value) || 4),
    time: parseInt($('#f-time').value, 10) || 0,
    tags: $$('.tag-pick.on').map(b => b.dataset.tag),
    ingredients,
    steps: $('#f-steps').value.trim(),
    source: /^https?:\/\//i.test($('#f-source').value.trim()) ? $('#f-source').value.trim() : '',
  };
  const id = ui.editId || uid('r');
  ops.push({ kind: 'upsert', table: 'rezepte', row: { id, data } });
  change(...ops);
  ui.draft = null;
  toast('Gespeichert');
  location.replace('#/rezept/' + id);
}

/* ---------- Rezept per Link holen ---------- */
const HELPER = CONFIG.helperUrl ||
  (CONFIG.supabaseUrl ? CONFIG.supabaseUrl.replace(/\/+$/, '') + '/functions/v1/rezept-holen' : '');

function viewImport() {
  const ready = !!HELPER;
  return `
    <a class="back" href="#/rezepte">‹ Rezepte</a>
    <h2>Rezept per Link holen</h2>
    <p class="small muted">Link von swissmilk.ch, Betty Bossi, Fooby, Migusto, Chefkoch … einfügen. Vor dem Speichern kannst du alles prüfen.</p>
    ${ready ? '' : '<div class="card small"><b>Noch nicht eingerichtet.</b> Der Helfer bei Supabase fehlt noch. Sobald die Adresse eingetragen ist, funktioniert diese Seite.</div>'}
    <form data-form="import">
      <label class="field"><span>Link zum Rezept</span>
        <input type="url" name="url" id="import-url" inputmode="url" placeholder="https://www.swissmilk.ch/…" value="${esc(ui.importUrl || '')}" autocomplete="off" ${ready ? '' : 'disabled'}>
      </label>
      <button class="btn primary block" id="import-btn" ${ready ? '' : 'disabled'}>Rezept holen</button>
    </form>
    <div id="import-status" style="margin-top:12px"></div>
    <div class="card small muted" style="margin-top:16px">
      <b>Noch schneller:</b> Rezept in Chrome öffnen → <b>Teilen</b> → <b>Menüplaner</b> wählen.
    </div>`;
}

function decodeEntities(s) {
  const t = document.createElement('textarea');
  t.innerHTML = s;
  return t.value;
}
function cleanText(s) {
  return decodeEntities(String(s ?? '')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}
// "PT1H30M" -> 90, 55 -> 55
function parseDuration(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return Math.round(v);
  const m = String(v).match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i);
  if (m && (m[1] || m[2] || m[3])) return (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0);
  return parseInt(v, 10) || 0;
}
function parseYield(v) {
  for (const x of [].concat(v ?? [])) {
    const m = String(x).match(/\d+(?:[.,]\d+)?/);
    if (m) return num(m[0]);
  }
  return 0;
}
function flattenSteps(x) {
  if (!x) return [];
  if (typeof x === 'string') return x.replace(/<br\s*\/?>|<\/p>|<\/li>/gi, '\n').split(/\n+/);
  if (Array.isArray(x)) return x.flatMap(flattenSteps);
  if (x.itemListElement) return flattenSteps(x.itemListElement);
  if (x.text) return [x.text];
  if (x.name) return [x.name];
  return [];
}

// Liest Titel, Portionen, Zeit, Zutaten und Zubereitung aus einer Rezeptseite
function parseRecipeHtml(html, url) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = { name: '', portions: 0, time: 0, tags: [], ingredients: [], steps: '', source: url };

  // 1. Strukturierte Rezeptdaten (Standard auf den meisten Rezeptseiten)
  const nodes = [];
  const walk = o => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach(walk); return; }
    nodes.push(o);
    if (o['@graph']) walk(o['@graph']);
  };
  $$('script[type="application/ld+json"]', doc).forEach(s => { try { walk(JSON.parse(s.textContent)); } catch (e) { /* ignorieren */ } });
  const isType = (o, t) => [].concat(o['@type'] || []).includes(t);
  const src = nodes.find(o => isType(o, 'Recipe')) || nodes.find(o => isType(o, 'HowTo'));
  if (src) {
    out.name = cleanText(src.name);
    out.time = parseDuration(src.totalTime) || parseDuration(src.prepTime) + parseDuration(src.cookTime);
    out.portions = parseYield(src.recipeYield || src.yield);
    out.ingredients = [].concat(src.recipeIngredient || src.ingredients || []).map(cleanText).filter(Boolean);
    out.steps = flattenSteps(src.recipeInstructions || src.step).map(cleanText).filter(Boolean).join('\n');
  }

  // 2. swissmilk.ch: Zutaten stehen in einer Tabelle
  if (!out.ingredients.length) {
    $$('table.IngredientsCalculator--groups tr', doc).forEach(tr => {
      const a = tr.querySelector('.Ingredient--amount'), t = tr.querySelector('.Ingredient--text');
      if (a && t) out.ingredients.push(cleanText(a.textContent + ' ' + t.textContent));
    });
    const p = doc.querySelector('.IngredientsCalculator--inlineedit');
    if (p && num(p.textContent)) out.portions = num(p.textContent);
  }

  // 3. Ältere Seiten mit Markierungen im Text
  if (!out.ingredients.length) {
    $$('[itemprop="recipeIngredient"], [itemprop="ingredients"]', doc).forEach(e => out.ingredients.push(cleanText(e.textContent)));
  }
  if (!out.steps) {
    out.steps = $$('[itemprop="recipeInstructions"]', doc).map(e => cleanText(e.textContent)).filter(Boolean).join('\n');
  }
  if (!out.name) {
    const og = doc.querySelector('meta[property="og:title"]');
    out.name = cleanText(og ? og.content : (doc.querySelector('h1') || {}).textContent || doc.title)
      .replace(/\s+[|–—-]\s+[^|–—-]*$/, '');
  }

  out.portions = out.portions || 4;
  out.ingredientsText = out.ingredients.join('\n');
  return out;
}

async function importRecipe(input) {
  const m = String(input).match(/https?:\/\/[^\s"'<>]+/);
  const status = $('#import-status');
  if (!m) { toast('Das ist kein gültiger Link'); return; }
  const url = m[0];
  ui.importUrl = url;

  const existing = state.recipes.find(r => r.source && r.source.split('?')[0] === url.split('?')[0]);
  if (existing && status) {
    status.innerHTML = `<div class="card small">Dieses Rezept hast du schon: <a href="#/rezept/${esc(existing.id)}">${esc(existing.name)}</a>. Es wird trotzdem nochmals geholt.</div>`;
  }
  const btn = $('#import-btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Wird geholt …'; }

  try {
    const res = await fetch(HELPER + '?url=' + encodeURIComponent(url));
    const text = await res.text();
    if (!res.ok) {
      let msg = '';
      try { msg = JSON.parse(text).error; } catch (e) { /* kein JSON */ }
      throw new Error(msg || 'Die Seite konnte nicht geholt werden.');
    }
    const draft = parseRecipeHtml(text, url);
    if (!draft.ingredients.length && !draft.steps) throw new Error('Auf dieser Seite wurde kein Rezept gefunden.');
    ui.draft = draft;
    ui.importUrl = '';
    location.hash = '#/rezept/neu';
    toast(draft.ingredients.length ? 'Rezept geholt – bitte prüfen' : 'Keine Zutaten gefunden – bitte ergänzen');
  } catch (e) {
    const msg = e instanceof TypeError ? 'Keine Verbindung. Bist du online?' : e.message;
    if ($('#import-status')) $('#import-status').innerHTML = `<div class="card small" style="color:#b3261e">${esc(msg)}</div>`;
    else toast(msg);
    const b = $('#import-btn');
    if (b) { b.disabled = false; b.textContent = 'Rezept holen'; }
  }
}

/* ---------- Einkaufsliste ---------- */
function viewShop() {
  const key = weekKey(ui.weekOffset);
  const trip = ui.trip;
  const st = state.shop[key + '|' + trip] || { checked: {}, extra: [] };
  const { items, meals } = shoppingItems(key, trip);

  const all = [
    ...items.map(it => ({ kind: 'calc', id: it.key, dept: it.dept, done: !!st.checked[it.key], label: it.amount ? `<b>${esc(it.amount)}</b> ${esc(it.name)}` : esc(it.name), sub: [...it.recipes].join(', ') })),
    ...st.extra.map(x => ({ kind: 'extra', id: x.id, dept: x.dept, done: !!x.done, label: esc(x.text), sub: 'von Hand' })),
  ];
  const doneCount = all.filter(x => x.done).length;

  const row = x => `
    <div class="item ${x.done ? 'done' : ''}" role="button" tabindex="0" data-action="${x.kind === 'calc' ? 'toggle-item' : 'toggle-extra'}" data-id="${esc(x.id)}">
      <span class="box"></span>
      <span class="txt"><span>${x.label}</span><small>${esc(x.sub)}</small></span>
      ${x.kind === 'extra' ? `<button class="del" data-action="del-extra" data-id="${esc(x.id)}" aria-label="Entfernen">×</button>` : ''}
    </div>`;

  let html = weekNav() + `
    <div class="seg">
      ${Object.entries(TRIPS).map(([t, v]) => `<button class="${t === trip ? 'on' : ''}" data-action="trip" data-trip="${t}">${v.label}<small>für ${v.range}</small></button>`).join('')}
    </div>
    <form class="inline-form" data-form="add-extra">
      <input type="text" name="text" placeholder="Etwas hinzufügen, z. B. Joghurt" autocomplete="off">
      <button class="btn primary" aria-label="Hinzufügen">+</button>
    </form>`;

  if (!all.length) {
    return html + `<p class="empty">Für ${TRIPS[trip].range} ist noch nichts geplant.<br><a href="#/woche">Zum Wochenplan</a></p>`;
  }

  html += `<p class="summary" style="margin-top:12px">${meals} Mahlzeiten · ${doneCount} von ${all.length} erledigt</p>
    <div class="progress"><div style="width:${Math.round(doneCount / all.length * 100)}%"></div></div>`;

  for (const d of DEPTS) {
    const open = all.filter(x => !x.done && x.dept === d.id);
    if (!open.length) continue;
    html += `<div class="dept-title">${esc(d.name)}</div>`;
    if (d.id === 'basis') html += `<div class="dept-hint">Haben wir meistens – kurz nachschauen.</div>`;
    html += open.map(row).join('');
  }
  const done = all.filter(x => x.done);
  if (done.length) {
    html += `<div class="dept-title">Erledigt (${done.length})</div>${done.map(row).join('')}
      <div class="btn-row"><button class="btn" data-action="uncheck-all">Alle Häkchen entfernen</button></div>`;
  }
  return html;
}

/* ---------- Einstellungen ---------- */
function viewSettings() {
  const { adults, kids } = state.settings;
  const stepper = (k, v) => `
    <div class="stepper">
      <button data-action="setting" data-key="${k}" data-delta="-1" aria-label="weniger">−</button>
      <span class="val">${v}</span>
      <button data-action="setting" data-key="${k}" data-delta="1" aria-label="mehr">+</button>
    </div>`;
  return `
    <div class="card">
      <h3 style="margin-top:0">Unser Haushalt</h3>
      <div class="row2" style="align-items:center"><span>Erwachsene</span>${stepper('adults', adults)}</div>
      <div class="row2" style="align-items:center;margin-top:8px"><span>Kinder (½ Portion)</span>${stepper('kids', kids)}</div>
      <p class="small muted">Standard pro Mahlzeit: <b>${fmtNum(adults + kids * 0.5)} Portionen</b>. Für einzelne Mahlzeiten (z. B. mit Besuch) kannst du die Portionen im Wochenplan anpassen.</p>
    </div>
    ${Sync.active ? `
    <div class="card">
      <h3 style="margin-top:0">Gemeinsam</h3>
      <p class="small">Angemeldet als <b>${esc(Sync.user.email)}</b></p>
      <p class="small muted">${!Sync.online ? 'Gerade offline – Änderungen werden übertragen, sobald wieder Internet da ist.'
        : Sync.queue.length ? 'Änderungen werden übertragen …' : 'Alles ist gespeichert und mit dem anderen Handy geteilt.'}</p>
      <div class="btn-row"><button class="btn" data-action="sync-now">Jetzt abgleichen</button></div>
      <div class="btn-row"><button class="btn danger" data-action="logout">Abmelden</button></div>
    </div>` : ''}
    <div class="card">
      <h3 style="margin-top:0">Sicherung</h3>
      <p class="small muted">${Sync.active ? 'Eine Sicherung als Datei ist trotzdem eine gute Idee.' : 'Die Daten sind im Moment nur auf diesem Handy gespeichert. Mach ab und zu eine Sicherung.'}</p>
      <div class="btn-row"><button class="btn" data-action="export">Sicherung herunterladen</button></div>
      <div class="btn-row"><button class="btn" data-action="import">Sicherung wiederherstellen</button></div>
      <input type="file" id="import-file" accept="application/json,.json" hidden>
    </div>
    <p class="small muted" style="text-align:center">Menüplaner · Version 3 (gemeinsam) · ohne Werbung und Tracking</p>`;
}

/* ---------- Anmelden ---------- */
function viewLogin() {
  return `
    <div style="max-width:420px;margin:24px auto 0">
      <h2>Willkommen 👋</h2>
      <p class="muted">Bitte melde dich an. Danach bleibst du auf diesem Handy angemeldet.</p>
      <form data-form="login">
        <label class="field"><span>E-Mail</span><input type="email" name="email" autocomplete="username" required></label>
        <label class="field"><span>Passwort</span><input type="password" name="password" autocomplete="current-password" required></label>
        <button class="btn primary block" id="login-btn">Anmelden</button>
      </form>
      <div id="login-status" style="margin-top:12px"></div>
    </div>`;
}

async function doLogin(form) {
  const email = form.email.value.trim();
  const password = form.password.value;
  const btn = $('#login-btn'), status = $('#login-status');
  btn.disabled = true; btn.textContent = 'Wird angemeldet …';
  try {
    await Sync.login(email, password);
    toast('Angemeldet');
    location.replace('#/woche');
    render();
  } catch (e) {
    const msg = /invalid login/i.test(e.message || '') ? 'E-Mail oder Passwort stimmt nicht.'
      : e instanceof TypeError || /fetch/i.test(e.message || '') ? 'Keine Verbindung. Bist du online?'
      : 'Anmelden hat nicht geklappt: ' + e.message;
    status.innerHTML = `<div class="card small" style="color:#b3261e">${esc(msg)}</div>`;
    btn.disabled = false; btn.textContent = 'Anmelden';
  }
}

/* =========================================================
   Aktionen
   ========================================================= */
function closeSheet() {
  // Zurück, wenn wir vom Wochenplan kamen – sonst einfach ersetzen
  if (ui.hist.length >= 2 && ui.hist[ui.hist.length - 2] === '#/woche') history.back();
  else location.replace('#/woche');
}

function setSlot(entry) {
  change({ kind: 'upsert', table: 'plan', row: { woche: weekKey(ui.weekOffset), slot: route()[1], data: entry || { type: 'leer' } } });
}
const extraOp = (x, liste) => ({ kind: 'upsert', table: 'einkauf_extra', row: { id: x.id, liste, data: { text: x.text, dept: x.dept, done: !!x.done } } });

const actions = {
  'week'(el) { ui.weekOffset += Number(el.dataset.delta); render(); },
  'week-today'() { ui.weekOffset = 0; render(); },
  'close-sheet': closeSheet,
  'pick-recipe'(el) { setSlot({ type: 'recipe', recipeId: el.dataset.id }); closeSheet(); },
  'pick-reste'(el) { setSlot({ type: 'reste', from: el.dataset.from }); closeSheet(); },
  'clear-slot'() { setSlot(null); closeSheet(); },
  'portions'(el) {
    const slot = slotById(route()[1]);
    const e = getWeek(weekKey(ui.weekOffset)).slots[slot.id];
    if (!e) return;
    setSlot({ ...e, portions: Math.max(0.5, portionsOf(e, slot) + Number(el.dataset.delta)) });
    render();
  },
  'tag-filter'(el) { ui.tagFilter = ui.tagFilter === el.dataset.tag ? '' : el.dataset.tag; render(); },
  'detail-portions'(el) {
    const r = recipeById(el.dataset.id);
    const cur = ui.detailPortions[r.id] ?? r.portions;
    ui.detailPortions[r.id] = Math.max(0.5, cur + Number(el.dataset.delta));
    render();
  },
  'toggle-tag'(el) { el.classList.toggle('on'); },
  'save-recipe': saveRecipe,
  'delete-recipe'() {
    const r = recipeById(ui.editId);
    if (!r || !confirm(`«${r.name}» wirklich löschen?`)) return;
    change({ kind: 'delete', table: 'rezepte', row: { id: r.id } });
    toast('Rezept gelöscht');
    location.replace('#/rezepte');
  },
  'trip'(el) { ui.trip = el.dataset.trip; render(); },
  'toggle-item'(el) {
    const liste = listKey(), item = el.dataset.id;
    const isChecked = !!currentList().checked[item];
    change({ kind: isChecked ? 'delete' : 'upsert', table: 'einkauf_haken', row: { liste, item } });
    render();
  },
  'toggle-extra'(el) {
    const x = currentList().extra.find(i => i.id === el.dataset.id);
    if (x) { change(extraOp({ ...x, done: !x.done }, listKey())); render(); }
  },
  'del-extra'(el) {
    change({ kind: 'delete', table: 'einkauf_extra', row: { id: el.dataset.id } });
    render();
  },
  'uncheck-all'() {
    const liste = listKey();
    change(
      { kind: 'delete', table: 'einkauf_haken', row: { liste } },
      ...currentList().extra.filter(x => x.done).map(x => extraOp({ ...x, done: false }, liste))
    );
    render();
  },
  'setting'(el) {
    const k = el.dataset.key;
    const min = k === 'adults' ? 1 : 0;
    const value = { ...state.settings, [k]: Math.max(min, Math.min(10, state.settings[k] + Number(el.dataset.delta))) };
    change({ kind: 'upsert', table: 'einstellungen', row: { key: 'haushalt', value } });
    render();
  },
  'sync-now'() { Sync.refresh(); toast('Wird abgeglichen …'); setTimeout(render, 1500); },
  'logout'() { Sync.logout(); },
  'export'() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `menuplaner-sicherung-${isoDate(new Date())}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  'import'() { $('#import-file').click(); },
};

document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  const fn = actions[el.dataset.action];
  if (!fn) return;
  ev.preventDefault();
  fn(el);
});

document.addEventListener('keydown', ev => {
  if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches('.item[role=button]')) {
    ev.preventDefault();
    ev.target.click();
  }
});

document.addEventListener('submit', ev => {
  const form = ev.target;
  ev.preventDefault();
  if (form.dataset.form === 'login') { doLogin(form); return; }
  const input = form.querySelector('input');
  const text = input.value.trim();
  if (!text) return;
  if (form.dataset.form === 'import') {
    importRecipe(text);
  } else if (form.dataset.form === 'slot-text') {
    setSlot({ type: 'text', text });
    closeSheet();
  } else if (form.dataset.form === 'add-extra') {
    const p = parseLine(text);
    change(extraOp({ id: uid('x'), text, dept: guessDept(p ? p.name : text), done: false }, listKey()));
    render();
    $('form[data-form="add-extra"] input').focus();
  } else if (form.dataset.form === 'add-tag') {
    const exists = $$('.tag-pick').find(b => b.dataset.tag.toLowerCase() === text.toLowerCase());
    if (exists) exists.classList.add('on');
    else {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'chip tag-pick on';
      b.dataset.action = 'toggle-tag'; b.dataset.tag = text; b.textContent = text;
      $('#tag-box').appendChild(b);
    }
    input.value = '';
  }
});

document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.id === 'recipe-search') { ui.search = t.value; applyRecipeFilter(); }
  else if (t.id === 'f-ings') updatePreview();
  else if (t.id === 'sheet-search') {
    const q = t.value.trim().toLowerCase();
    $$('.pick-list .pick').forEach(b => { b.hidden = q && !b.dataset.name.includes(q); });
  }
});

document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.dataset.deptFor) ui.formDept[t.dataset.deptFor] = t.value;
  else if (t.id === 'import-file' && t.files[0]) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!Array.isArray(data.recipes)) throw new Error('kein Menüplaner');
        const where = Sync.active ? 'Sie wird in die gemeinsame Sammlung übernommen (bestehende Einträge werden überschrieben).' : 'Die aktuellen Daten auf diesem Handy werden ersetzt.';
        if (!confirm(`Sicherung mit ${data.recipes.length} Rezepten laden? ${where}`)) return;
        state = migrate(Object.assign(emptyState(), { version: 1 }, data));
        save();
        if (Sync.active) Sync.uploadAll();
        toast('Sicherung geladen'); render();
      } catch (e) { toast('Diese Datei ist keine gültige Sicherung'); }
    };
    reader.readAsText(t.files[0]);
    t.value = '';
  }
});

// Neu zeichnen, was während des Tippens vom anderen Handy hereinkam
document.addEventListener('focusout', () => {
  setTimeout(() => {
    const a = document.activeElement;
    if (ui.renderPending && !(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) { ui.renderPending = false; render(); }
  }, 300);
});

window.addEventListener('hashchange', () => {
  const h = location.hash || '#/woche';
  if (ui.hist.length >= 2 && ui.hist[ui.hist.length - 2] === h) ui.hist.pop(); else ui.hist.push(h);
  const scrollKeep = h.startsWith('#/woche') || h.startsWith('#/einkauf');
  render();
  if (!scrollKeep) window.scrollTo(0, 0);
});

/* =========================================================
   Start
   ========================================================= */
if (!localStorage.getItem(STORE_KEY)) save();

// Wurde ein Link über «Teilen» an die App geschickt?
const shareParams = new URLSearchParams(location.search);
const sharedLink = ['url', 'text', 'title'].map(k => shareParams.get(k) || '').join(' ').match(/https?:\/\/[^\s"'<>]+/);
if (location.search) history.replaceState(null, '', location.pathname + (sharedLink ? '#/rezept/import' : location.hash));
if (sharedLink) ui.importUrl = sharedLink[0];

ui.hist.push(location.hash || '#/woche');
Sync.init()
  .catch(e => console.warn('Supabase nicht erreichbar', e))
  .finally(() => {
    render();
    if (sharedLink && HELPER && !Sync.needsLogin()) importRecipe(sharedLink[0]);
  });

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
