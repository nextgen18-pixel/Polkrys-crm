'use strict';
/* Trasy CRM-ów dla asystenta. Zasada: asystent może wszystko, co może zalogowana osoba (CRM sprawdza jej uprawnienia),
   każda zmiana dopiero po zatwierdzeniu („Wykonaj”). Zablokowane jest tylko to, co niżej (lista zakazów):
   usuwanie klientów i notatek, konta i hasła, uprawnienia, bezpieczeństwo i logowanie, ustawienia firmy,
   dostęp do asystenta, połączenia z panelem (hub), import masowy, powiadomienia i połączenie z Google. */
const NO_ANY = [
  /^users(\/|$)/, /^pending-users$/, /^me\/password$/, /^security(\/|$)/, /^session(\/|$)/, /^(login|logout|register|setup)$/,
  /^shares(\/|$)/, /^kris(\/|$)/, /^hub(\/|-|$)/, /^admin(\/|$)/, /^google(\/|$)/, /^push(\/|$)/, /^sms\/in(\/|$)/,
  /^import(\/|$)/, /^ws\/\d+\/import$/, /^clients\/bulk$/, /^ws\/\d+\/settings$/,
  /^categories$/, /^regions(\/|$)/, /^areas(\/|$)/, /^calc\/(publish|reset)$/, /^lita\/(publish|reset)$/, /^offers\/(settings|mockups)$/, /^routes\/settings$/,
  // e-mail do klienta: wysyła tylko człowiek; asystent może najwyżej zapisać szkic (PUT clients/<id>/email-draft)
  /^email(\/|$)/, /^clients\/\d+\/emails$/, /^clients\/\d+\/email-files$/,
  /^me\/(menu|mine-first)$/, /^presence$/, /^config$/,
];
const NO_READ = [/^email(\/|$)/, /^admin(\/|$)/, /^security(\/|$)/, /^users(\/\d+.*)?$/, /^pending-users$/, /^kris(\/|$)/, /^hub(\/|-|$)/, /^google(\/|$)/, /^push(\/|$)/, /^sms\/in(\/|$)/, /^shares$/, /^session(\/|$)/];
const READ_OK_EXTRA = [/^users\/lookup$/];
const NO_DELETE = [/^clients\/\d+$/, /^notes\/\d+$/];
const bare = (p) => String(p || '').replace(/^\/?(api\/)?/, '').split('?')[0].replace(/\/+$/, '');
const readOk = (p) => { const b = bare(p); return !!b && (READ_OK_EXTRA.some((re) => re.test(b)) || !NO_READ.some((re) => re.test(b))); };
const writeOk = (m, p) => {
  const b = bare(p);
  if (!b || !['POST', 'PATCH', 'PUT', 'DELETE'].includes(m)) return false;
  if (NO_ANY.some((re) => re.test(b))) return false;
  if (m === 'DELETE' && NO_DELETE.some((re) => re.test(b))) return false;
  return true;
};
const MULTIPART = [/^clients\/\d+\/attachments$/, /^files$/, /^complaints\/\d+\/files$/, /^projects\/\d+\/files$/, /^offers\/pricelist\/preview$/, /^list-items\/\d+\/files$/, /^lists\/\d+\/files$/, /^offers\/images$/, /^chat-upload$/, /^offers\/products\/import$/];
const multipart = (p) => MULTIPART.some((re) => re.test(bare(p)));
module.exports = { readOk, writeOk, multipart, bare };
