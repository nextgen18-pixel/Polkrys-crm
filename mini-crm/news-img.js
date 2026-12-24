'use strict';
/**
 * Miniatury do Newsów: zdjęcie, które strona artykułu sama wystawia do udostępniania (og:image), pobiera serwer CRM-u i podaje
 * ze swojego adresu – przeglądarki pracowników nie łączą się z obcymi stronami, a CSP zostaje „tylko własne obrazki”.
 *  - Adres pochodzi z zewnątrz, więc łączymy się tylko z publicznymi adresami IP (sprawdzane przy samym połączeniu, także po przekierowaniu),
 *    porty 80/443, z limitem czasu i rozmiaru; zapisujemy tylko JPG, PNG, WebP, GIF i AVIF rozpoznane po zawartości (bez SVG).
 *  - Strona bez zdjęcia albo blokująca automaty = karta bez miniatury. Blokad nie obchodzimy.
 *  - Pliki leżą w DATA_DIR/news-img, razem do 150 MB (najstarsze znikają pierwsze, sama informacja zostaje).
 */
const fs = require('fs'); const path = require('path'); const net = require('net'); const dns = require('dns'); const zlib = require('zlib');
const http = require('http'); const https = require('https');
const PAGE_MAX = 1e6; const IMG_MAX = 4e6; const DISK_MAX = 150e6; const TIME = 12e3; const TRIES = 3; const PAR = 3; const DONE = 9;
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' };

const priv = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) priv.addSubnet(a, n, 'ipv4');
const glob6 = new net.BlockList(); glob6.addSubnet('2000::', 3, 'ipv6'); // publiczne IPv6; bez tuneli, które mogą nieść adres prywatny
const tun6 = new net.BlockList(); for (const [a, n] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]]) tun6.addSubnet(a, n, 'ipv6');
const isPublic = (ip) => (net.isIPv4(ip) ? !priv.check(ip, 'ipv4') : net.isIPv6(ip) && glob6.check(ip, 'ipv6') && !tun6.check(ip, 'ipv6'));
class Bad extends Error {} // błąd ostateczny – nie próbujemy ponownie

const lookup = (host, opt, cb) => dns.lookup(host, { ...opt, all: true }, (e, list) => {
  if (e) return cb(e);
  if (!list.length || list.some((x) => !isPublic(x.address))) return cb(new Bad('adres wewnętrzny'));
  return opt.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
});

/** GET z limitami. cut=true: za długą stronę ucinamy (zdjęcie jest w nagłówku); cut=false: za duży plik odrzucamy. */
function get(addr, { accept, max, cut, signal, hops = 5 }) {
  return new Promise((ok, no) => {
    let u; try { u = new URL(addr); } catch { return no(new Bad('zły adres')); }
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password || (net.isIP(host) && !isPublic(host))) return no(new Bad('niedozwolony adres'));
    const req = (u.protocol === 'https:' ? https : http).get(u, { lookup, signal, agent: false, headers: { Accept: accept, 'Accept-Encoding': 'gzip, deflate, br', 'Accept-Language': 'pl,en;q=0.8', 'User-Agent': 'Mozilla/5.0 (compatible; LinkPreview/1.0)' } }, (r) => {
      const st = r.statusCode;
      if (st >= 300 && st < 400 && r.headers.location) {
        r.destroy(); if (!hops) return no(new Bad('za dużo przekierowań'));
        let to; try { to = new URL(r.headers.location, u).href; } catch { return no(new Bad('zły adres')); }
        return get(to, { accept, max, cut, signal, hops: hops - 1 }).then(ok, no);
      }
      if (st !== 200) { r.destroy(); return no(st >= 500 || st === 429 || st === 408 ? new Error(`strona: ${st}`) : new Bad(`strona: ${st}`)); }
      if (!cut && Number(r.headers['content-length']) > max) { r.destroy(); return no(new Bad('za duży plik')); }
      const enc = String(r.headers['content-encoding'] || '').toLowerCase(); const z = enc === 'gzip' || enc === 'deflate' ? zlib.createUnzip() : enc === 'br' ? zlib.createBrotliDecompress() : null;
      const out = z ? r.pipe(z) : r; const parts = []; let n = 0; let end = false;
      const fin = (e) => { if (end) return; end = true; r.destroy(); z?.destroy(); if (e) no(e); else ok({ url: u.href, type: String(r.headers['content-type'] || '').toLowerCase(), body: Buffer.concat(parts).subarray(0, max) }); };
      out.on('data', (d) => { if (end) return; parts.push(d); n += d.length; if (n > max) fin(cut ? null : new Bad('za duży plik')); });
      out.on('end', () => fin()); out.on('error', fin); r.on('error', fin); r.on('aborted', () => fin(new Error('przerwane połączenie')));
    });
    req.on('error', no);
  });
}

