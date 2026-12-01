/* DR. KHALED – smart Arabic / English switch.  STANDALONE: add it as the FIRST module script in index.html (before menu.js / app.js).
   How it works (nothing is re-rendered, so the wizard keeps its state, the selected glass and the 3D view while you switch):
     - a language button is added to the header (shows "EN" while the page is Arabic, "عربي" while it is English);
     - Arabic texts / placeholders / aria-labels are swapped with English ones using the dictionary below, and swapped back when you return to Arabic;
     - content the wizard builds later (every new step) is translated automatically as it appears (MutationObserver);
     - glass-position names are read from Supabase (glass_positions.label_ar -> label_en), so they translate by themselves;
     - <html lang> and dir flip (rtl <-> ltr); the choice is remembered; ?lang=en / ?lang=ar in the link forces a language;
     - the order data and the WhatsApp message are NOT touched (they stay exactly as the sales team expects).
   Anything not in the dictionary stays Arabic and is listed by  DKI18n.missing()  in the console, so it can be added. */
const KEY = 'dk_lang';
const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
const DB_LABEL_TABLES = [['glass_positions', 'label_ar', 'label_en']];           // [table, arabic column, english column] – add more tables here (e.g. specs) to translate their DB labels too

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
const origText = new WeakMap(), missing = new Set();
let lang = 'ar', btn = null, translatedAny = false;

const skip = n => { const p = n && (n.nodeType === 1 ? n : n.parentNode); return !p || /^(SCRIPT|STYLE|TEXTAREA|NOSCRIPT)$/.test(p.nodeName) || !!(p.closest && p.closest('[data-i18n-skip]')); };
function doText(node) {
  const raw = node.nodeValue; if (!raw || !AR_RE.test(raw) || skip(node)) return;
  const out = translate(raw); if (out === null) { missing.add(norm(raw)); return; }
  origText.set(node, raw); translatedAny = true;
  node.nodeValue = raw.match(/^\s*/)[0] + out + raw.match(/\s*$/)[0];
}
function doAttrs(el) {
  if (!el.getAttribute || skip(el)) return;
  for (const a of ATTRS) {
    const val = el.getAttribute(a); if (!val || !AR_RE.test(val)) continue;
    const out = translate(val); if (out === null) { missing.add(norm(val)); continue; }
    el.setAttribute('data-i18n-ar-' + a, val); el.setAttribute(a, out); translatedAny = true;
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
  l = l === 'en' ? 'en' : 'ar'; const changed = l !== lang; lang = l;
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
    + '.dk-lang:hover{background:rgba(127,127,127,.2)}.dk-lang:focus-visible{outline:3px solid #3FB0BE;outline-offset:2px}'
    + '.dk-lang--float{position:fixed;top:.6rem;inset-inline-end:.6rem;z-index:50;background:#fff;color:#0F2A52;border-color:#0F2A52}';
  document.head.append(st);
  const header = document.querySelector('.site-header');
  if (header) header.insertBefore(btn, header.querySelector('.menu-btn') || null); else { btn.classList.add('dk-lang--float'); document.body.append(btn); }
  btn.addEventListener('click', () => setLang(lang === 'ar' ? 'en' : 'ar'));
}

addButton();
const q = new URLSearchParams(location.search).get('lang');
let saved = null; try { saved = localStorage.getItem(KEY); } catch (e) {}
setLang(q === 'en' || q === 'ar' ? q : saved === 'en' ? 'en' : 'ar', q === 'en' || q === 'ar');
observe();
loadDbLabels();

window.DKI18n = {
  get lang() { return lang; },
  set: setLang,
  t: s => (lang === 'en' && translate(s)) || s,                                  // translate one Arabic string from other scripts
  missing: () => [...missing],                                                   // Arabic strings seen on screen that still have no English
};
