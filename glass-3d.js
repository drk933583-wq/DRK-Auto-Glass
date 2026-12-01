/* DR. KHALED – interactive 3D glass-position picker (Three.js) – real 2018 Nissan Qashqai GLB model.
   The existing checkbox list stays the single source of truth:
     - tapping a glass pane in 3D  = clicking its checkbox (counters, "select all", "I don't know", order data... keep working);
     - ticking a checkbox / "select all" / "clear" = the 3D pane lights up.
   If anything fails (Three.js can't load, no WebGL, GLB missing, css missing) the original flat drawing simply stays.

   GLB inspection result (2018_nissan_qashqai.glb): the glass is separate from the body (material "qwindow1", 6 meshes:
   glass_a / glass_b = front doors, glass_c / glass_dd = rear doors, glass_back = rear windshield, polySurface1133 = windshield
   + the two rear quarter windows merged in ONE mesh). Mesh names do not say which is which, so panes are identified by their
   GEOMETRY (position inside the car's bounding box); merged meshes are split into separate pieces by connectivity.
   The model has NO panoramic roof glass, NO front vent window and NO rear vent window: those codes stay selectable from
   the checkbox list only (they have no clickable pane in 3D). */
import { supabase } from './supabase.js';

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';   // must be the same URL as the importmap entry in index.html
const GLTF_LOADER_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/GLTFLoader.js';
const ENV_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/environments/RoomEnvironment.js';
const CAR_MODEL_URL = new URL('./2018_nissan_qashqai.glb', import.meta.url).href;            // put the .glb in the same folder as this file
const REDUCE_MOTION = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

let THREE = null, threeLoading = null, codeById = null, current = null, lastError = '', ctxRetries = 0;
const DEBUG = /[?&]debug3d\b/.test(location.search);                          // open the page with ?debug3d=1 to see on screen WHY the flat drawing is shown
const loadThree = () => (threeLoading = threeLoading || import(THREE_URL).then(m => (THREE = m)));
async function loadCodes() {                       // glass_positions.id -> code (public read, same table the wizard uses)
  if (codeById) return codeById;
  const { data, error } = await supabase.from('glass_positions').select('id,code').eq('is_active', true);
  if (error) throw error;
  return (codeById = new Map(data.map(r => [r.id, r.code])));
}
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

/* ------------------------------------------------------------------ car model ----------------------------------------------------------------
   Viewer frame: +X = front of the car, +Y = up, +Z = the car's RIGHT side. Car length is normalised to 4.6 units (~metres).
   The GLB itself faces +Z (front) with the car's right at -X, so the model is rotated 90° about Y. */
const MODEL_LENGTH = 4.6;
const MODEL_ROTATION_Y = Math.PI / 2;

/* Side panes by position along the car (fraction of car length, 0 = rear bumper, 1 = front bumper). */
function sideCode(fx) { return fx > 0.43 ? 'door_front' : fx > 0.27 ? 'door_rear' : 'quarter_rear'; }

async function loadCarModel(T, onProgress) {
  const { GLTFLoader } = await import(GLTF_LOADER_URL);
  const gltf = await new GLTFLoader().loadAsync(CAR_MODEL_URL, ev => {
    if (!onProgress) return;
    onProgress(ev.lengthComputable && ev.total ? Math.round(ev.loaded / ev.total * 100) + '%' : (ev.loaded / 1048576).toFixed(1) + ' MB');
  });
  const model = gltf.scene; model.rotation.y = MODEL_ROTATION_Y;
  const root = new T.Group(); root.add(model); root.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(root, true), size = box.getSize(new T.Vector3()), c = box.getCenter(new T.Vector3());
  const s = MODEL_LENGTH / Math.max(size.x, size.z);                       // length (x after rotation) is the longest side
  root.scale.setScalar(s); root.position.set(-c.x * s, -box.min.y * s, -c.z * s); root.updateMatrixWorld(true);
  const carBox = new T.Box3(new T.Vector3((box.min.x - c.x) * s, 0, (box.min.z - c.z) * s), new T.Vector3((box.max.x - c.x) * s, size.y * s, (box.max.z - c.z) * s));
  return { root, carBox };
}

