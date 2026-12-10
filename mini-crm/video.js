'use strict';
/**
 * Wideorozmowy (własny serwer Jitsi, np. https://wideo.polkrys-crm.pl)
 * .env:  VIDEO_URL     adres serwera wideo (bez ukośnika na końcu)
 *        VIDEO_SECRET  wspólny tajny klucz z serwerem wideo (JWT_APP_SECRET) – ten sam w obu CRM-ach i w panelu
 *        VIDEO_APP_ID  nazwa aplikacji (JWT_APP_ID), domyślnie polkrys-wideo
 * Wejście do pokoju wymaga podpisanego biletu (JWT) – bez zalogowania w CRM-ie / panelu nie da się dołączyć.
 * Nazwa pokoju jest losowa (nie do zgadnięcia); trafia do czatu albo do spotkania w kalendarzu.
 */
const crypto = require('crypto');

const ROOM_RE = /^[a-z0-9][a-z0-9-]{9,63}$/;
const cfg = () => ({
  url: String(process.env.VIDEO_URL || '').trim().replace(/\/+$/, ''),
  secret: String(process.env.VIDEO_SECRET || '').trim(),
  appId: String(process.env.VIDEO_APP_ID || 'polkrys-wideo').trim(),
});
const enabled = () => { const c = cfg(); return /^https?:\/\//.test(c.url) && c.secret.length >= 16; };
const b64u = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
/** nowa, losowa nazwa pokoju, np. pk-3f9a1c0b7e2d4a61 */
const newRoom = (prefix = 'v') => `${String(prefix).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'v'}-${crypto.randomBytes(8).toString('hex')}`;
/** podpisany adres wejścia do pokoju dla osoby { id, name } */
function joinUrl(room, person, { moderator = true, hours = 8 } = {}) {
  const c = cfg();
  if (!enabled()) return null;
  room = String(room || '').toLowerCase();
  if (!ROOM_RE.test(room)) return null;
  const t = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({
    aud: 'jitsi', iss: c.appId, sub: 'meet.jitsi', room, nbf: t - 60, iat: t, exp: t + hours * 3600,
    moderator, context: { user: { id: String(person.id || ''), name: String(person.name || 'Uczestnik').slice(0, 80) } },
  }));
  const sig = b64u(crypto.createHmac('sha256', c.secret).update(`${head}.${body}`).digest());
  const name = encodeURIComponent(JSON.stringify(String(person.name || '')));
  return `${c.url}/${room}?jwt=${head}.${body}.${sig}#userInfo.displayName=${name}&config.prejoinConfig.enabled=false&config.defaultLanguage=%22pl%22&config.disableSelfView=false&config.disableFilmstripAutohiding=true&config.disable1On1Mode=false`;
}
/** znacznik pokoju w treści wiadomości czatu: [[wideo:pokój]] */
const MARK_RE = /\[\[wideo:([a-z0-9-]{10,64})\]\]/;
const stripMark = (s) => String(s || '').replace(MARK_RE, '').replace(/\s{2,}/g, ' ').trim();

module.exports = function video({ app, auth, wrap, HttpError, prefix = 'crm', idPrefix = '' }) {
  app.get('/api/video/config', auth, (req, res) => res.json({ enabled: enabled(), url: enabled() ? cfg().url : '' }));
  app.post('/api/video/room', auth, wrap((req, res) => {
    if (!enabled()) throw new HttpError(400, 'Wideorozmowy nie są jeszcze włączone (VIDEO_URL / VIDEO_SECRET w .env)');
    res.json({ room: newRoom(prefix) });
  }));
  app.post('/api/video/join', auth, wrap((req, res) => {
    if (!enabled()) throw new HttpError(400, 'Wideorozmowy nie są jeszcze włączone');
    const url = joinUrl(req.body?.room, { id: `${idPrefix}${req.user.id}`, name: req.user.name });
    if (!url) throw new HttpError(400, 'Nieprawidłowy pokój');
    res.json({ url });
  }));
  return { enabled, newRoom: () => newRoom(prefix), joinUrl };
};
module.exports.enabled = enabled;
module.exports.newRoom = newRoom;
module.exports.joinUrl = joinUrl;
module.exports.stripMark = stripMark;
module.exports.MARK_RE = MARK_RE;
module.exports.ROOM_RE = ROOM_RE;