const kindOf = (b) => {
  if (b.length < 100) return '';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  const s = b.toString('latin1', 0, 32); if (/^GIF8[79]a/.test(s)) return 'gif'; if (/^RIFF....WEBP/s.test(s)) return 'webp';
  return s.slice(4, 8) === 'ftyp' && /avif|avis/.test(s.slice(8)) ? 'avif' : '';
};
const cp = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
const unesc = (s) => s.replace(/&#x([0-9a-f]{1,6});/gi, (_, h) => cp(parseInt(h, 16))).replace(/&#(\d{1,7});/g, (_, d) => cp(Number(d))).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
/** Adresy zdjęć ze strony, od najlepszego. */
function images(html, base) {
  const got = {};
  for (const m of html.matchAll(/<(?:meta|link)\b(?:[^<>"']|"[^"]{0,3000}"|'[^']{0,3000}'){1,2000}>/gi)) {
    const a = {}; for (const x of m[0].matchAll(/([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) a[x[1].toLowerCase()] ??= x[2] ?? x[3] ?? x[4];
    const k = (a.property || a.name || a.itemprop || a.rel || '').toLowerCase(); const v = a.content || a.href; if (k && v) got[k] ??= unesc(v);
  }
  const ld = html.match(/"(?:image|thumbnailUrl)"\s*:\s*\[?\s*(?:\{[^{}]{0,600}?"url"\s*:\s*)?"(https?:[^"]{5,1500})"/)?.[1]?.replace(/\\\//g, '/').replace(/\\u0026/g, '&');
  const list = ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src', 'image_src', 'image'].map((k) => got[k]).concat(ld).filter(Boolean);
  return [...new Set(list.map((v) => { try { return new URL(v, base).href; } catch { return ''; } }).filter((v) => /^https?:/.test(v) && !/gravatar|avatar/i.test(v)))].slice(0, 3);
}
async function find(addr) {
  const signal = AbortSignal.timeout(TIME); let last = new Bad('strona bez zdjęcia');
  const p = await get(addr, { accept: 'text/html,application/xhtml+xml,image/*;q=0.8', max: IMG_MAX, cut: true, signal });
  const own = kindOf(p.body); if (own) { if (p.body.length >= IMG_MAX) throw new Bad('za duży plik'); return { ext: own, body: p.body }; }
  if (p.type && !/html|xml/.test(p.type)) throw last;
  for (const src of images(p.body.toString('utf8', 0, PAGE_MAX), p.url)) {
    try { const i = await get(src, { accept: 'image/avif,image/webp,image/*', max: IMG_MAX, cut: false, signal }); const ext = kindOf(i.body); if (ext) return { ext, body: i.body }; } catch (e) { last = e; }
  }
  throw last;
}

module.exports = function newsImg({ app, db, auth, wrap, HttpError, now, DATA_DIR }) {
  const DIR = path.join(DATA_DIR, 'news-img'); fs.mkdirSync(DIR, { recursive: true });
  const cols = db.pragma('table_info(news)').map((c) => c.name);
  if (!cols.includes('img')) db.exec("ALTER TABLE news ADD COLUMN img TEXT NOT NULL DEFAULT ''"); // rozszerzenie pliku; pusto = bez miniatury
  if (!cols.includes('img_try')) db.exec('ALTER TABLE news ADD COLUMN img_try INTEGER NOT NULL DEFAULT 0');
  if (!cols.includes('img_at')) db.exec('ALTER TABLE news ADD COLUMN img_at INTEGER NOT NULL DEFAULT 0');
  const file = (id, ext) => path.join(DIR, `${id}.${ext}`);
  const drop = (r) => { if (r.img) fs.rm(file(r.id, r.img), { force: true }, () => {}); };
  const state = (r) => (r.img ? `/api/news/${r.id}/img` : r.url && !r.hidden && r.img_try === 0 && r.created_at > now() - 10 * 60e3 ? 'czeka' : '');

  const todo = db.prepare(`SELECT id, url FROM news WHERE hidden=0 AND img='' AND url<>'' AND img_try<${TRIES} AND img_at<=? ORDER BY id DESC LIMIT 60`);
  const busy = new Set();
  function prune() {
    const l = fs.readdirSync(DIR).map((f) => ({ f, id: Number(f.split('.')[0]), size: fs.statSync(path.join(DIR, f)).size })).sort((a, b) => b.id - a.id); let sum = 0;
    for (const x of l) { sum += x.size; if (sum > DISK_MAX) { fs.rmSync(path.join(DIR, x.f), { force: true }); db.prepare(`UPDATE news SET img='', img_try=${DONE} WHERE id=?`).run(x.id); } }
  }
  async function one(r) {
    try {
      const i = await find(r.url); const tmp = path.join(DIR, `${r.id}.tmp`); await fs.promises.writeFile(tmp, i.body); await fs.promises.rename(tmp, file(r.id, i.ext));
      if (!db.prepare('UPDATE news SET img=? WHERE id=? AND hidden=0').run(i.ext, r.id).changes) drop({ id: r.id, img: i.ext });
    } catch (e) { db.prepare(`UPDATE news SET img_try=${e instanceof Bad ? DONE : 'img_try+1'}, img_at=? WHERE id=?`).run(now() + 3600e3, r.id); }
  }
  /** Pobiera brakujące miniatury w tle; dodanie informacji na to nie czeka. */
  function pump() {
    try {
      for (const r of todo.all(now())) {
        if (busy.size >= PAR) return; if (busy.has(r.id)) continue;
        busy.add(r.id); one(r).catch((e) => { console.error('miniatura', e.message); db.prepare(`UPDATE news SET img_try=${DONE} WHERE id=?`).run(r.id); }).finally(() => { busy.delete(r.id); pump(); });
      }
    } catch (e) { if (db.open) console.error('miniatury', e.message); }
  }
  setTimeout(pump, 5e3).unref(); setInterval(() => { try { prune(); } catch (e) { console.error('miniatury', e.message); } pump(); }, 20 * 60e3).unref();

  // które z podanych są już gotowe (strona dopytuje zaraz po dodaniu informacji)
  app.get('/api/news/img', auth, wrap((req, res) => {
    const ids = String(req.query.ids || '').split(',').filter((x) => /^\d{1,12}$/.test(x)).slice(0, 100); const g = db.prepare('SELECT * FROM news WHERE id=? AND hidden=0');
    res.json(Object.fromEntries(ids.map((id) => [id, g.get(id)]).map(([id, r]) => [id, r ? state(r) : ''])));
  }));
  app.get('/api/news/:id/img', auth, wrap((req, res) => {
    const r = /^\d+$/.test(req.params.id) && db.prepare("SELECT id, img FROM news WHERE id=? AND hidden=0 AND img<>''").get(req.params.id); if (!r || !MIME[r.img] || !fs.existsSync(file(r.id, r.img))) throw new HttpError(404, 'Brak miniatury');
    res.set({ 'Content-Type': MIME[r.img], 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'private, max-age=2592000' }); res.sendFile(file(r.id, r.img), { cacheControl: false });
  }));
  return { state, pump, drop };
};
module.exports.test = { images, kindOf, isPublic };
