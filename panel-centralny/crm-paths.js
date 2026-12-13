'use strict';
/* Trasy CRM-ów, z których asystent może korzystać (zawsze jako zalogowana osoba albo konto panelu, z jej uprawnieniami).
   Zmiany (POST/PATCH/PUT) tylko po zatwierdzeniu. Nigdy: usuwanie klientów i notatek, użytkownicy, hasła, uprawnienia,
   bezpieczeństwo, ustawienia firmy, import masowy, dostęp do asystenta. */
const W = [
  /^clients$/, /^clients\/\d+$/, /^clients\/\d+\/(notes|reminders|checklist|goals-list|attachments)$/,
  /^notes\/\d+$/, /^reminders\/\d+$/, /^checklist\/\d+$/, /^events\/(done|postpone)$/,
  /^complaints$/, /^complaints\/\d+$/, /^complaints\/\d+\/files$/,
  /^lists$/, /^lists\/\d+$/, /^lists\/\d+\/(items|to-client|rsvp|my-remind)$/, /^list-items\/\d+$/,
  /^projects$/, /^projects\/\d+$/, /^projects\/\d+\/(files|task-report)$/, /^projects\/\d+\/ideas$/, /^ideas\/\d+(\/comments)?$/,
  /^routes$/, /^routes\/\d+$/, /^routes\/\d+\/(duplicate|start|finish)$/, /^routes\/\d+\/stops\/\d+$/,
  /^offers$/, /^offers\/\d+$/, /^offers\/pricelist\/preview$/,
  /^files$/, /^files\/\d+\/share$/, /^places\/(search|add)$/, /^clients\/\d+\/sms$/, /^list-items\/\d+\/files$/, /^lists\/\d+\/files$/, /^ws\/\d+\/meetings$/, /^board$/, /^board\/\d+$/, /^ws\/\d+\/clients$/, /^map\/clients\/\d+$/, /^absences$/,
  /^sections\/[A-Za-z0-9_-]{1,40}\/members$/, // ręczne listy klientów: dopisz { ids:[…] } albo usuń { ids:[…], remove:true }
];
const DEL = [/^lists\/\d+$/, /^reminders\/\d+$/, /^list-items\/\d+$/, /^checklist\/\d+$/];
const R = [...W, /^calendar$/, /^dashboard$/, /^lists\/mine$/, /^offers\/products$/, /^offers\/blocks$/, /^offers\/settings$/, /^routes\/live$/, /^routes\/settings$/,
  /^tagged-tasks$/, /^board$/, /^team$/, /^users\/lookup$/, /^client-directory$/, /^map\/clients$/, /^regions$/, /^complaints\/export$/, /^offers\/\d+\/(pdf|xlsx)$/, /^files\/\d+$/, /^nip\/\d+$/, /^integrations$/, /^sections\/lists$/];
const bare = (p) => String(p || '').replace(/^\/?(api\/)?/, '').split('?')[0].replace(/\/+$/, '');
const readOk = (p) => R.some((re) => re.test(bare(p)));
const writeOk = (m, p) => (m === 'DELETE' ? DEL : ['POST', 'PATCH', 'PUT'].includes(m) ? W : []).some((re) => re.test(bare(p)));
const MULTIPART = [/^clients\/\d+\/attachments$/, /^files$/, /^complaints\/\d+\/files$/, /^projects\/\d+\/files$/, /^offers\/pricelist\/preview$/, /^list-items\/\d+\/files$/, /^lists\/\d+\/files$/];
const multipart = (p) => MULTIPART.some((re) => re.test(bare(p)));
module.exports = { readOk, writeOk, multipart, bare };
