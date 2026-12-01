// Steps 2-3 – technical specifications and glass-position selection (checklist + synchronised SVG diagram).
import { supabase } from './supabase.js';
import { h } from './components.js';

export const LABELS = { yes: 'نعم', no: 'لا', not_sure: 'غير متأكد', egyptian: 'مصري', imported: 'مستورد', no_preference: 'لا يوجد تفضيل' };
export const label = c => LABELS[c] || c;
export const posLabel = p => p.label_ar || p.label_en || p.name;
export const specLabel = s => s.label_ar || s.label_en || s.code;

/* ------------------------------------------------------------------ photo picker (several photos) ------------------------------------------------
   state.photos = array of File (new);  state.photo = state.photos[0] (kept so the existing order/upload code keeps working). */
const MAX_PHOTOS = 5, MAX_BYTES = 5 * 1024 * 1024, PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const urlOf = new WeakMap();
const urlFor = f => { let u = urlOf.get(f); if (!u) urlOf.set(f, (u = URL.createObjectURL(f))); return u; };

// Phone photos are often 4-10 MB: big ones are shrunk (max 2000 px, JPEG) instead of being rejected.
async function prepPhoto(f) {
  if (f.size <= 2 * 1024 * 1024) return f;
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }), k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height); if (bmp.close) bmp.close();
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .85));
    if (blob && blob.size < f.size) return new File([blob], f.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg', lastModified: f.lastModified });
  } catch (e) { /* keep the original */ }
  return f;
}

