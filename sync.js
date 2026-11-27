'use strict';

/* =========================================================
   Gemeinsame Daten über Supabase
   - Jede Änderung wird sofort auf dem Handy gespeichert und in eine
     Warteschlange gelegt. Sobald Internet da ist, geht sie an Supabase.
   - Änderungen vom anderen Handy kommen in Echtzeit herein.
   ========================================================= */

const TABLES = ['rezepte', 'plan', 'einkauf_haken', 'einkauf_extra', 'einstellungen'];
const OUTBOX_KEY = 'menuplaner-outbox';
const DEVICE_KEY = 'menuplaner-sync-user';
const BEFORE_SYNC_KEY = 'menuplaner-vor-sync';

function shopOf(st, liste) {
  if (!st.shop[liste]) st.shop[liste] = { checked: {}, extra: [] };
  return st.shop[liste];
}
function recipeData(r) {
  const { id, ...data } = r;
  return data;
}

// Eine Zeile aus der Datenbank in den lokalen Zustand übernehmen
function applyRow(st, table, row) {
  if (table === 'rezepte') {
    const r = { ...row.data, id: row.id };
    const i = st.recipes.findIndex(x => x.id === row.id);
    if (i >= 0) st.recipes[i] = r; else st.recipes.push(r);
  } else if (table === 'plan') {
    if (!st.weeks[row.woche]) st.weeks[row.woche] = { slots: {} };
    st.weeks[row.woche].slots[row.slot] = row.data;
  } else if (table === 'einkauf_haken') {
    shopOf(st, row.liste).checked[row.item] = true;
  } else if (table === 'einkauf_extra') {
    const l = shopOf(st, row.liste);
    const x = { ...row.data, id: row.id };
    const i = l.extra.findIndex(e => e.id === row.id);
    if (i >= 0) l.extra[i] = x; else l.extra.push(x);
  } else if (table === 'einstellungen') {
    if (row.key === 'haushalt') st.settings = { ...st.settings, ...row.value };
    if (row.key === 'abteilungen') st.deptOverrides = { ...row.value };
  }
}

// Eine gelöschte Zeile aus dem lokalen Zustand entfernen
function removeRow(st, table, row) {
  if (table === 'rezepte') {
    st.recipes = st.recipes.filter(x => x.id !== row.id);
  } else if (table === 'plan') {
    if (st.weeks[row.woche]) delete st.weeks[row.woche].slots[row.slot];
  } else if (table === 'einkauf_haken') {
    if (!st.shop[row.liste]) return;
    if (row.item) delete st.shop[row.liste].checked[row.item];
    else st.shop[row.liste].checked = {};       // alle Häkchen einer Liste
  } else if (table === 'einkauf_extra') {
    Object.values(st.shop).forEach(l => { l.extra = l.extra.filter(e => e.id !== row.id); });
  }
}

function applyOp(st, op) {
  if (op.kind === 'upsert') applyRow(st, op.table, op.row);
  else removeRow(st, op.table, op.row);
}

// Alle Daten eines Handys als Änderungen (für die erste Übernahme)
function stateToOps(st, { onlyRecipeIds, skipPlan } = {}) {
  const ops = [];
  st.recipes
    .filter(r => !onlyRecipeIds || onlyRecipeIds.has(r.id))
    .forEach(r => ops.push({ kind: 'upsert', table: 'rezepte', row: { id: r.id, data: recipeData(r) } }));
  for (const [woche, w] of Object.entries(st.weeks)) {
    for (const [slot, data] of Object.entries(w.slots || {})) {
      if (skipPlan && skipPlan(woche, slot)) continue;
      ops.push({ kind: 'upsert', table: 'plan', row: { woche, slot, data } });
    }
  }
  if (!onlyRecipeIds) {
    for (const [liste, l] of Object.entries(st.shop)) {
      Object.keys(l.checked || {}).forEach(item => ops.push({ kind: 'upsert', table: 'einkauf_haken', row: { liste, item } }));
      (l.extra || []).forEach(x => ops.push({ kind: 'upsert', table: 'einkauf_extra', row: { id: x.id, liste, data: recipeData(x) } }));
    }
    ops.push({ kind: 'upsert', table: 'einstellungen', row: { key: 'haushalt', value: st.settings } });
    ops.push({ kind: 'upsert', table: 'einstellungen', row: { key: 'abteilungen', value: st.deptOverrides || {} } });
  }
  return ops;
}

