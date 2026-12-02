/* DR. KHALED – smart Arabic / English switch (v2).  STANDALONE: keep it as the FIRST module script in index.html (before menu.js / app.js).
   Nothing is re-rendered, so the wizard keeps its state, the selected glass and the 3D view while you switch.
   Every Arabic text on the page (also what the wizard builds later, in any step) is translated through this chain, first hit wins:
     1. built-in dictionary below (exact, instant: key terms, labels)    2. glass_positions / DB_LABEL_TABLES labels from Supabase (optional)
     3. the browser's own cache of earlier translations (instant, offline)
     4. Chrome's on-device Translator (free, private, nothing leaves the phone)  5. TRANSLATE_ENDPOINT (your own server function, optional)
     6. MyMemory public translation API (works everywhere, no setup)
   New translations are applied as soon as they arrive and remembered on the device, so the next visit is instant.
   The order data and the WhatsApp message are NOT touched. Strings no engine could translate stay Arabic; DKI18n.missing() lists them. */
const KEY = 'dk_lang';
const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
const DB_LABEL_TABLES = [['glass_positions', 'label_ar', 'label_en']];           // [table, arabic column, english column] – optional extra source of exact names
const TRANSLATE_ENDPOINT = '';                                                   // optional: POST {texts:[...],source:'ar',target:'en'} -> {translations:[...]}  (e.g. a Supabase Edge Function)
const TRANSLATE_HEADERS = {};                                                    // e.g. { apikey: '<anon key>', Authorization: 'Bearer <anon key>' }
const CACHE_KEY = 'dk_i18n_cache_v1';           // 