function photoPicker(state, msg) {
  if (!Array.isArray(state.photos)) state.photos = state.photo ? [state.photo] : [];
  const thumbs = h('div', { class: 'wz-thumbs' }), count = h('strong', {}), countRow = h('p', { class: 'wz-note wz-photocount' }, 'الصور المختارة: ', count);
  const file = h('input', { type: 'file', accept: PHOTO_TYPES.join(','), class: 'wz-drop__input' }); file.multiple = true;
  const icon = svgEl('svg', { viewBox: '0 0 24 24', class: 'wz-drop__icon', 'aria-hidden': 'true' });
  icon.append(svgEl('path', { d: 'M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z' }), svgEl('circle', { cx: 12, cy: 13, r: 3.5 }));
  const drop = h('label', { class: 'wz-drop' }, file, icon, h('span', { class: 'wz-drop__title' }, 'اضغط لإضافة صور'),
    h('small', { class: 'wz-drop__sub' }, `يمكنك اختيار أكثر من صورة (حتى ${MAX_PHOTOS} صور) بصيغة PNG أو JPG أو WebP`));

  function render() {
    state.photo = state.photos[0] || null;                                        // legacy single-photo field
    count.textContent = state.photos.length + ' / ' + MAX_PHOTOS; countRow.hidden = !state.photos.length;
    thumbs.replaceChildren(...state.photos.map((f, i) => {
      const rm = h('button', { type: 'button', class: 'wz-thumb__rm', 'aria-label': 'حذف الصورة' }, '×');
      rm.addEventListener('click', () => { URL.revokeObjectURL(urlFor(f)); urlOf.delete(f); state.photos.splice(i, 1); msg.textContent = ''; render(); });
      return h('div', { class: 'wz-thumb' }, h('img', { src: urlFor(f), alt: f.name }), rm);
    }));
    const full = state.photos.length >= MAX_PHOTOS; drop.classList.toggle('is-full', full); file.disabled = full;
  }
  async function add(list) {
    const errs = []; drop.classList.add('is-busy'); msg.textContent = 'جارٍ تجهيز الصور…';
    for (const f of list) {
      if (!PHOTO_TYPES.includes(f.type)) { errs.push('نوع الصورة غير مسموح (PNG أو JPG أو WebP).'); continue; }
      const key = f.name + '|' + f.size + '|' + f.lastModified;
      if (state.photos.some(p => p.dkKey === key)) continue;                      // same photo picked twice
      if (state.photos.length >= MAX_PHOTOS) { errs.push(`الحد الأقصى ${MAX_PHOTOS} صور.`); break; }
      const g = await prepPhoto(f);
      if (g.size > MAX_BYTES) { errs.push('حجم الصورة أكبر من 5MB.'); continue; }
      g.dkKey = key; state.photos.push(g);
    }
    drop.classList.remove('is-busy'); msg.textContent = errs[0] || ''; render();
  }
  file.addEventListener('change', () => { const list = [...file.files]; file.value = ''; if (list.length) add(list); });
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('is-over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('is-over'); add([...(e.dataTransfer?.files || [])]); });
  render();
  return h('div', { class: 'wz-field' }, h('span', {}, 'صورة للزجاج أو السيارة (اختياري). سيصل رابطها لفريق المبيعات داخل رسالة واتساب . مع توضيح مواضع الحساس أو الكاميرا لدى الزجاج الأمامى ( شبلونة الزجاج ) '), drop, countRow, thumbs);
}

export function specsStep(box, state, cat) {
  const msg = h('p', { class: 'wz-note' }), posByCode = Object.fromEntries(cat.positions.map(p => [p.code, p]));
  const groups = cat.specs.map(s => {
    const cur = s.code === 'origin' ? state.origin : state.specs[s.code];
    const hint = s.applies_to?.length ? `ينطبق على: ${s.applies_to.map(c => posByCode[c] ? posLabel(posByCode[c]) : c).join('، ')}` : '';
    const opts = (Array.isArray(s.options) ? s.options : []).map(o => {
      const r = h('input', { type: 'radio', name: 'spec-' + s.code, value: o, checked: cur === o });
      r.addEventListener('change', () => { if (s.code === 'origin') state.origin = o; else state.specs[s.code] = o; });
      return h('label', { class: 'wz-radio' }, r, label(o)); });
    return h('fieldset', { class: 'wz-fs' }, h('legend', {}, specLabel(s)), hint ? h('small', { class: 'wz-note' }, hint) : null, h('div', { class: 'wz-opts' }, opts));
  });
  box.replaceChildren(h('h3', {}, 'المواصفات الفنية'), h('p', { class: 'wz-note' }, 'كل المواصفات اختيارية. إذا لم تكن متأكدًا اختر "غير متأكد".'),
    ...groups, photoPicker(state, msg), msg);
  return { validate: () => null };
}

// Top-view car diagram. Front of the car is at the top; "right/left" are the car's right/left as seen from above.
const ZONES = {
  front_windshield: { d: 'M66 100 L134 100 L126 66 L74 66 Z' }, rear_windshield: { d: 'M66 250 L134 250 L126 284 L74 284 Z' },
  panoramic_roof: { rect: [70, 108, 60, 100] },
  door_front_right: { rect: [136, 114, 16, 42] }, door_rear_right: { rect: [136, 160, 16, 42] }, quarter_front_right: { rect: [136, 96, 16, 14] }, quarter_rear_right: { rect: [136, 206, 16, 24] },
  door_front_left: { rect: [48, 114, 16, 42] }, door_rear_left: { rect: [48, 160, 16, 42] }, quarter_front_left: { rect: [48, 96, 16, 14] }, quarter_rear_left: { rect: [48, 206, 16, 24] },
};
const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

export function glassStep(box, state, cat) {
  const sel = state.positions, byId = new Map(cat.positions.map(p => [p.id, p]));
  const counter = h('strong', {}), list = h('div', { class: 'wz-poslist' }), note = h('textarea', { rows: 2, maxlength: 300, placeholder: 'صف الزجاج الخاص المطلوب', value: '' }, state.otherNote || '');
  const noteWrap = h('label', { class: 'wz-field' }, h('span', {}, 'وصف الزجاج الآخر / الخاص (اختياري)'), note);
  note.addEventListener('input', () => { state.otherNote = note.value; });
  const checks = new Map(), zones = new Map(); let confirmed = new Set();
  const unk = h('input', { type: 'checkbox', id: 'pos-unknown' });
  unk.addEventListener('change', () => { state.glassUnknown = unk.checked; if (unk.checked) sel.clear(); sync(); });
  const unkRow = h('label', { class: 'wz-pos', for: 'pos-unknown' }, unk, h('span', {}, 'لا أعلم / أحتاج مساعدة فريق المبيعات في تحديد الزجاج'));

  function sync() {
    counter.textContent = sel.size; unk.checked = !!state.glassUnknown;
    for (const [id, c] of checks) c.checked = sel.has(id);
    for (const [id, z] of zones) { z.classList.toggle('is-on', sel.has(id)); z.setAttribute('aria-checked', String(sel.has(id))); }
    noteWrap.hidden = ![...sel].some(id => byId.get(id)?.code === 'other');
  }
  const toggle = id => { sel.has(id) ? sel.delete(id) : sel.add(id); if (sel.size) state.glassUnknown = false; sync(); };

  for (const p of cat.positions) {
    const c = h('input', { type: 'checkbox', id: 'pos-' + p.id }); c.addEventListener('change', () => toggle(p.id)); checks.set(p.id, c);
    list.append(h('label', { class: 'wz-pos', for: 'pos-' + p.id }, c, h('span', {}, posLabel(p)), h('em', { class: 'wz-badge', 'data-pos': p.id, hidden: true }, 'توافق مؤكد')));
  }
  const svg = svgEl('svg', { viewBox: '0 0 200 330', class: 'wz-car', role: 'group', 'aria-label': 'مخطط زجاج السيارة (اختياري)' });
  svg.append(svgEl('rect', { x: 40, y: 10, width: 120, height: 310, rx: 52, class: 'car-body' }));
  for (const p of cat.positions) {
    const def = ZONES[p.code]; if (!def) continue;
    const z = svgEl('g', { class: 'zone', tabindex: 0, role: 'checkbox', 'aria-label': posLabel(p), 'aria-checked': 'false' });
    z.append(def.d ? svgEl('path', { d: def.d }) : svgEl('rect', { x: def.rect[0], y: def.rect[1], width: def.rect[2], height: def.rect[3], rx: 3 }));
    const t = svgEl('title'); t.textContent = posLabel(p); z.append(t);
    z.addEventListener('click', () => toggle(p.id)); z.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(p.id); } });
    zones.set(p.id, z); svg.append(z);
  }
  const all = h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => { cat.positions.forEach(p => sel.add(p.id)); state.glassUnknown = false; sync(); } }, 'تحديد الكل');
  const none = h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => { sel.clear(); sync(); } }, 'مسح التحديد');
  box.replaceChildren(h('h3', {}, 'اختر الزجاج المطلوب'),
    h('div', { class: 'wz-toolbar' }, all, none, h('span', {}, 'المحدد: ', counter)),
    h('div', { class: 'wz-glass' }, h('div', { class: 'wz-diagram', dir: 'ltr' }, svg), list), unkRow, noteWrap,
    h('p', { class: 'wz-note' }, 'ليس كل الأوضاع متوفرة في كل السيارات. سيؤكد فريق المبيعات التوافق والتوافر.'));
  sync();

  // Mark positions that have verified public fitment for the chosen generation (informational only; all positions stay selectable).
  const g = state.vehicle.generation;
  if (!state.vehicle.manual && g) supabase.from('product_fitments').select('glass_position_id').eq('generation_id', g.id).limit(500)
    .then(({ data }) => { confirmed = new Set((data || []).map(r => r.glass_position_id));
      box.querySelectorAll('.wz-badge').forEach(b => { b.hidden = !confirmed.has(b.dataset.pos); }); });

  return { validate: () => null };   // glass selection is optional ("لا أعلم" is valid)
}