const Sync = {
  client: null,
  user: null,
  queue: [],
  online: true,
  flushing: false,
  channel: null,
  needsPull: false,

  get enabled() { return !!(CONFIG.supabaseUrl && CONFIG.supabaseKey && window.supabase); },
  get active() { return this.enabled && !!this.user; },
  needsLogin() { return this.enabled && !this.user; },

  async init() {
    if (!this.enabled) return;
    try { this.queue = JSON.parse(localStorage.getItem(OUTBOX_KEY)) || []; } catch (e) { this.queue = []; }
    this.client = supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'menuplaner-login' },
    });
    const { data } = await this.client.auth.getSession();
    this.user = data.session ? data.session.user : null;
    this.client.auth.onAuthStateChange((event, session) => {
      this.user = session ? session.user : null;
      if (event === 'SIGNED_OUT') render();
    });
    window.addEventListener('online', () => this.refresh());
    window.addEventListener('offline', () => this.setOnline(false));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.refresh(); });
    if (this.user) this.start();
  },

  async login(email, password) {
    const { data, error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    this.user = data.user;
    await this.start();
  },

  async logout() {
    if (!confirm('Abmelden? Danach musst du dich auf diesem Handy neu anmelden.')) return;
    if (this.channel) this.client.removeChannel(this.channel);
    this.channel = null;
    await this.client.auth.signOut();
    this.user = null;
    localStorage.removeItem(DEVICE_KEY);
    render();
  },

  async start() {
    this.subscribe();
    await this.pull();
    this.flush();
  },

  refresh() {
    if (!this.active) return;
    this.pull().then(() => this.flush());
  },

  subscribe() {
    if (this.channel) this.client.removeChannel(this.channel);
    const ch = this.client.channel('menuplaner-familie');
    TABLES.forEach(t => ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, p => this.onRemote(t, p)));
    ch.subscribe(status => {
      if (status === 'SUBSCRIBED') {
        if (this.needsPull) { this.needsPull = false; this.refresh(); }
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        this.needsPull = true;
      }
    });
    this.channel = ch;
  },

  onRemote(table, payload) {
    if (payload.eventType === 'DELETE') removeRow(state, table, payload.old);
    else applyRow(state, table, payload.new);
    // Eigene, noch nicht gesendete Änderungen gewinnen
    this.queue.forEach(op => applyOp(state, op));
    save();
    requestRender();
  },

  async fetchAll(table) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await this.client.from(table).select('*').range(from, from + 999);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) return rows;
    }
  },

  // Alles vom Server holen und den lokalen Stand ersetzen
  async pull() {
    try {
      const results = await Promise.all(TABLES.map(t => this.fetchAll(t)));
      const fresh = emptyState();
      TABLES.forEach((t, i) => results[i].forEach(row => applyRow(fresh, t, row)));
      if (localStorage.getItem(DEVICE_KEY) !== this.user.id) {
        this.takeOverLocal(fresh, !results[0].length && !results[1].length);
      }
      this.queue.forEach(op => applyOp(fresh, op));
      state = fresh;
      save();
      this.setOnline(true);
      requestRender();
    } catch (e) {
      console.warn('Abgleich nicht möglich', e);
      this.setOnline(false);
    }
  },

  // Erstes Anmelden auf diesem Handy: bisherige Daten übernehmen
  takeOverLocal(fresh, serverEmpty) {
    const local = state;
    try { localStorage.setItem(BEFORE_SYNC_KEY, JSON.stringify(local)); } catch (e) { /* egal */ }
    let ops = [];
    if (serverEmpty) {
      ops = stateToOps(local);
    } else {
      const serverIds = new Set(fresh.recipes.map(r => r.id));
      const newIds = new Set(local.recipes.filter(r => !serverIds.has(r.id)).map(r => r.id));
      if (newIds.size && confirm(`Auf diesem Handy gibt es ${newIds.size} Rezept(e), die noch nicht in der gemeinsamen Sammlung sind. Hinzufügen?`)) {
        ops = stateToOps(local, { onlyRecipeIds: newIds, skipPlan: () => true });
      }
    }
    ops.forEach(op => this.queue.push(op));
    this.saveQueue();
    localStorage.setItem(DEVICE_KEY, this.user.id);
  },

  // Eine Änderung senden (oder für später aufheben)
  push(op) {
    this.queue.push(op);
    this.saveQueue();
    this.flush();
  },

  async flush() {
    if (this.flushing || !this.active) return;
    this.flushing = true;
    try {
      while (this.queue.length) {
        const op = this.queue[0];
        const q = this.client.from(op.table);
        const { error } = op.kind === 'upsert' ? await q.upsert(op.row) : await q.delete().match(op.row);
        if (error) {
          if (!error.code) throw error;   // kein Internet: später nochmals versuchen
          console.warn('Vom Server abgelehnt', op, error);
          toast('Eine Änderung wurde vom Server abgelehnt');
        }
        this.queue.shift();
        this.saveQueue();
      }
      this.setOnline(true);
    } catch (e) {
      this.setOnline(false);
      clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => this.flush(), 20000);
    } finally {
      this.flushing = false;
      updateSyncBadge();
    }
  },

  uploadAll() {
    stateToOps(state).forEach(op => this.queue.push(op));
    this.saveQueue();
    this.flush();
  },

  saveQueue() {
    try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(this.queue)); } catch (e) { /* voll */ }
    updateSyncBadge();
  },

  setOnline(v) {
    this.online = v;
    updateSyncBadge();
  },
};

// Kleine Anzeige oben: offline / wird gespeichert
function updateSyncBadge() {
  const el = document.getElementById('sync-badge');
  if (!el) return;
  let text = '';
  if (Sync.active) {
    if (!Sync.online) text = Sync.queue.length ? `offline · ${Sync.queue.length} warten` : 'offline';
    else if (Sync.queue.length) text = 'speichert …';
  }
  el.textContent = text;
  el.hidden = !text;
}