/*<pure>*/
const AR_RE = /[\u0600-\u06FF]/;
const norm = s => String(s).replace(/\s+/g, ' ').trim();
const RAW = {
  // index.html
  'DR. KHALED – زجاج السيارات': 'DR. KHALED – Car Glass',
  'DR. KHALED – متخصصون في زجاج السيارات وخدمات الاستبدال. اطلب الزجاج المناسب لسيارتك بسهولة.': 'DR. KHALED – specialists in car glass and replacement services. Order the right glass for your car easily.',
  'DR. KHALED - الصفحة الرئيسية': 'DR. KHALED - Home', 'القائمة الرئيسية': 'Main menu', 'القائمة': 'Menu',
  'الخدمات': 'Services', 'كيف تعمل': 'How it works', 'لماذا نحن': 'Why us', 'الماركات': 'Brands', 'تواصل': 'Contact',
  'أهلاً بيك في DR. KHALED': 'Welcome to DR. KHALED', 'متخصصون في زجاج السيارات وخدمات الاستبدال.': 'Specialists in car glass and replacement services.',
  'ابدأ طلبك الآن': 'Start your order now', 'ابحث عن زجاج سيارتك': "Find your car's glass", 'خدمات استبدال الزجاج': 'Glass replacement services',
  'تُدار من لوحة التحكم.': 'Managed from the admin panel.', 'كيف تعمل الخدمة': 'How the service works',
  'اختر سيارتك': 'Choose your car', 'حدّد الزجاج المطلوب': 'Select the glass you need', 'اختر الفرع أو الخدمة المتنقلة': 'Choose a branch or the mobile service', 'أرسل طلبك على واتساب': 'Send your order on WhatsApp',
  'لماذا DR. KHALED': 'Why DR. KHALED', 'ماركات السيارات': 'Car brands', 'تُحمَّل من قاعدة البيانات.': 'Loaded from the database.',
  'تواصل معنا': 'Contact us', 'بيانات التواصل من الإعدادات.': 'Contact details come from the settings.', 'سياسة الخصوصية': 'Privacy policy',
  'يلزم تفعيل JavaScript لاستخدام الموقع.': 'JavaScript must be enabled to use this site.',
  // technical specifications step
  'المواصفات الفنية': 'Technical specifications', 'كل المواصفات اختيارية. إذا لم تكن متأكدًا اختر "غير متأكد".': 'All specifications are optional. If you are not sure, choose "Not sure".',
  'نعم': 'Yes', 'لا': 'No', 'غير متأكد': 'Not sure', 'مصري': 'Egyptian', 'مستورد': 'Imported', 'لا يوجد تفضيل': 'No preference',
  'صورة للزجاج أو السيارة (اختياري). سيصل رابطها لفريق المبيعات داخل رسالة واتساب . مع توضيح مواضع الحساس أو الكاميرا لدى الزجاج الأمامى ( شبلونة الزجاج )':
    'A photo of the glass or the car (optional). Its link will reach the sales team inside the WhatsApp message. Please show where the sensor or camera sits on the windshield (the glass bracket area).',
  'نوع الصورة غير مسموح (PNG أو JPG أو WebP).': 'Image type not allowed (PNG, JPG or WebP).', 'حجم الصورة أكبر من 5MB.': 'The image is larger than 5MB.',
  // glass selection step
  'اختر الزجاج المطلوب': 'Select the glass you need', 'تحديد الكل': 'Select all', 'مسح التحديد': 'Clear selection', 'المحدد:': 'Selected:',
  'مخطط زجاج السيارة (اختياري)': 'Car glass diagram (optional)', 'صف الزجاج الخاص المطلوب': 'Describe the special glass you need', 'وصف الزجاج الآخر / الخاص (اختياري)': 'Other / special glass description (optional)',
  'لا أعلم / أحتاج مساعدة فريق المبيعات في تحديد الزجاج': "I don't know / I need the sales team's help choosing the glass", 'توافق مؤكد': 'Confirmed fit',
  'ليس كل الأوضاع متوفرة في كل السيارات. سيؤكد فريق المبيعات التوافق والتوافر.': 'Not every position is available for every car. The sales team will confirm fit and availability.',
  // common wizard words (exact, so the key terms never depend on machine translation)
  'التالي': 'Next', 'السابق': 'Back', 'رجوع': 'Back', 'متابعة': 'Continue', 'إرسال': 'Send', 'إرسال الطلب': 'Send order', 'بحث': 'Search', 'ابحث': 'Search',
  'الماركة': 'Brand', 'الموديل': 'Model', 'سنة الصنع': 'Year', 'الاسم': 'Name', 'رقم الهاتف': 'Phone number', 'رقم الموبايل': 'Mobile number', 'العنوان': 'Address',
  'الفرع': 'Branch', 'الفروع': 'Branches', 'الخدمة المتنقلة': 'Mobile service', 'خدمة متنقلة': 'Mobile service', 'ملخص الطلب': 'Order summary',
  'تأكيد': 'Confirm', 'إلغاء': 'Cancel', 'تعديل': 'Edit', 'حفظ': 'Save', 'إغلاق': 'Close', 'ابدأ من جديد': 'Start over', 'ملاحظات': 'Notes',
  'اختياري': 'Optional', 'مطلوب': 'Required', 'واتساب': 'WhatsApp', 'اتصل بنا': 'Call us', 'جارٍ التحميل…': 'Loading…', 'جاري التحميل...': 'Loading...', 'حدث خطأ': 'Something went wrong', 'أعد المحاولة': 'Try again',
  // photo picker
  'اضغط لإضافة صور': 'Tap to add photos', 'يمكنك اختيار أكثر من صورة (حتى 5 صور) بصيغة PNG أو JPG أو WebP': 'You can pick more than one photo (up to 5) in PNG, JPG or WebP format',
  'الصور المختارة:': 'Selected photos:', 'حذف الصورة': 'Remove photo', 'الحد الأقصى 5 صور.': 'Maximum 5 photos.', 'جارٍ تجهيز الصور…': 'Preparing the photos…',
  'صور للزجاج أو السيارة (اختياري، حتى 5 صور). ستصل روابطها لفريق المبيعات داخل رسالة واتساب': 'Photos of the glass or the car (optional, up to 5). Their links will reach the sales team inside the WhatsApp message',
  'يمكنك إضافة الصور دفعة واحدة أو واحدة تلو الأخرى • PNG أو JPG أو WebP • حتى 5MB للصورة': 'Add the photos all at once or one by one • PNG, JPG or WebP • up to 5MB each',
  // 3D viewer
  'أمام': 'Front', 'يمين': 'Right', 'خلف': 'Rear', 'يسار': 'Left', 'من فوق': 'Top',
  'اسحب للتدوير • قرّب بإصبعين أو بعجلة الماوس • اضغط على الزجاج أو النقطة الزرقاء': 'Drag to rotate • Pinch or use the mouse wheel to zoom • Tap a glass pane or the blue dot',
  'سيارة ثلاثية الأبعاد. اضغط على الزجاج لتحديده، أو استخدم القائمة بالأسفل': '3D car. Tap the glass to select it, or use the list below',
  'تقريب': 'Zoom in', 'تبعيد': 'Zoom out', 'إعادة ضبط العرض': 'Reset view',
};
const DICT = new Map(Object.entries(RAW).map(([k, v]) => [norm(k), v]));
const PREFIXES = [['جارٍ تحميل موديل السيارة…', 'Loading the car model…'], ['تم إلغاء تحديد', 'Deselected'], ['تم تحديد', 'Selected'], ['تم اختيار:', 'Selected:'], ['ينطبق على:', 'Applies to:']]
  .map(([a, e]) => [norm(a), e]);
