/* DR. KHALED – interactive 3D glass-position picker (Three.js).
   STANDALONE: no existing file is modified. It watches the order wizard; when the "glass" step appears it replaces the flat
   car drawing with a 3D car. The existing checkbox list stays the single source of truth:
     - tapping a glass pane in 3D  = clicking its checkbox (so counters, "select all", "I don't know", the order data... all keep working);
     - ticking a checkbox / "select all" / "clear" = the 3D pane lights up.
   If anything fails (Three.js can't load, no WebGL, css missing) the original flat drawing simply stays. */
import { supabase } from './supabase.js';

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';   // loaded only when the glass step opens
const GLTF_LOADER_URL =
  'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/GLTFLoader.js';

const CAR_MODEL_URL = './2018_nissan_qashqai.glb';
const REDUCE_MOTION = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

let THREE = null, threeLoading = null, codeById = null, current = null;
const loadThree = () => (threeLoading = threeLoading || import(THREE_URL).then(m => (THREE = m)));
async function loadCodes() {                       // glass_positions.id -> code (public read, same table the wizard uses)
  if (codeById) return codeById;
  const { data, error } = await supabase.from('glass_positions').select('id,code').eq('is_active', true);
  if (error) throw error;
  return (codeById = new Map(data.map(r => [r.id, r.code])));
}
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

/* ------------------------------------------------------------------ car model ----------------------------------------------------------------
   Car frame: +X = front, +Y = up, +Z = the car's RIGHT side. Units are roughly metres. Every glass pane carries its position code. */
const SIDE_PANES = {                                   // polygons (x,y) on the side of the cabin
  door_front:   [[0.55, 1.00], [-0.12, 1.00], [-0.12, 1.39], [0.33, 1.39], [0.55, 1.23]],
  door_rear:    [[-0.18, 1.00], [-0.70, 1.00], [-0.70, 1.39], [-0.18, 1.39]],
  quarter_front:[[0.84, 1.00], [0.60, 1.00], [0.60, 1.19], [0.83, 1.03]],      // small front vent window
  vent_rear:    [[-0.76, 1.00], [-0.92, 1.00], [-0.92, 1.28], [-0.76, 1.38]],  // small vent window of the rear door
  quarter_rear: [[-0.98, 1.00], [-1.25, 1.00], [-0.98, 1.23]],                 // fixed side glass behind the rear door
};
const BODY_PROFILE = [[-2.25, .36], [2.2, .36], [2.3, .46], [2.3, .62], [2.12, .72], [1.7, .80], [1.2, .90], [.95, .93], [-1.35, .93], [-1.9, .90], [-2.2, .82], [-2.3, .66], [-2.28, .46]];
const CABIN_PROFILE = [[.95, .92], [.30, 1.44], [-.75, 1.44], [-1.35, .92]];