/* Splits one geometry into its connected pieces (vertices at the same position are welded for the test). */
function splitGeometry(T, g) {
  const pos = g.attributes.position, nor = g.attributes.normal, idx = g.index;
  g.computeBoundingBox(); const tol = Math.max(g.boundingBox.getSize(new T.Vector3()).length() * 1e-5, 1e-12);
  const weld = new Map(), wid = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const k = Math.round(pos.getX(i) / tol) + ',' + Math.round(pos.getY(i) / tol) + ',' + Math.round(pos.getZ(i) / tol);
    let id = weld.get(k); if (id === undefined) { id = weld.size; weld.set(k, id); } wid[i] = id;
  }
  const parent = Array.from({ length: weld.size }, (_, i) => i);
  const find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const nTri = (idx ? idx.count : pos.count) / 3, vtx = (t, k) => (idx ? idx.getX(t * 3 + k) : t * 3 + k);
  for (let t = 0; t < nTri; t++) { const a = find(wid[vtx(t, 0)]), b = find(wid[vtx(t, 1)]), c = find(wid[vtx(t, 2)]); parent[a] = b; parent[find(b)] = find(c); }
  const groups = new Map();
  for (let t = 0; t < nTri; t++) { const r = find(wid[vtx(t, 0)]); (groups.get(r) || groups.set(r, []).get(r)).push(t); }
  return [...groups.values()].map(tris => {
    const P = new Float32Array(tris.length * 9), Nn = nor ? new Float32Array(tris.length * 9) : null; let o = 0;
    for (const t of tris) for (let k = 0; k < 3; k++) {
      const v = vtx(t, k); P[o] = pos.getX(v); P[o + 1] = pos.getY(v); P[o + 2] = pos.getZ(v);
      if (Nn) { Nn[o] = nor.getX(v); Nn[o + 1] = nor.getY(v); Nn[o + 2] = nor.getZ(v); } o += 3;
    }
    const ng = new T.BufferGeometry(); ng.setAttribute('position', new T.BufferAttribute(P, 3));
    if (Nn) ng.setAttribute('normal', new T.BufferAttribute(Nn, 3)); else ng.computeVertexNormals();
    return ng;
  });
}

