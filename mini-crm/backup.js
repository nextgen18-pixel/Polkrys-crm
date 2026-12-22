'use strict';
/* Kopie zapasowe – ten sam plik w panelu i w obu CRM-ach.
   1) daily: codzienna kopia bazy do DATA_DIR/backups (14 dni) – w panelu; CRM-y robią ją w security.js.
   2) „Pobierz kopię” dla administratora: hasło → jednorazowy bilet (2 min) → archiwum .tar.gz
      (świeża baza bez aktywnych sesji logowania + opcjonalnie wszystkie pliki z DATA_DIR). */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

module.exports = function backup({ app, db, auth, wrap, HttpError, dataDir, dbName, label, isAdmin, daily = false }) {
  const DIR = path.join(dataDir, 'backups');
  fs.mkdirSync(DIR, { recursive: true });
  const base = dbName.replace(/\.db$/, '');
  const re = new RegExp(`^${base}-(\\d{4}-\\d{2}-\\d{2})\\.db$`);
  const list = () => fs.readdirSync(DIR).filter((f) => re.test(f)).sort();

  async function dailyBackup() {
    const file = path.join(DIR, `${base}-${new Date().toISOString().slice(0, 10)}.db`);
    if (fs.existsSync(file)) return;
    const part = `${file}.part`;
    try {
      await db.backup(part);
      fs.chmodSync(part, 0o600);
      fs.renameSync(part, file); // dopiero gotowa kopia dostaje właściwą nazwę
      const all = list();
      all.slice(0, Math.max(0, all.length - 14)).forEach((f) => fs.rmSync(path.join(DIR, f), { force: true }));
      console.log('kopia bazy:', file);
    } catch (e) { fs.rmSync(part, { force: true }); console.error('kopia bazy – błąd', e.message); }
  }
  if (daily) { setTimeout(dailyBackup, 30e3).unref(); setInterval(dailyBackup, 3600e3).unref(); }
  // resztki po przerwanym pobieraniu (np. restart w trakcie)
  for (const f of fs.readdirSync(DIR)) if (/^tmp-/.test(f)) fs.rmSync(path.join(DIR, f), { recursive: true, force: true });

  const admin = (req, res, next) => (req.user && isAdmin(req.user) ? next() : res.status(403).json({ error: 'Tylko administrator' }));
  const tickets = new Map(); // bilet → { uid, files, exp }
  const fails = new Map(); // uid → [czasy błędnych haseł]
  let running = false;

  app.get('/api/admin/backup', auth, admin, wrap((req, res) => {
    const all = list();
    const last = all[all.length - 1];
    res.json({ last: last ? { day: last.match(re)[1], size: fs.statSync(path.join(DIR, last)).size } : null, count: all.length });
  }));

  app.post('/api/admin/backup', auth, admin, wrap((req, res) => {
    const uid = req.user.id; const t = Date.now();
    const bad = (fails.get(uid) || []).filter((x) => t - x < 15 * 60e3);
    if (bad.length >= 5) throw new HttpError(429, 'Za dużo błędnych haseł – spróbuj za 15 minut');
    const hash = db.prepare('SELECT password_hash FROM users WHERE id=?').get(uid)?.password_hash;
    if (!hash || !bcrypt.compareSync(String(req.body?.password || '').slice(0, 200), hash)) {
      fails.set(uid, [...bad, t]);
      throw new HttpError(400, 'Nieprawidłowe hasło');
    }
    fails.delete(uid);
    for (const [k, v] of tickets) if (v.exp < t) tickets.delete(k);
    const id = crypto.randomBytes(24).toString('hex');
    tickets.set(id, { uid, files: !!req.body?.files, exp: t + 120e3 });
    res.json({ url: `/api/admin/backup/${id}` });
  }));

  app.get('/api/admin/backup/:ticket', auth, admin, wrap(async (req, res) => {
    const k = tickets.get(req.params.ticket);
    if (!k || k.uid !== req.user.id || k.exp < Date.now()) throw new HttpError(410, 'Link do kopii wygasł – pobierz ją jeszcze raz');
    if (running) throw new HttpError(409, 'Kopia jest właśnie przygotowywana – spróbuj za chwilę');
    tickets.delete(req.params.ticket);
    running = true;
    const tmp = path.join(DIR, `tmp-${crypto.randomBytes(6).toString('hex')}`);
    let done = false;
    const clean = () => { if (done) return; done = true; running = false; fs.rm(tmp, { recursive: true, force: true }, () => {}); };
    try {
      fs.mkdirSync(tmp, { mode: 0o700 });
      const copy = path.join(tmp, dbName);
      await db.backup(copy);
      const c = new Database(copy);
      c.pragma('journal_mode = DELETE');
      c.exec('DELETE FROM sessions; VACUUM;'); // pobrany plik nie może pozwalać wejść na czyjeś zalogowane konto
      c.close();
    } catch (e) { clean(); throw e; }
    if (res.destroyed) return clean();
    const args = ['-czf', '-', '-C', tmp, dbName];
    if (k.files) args.push('-C', dataDir, '--exclude=./backups', '--exclude=./*.db', '--exclude=./*.db-*', '--exclude=./email.key', '.');
    const day = new Date().toISOString().slice(0, 10);
    res.writeHead(200, { 'Content-Type': 'application/gzip', 'Cache-Control': 'private, no-store, no-transform',
      'Content-Disposition': `attachment; filename="kopia-${label}-${day}.tar.gz"` });
    const tar = spawn('tar', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    tar.stderr.on('data', (d) => { err = (err + d).slice(-500); });
    tar.stdout.pipe(res, { end: false });
    tar.on('error', (e) => { console.error('kopia do pobrania', e.message); clean(); res.destroy(); });
    // kod 1 = plik zmienił się w trakcie czytania (kopia jest dobra); inny = przerwij, żeby przeglądarka pokazała błąd
    tar.on('close', (code) => { clean(); if (code === 0 || code === 1) res.end(); else { console.error('kopia do pobrania – tar', code, err); res.destroy(); } });
    res.on('close', () => { if (tar.exitCode === null) tar.kill(); });
  }));
};
