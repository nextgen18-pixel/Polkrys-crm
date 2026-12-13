'use strict';
/* Pamięć asystenta (między rozmowami) i zadania cykliczne („codziennie o 8:00 znajdź mi 3 nowe pizzerie…”).
   Każdy widzi i zmienia tylko swoje. Zadanie uruchamia się w imieniu osoby, która je ustawiła, z jej uprawnieniami;
   zmiany w CRM-ie, które z niego wynikną, czekają w rozmowie na zatwierdzenie. Wynik: rozmowa „Zadanie: …”,
   w CRM-ie powiadomienie push, w panelu znacznik na przycisku asystenta. */
const WZ = 'Europe/Warsaw';
const REP = { daily: 'codziennie', weekdays: 'w dni robocze', weekly: 'co tydzień', monthly: 'co miesiąc', once: 'jednorazowo' };
const DOW = ['', 'pon', 'wt', 'śr', 'czw', 'pt', 'sob', 'nd'];

module.exports = function agentJobs({ db, now, str, HttpError, out, S, prefKey, crm, KRIS, coName, deps }) {
  db.exec(`CREATE TABLE IF NOT EXISTS agent_memory (id INTEGER PRIMARY KEY, owner TEXT NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS agent_memory_owner ON agent_memory(owner);
    CREATE TABLE IF NOT EXISTS agent_jobs (id INTEGER PRIMARY KEY, owner TEXT NOT NULL, who TEXT NOT NULL, title TEXT NOT NULL, prompt TEXT NOT NULL,
      rep TEXT NOT NULL, time TEXT NOT NULL, dows TEXT NOT NULL DEFAULT '', dom INTEGER, date TEXT, next_at INTEGER, last_at INTEGER, last_status TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1, conv_id INTEGER, created_at INTEGER NOT NULL);`);
  if (!db.prepare('PRAGMA table_info(agent_conv)').all().some((c) => c.name === 'unread')) db.exec('ALTER TABLE agent_conv ADD COLUMN unread INTEGER NOT NULL DEFAULT 0');

  /* ---------- czas w strefie Europe/Warsaw ---------- */
  const F = new Intl.DateTimeFormat('en-CA', { timeZone: WZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const parts = (t) => { const o = Object.fromEntries(F.formatToParts(new Date(t)).map((p) => [p.type, p.value])); return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, mi: +o.minute }; };
  const wts = (y, m, d, h, mi) => { const want = Date.UTC(y, m - 1, d, h, mi); let t = want; for (let k = 0; k < 3; k++) { const p = parts(t); t += want - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi); } return t; };
  function nextRun(j, from) {
    const [h, mi] = j.time.split(':').map(Number);
    if (j.rep === 'once') { const [y, m, d] = j.date.split('-').map(Number); const t = wts(y, m, d, h, mi); return t > from ? t : null; }
    const p0 = parts(from);
    const dows = j.dows ? j.dows.split(',').map(Number) : [];
    for (let i = 0; i < 400; i++) {
      const u = new Date(Date.UTC(p0.y, p0.m - 1, p0.d + i));
      const y = u.getUTCFullYear(); const m = u.getUTCMonth() + 1; const d = u.getUTCDate(); const wd = u.getUTCDay() || 7;
      const ok = j.rep === 'daily' || (j.rep === 'weekdays' && wd <= 5) || (j.rep === 'weekly' && dows.includes(wd)) || (j.rep === 'monthly' && d === (j.dom || 1));
      if (!ok) continue;
      const t = wts(y, m, d, h, mi);
      if (t > from) return t;
    }
    return null;
  }
  const fmtT = (t) => (t ? new Intl.DateTimeFormat('pl-PL', { timeZone: WZ, weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(t)) : '–');
  const when = (j) => `${REP[j.rep]}${j.rep === 'weekly' ? ` (${j.dows.split(',').map((x) => DOW[x]).join(', ')})` : ''}${j.rep === 'monthly' ? ` (${j.dom}. dnia)` : ''}${j.rep === 'once' ? ` ${j.date}` : ''} o ${j.time}`;
  const jobShape = (j) => ({ id: j.id, title: j.title, prompt: j.prompt, when: when(j), next: fmtT(j.next_at), last: j.last_at ? `${fmtT(j.last_at)}${j.last_status ? ` – ${j.last_status}` : ''}` : '', active: !!j.active, conv: j.conv_id });

  function parseJob(i) {
    const rep = REP[i.repeat] ? i.repeat : null;
    if (!rep) throw new HttpError(400, `repeat: ${Object.keys(REP).join(', ')}`);
    const time = /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(i.time || '')) ? String(i.time).padStart(5, '0') : null;
    if (!time) throw new HttpError(400, 'time: GG:MM (czas polski)');
    const dows = rep === 'weekly' ? [...new Set((Array.isArray(i.days_of_week) ? i.days_of_week : []).map(Number).filter((x) => x >= 1 && x <= 7))].sort().join(',') : '';
    if (rep === 'weekly' && !dows) throw new HttpError(400, 'days_of_week: dni tygodnia 1–7 (1 = poniedziałek)');
    const dom = rep === 'monthly' ? Math.min(28, Math.max(1, Number(i.day_of_month) || 1)) : null;
    const date = rep === 'once' ? (/^\d{4}-\d\d-\d\d$/.test(String(i.date || '')) ? i.date : null) : null;
    if (rep === 'once' && !date) throw new HttpError(400, 'date: RRRR-MM-DD');
    const title = str(i.title, 80).trim(); const prompt = str(i.prompt, 3000).trim();
    if (!title || !prompt) throw new HttpError(400, 'Podaj title i prompt (pełne polecenie, które wykonasz o tej porze)');
    const j = { rep, time, dows, dom, date, title, prompt };
    j.next_at = nextRun(j, now());
    if (!j.next_at) throw new HttpError(400, 'Ten termin już minął');
    return j;
  }
  const MAX_JOBS = 20; const MAX_MEM = 60;
  const myJobs = (who) => db.prepare('SELECT * FROM agent_jobs WHERE owner=? ORDER BY id').all(prefKey(who));
  function addJob(who, j) {
    if (myJobs(who).length >= MAX_JOBS) throw new HttpError(400, `Maksymalnie ${MAX_JOBS} zadań cyklicznych na osobę – usuń któreś`);
    const slim = { kind: who.kind, co: who.co, uid: who.uid, name: who.name, login: who.login, level: who.level, view: !!who.view };
    const r = db.prepare('INSERT INTO agent_jobs (owner,who,title,prompt,rep,time,dows,dom,date,next_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(prefKey(who), JSON.stringify(slim), j.title, j.prompt, j.rep, j.time, j.dows, j.dom, j.date, j.next_at, now());
    return db.prepare('SELECT * FROM agent_jobs WHERE id=?').get(r.lastInsertRowid);
  }
  const jobOf = (id, who) => { const j = db.prepare('SELECT * FROM agent_jobs WHERE id=?').get(Number(id)); if (!j || j.owner !== prefKey(who)) throw new HttpError(404, 'Nie ma takiego zadania'); return j; };
  const memOf = (who) => db.prepare('SELECT id, text FROM agent_memory WHERE owner=? ORDER BY id').all(prefKey(who));
  // wiedza firmowa: zasady dla wszystkich w danej firmie (np. słownik surowców, oznaczenia kartonów); zapisuje administrator CRM-u albo panel
  const MEM_LEN = 2000; const MAX_CO_MEM = 80;
  const coMemOf = (co) => db.prepare('SELECT id, text FROM agent_memory WHERE owner=? ORDER BY id').all(`co:${co}`);
  const cosOf = (who) => (who?.kind === 'crm' ? [who.co] : ['pk', 'rtm']);
  const canCompany = (who) => (who?.kind === 'panel' && !!who.admin) || (who?.kind === 'crm' && !!who.isAdmin);
  function remember(who, text, company) {
    const raw = String(text || '').trim();
    if (raw.length > MEM_LEN) throw new HttpError(400, `text: najwyżej ${MEM_LEN} znaków (podano ${raw.length}) – podziel na kilka wpisów`);
    const t = str(raw, MEM_LEN).trim();
    if (!t) throw new HttpError(400, 'text: co zapamiętać');
    if (company) {
      if (!canCompany(who)) throw new HttpError(403, 'Wiedzę firmową zapisuje tylko administrator – zapisz to w swojej pamięci (bez company)');
      const co = who.kind === 'crm' ? who.co : company;
      if (!['pk', 'rtm'].includes(co)) throw new HttpError(400, 'company: pk albo rtm');
      if (coMemOf(co).length >= MAX_CO_MEM) throw new HttpError(400, `Wiedza firmowa jest pełna (${MAX_CO_MEM} wpisów) – usuń coś (forget)`);
      return Number(db.prepare('INSERT INTO agent_memory (owner,text,created_at) VALUES (?,?,?)').run(`co:${co}`, t, now()).lastInsertRowid);
    }
    if (memOf(who).length >= MAX_MEM) throw new HttpError(400, `Pamięć jest pełna (${MAX_MEM} wpisów) – usuń coś (forget)`);
    return Number(db.prepare('INSERT INTO agent_memory (owner,text,created_at) VALUES (?,?,?)').run(prefKey(who), t, now()).lastInsertRowid);
  }

  /* ---------- narzędzia ---------- */
  const READ = {
    async remember({ text, company }, who) { const id = remember(who, text, company); return company ? `Zapisane w wiedzy firmowej (#${id}) – stosujesz to w rozmowach z każdym w tej firmie.` : `Zapamiętane (#${id}). Użytkownik widzi i usuwa pamięć w ustawieniach asystenta.`; },
    async forget({ id }, who) {
      let r = db.prepare('DELETE FROM agent_memory WHERE id=? AND owner=?').run(Number(id), prefKey(who));
      if (!r.changes && canCompany(who)) r = db.prepare(`DELETE FROM agent_memory WHERE id=? AND owner IN (${cosOf(who).map(() => '?').join(',')})`).run(Number(id), ...cosOf(who).map((c) => `co:${c}`));
      return r.changes ? `Usunięte #${id}` : `Nie ma wpisu #${id}`;
    },
    async list_scheduled({}, who) { return out(myJobs(who).map(jobShape)); },
  };
  const ACT = {
    schedule_task: {
      icon: '⏰', label: 'Zadanie cykliczne',
      async prepare(i, who) {
        if (who.view) throw new HttpError(403, 'Konto „Tylko podgląd” nie ustawia zadań');
        const j = parseJob(i);
        return { input: j, summary: `${j.title}\nKiedy: ${when(j)} (pierwszy raz: ${fmtT(j.next_at)})\nPolecenie: ${j.prompt}\nWynik dostaniesz jako rozmowę „Zadanie: ${j.title}”${who.kind === 'crm' ? ' i powiadomienie na telefonie' : ''}. Zmiany w CRM-ie z tego zadania i tak poczekają na Twoje zatwierdzenie.` };
      },
      async run(i, ctx) { const j = addJob(ctx.who, { ...i, next_at: nextRun(i, now()) || i.next_at }); return `Zadanie #${j.id} „${j.title}” ustawione – ${when(j)}, najbliżej: ${fmtT(j.next_at)}`; },
    },
    cancel_task: {
      icon: '⏰', label: 'Usunięcie zadania cyklicznego',
      async prepare(i, who) { const j = jobOf(i.id, who); return { input: { id: j.id }, summary: `Usunąć zadanie #${j.id} „${j.title}” (${when(j)})?` }; },
      async run(i, ctx) { jobOf(i.id, ctx.who); db.prepare('DELETE FROM agent_jobs WHERE id=?').run(i.id); return `Zadanie #${i.id} usunięte`; },
    },
  };
  const TOOLS = [
    { name: 'remember', description: 'company (tylko administrator): zapis w WIEDZY FIRMOWEJ, którą stosujesz w rozmowach z każdym w firmie – np. słownik surowców i oznaczeń („karton biały = EBSK, surowiec z białym testlinerem …”), zasady wycen; użyj, gdy administrator mówi „zapamiętaj dla wszystkich / dla firmy”. Bez company: ' + 'Zapamiętuje na stałe (między rozmowami) fakt lub preferencję tej osoby, np. „Bagstar zawsze dostaje 5% rabatu”, „pisz krótko”, „moje miasto: Olsztyn”. Używaj, gdy ktoś prosi „zapamiętaj” albo poda trwałą preferencję. Nie zapisuj haseł ani danych wrażliwych.', input_schema: S({ text: { type: 'string', description: 'do 2000 znaków' }, company: { type: 'string', enum: ['pk', 'rtm'], description: 'tylko administrator: zapis w wiedzy firmowej tej firmy (w oknie CRM-u – firma tego CRM-u)' } }, ['text']) },
    { name: 'forget', description: 'Usuwa wpis z pamięci (id z listy „Pamięć” w kontekście).', input_schema: S({ id: { type: 'integer' } }, ['id']) },
    { name: 'list_scheduled', description: 'Lista zadań cyklicznych tej osoby (co, kiedy, najbliższe uruchomienie).', input_schema: S({}) },
    { name: 'schedule_task', description: 'AKCJA (wymaga zatwierdzenia): zadanie cykliczne albo jednorazowe – o podanej porze wykonasz polecenie prompt w imieniu tej osoby i dasz znać (rozmowa „Zadanie: …”, w CRM-ie powiadomienie push). Np. „codziennie o 8:00 znajdź 3 nowe pizzerie w Olsztynie i zaproponuj dodanie ich jako potencjalnych klientów”, „w dni robocze o 7:30 poranny brief: spotkania z kalendarza, zaległe przypomnienia, oferty bez odpowiedzi”, „przed spotkaniami: karta klienta”. prompt pisz jako pełne, samodzielne polecenie. Czas polski.',
      input_schema: S({ title: { type: 'string', description: 'krótka nazwa, np. „Poranny brief”' }, prompt: { type: 'string' }, repeat: { type: 'string', enum: Object.keys(REP) }, time: { type: 'string', description: 'GG:MM' },
        days_of_week: { type: 'array', items: { type: 'integer' }, description: 'dla weekly: 1 = pon … 7 = nd' }, day_of_month: { type: 'integer', description: 'dla monthly: 1–28' }, date: { type: 'string', description: 'dla once: RRRR-MM-DD' } }, ['title', 'prompt', 'repeat', 'time']) },
    { name: 'cancel_task', description: 'AKCJA (wymaga zatwierdzenia): usuwa zadanie cykliczne (id z list_scheduled).', input_schema: S({ id: { type: 'integer' } }, ['id']) },
  ];
  /** fragment kontekstu: pamięć i zadania tej osoby */
  function contextFor(who) {
    const m = memOf(who); const j = myJobs(who).filter((x) => x.active);
    const kb = cosOf(who).map((co) => [co, coMemOf(co)]).filter(([, l]) => l.length);
    return [...kb.map(([co, l]) => `Wiedza firmowa ${coName(co)} (zasady ustalone przez administratora – stosuj zawsze, mają pierwszeństwo przed Twoimi domysłami): ${l.map((x) => `#${x.id} ${x.text}`).join(' | ')}`),
      m.length ? `Pamięć (zapamiętane na prośbę tej osoby – stosuj): ${m.map((x) => `#${x.id} ${x.text}`).join(' | ')}` : '',
      j.length ? `Zadania cykliczne tej osoby: ${j.map((x) => `#${x.id} ${x.title} (${when(x)})`).join('; ')}` : ''].filter(Boolean);
  }

  /* ---------- harmonogram ---------- */
  const running = new Set();
  async function runJob(j) {
    if (running.has(j.id)) return;
    running.add(j.id);
    const who = JSON.parse(j.who);
    let status = 'OK';
    try {
      const { saveMsg, context, runAgent, newConv, convBytes, MAX_CONV_BYTES } = deps();
      let cid = j.conv_id && db.prepare('SELECT id FROM agent_conv WHERE id=?').get(j.conv_id) && convBytes(j.conv_id) < MAX_CONV_BYTES * 0.7 ? j.conv_id : null;
      if (!cid) { cid = newConv(who, `Zadanie: ${j.title}`); db.prepare('UPDATE agent_jobs SET conv_id=? WHERE id=?').run(cid, j.id); }
      const text = `[Zadanie cykliczne „${j.title}” (${when(j)}) – uruchomione automatycznie, użytkownik nie czeka przy czacie. Wykonaj je i napisz zwięzłe podsumowanie. Zmiany w CRM-ie proponuj akcjami – poczekają na zatwierdzenie.]\n\n${j.prompt}`;
      saveMsg(cid, 'user', [{ type: 'text', text: await KRIS.run(who, () => context(cid, [], who)) }, { type: 'text', text }]);
      const final = await KRIS.run(who, () => runAgent(cid, () => {}, { prompt: j.prompt, who, readOnly: !!who.view }));
      db.prepare('UPDATE agent_conv SET unread=1, updated_at=? WHERE id=?').run(now(), cid);
      const pend = db.prepare("SELECT COUNT(*) n FROM agent_actions WHERE conv_id=? AND status='pending'").get(cid).n;
      const body = `${pend ? `${pend} do zatwierdzenia · ` : ''}${String(final || 'Gotowe').replace(/[#*_`>|]/g, '').replace(/\s+/g, ' ').slice(0, 220)}`;
      if (who.kind === 'crm') await crm(who.co, 'POST', 'hub/kris-notify', { userId: who.uid, title: `${deps().nameOf(who)}: ${j.title}`, body, conv: cid }).catch((e) => console.error('kris push', e.message));
    } catch (e) { status = `błąd: ${String(e.message).slice(0, 120)}`; console.error('zadanie', j.id, e.message); }
    finally {
      const next = nextRun(j, now() + 60e3);
      db.prepare('UPDATE agent_jobs SET last_at=?, last_status=?, next_at=?, active=? WHERE id=?').run(now(), status, next, next ? j.active : 0, j.id);
      running.delete(j.id);
    }
  }
  async function tick() {
    const due = db.prepare('SELECT * FROM agent_jobs WHERE active=1 AND next_at IS NOT NULL AND next_at<=? ORDER BY next_at LIMIT 5').all(now());
    for (const j of due) await runJob(j); // po kolei – bez zalewania API
  }
  let timer = null;
  const start = () => { if (!timer && process.env.AGENT_JOBS !== '0') timer = setInterval(() => tick().catch((e) => console.error('harmonogram', e.message)), 60e3); };

  /* ---------- API (ustawienia asystenta): lista, wstrzymanie, usunięcie; pamięć ---------- */
  function mount(app, base, guard, W, wrap) {
    app.get(`${base}/jobs`, guard, (req, res) => res.json({ jobs: myJobs(W(req)).map(jobShape), memory: memOf(W(req)), company: canCompany(W(req)) ? cosOf(W(req)).flatMap((co) => coMemOf(co).map((x) => ({ ...x, co }))) : [] }));
    app.post(`${base}/jobs/:id`, guard, wrap((req, res) => {
      const w = W(req); const j = jobOf(req.params.id, w);
      if (req.body?.run) { if (w.view) throw new HttpError(403, 'Konto „Tylko podgląd”'); runJob(j); return res.json({ ok: true, started: true }); }
      const active = req.body?.active ? 1 : 0;
      db.prepare('UPDATE agent_jobs SET active=?, next_at=? WHERE id=?').run(active, active ? nextRun(j, now()) : j.next_at, j.id);
      res.json({ ok: true });
    }));
    app.delete(`${base}/jobs/:id`, guard, wrap((req, res) => { const j = jobOf(req.params.id, W(req)); db.prepare('DELETE FROM agent_jobs WHERE id=?').run(j.id); res.json({ ok: true }); }));
    app.delete(`${base}/memory/:id`, guard, wrap((req, res) => { const w = W(req); const r = db.prepare('DELETE FROM agent_memory WHERE id=? AND owner=?').run(Number(req.params.id), prefKey(w)); if (!r.changes && canCompany(w)) db.prepare(`DELETE FROM agent_memory WHERE id=? AND owner IN (${cosOf(w).map(() => '?').join(',')})`).run(Number(req.params.id), ...cosOf(w).map((c) => `co:${c}`)); res.json({ ok: true }); }));
    // gotowe szablony (klik w ustawieniach = zatwierdzenie)
    app.post(`${base}/jobs`, guard, wrap((req, res) => {
      const w = W(req); if (w.view) throw new HttpError(403, 'Konto „Tylko podgląd”');
      const P = PRESETS[req.body?.preset];
      if (!P) throw new HttpError(400, 'Nieznany szablon');
      const j = addJob(w, parseJob({ ...P, time: req.body?.time || P.time }));
      res.json(jobShape(j));
    }));
  }
  const PRESETS = {
    brief: { title: 'Poranny brief', repeat: 'weekdays', time: '07:30', prompt: 'Przygotuj mój poranny brief na dziś: spotkania z kalendarza (także z Kalendarza Google, jeśli jest połączony) z krótką kartą każdego klienta (ostatnie notatki, otwarte oferty, reklamacje), zaległe i dzisiejsze przypomnienia, oferty bez odpowiedzi od ponad 7 dni. Na końcu 3 najważniejsze rzeczy do zrobienia dziś.' },
    leads: { title: 'Nowi potencjalni klienci', repeat: 'weekdays', time: '08:00', prompt: 'Znajdź do 3 nowych firm w moim regionie i branży (z pamięci; jeśli brak – gastronomia w województwie, w którym mam najwięcej klientów), których nie ma jeszcze w CRM. Dla każdej: nazwa, miasto, kontakt, źródło. Zaproponuj dodanie ich jako potencjalnych klientów.' },
    followup: { title: 'Oferty bez odpowiedzi', repeat: 'weekly', days_of_week: [1], time: '09:00', prompt: 'Sprawdź moje oferty wysłane ponad 7 dni temu, które nie mają odpowiedzi ani notatki po wysłaniu. Wypisz je i zaproponuj przypomnienie „zadzwonić w sprawie oferty” u każdego klienta.' },
  };
  return { READ, ACT, TOOLS, contextFor, mount, start, tick, nextRun };
};