async function buildCar(T) {
  const group = await loadCarModel(T);

  return {
    group,
    parts: new Map(),
    pickables: [],
    occluders: group.children,
    disposables: []
  };
}

  const shape = pts => { const s = new T.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); return s; };
  const extrude = (pts, depth, bevel) => {
    const g = track(new T.ExtrudeGeometry(shape(pts), { depth, bevelEnabled: !!bevel, bevelSize: bevel || 0, bevelThickness: bevel || 0, bevelSegments: 4, curveSegments: 4 }));
    g.translate(0, 0, -depth / 2); return g;
  };
  const body = new T.Mesh(extrude(BODY_PROFILE, 1.66, .1), paint);
  const cabin = new T.Mesh(extrude(CABIN_PROFILE, 1.56, 0), pillar);
  group.add(body, cabin);

  // wheels, mirrors, lights (decoration only: not clickable)
  const tireG = track(new T.CylinderGeometry(.36, .36, .28, 28)), rimG = track(new T.CylinderGeometry(.2, .2, .3, 20));
  const rimM = track(new T.MeshStandardMaterial({ color: 0xC3CDD9, metalness: .8, roughness: .3 }));
  for (const x of [1.4, -1.4]) for (const z of [.80, -.80]) {
    const w = new T.Group(); w.add(new T.Mesh(tireG, black), new T.Mesh(rimG, rimM));
    w.rotation.x = Math.PI / 2; w.position.set(x, .36, z); group.add(w);
  }
  const box = (w, h, d, mat, x, y, z) => { const m = new T.Mesh(track(new T.BoxGeometry(w, h, d)), mat); m.position.set(x, y, z); group.add(m); return m; };
  const lamp = track(new T.MeshBasicMaterial({ color: 0xFFF3C9 })), tail = track(new T.MeshBasicMaterial({ color: 0xFF4B3E }));
  for (const z of [.62, -.62]) { box(.05, .1, .3, lamp, 2.265, .64, z); box(.05, .09, .26, tail, -2.275, .78, z); }
  box(.05, .14, .7, black, 2.275, .48, 0);
  for (const z of [.98, -.98]) box(.12, .1, .2, paint, .62, 1.02, z);

  // glass
  const edgeM = track(new T.LineBasicMaterial({ color: 0x1E4278, transparent: true, opacity: .8 }));
  const addPane = (code, geometry, place) => {
    track(geometry);
    const mat = track(new T.MeshStandardMaterial({ color: 0xD5F1F6, emissive: 0x3AA0AE, emissiveIntensity: .18, metalness: .1, roughness: .15, transparent: true, opacity: .62, side: T.DoubleSide, depthWrite: false }));
    const mesh = new T.Mesh(geometry, mat); const edges = new T.LineSegments(track(new T.EdgesGeometry(geometry)), track(edgeM.clone()));
    place(mesh); place(edges); mesh.userData.code = code; group.add(mesh, edges); pickables.push(mesh);
    parts.set(code, { code, mesh, edges, mat, on: false, hover: false });
  };
  const quad = (a, b, c, d) => {
    const g = new T.BufferGeometry(); const v = [...a, ...b, ...c, ...a, ...c, ...d];
    g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); return g;
  };
  const off = (x, y, nx, ny, k = .014) => [x + nx * k, y + ny * k];
  // windshield / rear windshield / panoramic roof
  { const [bx, by] = off(.95, .93, .60, .80), [tx, ty] = off(.30, 1.44, .60, .80);
    addPane('front_windshield', quad([bx, by, -.72], [bx, by, .72], [tx, ty, .72], [tx, ty, -.72]), () => {}); }
  { const [bx, by] = off(-1.35, .93, -.63, .77), [tx, ty] = off(-.75, 1.44, -.63, .77);
    addPane('rear_windshield', quad([bx, by, -.72], [bx, by, .72], [tx, ty, .72], [tx, ty, -.72]), () => {}); }
  addPane('panoramic_roof', quad([.26, 1.452, -.70], [.26, 1.452, .70], [-.71, 1.452, .70], [-.71, 1.452, -.70]), () => {});
  // side panes (right = +Z, left = -Z)
  for (const [side, z] of [['right', .792], ['left', -.792]])
    for (const [key, pts] of Object.entries(SIDE_PANES))
      addPane(`${key}_${side}`, new T.ShapeGeometry(shape(pts)), o => o.position.z = z);

  // soft ground shadow
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 6, 64, 64, 62); gr.addColorStop(0, 'rgba(6,18,42,.38)'); gr.addColorStop(1, 'rgba(6,18,42,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  const tex = track(new T.CanvasTexture(c)); const sh = new T.Mesh(track(new T.PlaneGeometry(6.4, 3.4)), track(new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })));
  sh.rotation.x = -Math.PI / 2; sh.position.y = .004; group.add(sh);
  return { group, parts, pickables, occluders: [body, cabin], disposables };
}
async function loadCarModel(T) {
  const { GLTFLoader } = await import(GLTF_LOADER_URL);

  const loader = new GLTFLoader();

  const gltf = await loader.loadAsync(CAR_MODEL_URL);

  const group = gltf.scene;

  // عرض أسماء أجزاء الموديل في Console لفحص الزجاج
  group.traverse(object => {
    if (object.isMesh) {
      console.log('Car Mesh:', object.name);
    }
  });

  // حساب أبعاد السيارة ومركزها
  const box = new T.Box3().setFromObject(group);
  const size = box.getSize(new T.Vector3());
  const center = box.getCenter(new T.Vector3());

  // توحيد حجم السيارة مبدئيًا
  const maxDimension = Math.max(size.x, size.y, size.z);
  const scale = 4.6 / maxDimension;

  group.scale.setScalar(scale);

  // وضع السيارة في مركز المشهد
  group.position.set(
    -center.x * scale,
    -box.min.y * scale,
    -center.z * scale
  );

  return group;
}
/* ------------------------------------------------------------------ viewer ---------------------------------------------------------------- */
const VIEWS = { front: [0, .26], right: [Math.PI / 2, .26], rear: [Math.PI, .26], left: [-Math.PI / 2, .26], top: [Math.PI / 2, 1.32] };
const VIEW_LABELS = { front: 'أمام', right: 'يمين', rear: 'خلف', left: 'يسار', top: 'من فوق' };
const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const TARGET = { x: 0, y: .78, z: 0 };

