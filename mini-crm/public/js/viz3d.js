'use strict';
/* ================= Wizualizacja 3D kartonu na pizzę (Oferty → 🎨 Wizualizacja 3D) =================
 * Rozmiary z katalogu produktów (np. „Pizza 320/40 EBSK”): wymiar wewn. / wysokość, fala E/B (grubość),
 * BS biało-szary / SS szaro-szary, rogi K proste / Ś ścięte. Grafika klienta na wieku (druk 1 kolor lub pełny kolor).
 * Szczegóły: bigi (zaokrąglone zgięcia), ścianki z jednej warstwy tektury, języczek wieka, wycięcie na palec,
 * klapki boczne, przekrój fali na krawędziach cięcia. Obraz statyczny JPG/PNG do oferty lub maila.
 */
S.viz = {
  key: '', L: 320, H: 40, wave: 'E', color: 'BS', corner: 'K', board: 'whitekraft', ink: '#1b1b1b', mono: true, scale: 0.86,
  angle: 0, view: 'closed', img: null, imgName: '', shots: [], quality: 'std', label: '',
};
const VIZ_INKS = [['#1b1b1b', 'Czarny'], ['#c8281e', 'Czerwony'], ['#1f6b3a', 'Zielony'], ['#1d3f8f', 'Granatowy'], ['#6a3b1f', 'Brąz'], ['orig', 'Oryginalne kolory (druk pełnokolorowy)']];
const VIZ_BOARDS = {
  whitekraft: { out: '#fdfdfd', inn: '#9a7552', edge: '#ece6da', speck: 0.018, neutral: true, name: 'Biało-brązowa (biała na zewnątrz, brązowa w środku)' },
  kraft: { out: '#94704e', inn: '#9c7856', edge: '#a3805a', speck: 0.07, name: 'Brązowa (brąz w środku i na zewnątrz)' },
};
const VIZ_EXPO = 0.425; const VIZ_ENV = 0.2; // ekspozycja i odbicia otoczenia – kalibracja kolorów do projektu
const VIZ_VIEWS = [['closed', 'Zamknięty 3/4'], ['back', 'Z tyłu 3/4'], ['open', 'Otwarty'], ['top', 'Z góry (nadruk)'], ['front', 'Z przodu'], ['stack', 'Stos 3 szt.']];
const VIZ_Q = { std: [1600, 1200, 'Standard 1600×1200 – do maila'], hi: [2400, 1800, 'Wysoka 2400×1800 – do druku'] };
/* tło zdjęcia: [góra, środek, dół] */
const VIZ_BGS = { light: ['Jasne studio', '#d9dce0', '#eceef0', '#d3d6db'], grey: ['Szare studio', '#a9aaab', '#b9babb', '#a3a4a5'], warm: ['Ciepły beż', '#d9cfc2', '#efe8dd', '#d0c4b4'] };
const vizBg = () => { let k = S.viz.bg; if (!k) { try { k = localStorage.getItem('viz_bg'); } catch { /* prywatny tryb */ } } return VIZ_BGS[k] ? k : 'light'; };
const VIZ_TILE = 3.2; // powtórzenie faktury papieru: co 320 mm (stała skala włókien i fali na każdej ściance)
let VZ = null;

const vizScript = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error(`Nie udało się wczytać ${src}`)); document.head.appendChild(s); });
async function vizLoad() {
  if (!window.THREE) await vizScript('/vendor/three/three.min.js');
  if (!THREE.OrbitControls) await vizScript('/vendor/three/OrbitControls.js');
  if (!THREE.RoomEnvironment) await vizScript('/vendor/three/RoomEnvironment.js');
}
/** kartony na pizzę z katalogu ofert: „Pizza 320/40 EBSK …” → klucz 320/40 EBSK */
function vizBoxes() {
  const map = new Map();
  (S.of.products || []).forEach((p) => {
    // rozmiar: 320/40 (kwadrat) albo 334/237/43, 600/400/50 (prostokąt: długość / szerokość / wysokość)
    const n = String(p.name); const sz = n.match(/^Pizza\s+(\d{3})\/(\d{2,3})(?:\/(\d{2,3}))?/i); if (!sz) return;
    const L = +sz[1]; const W = sz[3] ? +sz[2] : L; const H = sz[3] ? +sz[3] : +sz[2]; if (H < 15 || H > 120) return;
    // skrót gdziekolwiek po rozmiarze: EBSK, ESScK-A100, „380g ESSK”, EBBK (biało-biały), ESCŚ
    const c = n.slice(sz[0].length).match(/(?:^|\s)([EB])(BS|BB|SSc|SC|SS)([KŚ])(?=[\s-]|$)/i); if (!c) return;
    const code = `${c[1].toUpperCase()}${c[2].toUpperCase().replace('SSC', 'SSc')}${c[3].toUpperCase()}`;
    const key = `${L}${W !== L ? `/${W}` : ''}/${H} ${code}`;
    if (!map.has(key)) map.set(key, { key, L, W, H, wave: c[1].toUpperCase(), color: /^B[SB]/i.test(c[2]) ? 'BS' : 'SS', corner: c[3].toUpperCase(), n: 0 });
    map.get(key).n++;
  });
  return [...map.values()].sort((a, b) => a.L - b.L || a.H - b.H || a.key.localeCompare(b.key));
}
const vizLabel = (v) => `Karton na pizzę (FEFCO 0426) ${v.L}×${v.W || v.L}×${v.H} mm · fala ${v.wave} · ${v.board === 'kraft' ? 'brązowy' : 'biało-brązowy'}${v.flood ? ' · pełny zadruk (apla)' : ''} · rogi ${v.corner === 'Ś' ? 'ścięte z przodu' : 'proste'}`;

