'use strict';
/**
 * Newsy: informacje ze świata i z branży oraz o konkurencji. Wrzucają je agenci (konektor Claude: add_news w panelu, news.js)
 * i ludzie z CRM-u. Czytają wszyscy zalogowani. Tylko Polkrys CRM – w RTM CRM tej sekcji nie ma (decyzja użytkownika).
 *  GET    /api/news?kind=world|comp&topic=&firm=&q=&from=&to=&fresh=1&before=<dzień>:<id>&limit=   najnowsze (data informacji) na górze
 *  GET    /api/news/unread        ile nowych
 *  POST   /api/news/seen          { id }  przeczytane do tego numeru
 *  GET    /api/news/guide         działy, obserwowane firmy, ostatnie tytuły (dla agentów)
 *  POST   /api/news               { items: [{ kind, topic, firm, title, summary, impact, url, source, day }] }  (do 30) – powtórki pomija
 *  DELETE /api/news/:id           autor albo administrator; wpis zostaje ukryty, żeby agent nie dodał go drugi raz
 *  GET    /api/news/:id/img       miniatura ze strony artykułu, pobrana przez serwer (news-img.js)
 *  POST   /api/news/scope         { text }  kogo ma szukać agent poza listą (administrator)
 *  POST   /api/news/firms         { name, www }      DELETE /api/news/firms/:id      (administrator)
 */
const KINDS = {
  world: { name: 'Świat i branża', topics: { branza: 'Opakowania', surowce: 'Surowce i ceny', prawo: 'Przepisy', gastro: 'Gastronomia i handel', rynek: 'Gospodarka', targi: 'Targi i wydarzenia', swiat: 'Ze świata' } },
  comp: { name: 'Konkurencja', topics: { produkty: 'Nowe produkty', ceny: 'Ceny i promocje', inwestycje: 'Inwestycje i zmiany', klienci: 'Klienci i przetargi', inne: 'Inne' } },
};
// Kogo ma śledzić agent od konkurencji. Zakres (zdanie) zmienia administrator w Newsach; lista na start: firmy, które na swoich stronach
// podają się za producentów kartonów na pizzę albo tacek (sprawdzone 24.12.2026) – wpisana raz, potem rządzi nią administrator.
const SCOPE = 'Wszyscy producenci kartonów na pizzę i tacek papierowych z Polski';
// Każda partia wchodzi raz: nowe firmy dopisuj jako kolejną partię, usunięte przez administratora nie wrócą.
const START = [[['ABC-PAK', 'www.abcpak.pl'], ['AMK Group', 'amk-group.pl'], ['Chmura', 'chmurasp.pl'], ['Gielek', 'gielek.pl'], ['Grandbox', 'grandbox.com.pl'], ['Grembox', 'grembox.pl'], ['Karbox', 'karbox.com.pl'], ['Kartform', 'kartform.pl'],
  ['KartonExpert', 'kartonexpert.pl'], ['Kartony na Pizzę', 'kartonynapizze.pl'], ['KMP BOX', 'kmpbox.pl'], ['Mikfol', 'opakowania-mikfol.pl'], ['Omega Packaging', 'omegaopakowania.pl'], ['Opakowania Optima', 'opakowania-optima.pl'], ['POL-MAK', 'pol-mak.com.pl'], ['Pudmax', 'pudmax.pl'], ['Steba', 'http://www.steba.pl/']],
  [['BART', 'bart-packaging.pl'], ['UltraBox', 'ultrabox.com.pl'], ['VPK', 'https://vpkgroup.com/pl']]];
const HOW = ['Konkurencja to każda firma, która pasuje do „scope”, a nie tylko firmy z listy „firms”. Lista to punkt wyjścia.',
  '1) Sprawdź każdą firmę z „firms”: jej stronę (aktualności, nowe produkty, promocje), wiadomości i publiczne media społecznościowe.',
  '2) Osobno szukaj w internecie całej branży według „scope”, różnymi słowami (np. producent kartonów na pizzę, pudełka na pizzę z nadrukiem, producent tacek papierowych, tacki do frytek i zapiekanek): nowi producenci, inwestycje, przejęcia, dotacje, przetargi, ceny, nowe produkty.',
  '3) Firmę spoza listy też dodawaj: w „firm” wpisz jej nazwę, a w treści miejscowość i co produkuje. Nowo odkrytego producenta opisz raz, z tematem „inne”.',
  'Pomiń samą Grupę Polkrys (Polkrys, RTM) oraz hurtownie, które niczego nie produkują. Gdy strona nie podaje daty, wpisz dzisiejszą i zaznacz to w treści. Gdy nic nowego nie ma, nie dodawaj nic na siłę.'].join('\n');
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PER_DAY = 150; // ochrona przed zapętlonym agentem