async function mount(glassEl) {
  if (glassEl.dataset.dk3d) return;                                              // already loading / mounted / failed: never retry in a loop
  glassEl.dataset.dk3d = 'loading';
  const diagram = glassEl.querySelector('.wz-diagram');
  const fail = (msg, e) => { console.warn('3D glass picker: ' + msg + ' Keeping the flat drawing.', e || ''); glassEl.dataset.dk3d = 'failed'; };
  let T; try { T = await loadThree(); } catch (e) { return fail('Three.js could not be loaded.', e); }
  let codes; try { codes = await loadCodes(); } catch (e) { return fail('could not read the glass positions.', e); }
  if (!glassEl.isConnected) return;                                              // the step changed while we were loading
  glassEl.dataset.dk3d = '1';

  // checkbox of every position, found through the same ids the wizard uses ("pos-<id>")
  const boxes = new Map();
  for (const [id, code] of codes) { const b = document.getElementById('pos-' + id); if (b) boxes.set(code, { box: b, label: (b.closest('label')?.querySelector('span')?.textContent || code).trim() }); }

  const host = el('div', 'wz-3d'), live = el('div', 'wz-3d__live'), tip = el('div', 'wz-3d__tip');
  live.setAttribute('aria-live', 'polite');
  glassEl.insertBefore(host, glassEl.firstChild);
  if (host.clientHeight < 200) { host.remove(); return fail('css/glass-3d.css is not loaded.'); }   // stylesheet missing -> do not touch the flat drawing

  let renderer;
  try { renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }); }
  catch (e) { host.remove(); return fail('WebGL is not available.', e); }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const canvas = renderer.domElement; canvas.tabIndex = 0; canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'سيارة ثلاثية الأبعاد. اضغط على الزجاج لتحديده، أو استخدم القائمة بالأسفل');
  host.append(canvas, tip, live);

  const views = el('div', 'wz-3d__views');
  for (const k of Object.keys(VIEWS)) { const b = el('button', '', VIEW_LABELS[k]); b.type = 'button'; b.dataset.view = k; views.append(b); }
  host.append(views, el('div', 'wz-3d__hint', 'اسحب لتدوير السيارة • اضغط على الزجاج لتحديده'));
  glassEl.classList.add('has-3d'); if (diagram) diagram.hidden = true;

  const scene = new T.Scene(), camera = new T.PerspectiveCamera(35, 1, .1, 80);
  scene.add(new T.AmbientLight(0xffffff, .75), new T.HemisphereLight(0xffffff, 0xaab6c4, .7));
  const sun = new T.DirectionalLight(0xffffff, 1.0); sun.position.set(4, 7, 3); scene.add(sun);
  const fill = new T.DirectionalLight(0xbfe9ef, .45); fill.position.set(-5, 3, -4); scene.add(fill);
  let car;

