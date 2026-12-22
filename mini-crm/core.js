'use strict';
/**
 * Polkrys CRM v2 – firmowa baza klientów
 *  - role (admin, handlowiec, BOK) + indywidualne uprawnienia użytkownika do każdej sekcji, kolumn i funkcji
 *  - klienci + potencjalni klienci, grupy (flagi), opiekun i opiekun BOK, dane kontaktowe, własne kolumny
 *  - notatki z autorem (BOK), zadania z terminem i przypomnieniem, reklamacje, pliki z kontrolą dostępu
 *  - Pulpit (terminy w kategoriach), kalendarz, powiadomienia o zaległościach i poranne podsumowanie
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');

// role wbudowane; administrator może zmieniać ich nazwy i dodawać własne (np. „Prezes”, „Kierownik”)
const BUILTIN_ROLES = [
  { key: 'admin', name: 'Administrator', builtin: true },
  { key: 'sales', name: 'Handlowiec', builtin: true, base: 'sales' },
  { key: 'bok', name: 'BOK', builtin: true, base: 'bok' },
  { key: 'boss', name: 'Prezes', builtin: true, base: 'boss' },
];
const SECTION_TYPES = ['dashboard', 'team', 'clients', 'leads', 'clientlist', 'offers', 'calendar', 'tasks', 'projects', 'board', 'pubboard', 'routes', 'complaints', 'files', 'chat'];
const FULL_BY_DEFAULT = ['dashboard', 'chat', 'board', 'pubboard', 'projects', 'routes', 'offers'];
const FEATURES = ['export', 'deleteClients', 'changeOwner', 'import', 'addNotes', 'calculator'];
const DEFAULT_SECTIONS = [
  { id: 'dashboard', type: 'dashboard', name: 'Pulpit', icon: '▦' },
  { id: 'team', type: 'team', name: 'Zespół', icon: '👥' },
  { id: 'clients', type: 'clients', name: 'Klienci', icon: '☰' },
  { id: 'leads', type: 'leads', name: 'Potencjalni klienci', icon: '◎' },
  { id: 'de', type: 'clientlist', name: 'Klienci – Niemcy', icon: '🇩🇪', filter: { country: 'DE' } },
  { id: 'offers', type: 'offers', name: 'Oferty', icon: '📄' },
  { id: 'calendar', type: 'calendar', name: 'Kalendarz', icon: '▤' },
  { id: 'tasks', type: 'tasks', name: 'Zadania', icon: '✓' },
  { id: 'projects', type: 'projects', name: 'Projekty', icon: '🚩' },
  { id: 'pubboard', type: 'pubboard', name: 'Tablica ogólna', icon: '📌' },
  { id: 'myboard', type: 'board', name: 'Moja tablica', icon: '▥' },
  { id: 'routes', type: 'routes', name: 'Trasy', icon: '🚗' },
  { id: 'complaints', type: 'complaints', name: 'Reklamacje', icon: '⚑' },
  { id: 'files', type: 'files', name: 'Pliki', icon: '▣' },
  { id: 'chat', type: 'chat', name: 'Czat', icon: '✉' },
];
const DEFAULT_GROUPS = [
  { key: 'important', name: 'Ważni', color: 'red' },
  { key: 'new', name: 'Nowi', color: 'blue' },
  { key: 'regular', name: 'Stali', color: 'green' },
  { key: 'minor', name: 'Mniej ważni', color: 'grey' },
];
const BUILTIN_COLUMNS = [
  { key: 'group', name: 'Grupa', builtin: true },
  { key: 'city', name: 'Miasto', builtin: true },
  { key: 'voivodeship', name: 'Woj.', builtin: true },
  { key: 'country', name: 'Kraj', builtin: true },
  { key: 'owner', name: 'Opiekun', builtin: true },
  { key: 'bok', name: 'Opiekun BOK', builtin: true },
  { key: 'overdue', name: 'Zaległe', builtin: true },
  { key: 'tasks', name: 'Zadania', builtin: true },
  { key: 'next', name: 'Najbliższy termin', builtin: true },
  { key: 'lastnote', name: 'Ostatnia notatka', builtin: true },
  { key: 'status', name: 'Status', builtin: true, hidden: true },
  { key: 'phone', name: 'Telefon', builtin: true, hidden: true },
];
const LEVEL = { none: 0, view: 1, full: 2 };
function defaultPerms() {
  const all = (lvl) => Object.fromEntries(DEFAULT_SECTIONS.map((s) => [s.id, lvl]));
  return {
    sales: { clientsScope: 'own', sections: { ...all('full'), complaints: 'view', team: 'none' }, columns: {}, notes: { main: 'full', bok: 'full' }, features: { export: true, deleteClients: false, changeOwner: false, import: true, addNotes: true } },
    bok: { clientsScope: 'own', sections: { ...all('full'), leads: 'view', de: 'view', team: 'none' }, columns: {}, notes: { main: 'full', bok: 'full' }, features: { export: false, deleteClients: false, changeOwner: true, import: true, addNotes: true } },
    // Prezes: widzi wszystko (klientów, spotkania i kalendarze wszystkich), sam niczego nie psuje – podgląd
    boss: { clientsScope: 'all', sections: { ...all('view'), dashboard: 'full', team: 'full', chat: 'full', pubboard: 'full', myboard: 'full', board: 'full' }, columns: {}, notes: { main: 'full', bok: 'full' }, features: { export: true, deleteClients: false, changeOwner: false, import: false, addNotes: true } },
  };
}
/** Landy (Niemcy, Austria): [nazwa niemiecka, polska] – w bazie zapisujemy nazwę niemiecką w polu województwa */
const { LANDS } = require('./lands');
const VOIVODESHIPS = ['dolnośląskie', 'kujawsko-pomorskie', 'lubelskie', 'lubuskie', 'łódzkie', 'małopolskie', 'mazowieckie', 'opolskie',
  'podkarpackie', 'podlaskie', 'pomorskie', 'śląskie', 'świętokrzyskie', 'warmińsko-mazurskie', 'wielkopolskie', 'zachodniopomorskie'];