async function renderViz(body) {
  if (!VIZ_BOARDS[S.viz.board]) S.viz.board = 'whitekraft';
  S.viz.mode = '3d'; // jeden generator: model 3D kartonu (FEFCO 0426/0427)
  return renderViz3d(body);
}
async function renderViz3d(body) {
  const boxes = vizBoxes();
  const v = S.viz;
  if (!v.key && !v.own && boxes.length) { const d = boxes.find((b) => b.L === 320) || boxes[0]; Object.assign(v, { key: d.key, L: d.L, W: d.W !== d.L ? d.W : null, H: d.H, wave: d.wave, color: d.color, corner: d.corner, board: d.color === 'BS' ? 'whitekraft' : 'kraft' }); }
  body.innerHTML = `<div class="viz">
    <div class="viz-stage glass" id="viz-stage"><div class="viz-hint" id="viz-hint">Kadr studyjny (statyczny) – gotowy do oferty</div><button type="button" class="btn sm pri viz-orbit-shot ${S.viz.orbit ? '' : 'hide'}" data-vz-act="shot" title="Zapisz obraz dokładnie z tego, obróconego widoku">📸 Zapisz ten widok</button><button type="button" class="btn sm viz-orbit" data-vz-act="orbit">🔄 Obracaj 3D</button>
      <div class="viz-dims" id="viz-dims"></div><div class="viz-load" id="viz-load">Wczytywanie silnika 3D…</div></div>
    <aside class="viz-side">
      <div class="card glass pad"><h4>Karton</h4>
        <label class="field"><span>Rozmiar z generatora ofert</span><select data-vz="key">${boxes.map((b) => `<option value="${esc(b.key)}" ${v.key === b.key ? 'selected' : ''}>${esc(b.key)} – ${b.W && b.W !== b.L ? `${b.L / 10}×${b.W / 10}` : b.L / 10} cm, wys. ${b.H} mm</option>`).join('')}<option value="" ${v.key ? '' : 'selected'}>✏️ Własny wymiar…</option></select></label>
        <div class="grid3 ${v.key ? 'hide' : ''}" id="viz-own">
          <label class="field"><span>Długość wewn. (mm)</span><input type="number" data-vz="L" value="${v.L}" min="120" max="700"></label>
          <label class="field"><span>Szerokość wewn. (mm)</span><input type="number" data-vz="W" value="${v.W || ''}" min="80" max="700" placeholder="= długość (kwadrat)"></label>
          <label class="field"><span>Wysokość (mm)</span><input type="number" data-vz="H" value="${v.H}" min="20" max="120"></label>
          <label class="field"><span>Fala</span><select data-vz="wave">${optList([['E', 'E (cienka)'], ['B', 'B (gruba)']], v.wave)}</select></label>
          <label class="field"><span>Rogi</span><select data-vz="corner">${optList([['K', 'K – proste'], ['Ś', 'Ś – ścięte']], v.corner)}</select></label>
        </div>
        <label class="field"><span>Tektura</span><select data-vz="board">${Object.entries(VIZ_BOARDS).map(([k, b]) => `<option value="${k}" ${v.board === k ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>
      </div>
      <div class="card glass pad"><h4>Projekt klienta (wieko)</h4>
        <input type="file" data-vz-file accept="image/png,image/jpeg,image/svg+xml,image/webp,application/pdf,.pdf" hidden>
        <button class="btn full" data-vz-act="upload">⇪ Wgraj projekt (PDF z matrycy NG, PNG, JPG, SVG)</button>
        <p class="m small">${v.imgName ? `Wgrano: <b>${esc(v.imgName)}</b>` : 'Możesz też upuścić plik na podgląd.'}</p>${v.ngInfo ? `<p class="hint small">📐 ${esc(v.ngInfo)}</p>` : ''}<p class="m small">PDF z matrycy (np. NG197112026T): grafika wieka zostanie wycięta automatycznie.</p>
        <div class="viz-inks">${VIZ_INKS.map(([c, n]) => `<button type="button" title="${esc(n)}" data-vz-ink="${c}" class="${v.ink === c ? 'on' : ''} ${c === 'orig' ? 'orig' : ''}" ${c === 'orig' ? '' : `style="background:${c}"`}></button>`).join('')}</div>
        <label class="chk"><input type="checkbox" data-vz="mono" ${v.mono ? 'checked' : ''}> druk jednokolorowy (białe tło grafiki znika)</label>
        <label class="field"><span>Wielkość nadruku <b id="viz-sc">${Math.round(v.scale * 100)}%</b></span><input type="range" min="30" max="100" value="${Math.round(v.scale * 100)}" data-vz="scale"></label>
      </div>
      <div class="card glass pad"><h4>Ujęcie</h4>
        <div class="viz-views">${VIZ_VIEWS.map(([k, l]) => `<button type="button" class="btn sm ${v.view === k ? 'pri' : ''}" data-vz-view="${k}">${l}</button>`).join('')}</div>
        <label class="field"><span>Otwarcie wieka <b id="viz-an">${v.angle}°</b></span><input type="range" min="0" max="110" value="${v.angle}" data-vz="angle"></label>
      </div>
      <div class="card glass pad"><h4>Obraz do oferty</h4>
        <label class="field"><span>Jakość</span><select data-vz="quality">${Object.entries(VIZ_Q).map(([k, q]) => `<option value="${k}" ${v.quality === k ? 'selected' : ''}>${q[2]}</option>`).join('')}</select></label>
        <label class="field"><span>Tło</span><select data-vz="bg">${Object.entries(VIZ_BGS).map(([k, b]) => `<option value="${k}" ${vizBg() === k ? 'selected' : ''}>${b[0]}</option>`).join('')}</select></label>
        <div class="btn-row"><button class="btn pri" data-vz-act="shot">📸 Generuj obraz</button><button class="btn" data-vz-act="set">🗂 3 ujęcia naraz</button><button class="btn" data-vz-act="png" title="Przezroczyste tło – do wstawienia na stronę, do katalogu lub na własne tło">PNG bez tła</button></div>
        <div class="viz-shots" id="viz-shots"></div>
      </div>
    </aside></div>`;
  vizDrawShots();
  try { await vizLoad(); } catch (er) { document.getElementById('viz-load').textContent = er.message; return; }
  if (!document.getElementById('viz-stage')) return;
  document.getElementById('viz-load')?.remove();
  vizInit();
}

/* ---------- Silnik ---------- */
function vizInit() {
  const T = THREE; const stage = document.getElementById('viz-stage');
  if (VZ) vizDispose();
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputEncoding = T.sRGBEncoding; renderer.toneMapping = T.LinearToneMapping; renderer.toneMappingExposure = VIZ_EXPO; // bez przepalenia: biel jak na zdjęciu, kolory nadruku zgodne z projektem
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  stage.prepend(renderer.domElement);
  const scene = new T.Scene();
  const pm = new T.PMREMGenerator(renderer); scene.environment = pm.fromScene(new T.RoomEnvironment(), 0.04).texture; pm.dispose();
  const cam = new T.PerspectiveCamera(21, 1, 0.05, 300); // dłuższa ogniskowa jak w fotografii produktowej
  const ctl = new T.OrbitControls(cam, renderer.domElement); ctl.enableDamping = true; ctl.maxPolarAngle = Math.PI; /* pełny obrót – także od spodu */ ctl.enabled = !!S.viz.orbit;
  // główna lampa (softbox z lewej, z przodu) + „kopuła” rozproszonego światła; miękkość daje uśrednianie wielu próbek (vizSample)
  const hemi = new T.HemisphereLight(0xffffff, 0xffffff, 1); scene.add(hemi);
  const key = new T.DirectionalLight(0xfffaf3, VIZ_LIGHT.key); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0008; key.shadow.normalBias = 0.006;
  const dome = new T.DirectionalLight(0xf6f9ff, VIZ_LIGHT.dome * 2); dome.castShadow = true; dome.shadow.mapSize.set(1024, 1024); dome.shadow.bias = -0.001; dome.shadow.normalBias = 0.008;
  scene.add(key, key.target, dome, dome.target);
  const ground = new T.Mesh(new T.PlaneGeometry(80, 80), new T.ShadowMaterial({ opacity: 0.32 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const contact = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: new T.CanvasTexture(vizContactShadow()), transparent: true, depthWrite: false, opacity: 0.45 }));
  contact.rotation.x = -Math.PI / 2; contact.position.y = 0.0015; contact.renderOrder = -1; scene.add(contact);
  VZ = { contact, T, renderer, scene, cam, ctl, key, dome, hemi, ground, n: 0, rest: 0, dirty: true, stage, root: null, lids: [], mats: {}, printCanvas: document.createElement('canvas'), raf: 0 };
  VZ.printCanvas.width = VZ.printCanvas.height = 2048;
  VZ.acc = vizAccum(); vizStageBg();
  const ro = new ResizeObserver(() => vizResize()); ro.observe(stage); VZ.ro = ro;
  renderer.domElement.addEventListener('pointerdown', () => { VZ.userMoved = true; });
  vizMaterials(); vizBuild(); vizResize(); vizCamera(true);
  const loop = () => {
    if (!document.getElementById('viz-stage') && !VZ.busy) return vizDispose();
    VZ.raf = requestAnimationFrame(loop);
    if (VZ.busy) return; // trwa zapisywanie obrazu
    const from = VZ.cur; const d = S.viz.angle - (VZ.cur ?? 0); VZ.cur = Math.abs(d) < 0.3 ? S.viz.angle : (VZ.cur ?? 0) + d * 0.15;
    if (VZ.cur !== from) vizLids(VZ.cur);
    if (ctl.update() || VZ.cur !== from || VZ.dirty || !VZ.acc) { VZ.dirty = false; VZ.n = 0; VZ.rest = 0; vizLive(true); renderer.render(scene, cam); return; }
    // obraz stoi: dokładamy próbki światła, aż będzie gładki, potem nic nie liczymy (oszczędza baterię)
    if (VZ.n >= VIZ_LIGHT.view || ++VZ.rest < 5) return;
    renderer.getDrawingBufferSize(VZ.buf ||= new T.Vector2());
    for (let k = 0; k < 2 && VZ.n < VIZ_LIGHT.view; k++) vizSample(VZ.n++, VIZ_LIGHT.view, VZ.buf.x, VZ.buf.y);
    if (VZ.n >= 16) vizShow(VZ.n);
  };
  loop();
  if (S.viz.imgSrc) vizLoadImg(S.viz.imgSrc, S.viz.imgName, true); else vizDefaultArt();
  if (S.viz.autoShot) { S.viz.autoShot = false; setTimeout(async () => { if (!VZ) return; vizCamera(true); const sh = await vizShot('jpeg'); sh.sel = true; vizDrawShots(); toast(`Gotowa wizualizacja ${S.viz.key || ''} – możesz pobrać JPG lub PDF z siatką`); }, 1200); }
}
function vizDispose() {
  if (!VZ) return;
  cancelAnimationFrame(VZ.raf); VZ.ro?.disconnect();
  VZ.scene.traverse((o) => { o.geometry?.dispose(); }); VZ.acc?.dispose();
  Object.values(VZ.mats).forEach((m) => { m.map?.dispose(); m.dispose(); });
  VZ.renderer.dispose(); VZ.renderer.forceContextLoss?.(); VZ = null;
}
function vizResize() {
  if (!VZ || VZ.busy) return;
  const w = VZ.stage.clientWidth; const h = VZ.stage.clientHeight;
  if (!w || !h) return;
  VZ.renderer.setSize(w, h, false); VZ.cam.aspect = w / h; VZ.cam.updateProjectionMatrix(); vizFit(); VZ.dirty = true;
}

/* ---------- Światło studyjne ----------
 * Jeden cień z jednej lampy wygląda sztucznie. Gdy obraz stoi, liczymy go wiele razy: za każdym razem lampa jest w trochę innym
 * punkcie softboxa, a światło kopuły pada z innej strony. Średnia daje miękkie cienie, przyciemnienie w załamaniach i gładkie krawędzie. */
const VIZ_LIGHT = { key: 0.95, dome: 0.95, bounce: 0.72, view: 64, shot: 96, soft: 0.17 };
const VIZ_LIVE = { ground: 0.3 }; const VIZ_ACC = { ground: 0.5 };
const vizHalton = (i, b) => { let f = 1; let v = 0; for (let k = i + 1; k > 0; k = Math.floor(k / b)) { f /= b; v += f * (k % b); } return v; };
function vizLids(angle) { VZ.lids.forEach((l) => { const a = l.userData.fixed ?? angle; l.rotation.x = -a * Math.PI / 180; vizLidFlaps(l, a); }); }
/** podgląd w ruchu: jedna lampa z cieniem, kopuła zastąpiona światłem półkuli o tej samej jasności */
function vizLive(on) {
  if (VZ.live === on) return; VZ.live = on; const { hemi, dome, key, ground, contact } = VZ;
  hemi.color.setScalar(on ? VIZ_LIGHT.dome : 0); hemi.groundColor.setScalar(VIZ_LIGHT.bounce);
  dome.visible = !on; contact.visible = on; ground.material.opacity = on ? VIZ_LIVE.ground : VIZ_ACC.ground;
  if (on) { key.position.copy(VZ.keyPos); VZ.cam.clearViewOffset(); }
}
function vizAccum() {
  const { T, renderer: r } = VZ; if (!r.capabilities.isWebGL2 || !r.extensions.has('EXT_color_buffer_float')) return null; // stary sprzęt: zwykły podgląd
  const mk = (depth) => { const t = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, format: T.RGBAFormat, minFilter: T.NearestFilter, magFilter: T.NearestFilter, depthBuffer: depth, stencilBuffer: depth }); /* stencil → głębia 24-bitowa (16 bitów nie rozróżnia papieru od fali) */ t.texture.generateMipmaps = false; return t; };
  const one = mk(true); const sum = mk(false); const vs = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }';
  const add = new T.ShaderMaterial({ uniforms: { t: { value: one.texture } }, vertexShader: vs, fragmentShader: 'uniform sampler2D t; varying vec2 u; void main(){ gl_FragColor = texture2D(t, u); }', depthTest: false, depthWrite: false, transparent: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneFactor });
  // liniowo do 80% jasności (kolory nadruku zgodne z projektem), wyżej łagodne przejście zamiast przepalenia
  const show = new T.ShaderMaterial({ uniforms: { t: { value: sum.texture }, n: { value: 1 }, e: { value: VIZ_EXPO } }, vertexShader: vs, fragmentShader: `uniform sampler2D t; uniform float n; uniform float e; varying vec2 u;
    void main(){ vec4 s = texture2D(t, u) / n; float a = clamp(s.a, 0., 1.); vec3 c = a > 0.0001 ? s.rgb / a * e : vec3(0.);
      c = mix(c, 0.8 + 0.2 * (1. - exp(-(c - 0.8) / 0.2)), step(0.8, c));
      c = mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0031308)), vec3(1. / 2.4)) - 0.055, step(0.0031308, c)); gl_FragColor = vec4(c * a, a); }`, depthTest: false, depthWrite: false, blending: T.NoBlending });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), add); quad.frustumCulled = false; const sc = new T.Scene(); sc.add(quad); const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return { one, sum, add, show, quad, sc, cam, dispose() { one.dispose(); sum.dispose(); add.dispose(); show.dispose(); quad.geometry.dispose(); } };
}
function vizSample(i, total, w, h) {
  const { T, renderer: r, acc, cam, key, dome } = VZ; vizLive(false);
  if (acc.one.width !== w || acc.one.height !== h) { acc.one.setSize(w, h); acc.sum.setSize(w, h); }
  const R = VZ.radius; const kd = VZ.keyPos.length();
  const a = 2 * Math.PI * vizHalton(i, 2); const q = Math.sqrt(vizHalton(i, 3)) * kd * VIZ_LIGHT.soft;
  const right = new T.Vector3().crossVectors(VZ.keyPos, new T.Vector3(0, 1, 0)).normalize(); const up = new T.Vector3().crossVectors(right, VZ.keyPos).normalize();
  key.position.copy(VZ.keyPos).addScaledVector(right, Math.cos(a) * q).addScaledVector(up, Math.sin(a) * q);
  const y = 0.17 + 0.83 * vizHalton(i, 5); const b = 2 * Math.PI * vizHalton(i, 7); const m = Math.sqrt(1 - y * y);
  const dir = new T.Vector3(Math.cos(b) * m, y, Math.sin(b) * m); dome.position.copy(VZ.center).addScaledVector(dir, R * 3); dome.target.position.copy(VZ.center);
  dome.intensity = VIZ_LIGHT.dome * 2 * (1 + 0.35 * (dir.z * 0.8 - dir.x * 0.6)); // jaśniej od strony okna (przód, lewo)
  cam.setViewOffset(w, h, vizHalton(i, 2) - 0.5, vizHalton(i, 3) - 0.5, w, h);
  r.toneMappingExposure = 1; r.setRenderTarget(acc.one); r.render(VZ.scene, cam); r.toneMappingExposure = VIZ_EXPO; // ekspozycja dopiero przy pokazywaniu średniej
  const auto = r.autoClear; r.autoClear = false; r.setRenderTarget(acc.sum); if (!i) r.clear(true, false, false);
  acc.quad.material = acc.add; r.render(acc.sc, acc.cam); r.autoClear = auto; r.setRenderTarget(null); cam.clearViewOffset();
}
function vizShow(n) { const { renderer: r, acc } = VZ; acc.show.uniforms.n.value = n; acc.quad.material = acc.show; r.setRenderTarget(null); r.render(acc.sc, acc.cam); }
/** dopasowanie kadru: karton mieści się cały niezależnie od proporcji okna i wielkości */
function vizFit() {
  if (!VZ?.root || S.viz.orbit || S.viz.camRef) return;
  const { T, cam, ctl } = VZ; if (cam.position.distanceTo(ctl.target) < 1e-3) return; /* kamera jeszcze nieustawiona */ vizLids(S.viz.angle); VZ.root.updateMatrixWorld(true);
  const pts = []; VZ.root.traverse((o) => { if (!o.isMesh) return; o.geometry.boundingBox || o.geometry.computeBoundingBox(); const { min, max } = o.geometry.boundingBox; for (let k = 0; k < 8; k++) pts.push(new T.Vector3(k & 1 ? max.x : min.x, k & 2 ? max.y : min.y, k & 4 ? max.z : min.z).applyMatrix4(o.matrixWorld)); });
  const p = new T.Vector3(); const rt = new T.Vector3(); const up = new T.Vector3(); const tan = Math.tan(cam.fov * Math.PI / 360);
  ctl.minDistance = 0; ctl.maxDistance = Infinity;
  for (let k = 0; k < 7; k++) {
    cam.lookAt(ctl.target); cam.updateMatrixWorld(true); let x0 = 9; let x1 = -9; let y0 = 9; let y1 = -9;
    for (const q of pts) { p.copy(q).project(cam); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const dist = cam.position.distanceTo(ctl.target); rt.setFromMatrixColumn(cam.matrixWorld, 0); up.setFromMatrixColumn(cam.matrixWorld, 1);
    const mv = rt.multiplyScalar((x0 + x1) / 2 * dist * tan * cam.aspect).addScaledVector(up, ((y0 + y1) / 2 + 0.01) * dist * tan); cam.position.add(mv); ctl.target.add(mv);
    const f = Math.max((x1 - x0) / 2 / 0.9, (y1 - y0) / 2 / 0.87); cam.position.sub(ctl.target).multiplyScalar(f).add(ctl.target);
  }
  const d = cam.position.distanceTo(ctl.target); ctl.minDistance = d * 0.25; ctl.maxDistance = d * 3; cam.near = d * 0.03; cam.far = d * 12; cam.updateProjectionMatrix(); vizLids(VZ.cur ?? S.viz.angle); VZ.dirty = true;
}
function vizStageBg() { if (VZ) VZ.stage.style.background = `center / cover url(${vizStudioBg(640, 480).toDataURL('image/jpeg', 0.92)})`; }

/* ---------- Tekstury ---------- */
function vizNoise(color, speck, size = 1024, seed = 12345, neutral = false) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
  g.fillStyle = color; g.fillRect(0, 0, size, size);
  let s = seed; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < size * size * 0.018; i++) { const v = r() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${speck * r()})`; g.fillRect(r() * size, r() * size, 1 + r() * 2, 1 + r() * 2); }
  for (let i = 0; i < 700; i++) { g.strokeStyle = neutral ? `rgba(120,122,126,${speck * 0.6 * r()})` : `rgba(80,50,20,${speck * 0.7 * r()})`; g.lineWidth = 0.6; g.beginPath(); const x = r() * size; const y = r() * size; const a = r() * 6.28; const l = 4 + r() * 16; g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
  return c;
}
/** mapa normalnych: delikatne pasy fali widoczne przez warstwę papieru + drobne włókna */
function vizPaperNormal(wave) {
  const S2 = 512; const c = document.createElement('canvas'); c.width = c.height = S2; const g = c.getContext('2d');
  const img = g.createImageData(S2, S2); const d = img.data; const n = wave === 'B' ? 46 : 80; let s = 4242; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  const hgt = new Float32Array(S2 * S2);
  for (let y = 0; y < S2; y++) for (let x = 0; x < S2; x++) hgt[y * S2 + x] = 0.55 * Math.sin((x / S2) * Math.PI * 2 * n) + 0.45 * (r() - 0.5);
  for (let y = 0; y < S2; y++) for (let x = 0; x < S2; x++) {
    const i = y * S2 + x; const dx = hgt[y * S2 + ((x + 1) % S2)] - hgt[y * S2 + ((x - 1 + S2) % S2)]; const dy = hgt[((y + 1) % S2) * S2 + x] - hgt[((y - 1 + S2) % S2) * S2 + x];
    const nx = -dx * 0.5; const ny = -dy * 0.5; const nz = 1; const l = Math.hypot(nx, ny, nz);
    d[i * 4] = (nx / l * 0.5 + 0.5) * 255; d[i * 4 + 1] = (ny / l * 0.5 + 0.5) * 255; d[i * 4 + 2] = (nz / l * 0.5 + 0.5) * 255; d[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0); return c;
}
function vizContactShadow() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 30, 128, 128, 128); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(0.55, 'rgba(0,0,0,.28)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256); return c;
}
/** przekrój tektury falistej: dwie warstwy płaskie + sinusoida fali */
function vizFlute(color, wave) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = color; g.fillRect(0, 0, 512, 64);
  // przekrój tektury: przy jasnej (białej) tekturze fala ledwo widoczna – cienka, jasna krawędź jak na zdjęciu, a nie ciemny „drewniany” pas
  const lt = (() => { const h = color.replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16); return (((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) / 255; })();
  const a1 = lt > 0.8 ? 0.12 : 0.4; const a2 = lt > 0.8 ? 0.22 : 0.6;
  g.fillStyle = `rgba(90,70,40,${a1})`; g.fillRect(0, 0, 512, 7); g.fillRect(0, 57, 512, 7);
  g.strokeStyle = `rgba(110,80,45,${a2})`; g.lineWidth = 3; g.beginPath();
  for (let x = 0; x <= 512; x += 2) { const y = 32 + Math.sin(x / 512 * Math.PI * 2 * 8) * 22; x ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke();
  return c;
}
function vizTex(c, rx = 1, ry = 1) {
  const T = VZ.T; const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = VZ.renderer.capabilities.getMaxAnisotropy();
  t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx, ry); return t;
}
function vizMaterials() {
  if (!VIZ_BOARDS[S.viz.board]) S.viz.board = 'whitekraft';
  const T = VZ.T; const b = VIZ_BOARDS[S.viz.board];
  const nrm = vizTex(vizPaperNormal(S.viz.wave)); nrm.encoding = T.LinearEncoding;
  const mk = (map, rough = 0.9, nm = true) => new T.MeshStandardMaterial({ map, roughness: rough, metalness: 0, side: T.DoubleSide, envMapIntensity: VIZ_ENV, ...(nm ? { normalMap: nrm, normalScale: new T.Vector2(0.085, 0.085) } : {}) });
  Object.values(VZ.mats).forEach((m) => { m.map?.dispose(); m.normalMap?.dispose(); m.dispose(); });
  VZ.mats = { out: mk(vizTex(vizNoise(S.viz.flood || b.out, b.speck, 1024, 12345, b.neutral && !S.viz.flood))), inn: mk(vizTex(vizNoise(b.inn, b.speck * 1.4, 1024, 777))), edge: (S.viz.flood || S.viz.floodLid) ? mk(vizTex(vizNoise(S.viz.flood || S.viz.floodLid, b.speck, 256, 31, false)), 0.9, false) : mk(vizTex(vizFlute(b.edge, S.viz.wave)), 0.95, false) /* apla: krawędzie w kolorze nadruku – karton jednolity, bez prześwitów */, print: mk(null, 0.84) };
  VZ.mats.lid = S.viz.floodLid ? mk(vizTex(vizNoise(S.viz.floodLid, b.speck, 1024, 4242, false))) : VZ.mats.out; // apla tylko na wieku i jego klapach
  [VZ.mats.out, VZ.mats.inn, VZ.mats.lid].forEach((m) => { m.userData.tile = true; }); // faktura w stałej skali, nie rozciągnięta na ściankę
  VZ.mats.print.map = vizTex(VZ.printCanvas); vizPrint(); vizSideMats();
}
/** ścianka z nadrukiem (z matrycy): tektura × grafika, ten sam kolor farby co na wieku */
function vizSideMats() {
  const v = S.viz; VZ.side = {}; if (!v.sides) return;
  const b = VIZ_BOARDS[v.board];
  for (const [k, src] of Object.entries(v.sides)) {
    const mat = new VZ.T.MeshStandardMaterial({ roughness: 0.88, metalness: 0, side: VZ.T.DoubleSide, envMapIntensity: VIZ_ENV, normalMap: VZ.mats.out.normalMap, normalScale: new VZ.T.Vector2(0.22, 0.22) });
    const img = new Image(); img.onload = () => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d');
      g.drawImage(vizNoise(b.out, b.speck, Math.max(c.width, c.height), 55, b.neutral), 0, 0);
      const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const og = o.getContext('2d'); og.drawImage(img, 0, 0);
      if (v.mono && v.ink !== 'orig') { const d = og.getImageData(0, 0, o.width, o.height); const p = d.data; for (let i = 0; i < p.length; i += 4) { const L = (p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11) / 255; p[i + 3] = Math.round(255 * Math.min(1, (1 - L) * 1.2)); p[i] = p[i + 1] = p[i + 2] = 0; } og.putImageData(d, 0, 0); og.globalCompositeOperation = 'source-in'; og.fillStyle = v.ink; og.fillRect(0, 0, o.width, o.height); }
      g.globalCompositeOperation = 'multiply'; g.globalAlpha = v.mono ? 0.9 : 1; g.drawImage(o, 0, 0);
      mat.map = vizTex(c); mat.needsUpdate = true; if (VZ) VZ.dirty = true;
    };
    img.src = src; VZ.side[k] = mat;
  }
}
/** wieko: tektura + bigi (linie zgięć) + grafika klienta */
function vizPrint() {
  if (!VZ) return;
  const v = S.viz; const b = VIZ_BOARDS[v.board]; const S2 = 2048; const g = VZ.printCanvas.getContext('2d');
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.drawImage(vizNoise(b.out, b.speck, S2, 99, b.neutral), 0, 0);
  if (v.img) {
    // wieko prostokątne: płótno nadruku jest kwadratowe i rozciąga się na wieko – kompensujemy proporcje, żeby grafika nie była zniekształcona
    const kx = VZ.geo ? VZ.geo.Lx / VZ.geo.Lz : 1; let w = S2 * v.scale; const ar = (v.img.naturalHeight / v.img.naturalWidth || 1) * kx; let h = w * ar; if (h > S2 * v.scale) { h = S2 * v.scale; w = h / ar; } const x = (S2 - w) / 2; const y = (S2 - h) / 2;
    const o = document.createElement('canvas'); o.width = o.height = S2; const og = o.getContext('2d');
    og.filter = 'blur(0.8px)'; og.drawImage(v.img, x, y, w, h); og.filter = 'none';
    if (v.mono && v.ink !== 'orig') {
      const d = og.getImageData(0, 0, S2, S2); const p = d.data;
      for (let i = 0; i < p.length; i += 4) { const L = (p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11) / 255; p[i + 3] = Math.round(p[i + 3] * Math.min(1, (1 - L) * 1.2)); p[i] = p[i + 1] = p[i + 2] = 0; }
      og.putImageData(d, 0, 0); og.globalCompositeOperation = 'source-in'; og.fillStyle = v.ink; og.fillRect(0, 0, S2, S2);
    }
    // nierówne krycie farby: drobny szum + pasy fali widoczne w nadruku
    og.globalCompositeOperation = 'destination-out'; let s3 = 99; const rr3 = () => (s3 = s3 * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < 26000; i++) { og.fillStyle = `rgba(0,0,0,${(v.mono ? 0.18 : 0.07) * rr3()})`; og.fillRect(rr3() * S2, rr3() * S2, 2, 2); }
    const nfl = v.wave === 'B' ? 46 : 80; for (let i = 0; i < nfl; i++) { og.fillStyle = 'rgba(0,0,0,.06)'; og.fillRect((i + 0.5) * S2 / nfl, 0, S2 / nfl * 0.35, S2); }
    og.globalCompositeOperation = 'source-over';
    g.globalCompositeOperation = 'multiply'; g.globalAlpha = !v.mono ? 1 : v.board === 'kraft' ? 0.85 : 0.9; g.drawImage(o, 0, 0);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  }
  // bigi: tłoczone linie przy zawiasie (góra obrazu = tył kartonu) i przy klapie przedniej
  const crease = (y) => { g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(0, y, S2, 5); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(0, y + 5, S2, 3); };
  const flat = v.flood || v.floodLid; // apla: karton w pełnym kolorze, bez rysowanych bigów
  if (!flat) crease(14);
  // przerywane bigi wzdłuż krawędzi wieka (przód, boki, rogi ścięte) – jak na prawdziwym kartonie
  const geo = VZ.geo; if (geo && !flat) {
    const { Lx, Lz, ch } = geo; const m = 0.022; const toPx = (x, z) => [(x + Lx / 2) / Lx * S2, (z + Lz / 2) / Lz * S2];
    const h = Lx / 2 - m; const dd = Lz / 2 - m; const c2 = ch ? ch - m * 0.4 : 0;
    const poly = ch ? [[-h, -dd + 0.02], [-h, dd - c2], [-h + c2, dd], [h - c2, dd], [h, dd - c2], [h, -dd + 0.02]] : [[-h, -dd + 0.02], [-h, dd], [h, dd], [h, -dd + 0.02]];
    g.save(); g.setLineDash([22, 14]); g.lineWidth = 5; g.strokeStyle = 'rgba(60,48,36,.3)'; g.beginPath(); poly.forEach(([x, z], i) => { const [px, py] = toPx(x, z); i ? g.lineTo(px, py) : g.moveTo(px, py); }); g.stroke();
    g.translate(0, 4); g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2; g.stroke(); g.restore();
  }
  VZ.mats.print.map.needsUpdate = true; VZ.dirty = true;
}
function vizDashes() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 8; const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 8); g.fillStyle = 'rgba(60,48,36,.34)'; g.fillRect(6, 2, 38, 2); g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(6, 4, 38, 1);
  return c;
}
function vizDefaultArt() {
  // przykładowy nadruk (projekt „PIZZERIA PIZZAŁOMIANKI”), dopóki nie wgrasz projektu klienta
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800"><rect width="800" height="800" fill="white"/>
  <g fill="none" stroke="#1b1b1b" stroke-width="14" stroke-linejoin="round" stroke-linecap="round"><polygon points="400,130 510,270 290,270"/><circle cx="400" cy="215" r="16"/><circle cx="365" cy="242" r="11"/><circle cx="435" cy="242" r="11"/><path d="M290,270 Q400,295 510,270"/></g>
  <text x="400" y="370" font-family="Arial, sans-serif" font-weight="900" font-size="42" text-anchor="middle" fill="#1b1b1b" letter-spacing="6">PIZZERIA</text>
  <text x="400" y="455" font-family="Arial, sans-serif" font-weight="900" font-size="68" text-anchor="middle" fill="#1b1b1b" letter-spacing="2">PIZZAŁOMIANKI</text>
  <line x1="130" y1="495" x2="670" y2="495" stroke="#1b1b1b" stroke-width="8"/>
  <text x="400" y="545" font-family="Arial, sans-serif" font-weight="700" font-size="26" text-anchor="middle" fill="#1b1b1b" letter-spacing="3">GORĄCA PROSTO Z PIECA · 100% EKO TEKTURA</text></svg>`;
  const i = new Image(); i.onload = () => { S.viz.img = i; vizPrint(); }; i.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
function vizLoadImg(src, name, silent) {
  const i = new Image();
  i.onload = () => { S.viz.img = i; S.viz.imgSrc = src; S.viz.imgName = name; vizPrint(); if (!silent) toast('Wczytano projekt klienta'); };
  i.onerror = () => toast('Nie udało się wczytać grafiki', true);
  i.src = src;
}

/* ---------- Geometria kartonu (1 jednostka = 100 mm) ---------- */
function vizPanel(shape, th, outMat, inMat, edgeMat) {
  // płyta tektury: krawędzie z przekrojem fali + osobne lico zewnętrzne / wewnętrzne (UV dopasowane do kształtu)
  const T = VZ.T; const g = new T.Group();
  const ex = new T.ExtrudeGeometry(shape, { depth: th, bevelEnabled: false, curveSegments: 24, UVGenerator: {
    // przekrój w prawdziwej skali: fala co ok. 6,5 mm (B) / 3,5 mm (E), widoczna na krawędziach ciętych w poprzek fali
    generateTopUV: () => [new T.Vector2(), new T.Vector2(), new T.Vector2()],
    generateSideWallUV: (_, v, a, b, c, d) => { const k = 8 * (S.viz.wave === 'B' ? 0.065 : 0.035); return [a, b, c, d].map((i) => new T.Vector2(v[i * 3] / k, v[i * 3 + 2] / th)); },
  } });
  const em = new T.Mesh(ex, [VZ.mats.edge, edgeMat || VZ.mats.edge]); em.castShadow = em.receiveShadow = true; g.add(em);
  const face = (mat, z) => {
    const sg = new T.ShapeGeometry(shape, 24); sg.computeBoundingBox(); const bb = sg.boundingBox; const uv = sg.attributes.uv; const pos = sg.attributes.position;
    if (mat.userData.tile) for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / VIZ_TILE, pos.getY(i) / VIZ_TILE);
    else for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) - bb.min.x) / (bb.max.x - bb.min.x || 1), (pos.getY(i) - bb.min.y) / (bb.max.y - bb.min.y || 1));
    const m = new T.Mesh(sg, mat); m.position.z = z; m.castShadow = m.receiveShadow = true; g.add(m); return m;
  };
  face(inMat, -0.0006); face(outMat, th + 0.0006);
  return g;
}
/** zaokrąglone zgięcie wieka w klapy: papier biegnie ciągle, bez surowego brzegu tektury. path = [[x, z, normalnaX, normalnaZ], …] */
function vizRound(path, rx, ry, mat) {
  const T = VZ.T; const pos = []; const nor = []; const uv = []; const idx = []; const K = 8; let run = 0;
  path.forEach(([x, z, nx, nz], i) => {
    if (i) run += Math.hypot(x - path[i - 1][0], z - path[i - 1][1]);
    for (let k = 0; k <= K; k++) { const a = k / K * Math.PI / 2; const c = Math.sin(a); const y = Math.cos(a); pos.push(x + nx * rx * c, ry * y, z + nz * rx * c); nor.push(nx * c, y, nz * c); uv.push(run / VIZ_TILE, k / K * rx * 1.6 / VIZ_TILE); }
    if (i) for (let k = 0; k < K; k++) { const p = (i - 1) * (K + 1) + k; const q = i * (K + 1) + k; idx.push(p, p + 1, q, p + 1, q + 1, q); }
  });
  for (const i of [0, path.length - 1]) { const c = pos.length / 3; pos.push(path[i][0], 0, path[i][1]); nor.push(0, 0, -1); uv.push(0, 0); for (let k = 0; k < K; k++) idx.push(c, i * (K + 1) + k, i * (K + 1) + k + 1); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = new T.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m;
}
const vizRect = (w, h) => { const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(w, 0); s.lineTo(w, h); s.lineTo(0, h); s.closePath(); return s; };
/** zaokrąglone zgięcie (big) wzdłuż krawędzi – walec z tektury */
/** schowane klapki wieka: przy otwartym wieku zlicowane z jego krawędzią, przy zamykaniu (poniżej ~30°) chowają się za ścianki */
function vizLidFlaps(l, angle) {
  const k = Math.max(0, Math.min(1, 1 - angle / 30));
  (l.userData.flaps || []).forEach((f) => f.g.position.lerpVectors(f.p0, f.p1, k));
}
function vizFold(len, r, mat) {
  const T = VZ.T; const m = new T.Mesh(new T.CylinderGeometry(r, r, len, 20, 1, false), mat || VZ.mats.out); m.rotation.z = Math.PI / 2; m.castShadow = m.receiveShadow = true; return m;
}
function vizFootprint(Lx, Lz, ch) {
  // obrys zewnętrzny w płaszczyźnie XZ (Lx – szerokość, Lz – głębokość), kolejność: przód-lewo → przód-prawo → tył-prawo → tył-lewo (z ściętymi rogami)
  const h = Lx / 2; const d = Lz / 2;
  if (!ch) return [[-h, d], [h, d], [h, -d], [-h, -d]];
  return [[-h + ch, d], [h - ch, d], [h, d - ch], [h, -d], [-h, -d], [-h, d - ch]]; // ścięte tylko 2 rogi z przodu (strona otwierania)
}
function vizBox() {
  const T = VZ.T; const v = S.viz;
  const t = v.wave === 'B' ? 0.026 : 0.015; const th = t; // tektura 3-warstwowa: B ok. 2,6 mm, E ok. 1,5 mm; ścianka = jedna warstwa (podwójna wyglądała jak deska)
  // wysokość kartonu = wymiar z nazwy (np. 35 mm) liczony z dnem i wiekiem – ścianka jest niższa o 2 grubości tektury
  const L = v.L / 100; const H = Math.max(0.08, v.H / 100 - 2 * t - 0.004); const Lx = L + 2 * th; const Lz = (v.W || v.L) / 100 + 2 * th; const Lo = Math.max(Lx, Lz); const ch = v.corner === 'Ś' ? Math.min(Lx, Lz) * 0.1 : 0;
  const flapsOut = v.flapsOut ?? !!ch;
  const slots = null; // zamki (szczeliny z języczkami) wyłączone – wyglądały jak element nadruku // klapy wieka: Ś zwykle na zewnątrz, K w środku; z siatki – w środku, gdy nadruk jest na ściankach
  const pts = vizFootprint(Lx, Lz, ch);
  const box = new T.Group();
  // dno
  const fs = new T.Shape(); pts.forEach(([x, z], i) => (i ? fs.lineTo(x, -z) : fs.moveTo(x, -z))); fs.closePath();
  const bottom = vizPanel(fs, t, VZ.mats.inn, VZ.mats.out, VZ.mats.out); // krawędź dna to zgięcie (papier), nie cięcie; od góry (wnętrze) szare, spód zewnętrzny
  bottom.rotation.x = -Math.PI / 2; box.add(bottom);
  VZ.geo = { Lo, Lx, Lz, ch };
  const lidY = H + t + 0.004; // wieko leży bezpośrednio na ściankach – zlicowane, bez szczeliny
  const fh = lidY + (flapsOut ? 0 : -t * 0.2); // klapy wieka (przód i boki) sięgają do samego dołu – są tak wysokie jak karton
  const rr = Math.min(0.17, H * 0.42); // promień zamka (języczek + szczelina)
  const dark = VZ.mats.slot || (VZ.mats.slot = new T.MeshBasicMaterial({ color: 0x2a241d, side: T.DoubleSide }));
  // zamek: ciemna szczelina (półkole, płaska strona u góry) + jasny brzeg języczka w środku
  const slotMesh = (r, mat) => { const gS = new T.Group(); const dk = new T.Mesh(new T.ShapeGeometry(halfMoon(r), 28), dark); gS.add(dk); const tm = VZ.tongue?.src === mat ? VZ.tongue.m : (VZ.tongue = { src: mat, m: Object.assign(mat.clone(), { color: new T.Color(0xcfcfcf) }) }).m; const tg = new T.Mesh(new T.ShapeGeometry(halfMoon(r * 0.86), 28), tm); /* języczek w cieniu szczeliny – lekko ciemniejszy */ tg.position.set(0, -r * 0.42, 0.0004); /* języczek niżej – ciemna szczelina u góry jak na zdjęciu */ gS.add(tg); return gS; };
  const halfMoon = (r) => { const s2 = new T.Shape(); s2.moveTo(-r, 0); s2.absarc(0, 0, r, Math.PI, 2 * Math.PI, false); s2.closePath(); return s2; };
  // ścianki: podwójne, z zawinięciem u góry (big) i zgięciem przy dnie; z przodu szczeliny zamków, z tyłu uszka
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x1, z1] = pts[i]; const [x2, z2] = pts[(i + 1) % n]; const dx = x2 - x1; const dz = z2 - z1; const len = Math.hypot(dx, dz);
    const isFront = Math.abs(z1 - Lz / 2) < 1e-6 && Math.abs(z2 - Lz / 2) < 1e-6;
    const isBack = Math.abs(z1 + Lz / 2) < 1e-6 && Math.abs(z2 + Lz / 2) < 1e-6;
    const isLeft = Math.abs(x1 + Lx / 2) < 1e-6 && Math.abs(x2 + Lx / 2) < 1e-6; const isRight = Math.abs(x1 - Lx / 2) < 1e-6 && Math.abs(x2 - Lx / 2) < 1e-6;
    const sm = (isFront && VZ.side?.front) || (isBack && VZ.side?.back) || (isLeft && VZ.side?.left) || (isRight && VZ.side?.right) || VZ.mats.out;
    const sideTrim = isLeft || isRight ? 0.003 : 0; // koniec ścianki bocznej nie w płaszczyźnie przodu/tyłu – narożnik gładki, bez paska przekroju
    const wall = vizPanel(vizRect(len - 2 * sideTrim, H), th, sm, VZ.mats.inn);
    const g = new T.Group(); g.add(wall); wall.position.z = -th; wall.position.x = sideTrim;
    g.position.set(x1, t, z1); g.rotation.y = Math.atan2(-dz, dx); box.add(g);
    // górna krawędź ścianki (zagięcie podwójnej ścianki): płaska, zlicowana – bez wystających półokrągłych końców na narożnikach
    const cap = new T.Mesh(new T.BoxGeometry(Math.max(0.01, len - 2 * sideTrim), 0.004, th), VZ.mats.out); cap.position.set(len / 2, H + 0.002, -th / 2); cap.castShadow = cap.receiveShadow = true; g.add(cap);
    // dolne zagięcie: bez osobnego wałka (wystawał poza ściankę)
    if ((isLeft || isRight) && v.notch) {
      // uszko do otwierania: półokrągłe wycięcie w górnej krawędzi ścianki bocznej, przy przodzie
      const zt = Lz / 2 - th - v.notch.d / 100; const along = Math.abs(zt - z1) / Math.max(1e-6, Math.abs(dz)) * len; const r = v.notch.r / 100;
      // półokrąg przecina big na górze ścianki → ta część się nie zgina i wystaje poziomo na zewnątrz przy górnej krawędzi (uszko do podnoszenia wieka)
      const ear = new T.Shape(); ear.moveTo(-r, 0); ear.absarc(0, 0, r, Math.PI, 0, true); ear.closePath();
      const ep = vizPanel(ear, t, VZ.mats.inn, VZ.mats.out); ep.rotation.x = Math.PI / 2; /* po obrocie do poziomu wierzch = strona zadrukowana (kolor apli/tektury) */ ep.position.set(along, H + 0.004, -th * 0.5); g.add(ep);
    }
    if (isFront && !flapsOut && slots) for (const sl of slots) { const m = slotMesh(Math.min(Math.max(sl.r * 1.4, 12) / 100, H * 0.45), VZ.mats.out); m.position.set(len * sl.f, H - 0.006, 0.0016); g.add(m); } // klapy w środku: szczeliny zamków u góry przedniej ścianki
    if (isFront) {
      // szczeliny zamków: ciemne półksiężyce tuż pod klapą wieka (języczki wchodzą do środka)
      for (const f of []) { const m = new T.Mesh(new T.ShapeGeometry(halfMoon(rr * 1.1), 24), dark); m.position.set(len * f, H + th / 2 + t - fh + 0.002, 0.0012); g.add(m); }
    }
    if (isBack) {
      // uszka ścianki tylnej wystające nad wieko
      for (const f of [0.27, 0.73]) {
        const w = Math.min(0.36, len * 0.1); const hh = 2 * t + 0.022; /* zaczep wystaje nad wieko tylko ~2 mm */ const sh = new T.Shape();
        sh.moveTo(0, 0); sh.lineTo(w, 0); sh.lineTo(w, hh - 0.025); sh.quadraticCurveTo(w, hh, w - 0.03, hh); sh.lineTo(0.03, hh); sh.quadraticCurveTo(0, hh, 0, hh - 0.025); sh.closePath();
        const tab = vizPanel(sh, t, VZ.mats.out, VZ.mats.out); tab.position.set(len * f - w / 2, H, -th); g.add(tab);
      }
    }
  }
  // wieko: płyta z nadrukiem, zawias (big), klapa przednia na zewnątrz z dwoma języczkami, przy rogach ściętych – klapki narożne
  const lid = new T.Group(); lid.position.set(0, lidY, -Lz / 2); box.add(lid); VZ.lids.push(lid);
  const lidMat = VZ.mats.lid || VZ.mats.out; const top = vizPanel(fs, t, VZ.mats.print, VZ.mats.inn, lidMat); top.rotation.x = -Math.PI / 2; top.position.z = Lz / 2; lid.add(top);
  const hinge = vizFold(Lx, t * 0.8, VZ.mats.lid || VZ.mats.out); hinge.position.set(0, t / 2, 0); lid.add(hinge);
  if (flapsOut) { // zgięcie wieka w klapy: bok lewy → (ścięcie) → przód → (ścięcie) → bok prawy, z zaokrąglonymi narożnikami
    const ring = [pts[n - (ch ? 2 : 1)], ...(ch ? [pts[n - 1]] : []), ...pts.slice(0, ch ? 4 : 3)]; const path = []; let pa = null;
    for (let i = 0; i + 1 < ring.length; i++) {
      const [ax, az] = ring[i]; const [bx, bz] = ring[i + 1]; const an = Math.atan2(bx - ax, -(bz - az)); // normalna na zewnątrz
      if (pa !== null) for (let k = 1; k < 5; k++) { let df = an - pa; if (df > Math.PI) df -= 2 * Math.PI; if (df < -Math.PI) df += 2 * Math.PI; const q = pa + df * k / 5; path.push([ax, az, Math.cos(q), Math.sin(q)]); }
      path.push([ax, az, Math.cos(an), Math.sin(an)], [bx, bz, Math.cos(an), Math.sin(an)]); pa = an;
    }
    const rd = vizRound(path, t + 0.0021, t + 0.0006, lidMat); rd.position.z = Lz / 2; lid.add(rd);
  }
  const dashMat = VZ.mats.dash || (VZ.mats.dash = new T.MeshBasicMaterial({ map: vizTex(vizDashes(), 1, 1), transparent: true, depthWrite: false }));
  const lidFlap = (x1, z1, x2, z2, tongues, isMain = false) => {
    const dx = x2 - x1; const dz = z2 - z1; const len = Math.hypot(dx, dz); const sh = new T.Shape(); const tw = rr * 1.45; const td = rr * 0.85;
    const ov = flapsOut ? t * (ch ? 0.42 : 1) : -(th + t * 1.6); /* Ś: zakładka na sąsiednie klapy; K: klapa w środku – krótsza, żeby nie przebijała ścianek */ sh.moveTo(-ov, 0); sh.lineTo(len + ov, 0); sh.lineTo(len + ov, -fh); // zakładka na sąsiednie klapy – narożniki domknięte
    [...tongues].sort((a, b) => b - a).forEach((f) => { const cx = len * f; sh.lineTo(cx + tw / 2, -fh); sh.quadraticCurveTo(cx + tw / 2, -fh - td, cx, -fh - td); sh.quadraticCurveTo(cx - tw / 2, -fh - td, cx - tw / 2, -fh); });
    sh.lineTo(-ov, -fh); sh.closePath();
    const p = vizPanel(sh, t, (isMain && VZ.side?.flap) || VZ.mats.lid || VZ.mats.out, VZ.mats.inn); const g = new T.Group(); g.add(p); p.position.z = 0.0015;
    if (isMain && flapsOut && slots) for (const sl of slots) { const m = slotMesh(Math.min(Math.max(sl.r * 1.4, 12) / 100, fh * 0.45), VZ.mats.lid || VZ.mats.out); m.position.set(len * sl.f, -0.018, 0.0015 + t + 0.0012); g.add(m); } // zamki widoczne na klapie przedniej
    g.position.set(x1, flapsOut ? 0 : -t * 0.2, z1 + Lz / 2); g.rotation.y = Math.atan2(-dz, dx); lid.add(g); // schowana klapka pod wiekiem – jej krawędź nie przebija wierzchu
    if (!flapsOut) { const p0 = g.position.clone(); g.translateZ(-(th + t * 1.3)); (lid.userData.flaps ||= []).push({ g, p0, p1: g.position.clone() }); } // otwarte wieko: klapka zlicowana z krawędzią; zamknięte: cofnięta do środka // rogi proste: klapy wieka wchodzą do środka, za ścianki (nadruk na przodzie widoczny); rogi ścięte – na zewnątrz: klapa wieka wchodzi do środka, za ściankę przednią (nadruk na przodzie widoczny)
    /* zgięcie klapy: bez wałka – nie wystaje na narożnikach */
    // przerywana linia bigu wzdłuż zgięcia klapy
    if (!(v.flood || v.floodLid)) { const d = new T.Mesh(new T.PlaneGeometry(len * 0.97, 0.022), dashMat); const du = d.geometry.attributes.uv; const dn = Math.max(1, Math.round(len * 9)); for (let q = 0; q < du.count; q++) du.setX(q, du.getX(q) * dn); d.position.set(len / 2, -0.02, t + 0.0025); g.add(d); }
  };
  const fi = pts.findIndex(([, z], i) => Math.abs(z - Lz / 2) < 1e-6 && Math.abs(pts[(i + 1) % n][1] - Lz / 2) < 1e-6);
  const [fx1, fz1] = pts[fi]; const [fx2, fz2] = pts[(fi + 1) % n];
  lidFlap(fx1, fz1, fx2, fz2, [], true); // bez języczków – klapa prosta
  if (ch) { lidFlap(...pts[(fi - 1 + n) % n], ...pts[fi], []); lidFlap(...pts[(fi + 1) % n], ...pts[(fi + 2) % n], []); }
  // klapki boczne pod wiekiem (widoczne po otwarciu)
  for (const sgn of [-1, 1]) {
    // Ś: klapki na zewnątrz, na całą długość boku (od tyłu do ścięcia) – bez prześwitów; K: w środku
    const el = flapsOut ? Lz - ch : Lz - ch - 2 * th; const eh = fh; const es = new T.Shape(); const zc = (Lz - ch) / 2; // Ś: równo do ścięcia (styk przykrywa zakładka klapki narożnej)
    const bv = flapsOut ? 0 : Math.min(eh * 0.35, 0.12); const xf = flapsOut ? t * (ch ? 0.42 : 1) : 0; const x0 = sgn > 0 ? -xf : 0; const xe = sgn > 0 ? el : el + xf; /* styk z klapką narożną bez szczeliny */ es.moveTo(x0, 0); es.lineTo(xe, 0); es.lineTo(xe, -eh + bv); es.lineTo(xe - bv, -eh); es.lineTo(x0 + bv, -eh); es.lineTo(x0, -eh + bv); es.closePath();
    const lo = (sgn < 0 ? VZ.side?.lidL : VZ.side?.lidR) || VZ.mats.lid || VZ.mats.out; const ear = vizPanel(es, t, lo, VZ.mats.inn); const eg = new T.Group(); eg.add(ear); // strona zadrukowana zawsze na zewnątrz
    eg.rotation.y = sgn * Math.PI / 2; eg.position.set(sgn * (flapsOut ? Lx / 2 + 0.0015 : Lx / 2 - th - t * 1.4), flapsOut ? 0 : -t * 0.2, zc + sgn * el / 2); lid.add(eg); /* góra klapki = góra wieka, dół = podłoże (nie niżej) */
    if (!flapsOut) (lid.userData.flaps ||= []).push({ g: eg, p0: new T.Vector3(sgn * (Lx / 2 - t * 1.1), -t * 0.2, zc + sgn * el / 2), p1: eg.position.clone() }); // Ś: klapki boczne na zewnątrz, K: w środku
  }
  box.userData = { Lo, Lx, Lz, H, t };
  return box;
}
function vizBuild() {
  if (!VZ) return;
  if (VZ.root) { VZ.scene.remove(VZ.root); VZ.root.traverse((o) => o.geometry?.dispose()); }
  VZ.lids = [];
  const root = new VZ.T.Group();
  const v = S.viz;
  const b = vizBox(); root.add(b);
  const { Lo, Lx, Lz, H, t } = b.userData;
  if (v.view === 'stack') {
    const step = H + 2 * t + 0.009; // kartony leżą jeden na drugim, bez szczeliny
    for (let k = 1; k <= 2; k++) { const s = vizBox(); s.position.y = k * step; s.rotation.y = (k % 2 ? 0.05 : -0.03); root.add(s); s.children.forEach(() => {}); }
    VZ.lids.forEach((l) => { l.userData.fixed = 0; });
  }
  VZ.scene.add(root); VZ.root = root;
  vizPrint(); // bigi na wieku zależą od kształtu (proste / ścięte rogi)
  VZ.cur = undefined; vizLids(v.angle); root.updateMatrixWorld(true);
  const bb = new VZ.T.Box3().setFromObject(root); VZ.center = bb.getCenter(new VZ.T.Vector3()); VZ.radius = Math.max(bb.getSize(new VZ.T.Vector3()).length() / 2, Lo * 1.15) * 1.03;
  const R = VZ.radius; const k = VZ.key; VZ.keyPos = new VZ.T.Vector3(-0.36, 1, 0.62).normalize().multiplyScalar(R * 3.2); k.position.copy(VZ.keyPos); k.target.position.set(0, 0, 0);
  VZ.contact.scale.set(Lx * 1.35, Lz * 1.35, 1);
  const far = Lo * 1.75; // z zapasem na otwarte wieko
  for (const [l, q] of [[k, Math.max(R * 1.3, far)], [VZ.dome, Math.max(R * 1.1, far)]]) { Object.assign(l.shadow.camera, { left: -q, right: q, top: q, bottom: -q, near: 0.05, far: R * 14 }); l.shadow.camera.updateProjectionMatrix(); }
  VZ.dirty = true; VZ.live = undefined;
  const d = document.getElementById('viz-dims');
  if (d) d.innerHTML = `${esc(v.key || 'Własny wymiar')} · wewn. ${v.L}×${v.W || v.L} mm · wys. całk. ${v.H} mm<br>fala ${v.wave} (${v.wave === 'B' ? '≈2,6' : '≈1,5'} mm) · rogi ${v.corner === 'Ś' ? 'ścięte' : 'proste'}`;
}
function vizCamera(force) {
  if (!VZ) return;
  const v = S.viz; const Lo = ((v.camRef || Math.max(v.L, v.W || 0)) / 100) + 0.1; const H = v.H / 100; const s = Lo / 3.2; // camRef: wspólna kamera na planszy rozmiarów
  const P = {
    closed: [[5.6, 4.0, 7.6], [0, H * 0.4, 0.15], 0],
    back: [[-5.6, 4.0, -7.6], [0, H * 0.4, -0.15], 0],
    open: [[5.0, 8.2, 11.2], [0, 1.15, -0.6], 72],
    top: [[0.0001, 12.5, 1.6], [0, 0, 0], 0],
    front: [[0.0, 2.4, 9.6], [0, H * 1.2, 0], 35],
    stack: [[6.2, 5.6, 8.6], [0, H * 1.6, 0], 0],
  }[v.view] || [[3.5, 2.9, 4.6], [0, 0.2, 0], 0];
  VZ.cam.position.set(P[0][0] * s, P[0][1] * s, P[0][2] * s); VZ.ctl.target.set(P[1][0] * s, v.view === 'open' ? P[1][1] * s : P[1][1], P[1][2] * s);
  VZ.ctl.minDistance = 1.5 * s; VZ.ctl.maxDistance = 18 * s;
  if (force) { S.viz.angle = P[2]; const a = document.querySelector('[data-vz="angle"]'); if (a) a.value = P[2]; const o = document.getElementById('viz-an'); if (o) o.textContent = `${P[2]}°`; }
  vizFit(); VZ.ctl.update(); VZ.dirty = true;
}

/* ---------- Statyczny obraz do oferty / maila ---------- */
function vizStudioBg(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  const lin = g.createLinearGradient(0, 0, 0, h); const B = VIZ_BGS[vizBg()]; lin.addColorStop(0, B[1]); lin.addColorStop(0.55, B[2]); lin.addColorStop(1, B[3]);
  g.fillStyle = lin; g.fillRect(0, 0, w, h);
  const gr = g.createRadialGradient(w * 0.55, h * 0.5, h * 0.1, w * 0.5, h * 0.55, h * 0.95); gr.addColorStop(0, 'rgba(255,255,255,.22)'); gr.addColorStop(1, vizBg() === 'grey' ? 'rgba(0,0,0,.12)' : 'rgba(0,0,0,.05)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h); return c;
}
async function vizShot(format = 'jpeg') {
  if (!VZ) throw new Error('Silnik 3D jeszcze się wczytuje'); if (VZ.busy) throw new Error('Poprzedni obraz jeszcze się tworzy');
  const [w, h] = VIZ_Q[S.viz.quality] || VIZ_Q.std; const Z = VZ; const r = Z.renderer; const { cam, ctl } = Z;
  const oldPR = r.getPixelRatio(); const oldFov = cam.fov; const oldAspect = cam.aspect; const oldPos = cam.position.clone(); const oldTarget = ctl.target.clone();
  Z.busy = true;
  try {
    // widok obrócony ręcznie: cała szerokość okna mieści się na obrazie; pozostałe ujęcia – kadr dopasowany do proporcji obrazu
    if (S.viz.orbit && w / h < oldAspect) cam.fov = 2 * Math.atan(Math.tan(oldFov * Math.PI / 360) * oldAspect / (w / h)) * 180 / Math.PI;
    cam.aspect = w / h; cam.updateProjectionMatrix(); vizFit(); Z.cur = S.viz.angle; vizLids(Z.cur); cam.lookAt(ctl.target); cam.updateMatrixWorld(true);
    r.setClearColor(0x000000, 0); r.setPixelRatio(1); // tło studyjne dokładane w 2D – nie zależy od ekspozycji
    if (Z.acc) {
      r.setSize(w, h, false);
      for (let i = 0; i < VIZ_LIGHT.shot; i++) { vizSample(i, VIZ_LIGHT.shot, w, h); if (i % 8 === 7) { await new Promise((ok) => setTimeout(ok, 0)); if (VZ !== Z) throw new Error('Przerwano tworzenie obrazu'); } }
      vizShow(VIZ_LIGHT.shot);
    } else { const ss = w * 2 <= (r.capabilities.maxTextureSize || 4096) ? 2 : 1; r.setSize(w * ss, h * ss, false); vizLive(true); r.render(Z.scene, cam); }
  const out = document.createElement('canvas'); out.width = w; out.height = h; const og = out.getContext('2d');
  og.imageSmoothingQuality = 'high'; if (format === 'jpeg') og.drawImage(vizStudioBg(w, h), 0, 0); og.drawImage(r.domElement, 0, 0, w, h);
  if (format === 'jpeg') { // ziarno i lekka winieta – mniej „komputerowy” wygląd
    const id = og.getImageData(0, 0, w, h); const p = id.data; let s4 = 7; const r4 = () => (s4 = s4 * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < p.length; i += 4) { const nz = (r4() - 0.5) * 3; p[i] += nz; p[i + 1] += nz; p[i + 2] += nz; }
    og.putImageData(id, 0, 0);
    const vg = og.createRadialGradient(w / 2, h / 2, h * 0.45, w / 2, h / 2, h * 0.95); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, vizBg() === 'grey' ? 'rgba(0,0,0,.16)' : 'rgba(0,0,0,.07)'); og.fillStyle = vg; og.fillRect(0, 0, w, h);
  }
  const blob = await new Promise((ok) => out.toBlob(ok, format === 'jpeg' ? 'image/jpeg' : 'image/png', 0.9));
  const v = S.viz; const name = `wizualizacja-${(v.key || `${v.L}-${v.H}`).replace(/[^\wąćęłńóśźż-]+/gi, '-')}-${v.view}.${format === 'jpeg' ? 'jpg' : 'png'}`;
  const shot = { url: URL.createObjectURL(blob), blob, name, size: blob.size, w, h, view: v.orbit ? 'custom' : v.view, label: vizLabel(v), meta: { ng: v.ng || '', net: v.ngNet || null, netKey: v.ngNet ? v.ngNet.length : 0, board: v.board, corner: v.corner, wave: v.wave, L: v.L, H: v.H } }; // obraz pamięta swój projekt NG
  S.viz.shots.unshift(shot); while (S.viz.shots.length > 9) URL.revokeObjectURL(S.viz.shots.pop().url);
  vizDrawShots(); return shot;
  } finally {
    Z.busy = false;
    if (VZ === Z) { r.setPixelRatio(oldPR); cam.fov = oldFov; cam.aspect = oldAspect; cam.position.copy(oldPos); ctl.target.copy(oldTarget); vizResize(); ctl.update(); }
  }
}
function vizDrawShots() {
  const el = document.getElementById('viz-shots'); if (!el) return;
  const kb = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.round(n / 1024)} kB`);
  const tools = `<div class="viz-tools"><button class="btn sm" data-vz-multi title="Wizualizacje kilku rozmiarów na jednej planszy">🗂 Kilka rozmiarów</button>
    <button class="btn sm pri" data-vz-pdf ${S.viz.shots.length ? '' : 'disabled'} title="PDF: zaznaczone obrazy${S.viz.ngNet ? ' + projekt na siatce wykrojnika' : ''}">📄 PDF${S.viz.ngNet ? ' + siatka NG' : ''}</button>
    <button class="btn sm" data-vz-offer ${S.viz.shots.length ? '' : 'disabled'} title="Dodatkowa strona w ofercie cenowej: wizualizacja 3D${S.viz.ngNet ? ' + projekt NG na siatce' : ''}">📎 Strona do oferty</button>${S.viz.shots.length ? '<button class="btn sm ghost" data-vz-delall title="Usuń wszystkie obrazy z listy">🗑 Wyczyść listę</button>' : ''}</div>
    ${S.viz.shots.length ? '<p class="m small">Zaznacz ☑ obrazy do PDF lub „📎 Strona do oferty” – mogą być z kilku projektów NG (każdy trafi do oferty ze swoją siatką); bez zaznaczenia idzie najnowszy. Własny widok: „🔄 Obracaj 3D”, ustaw karton (np. tyłem) i „📸 Zapisz ten widok”.</p>' : ''}`;
  const host = el.parentElement.querySelector('.viz-tools'); if (host) { host.nextElementSibling?.matches('p.m.small') && host.nextElementSibling.remove(); host.remove(); }
  el.insertAdjacentHTML('beforebegin', tools);
  el.innerHTML = S.viz.shots.map((s, i) => `<div class="viz-shot"><label class="viz-sel"><input type="checkbox" data-vz-sel="${i}" ${s.sel ? 'checked' : ''}></label><a href="${s.url}" target="_blank" rel="noopener" title="Otwórz w pełnym rozmiarze"><img src="${s.url}" alt="${esc(s.label)}"></a><small class="viz-lbl">${s.meta?.ng ? `<b>${esc(s.meta.ng)}</b> · ` : ''}${esc(s.label.replace(/^Karton na pizzę /, ''))}</small>
    <small class="m">${s.w}×${s.h} · <b>${kb(s.size)}</b></small><div class="btn-row"><a class="btn sm" href="${s.url}" download="${esc(s.name)}">⇩ Pobierz</a><button class="btn sm" data-vz-add="${i}" title="Dodaj jako okno ze zdjęciem w nowej ofercie">＋ Do oferty</button><button class="icon-btn del" data-vz-del="${i}" title="Usuń ten obraz z listy">✕</button></div></div>`).join('')
    || '<p class="m small">Tu pojawią się wygenerowane obrazy. Plik JPG 1600×1200 waży zwykle 150–350 kB – bez problemu przejdzie przez e-mail.</p>';
}
/** dodatkowa strona oferty: zaznaczone wizualizacje (maks. 3) + siatka NG */
async function vizOfferPage() {
  // każdy obraz pamięta swój projekt NG i tekturę → zaznaczone obrazy z kilku projektów dzielą się na osobne wizualizacje (każda z własną siatką)
  const list = S.viz.shots.filter((s) => s.sel && s.view !== 'plate').reverse(); const use = (list.length ? list : S.viz.shots.filter((s) => s.view !== 'plate').slice(0, 1)).slice(0, 12);
  if (!use.length) throw new Error('Najpierw wygeneruj obraz');
  toast('Dodaję wizualizacje do oferty…');
  const up = async (blob, name) => { const fd = new FormData(); fd.append('file', new File([blob], name, { type: blob.type || 'image/jpeg' })); return (await api('/api/offers/images', { method: 'POST', body: fd })).id; };
  const vn = { ...Object.fromEntries(VIZ_VIEWS), custom: 'widok własny' };
  const groups = new Map(); for (const s of use) { const m = s.meta || {}; const k = `${m.ng || ''}|${m.netKey || ''}|${m.board}|${m.corner}|${m.L}|${m.H}`; if (!groups.has(k)) groups.set(k, []); if (groups.get(k).length < 4) groups.get(k).push(s); }
  if (!S.of.draft) S.of.draft = newDraft(); const d = S.of.draft; if (!Array.isArray(d.variants)) d.variants = ofVariantsOf(d);
  const netIds = new Map(); let added = 0;
  for (const shots0 of groups.values()) {
    const m = shots0[0].meta || {};
    const shots = []; for (const s of shots0) shots.push({ id: await up(s.blob, s.name), label: `${s.label.replace(/^Karton na pizzę \(FEFCO 0426\) /, 'FEFCO 0426 · ')}${vn[s.view] ? ` · ${vn[s.view].toLowerCase()}` : ''}` });
    let netId = null; const net = m.net; // cały plik NG z metryczką (kto przygotował, dla kogo, kolory)
    if (net) { netId = netIds.get(net); if (!netId) { const [hd, b64] = net.split(','); const bin = atob(b64); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); netId = await up(new Blob([u8], { type: hd.match(/data:([^;]+)/)?.[1] || 'image/jpeg' }), 'siatka-ng.jpg'); netIds.set(net, netId); } }
    const bn = { kraft: 'brązowy', whitekraft: 'biało-brązowy' }[m.board] || '';
    d.variants.push({ title: `${m.ng ? `${m.ng} · ` : ''}karton ${bn}${m.corner === 'Ś' ? ', rogi ścięte' : ''}, fala ${m.wave} · ${m.L}×${m.L}×${m.H} mm`, netId, shots, ng: m.ng || '' }); added++;
  }
  toast(`Dodano do oferty: ${added} ${added === 1 ? 'wizualizację' : 'wizualizacje'} (razem ${d.variants.length})`);
  S.of.tab = 'new'; renderView();
}
async function vizAddToOffer(i) {
  const s = S.viz.shots[i]; if (!s) return;
  const fd = new FormData(); fd.append('file', new File([s.blob], s.name, { type: s.blob.type }));
  const r = await api('/api/offers/images', { method: 'POST', body: fd });
  if (!S.of.draft) S.of.draft = newDraft();
  S.of.draft.blocks.push({ title: 'Wizualizacja opakowania', body: `${s.label}\nWizualizacja poglądowa – kolory i proporcje mogą nieznacznie różnić się od gotowego wyrobu.`, imageId: r.id, style: 'info', keep: false });
  toast('Dodano wizualizację do nowej oferty (okno ze zdjęciem)');
  S.of.tab = 'new'; renderView();
}

