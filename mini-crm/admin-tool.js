'use strict';
/**
 * Narzędzie awaryjne administratora (uruchamiane na serwerze):
 *   docker compose exec crm node admin-tool.js list
 *   docker compose exec crm node admin-tool.js reset-2fa <login>
 *   docker compose exec crm node admin-tool.js unlock <login>
 *   docker compose exec crm node admin-tool.js set-password <login> <nowe-hasło>
 *   docker compose exec crm node admin-tool.js logout-all <login>
 */
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const db = new Database(path.join(path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data')), 'crm.db'));
const [cmd, login, arg] = process.argv.slice(2);
const user = () => {
  const u = db.prepare('SELECT * FROM users WHERE login=?').get(login || '');
  if (!u) { console.error(`Nie ma użytkownika „${login}”. Sprawdź: node admin-tool.js list`); process.exit(1); }
  return u;
};
switch (cmd) {
  case 'list':
    db.prepare('SELECT login, name, is_admin, totp_enabled, locked_until FROM users ORDER BY login').all()
      .forEach((u) => console.log(`${u.login.padEnd(24)} ${u.name.padEnd(24)} ${u.is_admin ? 'admin' : '     '} ${u.totp_enabled ? '2FA' : '   '} ${u.locked_until > Date.now() ? 'ZABLOKOWANE' : ''}`));
    break;
  case 'reset-2fa': { const u = user(); db.prepare('UPDATE users SET totp_enabled=0, totp_secret=NULL, totp_pending=NULL WHERE id=?').run(u.id); console.log(`Wyłączono 2FA dla ${u.login}.`); break; }
  case 'unlock': { const u = user(); db.prepare('UPDATE users SET failed_count=0, locked_until=0 WHERE id=?').run(u.id); console.log(`Odblokowano ${u.login}.`); break; }
  case 'set-password': {
    const u = user();
    if (!arg || arg.length < 8) { console.error('Hasło musi mieć min. 8 znaków.'); process.exit(1); }
    db.prepare('UPDATE users SET password_hash=?, failed_count=0, locked_until=0 WHERE id=?').run(bcrypt.hashSync(arg, 10), u.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
    console.log(`Ustawiono nowe hasło dla ${u.login} i wylogowano wszystkie urządzenia.`); break;
  }
  case 'logout-all': { const u = user(); db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id); console.log(`Wylogowano wszystkie urządzenia: ${u.login}.`); break; }
  default:
    console.log('Użycie: node admin-tool.js list | reset-2fa <login> | unlock <login> | set-password <login> <hasło> | logout-all <login>');
}
