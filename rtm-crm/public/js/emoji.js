'use strict';
/* ================= Emotikony w czacie =================
 * Zakładka „GG” to klasyczne skróty znane z Gadu-Gadu (:) ;) :P <piwo> <kwiatek> …).
 * Oryginalne obrazki GG są chronione prawem autorskim, dlatego pokazujemy ich odpowiedniki jako emoji
 * – działają na każdym telefonie i komputerze. Skróty wpisane w wiadomości zamieniają się na emotikony.
 */
const GG_CODES = [
  // klasyczne skróty tekstowe
  [':)', '🙂', 'uśmiech'], [':-)', '🙂', 'uśmiech'], [':D', '😃', 'śmiech'], [':-D', '😃', 'śmiech'], [';)', '😉', 'oczko'], [';-)', '😉', 'oczko'],
  [':P', '😛', 'język'], [':-P', '😛', 'język'], [';P', '😜', 'język z oczkiem'], [':(', '🙁', 'smutny'], [':-(', '🙁', 'smutny'], [';(', '😢', 'płacze'],
  [':O', '😮', 'zdziwiony'], [':-O', '😮', 'zdziwiony'], [':*', '😘', 'buziak'], [':-*', '😘', 'buziak'], [':|', '😐', 'bez wyrazu'], [':/', '😕', 'niepewny'],
  ['xD', '😆', 'xD'], ['XD', '😆', 'XD'], [':>', '😏', 'chytry'], ['8)', '😎', 'w okularach'], ['8-)', '😎', 'w okularach'], [':$', '😳', 'zawstydzony'],
  [':]', '😊', 'zadowolony'], [':[', '😞', 'przygnębiony'], [':@', '😠', 'zły'], [':S', '😖', 'zmieszany'], ['O.o', '🤨', 'co jest?'], ['o_O', '😳', 'zdziwko'],
  ['<3', '❤️', 'serduszko'], ['</3', '💔', 'złamane serce'], ['^^', '😊', 'radocha'], ['^_^', '😊', 'radocha'], ['-_-', '😑', 'zrezygnowany'], ['T_T', '😭', 'rozpacz'],
  // buźki z <kodami>
  ['<usmiech>', '🙂', 'uśmiech'], ['<zeby>', '😁', 'szczerzy zęby'], ['<smiech>', '😂', 'śmiech'], ['<lol>', '🤣', 'turla się ze śmiechu'], ['<rotfl>', '🤣', 'ROTFL'], ['<hihi>', '🤭', 'chichot'],
  ['<oczko>', '😉', 'oczko'], ['<jezyk>', '😛', 'język'], ['<szalony>', '🤪', 'szalony'], ['<cool>', '😎', 'cool'], ['<okularnik>', '🤓', 'okularnik'], ['<spoko>', '😌', 'spoko'],
  ['<anioł>', '😇', 'aniołek'], ['<aniol>', '😇', 'aniołek'], ['<diabel>', '😈', 'diabełek'], ['<zakochany>', '😍', 'zakochany'], ['<buziak>', '💋', 'buziak'], ['<calus>', '😘', 'całus'],
  ['<przytul>', '🤗', 'przytulas'], ['<rumieniec>', '😊', 'rumieniec'], ['<wstyd>', '🙈', 'wstyd'], ['<wstydnis>', '😳', 'wstydniś'], ['<niewinny>', '😇', 'niewinny'], ['<chytry>', '😏', 'chytrus'],
  ['<smutny>', '😢', 'smutny'], ['<placze>', '😭', 'płacze'], ['<beczy>', '😭', 'beczy'], ['<zawiedziony>', '😞', 'zawiedziony'], ['<zmartwiony>', '😟', 'zmartwiony'], ['<zly>', '😠', 'zły'],
  ['<wsciekly>', '🤬', 'wściekły'], ['<nerwus>', '😤', 'nerwus'], ['<foch>', '😒', 'foch'], ['<obrazony>', '😤', 'obrażony'], ['<zdziwiony>', '😮', 'zdziwiony'], ['<szok>', '😱', 'szok'],
  ['<boisie>', '😨', 'boi się'], ['<strach>', '😱', 'strach'], ['<mysle>', '🤔', 'myśli'], ['<hmm>', '🤨', 'hmm'], ['<niewiem>', '🤷', 'nie wiem'], ['<glupek>', '🤪', 'głupek'],
  ['<chory>', '🤒', 'chory'], ['<katar>', '🤧', 'katar'], ['<mdli>', '🤢', 'niedobrze'], ['<pijany>', '🥴', 'pijany'], ['<spie>', '😴', 'śpi'], ['<ziew>', '🥱', 'ziew'],
  ['<zmeczony>', '😩', 'zmęczony'], ['<goraco>', '🥵', 'gorąco'], ['<zimno>', '🥶', 'zimno'], ['<cicho>', '🤫', 'ciiicho'], ['<sekret>', '🤐', 'tajemnica'], ['<klamczuch>', '🤥', 'kłamczuch'],
  ['<kasa>', '🤑', 'kasa'], ['<impreza>', '🥳', 'impreza'], ['<hura>', '🥳', 'hura'], ['<nerd>', '🤓', 'kujon'], ['<ninja>', '🥷', 'ninja'], ['<duch>', '👻', 'duszek'],
  ['<kosmita>', '👽', 'kosmita'], ['<robot>', '🤖', 'robot'], ['<czaszka>', '💀', 'czaszka'], ['<clown>', '🤡', 'klaun'], ['<kupa>', '💩', 'kupka'], ['<malpka>', '🙈', 'małpka'],
  // gesty
  ['<kciuk>', '👍', 'kciuk w górę'], ['<tak>', '👍', 'tak'], ['<nie>', '👎', 'nie'], ['<ok>', '👌', 'ok'], ['<hejka>', '👋', 'hejka'], ['<papa>', '👋', 'papa'],
  ['<brawo>', '👏', 'brawo'], ['<oklaski>', '👏', 'oklaski'], ['<sila>', '💪', 'siła'], ['<prosze>', '🙏', 'proszę'], ['<dzieki>', '🙏', 'dzięki'], ['<piatka>', '🙌', 'przybij piątkę'],
  ['<victoria>', '✌️', 'wiktoria'], ['<rogi>', '🤘', 'rock'], ['<zadzwon>', '🤙', 'zadzwoń'], ['<facepalm>', '🤦', 'facepalm'], ['<pomocy>', '🆘', 'pomocy'], ['<stop>', '✋', 'stop'],
  // serca i uczucia
  ['<serce>', '❤️', 'serce'], ['<serduszka>', '💕', 'serduszka'], ['<zlamane>', '💔', 'złamane serce'], ['<milosc>', '💘', 'miłość'], ['<kwiatek>', '🌹', 'kwiatek'], ['<bukiet>', '💐', 'bukiet'],
  ['<gwiazdka>', '⭐', 'gwiazdka'], ['<ogien>', '🔥', 'ogień'], ['<100>', '💯', 'sto procent'], ['<blysk>', '✨', 'błysk'], ['<pomysl>', '💡', 'pomysł'], ['<zzz>', '💤', 'zzz'],
  // jedzenie i picie
  ['<piwo>', '🍺', 'piwo'], ['<piwko>', '🍻', 'piwko'], ['<wino>', '🍷', 'wino'], ['<szampan>', '🍾', 'szampan'], ['<drink>', '🍹', 'drink'], ['<kawa>', '☕', 'kawa'],
  ['<herbata>', '🍵', 'herbata'], ['<pizza>', '🍕', 'pizza'], ['<burger>', '🍔', 'burger'], ['<frytki>', '🍟', 'frytki'], ['<tort>', '🎂', 'tort'], ['<ciastko>', '🍪', 'ciastko'],
  ['<lody>', '🍦', 'lody'], ['<czekolada>', '🍫', 'czekolada'], ['<jablko>', '🍎', 'jabłko'], ['<banan>', '🍌', 'banan'], ['<truskawka>', '🍓', 'truskawka'], ['<obiad>', '🍽️', 'obiad'],
  // zwierzaki
  ['<kot>', '🐱', 'kotek'], ['<pies>', '🐶', 'piesek'], ['<mysz>', '🐭', 'myszka'], ['<mis>', '🧸', 'miś'], ['<swinka>', '🐷', 'świnka'], ['<krowa>', '🐮', 'krówka'],
  ['<zaba>', '🐸', 'żaba'], ['<kurczak>', '🐥', 'kurczaczek'], ['<motyl>', '🦋', 'motylek'], ['<rybka>', '🐠', 'rybka'], ['<slimak>', '🐌', 'ślimak'], ['<pszczola>', '🐝', 'pszczółka'],
  // pogoda i rzeczy
  ['<slonce>', '☀️', 'słońce'], ['<chmura>', '☁️', 'chmura'], ['<deszcz>', '🌧️', 'deszcz'], ['<burza>', '⛈️', 'burza'], ['<snieg>', '❄️', 'śnieg'], ['<tecza>', '🌈', 'tęcza'],
  ['<ksiezyc>', '🌙', 'księżyc'], ['<prezent>', '🎁', 'prezent'], ['<balon>', '🎈', 'balonik'], ['<choinka>', '🎄', 'choinka'], ['<mikolaj>', '🎅', 'Mikołaj'], ['<dynia>', '🎃', 'dynia'],
  ['<telefon>', '📞', 'telefon'], ['<komorka>', '📱', 'komórka'], ['<komputer>', '💻', 'komputer'], ['<list>', '✉️', 'list'], ['<mail>', '📧', 'e-mail'], ['<zegar>', '⏰', 'budzik'],
  ['<auto>', '🚗', 'auto'], ['<ciezarowka>', '🚚', 'ciężarówka'], ['<samolot>', '✈️', 'samolot'], ['<rower>', '🚲', 'rower'], ['<dom>', '🏠', 'dom'], ['<pieniadze>', '💰', 'pieniądze'],
  ['<pilka>', '⚽', 'piłka'], ['<puchar>', '🏆', 'puchar'], ['<muzyka>', '🎵', 'muzyka'], ['<film>', '🎬', 'film'], ['<gra>', '🎮', 'gra'], ['<ksiazka>', '📚', 'książka'],
];
const EMOJI_TABS = [
  ['gg', 'GG', []],
  ['face', '😀', '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 😉 😊 😇 🥰 😍 🤩 😘 😋 😛 😜 🤪 🤗 🤭 🤫 🤔 🤐 😐 😑 😶 😏 😒 🙄 😬 😌 😔 😪 😴 😷 🤒 🤯 🥳 😎 🤓 😕 😟 🙁 😮 😲 😳 🥺 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 💀 🤡 👻 🙈 🙉 🙊'.split(' ')],
  ['hand', '👍', '👍 👎 👌 ✌️ 🤞 🤝 👏 🙌 👐 🙏 💪 👋 🤙 👉 👈 👆 👇 ☝️ ✋ 🤚 🖐️ 🖖 ✍️ 🤷 🤦 🙋 🙆 🙅 💁 🙇'.split(' ')],
  ['heart', '❤️', '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 💕 💞 💓 💗 💖 💘 💝 💋 🌹 🌷 🌸 💐 ⭐ 🌟 ✨ 🔥 💯 ✅ ❌ ❗ ❓ ⚠️ 🆗 🆘'.split(' ')],
  ['work', '💼', '💼 📦 📋 📄 📑 📊 📈 📉 🗂️ 📁 📅 🗓️ ⏰ ⏳ ✏️ 🖊️ 📝 📌 📎 🖨️ 💻 📱 📞 ☎️ ✉️ 📧 💰 💵 💳 🧾 🏭 🚚 🚗 🛒 🏷️ 🔧 🔨 ⚙️ 🎯 🏆 🎉 🎁'.split(' ')],
  ['food', '🍕', '🍕 🍔 🍟 🌭 🥪 🌮 🍝 🍣 🍰 🎂 🍩 🍪 🍫 🍦 🍎 🍌 🍓 🍇 🥐 🥨 🧀 🥗 ☕ 🍵 🥤 🍺 🍻 🍷 🥂 🍾'.split(' ')],
];
const EMO_SIZE = 'emo-size';
// warianty tego samego skrótu (działają przy pisaniu, ale w palecie pokazujemy jeden)
const GG_ALIASES = new Set([':-)', ':-D', ';-)', ':-P', ':-(', ':-O', ':-*', '8-)', 'XD', '^_^', '<anioł>', '<rotfl>', '<tak>', '<papa>', '<oklaski>']);
// zamiana skrótów na emoji: kody w <…> wszędzie, krótkie (np. „:/”) tylko jako osobne „słowo” – żeby nie psuć linków
const IS_TAG = (k) => /^<[a-ząćęłńóśźż0-9]+>$/i.test(k);
const GG_SHORT = GG_CODES.filter(([k]) => !IS_TAG(k));
const GG_TAGS = new Map(GG_CODES.filter(([k]) => IS_TAG(k)).map(([k, v]) => [k.toLowerCase(), v]));
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const GG_SHORT_RE = new RegExp(`(^|\\s)(${GG_SHORT.map(([k]) => reEsc(k)).join('|')})(?=\\s|$|[.,!?])`, 'gi');
function ggConvert(text) {
  return String(text || '')
    .replace(/<[a-ząćęłńóśźż0-9]+>/gi, (m) => GG_TAGS.get(m.toLowerCase()) || m)
    .replace(GG_SHORT_RE, (m, pre, code) => pre + (GG_SHORT.find(([k]) => k.toLowerCase() === code.toLowerCase())?.[1] || code));
}
// wiadomość złożona wyłącznie z 1–3 emoji → duże (jak w GG)
const onlyEmoji = (s) => { const t = String(s).replace(/\s/g, ''); return t && t.length <= 24 && /^(\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️)+$/u.test(t) && [...t.matchAll(/\p{Extended_Pictographic}/gu)].length <= 3; };
function emoRecent() { try { return JSON.parse(localStorage.getItem('emo_recent') || '[]'); } catch { return []; } }
function emoRemember(e) { try { localStorage.setItem('emo_recent', JSON.stringify([e, ...emoRecent().filter((x) => x !== e)].slice(0, 24))); } catch { /* brak */ } }
function emojiPanelHtml(tab) {
  const recent = emoRecent();
  const tabs = [...(recent.length ? [['recent', '🕘', recent]] : []), ...EMOJI_TABS];
  const cur = tabs.find((t) => t[0] === tab) || tabs.find((t) => t[0] === 'gg');
  const body = cur[0] === 'gg'
    ? GG_CODES.filter(([k]) => !GG_ALIASES.has(k)).map(([code, e, name]) => `<button type="button" class="emo gg" data-emo="${e}" title="${esc(name)} – wpisz ${esc(code)}"><span>${e}</span><small>${esc(code)}</small></button>`).join('')
    : cur[2].map((e) => `<button type="button" class="emo" data-emo="${e}">${e}</button>`).join('');
  return `<div class="emo-pan" data-emo-pan><div class="emo-tabs">${tabs.map((t) => `<button type="button" data-emo-tab="${t[0]}" class="${t === cur ? 'on' : ''}" title="${t[0] === 'gg' ? 'Klasyczne emotikony Gadu-Gadu' : ''}">${t[1]}</button>`).join('')}</div>
    ${cur[0] === 'gg' ? '<p class="m small emo-hint">Klasyczne skróty z Gadu-Gadu – możesz je też po prostu wpisać, np. :) ;) :P &lt;piwo&gt; &lt;kwiatek&gt;</p>' : ''}
    <div class="emo-grid ${cur[0] === 'gg' ? 'gg' : ''}">${body}</div></div>`;
}
function emoInsert(ta, e) {
  const s = ta.selectionStart ?? ta.value.length; const en = ta.selectionEnd ?? s;
  ta.value = ta.value.slice(0, s) + e + ta.value.slice(en);
  ta.setSelectionRange(s + e.length, s + e.length);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  emoRemember(e);
}