/* ---------- Zdarzenia ---------- */
document.addEventListener('change', (e) => {
  const t = e.target; if (!t.closest?.('.viz')) return;
  if (t.matches('[data-vz-file]') && t.files[0]) { const f = t.files[0]; t.value = ''; return vizFile(f); }
  const k = t.dataset.vz; if (!k) return;
  const v = S.viz;
  if (k === 'key') {
    if (!t.value) { v.key = ''; v.own = true; document.getElementById('viz-own')?.classList.remove('hide'); return vizBuild(); }
    const b = vizBoxes().find((x) => x.key === t.value); if (!b) return;
    Object.assign(v, { own: false, key: b.key, L: b.L, W: b.W !== b.L ? b.W : null, H: b.H, wave: b.wave, color: b.color, corner: b.corner, board: b.color === 'BS' ? 'whitekraft' : 'kraft' });
    document.querySelector('[data-vz="board"]').value = v.board; document.getElementById('viz-own')?.classList.add('hide');
    vizMaterials(); vizBuild(); return vizCamera(false);
  }
  if (k === 'W') { const n = Number(t.value); v.W = n >= 80 ? Math.min(700, n) : null; vizBuild(); return vizCamera(false); }
  if (k === 'L' || k === 'H') { v[k] = Math.max(k === 'L' ? 120 : 20, Math.min(k === 'L' ? 700 : 120, Number(t.value) || v[k])); vizBuild(); return vizCamera(false); }
  if (k === 'wave' || k === 'corner') { v[k] = t.value; vizMaterials(); vizBuild(); return; }
  if (k === 'board') { v.board = t.value; vizMaterials(); return vizBuild(); }
  if (k === 'mono') { v.mono = t.checked; return vizPrint(); }
  if (k === 'quality') { v.quality = t.value; }
  if (k === 'bg') { v.bg = t.value; try { localStorage.setItem('viz_bg', t.value); } catch { /* prywatny tryb */ } vizStageBg(); }
});
document.addEventListener('input', (e) => {
  const t = e.target; if (!t.closest?.('.viz')) return;
  if (t.dataset.vz === 'scale') { S.viz.scale = t.value / 100; document.getElementById('viz-sc').textContent = `${t.value}%`; vizPrint(); }
  if (t.dataset.vz === 'angle') { S.viz.angle = Number(t.value); document.getElementById('viz-an').textContent = `${t.value}°`; if (VZ && !S.viz.orbit) vizCamera(false); }
});
document.addEventListener('click', async (e) => {
  if (!e.target.closest('.viz')) return;
  const a = e.target.closest('[data-vz-act]'); const ink = e.target.closest('[data-vz-ink]'); const view = e.target.closest('[data-vz-view]'); const add = e.target.closest('[data-vz-add]');
  try {
    if (ink) { S.viz.ink = ink.dataset.vzInk; document.querySelectorAll('[data-vz-ink]').forEach((b) => b.classList.toggle('on', b === ink)); return vizPrint(); }
    if (view) { S.viz.view = view.dataset.vzView; document.querySelectorAll('[data-vz-view]').forEach((b) => b.classList.toggle('pri', b === view)); vizBuild(); return vizCamera(true); }
    if (add) return await vizAddToOffer(Number(add.dataset.vzAdd));
    if (a?.dataset.vzAct === 'upload') return document.querySelector('[data-vz-file]').click();
    if (!a || !VZ) return;
    if (a.dataset.vzAct === 'orbit') {
      S.viz.orbit = !S.viz.orbit; VZ.ctl.enabled = S.viz.orbit; VZ.stage.classList.toggle('orbit', S.viz.orbit);
      a.textContent = S.viz.orbit ? '🔒 Kadr statyczny' : '🔄 Obracaj 3D';
      document.getElementById('viz-hint').textContent = S.viz.orbit ? 'Przeciągnij, żeby obrócić · kółko, żeby przybliżyć' : 'Kadr studyjny (statyczny) – gotowy do oferty';
      document.querySelector('.viz-orbit-shot')?.classList.toggle('hide', !S.viz.orbit);
      if (!S.viz.orbit) vizCamera(false); return;
    }
    if (['png', 'shot', 'set'].includes(a.dataset.vzAct)) { if (VZ.busy) return toast('Poprzedni obraz jeszcze się tworzy'); toast('Tworzę obraz…'); }
    if (a.dataset.vzAct === 'png') { const s = await vizShot('png'); return toast(`PNG bez tła: ${s.w}×${s.h}, ${Math.round(s.size / 1024)} kB`); }
    if (a.dataset.vzAct === 'shot') { const s = await vizShot('jpeg'); return toast(`Gotowe: ${s.w}×${s.h}, ${Math.round(s.size / 1024)} kB`); }
    if (a.dataset.vzAct === 'set') {
      const keep = S.viz.view;
      for (const vw of ['closed', 'open', 'top']) { S.viz.view = vw; vizBuild(); vizCamera(true); await vizShot('jpeg'); }
      S.viz.view = keep; vizBuild(); vizCamera(true);
      document.querySelectorAll('[data-vz-view]').forEach((b) => b.classList.toggle('pri', b.dataset.vzView === keep));
      return toast('Wygenerowano 3 ujęcia');
    }
  } catch (er) { toast(er.message, true); }
});
function vizFile(f) {
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) return ngImport(f).catch((er) => toast(er.message, true));
  if (!/^image\/(png|jpeg|svg\+xml|webp)$/.test(f.type)) return toast('Wgraj plik PDF (matryca), PNG, JPG, SVG lub WEBP', true);
  S.viz.flood = null; S.viz.floodLid = null; S.viz.notch = null; S.viz.flapsOut = null; S.viz.slots = null; S.viz.sides = null; S.viz.ngInfo = ''; S.viz.ngNet = null;
  const r = new FileReader(); r.onload = () => { vizLoadImg(r.result, f.name); const p = document.querySelector('.viz [data-vz-act="upload"]')?.nextElementSibling; if (p) p.innerHTML = `Wgrano: <b>${esc(f.name)}</b> PDF zapisz najpierw jako PNG lub JPG.`; }; r.readAsDataURL(f);
}
document.addEventListener('dragover', (e) => { if (e.target.closest?.('#viz-stage')) { e.preventDefault(); e.target.closest('#viz-stage').classList.add('drop'); } });
document.addEventListener('dragleave', (e) => { e.target.closest?.('#viz-stage')?.classList.remove('drop'); });
document.addEventListener('drop', (e) => { const st = e.target.closest?.('#viz-stage'); if (!st) return; e.preventDefault(); st.classList.remove('drop'); const f = e.dataTransfer?.files?.[0]; if (f) vizFile(f); });

