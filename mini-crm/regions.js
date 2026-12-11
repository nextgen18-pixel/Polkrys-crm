'use strict';
/**
 * Regiony sprzedaży: podział Polski na obszary (np. Wschód / Zachód) z przypisanym opiekunem.
 *  - województwo → region (ustawia administrator), wyjątki dla miast (np. Słupsk → Zachód)
 *  - województwo klienta ustalane z: kolumny „Województwo”, miejsca na mapie (geokodowanie), kodu pocztowego
 *  - przypisanie opiekuna przy imporcie albo zbiorczo dla klientów w bazie (z podglądem)
 */
module.exports = function regions({ app, db, auth, wrap, HttpError, now, getCore }) {
  const VOIVS = ['dolnośląskie', 'kujawsko-pomorskie', 'lubelskie', 'lubuskie', 'łódzkie', 'małopolskie', 'mazowieckie', 'opolskie',
    'podkarpackie', 'podlaskie', 'pomorskie', 'śląskie', 'świętokrzyskie', 'warmińsko-mazurskie', 'wielkopolskie', 'zachodniopomorskie'];
  // propozycja startowa: linia Trójmiasto – Kraków – Zakopane (wschód) / reszta (zachód); administrator może ją zmienić
  const EAST = ['pomorskie', 'warmińsko-mazurskie', 'podlaskie', 'mazowieckie', 'łódzkie', 'świętokrzyskie', 'lubelskie', 'podkarpackie', 'małopolskie'];
  const DEFAULT = () => ({
    regions: [{ key: 'east', name: 'Wschód', ownerId: null }, { key: 'west', name: 'Zachód', ownerId: null }],
    voiv: Object.fromEntries(VOIVS.map((v) => [v, EAST.includes(v) ? 'east' : 'west'])),
    cities: {},
  });
  // kod pocztowy → województwo (w przybliżeniu – okręgi pocztowe nie pokrywają się idealnie z granicami województw)
  const POSTAL = [[0, 9, 'mazowieckie'], [10, 14, 'warmińsko-mazurskie'], [15, 19, 'podlaskie'], [20, 24, 'lubelskie'], [25, 29, 'świętokrzyskie'],
    [30, 34, 'małopolskie'], [35, 39, 'podkarpackie'], [40, 44, 'śląskie'], [45, 49, 'opolskie'], [50, 59, 'dolnośląskie'], [60, 64, 'wielkopolskie'],
    [65, 69, 'lubuskie'], [70, 78, 'zachodniopomorskie'], [80, 84, 'pomorskie'], [85, 89, 'kujawsko-pomorskie'], [90, 99, 'łódzkie']];
  // największe miejscowości → województwo (gdy w pliku jest sama miejscowość, bez kodu i województwa)
  const CITY_VOIV = {'Wrocław': 'dolnośląskie', 'Wałbrzych': 'dolnośląskie', 'Legnica': 'dolnośląskie', 'Jelenia Góra': 'dolnośląskie', 'Lubin': 'dolnośląskie', 'Głogów': 'dolnośląskie', 'Świdnica': 'dolnośląskie', 'Bolesławiec': 'dolnośląskie', 'Oleśnica': 'dolnośląskie', 'Oława': 'dolnośląskie', 'Dzierżoniów': 'dolnośląskie', 'Zgorzelec': 'dolnośląskie', 'Bielawa': 'dolnośląskie', 'Kłodzko': 'dolnośląskie', 'Polkowice': 'dolnośląskie', 'Jawor': 'dolnośląskie', 'Środa Śląska': 'dolnośląskie', 'Trzebnica': 'dolnośląskie', 'Kamienna Góra': 'dolnośląskie', 'Złotoryja': 'dolnośląskie', 'Nowa Ruda': 'dolnośląskie', 'Lwówek Śląski': 'dolnośląskie', 'Bydgoszcz': 'kujawsko-pomorskie', 'Toruń': 'kujawsko-pomorskie', 'Włocławek': 'kujawsko-pomorskie', 'Grudziądz': 'kujawsko-pomorskie', 'Inowrocław': 'kujawsko-pomorskie', 'Brodnica': 'kujawsko-pomorskie', 'Świecie': 'kujawsko-pomorskie', 'Chełmno': 'kujawsko-pomorskie', 'Nakło nad Notecią': 'kujawsko-pomorskie', 'Rypin': 'kujawsko-pomorskie', 'Wąbrzeźno': 'kujawsko-pomorskie', 'Golub-Dobrzyń': 'kujawsko-pomorskie', 'Aleksandrów Kujawski': 'kujawsko-pomorskie', 'Mogilno': 'kujawsko-pomorskie', 'Żnin': 'kujawsko-pomorskie', 'Tuchola': 'kujawsko-pomorskie', 'Ciechocinek': 'kujawsko-pomorskie', 'Solec Kujawski': 'kujawsko-pomorskie', 'Lublin': 'lubelskie', 'Chełm': 'lubelskie', 'Zamość': 'lubelskie', 'Biała Podlaska': 'lubelskie', 'Puławy': 'lubelskie', 'Świdnik': 'lubelskie', 'Kraśnik': 'lubelskie', 'Łuków': 'lubelskie', 'Biłgoraj': 'lubelskie', 'Lubartów': 'lubelskie', 'Łęczna': 'lubelskie', 'Tomaszów Lubelski': 'lubelskie', 'Hrubieszów': 'lubelskie', 'Krasnystaw': 'lubelskie', 'Radzyń Podlaski': 'lubelskie', 'Międzyrzec Podlaski': 'lubelskie', 'Włodawa': 'lubelskie', 'Janów Lubelski': 'lubelskie', 'Ryki': 'lubelskie', 'Opole Lubelskie': 'lubelskie', 'Poniatowa': 'lubelskie', 'Dęblin': 'lubelskie', 'Parczew': 'lubelskie', 'Zielona Góra': 'lubuskie', 'Gorzów Wielkopolski': 'lubuskie', 'Nowa Sól': 'lubuskie', 'Żary': 'lubuskie', 'Żagań': 'lubuskie', 'Świebodzin': 'lubuskie', 'Międzyrzecz': 'lubuskie', 'Kostrzyn nad Odrą': 'lubuskie', 'Gubin': 'lubuskie', 'Słubice': 'lubuskie', 'Sulechów': 'lubuskie', 'Lubsko': 'lubuskie', 'Krosno Odrzańskie': 'lubuskie', 'Drezdenko': 'lubuskie', 'Strzelce Krajeńskie': 'lubuskie', 'Wschowa': 'lubuskie', 'Sulęcin': 'lubuskie', 'Łódź': 'łódzkie', 'Piotrków Trybunalski': 'łódzkie', 'Pabianice': 'łódzkie', 'Tomaszów Mazowiecki': 'łódzkie', 'Bełchatów': 'łódzkie', 'Zgierz': 'łódzkie', 'Skierniewice': 'łódzkie', 'Radomsko': 'łódzkie', 'Kutno': 'łódzkie', 'Zduńska Wola': 'łódzkie', 'Sieradz': 'łódzkie', 'Łowicz': 'łódzkie', 'Wieluń': 'łódzkie', 'Aleksandrów Łódzki': 'łódzkie', 'Ozorków': 'łódzkie', 'Konstantynów Łódzki': 'łódzkie', 'Łęczyca': 'łódzkie', 'Opoczno': 'łódzkie', 'Rawa Mazowiecka': 'łódzkie', 'Głowno': 'łódzkie', 'Brzeziny': 'łódzkie', 'Koluszki': 'łódzkie', 'Łask': 'łódzkie', 'Wieruszów': 'łódzkie', 'Poddębice': 'łódzkie', 'Kraków': 'małopolskie', 'Tarnów': 'małopolskie', 'Nowy Sącz': 'małopolskie', 'Oświęcim': 'małopolskie', 'Chrzanów': 'małopolskie', 'Olkusz': 'małopolskie', 'Nowy Targ': 'małopolskie', 'Bochnia': 'małopolskie', 'Gorlice': 'małopolskie', 'Zakopane': 'małopolskie', 'Skawina': 'małopolskie', 'Andrychów': 'małopolskie', 'Wieliczka': 'małopolskie', 'Niepołomice': 'małopolskie', 'Myślenice': 'małopolskie', 'Wadowice': 'małopolskie', 'Brzesko': 'małopolskie', 'Limanowa': 'małopolskie', 'Trzebinia': 'małopolskie', 'Libiąż': 'małopolskie', 'Bukowno': 'małopolskie', 'Kęty': 'małopolskie', 'Sucha Beskidzka': 'małopolskie', 'Dąbrowa Tarnowska': 'małopolskie', 'Miechów': 'małopolskie', 'Proszowice': 'małopolskie', 'Krynica-Zdrój': 'małopolskie', 'Rabka-Zdrój': 'małopolskie', 'Warszawa': 'mazowieckie', 'Radom': 'mazowieckie', 'Płock': 'mazowieckie', 'Siedlce': 'mazowieckie', 'Pruszków': 'mazowieckie', 'Ostrołęka': 'mazowieckie', 'Legionowo': 'mazowieckie', 'Ciechanów': 'mazowieckie', 'Otwock': 'mazowieckie', 'Piaseczno': 'mazowieckie', 'Mińsk Mazowiecki': 'mazowieckie', 'Żyrardów': 'mazowieckie', 'Sochaczew': 'mazowieckie', 'Wołomin': 'mazowieckie', 'Grodzisk Mazowiecki': 'mazowieckie', 'Marki': 'mazowieckie', 'Ząbki': 'mazowieckie', 'Kobyłka': 'mazowieckie', 'Józefów': 'mazowieckie', 'Mława': 'mazowieckie', 'Sulejówek': 'mazowieckie', 'Płońsk': 'mazowieckie', 'Ostrów Mazowiecka': 'mazowieckie', 'Nowy Dwór Mazowiecki': 'mazowieckie', 'Piastów': 'mazowieckie', 'Łomianki': 'mazowieckie', 'Wyszków': 'mazowieckie', 'Gostynin': 'mazowieckie', 'Sierpc': 'mazowieckie', 'Kozienice': 'mazowieckie', 'Grójec': 'mazowieckie', 'Garwolin': 'mazowieckie', 'Węgrów': 'mazowieckie', 'Sokołów Podlaski': 'mazowieckie', 'Pułtusk': 'mazowieckie', 'Błonie': 'mazowieckie', 'Konstancin-Jeziorna': 'mazowieckie', 'Zielonka': 'mazowieckie', 'Raszyn': 'mazowieckie', 'Lesznowola': 'mazowieckie', 'Karczew': 'mazowieckie', 'Halinów': 'mazowieckie', 'Radzymin': 'mazowieckie', 'Tłuszcz': 'mazowieckie', 'Białobrzegi': 'mazowieckie', 'Przasnysz': 'mazowieckie', 'Żuromin': 'mazowieckie', 'Lipsko': 'mazowieckie', 'Zwoleń': 'mazowieckie', 'Przysucha': 'mazowieckie', 'Szydłowiec': 'mazowieckie', 'Łosice': 'mazowieckie', 'Maków Mazowiecki': 'mazowieckie', 'Opole': 'opolskie', 'Kędzierzyn-Koźle': 'opolskie', 'Nysa': 'opolskie', 'Brzeg': 'opolskie', 'Kluczbork': 'opolskie', 'Prudnik': 'opolskie', 'Strzelce Opolskie': 'opolskie', 'Namysłów': 'opolskie', 'Krapkowice': 'opolskie', 'Głuchołazy': 'opolskie', 'Olesno': 'opolskie', 'Głubczyce': 'opolskie', 'Zdzieszowice': 'opolskie', 'Ozimek': 'opolskie', 'Rzeszów': 'podkarpackie', 'Przemyśl': 'podkarpackie', 'Stalowa Wola': 'podkarpackie', 'Mielec': 'podkarpackie', 'Tarnobrzeg': 'podkarpackie', 'Krosno': 'podkarpackie', 'Dębica': 'podkarpackie', 'Jarosław': 'podkarpackie', 'Sanok': 'podkarpackie', 'Jasło': 'podkarpackie', 'Łańcut': 'podkarpackie', 'Przeworsk': 'podkarpackie', 'Ropczyce': 'podkarpackie', 'Nisko': 'podkarpackie', 'Leżajsk': 'podkarpackie', 'Lubaczów': 'podkarpackie', 'Ustrzyki Dolne': 'podkarpackie', 'Strzyżów': 'podkarpackie', 'Brzozów': 'podkarpackie', 'Kolbuszowa': 'podkarpackie', 'Lesko': 'podkarpackie', 'Białystok': 'podlaskie', 'Suwałki': 'podlaskie', 'Łomża': 'podlaskie', 'Augustów': 'podlaskie', 'Bielsk Podlaski': 'podlaskie', 'Zambrów': 'podlaskie', 'Grajewo': 'podlaskie', 'Hajnówka': 'podlaskie', 'Sokółka': 'podlaskie', 'Łapy': 'podlaskie', 'Siemiatycze': 'podlaskie', 'Kolno': 'podlaskie', 'Mońki': 'podlaskie', 'Wysokie Mazowieckie': 'podlaskie', 'Sejny': 'podlaskie', 'Gdańsk': 'pomorskie', 'Gdynia': 'pomorskie', 'Sopot': 'pomorskie', 'Słupsk': 'pomorskie', 'Tczew': 'pomorskie', 'Starogard Gdański': 'pomorskie', 'Wejherowo': 'pomorskie', 'Rumia': 'pomorskie', 'Chojnice': 'pomorskie', 'Malbork': 'pomorskie', 'Kwidzyn': 'pomorskie', 'Lębork': 'pomorskie', 'Reda': 'pomorskie', 'Pruszcz Gdański': 'pomorskie', 'Kościerzyna': 'pomorskie', 'Bytów': 'pomorskie', 'Kartuzy': 'pomorskie', 'Puck': 'pomorskie', 'Władysławowo': 'pomorskie', 'Ustka': 'pomorskie', 'Człuchów': 'pomorskie', 'Sztum': 'pomorskie', 'Jastarnia': 'pomorskie', 'Hel': 'pomorskie', 'Żukowo': 'pomorskie', 'Kolbudy': 'pomorskie', 'Katowice': 'śląskie', 'Częstochowa': 'śląskie', 'Sosnowiec': 'śląskie', 'Gliwice': 'śląskie', 'Zabrze': 'śląskie', 'Bielsko-Biała': 'śląskie', 'Bytom': 'śląskie', 'Ruda Śląska': 'śląskie', 'Rybnik': 'śląskie', 'Tychy': 'śląskie', 'Dąbrowa Górnicza': 'śląskie', 'Chorzów': 'śląskie', 'Jaworzno': 'śląskie', 'Jastrzębie-Zdrój': 'śląskie', 'Mysłowice': 'śląskie', 'Siemianowice Śląskie': 'śląskie', 'Żory': 'śląskie', 'Tarnowskie Góry': 'śląskie', 'Będzin': 'śląskie', 'Piekary Śląskie': 'śląskie', 'Racibórz': 'śląskie', 'Świętochłowice': 'śląskie', 'Zawiercie': 'śląskie', 'Wodzisław Śląski': 'śląskie', 'Mikołów': 'śląskie', 'Knurów': 'śląskie', 'Czechowice-Dziedzice': 'śląskie', 'Czeladź': 'śląskie', 'Cieszyn': 'śląskie', 'Żywiec': 'śląskie', 'Lubliniec': 'śląskie', 'Myszków': 'śląskie', 'Pszczyna': 'śląskie', 'Bieruń': 'śląskie', 'Łaziska Górne': 'śląskie', 'Ustroń': 'śląskie', 'Wisła': 'śląskie', 'Skoczów': 'śląskie', 'Kielce': 'świętokrzyskie', 'Ostrowiec Świętokrzyski': 'świętokrzyskie', 'Starachowice': 'świętokrzyskie', 'Skarżysko-Kamienna': 'świętokrzyskie', 'Sandomierz': 'świętokrzyskie', 'Końskie': 'świętokrzyskie', 'Busko-Zdrój': 'świętokrzyskie', 'Jędrzejów': 'świętokrzyskie', 'Staszów': 'świętokrzyskie', 'Pińczów': 'świętokrzyskie', 'Włoszczowa': 'świętokrzyskie', 'Opatów': 'świętokrzyskie', 'Kazimierza Wielka': 'świętokrzyskie', 'Chęciny': 'świętokrzyskie', 'Suchedniów': 'świętokrzyskie', 'Olsztyn': 'warmińsko-mazurskie', 'Elbląg': 'warmińsko-mazurskie', 'Ełk': 'warmińsko-mazurskie', 'Ostróda': 'warmińsko-mazurskie', 'Iława': 'warmińsko-mazurskie', 'Giżycko': 'warmińsko-mazurskie', 'Kętrzyn': 'warmińsko-mazurskie', 'Szczytno': 'warmińsko-mazurskie', 'Bartoszyce': 'warmińsko-mazurskie', 'Mrągowo': 'warmińsko-mazurskie', 'Działdowo': 'warmińsko-mazurskie', 'Pisz': 'warmińsko-mazurskie', 'Braniewo': 'warmińsko-mazurskie', 'Lidzbark Warmiński': 'warmińsko-mazurskie', 'Olecko': 'warmińsko-mazurskie', 'Nidzica': 'warmińsko-mazurskie', 'Gołdap': 'warmińsko-mazurskie', 'Węgorzewo': 'warmińsko-mazurskie', 'Nowe Miasto Lubawskie': 'warmińsko-mazurskie', 'Lubawa': 'warmińsko-mazurskie', 'Morąg': 'warmińsko-mazurskie', 'Pasłęk': 'warmińsko-mazurskie', 'Biskupiec': 'warmińsko-mazurskie', 'Dobre Miasto': 'warmińsko-mazurskie', 'Orneta': 'warmińsko-mazurskie', 'Barczewo': 'warmińsko-mazurskie', 'Poznań': 'wielkopolskie', 'Kalisz': 'wielkopolskie', 'Konin': 'wielkopolskie', 'Piła': 'wielkopolskie', 'Ostrów Wielkopolski': 'wielkopolskie', 'Gniezno': 'wielkopolskie', 'Leszno': 'wielkopolskie', 'Swarzędz': 'wielkopolskie', 'Luboń': 'wielkopolskie', 'Śrem': 'wielkopolskie', 'Krotoszyn': 'wielkopolskie', 'Września': 'wielkopolskie', 'Turek': 'wielkopolskie', 'Gostyń': 'wielkopolskie', 'Środa Wielkopolska': 'wielkopolskie', 'Jarocin': 'wielkopolskie', 'Szamotuły': 'wielkopolskie', 'Kościan': 'wielkopolskie', 'Chodzież': 'wielkopolskie', 'Oborniki': 'wielkopolskie', 'Wągrowiec': 'wielkopolskie', 'Nowy Tomyśl': 'wielkopolskie', 'Koło': 'wielkopolskie', 'Złotów': 'wielkopolskie', 'Rawicz': 'wielkopolskie', 'Kórnik': 'wielkopolskie', 'Puszczykowo': 'wielkopolskie', 'Mosina': 'wielkopolskie', 'Pleszew': 'wielkopolskie', 'Słupca': 'wielkopolskie', 'Grodzisk Wielkopolski': 'wielkopolskie', 'Wolsztyn': 'wielkopolskie', 'Czarnków': 'wielkopolskie', 'Trzcianka': 'wielkopolskie', 'Międzychód': 'wielkopolskie', 'Kępno': 'wielkopolskie', 'Ostrzeszów': 'wielkopolskie', 'Murowana Goślina': 'wielkopolskie', 'Suchy Las': 'wielkopolskie', 'Tarnowo Podgórne': 'wielkopolskie', 'Szczecin': 'zachodniopomorskie', 'Koszalin': 'zachodniopomorskie', 'Stargard': 'zachodniopomorskie', 'Kołobrzeg': 'zachodniopomorskie', 'Świnoujście': 'zachodniopomorskie', 'Szczecinek': 'zachodniopomorskie', 'Police': 'zachodniopomorskie', 'Wałcz': 'zachodniopomorskie', 'Białogard': 'zachodniopomorskie', 'Goleniów': 'zachodniopomorskie', 'Gryfino': 'zachodniopomorskie', 'Nowogard': 'zachodniopomorskie', 'Świdwin': 'zachodniopomorskie', 'Choszczno': 'zachodniopomorskie', 'Pyrzyce': 'zachodniopomorskie', 'Darłowo': 'zachodniopomorskie', 'Łobez': 'zachodniopomorskie', 'Myślibórz': 'zachodniopomorskie', 'Gryfice': 'zachodniopomorskie', 'Barlinek': 'zachodniopomorskie', 'Kamień Pomorski': 'zachodniopomorskie', 'Międzyzdroje': 'zachodniopomorskie', 'Drawsko Pomorskie': 'zachodniopomorskie', 'Sławno': 'zachodniopomorskie', 'Dębno': 'zachodniopomorskie'};
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/\s+/g, ' ').trim();
  const voivOf = (s) => { const n = norm(s).replace(/^woj(ewodztwo|\.)?\s*/, ''); return VOIVS.find((v) => norm(v) === n) || null; };
  const getCfg = () => {
    const r = db.prepare("SELECT json FROM app_settings WHERE key='regions'").get();
    const c = r ? JSON.parse(r.json) : DEFAULT();
    c.voiv = { ...DEFAULT().voiv, ...(c.voiv || {}) }; c.cities = c.cities || {};
    return c;
  };
  const setCfg = (c) => db.prepare("INSERT INTO app_settings (key,json) VALUES ('regions',?) ON CONFLICT(key) DO UPDATE SET json=excluded.json").run(JSON.stringify(c));
  const labelOf = (c) => {
    if (!c.geo_q) return '';
    return db.prepare('SELECT label FROM geocache WHERE q=?').get(c.geo_q)?.label || '';
  };
  /** województwo klienta + skąd je wiadomo */
  function locate(c) {
    if ((c.country || 'PL') !== 'PL') return { voiv: null, via: 'zagranica' };
    const v1 = voivOf(c.voivodeship); if (v1) return { voiv: v1, via: 'kolumna „Województwo”' };
    const lab = labelOf(c).match(/wojew[oó]dztwo\s+([a-ząćęłńóśźż-]+)/i); const v2 = lab && voivOf(lab[1]); if (v2) return { voiv: v2, via: 'mapa' };
    // gdy brak geokodowania klienta – może ta sama miejscowość jest już w pamięci mapy
    if (c.city) {
      const hit = db.prepare("SELECT label FROM geocache WHERE q LIKE ? AND label LIKE '%województwo%' LIMIT 1").get(`%|${norm(c.city).replace(/[%_]/g, '')}%`);
      const m = hit?.label.match(/wojew[oó]dztwo\s+([a-ząćęłńóśźż-]+)/i); const v3 = m && voivOf(m[1]); if (v3) return { voiv: v3, via: 'mapa (miejscowość)' };
    }
    const big = c.city && Object.keys(CITY_VOIV).find((k) => norm(k) === norm(c.city));
    if (big) return { voiv: CITY_VOIV[big], via: 'miejscowość' };
    const pc = String(c.postal || '').match(/(\d{2})\s*-?\s*\d{3}/) || String(c.address || '').match(/\b(\d{2})-\d{3}\b/);
    if (pc) { const n = Number(pc[1]); const p = POSTAL.find(([a, b]) => n >= a && n <= b); if (p) return { voiv: p[2], via: 'kod pocztowy' }; }
    return { voiv: null, via: '' };
  }
  /** region i opiekun dla klienta (albo danych z importu) */
  function regionFor(c, cfg = getCfg()) {
    const ck = c.city && Object.keys(cfg.cities).find((k) => norm(k) === norm(c.city)); const city = ck && cfg.cities[ck];
    if (city) { const reg = cfg.regions.find((r) => r.key === city); if (reg) return { region: reg, voiv: null, via: 'wyjątek dla miejscowości' }; }
    const { voiv, via } = locate(c);
    const reg = voiv && cfg.regions.find((r) => r.key === cfg.voiv[voiv]);
    return { region: reg || null, voiv, via };
  }
  const ownerForData = (d) => { const cfg = getCfg(); const r = regionFor(d, cfg); return r.region?.ownerId || null; };

  app.get('/api/regions', auth, wrap((req, res) => {
    res.json({ ...getCfg(), voivodeships: VOIVS });
  }));
  app.put('/api/regions', auth, wrap((req, res) => {
    if (!getCore().isAdmin(req.user)) throw new HttpError(403, 'Tylko administrator');
    const b = req.body || {};
    const regions = (Array.isArray(b.regions) ? b.regions : []).slice(0, 8).map((r, i) => ({
      key: String(r.key || `r${i}`).replace(/[^a-z0-9_-]/gi, '').slice(0, 20) || `r${i}`,
      name: String(r.name || '').trim().slice(0, 40) || `Region ${i + 1}`,
      ownerId: r.ownerId && db.prepare('SELECT 1 FROM users WHERE id=?').get(Number(r.ownerId)) ? Number(r.ownerId) : null,
    }));
    if (regions.length < 1) throw new HttpError(400, 'Dodaj co najmniej jeden region');
    const keys = new Set(regions.map((r) => r.key));
    const voiv = Object.fromEntries(VOIVS.map((v) => [v, keys.has(b.voiv?.[v]) ? b.voiv[v] : regions[0].key]));
    const cities = {};
    Object.entries(b.cities || {}).slice(0, 500).forEach(([k, v]) => { const name = String(k).trim().slice(0, 80); if (norm(name) && keys.has(v)) cities[name.charAt(0).toUpperCase() + name.slice(1)] = v; });
    setCfg({ regions, voiv, cities });
    res.json(getCfg());
  }));
  // podgląd / przypisanie opiekunów wg regionów (klienci zaznaczeni albo wszyscy widoczni)
  app.post('/api/regions/assign', auth, wrap((req, res) => {
    const core = getCore();
    if (!core.isAdmin(req.user) && !core.feature(req.user, 'changeOwner')) throw new HttpError(403, 'Nie masz uprawnień do zmiany opiekuna');
    const b = req.body || {};
    const cfg = getCfg();
    const v = core.visibleWhere(req.user);
    const ids = Array.isArray(b.ids) && b.ids.length ? b.ids.map(Number).filter(Boolean).slice(0, 20000) : null;
    let rows = db.prepare(`SELECT c.* FROM clients c WHERE ${v.sql}${b.stage === 'lead' || b.stage === 'client' ? ` AND c.stage='${b.stage}'` : ''}`).all(...v.params);
    if (ids) { const set = new Set(ids); rows = rows.filter((c) => set.has(c.id)); }
    const users = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
    const change = []; const same = []; const unknown = []; const noOwner = [];
    for (const c of rows) {
      const r = regionFor(c, cfg);
      const item = { id: c.id, name: c.name, city: c.city || '', voiv: r.voiv, via: r.via, region: r.region?.name || '', from: users.get(c.owner_id) || '–', to: r.region ? users.get(r.region.ownerId) || '' : '' };
      if (!r.region) unknown.push(item);
      else if (!r.region.ownerId) noOwner.push(item);
      else if (r.region.ownerId === c.owner_id) same.push(item);
      else change.push({ ...item, toId: r.region.ownerId });
    }
    if (b.apply) {
      const t = now(); const st = db.prepare('UPDATE clients SET owner_id=?, updated_at=? WHERE id=?');
      db.transaction(() => change.forEach((x) => st.run(x.toId, t, x.id)))();
    }
    const byTo = {}; change.forEach((x) => { byTo[x.to] = (byTo[x.to] || 0) + 1; });
    res.json({ applied: !!b.apply, total: rows.length, change: change.slice(0, 500), changeCount: change.length, byTo, same: same.length, unknown: unknown.slice(0, 300), unknownCount: unknown.length, noOwner: noOwner.length });
  }));
  return { ownerForData, regionFor, locate, configured: () => getCfg().regions.some((r) => r.ownerId) };
};