function translate(str) {                                                        // -> English string, or null when unknown
  const n = norm(str); if (DICT.has(n)) return DICT.get(n);
  for (const [p, e] of PREFIXES) if (n.startsWith(p)) {
    const rest = n.slice(p.length).trim().split('،').map(x => { x = x.trim(); return DICT.has(x) ? DICT.get(x) : x; }).join(', ');
    return (e + ' ' + rest).trim();
  }
  return null;
}
/*</pure>*/

const html = document.documentElement;
const TITLE_AR = document.title, DESC_EL = document.querySelector('meta[name="description"]'), DESC_AR = DESC_EL ? DESC_EL.content : '';
const origText = new WeakMap(), missing = new Set(), failed = new Set();
let lang = 'ar', btn = null, translatedAny = false;

/* ---- device cache of machine translations ---- */
const cache = new Map();
try { for (const [k, v] of JSON.parse(localStorage.getItem(CACHE_KEY) || '[]')) cache.set(k, v); } catch (e) {}
let saveT = 0;
const saveCache = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(CACHE_KEY, JSON.stringify([...cache].slice(-1500))); } catch (e) {} }, 1500); };

/* ---- translation engines ---- */
let od = null, odTried = false, odPromise = null, mmDead = false;
function startOD(gesture) {                                                      // Chrome's on-device Translator (needs a tap the first time the model has to be downloaded)
  if (od) return Promise.resolve(od);
  if (!('Translator' in self) || (odTried && !gesture)) return Promise.resolve(null);
  odTried = true;
  return (odPromise = (async () => {
    try {
      const o = { sourceLanguage: 'ar', targetLanguage: 'en' }, av = await self.Translator.availability(o);
      if (av === 'unavailable' || (av !== 'available' && !gesture)) return null;
      return (od = await self.Translator.create(o));
    } catch (e) { return null; }
  })());
}
const decodeEntities = t => { const d = document.createElement('textarea'); d.innerHTML = t; return d.value; };
function chunkText(t, max = 450) {
  if (t.length <= max) return [t];
  const parts = t.split(/(?<=[.!؟?۔\n])\s+/), out = []; let cur = '';
  for (const p of parts) { if ((cur + ' ' + p).trim().length > max && cur) { out.push(cur); cur = p; } else cur = (cur + ' ' + p).trim(); }
  if (cur) out.push(cur); return out.flatMap(c => c.length > max ? c.match(new RegExp('.{1,' + max + '}', 'g')) : [c]);
}
async function myMemory(text) {
  const outs = [];
  for (const c of chunkText(text)) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch('https://api.mymemory.translated.net/get?q=' + encodeURIComponent(c) + '&langpair=ar|en', { signal: ctl.signal });
      if (!r.ok) { if (r.status === 429) mmDead = true; throw new Error('mymemory ' + r.status); }
      const j = await r.json(), t = j && j.responseData && j.responseData.translatedText;
      if (!t || /MYMEMORY WARNING|PLEASE SELECT TWO DISTINCT LANGUAGES|INVALID/i.test(t) || (j.responseStatus && Number(j.responseStatus) !== 200)) { mmDead = true; throw new Error('mymemory quota'); }
      outs.push(decodeEntities(t));
    } finally { clearTimeout(tm); }
  }
  return outs.join(' ');
}
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length).fill(null); let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch (e) { out[k] = null; } } }));
  return out;
}
async function engineTranslate(texts) {                                          // -> array aligned with texts (null = could not translate)
  const out = new Array(texts.length).fill(null), todo = () => out.map((o, i) => (o ? -1 : i)).filter(i => i >= 0);
  const fill = (idx, res) => idx.forEach((i, j) => { if (res[j] && !AR_RE.test(res[j])) out[i] = res[j]; });
  const dev = await Promise.race([od || odPromise || startOD(false), new Promise(r => setTimeout(() => r(null), 1500))]);
  if (dev) { const idx = todo(); fill(idx, await mapLimit(idx, 1, i => dev.translate(texts[i]))); }
  if (TRANSLATE_ENDPOINT && todo().length) {
    const idx = todo();
    try {
      const r = await fetch(TRANSLATE_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json', ...TRANSLATE_HEADERS }, body: JSON.stringify({ texts: idx.map(i => texts[i]), source: 'ar', target: 'en' }) });
      const j = await r.json(); if (Array.isArray(j.translations) && j.translations.length === idx.length) fill(idx, j.translations);
    } catch (e) {}
  }
  if (!mmDead && todo().length) { const idx = todo(); fill(idx, await mapLimit(idx, 4, i => (mmDead ? null : myMemory(texts[i])))); }
  return out;
}
const tidy = (src, out) => { out = out.trim(); out = out.charAt(0).toUpperCase() + out.slice(1); return /[.!؟?…:]$/.test(src.trim()) ? out : out.replace(/\.$/, ''); };

/* ---- applying translations to the page ---- */
const skip = n => { const p = n && (n.nodeType === 1 ? n : n.parentNode); return !p || /^(SCRIPT|STYLE|TEXTAREA|NOSCRIPT)$/.test(p.nodeName) || !!(p.closest && p.closest('[data-i18n-skip]')); };
const waiting = new Map(), inflight = new Set(); let flushTimer = 0, busy = 0;
function resolveNow(raw) {                                                       // dictionary -> device cache; null when an engine is needed
  const n = norm(raw); let out = translate(raw);
  if (out !== null && AR_RE.test(out)) out = null;
  return out !== null ? out : (cache.get(n) || null);
}
function applyText(node, raw, out) { origText.set(node, raw); translatedAny = true; node.nodeValue = raw.match(/^\s*/)[0] + out + raw.match(/\s*$/)[0]; }
function applyAttr(el, a, val, out) { el.setAttribute('data-i18n-ar-' + a, val); el.setAttribute(a, out); translatedAny = true; }
function want(n, target) {
  if (failed.has(n) || n.length > 3000) { missing.add(n); return; }
  const a = waiting.get(n); if (a) a.push(target); else waiting.set(n, [target]);
  clearTimeout(flushTimer); flushTimer = setTimeout(flush, 60); updateBusy();
}
function deliver(n, out) {
  cache.set(n, out); saveCache(); missing.delete(n);
  const ts = waiting.get(n) || []; waiting.delete(n);
  if (lang !== 'en') return;
  mo.disconnect();
  try {
    for (const t of ts) {
      if (t.node) { const raw = t.node.nodeValue; if (raw && norm(raw) === n) applyText(t.node, raw, out); }
      else { const val = t.el.getAttribute(t.attr); if (val && norm(val) === n) applyAttr(t.el, t.attr, val, out); }
    }
  } finally { observe(); }
}
async function flush() {
  const keys = [...waiting.keys()].filter(k => !inflight.has(k)); if (!keys.length) return;
  keys.forEach(k => inflight.add(k)); busy++; updateBusy();
  try {
    const outs = await engineTranslate(keys);
    keys.forEach((k, i) => { inflight.delete(k); if (outs[i]) deliver(k, tidy(k, outs[i])); else { failed.add(k); missing.add(k); waiting.delete(k); } });
  } catch (e) { keys.forEach(k => { inflight.delete(k); failed.add(k); missing.add(k); waiting.delete(k); }); }
  finally { busy--; updateBusy(); if (waiting.size) { clearTimeout(flushTimer); flushTimer = setTimeout(flush, 60); } }
}
function updateBusy() { if (btn) btn.classList.toggle('is-busy', busy > 0 || waiting.size > 0); }

function doText(node) {
  const raw = node.nodeValue; if (!raw || !AR_RE.test(raw) || skip(node)) return;
  const out = resolveNow(raw); if (out !== null) return applyText(node, raw, out);
  want(norm(raw), { node });
}
function doAttrs(el) {
  if (!el.getAttribute || skip(el)) return;
  for (const a of ATTRS) {
    const val = el.getAttribute(a); if (!val || !AR_RE.test(val)) continue;
    const out = resolveNow(val); if (out !== null) applyAttr(el, a, val, out); else want(norm(val), { el, attr: a });
  }
}
const ATTR_SEL = ATTRS.map(a => '[' + a + ']').join(',');
function walk(root) {
  if (root.nodeType === 3) return doText(root);
  if (root.nodeType !== 1 && root.nodeType !== 11) return;
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = []; while (tw.nextNode()) nodes.push(tw.currentNode);
  nodes.forEach(doText);
  if (root.nodeType === 1) doAttrs(root);
  root.querySelectorAll(ATTR_SEL).forEach(doAttrs);
}
function restoreAll() {
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), nodes = []; while (tw.nextNode()) nodes.push(tw.currentNode);
  for (const n of nodes) if (origText.has(n)) { n.nodeValue = origText.get(n); origText.delete(n); }
  const sel = ATTRS.map(a => '[data-i18n-ar-' + a + ']').join(',');
  document.querySelectorAll(sel).forEach(el => { for (const a of ATTRS) { const k = 'data-i18n-ar-' + a; if (el.hasAttribute(k)) { el.setAttribute(a, el.getAttribute(k)); el.removeAttribute(k); } } });
}