/* ---------- Plansza kilku rozmiarów + PDF (wizualizacje + siatka wykrojnika) ---------- */
document.addEventListener('change', (e) => { const c = e.target.closest?.('[data-vz-sel]'); if (c) S.viz.shots[Number(c.dataset.vzSel)].sel = c.checked; });
document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-vz-multi]')) return vizMultiDialog();
  if (e.target.closest('[data-vz-pdf]')) { try { await vizPdf(); } catch (er) { toast(er.message, true); } }
  if (e.target.closest('[data-vz-offer]')) { try { await vizOfferPage(); } catch (er) { toast(er.message, true); } }
  const del = e.target.closest('[data-vz-del]');
  if (del) { const [s] = S.viz.shots.splice(Number(del.dataset.vzDel), 1); if (s) URL.revokeObjectURL(s.url); return vizDrawShots(); }
  if (e.target.closest('[data-vz-delall]')) { if (!(await confirmDialog(`Usunąć wszystkie obrazy z listy (${S.viz.shots.length})?`))) return; S.viz.shots.forEach((s) => URL.revokeObjectURL(s.url)); S.viz.shots = []; return vizDrawShots(); }
});
function vizMultiDialog() {
  const boxes = vizBoxes(); const photo = false;
  const m = modal('🗂 Kilka rozmiarów na jednej planszy', `
    <p class="m small">${photo ? 'Dla każdego rozmiaru CRM dobierze zdjęcie kartonu (zakres od–do) i nałoży projekt.' : 'Dla każdego rozmiaru powstanie wizualizacja 3D z tym samym projektem.'} Wybierz do 9 rozmiarów.</p>
    <input type="search" data-vzm-q placeholder="Szukaj, np. 32 albo EBSK" class="mt">
    <div class="vzm-list">${boxes.map((b) => `<label class="chk vzm-i" data-k="${esc(b.key)}"><input type="checkbox" name="k" value="${esc(b.key)}" ${S.viz.key === b.key ? 'checked' : ''}> ${esc(b.key)} <small class="m">${b.L / 10} cm</small></label>`).join('')}</div>
    ${photo ? '' : `<label class="field mt"><span>Ujęcie</span><select name="view">${optList(VIZ_VIEWS.filter(([k]) => k !== 'stack'), 'closed')}</select></label>`}`, {
    wide: true, submit: 'Utwórz planszę',
    onSubmit: async (fd) => {
      const keys = fd.getAll('k').slice(0, 9); if (!keys.length) throw new Error('Zaznacz rozmiary');
      setTimeout(() => vizMulti(keys, fd.get('view') || 'closed'), 50);
    },
  });
  m.form.querySelector('[data-vzm-q]').addEventListener('input', (e) => { const q = fold(e.target.value); m.form.querySelectorAll('.vzm-i').forEach((x) => { x.hidden = q && !fold(x.dataset.k).includes(q); }); });
}
async function vizMulti(keys, view) {
  const v = S.viz; const keep = { key: v.key, L: v.L, W: v.W, H: v.H, wave: v.wave, color: v.color, corner: v.corner, view: v.view, board: v.board };
  const made = []; const photo = false;
  v.camRef = Math.max(...keys.map((k) => vizBoxes().find((x) => x.key === k)?.L || 0)); // te same proporcje – widać różnicę wielkości
  toast(`Generuję ${keys.length} wizualizacji…`);
  for (const key of keys) {
    const b = vizBoxes().find((x) => x.key === key); if (!b) continue;
    Object.assign(v, { key: b.key, L: b.L, W: b.W !== b.L ? b.W : null, H: b.H, wave: b.wave, color: b.color, corner: b.corner });
    {
      v.view = view; vizMaterials(); vizBuild(); vizCamera(true); await new Promise((r) => setTimeout(r, 120)); await vizShot('jpeg');
    }
    const s = S.viz.shots[0]; s.sel = true; s.size_key = key; made.push(s);
  }
  Object.assign(v, keep); v.camRef = null;
  if (VZ) { vizMaterials(); vizBuild(); vizCamera(true); }
  if (!made.length) return;
  // plansza JPG (do maila): miniatury w siatce z podpisami
  const n = made.length; const cols = n <= 2 ? n : n === 4 ? 2 : 3; const rows = Math.ceil(n / cols); const tw = 800; const th = 600; const cap = 56; const pad = 24; const top = 90;
  const c = document.createElement('canvas'); c.width = cols * tw + (cols + 1) * pad; c.height = top + rows * (th + cap) + (rows + 1) * pad; const g = c.getContext('2d');
  g.fillStyle = '#f4f5f7'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#002776'; g.font = '700 40px Arial'; g.fillText(`Wizualizacje opakowań${v.ng ? ` · ${v.ng}` : ''}`, pad, 60);
  for (let i = 0; i < n; i++) {
    const s = made[i]; const im = await new Promise((ok) => { const x = new Image(); x.onload = () => ok(x); x.src = s.url; });
    const x = pad + (i % cols) * (tw + pad); const y = top + pad + Math.floor(i / cols) * (th + cap + pad);
    g.drawImage(im, x, y, tw, th); g.fillStyle = '#1b2a4a'; g.font = '700 28px Arial'; const b = vizBoxes().find((q) => q.key === s.size_key);
    g.fillText(`${s.size_key}${b ? ` – ${b.L}×${b.L}×${b.H} mm` : ''}`, x, y + th + 38);
  }
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.86));
  S.viz.shots.unshift({ url: URL.createObjectURL(blob), blob, name: `plansza-rozmiarow${v.ng ? `-${v.ng}` : ''}.jpg`, size: blob.size, w: c.width, h: c.height, view: 'plate', label: `Plansza: ${made.map((s) => s.size_key).join(', ')}` });
  vizDrawShots(); toast(`Gotowa plansza (${Math.round(blob.size / 1024)} kB) i ${made.length} wizualizacji zaznaczonych do PDF`);
}
async function vizPdf() {
  const list = S.viz.shots.filter((s) => s.sel && s.view !== 'plate').reverse(); /* w kolejności tworzenia */ const use = list.length ? list : S.viz.shots.filter((s) => s.view !== 'plate').slice(0, 1);
  if (!use.length) throw new Error('Najpierw wygeneruj obraz');
  const fd = new FormData();
  use.slice(0, 12).forEach((s) => fd.append('img', new File([s.blob], s.name, { type: 'image/jpeg' })));
  fd.append('labels', JSON.stringify(use.map((s) => s.label)));
  if (S.viz.ngNet) { const [hd, b64] = S.viz.ngNet.split(','); const bin = atob(b64); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); fd.append('net', new File([u8], 'siatka.jpg', { type: hd.match(/data:([^;]+)/)?.[1] || 'image/jpeg' })); }
  fd.append('ng', S.viz.ng || ''); fd.append('title', S.viz.ng ? `Projekt ${S.viz.ng}` : 'Wizualizacja opakowania');
  const client = S.of?.draft?.clientName || S.clients?.find((c) => c.id === Number(S.of?.draft?.clientId))?.name || ''; fd.append('client', client);
  toast('Tworzę PDF…');
  const r = await fetch('/api/offers/viz-pdf', { method: 'POST', body: fd, credentials: 'same-origin' });
  if (!r.ok) { let m = `Błąd ${r.status}`; try { m = (await r.json()).error || m; } catch { /* */ } throw new Error(m); }
  const blob = await r.blob(); const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = url; a.download = (r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'wizualizacja.pdf'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  S.viz.lastPdf = blob; toast(`PDF gotowy (${Math.round(blob.size / 1024)} kB)`);
}