async function buildCar(T, onProgress, wanted = []) {
  const { root, carBox } = await loadCarModel(T, onProgress);
  const group = new T.Group(); group.add(root);
  const parts = new Map(), pickables = [], disposables = [];
  const track = o => (disposables.push(o), o);
  const L = carBox.max.x - carBox.min.x, W = carBox.max.z - carBox.min.z;
  const isGlass = m => m.isMesh && [].concat(m.material).some(mt => mt && /window/i.test(mt.name || ''));   // material "qwindow1" (headlight glass is "light_glass", untouched)

  const glassMeshes = []; root.traverse(o => { if (o.isMesh && isGlass(o)) glassMeshes.push(o); });
  const glassMat = () => track(new T.MeshStandardMaterial({ color: 0x1D2C38, metalness: .3, roughness: .08, transparent: true, opacity: .5, side: T.DoubleSide, depthWrite: false, emissive: 0x000000 }));
  const report = [];
  for (const m of glassMeshes) {
    for (const g of splitGeometry(T, m.geometry)) {
      track(g); g.computeBoundingBox();
      const b = g.boundingBox.clone().applyMatrix4(m.matrixWorld);
      const fx = ((b.min.x + b.max.x) / 2 - carBox.min.x) / L, wz = (b.max.z - b.min.z) / W, cz = (b.min.z + b.max.z) / 2;
      let code = null;
      if (wz > 0.4) code = fx > 0.5 ? 'front_windshield' : 'rear_windshield';
      else code = sideCode(fx) + (cz > 0 ? '_right' : '_left');
      const mat = glassMat(), mesh = new T.Mesh(g, mat);
      mesh.position.copy(m.position); mesh.quaternion.copy(m.quaternion); mesh.scale.copy(m.scale); mesh.renderOrder = 2;
      m.parent.add(mesh); mesh.updateMatrixWorld(true);
      if (code && !parts.has(code)) { mesh.userData.code = code; pickables.push(mesh); parts.set(code, { code, mesh, mat, bbox: b, on: false, hover: false }); report.push(code); }
    }
    m.parent.remove(m); m.geometry.dispose();                                         // the original merged mesh is replaced by the split pieces
  }
  /* Positions that exist in the order form but have NO glass in this GLB (panoramic roof, front/rear vent windows):
     a pulsing hotspot dot is placed where that glass would be, so the customer can still pick them from the 3D view. */
  const bb = k => (parts.get(k) || {}).bbox;
  const ws = bb('front_windshield'), rw = bb('rear_windshield');
  function hotPos(code) {
    if (code === 'panoramic_roof') {
      const x = ws && rw ? (ws.min.x + rw.max.x) / 2 : carBox.min.x + L * .36, y = ws || rw ? Math.max(ws ? ws.max.y : 0, rw ? rw.max.y : 0) : carBox.max.y * .8;
      return [x, y + .05, 0];
    }
    const m = /^(quarter_front|vent_rear)_(right|left)$/.exec(code); if (!m) return null;
    const d = bb((m[1] === 'quarter_front' ? 'door_front_' : 'door_rear_') + m[2]); if (!d) return null;
    const x = m[1] === 'quarter_front' ? d.max.x + .13 : d.min.x - .1, y = d.min.y + (d.max.y - d.min.y) * .6;
    return [x, y, m[2] === 'right' ? d.max.z + .08 : d.min.z - .08];
  }
  for (const code of wanted) {
    if (parts.has(code)) continue; const pos = hotPos(code); if (!pos) continue;
    const dotM = track(new T.MeshBasicMaterial({ color: 0x1E4278, transparent: true, opacity: .85 }));
    const dot = new T.Mesh(track(new T.SphereGeometry(.075, 18, 14)), dotM);
    const hit = new T.Mesh(track(new T.SphereGeometry(.17, 10, 8)), track(new T.MeshBasicMaterial({ visible: false })));   // bigger invisible target = easy to tap on a phone
    dot.position.set(...pos); hit.position.set(...pos); dot.renderOrder = 3; dot.userData.code = hit.userData.code = code;
    group.add(dot, hit); pickables.push(hit, dot);
    parts.set(code, { code, mesh: dot, mat: dotM, on: false, hover: false, hotspot: true }); report.push(code + ' (dot)');
  }
  console.info('3D glass picker – clickable panes:', report.join(', '));

  const occluders = []; root.traverse(o => { if (o.isMesh && !o.userData.code) occluders.push(o); });   // body / pillars block what is behind them

  // soft ground shadow
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 6, 64, 64, 62); gr.addColorStop(0, 'rgba(6,18,42,.55)'); gr.addColorStop(1, 'rgba(6,18,42,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  const tex = track(new T.CanvasTexture(c)); const sh = new T.Mesh(track(new T.PlaneGeometry(6.4, 3.4)), track(new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })));
  sh.rotation.x = -Math.PI / 2; sh.position.y = .004; group.add(sh);

  disposables.push({ dispose() {                                                       // free the GLB's own geometry + textures
    root.traverse(o => { if (!o.isMesh) return; o.geometry && o.geometry.dispose();
      for (const mt of [].concat(o.material)) { if (!mt) continue; for (const k in mt) { const v = mt[k]; if (v && v.isTexture) v.dispose(); } mt.dispose(); } });
  } });
  return { group, parts, pickables, occluders, disposables, height: carBox.max.y };
}

/* ------------------------------------------------------------------ viewer ---------------------------------------------------------------- */
const VIEWS = { front: [0, .2], right: [Math.PI / 2, .2], rear: [Math.PI, .2], left: [-Math.PI / 2, .2], top: [Math.PI / 2, 1.32] };
const VIEW_LABELS = { front: 'أمام', right: 'يمين', rear: 'خلف', left: 'يسار', top: 'من فوق' };
const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const TARGET = { x: 0, y: .78, z: 0 };
/* Where the car stands on the background photo. carY: moves the car down(+)/up(-) as a fraction of the viewer height; size: car size multiplier; bgY: vertical position of the photo (%).
   Open the page with ?tune3d=1 to set them with sliders on your phone, then paste the numbers it shows here. */