try {
  car = await buildCar(T);
} catch (error) {
  host.remove();
  glassEl.classList.remove('has-3d');
  if (diagram) diagram.hidden = false;
  return fail('Car model could not be loaded.', error);
}

scene.add(car.group);
  for (const p of car.parts.values()) { const b = boxes.get(p.code); p.box = b ? b.box : null; p.label = b ? b.label : p.code; }

  const v = { raf: 0, visible: true, t: 0, last: 0, tipTimer: 0, auto: !REDUCE_MOTION, press: null, hover: null,
    cam: { theta: .75, phi: .3, radius: 10, tTheta: .75, tPhi: .3 } };
  const raycaster = new T.Raycaster(), ndc = new T.Vector2();

  function size() {
    const w = host.clientWidth || 1, h = host.clientHeight || 1; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    const tv = Math.tan(camera.fov / 2 * Math.PI / 180), th = tv * camera.aspect;
    v.cam.radius = Math.max(2.75 / th + 1, 1.7 / tv, 5.4);                           // whole car always fits (portrait or landscape) without getting too close
  }
  const ro = new ResizeObserver(size); ro.observe(host); size();
  const io = new IntersectionObserver(es => { v.visible = es[0].isIntersecting; }); io.observe(host);

  function style(p) {
    const m = p.mat, e = p.edges.material;
    if (p.on) { m.color.set(0x3FB0BE); m.opacity = .92; m.emissive.set(0x1F8C9A); e.color.set(0x0F2A52); e.opacity = 1; }
    else if (p.hover) { m.color.set(0x8FD6E0); m.opacity = .85; m.emissive.set(0x2A94A3); m.emissiveIntensity = .3; e.color.set(0x0F2A52); e.opacity = 1; }
    else { m.color.set(0xD5F1F6); m.opacity = .62; m.emissive.set(0x3AA0AE); m.emissiveIntensity = .18; e.color.set(0x1E4278); e.opacity = .85; }
  }
  const partAt = ev => {
    const r = canvas.getBoundingClientRect(); ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects([...car.pickables, ...car.occluders], false)[0];   // body/pillars block what is behind them
    const p = hit && hit.object.userData.code ? car.parts.get(hit.object.userData.code) : null;
    return p && p.box ? p : null;
  };
  function showTip(p, ev, ms) {
    const r = host.getBoundingClientRect(); tip.textContent = p.label;
    tip.style.transform = `translate(${Math.round(Math.min(Math.max(ev.clientX - r.left + 12, 6), r.width - 150))}px,${Math.round(Math.max(ev.clientY - r.top - 36, 44))}px)`;
    tip.classList.add('is-on'); clearTimeout(v.tipTimer); if (ms) v.tipTimer = setTimeout(() => tip.classList.remove('is-on'), ms);
  }
  const setHover = (p, ev) => {
    if (v.hover === p) { if (p) showTip(p, ev); return; }
    if (v.hover) { v.hover.hover = false; style(v.hover); }
    v.hover = p; if (p) { p.hover = true; style(p); showTip(p, ev); } else tip.classList.remove('is-on');
    host.classList.toggle('is-pick', !!p);
  };

  canvas.addEventListener('pointerdown', ev => { v.auto = false; v.press = { x: ev.clientX, y: ev.clientY, moved: false, id: ev.pointerId }; try { canvas.setPointerCapture(ev.pointerId); } catch (e) {} });
  canvas.addEventListener('pointermove', ev => {
    const pr = v.press;
    if (pr) {
      const dx = ev.clientX - pr.x, dy = ev.clientY - pr.y;
      if (!pr.moved && Math.hypot(dx, dy) > 5) pr.moved = true;
      if (pr.moved) { v.cam.tTheta = v.cam.theta -= dx * .011; v.cam.tPhi = v.cam.phi = Math.min(1.4, Math.max(.1, v.cam.phi + dy * .006)); pr.x = ev.clientX; pr.y = ev.clientY; setHover(null); }
    } else if (ev.pointerType === 'mouse') setHover(partAt(ev), ev);
  });
  canvas.addEventListener('pointerup', ev => {
    const pr = v.press; v.press = null; if (!pr || pr.moved) return;
    const p = partAt(ev); if (!p) return;
    p.box.click();                                                              // same as ticking the checkbox in the list
    live.textContent = (p.box.checked ? 'تم تحديد ' : 'تم إلغاء تحديد ') + p.label;
    if (ev.pointerType !== 'mouse') showTip(p, ev, 1600);
  });
  canvas.addEventListener('pointerleave', () => { if (!v.press) setHover(null); });
  canvas.addEventListener('pointercancel', () => { v.press = null; });
  canvas.addEventListener('keydown', ev => {
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { v.auto = false; v.cam.tTheta += (ev.key === 'ArrowLeft' ? -1 : 1) * .35; ev.preventDefault(); }
  });
  views.addEventListener('click', ev => {
    const b = ev.target.closest('button[data-view]'); if (!b) return; v.auto = false; setView(b.dataset.view);
  });
  function setView(name) { const t = VIEWS[name]; if (!t) return; v.cam.tTheta = v.cam.theta + angDiff(t[0], v.cam.theta); v.cam.tPhi = t[1]; }

  function frame(now) {
    v.raf = requestAnimationFrame(frame);
    if (!v.visible || document.hidden) { v.last = 0; return; }
    const dt = v.last ? Math.min((now - v.last) / 1000, .1) : 0; v.last = now; v.t += dt;
    for (const p of car.parts.values()) {                                         // the checkbox list is the single source of truth
      const on = !!(p.box && p.box.checked);
      if (on !== p.on) { p.on = on; style(p); }
      if (p.on) p.mat.emissiveIntensity = REDUCE_MOTION ? .5 : .45 + .2 * Math.sin(v.t * 2.4);
    }
    const c = v.cam;
    if (v.auto) c.tTheta += dt * .22;
    const k = Math.min(1, dt * 7);
    c.theta += angDiff(c.tTheta, c.theta) * k; c.phi += (c.tPhi - c.phi) * k;
    const cp = Math.cos(c.phi);
    camera.position.set(TARGET.x + c.radius * cp * Math.cos(c.theta), TARGET.y + c.radius * Math.sin(c.phi), TARGET.z + c.radius * cp * Math.sin(c.theta));
    camera.lookAt(TARGET.x, TARGET.y, TARGET.z);
    for (const b of views.children) { const t = VIEWS[b.dataset.view]; b.classList.toggle('is-active', Math.abs(angDiff(t[0], c.theta)) < .35 && Math.abs(t[1] - c.phi) < .25); }
    renderer.render(scene, camera);
  }
  v.raf = requestAnimationFrame(frame);
  canvas.addEventListener('webglcontextlost', ev => { ev.preventDefault(); cleanup(true); glassEl.dataset.dk3d = 'failed'; });

  function cleanup(failed) {
    cancelAnimationFrame(v.raf); clearTimeout(v.tipTimer);
    try { ro.disconnect(); io.disconnect(); } catch (e) {}
    try { car.disposables.forEach(o => o.dispose && o.dispose()); renderer.dispose(); renderer.forceContextLoss(); } catch (e) {}
    host.remove(); glassEl.classList.remove('has-3d'); if (!failed) delete glassEl.dataset.dk3d; if (diagram) diagram.hidden = false;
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
  version: '1.0',
  get active() { return !!current; },
  selected() { return current ? [...current.car.parts.values()].filter(p => p.on).map(p => p.code) : []; },
  setView(name) { if (current) { current.v.auto = false; current.setView(name); } },
  partScreenPosition(code) {
    if (!current) return null; const p = current.car.parts.get(code); if (!p) return null;
    const b = new THREE.Box3().setFromObject(p.mesh), c = b.getCenter(new THREE.Vector3()).project(current.camera), r = current.canvas.getBoundingClientRect();
    return { x: r.left + (c.x + 1) / 2 * r.width, y: r.top + (1 - c.y) / 2 * r.height };
  },
};