module.exports = function news({ app, db, auth, wrap, HttpError, now, isAdmin, DATA_DIR }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS news (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, topic TEXT NOT NULL, firm TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', impact TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', day TEXT NOT NULL, url_key TEXT NOT NULL DEFAULT '', title_key TEXT NOT NULL, norm TEXT NOT NULL, user_id INTEGER, author TEXT NOT NULL DEFAULT '', agent INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS news_day ON news(day DESC, id DESC);
    CREATE INDEX IF NOT EXISTS news_url ON news(url_key);
    CREATE TABLE IF NOT EXISTS news_seen (user_id INTEGER PRIMARY KEY, last_id INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS news_firms (id INTEGER PRIMARY KEY, name TEXT NOT NULL, norm TEXT NOT NULL UNIQUE, www TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS news_conf (k TEXT PRIMARY KEY, v TEXT NOT NULL);
  `);
  const IMG = require('./news-img')({ app, db, auth, wrap, HttpError, now, DATA_DIR });
  const txt = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);
  const line = (v, max) => txt(v, max * 2).replace(/\s+/g, ' ').slice(0, max);
  const norm = (s) => String(s || '').toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const key = (s) => norm(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const today = (add = 0) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date(now() + add * 86400e3));
  const realDay = (d) => DAY.test(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`)) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;
  const link = (v) => {
    const s = txt(v, 1500); if (!s) return '';
    let u; try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { throw new HttpError(400, 'Zły adres strony'); }
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.') || u.username || u.password) throw new HttpError(400, 'Zły adres strony');
    return u.href;
  };
  const urlKey = (h) => {
    if (!h) return ''; const u = new URL(h);
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_|ref$|source$)/i.test(k)) u.searchParams.delete(k);
    u.searchParams.sort(); const p = u.pathname.replace(/\/+$/, '');
    return !p && !u.search ? '' : `${u.hostname.replace(/^www\./, '')}${p}${u.search}`.toLowerCase(); // sama strona główna nie odróżnia informacji
  };
  const firms = () => db.prepare('SELECT id, name, www FROM news_firms ORDER BY norm').all();
  const conf = (k) => db.prepare('SELECT v FROM news_conf WHERE k=?').get(k)?.v; const setConf = (k, v) => db.prepare('INSERT INTO news_conf (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, v);
  const scope = () => conf('scope') || SCOPE;
  db.transaction(() => {
    const done = Number(conf('start')) || 0; if (done >= START.length) return; setConf('start', String(START.length));
    for (const [n, w] of START.slice(done).flat()) db.prepare('INSERT OR IGNORE INTO news_firms (name,norm,www,created_at) VALUES (?,?,?,?)').run(n, key(n), link(w), now());
  })();
  // kto wchodzi pierwszy raz, dostaje jako „nowe” tylko ostatnie 7 dni
  const seenOf = (u) => db.prepare('SELECT last_id FROM news_seen WHERE user_id=?').get(u.id)?.last_id ?? db.prepare('SELECT COALESCE(MAX(id),0) n FROM news WHERE created_at<?').get(now() - 7 * 86400e3).n;
  const FRESH = 'id>? AND NOT (agent=0 AND COALESCE(user_id,0)=?)';
  const canDel = (r, u) => r.user_id === u.id || isAdmin(u);

  app.get('/api/news/unread', auth, wrap((req, res) => {
    res.json({ count: db.prepare(`SELECT COUNT(*) n FROM news WHERE hidden=0 AND ${FRESH}`).get(seenOf(req.user), req.user.id).n });
  }));
  app.post('/api/news/seen', auth, wrap((req, res) => {
    const top = db.prepare('SELECT COALESCE(MAX(id),0) n FROM news').get().n; const id = Math.min(Number(req.body?.id) || 0, top);
    if (id > 0) db.prepare('INSERT INTO news_seen (user_id,last_id) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET last_id=MAX(last_id,excluded.last_id)').run(req.user.id, id);
    res.json({ ok: true });
  }));
  app.get('/api/news/guide', auth, wrap((req, res) => {
    res.json({ today: today(), kinds: KINDS, scope: scope(), jak_szukac_konkurencji: HOW, firms: firms().map((f) => ({ name: f.name, www: f.www })),
      recent: db.prepare('SELECT day, kind, firm, title, url FROM news WHERE created_at>? OR day>=? ORDER BY id DESC LIMIT 150').all(now() - 30 * 86400e3, today(-30)) });
  }));

  app.get('/api/news', auth, wrap((req, res) => {
    const q = req.query; const seen = /^\d+$/.test(q.since || '') ? Number(q.since) : seenOf(req.user);
    const kind = KINDS[q.kind] ? q.kind : ''; const w = ['hidden=0']; const a = [];
    if (kind) { w.push('kind=?'); a.push(kind); }
    if (realDay(String(q.from || ''))) { w.push('day>=?'); a.push(q.from); }
    if (realDay(String(q.to || ''))) { w.push('day<=?'); a.push(q.to); }
    for (const t of norm(line(q.q, 100)).split(' ').filter(Boolean)) { w.push("norm LIKE ? ESCAPE '\\'"); a.push(`%${t.replace(/[\\%_]/g, '\\$&')}%`); }
    if (q.fresh === '1') { w.push(FRESH); a.push(seen, req.user.id); }
    const base = w.join(' AND ');
    const topics = db.prepare(`SELECT kind, topic, COUNT(*) n FROM news WHERE ${base} GROUP BY kind, topic`).all(...a);
    const byFirm = db.prepare(`SELECT firm, COUNT(*) n FROM news WHERE ${base} AND firm<>'' GROUP BY firm ORDER BY n DESC, firm`).all(...a);
    if (q.topic) { w.push('topic=?'); a.push(line(q.topic, 40)); }
    if (q.firm) { w.push('firm=?'); a.push(line(q.firm, 120)); }
    const total = db.prepare(`SELECT COUNT(*) n FROM news WHERE ${w.join(' AND ')}`).get(...a).n;
    const m = String(q.before || '').match(/^(\d{4}-\d{2}-\d{2}):(\d+)$/); if (m) { w.push('(day<? OR (day=? AND id<?))'); a.push(m[1], m[1], Number(m[2])); }
    const lim = Math.min(Math.max(Number(q.limit) || 40, 1), 100);
    const rows = db.prepare(`SELECT * FROM news WHERE ${w.join(' AND ')} ORDER BY day DESC, id DESC LIMIT ?`).all(...a, lim + 1);
    res.json({ today: today(), yesterday: today(-1), kinds: KINDS, total, more: rows.length > lim, since: seen, top: db.prepare('SELECT COALESCE(MAX(id),0) n FROM news').get().n,
      fresh: db.prepare(`SELECT COUNT(*) n FROM news WHERE hidden=0 AND ${FRESH}`).get(seen, req.user.id).n, topics, byFirm, firms: firms(), scope: scope(), canFirms: isAdmin(req.user),
      items: rows.slice(0, lim).map((r) => ({ id: r.id, kind: r.kind, topic: r.topic, firm: r.firm, title: r.title, summary: r.summary, impact: r.impact, url: r.url, source: r.source, day: r.day, author: r.author, img: IMG.state(r), agent: !!r.agent, at: r.created_at, fresh: r.id > seen && !(!r.agent && r.user_id === req.user.id), canDel: canDel(r, req.user) })) });
  }));

  const add = db.transaction((list, u, agent) => {
    const known = new Map(firms().map((f) => [key(f.name), f.name])); const out = [];
    let left = PER_DAY - db.prepare('SELECT COUNT(*) n FROM news WHERE user_id=? AND created_at>?').get(u.id, now() - 86400e3).n;
    list.forEach((x, i) => {
      const n = i + 1; const title = line(x?.title, 200);
      try {
        const kind = KINDS[x?.kind] ? x.kind : ''; if (!kind) throw new HttpError(400, 'Dział: world (świat i branża) albo comp (konkurencja)');
        if (title.length < 5) throw new HttpError(400, 'Podaj tytuł');
        const topic = KINDS[kind].topics[x.topic] ? x.topic : kind === 'world' ? 'branza' : 'inne';
        let firm = line(x.firm, 120); firm = known.get(key(firm)) || firm; if (kind === 'comp' && !firm) throw new HttpError(400, 'Podaj, której firmy dotyczy informacja');
        const day = x.day ? String(x.day).slice(0, 10) : today(); if (!realDay(day)) throw new HttpError(400, 'Zła data (RRRR-MM-DD)'); if (day > today()) throw new HttpError(400, 'Data informacji jest z przyszłości – podaj dzień publikacji');
        const url = link(x.url); if (agent && !url) throw new HttpError(400, 'Podaj adres źródła'); const uk = urlKey(url); const tk = key(title);
        const dup = (uk && db.prepare('SELECT id FROM news WHERE url_key=? AND kind=? AND firm=? AND hidden<=?').get(uk, kind, firm, agent ? 1 : 0)) || db.prepare('SELECT id FROM news WHERE title_key=? AND day>=? AND hidden<=?').get(tk, today(-120), agent ? 1 : 0);
        if (dup) { out.push({ n, status: 'powtórka', title }); return; }
        if (left-- <= 0) throw new HttpError(429, `Limit ${PER_DAY} informacji na dobę`);
        const summary = txt(x.summary, 2500); const impact = txt(x.impact, 600); const source = line(x.source, 80) || (url ? new URL(url).hostname.replace(/^www\./, '') : '');
        const id = db.prepare('INSERT INTO news (kind,topic,firm,title,summary,impact,url,source,day,url_key,title_key,norm,user_id,author,agent,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(kind, topic, firm, title, summary, impact, url, source, day, uk, tk, norm([title, firm, source, summary, impact].join(' ')), u.id, u.name || '', agent ? 1 : 0, now()).lastInsertRowid;
        out.push({ n, status: 'dodano', id: Number(id), title });
      } catch (e) { if (!e.status) throw e; out.push({ n, status: 'błąd', title, error: e.message }); }
    });
    return out;
  });
  app.post('/api/news', auth, wrap((req, res) => {
    const list = Array.isArray(req.body?.items) ? req.body.items : []; if (!list.length) throw new HttpError(400, 'Brak informacji do dodania'); if (list.length > 30) throw new HttpError(400, 'Najwyżej 30 informacji naraz');
    const results = add(list, req.user, !!req.hub); IMG.pump(); const c = (s) => results.filter((r) => r.status === s).length;
    res.json({ added: c('dodano'), duplicates: c('powtórka'), errors: c('błąd'), results });
  }));

  /* obserwowane firmy: lista dla agenta od konkurencji */
  const adm = (req) => { if (!isAdmin(req.user)) throw new HttpError(403, 'Listę firm zmienia administrator'); };
  app.post('/api/news/scope', auth, wrap((req, res) => { adm(req); setConf('scope', line(req.body?.text, 500)); res.json({ scope: scope() }); })); // puste = tekst na start
  app.post('/api/news/firms', auth, wrap((req, res) => {
    adm(req); const name = line(req.body?.name, 120); if (key(name).length < 2) throw new HttpError(400, 'Podaj nazwę firmy'); const www = link(req.body?.www);
    if (db.prepare('SELECT 1 FROM news_firms WHERE norm=?').get(key(name))) throw new HttpError(409, 'Ta firma jest już na liście');
    if (firms().length >= 100) throw new HttpError(400, 'Najwyżej 100 firm');
    db.prepare('INSERT INTO news_firms (name,norm,www,created_at) VALUES (?,?,?,?)').run(name, key(name), www, now()); res.json({ firms: firms() });
  }));
  app.delete('/api/news/firms/:id', auth, wrap((req, res) => { adm(req); db.prepare('DELETE FROM news_firms WHERE id=?').run(Number(req.params.id)); res.json({ firms: firms() }); }));
  app.delete('/api/news/:id', auth, wrap((req, res) => {
    const r = db.prepare('SELECT * FROM news WHERE id=? AND hidden=0').get(Number(req.params.id)); if (!r) throw new HttpError(404, 'Nie ma takiej informacji');
    if (!canDel(r, req.user)) throw new HttpError(403, 'Usunąć może autor albo administrator'); db.prepare('UPDATE news SET hidden=1 WHERE id=?').run(r.id); IMG.drop(r); res.json({ ok: true });
  }));
};