const STAGE = { carY: 0, size: 1, bgY: 45 };
const TUNE = /[?&]tune3d\b/.test(location.search);
if (TUNE) { try { Object.assign(STAGE, JSON.parse(localStorage.getItem('dk_stage') || '{}')); } catch (e) {} }
const MIN_RADIUS = 3.2, ZOOM_MAX = 1.3;                                          // closest the camera may get (never inside the car) / farthest, relative to the 'fit all' distance

async function mount(glassEl) {
  if (glassEl.dataset.dk3d) return;                                              // already loading / mounted / failed: never retry in a loop
  glassEl.dataset.dk3d = 'loading';
  const diagram = glassEl.querySelector('.wz-diagram');
  const fail = (msg, e) => {
    console.warn('3D glass picker: ' + msg + ' Keeping the flat drawing.', e || ''); glassEl.dataset.dk3d = 'failed';
    lastError = msg + (e && e.message ? ' — ' + e.message : '');
    if (DEBUG) { const d = el('div', 'wz-note', '3D: ' + lastError); d.style.cssText = 'direction:ltr;text-align:left;color:#b00020;font-weight:600;margin-bottom:.5rem'; glassEl.insertBefore(d, glassEl.firstChild); }
  };
  let T; try { T = await loadThree(); } catch (e) { return fail('Three.js could not be loaded.', e); }
  let codes; try { codes = await loadCodes(); } catch (e) { return fail('could not read the glass positions.', e); }
  if (!glassEl.isConnected) return;                                              // the step changed while we were loading
  glassEl.dataset.dk3d = '1';

  // checkbox of every position, found through the same ids the wizard uses ("pos-<id>")
  const boxes = new Map();
  for (const [id, code] of codes) { const b = document.getElementById('pos-' + id); if (b) { const sp = b.closest('label')?.querySelector('span'); boxes.set(code, { box: b, labelEl: sp, label: (sp?.textContent || code).trim() }); } }

  const host = el('div', 'wz-3d'), live = el('div', 'wz-3d__live'), tip = el('div', 'wz-3d__tip'), loadEl = el('div', 'wz-3d__loading', 'جارٍ تحميل موديل السيارة…');
  live.setAttribute('aria-live', 'polite');
  glassEl.insertBefore(host, glassEl.firstChild); host.style.setProperty('--bg-y', STAGE.bgY + '%');
  if (host.clientHeight < 200) { host.remove(); return fail('css/glass-3d.css is not loaded.'); }   // stylesheet missing -> do not touch the flat drawing

  let renderer;
  try { renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }); }
  catch (e) { host.remove(); return fail('WebGL is not available.', e); }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  const canvas = renderer.domElement; canvas.tabIndex = 0; canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'سيارة ثلاثية الأبعاد. اضغط على الزجاج لتحديده، أو استخدم القائمة بالأسفل');
  host.append(canvas, tip, live, loadEl);
  glassEl.classList.add('has-3d'); if (diagram) diagram.hidden = true;

  const abort = () => { try { renderer.dispose(); renderer.forceContextLoss(); } catch (e) {} };
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(35, 1, .1, 80);
  const amb = new T.AmbientLight(0xffffff, .75), hemi = new T.HemisphereLight(0xffffff, 0xaab6c4, .7);
  const sun = new T.DirectionalLight(0xffffff, 1.0); sun.position.set(4, 7, 3);
  const fill = new T.DirectionalLight(0xbfe9ef, .45); fill.position.set(-5, 3, -4);
  scene.add(amb, hemi, sun, fill);
  try {                                                                           // image-based lighting makes the PBR paint/glass look right (optional)
    const { RoomEnvironment } = await import(ENV_URL);
    const pm = new T.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
    amb.intensity = .15; hemi.intensity = .2; sun.intensity = .8; fill.intensity = .3;
  } catch (e) { console.warn('3D glass picker: environment lighting skipped.', e); }

  let car;
  try { car = await buildCar(T, p => { loadEl.textContent = 'جارٍ تحميل موديل السيارة… ' + p; }, [...boxes.keys()]); }
  catch (error) {
    abort(); host.remove(); glassEl.classList.remove('has-3d'); if (diagram) diagram.hidden = false;
    return fail('Car model could not be loaded.', error);
  }
  if (!glassEl.isConnected) { car.disposables.forEach(o => o.dispose && o.dispose()); abort(); return; }   // user left the step during the download
  loadEl.remove();
  scene.add(car.group); TARGET.y = car.height * .45;

  const views = el('div', 'wz-3d__views');
  for (const k of Object.keys(VIEWS)) { const b = el('button', '', VIEW_LABELS[k]); b.type = 'button'; b.dataset.view = k; views.append(b); }
  const zoomBox = el('div', 'wz-3d__zoom');
  for (const [a, t, l] of [['in', '+', 'تقريب'], ['out', '−', 'تبعيد'], ['reset', '⟲', 'إعادة ضبط العرض']]) { const b = el('button', '', t); b.type = 'button'; b.dataset.zoom = a; b.setAttribute('aria-label', l); zoomBox.append(b); }
  host.append(views, zoomBox, el('div', 'wz-3d__hint', 'اسحب للتدوير • قرّب بإصبعين أو بعجلة الماوس • اضغط على الزجاج أو النقطة الزرقاء'));
  for (const p of car.parts.values()) { const b = boxes.get(p.code); p.box = b ? b.box : null; p.labelEl = b ? b.labelEl : null; p.label = b ? b.label : p.code; }

  const v = { raf: 0, visible: true, t: 0, last: 0, tipTimer: 0, lastPick: 0, lastMove: 0, auto: !REDUCE_MOTION, press: null, pinch: null, ptrs: new Map(), hover: null,
    cam: { theta: .75, phi: .22, tTheta: .75, tPhi: .22, vTheta: 0, vPhi: 0, fit: 8, zoom: 1, tZoom: 1, zMin: .4 } };
  const clampZoom = z => Math.min(ZOOM_MAX, Math.max(v.cam.zMin, z)), clampPhi = p => Math.min(1.4, Math.max(.1, p));
  const raycaster = new T.Raycaster(), ndc = new T.Vector2();

  function size() {
    const w = host.clientWidth || 1, h = host.clientHeight || 1; renderer.setSize(w, h, false); camera.aspect = w / h; camera.setViewOffset(w, h, 0, -STAGE.carY * h, w, h);   // shifts the car up/down inside the viewer
    const tv = Math.tan(camera.fov / 2 * Math.PI / 180), th = tv * camera.aspect;
    v.cam.fit = Math.max(2.75 / th + 1, 1.7 / tv, 5.4); v.cam.zMin = Math.min(1, MIN_RADIUS / v.cam.fit); v.cam.tZoom = clampZoom(v.cam.tZoom); v.cam.zoom = clampZoom(v.cam.zoom);                           // whole car always fits (portrait or landscape) without getting too close
  }
  const ro = new ResizeObserver(size); ro.observe(host); size();
  let tuner = null;
  if (TUNE) {                                                                    // ?tune3d=1 : sliders to make the car stand on the floor of the background photo
    tuner = el('div', 'wz-3d__tune');
    const apply = () => { host.style.setProperty('--bg-y', STAGE.bgY + '%'); size(); try { localStorage.setItem('dk_stage', JSON.stringify(STAGE)); } catch (e) {} };
    const mk = (name, key, min, max, step) => {
      const r = document.createElement('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = STAGE[key];
      const out = el('b', '', String(STAGE[key])), row = el('label', '', name + ' '); row.append(r, out);
      r.addEventListener('input', () => { STAGE[key] = +r.value; out.textContent = r.value; apply(); }); tuner.append(row);
    };
    mk('مكان السيارة (فوق / تحت)', 'carY', -0.5, 0.5, 0.01); mk('حجم السيارة', 'size', 0.6, 1.5, 0.01); mk('مكان الخلفية (فوق / تحت)', 'bgY', 0, 100, 1);
    const copy = el('button', '', 'نسخ القيم'), res = el('code'); copy.type = 'button';
    copy.addEventListener('click', () => { const t = 'const STAGE = ' + JSON.stringify(STAGE) + ';'; res.textContent = t; try { navigator.clipboard.writeText(t); } catch (e) {} });
    tuner.append(copy, res); host.after(tuner);
  }
  const io = new IntersectionObserver(es => { v.visible = es[0].isIntersecting; }); io.observe(host);

  function style(p) {
    const m = p.mat;
    if (p.hotspot) { if (p.on) { m.color.set(0x3FB0BE); m.opacity = 1; } else if (p.hover) { m.color.set(0x8FD6E0); m.opacity = 1; } else { m.color.set(0x1E4278); m.opacity = .85; } return; }
    if (p.on) { m.color.set(0x3FB0BE); m.opacity = .9; m.emissive.set(0x1F8C9A); }
    else if (p.hover) { m.color.set(0x8FD6E0); m.opacity = .8; m.emissive.set(0x2A94A3); m.emissiveIntensity = .3; }
    else { m.color.set(0x1D2C38); m.opacity = .5; m.emissive.set(0x000000); m.emissiveIntensity = 0; }
  }
  for (const p of car.parts.values()) style(p);
  const partAt = ev => {
    const r = canvas.getBoundingClientRect(); ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects([...car.pickables, ...car.occluders], false)[0];   // body/pillars block what is behind them
    const p = hit && hit.object.userData.code ? car.parts.get(hit.object.userData.code) : null;
    return p && p.box ? p : null;
  };
  const curLabel = p => ((p.labelEl && p.labelEl.textContent) || p.label || p.code).trim();   // read live from the list, so it follows the AR/EN switch
  function showTip(p, ev, ms) {
    const r = host.getBoundingClientRect(); tip.textContent = curLabel(p);
    tip.style.transform = `translate(${Math.round(Math.min(Math.max(ev.clientX - r.left + 12, 6), r.width - 150))}px,${Math.round(Math.max(ev.clientY - r.top - 36, 44))}px)`;
    tip.classList.add('is-on'); clearTimeout(v.tipTimer); if (ms) v.tipTimer = setTimeout(() => tip.classList.remove('is-on'), ms);
  }
  const setHover = (p, ev) => {
    if (v.hover === p) { if (p) showTip(p, ev); return; }
    if (v.hover) { v.hover.hover = false; style(v.hover); }
    v.hover = p; if (p) { p.hover = true; style(p); showTip(p, ev); } else tip.classList.remove('is-on');
    host.classList.toggle('is-pick', !!p);
  };

  const pinchDist = () => { const [a, b] = [...v.ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  canvas.addEventListener('pointerdown', ev => {
    v.auto = false; v.ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
    v.cam.vTheta = v.cam.vPhi = 0;                                                // touching stops any fling
    if (v.ptrs.size === 1) v.press = { x: ev.clientX, y: ev.clientY, moved: false };
    else if (v.ptrs.size === 2) { v.press = null; v.pinch = { d: pinchDist(), z: v.cam.tZoom }; setHover(null); }
  });
  canvas.addEventListener('pointermove', ev => {
    const pt = v.ptrs.get(ev.pointerId); if (pt) { pt.x = ev.clientX; pt.y = ev.clientY; }
    if (v.pinch && v.ptrs.size >= 2) { v.cam.tZoom = clampZoom(v.pinch.z * v.pinch.d / pinchDist()); return; }   // two fingers = zoom
    const pr = v.press;
    if (pr) {
      const dx = ev.clientX - pr.x, dy = ev.clientY - pr.y;
      if (!pr.moved && Math.hypot(dx, dy) > 5) pr.moved = true;
      if (pr.moved) {                                                             // drag moves the TARGET angle; the camera eases to it (smooth) and keeps gliding after release
        const c = v.cam, dT = dx * .009, dP = dy * .005;
        c.tTheta += dT; c.tPhi = clampPhi(c.tPhi + dP); c.vTheta = c.vTheta * .5 + dT * .5; c.vPhi = c.vPhi * .5 + dP * .5; v.lastMove = performance.now();
        pr.x = ev.clientX; pr.y = ev.clientY; setHover(null);
      }
    } else if (ev.pointerType === 'mouse' && !v.pinch) {
      const now = performance.now(); if (now - v.lastPick < 60) return; v.lastPick = now;    // the model is heavy: do not raycast on every mouse event
      setHover(partAt(ev), ev);
    }
  });
  const release = ev => {
    v.ptrs.delete(ev.pointerId);
    if (v.pinch) {                                                                // pinch ended: a remaining finger continues as a drag, never as a tap
      if (v.ptrs.size < 2) { v.pinch = null; if (v.ptrs.size === 1) { const [r] = v.ptrs.values(); v.press = { x: r.x, y: r.y, moved: true }; } }
      return null;
    }
    const pr = v.press; v.press = null;
    if (pr && pr.moved && performance.now() - v.lastMove > 90) v.cam.vTheta = v.cam.vPhi = 0;   // finger rested before lifting: no fling
    return pr;
  };
  canvas.addEventListener('pointerup', ev => {
    const pr = release(ev); if (!pr || pr.moved) return;
    const p = partAt(ev); if (!p) return;
    p.box.click();                                                              // same as ticking the checkbox in the list
    live.textContent = (p.box.checked ? 'تم تحديد ' : 'تم إلغاء تحديد ') + curLabel(p);
    if (ev.pointerType !== 'mouse') showTip(p, ev, 1600);
  });
  canvas.addEventListener('pointerleave', () => { if (!v.press) setHover(null); });
  canvas.addEventListener('pointercancel', ev => { release(ev); });
  canvas.addEventListener('wheel', ev => {                                      // mouse wheel / trackpad pinch = zoom
    ev.preventDefault(); v.auto = false; const d = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
    v.cam.tZoom = clampZoom(v.cam.tZoom * Math.exp(d * .0016));
  }, { passive: false });
  const zoomBy = f => { v.auto = false; v.cam.tZoom = clampZoom(v.cam.tZoom * f); };
  canvas.addEventListener('keydown', ev => {
    const k = ev.key, c = v.cam; let used = true; v.auto = false;
    if (k === 'ArrowLeft') c.tTheta -= .35; else if (k === 'ArrowRight') c.tTheta += .35;
    else if (k === 'ArrowUp') c.tPhi = clampPhi(c.tPhi + .12); else if (k === 'ArrowDown') c.tPhi = clampPhi(c.tPhi - .12);
    else if (k === '+' || k === '=') zoomBy(.8); else if (k === '-' || k === '_') zoomBy(1.25); else used = false;
    if (used) ev.preventDefault();
  });
  views.addEventListener('click', ev => {
    const b = ev.target.closest('button[data-view]'); if (!b) return; v.auto = false; setView(b.dataset.view);
  });
  zoomBox.addEventListener('click', ev => {
    const b = ev.target.closest('button[data-zoom]'); if (!b) return; const a = b.dataset.zoom;
    if (a === 'in') zoomBy(.75); else if (a === 'out') zoomBy(1.33);
    else { v.auto = false; const c = v.cam; c.tZoom = clampZoom(1); c.tPhi = .22; c.tTheta = c.theta + angDiff(.75, c.theta); c.vTheta = c.vPhi = 0; }   // reset view
  });
  function setView(name) { const t = VIEWS[name]; if (!t) return; v.cam.vTheta = v.cam.vPhi = 0; v.cam.tTheta = v.cam.theta + angDiff(t[0], v.cam.theta); v.cam.tPhi = t[1]; }

  function frame(now) {
    v.raf = requestAnimationFrame(frame);
    if (!v.visible || document.hidden) { v.last = 0; return; }
    const dt = v.last ? Math.min((now - v.last) / 1000, .1) : 0; v.last = now; v.t += dt;
    for (const p of car.parts.values()) {                                         // the checkbox list is the single source of truth
      const on = !!(p.box && p.box.checked);
      if (on !== p.on) { p.on = on; style(p); }
      if (p.hotspot) p.mesh.scale.setScalar((p.on ? 1.35 : p.hover ? 1.4 : 1) * (REDUCE_MOTION ? 1 : 1 + .14 * Math.sin(v.t * 3.2)));   // pulsing dot
      else if (p.on) p.mat.emissiveIntensity = REDUCE_MOTION ? .5 : .45 + .2 * Math.sin(v.t * 2.4);
    }
    const c = v.cam;
    if (v.auto) c.tTheta += dt * .22;
    if (!v.press && !v.pinch && (c.vTheta || c.vPhi)) {                           // inertia: keeps gliding after you let go, then slows down
      const f = dt * 60; c.tTheta += c.vTheta * f; c.tPhi = clampPhi(c.tPhi + c.vPhi * f);
      const decay = Math.pow(.92, f); c.vTheta *= decay; c.vPhi *= decay;
      if (Math.abs(c.vTheta) < 1e-4) c.vTheta = 0; if (Math.abs(c.vPhi) < 1e-4) c.vPhi = 0;
    }
    const k = 1 - Math.exp(-dt * 9);                                              // frame-rate independent easing
    c.theta += angDiff(c.tTheta, c.theta) * k; c.phi += (c.tPhi - c.phi) * k; c.zoom += (c.tZoom - c.zoom) * k;
    const radius = Math.max(MIN_RADIUS, c.fit * c.zoom / STAGE.size), cp = Math.cos(c.phi);
    camera.position.set(TARGET.x + radius * cp * Math.cos(c.theta), TARGET.y + radius * Math.sin(c.phi), TARGET.z + radius * cp * Math.sin(c.theta));
    camera.lookAt(TARGET.x, TARGET.y, TARGET.z);
    for (const b of views.children) { const t = VIEWS[b.dataset.view]; if (t) b.classList.toggle('is-active', Math.abs(angDiff(t[0], c.theta)) < .35 && Math.abs(t[1] - c.phi) < .25); }
    renderer.render(scene, camera);
  }
  v.raf = requestAnimationFrame(frame);
  canvas.addEventListener('webglcontextlost', ev => {                              // phones may drop the WebGL context (memory): rebuild the 3D view instead of giving up
    ev.preventDefault();
    if (ctxRetries++ < 2) { cleanup(false); setTimeout(scan, 400); }
    else { cleanup(true); glassEl.dataset.dk3d = 'failed'; lastError = 'WebGL context lost repeatedly (not enough GPU memory?)'; if (DEBUG) console.warn('3D glass picker: ' + lastError); }
  });

  function cleanup(failed) {
    cancelAnimationFrame(v.raf); clearTimeout(v.tipTimer);
    try { ro.disconnect(); io.disconnect(); } catch (e) {}
    try { car.disposables.forEach(o => o.dispose && o.dispose()); if (scene.environment) scene.environment.dispose(); renderer.dispose(); renderer.forceContextLoss(); } catch (e) {}
    if (tuner) tuner.remove(); host.remove(); glassEl.classList.remove('has-3d'); if (!failed) delete glassEl.dataset.dk3d; if (diagram) diagram.hidden = false;
    if (current === api) current = null;
  }
  const api = { glassEl, cleanup, v, car, camera, canvas, setView, host };
  current = api;
}

/* ------------------------------------------------------------------ wiring ---------------------------------------------------------------- */
function scan() {
  if (current && !current.glassEl.isConnected) current.cleanup();                 // left the glass step
  const g = document.querySelector('#wizard .wz-glass');
  if (g && !g.dataset.dk3d && !current) mount(g);
}
const wizard = document.getElementById('wizard');
if (wizard) {
  let queued = false;
  new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; scan(); }); }).observe(wizard, { childList: true, subtree: true });
  scan();
}

/* small public helper (used by tests / handy in the console):  DKGlass3D.selected(), DKGlass3D.setView('right') */
window.DKGlass3D = {
  version: '2.1',
  get active() { return !!current; },
  get lastError() { return lastError; },
  selected() { return current ? [...current.car.parts.values()].filter(p => p.on).map(p => p.code) : []; },
  panes() { return current ? [...current.car.parts.keys()] : []; },
  setView(name) { if (current) { current.v.auto = false; current.setView(name); } },
  partScreenPosition(code) {
    if (!current) return null; const p = current.car.parts.get(code); if (!p) return null;
    const b = new THREE.Box3().setFromObject(p.mesh), c = b.getCenter(new THREE.Vector3()).project(current.camera), r = current.canvas.getBoundingClientRect();
    return { x: r.left + (c.x + 1) / 2 * r.width, y: r.top + (1 - c.y) / 2 * r.height };
  },
};