module.exports = function core({ app, db, auth, wrap, HttpError, now, notifyUser, UPLOAD_DIR, MAX_UPLOAD_MB }) {
  const str = (v, max = 500) => (typeof v === 'string' ? v.slice(0, max) : '');
  const num = (v) => (v === null || v === '' || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : null);

  /* ======================= Migracje ======================= */
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS client_colors (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, color TEXT NOT NULL, PRIMARY KEY (user_id, client_id));
    CREATE TABLE IF NOT EXISTS client_notes (
      id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      author_id INTEGER REFERENCES users(id) ON DELETE SET NULL, body TEXT NOT NULL,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_notes_client ON client_notes(client_id, id);
    CREATE TABLE IF NOT EXISTS complaints (
      id INTEGER PRIMARY KEY, number TEXT NOT NULL, client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      occurred_at INTEGER, description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'new',
      assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL, created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS complaint_files (
      id INTEGER PRIMARY KEY, complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
      filename TEXT NOT NULL, stored_name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS files (
      id INTEGER PRIMARY KEY, filename TEXT NOT NULL, stored_name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL, client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      description TEXT NOT NULL DEFAULT '', visibility TEXT NOT NULL DEFAULT 'me', created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS file_access (
      file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE, user_id INTEGER, role TEXT);
    CREATE INDEX IF NOT EXISTS idx_file_access ON file_access(file_id);
    CREATE TABLE IF NOT EXISTS file_inbox (
      file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, shared_by INTEGER,
      shared_at INTEGER NOT NULL, seen_at INTEGER, hidden INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (file_id, user_id));
  `);
  const addCol = (table, name, def) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
  };
  addCol('users', 'role', "TEXT NOT NULL DEFAULT ''");
  addCol('files', 'origin', "TEXT NOT NULL DEFAULT ''"); // np. „od Dawid Nowak” – kopia pliku udostępnionego
  addCol('users', 'perms', 'TEXT');
  addCol('users', 'status', "TEXT NOT NULL DEFAULT 'active'"); // active | pending (czeka na zatwierdzenie)
  addCol('users', 'email', "TEXT NOT NULL DEFAULT ''"); // indywidualne uprawnienia (JSON) – nadpisują ustawienia roli
  db.exec("UPDATE users SET role = CASE WHEN is_admin=1 THEN 'admin' ELSE 'sales' END WHERE role=''");
  addCol('client_notes', 'kind', "TEXT NOT NULL DEFAULT 'main'"); // main | bok
  addCol('client_notes', 'route_id', 'INTEGER');
  for (const [n, d] of [['lat', 'REAL'], ['lng', 'REAL'], ['geo_q', "TEXT NOT NULL DEFAULT ''"], ['geo_manual', 'INTEGER NOT NULL DEFAULT 0']]) addCol('clients', n, d);
  for (const [n, d] of [['stage', "TEXT NOT NULL DEFAULT 'client'"], ['group_key', "TEXT NOT NULL DEFAULT ''"], ['bok_id', 'INTEGER'],
    ['city', "TEXT NOT NULL DEFAULT ''"], ['voivodeship', "TEXT NOT NULL DEFAULT ''"], ['country', "TEXT NOT NULL DEFAULT 'PL'"],
    ['postal', "TEXT NOT NULL DEFAULT ''"], ['website', "TEXT NOT NULL DEFAULT ''"], ['contacts', "TEXT NOT NULL DEFAULT '[]'"],
    ['custom', "TEXT NOT NULL DEFAULT '{}'"], ['phone_cc', "TEXT NOT NULL DEFAULT '+48'"], ['category', "TEXT NOT NULL DEFAULT ''"], ['nip', "TEXT NOT NULL DEFAULT ''"]]) addCol('clients', n, d);
  const taskCols = (t) => {
    addCol(t, 'due_at', 'INTEGER'); addCol(t, 'remind_before', 'INTEGER'); addCol(t, 'notified_remind', 'INTEGER NOT NULL DEFAULT 0');
    addCol(t, 'notified_overdue', 'INTEGER NOT NULL DEFAULT 0'); addCol(t, 'done_at', 'INTEGER');
  };
  taskCols('checklist_items');
  // tabele list tworzy moduł lists.js – rozbudowa po wczytaniu wszystkich modułów
  function lateMigrate() {
    taskCols('list_items');
    addCol('list_items', 'client_id', 'INTEGER');
    addCol('lists', 'section_id', 'TEXT');
    addCol('lists', 'notebook', 'INTEGER NOT NULL DEFAULT 0');
    addCol('lists', 'position', 'INTEGER NOT NULL DEFAULT 0');
  }
  // reklamacje: archiwum (bez usuwania), opis rozwiązania, nazwa klienta zapamiętana na stałe
  for (const [n, d] of [['resolution', "TEXT NOT NULL DEFAULT ''"], ['resolved_at', 'INTEGER'], ['resolved_by', 'INTEGER'], ['client_name', "TEXT NOT NULL DEFAULT ''"],
    ['due_at', 'INTEGER'], ['remind_before', 'INTEGER'], ['notified_remind', 'INTEGER NOT NULL DEFAULT 0'], ['notified_overdue', 'INTEGER NOT NULL DEFAULT 0']]) addCol('complaints', n, d);
  db.exec("UPDATE complaints SET client_name=COALESCE((SELECT name FROM clients WHERE id=complaints.client_id),'') WHERE client_name=''");
  addCol('reminders', 'done', 'INTEGER NOT NULL DEFAULT 0');
  addCol('reminders', 'notified_overdue', 'INTEGER NOT NULL DEFAULT 0');
  db.exec('CREATE INDEX IF NOT EXISTS idx_clients_bok ON clients(bok_id)');

  /* ======================= Ustawienia firmowe ======================= */
  const getSetting = (key, def) => {
    const r = db.prepare('SELECT json FROM app_settings WHERE key=?').get(key);
    return r ? JSON.parse(r.json) : def;
  };
  const setSetting = (key, val) => db.prepare('INSERT INTO app_settings (key,json) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET json=excluded.json').run(key, JSON.stringify(val));

  // Rola „Stażysta” usunięta: konta przechodzą na „Handlowiec” z dotychczasowym (ograniczonym) dostępem jako uprawnienia indywidualne
  {
    const viewers = db.prepare("SELECT id FROM users WHERE role='viewer'").all();
    if (viewers.length) {
      const old = getSetting('perms', {}).viewer || { clientsScope: 'own', sections: { leads: 'none', de: 'none', complaints: 'none' }, features: {} };
      const secIds = (getSetting('sections', null) || DEFAULT_SECTIONS).map((x) => x.id);
      const sections = Object.fromEntries(secIds.map((id) => [id, old.sections?.[id] || (['dashboard', 'chat'].includes(id) ? 'full' : 'view')]));
      const perms = JSON.stringify({ clientsScope: old.clientsScope || 'own', sections, features: { export: false, deleteClients: false, changeOwner: false, import: false } });
      viewers.forEach((v) => db.prepare("UPDATE users SET role='sales', perms=? WHERE id=?").run(perms, v.id));
    }
  }
  // nowe sekcje (Tablica ogólna, Moja tablica, Trasy) dopisywane raz do zapisanej konfiguracji menu
  if (!getSetting('sections_v3', false)) {
    const cur = getSetting('sections', null);
    if (cur) {
      const add = DEFAULT_SECTIONS.filter((d) => ['pubboard', 'myboard', 'routes'].includes(d.id) && !cur.some((c) => c.id === d.id || (d.type !== 'board' && c.type === d.type)));
      const i = cur.findIndex((c) => c.type === 'tasks');
      cur.splice(i >= 0 ? i + 1 : cur.length, 0, ...add);
      setSetting('sections', cur);
    }
    setSetting('sections_v3', true);
  }

  // sekcja Zespół (widok prezesa) dopisywana raz – za Pulpitem
  if (!getSetting('sections_v5', false)) {
    const cur = getSetting('sections', null);
    if (cur && !cur.some((c) => c.type === 'team')) {
      const i = cur.findIndex((c) => c.type === 'dashboard');
      cur.splice(i >= 0 ? i + 1 : 0, 0, DEFAULT_SECTIONS.find((d) => d.id === 'team'));
      setSetting('sections', cur);
    }
    setSetting('sections_v5', true);
  }

  // sekcja Projekty dopisywana raz do zapisanej konfiguracji menu (za Zadaniami)
  if (!getSetting('sections_v6', false)) {
    const cur = getSetting('sections', null);
    if (cur && !cur.some((c) => c.type === 'projects')) {
      const i = cur.findIndex((c) => c.type === 'tasks');
      cur.splice(i >= 0 ? i + 1 : cur.length, 0, DEFAULT_SECTIONS.find((d) => d.id === 'projects'));
      setSetting('sections', cur);
    }
    setSetting('sections_v6', true);
  }

  // sekcja Oferty dopisywana raz do zapisanej konfiguracji menu (za listami klientów)
  if (!getSetting('sections_v4', false)) {
    const cur = getSetting('sections', null);
    if (cur && !cur.some((c) => c.type === 'offers')) {
      const i = cur.findIndex((c) => c.type === 'calendar');
      cur.splice(i >= 0 ? i : cur.length, 0, DEFAULT_SECTIONS.find((d) => d.id === 'offers'));
      setSetting('sections', cur);
    }
    setSetting('sections_v4', true);
  }

  // jednorazowe przeniesienie: notatka tekstowa klienta → wpis w historii notatek
  if (!getSetting('migrated_v2', false)) {
    db.transaction(() => {
      db.prepare("SELECT id, owner_id, note, created_at, updated_at FROM clients WHERE TRIM(note)<>''").all().forEach((c) => {
        db.prepare('INSERT INTO client_notes (client_id,author_id,body,created_at,updated_at) VALUES (?,?,?,?,?)').run(c.id, c.owner_id, c.note, c.updated_at || now(), c.updated_at || now());
      });
      db.exec("UPDATE clients SET note='' ");
      db.exec("UPDATE clients SET stage='lead' WHERE status='Potencjalny'");
      setSetting('migrated_v2', true);
    })();
  }

  /** Lista ról: wbudowane (z nazwami zmienionymi przez administratora) + własne */
  function rolesList() {
    const names = getSetting('role_names', {});
    const custom = getSetting('custom_roles', []);
    return [...BUILTIN_ROLES.map((r) => ({ ...r, name: names[r.key] || r.name })), ...custom.map((r) => ({ key: r.key, name: r.name, base: r.base || 'sales', builtin: false }))];
  }
  const roleKeys = () => rolesList().map((r) => r.key);
  // jednorazowo: rola „Dyrektor handlowy” z takimi samymi uprawnieniami jak Prezes (admin może ją potem zmienić)
  if (!getSetting('role_director_v1', false)) {
    const custom = getSetting('custom_roles', []);
    if (!custom.some((x) => x.key === 'director' || /^dyrektor handlowy$/i.test(x.name))) {
      custom.push({ key: 'director', name: 'Dyrektor handlowy', base: 'boss' });
      setSetting('custom_roles', custom);
      const perms = getSetting('perms', {});
      if (perms.boss) { perms.director = JSON.parse(JSON.stringify(perms.boss)); setSetting('perms', perms); }
    }
    setSetting('role_director_v1', true);
  }
  // Prywatność klientów (jednorazowo): każdy widzi tylko swoich klientów (opiekun / opiekun BOK);
  // wszystkich widzą wyłącznie Administrator i Prezes. Później administrator może to zmienić w Uprawnieniach.
  if (!getSetting('privacy_v1', false)) {
    const roles = rolesList();
    const bossLike = new Set(roles.filter((r) => r.key === 'boss' || r.base === 'boss').map((r) => r.key));
    const perms = getSetting('perms', {});
    roles.forEach((r) => { if (r.key !== 'admin' && !bossLike.has(r.key)) perms[r.key] = { ...(perms[r.key] || {}), clientsScope: 'own' }; });
    setSetting('perms', perms);
    db.prepare("SELECT id, role, perms FROM users WHERE is_admin=0 AND perms IS NOT NULL AND perms<>''").all().forEach((u) => {
      if (bossLike.has(u.role)) return;
      let p; try { p = JSON.parse(u.perms); } catch { return; }
      if (p && p.clientsScope === 'all') { delete p.clientsScope; db.prepare('UPDATE users SET perms=? WHERE id=?').run(JSON.stringify(p), u.id); }
    });
    setSetting('privacy_v1', true);
  }
  function getConfig() {
    let sections = getSetting('sections', null) || DEFAULT_SECTIONS;
    sections = sections.filter((s) => SECTION_TYPES.includes(s.type));
    const perms = { ...defaultPerms(), ...getSetting('perms', {}) };
    delete perms.viewer;
    const roles = rolesList();
    for (const role of roles) {
      if (role.key === 'admin') continue;
      const r = role.key;
      const d = defaultPerms()[role.base] || defaultPerms().sales;
      perms[r] = { ...d, ...perms[r], sections: { ...d.sections, ...(perms[r]?.sections || {}) }, features: { ...d.features, ...(perms[r]?.features || {}) }, columns: { ...(perms[r]?.columns || {}) }, notes: { ...d.notes, ...(perms[r]?.notes || {}) } };
      sections.forEach((s) => { if (!perms[r].sections[s.id]) perms[r].sections[s.id] = s.type === 'team' ? (role.base === 'boss' ? 'full' : 'none') : role.base === 'boss' ? (FULL_BY_DEFAULT.includes(s.type) && s.type !== 'routes' && s.type !== 'offers' ? 'full' : 'view') : FULL_BY_DEFAULT.includes(s.type) ? 'full' : 'view'; });
    }
    Object.keys(perms).forEach((k) => { if (!roles.some((x) => x.key === k)) delete perms[k]; });
    const old = db.prepare("SELECT json FROM settings ORDER BY owner_id LIMIT 1").get();
    const oldS = old ? JSON.parse(old.json) : {};
    return {
      sections, roles,
      groups: getSetting('groups', DEFAULT_GROUPS),
      categories: getSetting('categories', []),
      columns: getSetting('columns', []),
      builtinColumns: getSetting('builtin_columns', BUILTIN_COLUMNS),
      statuses: getSetting('statuses', oldS.statuses || ['Aktywny', 'Wstrzymany', 'Zakończony']),
      colors: getSetting('colors', oldS.colors || { red: 'Ważne', orange: 'Pilne', yellow: 'Do sprawdzenia', green: 'Na dobrej drodze', blue: 'Info', purple: 'Prywatne' }),
      perms,
    };
  }

  /* ======================= Uprawnienia ======================= */
  const isAdmin = (u) => !!u && (u.role === 'admin' || !!u.is_admin);
  // Prezes (i role na nim oparte): bez wglądu w notatki klientów i kalendarze innych osób – tylko wyniki i liczby
  // konta „Prezes” (i role na nim oparte): Panel centralny nie widzi ich kalendarza ani aktywności
  const bossIds = () => new Set(db.prepare('SELECT id, role, is_admin FROM users').all().filter((x) => isBoss(x)).map((x) => x.id));
  // konta kierownicze = Prezes (i role na nim oparte) + konta Panelu centralnego: ich kalendarz widzi tylko właściciel i zaproszeni
  const mgmtIds = () => { const s = bossIds(); db.prepare('SELECT id FROM users WHERE COALESCE(is_hub,0)=1').all().forEach((x) => s.add(x.id)); return s; };
  const hiddenFor = (u) => { const s = mgmtIds(); if (u) s.delete(u.id); return s; };
  const invitedTo = (mid, uid) => !!db.prepare("SELECT 1 FROM meeting_attendees WHERE meeting_id=? AND user_id=? AND status<>'declined'").get(mid, uid);
  const meetVisible = (m, u, hide) => !hide.has(m.owner_id) || m.owner_id === u.id || invitedTo(m.id, u.id);
  const isBoss = (u) => !!u && !isAdmin(u) && (u.role === 'boss' || (getSetting('custom_roles', []).find((r) => r.key === u.role)?.base === 'boss'));
  /** Uprawnienia: ustawienia roli + indywidualne ustawienia użytkownika (mają pierwszeństwo) */
  function permsOf(u) {
    if (isAdmin(u)) return null; // pełny dostęp
    const base = getConfig().perms[u.role] || getConfig().perms.sales;
    const own = jparse(u.perms || (u.id ? db.prepare('SELECT perms FROM users WHERE id=?').get(u.id)?.perms : null), null);
    if (!own) return base;
    return {
      clientsScope: own.clientsScope === 'all' || own.clientsScope === 'own' ? own.clientsScope : base.clientsScope,
      sections: { ...base.sections, ...(own.sections || {}) },
      columns: { ...base.columns, ...(own.columns || {}) },
      features: { ...base.features, ...(own.features || {}) },
      notes: { ...base.notes, ...(own.notes || {}) },
      clientsOf: Array.isArray(own.clientsOf) ? own.clientsOf.map(Number).filter(Boolean) : [],
    };
  }
  // Konto administratora to też zwykłe konto pracy – bez sekcji Zespół (podgląd pracy innych osób)
  const ADMIN_NO_TYPES = ['team'];
  function sectionLevel(u, sectionId) {
    if (isAdmin(u) && ADMIN_NO_TYPES.includes(getConfig().sections.find((s) => s.id === sectionId)?.type)) return 'none';
    const p = permsOf(u);
    if (!p) return 'full';
    return p.sections[sectionId] || 'none';
  }
  /** Poziom dostępu do typu sekcji (najwyższy spośród sekcji tego typu) */
  function typeLevel(u, type) {
    if (isAdmin(u)) return ADMIN_NO_TYPES.includes(type) ? 'none' : 'full';
    const secs = getConfig().sections.filter((s) => s.type === type);
    let best = 'none';
    secs.forEach((s) => { const l = sectionLevel(u, s.id); if (LEVEL[l] > LEVEL[best]) best = l; });
    return best;
  }
  const feature = (u, f) => isAdmin(u) || !!permsOf(u)?.features?.[f];
  const scopeAll = (u) => isAdmin(u) || permsOf(u)?.clientsScope === 'all';
  /** Dostęp do rodzaju notatek: main (zwykłe) / bok (Notatki BOK) */
  function noteLevel(u, kind) {
    if (isAdmin(u)) return 'full';
    if (isBoss(u)) return 'none';
    return permsOf(u)?.notes?.[kind === 'bok' ? 'bok' : 'main'] || 'full';
  }
  const visibleNoteKinds = (u) => ['main', 'bok'].filter((k) => noteLevel(u, k) !== 'none');
  function columnLevel(u, key) {
    if (isAdmin(u)) return 'full';
    return permsOf(u)?.columns?.[key] || 'full';
  }
  /** SQL: klienci widoczni dla użytkownika (alias c) */
  function visibleWhere(u) {
    const parts = [];
    const params = [];
    if (!scopeAll(u)) {
      const of = permsOf(u)?.clientsOf || [];
      parts.push(`(c.owner_id=? OR c.bok_id=?${of.length ? ` OR c.owner_id IN (${of.map(() => '?').join(',')})` : ''})`);
      params.push(u.id, u.id, ...of);
    }
    if (LEVEL[typeLevel(u, 'leads')] === 0) parts.push("c.stage<>'lead'");
    if (LEVEL[typeLevel(u, 'clients')] === 0 && LEVEL[typeLevel(u, 'clientlist')] === 0) parts.push("c.stage='lead'");
    return { sql: parts.length ? parts.join(' AND ') : '1=1', params };
  }
  function canSeeClient(u, c) {
    if (!c) return false;
    if (isAdmin(u)) return true;
    if (!scopeAll(u) && c.owner_id !== u.id && c.bok_id !== u.id && !(permsOf(u)?.clientsOf || []).includes(c.owner_id)) return false;
    const lvl = c.stage === 'lead' ? typeLevel(u, 'leads') : Math.max(LEVEL[typeLevel(u, 'clients')], LEVEL[typeLevel(u, 'clientlist')]);
    return (typeof lvl === 'string' ? LEVEL[lvl] : lvl) > 0;
  }
  function canEditClient(u, c) {
    if (!canSeeClient(u, c)) return false;
    if (isAdmin(u)) return true;
    const lvl = c.stage === 'lead' ? LEVEL[typeLevel(u, 'leads')] : Math.max(LEVEL[typeLevel(u, 'clients')], LEVEL[typeLevel(u, 'clientlist')]);
    return lvl === 2;
  }
  /** Rzuca błąd, jeśli brak dostępu do klienta */
  function guardClient(u, c, needEdit) {
    if (!c || !canSeeClient(u, c)) throw new HttpError(404, 'Nie znaleziono klienta');
    if (needEdit && !canEditClient(u, c)) throw new HttpError(403, 'Masz dostęp tylko do podglądu');
    return c;
  }
  const clientById = (id) => db.prepare('SELECT * FROM clients WHERE id=?').get(Number(id));
  const requireSection = (u, type, needEdit) => {
    const l = typeLevel(u, type);
    if (LEVEL[l] === 0) throw new HttpError(403, 'Brak dostępu do tej sekcji');
    if (needEdit && l !== 'full') throw new HttpError(403, 'Masz dostęp tylko do podglądu');
  };
  const requireAdmin = (req) => { if (!isAdmin(req.user)) throw new HttpError(403, 'Tylko administrator'); };

  const userMap = () => new Map(db.prepare('SELECT id, name, login, role, is_admin FROM users').all().map((u) => [u.id, u]));
  const roleOf = (u) => (u ? (u.is_admin ? 'admin' : u.role) : '');
  const jparse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

  /** Usuwa z danych klienta własne kolumny ukryte dla użytkownika */
  function filterCustom(u, customJson) {
    const c = jparse(customJson, {});
    if (isAdmin(u)) return c;
    const out = {};
    Object.keys(c).forEach((k) => { if (columnLevel(u, k) !== 'none') out[k] = c[k]; });
    return out;
  }

  /* ======================= Konfiguracja ======================= */
  app.get('/api/config', auth, (req, res) => {
    const cfg = getConfig();
    const u = req.user;
    const users = db.prepare("SELECT id, name, login, role, is_admin, parent_id, COALESCE(is_hub,0) is_hub FROM users WHERE status<>'pending' ORDER BY name").all()
      .map((x) => ({ id: x.id, name: x.is_hub ? `${x.name} (Panel centralny)` : x.name, login: x.login, role: roleOf(x), parentId: x.parent_id || null, ...(x.is_hub ? { hub: true } : {}) }));
    const sections = personalMenu(u, cfg.sections.map((s) => ({ ...s, level: sectionLevel(u, s.id) })).filter((s) => s.level !== 'none'));
    const builtinColumns = cfg.builtinColumns.filter((c) => columnLevel(u, c.key) !== 'none');
    const columns = cfg.columns.map((c) => ({ ...c, level: columnLevel(u, c.key) })).filter((c) => c.level !== 'none');
    res.json({
      me: { id: u.id, name: u.name, login: u.login, role: roleOf(u), isAdmin: isAdmin(u), mineFirst: getSetting(`mine_first_${u.id}`, roleOf(u) !== 'bok'), theme: getSetting(`ui_theme_${u.id}`, null)?.t || null, pendingUsers: isAdmin(u) ? db.prepare("SELECT COUNT(*) n FROM users WHERE status='pending'").get().n : 0 },
      roles: cfg.roles, sections, groups: cfg.groups, categories: cfg.categories, columns, builtinColumns, statuses: cfg.statuses, colors: cfg.colors, clientLegend: clientLegend(u.id),
      features: Object.fromEntries(FEATURES.map((f) => [f, feature(u, f)])),
      hiddenSections: sections.hiddenSecs || [],
      allowRegister: isAdmin(u) ? getSetting('allow_register', true) : undefined,
      notes: { main: noteLevel(u, 'main'), bok: noteLevel(u, 'bok') },
      scopeAll: scopeAll(u), users, voivodeships: VOIVODESHIPS, lands: LANDS, canNote: feature(u, 'addNotes'),
      perms: isAdmin(u) ? cfg.perms : undefined,
      allSections: isAdmin(u) ? cfg.sections : undefined,
      allColumns: isAdmin(u) ? cfg.columns : undefined,
      allBuiltinColumns: isAdmin(u) ? cfg.builtinColumns : undefined,
    });
  });

  /* ---- Własny układ menu użytkownika: nazwy, ikony, kolejność, ukryte, własne listy i tablice ---- */
  const menuOf = (u) => getSetting(`menu_${u.id}`, null) || { order: [], names: {}, icons: {}, hidden: [], own: [] };
  function personalMenu(u, company) {
    const m = menuOf(u);
    const isManual = (x) => x.type === 'clientlist' && (x.manual || !x.filter || !Object.values(x.filter).some(Boolean));
    company = company.map((x) => (isManual(x) ? { ...x, manual: true } : x));
    m.own = (m.own || []).map((x) => (isManual(x) ? { ...x, manual: true } : x));
    const own = (m.own || []).map((x) => ({ ...x, own: true,
      level: x.type === 'board' ? 'full' : LEVEL[typeLevel(u, 'clients')] >= LEVEL[typeLevel(u, 'clientlist')] ? typeLevel(u, 'clients') : typeLevel(u, 'clientlist') }))
      .filter((x) => x.level !== 'none');
    let list = [...company, ...own].map((x) => ({ ...x, defaultName: x.own ? undefined : x.name, name: m.names?.[x.id] || x.name, icon: m.icons?.[x.id] || x.icon }));
    const hiddenSecs = list.filter((x) => (m.hidden || []).includes(x.id) && !x.own).map((x) => ({ id: x.id, name: x.name, icon: x.icon }));
    list = list.filter((x) => !(m.hidden || []).includes(x.id) || x.own);
    if (m.order?.length) {
      const pos = (id) => { const i = m.order.indexOf(id); return i < 0 ? 1e4 : i; };
      const base = new Map(list.map((x, i) => [x.id, i]));
      list.sort((a, b) => (pos(a.id) - pos(b.id)) || (base.get(a.id) - base.get(b.id)));
    }
    if (!list.length && company.length) list = [company[0]];
    list.hiddenSecs = hiddenSecs;
    return list;
  }
  /* ---- Kategorie asortymentu (np. Pizzerie, Tektura falista, Talerze i tacki) – wspólne dla firmy ---- */
  const catKey = (name) => `k${crypto.createHash('sha1').update(String(name).toLowerCase()).digest('hex').slice(0, 8)}`;
  /** dopisz kategorię po nazwie (np. z importu) i zwróć jej klucz */
  function ensureCategory(name) {
    const n = str(String(name || ''), 40).trim(); if (!n) return '';
    const cats = getSetting('categories', []);
    const hit = cats.find((c) => c.name.toLowerCase() === n.toLowerCase()); if (hit) return hit.key;
    const k = catKey(n); setSetting('categories', [...cats, { key: k, name: n, icon: '' }]); return k;
  }
  app.put('/api/categories', auth, wrap((req, res) => {
    const lv = Math.max(LEVEL[typeLevel(req.user, 'clients')], LEVEL[typeLevel(req.user, 'leads')]);
    if (!isAdmin(req.user) && lv < 2) throw new HttpError(403, 'Kategorie mogą zmieniać osoby z pełnym dostępem do klientów');
    const list = (Array.isArray(req.body?.categories) ? req.body.categories : []).slice(0, 60).map((c) => ({
      key: String(c.key || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 30) || catKey(c.name), name: str(String(c.name || ''), 40).trim(), icon: str(String(c.icon || ''), 8).trim(),
    })).filter((c) => c.name);
    const keys = new Set(list.map((c) => c.key));
    // usunięta kategoria → klienci trafiają do „bez kategorii” (nic nie jest kasowane)
    getSetting('categories', []).filter((c) => !keys.has(c.key)).forEach((c) => db.prepare("UPDATE clients SET category='' WHERE category=?").run(c.key));
    setSetting('categories', list);
    res.json({ categories: list });
  }));
  app.get('/api/me/menu', auth, (req, res) => res.json(menuOf(req.user)));
  /* ustawienie osobiste: lista klientów na start pokazuje tylko moich klientów */
  /** Zapamiętany stan widoku użytkownika (kalkulatory) – wraca po odświeżeniu, także na innym urządzeniu */
  const UI_STATE = ['calc', 'lita', 'theme', 'bpos'];
  app.get('/api/me/state/:key', auth, (req, res) => { if (!UI_STATE.includes(req.params.key)) return res.status(404).json({ error: 'Nieznany klucz' }); res.json(getSetting(`ui_${req.params.key}_${req.user.id}`, null)); });
  app.put('/api/me/state/:key', auth, wrap((req, res) => {
    if (!UI_STATE.includes(req.params.key)) throw new HttpError(404, 'Nieznany klucz');
    if (JSON.stringify(req.body || {}).length > 100000) throw new HttpError(413, 'Za dużo danych');
    setSetting(`ui_${req.params.key}_${req.user.id}`, req.body || null); res.json({ ok: true });
  }));
  app.put('/api/me/mine-first', auth, wrap((req, res) => { setSetting(`mine_first_${req.user.id}`, !!req.body?.on); res.json({ on: !!req.body?.on }); }));
  app.put('/api/me/menu', auth, wrap((req, res) => {
    const b = req.body || {};
    const cur = menuOf(req.user);
    const id = (v) => str(String(v ?? ''), 40).replace(/[^a-z0-9_-]/gi, '');
    const out = {
      order: Array.isArray(b.order) ? b.order.map(id).filter(Boolean).slice(0, 100) : cur.order,
      names: b.names && typeof b.names === 'object' ? Object.fromEntries(Object.entries(b.names).map(([k, v]) => [id(k), str(v, 40).trim()]).filter(([k, v]) => k && v).slice(0, 100)) : cur.names,
      icons: b.icons && typeof b.icons === 'object' ? Object.fromEntries(Object.entries(b.icons).map(([k, v]) => [id(k), str(v, 8).trim()]).filter(([k, v]) => k && v).slice(0, 100)) : cur.icons,
      hidden: Array.isArray(b.hidden) ? b.hidden.map(id).filter(Boolean).slice(0, 100) : cur.hidden,
      own: Array.isArray(b.own) ? b.own.filter((x) => ['clientlist', 'board'].includes(x?.type)).slice(0, 30).map((x) => {
        const o = { id: id(x.id) || `u${req.user.id}${crypto.randomBytes(3).toString('hex')}`, type: x.type, name: str(x.name, 40).trim() || 'Lista', icon: str(x.icon, 8) || '★' };
        if (!o.id.startsWith(`u${req.user.id}`)) o.id = `u${req.user.id}${o.id}`.slice(0, 40);
        if (x.type === 'clientlist') {
          o.filter = {}; ['country', 'voivodeship', 'city', 'group', 'owner', 'bok', 'stage'].forEach((k) => { if (x.filter?.[k]) o.filter[k] = str(String(x.filter[k]), 60); });
          if (x.manual || !Object.keys(o.filter).length) o.manual = true;
          if (o.manual && x.exclusive) o.exclusive = true;
        }
        return o;
      }) : cur.own,
    };
    // ukryć można tylko sekcje firmowe; nie da się ukryć wszystkiego
    setSetting(`menu_${req.user.id}`, out);
    res.json({ ok: true });
  }));

  /* Role: zmiana nazw wbudowanych, dodawanie i usuwanie własnych */
  app.put('/api/admin/roles', auth, wrap((req, res) => {
    requireAdmin(req);
    const b = req.body || {};
    const names = {}; const custom = [];
    (Array.isArray(b.roles) ? b.roles : []).slice(0, 30).forEach((r) => {
      const name = str(r.name, 40).trim(); if (!name) return;
      const bi = BUILTIN_ROLES.find((x) => x.key === r.key);
      if (bi) { if (name !== bi.name) names[bi.key] = name; return; }
      let key = str(r.key, 30).replace(/[^a-z0-9_]/gi, '').toLowerCase();
      if (!key || BUILTIN_ROLES.some((x) => x.key === key)) key = `r${crypto.randomBytes(3).toString('hex')}`;
      custom.push({ key, name, base: ['sales', 'bok', 'boss'].includes(r.base) ? r.base : 'sales' });
    });
    // osoby z usuniętą rolą → Handlowiec
    const keep = new Set([...BUILTIN_ROLES.map((x) => x.key), ...custom.map((x) => x.key)]);
    db.prepare('SELECT id, role FROM users').all().forEach((u) => { if (!keep.has(u.role)) db.prepare("UPDATE users SET role='sales' WHERE id=?").run(u.id); });
    setSetting('role_names', names); setSetting('custom_roles', custom);
    res.json({ ok: true, roles: rolesList() });
  }));

  app.put('/api/admin/config', auth, wrap((req, res) => {
    requireAdmin(req);
    const b = req.body || {};
    if (Array.isArray(b.sections)) {
      const seen = new Set();
      const secs = b.sections.filter((s) => SECTION_TYPES.includes(s.type)).map((s) => {
        let id = str(s.id, 40).replace(/[^a-z0-9_-]/gi, '') || `s${crypto.randomBytes(3).toString('hex')}`;
        while (seen.has(id)) id += 'x';
        seen.add(id);
        const out = { id, type: s.type, name: str(s.name, 40).trim() || 'Sekcja', icon: str(s.icon, 8) || '•' };
        if (s.type === 'clientlist') {
          const f = s.filter || {};
          out.filter = {};
          ['country', 'voivodeship', 'city', 'group', 'owner', 'bok'].forEach((k) => { if (f[k]) out.filter[k] = str(String(f[k]), 60); });
          if (s.manual || !Object.keys(out.filter).length) out.manual = true; // lista bez filtra = lista ręczna
          if (out.manual && s.exclusive) out.exclusive = true; // klienci z listy nie pokazują się w sekcji Klienci
        }
        return out;
      });
      if (!secs.length) throw new HttpError(400, 'Musi zostać co najmniej jedna sekcja');
      setSetting('sections', secs);
    }
    if (Array.isArray(b.groups)) {
      setSetting('groups', b.groups.slice(0, 20).map((g, i) => ({
        key: str(g.key, 30).replace(/[^a-z0-9_-]/gi, '') || `g${i}${crypto.randomBytes(2).toString('hex')}`,
        name: str(g.name, 30).trim() || 'Grupa', color: ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'grey', 'navy'].includes(g.color) ? g.color : 'grey',
      })));
    }
    if (Array.isArray(b.columns)) {
      setSetting('columns', b.columns.slice(0, 40).map((c, i) => ({
        key: (str(c.key, 30).replace(/[^a-z0-9_]/gi, '') || `col_${i}_${crypto.randomBytes(2).toString('hex')}`).toLowerCase(),
        name: str(c.name, 40).trim() || 'Kolumna',
        type: ['text', 'number', 'date', 'select', 'bool'].includes(c.type) ? c.type : 'text',
        options: Array.isArray(c.options) ? c.options.map((o) => str(o, 40).trim()).filter(Boolean).slice(0, 30) : [],
        inTable: c.inTable !== false,
      })));
    }
    if (Array.isArray(b.builtinColumns)) {
      const keys = new Set(BUILTIN_COLUMNS.map((c) => c.key));
      setSetting('builtin_columns', b.builtinColumns.filter((c) => keys.has(c.key)).map((c) => ({ key: c.key, name: str(c.name, 40).trim() || BUILTIN_COLUMNS.find((x) => x.key === c.key).name, builtin: true, hidden: !!c.hidden })));
    }
    if (Array.isArray(b.statuses)) setSetting('statuses', b.statuses.map((x) => str(x, 40).trim()).filter(Boolean).slice(0, 20));
    if (b.colors && typeof b.colors === 'object') {
      const c = {}; ['red', 'orange', 'yellow', 'green', 'blue', 'purple'].forEach((k) => { c[k] = str(b.colors[k], 40).trim() || k; });
      setSetting('colors', c);
    }
    if (b.perms && typeof b.perms === 'object') {
      const out = {};
      for (const r of roleKeys().filter((k) => k !== 'admin')) {
        const p = b.perms[r] || getConfig().perms[r] || {};
        const lv = (v) => (['none', 'view', 'full'].includes(v) ? v : 'view');
        out[r] = {
          clientsScope: p.clientsScope === 'all' ? 'all' : 'own',
          sections: Object.fromEntries(Object.entries(p.sections || {}).map(([k, v]) => [str(k, 40), lv(v)])),
          columns: Object.fromEntries(Object.entries(p.columns || {}).map(([k, v]) => [str(k, 40), lv(v)])),
          features: Object.fromEntries(FEATURES.map((f) => [f, !!p.features?.[f]])),
          notes: { main: lv(p.notes?.main || 'full'), bok: lv(p.notes?.bok || 'full') },
        };
      }
      setSetting('perms', out);
    }
    res.json({ ok: true });
  }));

  /* Indywidualne uprawnienia użytkownika (admin) */
  app.get('/api/users/:id/perms', auth, wrap((req, res) => {
    requireAdmin(req);
    const u = db.prepare('SELECT id, role, is_admin, perms FROM users WHERE id=?').get(Number(req.params.id));
    if (!u) throw new HttpError(404, 'Nie znaleziono użytkownika');
    const cfg = getConfig();
    res.json({ role: roleOf(u), users: db.prepare('SELECT id, name FROM users WHERE id<>? ORDER BY name').all(u.id), own: jparse(u.perms, null), base: cfg.perms[u.role] || cfg.perms.sales, sections: cfg.sections, columns: [...cfg.builtinColumns, ...cfg.columns], features: FEATURES });
  }));
  app.put('/api/users/:id/perms', auth, wrap((req, res) => {
    requireAdmin(req);
    const id = Number(req.params.id);
    if (!db.prepare('SELECT 1 FROM users WHERE id=?').get(id)) throw new HttpError(404, 'Nie znaleziono użytkownika');
    res.json({ ok: true, perms: saveUserPerms(id, req.body?.perms) });
  }));
  function saveUserPerms(id, p) {
    if (!p || typeof p !== 'object') { db.prepare('UPDATE users SET perms=NULL WHERE id=?').run(id); return null; }
    const lv = (v) => (['none', 'view', 'full'].includes(v) ? v : null);
    const clean = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [str(k, 40), lv(v)]).filter(([, v]) => v));
    const out = {
      clientsScope: p.clientsScope === 'all' || p.clientsScope === 'own' ? p.clientsScope : undefined,
      clientsOf: Array.isArray(p.clientsOf) ? [...new Set(p.clientsOf.map(Number).filter(Boolean))].slice(0, 200) : [],
      sections: clean(p.sections), columns: clean(p.columns), notes: clean(p.notes),
      features: Object.fromEntries(FEATURES.filter((f) => typeof p.features?.[f] === 'boolean').map((f) => [f, p.features[f]])),
    };
    if (!out.clientsOf.length) delete out.clientsOf;
    if (!Object.keys(out.notes).length) delete out.notes;
    const empty = !out.clientsScope && !out.clientsOf && !out.notes && !Object.keys(out.sections).length && !Object.keys(out.columns).length && !Object.keys(out.features).length;
    db.prepare('UPDATE users SET perms=? WHERE id=?').run(empty ? null : JSON.stringify(out), id);
    return empty ? null : out;
  }

  /* ======================= Listy ręczne (sekcje „Lista klientów” bez filtra) ======================= */
  db.exec(`CREATE TABLE IF NOT EXISTS section_clients (section_id TEXT NOT NULL, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    added_by INTEGER, added_at INTEGER NOT NULL, PRIMARY KEY (section_id, client_id))`);
  /** Sekcja ręczna, do której użytkownik ma dostęp (firmowa lub własna) */
  function manualSection(u, id) {
    const all = personalMenu(u, getConfig().sections.map((s) => ({ ...s, level: sectionLevel(u, s.id) })).filter((s) => s.level !== 'none'));
    const sec = all.find((s) => s.id === id && s.manual);
    if (!sec) throw new HttpError(404, 'Nie znaleziono listy');
    return sec;
  }
  app.get('/api/sections/members', auth, (req, res) => {
    // sprzątanie: członkostwa list, które już nie istnieją (usunięte sekcje), przestają ukrywać klientów
    const valid = new Set(getConfig().sections.map((x) => x.id));
    db.prepare("SELECT key, json FROM app_settings WHERE key LIKE 'menu_%'").all().forEach((r) => { (jparse(r.json, {}).own || []).forEach((x) => valid.add(x.id)); });
    const stale = db.prepare('SELECT DISTINCT section_id FROM section_clients').all().map((r) => r.section_id).filter((id) => !valid.has(id));
    stale.forEach((id) => db.prepare('DELETE FROM section_clients WHERE section_id=?').run(id));
    const out = {};
    db.prepare('SELECT section_id, client_id FROM section_clients').all().forEach((r) => { (out[r.section_id] ||= []).push(r.client_id); });
    res.json(out);
  });
  /** Ręczne listy klientów, które widzi użytkownik (firmowe i własne) – dla asystenta Kris: id, nazwa, czy można dopisywać, klienci na liście */
  app.get('/api/sections/lists', auth, (req, res) => {
    const all = personalMenu(req.user, getConfig().sections.map((s) => ({ ...s, level: sectionLevel(req.user, s.id) })).filter((s) => s.level !== 'none'));
    const mem = db.prepare('SELECT client_id FROM section_clients WHERE section_id=?');
    res.json(all.filter((s) => s.manual).map((s) => {
      const ids = mem.all(s.id).map((r) => r.client_id).filter((id) => { const c = clientById(id); return c && canSeeClient(req.user, c); });
      return { id: s.id, name: s.name, own: !!s.own, can_edit: !!(s.own || s.level === 'full'), exclusive: !!s.exclusive, clients: ids.length, client_ids: ids.slice(0, 2000) };
    }));
  });
  app.post('/api/sections/:id/members', auth, wrap((req, res) => {
    const sec = manualSection(req.user, String(req.params.id));
    if (!sec.own && sec.level !== 'full') throw new HttpError(403, 'Masz dostęp tylko do podglądu tej listy');
    const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Boolean))].slice(0, 5000);
    let n = 0;
    if (req.body?.remove) {
      const st = db.prepare('DELETE FROM section_clients WHERE section_id=? AND client_id=?');
      ids.forEach((id) => { n += st.run(sec.id, id).changes; });
    } else {
      const st = db.prepare('INSERT OR IGNORE INTO section_clients (section_id,client_id,added_by,added_at) VALUES (?,?,?,?)');
      ids.forEach((id) => { const c = clientById(id); if (c && canSeeClient(req.user, c)) n += st.run(sec.id, id, req.user.id, now()).changes; });
    }
    res.json({ ok: true, changed: n });
  }));

  /* ======================= Oznaczenia @osoba ======================= */
  function mentionedUsers(text) {
    const t = String(text || '').toLowerCase();
    if (!t.includes('@')) return [];
    // konto panelu (to samo imię co np. konto handlowca) oznacza się jako „@Imię Nazwisko (Panel centralny)” albo loginem
    const PC = ' (panel centralny)';
    const rx = (x) => x.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return db.prepare('SELECT id, name, login, COALESCE(is_hub,0) is_hub FROM users').all()
      .filter((u) => new RegExp(`@(${(u.is_hub ? [u.login, u.name + PC] : [u.login, u.name]).map(rx).join('|')})(?![\\p{L}\\d]${u.is_hub ? '' : '| \\(panel centralny\\)'})`, 'u').test(t));
  }
  /** Powiadamia oznaczone osoby; zwraca ich id */
  function notifyMentions(text, author, { where, url, tag }, skip = []) {
    const ids = [];
    mentionedUsers(text).forEach((m) => {
      if (m.id === author.id || skip.includes(m.id)) return;
      ids.push(m.id);
      notifyUser(m.id, { title: `@ ${author.name} oznaczył(a) Cię${where ? ' · ' + where : ''}`, body: String(text).slice(0, 160), url: url || '/', tag: tag || `mention-${Date.now()}` }).catch(() => {});
    });
    return ids;
  }

  /* ======================= Klienci ======================= */
  function clientRows(u, extraWhere = '', extraParams = []) {
    const v = visibleWhere(u);
    const t = now();
    const rows = db.prepare(`
      SELECT c.*,
        (SELECT COUNT(*) FROM checklist_items i WHERE i.client_id=c.id) AS tasks_total,
        (SELECT COUNT(*) FROM checklist_items i WHERE i.client_id=c.id AND i.done=1) AS tasks_done,
        (SELECT COUNT(*) FROM checklist_items i WHERE i.client_id=c.id AND i.done=0 AND i.due_at IS NOT NULL AND i.due_at<@t) AS od_tasks,
        (SELECT COUNT(*) FROM reminders r WHERE r.client_id=c.id AND r.done=0 AND r.remind_at<@t) AS od_rems,
        (SELECT COUNT(*) FROM list_items li JOIN lists l ON l.id=li.list_id WHERE ((li.client_id=c.id AND (l.kind<>'todo' OR l.owner_id=@uid)) OR (l.kind='goals' AND l.client_id=c.id)) AND li.done=0 AND li.due_at IS NOT NULL AND li.due_at<@t) AS od_list, -- cudze prywatne zadania się nie liczą
        (SELECT COUNT(*) FROM lists m WHERE m.kind='meeting' AND m.client_id=c.id AND m.meeting_at + m.duration_min*60000 < @t
            AND TRIM(m.note)='' AND NOT EXISTS (SELECT 1 FROM list_items x WHERE x.list_id=m.id AND x.done=1)) AS od_meet,
        (SELECT COUNT(*) FROM complaints k WHERE k.client_id=c.id AND k.status<>'closed') AS open_compl,
        (SELECT COUNT(*) FROM complaints k WHERE k.client_id=c.id AND k.status<>'closed' AND k.due_at IS NOT NULL AND k.due_at<@t) AS od_compl,
        (SELECT MIN(k.due_at) FROM complaints k WHERE k.client_id=c.id AND k.status<>'closed' AND k.due_at>=@t) AS next_compl,
        (SELECT MIN(r.remind_at) FROM reminders r WHERE r.client_id=c.id AND r.done=0 AND r.remind_at>=@t) AS next_rem,
        (SELECT MIN(m.meeting_at) FROM lists m WHERE m.kind='meeting' AND m.client_id=c.id AND m.meeting_at>=@t) AS next_meet,
        (SELECT MIN(i.due_at) FROM checklist_items i WHERE i.client_id=c.id AND i.done=0 AND i.due_at>=@t) AS next_task,
        (SELECT MAX(x) FROM (SELECT MAX(n.created_at) AS x FROM client_notes n WHERE n.client_id=c.id
            UNION ALL SELECT MAX(m.meeting_at) FROM lists m WHERE m.kind='meeting' AND m.client_id=c.id AND m.meeting_at<@t
            UNION ALL SELECT MAX(i.done_at) FROM checklist_items i WHERE i.client_id=c.id)) AS last_contact
      FROM clients c WHERE ${v.sql} ${extraWhere ? 'AND ' + extraWhere : ''} ORDER BY c.name COLLATE NOCASE`)
      .all({ t, uid: u.id }, ...v.params, ...extraParams);
    const ids = rows.map((r) => r.id);
    const marks = new Map(db.prepare('SELECT client_id, color FROM client_colors WHERE user_id=?').all(u.id).map((x) => [x.client_id, x.color]));
    const lastNotes = new Map();
    const kinds = visibleNoteKinds(u);
    if (ids.length && kinds.length) {
      db.prepare(`SELECT n.client_id, n.body, n.created_at, u.name, u.role, u.is_admin FROM client_notes n LEFT JOIN users u ON u.id=n.author_id
        WHERE n.id IN (SELECT MAX(id) FROM client_notes WHERE kind IN (${kinds.map(() => '?').join(',')}) GROUP BY client_id)`).all(...kinds)
        .forEach((n) => lastNotes.set(n.client_id, { author: n.name || '–', role: n.is_admin ? 'admin' : n.role, body: n.body.slice(0, 120), at: n.created_at }));
    }
    return rows.map((c) => {
      const nexts = [['meet', c.next_meet], ['rem', c.next_rem], ['task', c.next_task]].filter((x) => x[1]).sort((a, b) => a[1] - b[1]);
      return {
        id: c.id, name: c.name, stage: c.stage, group: c.group_key, category: c.category || '', color: marks.get(c.id) || '', ownerId: c.owner_id, bokId: c.bok_id,
        company: c.company, city: c.city, voivodeship: c.voivodeship, country: c.country, postal: c.postal,
        phone: c.phone, phoneCc: c.phone_cc, email: c.email, website: c.website, address: c.address, status: c.status, nip: c.nip || '',
        custom: filterCustom(u, c.custom), createdAt: c.created_at, updatedAt: c.updated_at,
        tasksTotal: c.tasks_total, tasksDone: c.tasks_done,
        overdue: c.od_tasks + c.od_rems + c.od_list, meetNoNote: c.od_meet, remNoAction: c.od_rems, openComplaints: c.open_compl, overdueComplaints: c.od_compl, nextComplaintDue: c.next_compl || null,
        next: nexts.length ? { type: nexts[0][0], at: nexts[0][1] } : null,
        lastNote: lastNotes.get(c.id) || null, lastContact: c.last_contact || null,
        canEdit: canEditClient(u, c),
      };
    });
  }

  /* kolory klientów: osobiste oznaczenia użytkownika z własną legendą – inni ich nie widzą */
  const CLIENT_LEGEND = { red: 'Ważny', orange: 'Do telefonu', yellow: 'W trakcie rozmów', green: 'Zainteresowany', blue: 'Wysłany e-mail', purple: 'Wrócić później' };
  function clientLegend(uid) { return { ...CLIENT_LEGEND, ...getSetting(`client_legend_${uid}`, {}) }; }
  app.post('/api/clients/colors', auth, wrap((req, res) => {
    const color = String(req.body?.color || ''); if (color && !CLIENT_LEGEND[color]) throw new HttpError(400, 'Nieznany kolor');
    const v = visibleWhere(req.user); const see = db.prepare(`SELECT c.id FROM clients c WHERE c.id=? AND ${v.sql}`); let done = 0;
    db.transaction(() => { for (const id of [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).slice(0, 2000).map(Number))]) {
      if (!Number.isInteger(id) || !see.get(id, ...v.params)) continue; done++;
      if (color) db.prepare('INSERT INTO client_colors (user_id,client_id,color) VALUES (?,?,?) ON CONFLICT(user_id,client_id) DO UPDATE SET color=excluded.color').run(req.user.id, id, color); else db.prepare('DELETE FROM client_colors WHERE user_id=? AND client_id=?').run(req.user.id, id);
    } })(); res.json({ done });
  }));
  app.put('/api/clients/colors/legend', auth, wrap((req, res) => {
    const l = clientLegend(req.user.id); for (const k of Object.keys(CLIENT_LEGEND)) if (typeof req.body?.[k] === 'string') l[k] = req.body[k].trim().slice(0, 40);
    setSetting(`client_legend_${req.user.id}`, l); res.json(l);
  }));
  app.get('/api/clients', auth, (req, res) => {
    res.json(clientRows(req.user));
  });

  const CLIENT_TEXT = { name: 200, company: 200, city: 100, voivodeship: 60, country: 4, postal: 20, phone: 40, phone_cc: 8, email: 200, website: 300, address: 300, status: 60, nip: 20 };
  function writeClientFields(u, id, b, isNew) {
    const sets = []; const vals = [];
    const map = { phoneCc: 'phone_cc' };
    for (const [k, max] of Object.entries(CLIENT_TEXT)) {
      const key = Object.keys(map).find((m) => map[m] === k) || k;
      if (typeof b[key] === 'string') {
        if (k === 'name' && !b[key].trim()) continue;
        sets.push(`${k}=?`); vals.push(k === 'country' ? b[key].trim().toUpperCase().slice(0, 4) : b[key].trim().slice(0, max));
      }
    }
    if (typeof b.group === 'string') { sets.push('group_key=?'); vals.push(str(b.group, 30)); }
    if (typeof b.category === 'string') { sets.push('category=?'); vals.push(str(b.category, 30)); }
    if (b.stage === 'lead' || b.stage === 'client') { sets.push('stage=?'); vals.push(b.stage); }
    if (b.contacts !== undefined && Array.isArray(b.contacts)) {
      sets.push('contacts=?');
      vals.push(JSON.stringify(b.contacts.slice(0, 20).map((x) => ({ name: str(x?.name, 120), role: str(x?.role, 80), phone: str(x?.phone, 40), email: str(x?.email, 200) }))));
    }
    if (b.custom && typeof b.custom === 'object') {
      const cur = jparse(db.prepare('SELECT custom FROM clients WHERE id=?').get(id)?.custom, {});
      const cols = getConfig().columns;
      cols.forEach((c) => {
        if (!(c.key in b.custom)) return;
        if (!isAdmin(u) && columnLevel(u, c.key) !== 'full') return;
        const v = b.custom[c.key];
        cur[c.key] = c.type === 'number' ? num(v) : c.type === 'bool' ? !!v : str(String(v ?? ''), 500);
      });
      sets.push('custom=?'); vals.push(JSON.stringify(cur));
    }
    if (b.ownerId !== undefined || b.bokId !== undefined) {
      if (!isNew && !feature(u, 'changeOwner')) throw new HttpError(403, 'Nie możesz zmieniać opiekunów');
      if (b.ownerId !== undefined && b.ownerId) { sets.push('owner_id=?'); vals.push(Number(b.ownerId)); }
      if (b.bokId !== undefined) { sets.push('bok_id=?'); vals.push(b.bokId ? Number(b.bokId) : null); }
    }
    if (!sets.length) return;
    sets.push('updated_at=?'); vals.push(now());
    db.prepare(`UPDATE clients SET ${sets.join(',')} WHERE id=?`).run(...vals, id);
  }

  app.post('/api/clients', auth, wrap((req, res) => {
    const b = req.body || {};
    const stage = b.stage === 'lead' ? 'lead' : 'client';
    requireSection(req.user, stage === 'lead' ? 'leads' : 'clients', true);
    const name = str(b.name, 200).trim();
    if (!name) throw new HttpError(400, 'Podaj nazwę klienta');
    const t = now();
    const ownerId = feature(req.user, 'changeOwner') && b.ownerId ? Number(b.ownerId) : req.user.id;
    const r = db.prepare("INSERT INTO clients (owner_id,name,note,stage,created_at,updated_at) VALUES (?,?,'',?,?,?)").run(ownerId, name, stage, t, t);
    const id = Number(r.lastInsertRowid);
    writeClientFields(req.user, id, { ...b, name: undefined, ownerId: undefined, bokId: undefined }, true);
    if (b.bokId && (feature(req.user, 'changeOwner') || roleOf(req.user) === 'bok')) db.prepare('UPDATE clients SET bok_id=? WHERE id=?').run(Number(b.bokId), id);
    else if (roleOf(req.user) === 'bok') db.prepare('UPDATE clients SET bok_id=? WHERE id=?').run(req.user.id, id);
    res.json({ id });
  }));

  app.get('/api/clients/:id', auth, wrap((req, res) => {
    const c = guardClient(req.user, clientById(req.params.id), false);
    const users = userMap();
    const row = clientRows(req.user, 'c.id=?', [c.id])[0];
    const kinds = visibleNoteKinds(req.user);
    const notes = db.prepare('SELECT * FROM client_notes WHERE client_id=? ORDER BY id DESC').all(c.id).filter((n) => kinds.includes(n.kind || 'main')).map((n) => {
      const a = users.get(n.author_id);
      return { id: n.id, kind: n.kind || 'main', routeId: n.route_id, body: n.body, at: n.created_at, updatedAt: n.updated_at, authorId: n.author_id, author: a?.name || '–', authorRole: roleOf(a), mine: n.author_id === req.user.id };
    });
    const checklist = db.prepare('SELECT * FROM checklist_items WHERE client_id=? ORDER BY done, position, id').all(c.id)
      .map((i) => ({ id: i.id, text: i.text, note: i.note, done: !!i.done, color: i.color, dueAt: i.due_at, remindBefore: i.remind_before, doneAt: i.done_at }));
    const reminders = db.prepare('SELECT * FROM reminders WHERE client_id=? ORDER BY remind_at').all(c.id).filter((r) => !isBoss(req.user) || r.created_by === req.user.id) // Prezes: tylko własne przypomnienia
      .map((r) => ({ id: r.id, title: r.title, at: r.remind_at, done: !!r.done, createdBy: users.get(r.created_by)?.name || '' }));
    const goalsList = db.prepare("SELECT * FROM lists WHERE kind='goals' AND client_id=?").get(c.id);
    const goals = goalsList ? db.prepare('SELECT * FROM list_items WHERE list_id=? ORDER BY done, position, id').all(goalsList.id)
      .map((i) => ({ id: i.id, text: i.text, note: i.note, done: !!i.done, color: i.color, due: i.due, dueAt: i.due_at })) : [];
    const meetings = db.prepare("SELECT l.*, (SELECT COUNT(*) FROM list_items x WHERE x.list_id=l.id) AS n, (SELECT COUNT(*) FROM list_items x WHERE x.list_id=l.id AND x.done=1) AS d FROM lists l WHERE kind='meeting' AND client_id=? ORDER BY meeting_at DESC").all(c.id).filter((m) => meetVisible(m, req.user, hiddenFor(req.user)))
      .map((m) => ({ id: m.id, title: m.title, at: m.meeting_at, durationMin: m.duration_min, location: m.location, items: m.n, done: m.d, owner: users.get(m.owner_id)?.name || '' }));
    // załączniki: wspólna lista + przypięte do notatek / zadań / celów (pliki z niewidocznych notatek BOK są ukryte)
    const noteKind = new Map(db.prepare('SELECT id, kind FROM client_notes WHERE client_id=?').all(c.id).map((n) => [n.id, n.kind || 'main']));
    const attachments = db.prepare('SELECT id, filename, mime, size, created_at, ref_type AS refType, ref_id AS refId FROM attachments WHERE client_id=? ORDER BY id DESC').all(c.id)
      .filter((a) => a.refType !== 'note' || !noteKind.has(a.refId) || kinds.includes(noteKind.get(a.refId)));
    const filesOf = (type, id) => attachments.filter((a) => a.refType === type && a.refId === id).reverse();
    notes.forEach((n) => { n.files = filesOf('note', n.id); });
    checklist.forEach((i) => { i.files = filesOf('task', i.id); });
    goals.forEach((i) => { i.files = filesOf('goal', i.id); });
    const complaints = db.prepare('SELECT id, number, status, occurred_at, description FROM complaints WHERE client_id=? ORDER BY id DESC').all(c.id);
    res.json({ ...row, contacts: jparse(c.contacts, []), notes, checklist, reminders, goalsListId: goalsList?.id || null, goals, meetings, attachments, complaints });
  }));

  app.patch('/api/clients/:id', auth, wrap((req, res) => {
    const c = guardClient(req.user, clientById(req.params.id), true);
    writeClientFields(req.user, c.id, req.body || {}, false);
    res.json({ ok: true });
  }));

  /* Notatki klienta (z autorem) */
  app.post('/api/clients/:id/notes', auth, wrap(async (req, res) => {
    const c = guardClient(req.user, clientById(req.params.id), false);
    if (!canEditClient(req.user, c) && !feature(req.user, 'addNotes')) throw new HttpError(403, 'Nie możesz dodawać notatek u tego klienta');
    const body = str(req.body?.body, 20000).trim();
    if (!body) throw new HttpError(400, 'Notatka jest pusta');
    const t = now();
    const kind = req.body?.kind === 'bok' ? 'bok' : 'main';
    if (noteLevel(req.user, kind) !== 'full') throw new HttpError(403, kind === 'bok' ? 'Nie możesz dodawać Notatek BOK' : 'Nie możesz dodawać notatek');
    const routeId = Number(req.body?.routeId) || null;
    const r = db.prepare('INSERT INTO client_notes (client_id,author_id,body,kind,route_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?)').run(c.id, req.user.id, body, kind, routeId, t, t);
    db.prepare('UPDATE clients SET updated_at=? WHERE id=?').run(t, c.id);
    req.bokNotified = true;
    const mentioned = notifyMentions(body, req.user, { where: c.name, url: `/?client=${c.id}`, tag: `note-m-${r.lastInsertRowid}` });
    // notatka BOK (z okna BOK albo od osoby z rolą BOK) → powiadomienie dla opiekuna klienta
    const canRead = (uid) => { const x = db.prepare('SELECT * FROM users WHERE id=?').get(uid); return x && noteLevel(x, kind) !== 'none'; };
    if ((kind === 'bok' || roleOf(req.user) === 'bok') && c.owner_id && c.owner_id !== req.user.id && !mentioned.includes(c.owner_id) && canRead(c.owner_id)) {
      notifyUser(c.owner_id, { title: `📝 BOK · ${c.name}`, body: `${req.user.name}: ${body.slice(0, 120)}`, url: `/?client=${c.id}`, tag: `note-${c.id}` }).catch(() => {});
    }
    // notatka opiekuna w oknie BOK → powiadomienie dla opiekuna BOK
    if (kind === 'bok' && c.bok_id && c.bok_id !== req.user.id && !mentioned.includes(c.bok_id) && canRead(c.bok_id)) {
      notifyUser(c.bok_id, { title: `📝 Notatka BOK · ${c.name}`, body: `${req.user.name}: ${body.slice(0, 120)}`, url: `/?client=${c.id}`, tag: `note-${c.id}` }).catch(() => {});
    }
    res.json({ id: Number(r.lastInsertRowid) });
  }));
  const noteOr404 = (id, req) => {
    const n = db.prepare('SELECT * FROM client_notes WHERE id=?').get(Number(id));
    if (!n) throw new HttpError(404, 'Nie znaleziono notatki');
    guardClient(req.user, clientById(n.client_id), true);
    if (n.author_id !== req.user.id && !isAdmin(req.user)) throw new HttpError(403, 'Możesz zmieniać tylko swoje notatki');
    if (noteLevel(req.user, n.kind) !== 'full') throw new HttpError(403, 'Brak uprawnień do tego rodzaju notatek');
    return n;
  };
  app.patch('/api/notes/:id', auth, wrap((req, res) => {
    const n = noteOr404(req.params.id, req);
    const body = str(req.body?.body, 20000).trim();
    if (!body) throw new HttpError(400, 'Notatka jest pusta');
    db.prepare('UPDATE client_notes SET body=?, updated_at=? WHERE id=?').run(body, now(), n.id);
    res.json({ ok: true });
  }));
  app.delete('/api/notes/:id', auth, wrap((req, res) => {
    const n = noteOr404(req.params.id, req);
    db.prepare('DELETE FROM client_notes WHERE id=?').run(n.id);
    res.json({ ok: true });
  }));

  /* Zadania klienta: termin i przypomnienie */
  function taskFields(b) {
    const out = {};
    if (b.dueAt !== undefined) out.due_at = b.dueAt ? (typeof b.dueAt === 'number' ? b.dueAt : Date.parse(b.dueAt)) || null : null;
    if (b.remindBefore !== undefined) out.remind_before = b.remindBefore === null || b.remindBefore === '' ? null : Math.max(0, Number(b.remindBefore) || 0);
    return out;
  }
  function applyTaskFields(table, id, b) {
    const f = taskFields(b);
    const keys = Object.keys(f);
    if (keys.length) {
      db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k}=?`).join(',')}, notified_remind=0, notified_overdue=0 WHERE id=?`).run(...keys.map((k) => f[k]), id);
    }
    if (typeof b.done === 'boolean') db.prepare(`UPDATE ${table} SET done_at=? WHERE id=?`).run(b.done ? now() : null, id);
    if (table === 'list_items' && b.clientId !== undefined) {
      const cid = b.clientId ? Number(b.clientId) : null;
      db.prepare('UPDATE list_items SET client_id=? WHERE id=?').run(cid, id);
    }
  }

  /* Reklamacje: numer R-RRRR-NNN */
  function nextComplaintNumber() {
    const y = new Date().getFullYear();
    const last = db.prepare("SELECT number FROM complaints WHERE number LIKE ? ORDER BY id DESC LIMIT 1").get(`R-${y}-%`);
    const n = last ? Number(last.number.split('-')[2]) + 1 : 1;
    return `R-${y}-${String(n).padStart(3, '0')}`;
  }
  // Reklamacje są wspólne: każdy, kto ma dostęp do sekcji Reklamacje (np. BOK, handlowcy), widzi wszystkie
  const complaintVisible = (u, k) => LEVEL[typeLevel(u, 'complaints')] > 0 || complaintMine(u, k);
  const complaintMine = (u, k) => {
    if (!k.client_id) return isAdmin(u) || k.created_by === u.id || k.assignee_id === u.id || scopeAll(u);
    const c = clientById(k.client_id);
    return (c && canSeeClient(u, c)) || k.assignee_id === u.id || k.created_by === u.id;
  };
  function complaintShape(k, users) {
    const files = db.prepare('SELECT id, filename, mime, size FROM complaint_files WHERE complaint_id=? ORDER BY id').all(k.id);
    const c = k.client_id ? clientById(k.client_id) : null;
    return {
      id: k.id, number: k.number, clientId: k.client_id, clientName: c?.name || k.client_name || '(klient usunięty)',
      dueAt: k.due_at || null, remindBefore: k.remind_before ?? null, overdue: k.status !== 'closed' && !!k.due_at && k.due_at < now(),
      resolution: k.resolution || '', resolvedAt: k.resolved_at, resolvedBy: users.get(k.resolved_by)?.name || '', ownerId: c?.owner_id || null, bokId: c?.bok_id || null,
      occurredAt: k.occurred_at, description: k.description, status: k.status, assigneeId: k.assignee_id, assignee: users.get(k.assignee_id)?.name || '',
      createdBy: users.get(k.created_by)?.name || '', createdById: k.created_by, createdAt: k.created_at, updatedAt: k.updated_at, files,
    };
  }
  app.get('/api/complaints', auth, wrap((req, res) => {
    requireSection(req.user, 'complaints', false);
    const users = userMap();
    res.json(db.prepare('SELECT * FROM complaints ORDER BY id DESC').all().filter((k) => complaintVisible(req.user, k)).map((k) => complaintShape(k, users)));
  }));
  // Spis wszystkich klientów w CRM – tylko do WYBORU klienta (np. reklamacja w zastępstwie za kolegę na urlopie).
  // Zwraca wyłącznie nazwę, miejscowość i opiekuna – bez notatek, spotkań, kontaktów itd.
  app.get('/api/client-directory', auth, wrap((req, res) => {
    requireSection(req.user, 'complaints', false);
    const users = userMap();
    res.json(db.prepare('SELECT id, name, city, stage, owner_id, bok_id FROM clients ORDER BY name COLLATE NOCASE').all().map((c) => ({
      id: c.id, name: c.name, city: c.city || '', lead: c.stage === 'lead', owner: users.get(c.owner_id)?.name || '',
      mine: canSeeClient(req.user, c),
    })));
  }));
  app.post('/api/complaints', auth, wrap((req, res) => {
    requireSection(req.user, 'complaints', true);
    const b = req.body || {};
    // reklamację można zgłosić na dowolnego klienta z bazy (zastępstwo); opiekun dostaje powiadomienie
    const c = clientById(b.clientId);
    if (!c) throw new HttpError(400, 'Wybierz klienta');
    const description = str(b.description, 20000).trim();
    if (!description) throw new HttpError(400, 'Opisz reklamację');
    const t = now();
    const at = b.occurredAt ? Date.parse(b.occurredAt) || t : t;
    const r = db.prepare('INSERT INTO complaints (number,client_id,client_name,occurred_at,description,status,assignee_id,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(nextComplaintNumber(), c.id, c.name, at, description, ['new', 'progress'].includes(b.status) ? b.status : 'new', b.assigneeId ? Number(b.assigneeId) : null, req.user.id, t, t);
    const id = Number(r.lastInsertRowid);
    const due = b.dueAt ? (typeof b.dueAt === 'number' ? b.dueAt : Date.parse(b.dueAt)) || null : null;
    db.prepare('UPDATE complaints SET due_at=?, remind_before=? WHERE id=?').run(due, b.remindBefore === '' || b.remindBefore == null ? null : Math.max(0, Number(b.remindBefore) || 0), id);
    const mentioned = notifyMentions(description, req.user, { where: `reklamacja ${c.name}`, url: `/?section=complaints&complaint=${id}`, tag: `compl-m-${id}` });
    const notify = new Set([c.owner_id, c.bok_id, b.assigneeId ? Number(b.assigneeId) : null].filter((x) => x && x !== req.user.id && !mentioned.includes(x)));
    notify.forEach((uid) => notifyUser(uid, { title: `⚑ Nowa reklamacja · ${c.name}`, body: description.slice(0, 140), url: `/?section=complaints&complaint=${id}`, tag: `compl-${id}` }).catch(() => {}));
    res.json({ id });
  }));
  const complaintOr404 = (id, req, edit) => {
    const k = db.prepare('SELECT * FROM complaints WHERE id=?').get(Number(id));
    if (!k || !complaintVisible(req.user, k)) throw new HttpError(404, 'Nie znaleziono reklamacji');
    requireSection(req.user, 'complaints', edit);
    return k;
  };
  app.patch('/api/complaints/:id', auth, wrap((req, res) => {
    const k = complaintOr404(req.params.id, req, true);
    const b = req.body || {};
    const sets = []; const vals = [];
    if (typeof b.description === 'string' && b.description.trim()) { sets.push('description=?'); vals.push(str(b.description, 20000).trim()); }
    if (b.status === 'closed' && k.status !== 'closed') {
      // zamknięcie = przeniesienie do archiwum; wymagany opis, jak rozwiązano
      const how = str(b.resolution, 20000).trim();
      if (how.length < 3) throw new HttpError(400, 'Opisz, jak rozwiązano reklamację');
      sets.push('status=?', 'resolution=?', 'resolved_at=?', 'resolved_by=?'); vals.push('closed', how, now(), req.user.id);
    } else if (['new', 'progress'].includes(b.status) && b.status !== k.status) {
      if (k.status === 'closed' && !isAdmin(req.user)) throw new HttpError(403, 'Zamkniętą reklamację może ponownie otworzyć tylko administrator');
      sets.push('status=?'); vals.push(b.status);
    } else if (k.status === 'closed' && typeof b.resolution === 'string' && b.resolution.trim().length >= 3) {
      sets.push('resolution=?'); vals.push(str(b.resolution, 20000).trim());
    }
    if (b.occurredAt !== undefined) { sets.push('occurred_at=?'); vals.push(Date.parse(b.occurredAt) || k.occurred_at); }
    if (b.dueAt !== undefined) { sets.push('due_at=?', 'notified_remind=0', 'notified_overdue=0'); vals.push(b.dueAt ? (typeof b.dueAt === 'number' ? b.dueAt : Date.parse(b.dueAt)) || null : null); }
    if (b.remindBefore !== undefined) { sets.push('remind_before=?', 'notified_remind=0'); vals.push(b.remindBefore === '' || b.remindBefore === null ? null : Math.max(0, Number(b.remindBefore) || 0)); }
    if (b.assigneeId !== undefined) { sets.push('assignee_id=?'); vals.push(b.assigneeId ? Number(b.assigneeId) : null); }
    if (b.clientId !== undefined && b.clientId) { const c = guardClient(req.user, clientById(b.clientId), false); sets.push('client_id=?'); vals.push(c.id); }
    if (sets.length) db.prepare(`UPDATE complaints SET ${sets.join(',')}, updated_at=? WHERE id=?`).run(...vals, now(), k.id);
    res.json({ ok: true });
  }));
  // reklamacji nie usuwamy – zamyka się je z opisem rozwiązania i trafiają do archiwum
  app.delete('/api/complaints/:id', auth, wrap(() => { throw new HttpError(403, 'Reklamacji nie można usuwać – zamknij ją z opisem, jak ją rozwiązano (trafi do archiwum)'); }));

  /* Eksport reklamacji do Excela */
  app.get('/api/complaints/export', auth, wrap(async (req, res) => {
    requireSection(req.user, 'complaints', false);
    const ExcelJS = require('exceljs');
    const users = userMap();
    const which = ['open', 'closed', 'all'].includes(req.query.status) ? req.query.status : 'all';
    const list = db.prepare('SELECT * FROM complaints ORDER BY id').all().filter((k) => complaintVisible(req.user, k))
      .filter((k) => which === 'all' || (which === 'closed' ? k.status === 'closed' : k.status !== 'closed')).map((k) => complaintShape(k, users));
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Reklamacje', { views: [{ state: 'frozen', ySplit: 1 }] });
    const ST = { new: 'Nowa', progress: 'W trakcie', closed: 'Zamknięta' };
    ws.columns = [
      { header: 'Numer', key: 'number', width: 14 }, { header: 'Klient', key: 'client', width: 30 }, { header: 'Data zdarzenia', key: 'occurred', width: 17 },
      { header: 'Opis', key: 'desc', width: 60 }, { header: 'Status', key: 'status', width: 12 }, { header: 'Odpowiedzialny', key: 'assignee', width: 20 },
      { header: 'Opiekun', key: 'owner', width: 20 }, { header: 'Opiekun BOK', key: 'bok', width: 20 }, { header: 'Zgłosił', key: 'by', width: 20 },
      { header: 'Data zgłoszenia', key: 'created', width: 17 }, { header: 'Jak rozwiązano', key: 'resolution', width: 60 },
      { header: 'Data rozwiązania', key: 'resolved', width: 17 }, { header: 'Rozwiązał(a)', key: 'resolvedBy', width: 20 }, { header: 'Załączniki', key: 'files', width: 11 },
    ];
    // Excel nie zna stref czasowych – zapisujemy czas lokalny (Polska) jako „gołą” datę
    const d = (ms) => (ms ? new Date(ms - new Date(ms).getTimezoneOffset() * 60e3) : null);
    list.forEach((k) => ws.addRow({
      number: k.number, client: k.clientName, occurred: d(k.occurredAt), desc: k.description, status: ST[k.status] || k.status, assignee: k.assignee,
      owner: users.get(k.ownerId)?.name || '', bok: users.get(k.bokId)?.name || '', by: k.createdBy, created: d(k.createdAt),
      resolution: k.resolution, resolved: d(k.resolvedAt), resolvedBy: k.resolvedBy, files: k.files.length,
    }));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF002776' } };
    ['occurred', 'created', 'resolved'].forEach((key) => { ws.getColumn(key).numFmt = 'dd.mm.yyyy hh:mm'; });
    ['desc', 'resolution'].forEach((key) => { ws.getColumn(key).alignment = { wrapText: true, vertical: 'top' }; });
    ws.autoFilter = { from: 'A1', to: 'N1' };
    const name = `reklamacje-${which === 'closed' ? 'archiwum' : which === 'open' ? 'otwarte' : 'wszystkie'}-${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    await wb.xlsx.write(res);
    res.end();
  }));

  /* Wysyłanie plików (reklamacje, biblioteka) */
  const BLOCKED = /\.(exe|com|bat|cmd|scr|pif|msi|msp|dll|cpl|jar|js|jse|vbs|vbe|wsf|wsh|ps1|psm1|hta|lnk|reg|sh|apk|app|dmg|iso|html?|svg|xhtml)$/;
  const upload = multer({
    storage: multer.diskStorage({ destination: UPLOAD_DIR, filename: (r, f, cb) => cb(null, crypto.randomBytes(16).toString('hex')) }),
    limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 10 },
    fileFilter: (r, file, cb) => {
      const name = Buffer.from(file.originalname, 'latin1').toString('utf8').toLowerCase();
      if (BLOCKED.test(name)) return cb(new Error(`Ten typ pliku jest zablokowany ze względów bezpieczeństwa: ${name.split('.').pop()}`));
      cb(null, true);
    },
  });
  const runUpload = (req, res, field) => new Promise((resolve, reject) => upload.array(field, 10)(req, res, (err) => {
    if (err) reject(new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? `Plik jest za duży (max ${MAX_UPLOAD_MB} MB)` : err.message)); else resolve();
  }));
  const fileName = (f) => Buffer.from(f.originalname, 'latin1').toString('utf8').slice(0, 255);
  const INLINE = /^(image\/(png|jpe?g|gif|webp)|application\/pdf|text\/plain)$/;
  function sendFile(res, req, f) {
    const file = path.join(UPLOAD_DIR, f.stored_name);
    if (!fs.existsSync(file)) throw new HttpError(404, 'Plik nie istnieje');
    const inline = req.query.download !== '1' && INLINE.test(f.mime);
    res.setHeader('Content-Type', inline ? f.mime : 'application/octet-stream');
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.filename)}`);
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    fs.createReadStream(file).pipe(res);
  }

  app.post('/api/complaints/:id/files', auth, wrap(async (req, res) => {
    const k = complaintOr404(req.params.id, req, true);
    await runUpload(req, res, 'files');
    const ins = db.prepare('INSERT INTO complaint_files (complaint_id,filename,stored_name,mime,size,uploaded_by,created_at) VALUES (?,?,?,?,?,?,?)');
    (req.files || []).forEach((f) => ins.run(k.id, fileName(f), f.filename, f.mimetype || 'application/octet-stream', f.size, req.user.id, now()));
    res.json({ ok: true });
  }));
  app.get('/api/complaint-files/:id', auth, wrap((req, res) => {
    const f = db.prepare('SELECT * FROM complaint_files WHERE id=?').get(Number(req.params.id));
    if (!f) throw new HttpError(404, 'Nie znaleziono');
    complaintOr404(f.complaint_id, req, false);
    sendFile(res, req, f);
  }));
  app.get('/api/complaint-files/:id/preview', auth, wrap(async (req, res) => {
    const f = db.prepare('SELECT * FROM complaint_files WHERE id=?').get(Number(req.params.id));
    if (!f) throw new HttpError(404, 'Nie znaleziono');
    complaintOr404(f.complaint_id, req, false);
    res.json(await require('./preview').preview(UPLOAD_DIR, f));
  }));
  app.delete('/api/complaint-files/:id', auth, wrap((req, res) => {
    const f = db.prepare('SELECT * FROM complaint_files WHERE id=?').get(Number(req.params.id));
    if (!f) throw new HttpError(404, 'Nie znaleziono');
    const kk = complaintOr404(f.complaint_id, req, true);
    if (kk.status === 'closed') throw new HttpError(403, 'Reklamacja jest w archiwum – załączników nie można usuwać');
    db.prepare('DELETE FROM complaint_files WHERE id=?').run(f.id);
    fs.rm(path.join(UPLOAD_DIR, f.stored_name), { force: true }, () => {});
    res.json({ ok: true });
  }));

  /* ======================= Pliki (biblioteka z kontrolą dostępu) ======================= */
  // Pliki prywatne („Tylko ja”) i udostępnione wybranym osobom widzą wyłącznie autor i te osoby – także administrator ich nie widzi.
  function canSeeFile(u, f) {
    if (f.uploaded_by === u.id || f.visibility === 'all') return true;
    if (f.visibility === 'custom') {
      return !!db.prepare('SELECT 1 FROM file_access WHERE file_id=? AND (user_id=? OR role=?)').get(f.id, u.id, roleOf(u));
    }
    return false;
  }
  function fileShape(f, users, me) {
    const acc = db.prepare('SELECT user_id, role FROM file_access WHERE file_id=?').all(f.id);
    const ib = me && f.uploaded_by !== me.id ? db.prepare('SELECT * FROM file_inbox WHERE file_id=? AND user_id=?').get(f.id, me.id) : null;
    return {
      origin: f.origin || '', mine: !!me && f.uploaded_by === me.id,
      sharedBy: ib ? users.get(ib.shared_by)?.name || '' : '', sharedById: ib?.shared_by || null, sharedAt: ib?.shared_at || null,
      isNew: !!ib && !ib.seen_at, hidden: !!ib?.hidden,
      id: f.id, filename: f.filename, mime: f.mime, size: f.size, description: f.description, visibility: f.visibility,
      users: acc.filter((a) => a.user_id).map((a) => a.user_id), roles: acc.filter((a) => a.role).map((a) => a.role),
      uploadedBy: users.get(f.uploaded_by)?.name || '', uploadedById: f.uploaded_by, clientId: f.client_id,
      clientName: f.client_id ? clientById(f.client_id)?.name || '' : '', createdAt: f.created_at,
    };
  }
  function saveAccess(fileId, visibility, users, roles) {
    db.prepare('DELETE FROM file_access WHERE file_id=?').run(fileId);
    if (visibility !== 'custom') return;
    const ins = db.prepare('INSERT INTO file_access (file_id,user_id,role) VALUES (?,?,?)');
    (users || []).map(Number).filter(Boolean).forEach((u) => ins.run(fileId, u, null));
    (roles || []).filter((r) => roleKeys().includes(r)).forEach((r) => ins.run(fileId, null, r));
  }
  const arr = (v) => (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(',') : []);
  /** „Udostępnione mi”: wpis w skrzynce odbiorcy (świeży, dopóki go nie otworzy) + powiadomienie */
  function shareInbox(fileIds, targets, by, names) {
    const up = db.prepare(`INSERT INTO file_inbox (file_id,user_id,shared_by,shared_at,seen_at,hidden) VALUES (?,?,?,?,NULL,0)
      ON CONFLICT(file_id,user_id) DO UPDATE SET shared_by=excluded.shared_by, shared_at=excluded.shared_at, seen_at=NULL, hidden=0`);
    const t = new Set([...targets].map(Number).filter(Boolean)); t.delete(by.id);
    fileIds.forEach((fid) => t.forEach((uid) => up.run(fid, uid, by.id, now())));
    t.forEach((uid) => notifyUser(uid, { title: `▣ ${by.name} udostępnia Ci ${fileIds.length > 1 ? `pliki (${fileIds.length})` : 'plik'}`, body: names.join(', ').slice(0, 200), url: '/?section=files', tag: 'files' }).catch(() => {}));
  }
  const roleUsers = (roles) => (roles.length ? db.prepare(`SELECT id FROM users WHERE role IN (${roles.map(() => '?').join(',')})`).all(...roles).map((x) => x.id) : []);
  const seenFile = (fid, uid) => db.prepare('UPDATE file_inbox SET seen_at=? WHERE file_id=? AND user_id=? AND seen_at IS NULL').run(now(), fid, uid);
  app.get('/api/files', auth, wrap((req, res) => {
    requireSection(req.user, 'files', false);
    const users = userMap();
    const all = req.query.hidden === '1';
    res.json(db.prepare('SELECT * FROM files ORDER BY id DESC').all().filter((f) => canSeeFile(req.user, f)).map((f) => fileShape(f, users, req.user)).filter((f) => all || !f.hidden));
  }));
  app.get('/api/files/unseen', auth, wrap((req, res) => {
    const n = db.prepare('SELECT i.file_id, f.* FROM file_inbox i JOIN files f ON f.id=i.file_id WHERE i.user_id=? AND i.seen_at IS NULL AND i.hidden=0').all(req.user.id).filter((f) => canSeeFile(req.user, f)).length;
    res.json({ count: n });
  }));
  app.post('/api/files', auth, wrap(async (req, res) => {
    requireSection(req.user, 'files', true);
    await runUpload(req, res, 'files');
    const b = req.body || {};
    const visibility = ['me', 'all', 'custom'].includes(b.visibility) ? b.visibility : null;
    if (!visibility) { (req.files || []).forEach((f) => fs.rm(f.path, { force: true }, () => {})); throw new HttpError(400, 'Wybierz, kto może widzieć plik'); }
    const users = arr(b.users); const roles = arr(b.roles);
    if (visibility === 'custom' && !users.length && !roles.length) { (req.files || []).forEach((f) => fs.rm(f.path, { force: true }, () => {})); throw new HttpError(400, 'Wybierz osoby lub role, które mogą widzieć plik'); }
    let clientId = null;
    if (b.clientId) clientId = guardClient(req.user, clientById(b.clientId), false).id;
    const ins = db.prepare('INSERT INTO files (filename,stored_name,mime,size,uploaded_by,client_id,description,visibility,created_at) VALUES (?,?,?,?,?,?,?,?,?)');
    const ids = [];
    (req.files || []).forEach((f) => {
      const r = ins.run(fileName(f), f.filename, f.mimetype || 'application/octet-stream', f.size, req.user.id, clientId, str(b.description, 500), visibility, now());
      ids.push(Number(r.lastInsertRowid));
      saveAccess(Number(r.lastInsertRowid), visibility, users, roles);
    });
    // osoby, którym udostępniono plik: trafia do ich „Udostępnione mi” (świeży) + powiadomienie
    if (visibility === 'custom') shareInbox(ids, [...users, ...roleUsers(roles)], req.user, (req.files || []).map(fileName));
    res.json({ ok: true, ids });
  }));
  const fileOr404 = (id, req) => {
    const f = db.prepare('SELECT * FROM files WHERE id=?').get(Number(id));
    if (!f || !canSeeFile(req.user, f)) throw new HttpError(404, 'Nie znaleziono pliku');
    return f;
  };
  app.get('/api/files/:id', auth, wrap((req, res) => { const f = fileOr404(req.params.id, req); if (req.query.thumb !== '1') seenFile(f.id, req.user.id); sendFile(res, req, f); }));
  app.get('/api/files/:id/preview', auth, wrap(async (req, res) => { const f = fileOr404(req.params.id, req); seenFile(f.id, req.user.id); res.json(await require('./preview').preview(UPLOAD_DIR, f)); }));
  app.post('/api/files/:id/seen', auth, wrap((req, res) => { seenFile(fileOr404(req.params.id, req).id, req.user.id); res.json({ ok: true }); }));
  // odbiorca chowa plik z „Udostępnione mi” (autor nadal go ma)
  app.post('/api/files/:id/hide', auth, wrap((req, res) => {
    const f = fileOr404(req.params.id, req);
    db.prepare(`INSERT INTO file_inbox (file_id,user_id,shared_by,shared_at,seen_at,hidden) VALUES (?,?,?,?,?,1)
      ON CONFLICT(file_id,user_id) DO UPDATE SET hidden=1, seen_at=COALESCE(seen_at,excluded.seen_at)`).run(f.id, req.user.id, f.uploaded_by, now(), now());
    res.json({ ok: true });
  }));
  // „Zapisz u siebie”: własna kopia pliku (prywatna albo dla wszystkich), oryginał znika z „Udostępnione mi”
  app.post('/api/files/:id/copy', auth, wrap((req, res) => {
    requireSection(req.user, 'files', true);
    const f = fileOr404(req.params.id, req);
    const b = req.body || {};
    const vis = b.visibility === 'all' ? 'all' : 'me';
    const ib = db.prepare('SELECT shared_by FROM file_inbox WHERE file_id=? AND user_id=?').get(f.id, req.user.id);
    const fromName = db.prepare('SELECT name FROM users WHERE id=?').get(ib?.shared_by || f.uploaded_by)?.name || '';
    const stored = require('crypto').randomBytes(16).toString('hex');
    fs.copyFileSync(path.join(UPLOAD_DIR, f.stored_name), path.join(UPLOAD_DIR, stored));
    const origin = f.uploaded_by === req.user.id ? f.origin : (fromName ? `od ${fromName}` : f.origin);
    const r = db.prepare('INSERT INTO files (filename,stored_name,mime,size,uploaded_by,client_id,description,visibility,created_at,origin) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(f.filename, stored, f.mime, f.size, req.user.id, f.client_id, f.description, vis, now(), str(origin, 120));
    if (f.uploaded_by !== req.user.id) db.prepare(`INSERT INTO file_inbox (file_id,user_id,shared_by,shared_at,seen_at,hidden) VALUES (?,?,?,?,?,1)
      ON CONFLICT(file_id,user_id) DO UPDATE SET hidden=1, seen_at=COALESCE(seen_at,excluded.seen_at)`).run(f.id, req.user.id, f.uploaded_by, now(), now());
    res.json({ ok: true, id: Number(r.lastInsertRowid) });
  }));
  // „Udostępnij”: dopisuje osoby do pliku (autor albo administrator przy pliku dla wszystkich)
  app.post('/api/files/:id/share', auth, wrap((req, res) => {
    const f = fileOr404(req.params.id, req);
    if (f.uploaded_by !== req.user.id && !(isAdmin(req.user) && f.visibility === 'all')) throw new HttpError(403, 'Udostępnić może osoba, która dodała plik. Zapisz plik u siebie i udostępnij swoją kopię.');
    const users = arr(req.body?.users).map(Number).filter((x) => x && x !== req.user.id && db.prepare("SELECT 1 FROM users WHERE id=? AND status<>'pending'").get(x));
    if (!users.length) throw new HttpError(400, 'Wybierz osoby');
    if (f.visibility === 'me') db.prepare("UPDATE files SET visibility='custom' WHERE id=?").run(f.id);
    if (f.visibility !== 'all') {
      const ins = db.prepare('INSERT INTO file_access (file_id,user_id,role) VALUES (?,?,NULL)');
      users.forEach((u) => { if (!db.prepare('SELECT 1 FROM file_access WHERE file_id=? AND user_id=?').get(f.id, u)) ins.run(f.id, u); });
    }
    shareInbox([f.id], users, req.user, [f.filename]);
    res.json({ ok: true });
  }));
  app.patch('/api/files/:id', auth, wrap((req, res) => {
    const f = fileOr404(req.params.id, req);
    if (!isAdmin(req.user) && f.uploaded_by !== req.user.id) throw new HttpError(403, 'Zmieniać dostęp może tylko osoba, która wysłała plik');
    const b = req.body || {};
    if (['me', 'all', 'custom'].includes(b.visibility)) {
      const before = new Set([...db.prepare('SELECT user_id FROM file_access WHERE file_id=? AND user_id IS NOT NULL').all(f.id).map((x) => x.user_id),
        ...roleUsers(db.prepare('SELECT role FROM file_access WHERE file_id=? AND role IS NOT NULL').all(f.id).map((x) => x.role))]);
      db.prepare('UPDATE files SET visibility=? WHERE id=?').run(b.visibility, f.id);
      saveAccess(f.id, b.visibility, arr(b.users), arr(b.roles));
      if (b.visibility === 'custom') {
        const added = [...arr(b.users).map(Number), ...roleUsers(arr(b.roles))].filter((x) => !before.has(x));
        if (added.length) shareInbox([f.id], added, req.user, [f.filename]);
      }
    }
    if (typeof b.description === 'string') db.prepare('UPDATE files SET description=? WHERE id=?').run(str(b.description, 500), f.id);
    res.json({ ok: true });
  }));
  app.delete('/api/files/:id', auth, wrap((req, res) => {
    const f = fileOr404(req.params.id, req);
    if (!isAdmin(req.user) && f.uploaded_by !== req.user.id) throw new HttpError(403, 'Usunąć plik może tylko osoba, która go wysłała');
    db.prepare('DELETE FROM files WHERE id=?').run(f.id);
    fs.rm(path.join(UPLOAD_DIR, f.stored_name), { force: true }, () => {});
    res.json({ ok: true });
  }));

  /* ======================= Pulpit i kalendarz ======================= */
  /**
   * Zbiera terminy widoczne dla użytkownika.
   * opts: { from, to, mine, owner, bok, includeOverdue }
   */
  function collectEvents(u, opts) {
    // administrator to zwykły użytkownik CRM w kalendarzu i na pulpicie – widzi tylko swoje sprawy (nie kalendarze wszystkich)
    if (isAdmin(u)) opts = { ...opts, mine: true, owner: '', bok: '' };
    const hideBoss = hiddenFor(u);
    if (opts.owner && hideBoss.has(Number(opts.owner))) return [];
    const v = visibleWhere(u);
    const t = now();
    const cf = [];
    const cp = [];
    if (opts.mine) { cf.push('(c.owner_id=? OR c.bok_id=?)'); cp.push(u.id, u.id); }
    if (opts.owner) { cf.push('c.owner_id=?'); cp.push(Number(opts.owner)); }
    if (opts.bok) { cf.push('c.bok_id=?'); cp.push(Number(opts.bok)); }
    const cw = [v.sql, ...cf].join(' AND ');
    const cps = [...v.params, ...cp];
    // Prezes: spotkania wszystkich tak, ale zadania, przypomnienia i cele – tylko własnych klientów
    const boss = isBoss(u);
    const cwT = boss ? `${cw} AND (c.owner_id=${Number(u.id)} OR c.bok_id=${Number(u.id)})` : cw;
    const between = (col) => `(${col} BETWEEN ${Number(opts.from)} AND ${Number(opts.to)})`;
    const ev = [];
    const ret = (type, row) => ev.push({ type, ...row });
    // zadania klienta
    db.prepare(`SELECT i.*, c.name AS client_name, c.id AS cid, c.owner_id, c.bok_id, c.group_key FROM checklist_items i JOIN clients c ON c.id=i.client_id
      WHERE ${cwT} AND i.done=0 AND i.due_at IS NOT NULL AND (${between('i.due_at')} OR (${opts.includeOverdue ? 1 : 0} AND i.due_at<${t}))`).all(...cps)
      .forEach((i) => ret('task', { id: i.id, title: i.text, at: i.due_at, clientId: i.cid, clientName: i.client_name, group: i.group_key, overdue: i.due_at < t, color: i.color, src: 'client' }));
    // przypomnienia
    db.prepare(`SELECT r.*, c.name AS client_name, c.id AS cid, c.group_key, c.owner_id, c.bok_id FROM reminders r JOIN clients c ON c.id=r.client_id
      WHERE ${cwT} AND r.done=0 AND (${between('r.remind_at')} OR (${opts.includeOverdue ? 1 : 0} AND r.remind_at<${t}))`).all(...cps)
      .filter((r) => !opts.mine || reminderTarget(r) === u.id) // „Moje”: tylko przypomnienia przypisane do mnie
      .forEach((r) => ret('reminder', { id: r.id, title: r.title, at: r.remind_at, clientId: r.cid, clientName: r.client_name, group: r.group_key, overdue: r.remind_at < t }));
    // spotkania (z klientem widocznym albo moje)
    const team = LEVEL[typeLevel(u, 'team')] > 0; // Prezes / Zespół: także spotkania bez klienta wszystkich osób
    // spotkania, na które ktoś został zaproszony (i nie odrzucił)
    const invited = (uid) => `m.id IN (SELECT meeting_id FROM meeting_attendees WHERE user_id=${Number(uid)} AND status<>'declined')`;
    const meetClient = opts.owner
      ? `(m.client_id IN (SELECT c.id FROM clients c WHERE ${cw})${team ? ` OR (m.owner_id=${Number(opts.owner)} AND (COALESCE(m.is_event,0)=0 OR m.owner_id=${Number(u.id)})) OR ${invited(opts.owner)}` : ''})`
      : opts.bok ? `m.client_id IN (SELECT c.id FROM clients c WHERE ${cw})`
        : `(m.client_id IN (SELECT c.id FROM clients c WHERE ${cw}) OR m.owner_id=${Number(u.id)} OR ${invited(u.id)}${team && !opts.mine ? ' OR (m.client_id IS NULL AND COALESCE(m.is_event,0)=0)' : ''})`;
    db.prepare(`SELECT m.*, c.name AS client_name, c.city, (SELECT COUNT(*) FROM meeting_attendees x WHERE x.meeting_id=m.id AND x.status<>'declined') AS att_n FROM lists m LEFT JOIN clients c ON c.id=m.client_id
      WHERE m.kind='meeting' AND ${meetClient} AND ${between('m.meeting_at')}`).all(...cps)
      .filter((m) => meetVisible(m, u, hideBoss))
      .forEach((m) => ret('meeting', { id: m.id, title: m.title, isEvent: !!m.is_event, at: m.meeting_at, end: m.meeting_at + (m.duration_min || 60) * 60e3, clientId: m.client_id, clientName: m.client_name || '', location: m.location || m.city || '', ownerId: m.owner_id, shared: m.att_n > 0, invited: m.owner_id !== u.id && !!db.prepare('SELECT 1 FROM meeting_attendees WHERE meeting_id=? AND user_id=?').get(m.id, u.id), ...(m.video_room ? { video: true, videoRoom: m.video_room } : {}), myStatus: m.owner_id === u.id ? null : (db.prepare('SELECT status FROM meeting_attendees WHERE meeting_id=? AND user_id=?').get(m.id, u.id)?.status || null) }));
    // spotkania minione bez notatki (zaległe)
    if (opts.includeOverdue) {
      db.prepare(`SELECT m.*, c.name AS client_name FROM lists m LEFT JOIN clients c ON c.id=m.client_id
        WHERE m.kind='meeting' AND COALESCE(m.is_event,0)=0 AND ${meetClient} AND m.meeting_at + m.duration_min*60000 < ${t} AND m.meeting_at > ${t - 30 * 864e5}
        AND TRIM(m.note)='' AND NOT EXISTS (SELECT 1 FROM list_items x WHERE x.list_id=m.id AND x.done=1)`).all(...cps)
        .filter((m) => meetVisible(m, u, hideBoss))
        .forEach((m) => ret('meeting-nonote', { id: m.id, title: m.title, at: m.meeting_at, clientId: m.client_id, clientName: m.client_name || '', overdue: true }));
    }
    // moje listy zadań (bez klienta albo z klientem)
    if (!opts.owner && !opts.bok) {
      db.prepare(`SELECT li.*, l.title AS list_title, l.kind, l.client_id AS goal_client, c.name AS client_name FROM list_items li JOIN lists l ON l.id=li.list_id
        LEFT JOIN clients c ON c.id=COALESCE(li.client_id, l.client_id)
        WHERE (l.owner_id=? OR (l.kind='todo' AND li.id IN (SELECT item_id FROM item_people WHERE user_id=?))) AND l.kind IN ('todo','meeting') AND li.done=0 AND li.due_at IS NOT NULL AND (${between('li.due_at')} OR (${opts.includeOverdue ? 1 : 0} AND li.due_at<${t}))`).all(u.id, u.id)
        .forEach((i) => ret('task', { id: i.id, title: i.text, at: i.due_at, clientId: i.client_id || null, clientName: i.client_name || '', listTitle: i.list_title, overdue: i.due_at < t, color: i.color, src: 'list', listId: i.list_id }));
    }
    // cele klientów z terminem (miesiąc)
    db.prepare(`SELECT li.*, c.name AS client_name, c.id AS cid FROM list_items li JOIN lists l ON l.id=li.list_id JOIN clients c ON c.id=l.client_id
      WHERE l.kind='goals' AND ${cwT} AND li.done=0 AND li.due_at IS NOT NULL AND (${between('li.due_at')} OR (${opts.includeOverdue ? 1 : 0} AND li.due_at<${t}))`).all(...cps)
      .forEach((i) => ret('goal', { id: i.id, title: i.text, at: i.due_at, clientId: i.cid, clientName: i.client_name, overdue: i.due_at < t, src: 'goal', listId: i.list_id }));
    return ev.sort((a, b) => a.at - b.at);
  }

  /* ======================= Zespół: widok wszystkich (np. dla prezesa) ======================= */
  app.get('/api/team', auth, wrap((req, res) => {
    requireSection(req.user, 'team', false);
    const t = now();
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 7));
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const from = d0.getTime(); const to = from + days * 864e5; const past = from - days * 864e5;
    const hideM = hiddenFor(req.user);
    const users = db.prepare("SELECT id, name, login, role, is_admin, parent_id FROM users WHERE status<>'pending' AND hide_team=0 AND is_hub=0 ORDER BY name").all().filter((x) => !hideM.has(x.id));
    const kinds = visibleNoteKinds(req.user);
    const priv = isBoss(req.user); // Prezes: same liczby, bez treści notatek i bez kalendarzy osób
    const kq = priv ? '' : kinds.length ? `AND n.kind IN (${kinds.map((k) => `'${k}'`).join(',')})` : 'AND 0';
    const people = users.map((u) => {
      const q = (sql, ...p) => db.prepare(sql).get(...p).n;
      const meetings = db.prepare(`SELECT m.id, m.title, m.meeting_at, m.client_id, c.name AS client_name, c.city FROM lists m LEFT JOIN clients c ON c.id=m.client_id
        WHERE m.kind='meeting' AND COALESCE(m.is_event,0)=0 AND m.owner_id=? AND m.meeting_at BETWEEN ? AND ? ORDER BY m.meeting_at`).all(u.id, from, to);
      const last = db.prepare(`SELECT MAX(x) t FROM (SELECT MAX(created_at) x FROM client_notes WHERE author_id=@id UNION ALL SELECT MAX(updated_at) FROM lists WHERE owner_id=@id
        UNION ALL SELECT MAX(created_at) FROM offers WHERE owner_id=@id UNION ALL SELECT MAX(last_seen) FROM sessions WHERE user_id=@id)`).get({ id: u.id }).t;
      const route = db.prepare("SELECT id, title FROM routes WHERE owner_id=? AND status='active' AND archived=0").get(u.id);
      return {
        id: u.id, name: u.name, role: roleOf(u), parentId: u.parent_id || null,
        clients: q("SELECT COUNT(*) n FROM clients WHERE owner_id=? AND stage<>'lead'", u.id),
        leads: q("SELECT COUNT(*) n FROM clients WHERE owner_id=? AND stage='lead'", u.id),
        bokClients: q('SELECT COUNT(*) n FROM clients WHERE bok_id=?', u.id),
        overdue: q('SELECT COUNT(*) n FROM checklist_items i JOIN clients c ON c.id=i.client_id WHERE c.owner_id=? AND i.done=0 AND i.due_at<?', u.id, t)
          + q('SELECT COUNT(*) n FROM reminders r WHERE r.created_by=? AND r.done=0 AND r.remind_at<?', u.id, t - 3600e3),
        notes: q(`SELECT COUNT(*) n FROM client_notes n WHERE n.author_id=? AND n.created_at>? ${kq}`, u.id, past),
        offers: q('SELECT COUNT(*) n FROM offers WHERE owner_id=? AND created_at>?', u.id, past),
        meetingsDone: q("SELECT COUNT(*) n FROM lists WHERE kind='meeting' AND COALESCE(is_event,0)=0 AND owner_id=? AND meeting_at BETWEEN ? AND ?", u.id, past, t),
        meetings: meetings.map((m) => ({ id: m.id, title: m.title, at: m.meeting_at, clientId: m.client_id, clientName: m.client_name || '', city: m.city || '' })),
        meetingsPlanned: meetings.length,
        lastActive: last || null, route: route ? { id: route.id, title: route.title } : null,
      };
    });
    // ostatnie zdarzenia w firmie
    const feed = [];
    const um = userMap();
    if (!priv) db.prepare(`SELECT n.id, n.body, n.kind, n.created_at, n.author_id, c.id AS cid, c.name FROM client_notes n JOIN clients c ON c.id=n.client_id WHERE 1 ${kq} ORDER BY n.id DESC LIMIT 40`).all()
      .forEach((n) => feed.push({ type: n.kind === 'bok' ? 'bok' : 'note', at: n.created_at, userId: n.author_id, user: um.get(n.author_id)?.name || '–', clientId: n.cid, clientName: n.name, text: n.body.slice(0, 160) }));
    db.prepare("SELECT m.id, m.title, m.created_at, m.meeting_at, m.owner_id, c.id AS cid, c.name FROM lists m LEFT JOIN clients c ON c.id=m.client_id WHERE m.kind='meeting' AND COALESCE(m.is_event,0)=0 ORDER BY m.id DESC LIMIT 30").all().filter((m) => meetVisible(m, req.user, hideM))
      .forEach((m) => feed.push({ type: 'meeting', at: m.created_at, userId: m.owner_id, user: um.get(m.owner_id)?.name || '–', clientId: m.cid, clientName: m.name || '', text: `${m.title} – ${new Date(m.meeting_at).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`, meetingId: m.id }));
    db.prepare('SELECT id, number, client_name, client_id, owner_id, created_at FROM offers ORDER BY id DESC LIMIT 20').all().filter((o) => isAdmin(req.user) || o.owner_id === req.user.id) // oferty prywatne
      .forEach((o) => feed.push({ type: 'offer', at: o.created_at, userId: o.owner_id, user: um.get(o.owner_id)?.name || '–', clientId: o.client_id, clientName: o.client_name, text: `Oferta ${o.number}`, offerId: o.id }));
    db.prepare('SELECT id, number, client_name, client_id, created_by, created_at, status FROM complaints ORDER BY id DESC LIMIT 15').all()
      .forEach((k) => feed.push({ type: 'complaint', at: k.created_at, userId: k.created_by, user: um.get(k.created_by)?.name || '–', clientId: k.client_id, clientName: k.client_name, text: `Reklamacja ${k.number}${k.status === 'closed' ? ' (zamknięta)' : ''}` }));
    feed.sort((a, b) => b.at - a.at);
    res.json({ days, people, feed: feed.slice(0, 60), private: priv });
  }));

  app.get('/api/dashboard', auth, wrap((req, res) => {
    const u = req.user;
    const days = Math.min(60, Math.max(1, Number(req.query.days) || 7));
    const t = now();
    const startDay = new Date(); startDay.setHours(0, 0, 0, 0);
    const opts = { from: startDay.getTime(), to: startDay.getTime() + days * 864e5, includeOverdue: true, mine: req.query.scope !== 'team', owner: req.query.owner, bok: req.query.bok };
    const ev = collectEvents(u, opts);
    const users = userMap();
    let complaints = [];
    if (LEVEL[typeLevel(u, 'complaints')] > 0) {
      complaints = db.prepare("SELECT * FROM complaints WHERE status<>'closed' ORDER BY id DESC").all()
        .filter((k) => (u.role === 'bok' || scopeAll(u) || LEVEL[typeLevel(u, 'team')] > 0 ? complaintVisible(u, k) : complaintMine(u, k))).map((k) => complaintShape(k, users))
        .filter((k) => (!opts.mine || k.ownerId === u.id || k.bokId === u.id || k.assigneeId === u.id) && (!opts.owner || k.ownerId === Number(opts.owner)) && (!opts.bok || k.bokId === Number(opts.bok)));
    }
    const overdue = ev.filter((e) => e.overdue);
    const upcoming = ev.filter((e) => !e.overdue);
    const v = visibleWhere(u);
    const newClients = db.prepare(`SELECT COUNT(*) n FROM clients c WHERE ${v.sql} AND c.created_at>?`).get(...v.params, t - 30 * 864e5).n;
    res.json({
      overdue, meetings: upcoming.filter((e) => e.type === 'meeting'), tasks: upcoming.filter((e) => e.type === 'task' || e.type === 'goal'),
      reminders: upcoming.filter((e) => e.type === 'reminder'), complaints,
      kpis: { overdue: overdue.length, meetings: upcoming.filter((e) => e.type === 'meeting' && !e.isEvent).length, tasks: upcoming.filter((e) => e.type === 'task' || e.type === 'goal').length, complaints: complaints.length, newClients },
    });
  }));

  app.get('/api/calendar', auth, wrap((req, res) => {
    const from = Number(req.query.from) || now() - 31 * 864e5;
    const to = Number(req.query.to) || now() + 62 * 864e5;
    res.json(collectEvents(req.user, { from, to, includeOverdue: false, mine: req.query.scope === 'mine', owner: req.query.owner, bok: req.query.bok }));
  }));

  /* Oznaczanie zrobione / przesuwanie z Pulpitu */
  app.post('/api/events/done', auth, wrap((req, res) => {
    const { type, id } = req.body || {};
    if (type === 'reminder') {
      const r = db.prepare('SELECT r.*, c.owner_id, c.bok_id, c.stage FROM reminders r JOIN clients c ON c.id=r.client_id WHERE r.id=?').get(Number(id));
      guardClient(req.user, r && clientById(r.client_id), true);
      db.prepare('UPDATE reminders SET done=1 WHERE id=?').run(r.id);
    } else if (type === 'task' || type === 'goal') {
      const src = req.body.src;
      if (src === 'client') {
        const i = db.prepare('SELECT * FROM checklist_items WHERE id=?').get(Number(id));
        guardClient(req.user, i && clientById(i.client_id), true);
        db.prepare('UPDATE checklist_items SET done=1, done_at=? WHERE id=?').run(now(), i.id);
      } else {
        const i = db.prepare('SELECT li.*, l.owner_id, l.client_id AS lc, l.kind FROM list_items li JOIN lists l ON l.id=li.list_id WHERE li.id=?').get(Number(id));
        if (!i) throw new HttpError(404, 'Nie znaleziono');
        if (i.kind === 'goals') guardClient(req.user, clientById(i.lc), true);
        else if (i.owner_id !== req.user.id && !(i.kind === 'todo' && db.prepare('SELECT 1 FROM item_people WHERE item_id=? AND user_id=?').get(i.id, req.user.id))
          && (i.kind === 'todo' || !isAdmin(req.user))) throw new HttpError(403, 'Brak dostępu'); // listy zadań – prywatne (oznaczeni mogą odhaczyć)
        db.prepare('UPDATE list_items SET done=1, done_at=? WHERE id=?').run(now(), i.id);
      }
    } else throw new HttpError(400, 'Nieznany typ');
    res.json({ ok: true });
  }));
  app.post('/api/events/postpone', auth, wrap((req, res) => {
    const { type, id, src } = req.body || {};
    const at = Date.parse(req.body?.at);
    if (!Number.isFinite(at)) throw new HttpError(400, 'Nieprawidłowa data');
    if (type === 'reminder') {
      const r = db.prepare('SELECT * FROM reminders WHERE id=?').get(Number(id));
      guardClient(req.user, r && clientById(r.client_id), true);
      db.prepare('UPDATE reminders SET remind_at=?, sent=0, notified_overdue=0 WHERE id=?').run(at, r.id);
    } else if (src === 'client') {
      const i = db.prepare('SELECT * FROM checklist_items WHERE id=?').get(Number(id));
      guardClient(req.user, i && clientById(i.client_id), true);
      db.prepare('UPDATE checklist_items SET due_at=?, notified_remind=0, notified_overdue=0 WHERE id=?').run(at, i.id);
    } else {
      const i = db.prepare('SELECT li.*, l.owner_id, l.client_id AS lc, l.kind FROM list_items li JOIN lists l ON l.id=li.list_id WHERE li.id=?').get(Number(id));
      if (!i) throw new HttpError(404, 'Nie znaleziono');
      if (i.kind === 'goals') guardClient(req.user, clientById(i.lc), true);
      else if (i.owner_id !== req.user.id && (i.kind === 'todo' || !isAdmin(req.user))) throw new HttpError(403, 'Brak dostępu'); // listy zadań – prywatne
      db.prepare('UPDATE list_items SET due_at=?, notified_remind=0, notified_overdue=0 WHERE id=?').run(at, i.id);
    }
    res.json({ ok: true });
  }));

  /* ======================= Powiadomienia o terminach ======================= */
  const fmtHM = (ms) => { const d = new Date(ms); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const clientTargets = (c) => [...new Set([c.owner_id, c.bok_id].filter(Boolean))];
  /**
   * Komu należy przypomnienie (tylko ta jedna osoba dostaje powiadomienia):
   * autor, jeśli jest opiekunem albo opiekunem BOK klienta; w innym razie opiekun klienta; klient bez opiekuna → autor.
   * r: wiersz reminders + owner_id, bok_id klienta
   */
  const reminderTarget = (r) => (r.created_by && (r.created_by === r.owner_id || r.created_by === r.bok_id) ? r.created_by : r.owner_id || r.created_by || null);
  async function scheduler() {
    const t = now();
    try {
      // zadania klienta: przypomnienie przed terminem i „termin minął”
      for (const i of db.prepare(`SELECT i.*, c.name AS cname, c.owner_id, c.bok_id FROM checklist_items i JOIN clients c ON c.id=i.client_id
          WHERE i.done=0 AND i.due_at IS NOT NULL AND ((i.notified_remind=0 AND i.remind_before IS NOT NULL AND i.due_at - i.remind_before*60000 <= ? AND i.due_at > ?) OR (i.notified_overdue=0 AND i.due_at <= ?))`).all(t, t, t)) {
        const overdue = i.due_at <= t;
        db.prepare(`UPDATE checklist_items SET ${overdue ? 'notified_overdue=1, notified_remind=1' : 'notified_remind=1'} WHERE id=?`).run(i.id);
        if (overdue && i.due_at < t - 3 * 864e5) continue; // stare zaległości tylko w podsumowaniu
        for (const uid of clientTargets(i)) {
          await notifyUser(uid, overdue
            ? { title: `⚠ Termin minął · ${i.cname}`, body: `${i.text} (termin ${fmtHM(i.due_at)}). Dotknij, aby oznaczyć jako zrobione lub przesunąć.`, url: `/?client=${i.client_id}`, tag: `od-t-${i.id}` }
            : { title: `⏰ Zbliża się termin · ${i.cname}`, body: `${i.text} – ${fmtHM(i.due_at)}`, url: `/?client=${i.client_id}`, tag: `rm-t-${i.id}` });
        }
      }
      // zadania z list (Zadania, spotkania, cele)
      for (const i of db.prepare(`SELECT li.*, l.owner_id, l.kind, l.client_id AS lc, l.title AS ltitle FROM list_items li JOIN lists l ON l.id=li.list_id
          WHERE li.done=0 AND li.due_at IS NOT NULL AND ((li.notified_remind=0 AND li.remind_before IS NOT NULL AND li.due_at - li.remind_before*60000 <= ? AND li.due_at > ?) OR (li.notified_overdue=0 AND li.due_at <= ?))`).all(t, t, t)) {
        const overdue = i.due_at <= t;
        db.prepare(`UPDATE list_items SET ${overdue ? 'notified_overdue=1, notified_remind=1' : 'notified_remind=1'} WHERE id=?`).run(i.id);
        if (overdue && i.due_at < t - 3 * 864e5) continue;
        let targets = [i.owner_id];
        if (i.kind === 'todo') targets.push(...db.prepare('SELECT user_id FROM item_people WHERE item_id=?').all(i.id).map((x) => x.user_id)); // oznaczeni
        if (i.kind === 'goals' && i.lc) { const c = clientById(i.lc); if (c) targets = clientTargets(c); }
        for (const uid of [...new Set(targets)]) {
          await notifyUser(uid, overdue
            ? { title: '⚠ Termin minął', body: `${i.text} (${i.ltitle}, termin ${fmtHM(i.due_at)})`, url: '/?section=tasks', tag: `od-l-${i.id}` }
            : { title: '⏰ Zbliża się termin', body: `${i.text} – ${fmtHM(i.due_at)}`, url: '/?section=tasks', tag: `rm-l-${i.id}` });
        }
      }
      // reklamacje: przypomnienie przed terminem rozwiązania i „termin minął”
      for (const k of db.prepare(`SELECT k.*, c.name AS cname, c.owner_id, c.bok_id FROM complaints k LEFT JOIN clients c ON c.id=k.client_id
          WHERE k.status<>'closed' AND k.due_at IS NOT NULL AND ((k.notified_remind=0 AND k.remind_before IS NOT NULL AND k.due_at - k.remind_before*60000 <= ? AND k.due_at > ?) OR (k.notified_overdue=0 AND k.due_at <= ?))`).all(t, t, t)) {
        const overdue = k.due_at <= t;
        db.prepare(`UPDATE complaints SET ${overdue ? 'notified_overdue=1, notified_remind=1' : 'notified_remind=1'} WHERE id=?`).run(k.id);
        if (overdue && k.due_at < t - 3 * 864e5) continue;
        const to = [...new Set([k.assignee_id, k.owner_id, k.bok_id].filter(Boolean))];
        for (const uid of to) {
          await notifyUser(uid, overdue
            ? { title: `⚠ Termin reklamacji minął · ${k.cname || k.client_name}`, body: `${k.number}: ${k.description.slice(0, 120)}`, url: `/?section=complaints&complaint=${k.id}`, tag: `od-k-${k.id}` }
            : { title: `⏰ Zbliża się termin reklamacji · ${k.cname || k.client_name}`, body: `${k.number} – do ${fmtHM(k.due_at)}`, url: `/?section=complaints&complaint=${k.id}`, tag: `rm-k-${k.id}` });
        }
      }
      // przypomnienia bez reakcji (1 godz. po czasie)
      for (const r of db.prepare(`SELECT r.*, c.name AS cname, c.owner_id, c.bok_id FROM reminders r JOIN clients c ON c.id=r.client_id
          WHERE r.done=0 AND r.notified_overdue=0 AND r.remind_at <= ?`).all(t - 3600e3)) {
        db.prepare('UPDATE reminders SET notified_overdue=1 WHERE id=?').run(r.id);
        if (r.remind_at < t - 3 * 864e5) continue;
        const to = [reminderTarget(r)].filter(Boolean); // tylko osoba, do której przypomnienie jest przypisane
        for (const uid of to) {
          await notifyUser(uid, { title: `⚠ Przypomnienie bez reakcji · ${r.cname}`, body: `${r.title} (${fmtHM(r.remind_at)}). Oznacz jako zrobione albo przesuń.`, url: `/?client=${r.client_id}`, tag: `od-r-${r.id}` });
        }
      }
    } catch (e) { console.error('scheduler v2', e); }
  }
  setInterval(scheduler, 60e3);
  setTimeout(scheduler, 15e3);

  /* Poranne podsumowanie (codziennie o 8:00, strefa TZ serwera) */
  let lastDigestDay = '';
  async function digest() {
    const d = new Date();
    const day = d.toISOString().slice(0, 10);
    if (d.getHours() !== 8 || lastDigestDay === day || getSetting('digest_day', '') === day) return;
    lastDigestDay = day; setSetting('digest_day', day);
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const users = db.prepare('SELECT * FROM users WHERE id IN (SELECT DISTINCT user_id FROM push_subscriptions)').all();
    for (const u of users) {
      try {
        const ev = collectEvents(u, { from: start.getTime(), to: start.getTime() + 864e5, includeOverdue: true, mine: true });
        const od = ev.filter((e) => e.overdue).length;
        const meet = ev.filter((e) => e.type === 'meeting');
        const tasks = ev.filter((e) => !e.overdue && (e.type === 'task' || e.type === 'goal' || e.type === 'reminder')).length;
        if (!od && !meet.length && !tasks) continue;
        const first = meet[0] ? ` Najbliższe: ${fmtHM(meet[0].at).slice(6)} ${meet[0].title}.` : '';
        await notifyUser(u.id, { title: `☀ Twój dzień: ${meet.length} spotk., ${tasks} zadań`, body: `Zaległe: ${od}.${first}`, url: '/', tag: 'digest' });
      } catch (e) { console.error('digest', e.message); }
    }
  }
  setInterval(digest, 5 * 60e3);

  return {
    lateMigrate,
    guardClient, canSeeClient, canEditClient, isAdmin, isBoss, bossIds, mgmtIds, hiddenFor, meetVisible, visibleWhere, ensureCategory, roleOf, getConfig, typeLevel, feature,
    clientById, applyTaskFields, reminderTarget, rolesList, roleKeys, LEVEL_OF: LEVEL, noteLevel, visibleNoteKinds, requireSection, scopeAll, notifyMentions, getSetting, setSetting, LEVEL,
  };
};