/* content created later by the wizard (new steps, tooltips, live messages) is translated the moment it appears */
const mo = new MutationObserver(recs => {
  if (lang !== 'en') return;
  mo.disconnect();
  try {
    for (const r of recs) {
      if (r.type === 'childList') r.addedNodes.forEach(walk);
      else if (r.type === 'characterData') doText(r.target);
      else if (r.type === 'attributes') doAttrs(r.target);
    }
  } finally { observe(); }
});
const observe = () => mo.observe(html, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });

function updateButton() {
  if (!btn) return;
  btn.textContent = lang === 'ar' ? 'EN' : 'عربي';
  btn.setAttribute('aria-label', lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية');
  btn.setAttribute('lang', lang === 'ar' ? 'en' : 'ar');
}
function setMeta() {
  document.title = lang === 'en' ? (translate(TITLE_AR) || TITLE_AR) : TITLE_AR;
  if (DESC_EL) DESC_EL.content = lang === 'en' ? (translate(DESC_AR) || DESC_AR) : DESC_AR;
}
function setLang(l, persist = true) {
  l = l === 'en' ? 'en' : 'ar'; const changed = l !== lang; lang = l; if (l === 'en') failed.clear();
  html.lang = l; html.dir = l === 'ar' ? 'rtl' : 'ltr';
  mo.disconnect();
  try { if (l === 'en') walk(document.body); else if (translatedAny) restoreAll(); setMeta(); }
  finally { observe(); }
  updateButton();
  if (persist) { try { localStorage.setItem(KEY, l); } catch (e) {} }
  if (changed) window.dispatchEvent(new CustomEvent('dk:lang', { detail: { lang: l } }));
}

/* glass position names (and any table listed in DB_LABEL_TABLES) come from the database: learn Arabic -> English from there */
async function loadDbLabels() {
  let added = 0;
  try {
    const { supabase } = await import('./supabase.js');
    for (const [table, ar, en] of DB_LABEL_TABLES) {
      const { data, error } = await supabase.from(table).select(ar + ',' + en);
      if (error || !data) continue;
      for (const r of data) if (r[ar] && r[en]) { DICT.set(norm(r[ar]), String(r[en])); added++; }
    }
  } catch (e) { /* the switch keeps working with the built-in dictionary */ }
  if (added && lang === 'en') { mo.disconnect(); try { walk(document.body); } finally { observe(); } }
}

function addButton() {
  btn = document.createElement('button'); btn.type = 'button'; btn.className = 'dk-lang'; btn.setAttribute('data-i18n-skip', '');
  const st = document.createElement('style');
  st.textContent = '.dk-lang{flex:none;min-height:36px;min-width:50px;padding:.2rem .85rem;margin-inline:.5rem;border:1px solid currentColor;border-radius:999px;background:transparent;color:inherit;font:inherit;font-size:.9rem;font-weight:700;line-height:1;cursor:pointer;transition:background .15s}'
    + '.dk-lang.is-busy{animation:dkpulse 1s ease-in-out infinite}@keyframes dkpulse{50%{opacity:.45}}'
    + '.dk-lang:hover{background:rgba(127,127,127,.2)}.dk-lang:focus-visible{outline:3px solid #3FB0BE;outline-offset:2px}'
    + '.dk-lang--float{position:fixed;top:.6rem;inset-inline-end:.6rem;z-index:50;background:#fff;color:#0F2A52;border-color:#0F2A52}';
  document.head.append(st);
  const header = document.querySelector('.site-header');
  if (header) header.insertBefore(btn, header.querySelector('.menu-btn') || null); else { btn.classList.add('dk-lang--float'); document.body.append(btn); }
  btn.addEventListener('click', () => { if (lang === 'ar') startOD(true); setLang(lang === 'ar' ? 'en' : 'ar'); });   // the tap lets Chrome download its on-device model if needed
}

addButton();
const q = new URLSearchParams(location.search).get('lang');
let saved = null; try { saved = localStorage.getItem(KEY); } catch (e) {}
setLang(q === 'en' || q === 'ar' ? q : saved === 'en' ? 'en' : 'ar', q === 'en' || q === 'ar');
observe();
if (lang === 'en') startOD(false);
loadDbLabels();

window.DKI18n = {
  get lang() { return lang; },
  set: setLang,
  t: s => (lang === 'en' && translate(s)) || s,                                  // translate one Arabic string from other scripts
  missing: () => [...missing],                                                   // Arabic strings that no engine could translate
  clearCache() { cache.clear(); try { localStorage.removeItem(CACHE_KEY); } catch (e) {} },
  status: () => ({ onDevice: !!od, myMemoryBlocked: mmDead, cached: cache.size, waiting: waiting.size, missing: missing.size }),
};
