// نظام شكاوى المستفيدين (نسخة Supabase)
// 1) الثوابت  2) دوال مساعدة  3) المهل  4) الصلاحيات  5) الاتصال بقاعدة البيانات
// 6) تسجيل الدخول  7) الشاشات  8) الأحداث
//
// قواعد العمل والصلاحيات تُنفذ داخل قاعدة البيانات (schema.sql).
// هذا الملف يعرض الشاشات ويرسل الطلبات فقط.


// ========== 1) الثوابت ==========

const ROLES = {
  ben: 'مستفيد',
  dist: 'موزّع الشكاوى',
  res: 'باحث',
  dept: 'إدارة داخلية',
  prov: 'مقدم خدمة',
  com: 'عضو اللجنة',
  admin: 'مدير النظام'
};

// قائمة دخول الموظفين. الأسماء نفسها محفوظة في جدول users
const DEMO_USERS = [
  { id: 'd1', role: 'dist', name: 'سعد الحربي', about: 'يفرز الشكاوى ويحيلها' },
  { id: 'r1', role: 'res', name: 'ريم القحطاني', about: 'تدرس شكاوى الفوترة' },
  { id: 'r2', role: 'res', name: 'فهد الشمري', about: 'يدرس شكاوى الشبكة والألياف' },
  { id: 'r3', role: 'res', name: 'هند الزهراني', about: 'تدرس التصعيد والخدمات' },
  { id: 'i1', role: 'dept', name: 'الإدارة القانونية', about: 'ترد على طلبات الإيضاح' },
  { id: 'p1', role: 'prov', name: 'الاتصالات السعودية (stc)', about: 'يرد وينفذ القرار' },
  { id: 'p2', role: 'prov', name: 'موبايلي (Mobily)', about: 'يرد وينفذ القرار' },
  { id: 'c1', role: 'com', name: 'د. خالد المطيري', about: 'يصدر القرار النهائي' },
  { id: 'a1', role: 'admin', name: 'منى الدوسري', about: 'تتابع المؤشرات والمهل' }
];

const TEAMS = {
  billing: 'فريق الفوترة',
  network: 'فريق جودة الشبكة',
  service: 'فريق خدمات المشتركين'
};

// rule يحدد شروط النوع وحقوله
const CATEGORIES = {
  esc: {
    name: 'تصعيد شكاوى الاتصالات', team: 'service', rule: 'escalation',
    about: 'لتصعيد شكوى أغلقها مقدم الخدمة دون معالجة، أو مضت عليها 5 أيام عمل دون حل.'
  },
  noticket: {
    name: 'بلاغ عدم فتح تذكرة شكوى', team: 'service', rule: 'noTicket',
    about: 'لإشعار الهيئة بعدم تجاوب مقدم الخدمة في فتح تذكرة شكوى عبر إحدى قنواته.'
  },
  fiber: {
    name: 'تصعيد شكاوى عدم إيصال الألياف الضوئية', team: 'network', rule: 'fiber',
    about: 'للشكوى من تأخر مقدم الخدمة في إيصال الألياف الضوئية إلى موقعك.'
  },
  bill: { name: 'فاتورة أو رسوم', team: 'billing', rule: 'normal', about: '' },
  contract: { name: 'عقد أو إلغاء خدمة', team: 'billing', rule: 'normal', about: '' },
  speed: { name: 'ضعف أو انقطاع الشبكة', team: 'network', rule: 'normal', about: '' },
  port: { name: 'نقل رقم أو تفعيل', team: 'service', rule: 'normal', about: '' }
};

const ESCALATION_REASONS = {
  closed: 'أُغلقت دون معالجة',
  late: 'مضت 5 أيام عمل دون حل'
};

const CHANNELS = {
  app: 'التطبيق',
  call: 'مركز الاتصال',
  branch: 'الفرع',
  web: 'الموقع الإلكتروني'
};

const STATES = {
  NEW: 'جديدة',
  RETURNED: 'بانتظار المستفيد',
  STUDY: 'قيد الدراسة',
  COMMITTEE: 'لدى اللجنة',
  EXEC: 'قيد التنفيذ',
  VERIFY: 'بانتظار التحقق',
  CLOSED: 'مغلقة',
  REJECTED: 'غير مقبولة',
  WITHDRAWN: 'مسحوبة'
};

const ENDED_STATES = ['CLOSED', 'REJECTED', 'WITHDRAWN'];

const DECISIONS = {
  uphold: 'قبول الشكوى وإلزام مقدم الخدمة',
  dismiss: 'حفظ الشكوى'
};

// لكل إجراء: من ينفذه وفي أي حالة.
// نستخدمها لإظهار الأزرار المناسبة، وقاعدة البيانات تفحص الصلاحية مرة ثانية قبل التنفيذ
const ACTIONS = {
  complete: { roles: ['ben'], states: ['RETURNED'] },
  withdraw: { roles: ['ben'], states: ['NEW', 'RETURNED', 'STUDY'] },
  assign: { roles: ['dist'], states: ['NEW'] },
  sendBack: { roles: ['dist'], states: ['NEW'] },
  reject: { roles: ['dist'], states: ['NEW'] },
  ask: { roles: ['res'], states: ['STUDY'] },
  recommend: { roles: ['res'], states: ['STUDY'] },
  reply: { roles: ['prov', 'dept'], states: ['STUDY'] },
  decide: { roles: ['com'], states: ['COMMITTEE'] },
  execute: { roles: ['prov'], states: ['EXEC'] },
  close: { roles: ['res'], states: ['VERIFY'] },
  redo: { roles: ['res'], states: ['VERIFY'] }
};

const ONE_DAY = 24 * 60 * 60 * 1000;
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const PAGE_KEY = 'ccs-page';


// ========== المتغيرات الرئيسية ==========

let server = null;              // الاتصال بـSupabase
let db = null;                  // البيانات المسموح للمستخدم برؤيتها
let isBusy = false;             // يوجد طلب لم ينته
let currentUser = null;         // المستخدم الحالي
let currentPage = 'home';       // الشاشة الحالية
let currentNumber = null;       // رقم الشكوى المفتوحة
let login = null;               // بيانات محاولة الدخول


// ========== 2) دوال مساعدة ==========

// خطأ نعرض رسالته للمستخدم
class RuleError extends Error {}

function stop(message) {
  throw new RuleError(message);
}

// يتأكد أن النص مكتوب وطوله كافٍ
function requireText(value, minLength, message) {
  const text = String(value || '').trim();
  if (text.length < minLength) {
    stop(message);
  }
  return text;
}

// يحول ١٢٣ إلى 123
function toEnglishDigits(value) {
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  const persian = '۰۱۲۳۴۵۶۷۸۹';
  let result = '';
  for (const char of String(value || '')) {
    if (arabic.includes(char)) {
      result += arabic.indexOf(char);
    } else if (persian.includes(char)) {
      result += persian.indexOf(char);
    } else {
      result += char;
    }
  }
  return result.trim();
}

// يمنع تنفيذ أي HTML يكتبه المستخدم
function escapeHtml(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getElement(id) {
  return document.getElementById(id);
}

function findUser(id) {
  const users = db ? db.users : DEMO_USERS;
  return users.find(user => user.id === id);
}

function findComplaint(number) {
  return db.items.find(complaint => complaint.no === number);
}

function isEnded(complaint) {
  return ENDED_STATES.includes(complaint.state);
}

// طلبات الإيضاح التي لم يُرد عليها
function getOpenRequests(complaint) {
  return complaint.requests.filter(request => !request.answer);
}


// ========== 3) الوقت والمهل ==========

// وقت قاعدة البيانات، ويشمل الأيام المضافة من زر التجربة
function getNow() {
  return db.now;
}

// الجمعة 5 والسبت 6
function isWorkDay(date) {
  return date.getDay() !== 5 && date.getDay() !== 6;
}

// عدد أيام العمل بعد يوم البداية حتى يوم النهاية
function countWorkDays(startTime, endTime) {
  const date = new Date(startTime);
  const end = new Date(endTime);
  date.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);
  let count = 0;
  while (date < end) {
    date.setDate(date.getDate() + 1);
    if (isWorkDay(date)) {
      count++;
    }
  }
  return count;
}

// موجب: أيام باقية، سالب: أيام تأخير
function getDaysLeft(dueTime) {
  if (dueTime >= getNow()) {
    return countWorkDays(getNow(), dueTime);
  }
  return -countWorkDays(dueTime, getNow());
}

function isLate(dueTime) {
  return Boolean(dueTime) && getDaysLeft(dueTime) < 0;
}

function formatDate(time) {
  const options = { day: 'numeric', month: 'long', year: 'numeric' };
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', options).format(time);
}

// صيغة العدد الصحيحة بالعربي
function daysText(days, isLateText = false) {
  if (days === 1) return 'يوم عمل';
  if (days === 2) return isLateText ? 'يومي عمل' : 'يوما عمل';
  if (days <= 10) return days + ' أيام عمل';
  return days + ' يوم عمل';
}

function deadlineText(dueTime) {
  const days = getDaysLeft(dueTime);
  if (days < 0) return `<span class="late">متأخرة ${daysText(-days, true)}</span>`;
  if (days === 0) return 'تنتهي المهلة اليوم';
  return 'باقي ' + daysText(days);
}


// ========== 4) الصلاحيات ==========

// يفحص الدور ثم الحالة. الشكاوى التي لا تخص المستخدم لا تصل للمتصفح أصلًا
function canDo(user, actionName, complaint) {
  const action = ACTIONS[actionName];
  if (!action.roles.includes(user.role)) return false;
  if (!action.states.includes(complaint.state)) return false;

  if (actionName === 'reply') {
    return getOpenRequests(complaint).some(request => request.to === user.id);
  }
  return true;
}


// ========== 5) الاتصال بقاعدة البيانات ==========

// العنوان والمفتاح من config.js
function connect() {
  if (!window.supabase) {
    stop('تعذر تحميل مكتبة Supabase. تأكد من الإنترنت.');
  }
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    stop('أكمل رابط المشروع والمفتاح في ملف config.js.');
  }
  // sessionStorage: كل تبويب له جلسة مستقلة، فيمكن فتح دورين معًا
  server = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { storage: window.sessionStorage, detectSessionInUrl: false }
  });
}

// يستدعي دالة داخل قاعدة البيانات
async function callServer(functionName, values = {}) {
  const { data, error } = await server.rpc(functionName, values);
  if (error) {
    if (error.code === 'P0001') {
      stop(error.message); // رسالة من قواعد النظام
    }
    console.error(functionName, error);
    stop('تعذر الاتصال بقاعدة البيانات. تأكد من الإنترنت وحاول مرة أخرى.');
  }
  return data;
}

async function hasSession() {
  const { data } = await server.auth.getSession();
  return Boolean(data.session);
}

// جلسة مؤقتة من Supabase، وبعدها نربطها بالمستخدم
async function openSession() {
  if (await hasSession()) {
    return;
  }
  const { error } = await server.auth.signInAnonymously();
  if (error) {
    console.error('signInAnonymously', error);
    stop('تعذر فتح جلسة مع قاعدة البيانات. حاول مرة أخرى بعد قليل.');
  }
}

// يجلب أحدث البيانات التي تسمح بها الصلاحيات
async function loadData() {
  db = await hasSession() ? await callServer('get_data') : null;
  currentUser = db ? findUser(db.me) : null;
}

// يحفظ الشاشة المفتوحة، ليرجع لها المستخدم بعد تحديث الصفحة
function savePage() {
  try {
    sessionStorage.setItem(PAGE_KEY, JSON.stringify({ page: currentPage, number: currentNumber }));
  } catch (error) {
    console.warn('تعذر حفظ الشاشة', error);
  }
}

function loadPage() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(PAGE_KEY));
    if (saved) {
      currentPage = saved.page;
      currentNumber = saved.number;
    }
  } catch (error) {
    console.warn('تعذر قراءة الشاشة', error);
  }
}


// ========== 6) تسجيل الدخول (محاكاة) ==========

const LOGIN_METHODS = {
  nid: { name: 'الهوية الرقمية', about: 'للمواطن والمقيم' },
  sms: { name: 'رمز إلى الجوال', about: 'للمواطن والمقيم والزائر' },
  mail: { name: 'رمز إلى البريد الإلكتروني', about: 'للمواطن والمقيم والزائر' }
};

function randomNumber(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

// بصمة بدل إرسال رقم الهوية أو الجوال نفسه
function makeLoginKey(text) {
  let hash = 5381;
  for (const char of text) {
    hash = ((hash * 33) ^ char.charCodeAt(0)) >>> 0;
  }
  return 'k' + hash.toString(36);
}

// الخطوة 1: التحقق من صيغة البيانات
function startLogin(form) {
  let contact = toEnglishDigits(form.to);
  let kind = form.kind;
  let name = 'مستفيد';

  if (login.method !== 'nid') {
    name = requireText(form.name, 2, 'اكتب الاسم.');
  }

  if (login.method === 'nid') {
    if (!/^[12]\d{9}$/.test(contact)) {
      stop('اكتب 10 أرقام تبدأ بـ1 أو 2.');
    }
    kind = contact.startsWith('1') ? 'مواطن' : 'مقيم';
  }

  if (login.method === 'sms') {
    contact = contact.replace(/[\s-]/g, '').replace(/^(\+|00)966/, '0');
    if (!/^05\d{8}$/.test(contact)) {
      stop('اكتب رقم جوال من 10 أرقام يبدأ بـ05.');
    }
  }

  if (login.method === 'mail') {
    contact = contact.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contact)) {
      stop('اكتب بريدًا بصيغة صحيحة، مثل name@example.com.');
    }
  }

  login.name = name;
  login.kind = kind;
  login.key = makeLoginKey(login.method + contact);
  login.contact = login.method === 'nid' ? '' : contact;
  login.tries = 0;
  createLoginCode();
}

// الخطوة 2: إنشاء الرمز
function createLoginCode() {
  if (login.method === 'nid') {
    // ثلاثة أرقام مختلفة، أحدها الصحيح
    const choices = [];
    while (choices.length < 3) {
      const number = String(randomNumber(10, 99));
      if (!choices.includes(number)) {
        choices.push(number);
      }
    }
    login.choices = choices;
    login.code = choices[randomNumber(0, 2)];
  } else {
    login.code = String(randomNumber(1000, 9999));
  }
}

// الخطوة 3: مقارنة الرمز
async function checkLoginCode(typedCode) {
  if (toEnglishDigits(typedCode) === login.code) {
    await finishLogin();
    return;
  }
  login.tries++;
  if (login.tries >= 3) {
    login.tries = 0;
    createLoginCode();
    getElement('code').textContent = login.code;
    stop('ثلاث محاولات خاطئة. أُرسل رمز جديد.');
  }
  stop('الرمز غير صحيح. حاول مرة أخرى.');
}

// الخطوة 4: فتح الحساب أو إنشاؤه
async function finishLogin() {
  await openSession();
  await callServer('enter_beneficiary', { p_key: login.key, p_name: login.name, p_kind: login.kind });
  await openPage('home');
}

async function enterAsStaff(id) {
  await openSession();
  await callServer('enter_staff', { p_id: id });
  await openPage('home');
}

async function logout() {
  await callServer('leave');
  currentUser = null;
  currentPage = 'home';
  currentNumber = null;
  db = null;
  login = null;
  showScreen();
}


// ========== 7) الشاشات ==========

// --- أجزاء مشتركة ---

// حقل مع عنوانه وملاحظته
function fieldHtml(id, label, inputHtml, hint = '') {
  const hintHtml = hint ? `<p class="hint">${hint}</p>` : '';
  return `<div class="f"><label for="${id}">${label}</label>${inputHtml}${hintHtml}</div>`;
}

// options بصيغة { القيمة: النص }
function selectHtml(id, name, options, firstText = 'اختر') {
  let html = `<select id="${id}" name="${name}"><option value="">${firstText}</option>`;
  for (const value in options) {
    html += `<option value="${value}">${escapeHtml(options[value])}</option>`;
  }
  return html + '</select>';
}

function filesFieldHtml() {
  return fieldHtml('files', 'المرفقات (اختياري)',
    '<input type="file" id="files" name="files" multiple accept=".pdf,.jpg,.jpeg,.png">',
    'PDF أو JPG أو PNG، وبحد أقصى 5 ميجابايت للملف.');
}

function fileNamesHtml(files) {
  if (!files || files.length === 0) {
    return '';
  }
  const names = files.map(file => `<bdi>${escapeHtml(file.name)}</bdi>`).join('، ');
  return `<br><span class="hint">المرفقات: ${names}</span>`;
}

function stateText(complaint) {
  if (complaint.state === 'RETURNED' && currentUser.role === 'ben') {
    return 'بانتظار استكمالك';
  }
  return STATES[complaint.state];
}

function stateChipHtml(complaint) {
  let color = '';
  if (complaint.state === 'CLOSED') color = 'ok';
  if (complaint.state === 'REJECTED' || complaint.state === 'WITHDRAWN') color = 'bad';
  return `<span class="chip ${color}">${stateText(complaint)}</span>`;
}

// رسالة قصيرة تختفي وحدها
let messageTimer = null;
function showMessage(text) {
  const box = getElement('toast');
  box.textContent = text;
  box.classList.add('on');
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => box.classList.remove('on'), 2800);
}

// قائمة شكاوى
function complaintListHtml(complaints) {
  let html = '<div class="list">';
  for (const complaint of complaints) {
    const holder = complaint.holder;
    let status = formatDate(complaint.since);
    if (holder) {
      status = `عند ${escapeHtml(holder.name)}، ${deadlineText(holder.due)}`;
    }
    html += `
      <button class="item" data-complaint="${complaint.no}">
        <span class="no">${complaint.no}</span>
        <span>
          <strong>${escapeHtml(complaint.title)}</strong>
          <span class="meta">${findUser(complaint.prov).name}، ${CATEGORIES[complaint.cat].name}</span>
        </span>
        <span class="side">${stateChipHtml(complaint)}<span class="hint">${status}</span></span>
      </button>`;
  }
  return html + '</div>';
}


// --- عرض الشاشة ---

// يجلب أحدث البيانات ثم يعرض الشاشة
async function openPage(page, number = null) {
  await loadData();
  login = null;
  currentPage = page;
  currentNumber = number;
  showScreen();
  if (page === 'notes' && currentUser) {
    await callServer('mark_notes_read'); // صارت مقروءة بعد عرضها
  }
}

// يرسم الشاشة الحالية من جديد
function showScreen() {
  const app = getElement('app');
  document.body.classList.toggle('in', !currentUser);

  if (!currentUser) {
    app.innerHTML = `
      <header><div class="w" style="display:block"><div class="t">نموذج تكليف نظام شكاوى</div></div></header>
      <main class="card">${loginScreen()}</main>`;
  } else {
    let content = '';
    if (currentPage === 'new') content = newComplaintScreen();
    else if (currentPage === 'item') content = complaintScreen();
    else if (currentPage === 'notes') content = notificationsScreen();
    else if (currentUser.role === 'admin') content = adminScreen();
    else content = homeScreen();

    app.innerHTML = headerHtml() + `<main class="w">${content}</main>`;
    if (currentPage === 'new') {
      updateCategoryFields();
    }
  }

  savePage();
  window.scrollTo(0, 0);
}

function headerHtml() {
  const unread = db.notes.filter(note => !note.read).length;
  const unreadText = unread > 0 ? ` (${unread})` : '';
  const roleText = currentUser.kind || ROLES[currentUser.role];
  return `
    <header><div class="w">
      <button class="h" data-page="home">الرئيسية</button>
      <div class="t">نموذج تكليف نظام شكاوى<small>${escapeHtml(currentUser.name)}، ${roleText}</small></div>
      <div class="e">
        <button data-page="notes">الإشعارات${unreadText}</button>
        <button data-page="logout">تسجيل الخروج</button>
      </div>
    </div></header>`;
}


// --- شاشات الدخول ---

const BACK_BUTTON = '<button type="button" data-method="">رجوع</button>';

function loginScreen() {
  if (!login) return loginMethodsHtml();
  if (login.method === 'staff') return staffListHtml();
  if (!login.code) return loginFormHtml();
  if (login.method === 'nid') return matchNumberHtml();
  return enterCodeHtml();
}

function loginMethodsHtml() {
  let buttons = '';
  for (const key in LOGIN_METHODS) {
    const method = LOGIN_METHODS[key];
    buttons += `<button data-method="${key}">${method.name}<small>${method.about}</small></button>`;
  }
  return `
    <h1>تسجيل الدخول</h1><p class="hint">اختر وسيلة الدخول</p>
    <div class="meth">${buttons}</div>
    <div class="staff"><button data-method="staff">دخول الموظفين ومقدمي الخدمة</button></div>`;
}

function staffListHtml() {
  let buttons = '';
  for (const user of DEMO_USERS) {
    if (user.role !== 'ben') {
      buttons += `<button data-user="${user.id}">${ROLES[user.role]}: ${user.name}<span>${user.about}</span></button>`;
    }
  }
  return `
    <h1>دخول الموظفين ومقدمي الخدمة</h1><p class="hint">اختر الدور</p>
    <div class="roles">${buttons}</div>
    <div class="row">${BACK_BUTTON}</div>`;
}

function loginFormHtml() {
  const nameField = fieldHtml('name', 'الاسم', '<input id="name" name="name" maxlength="40" autocomplete="off">');
  const kindField = fieldHtml('kind', 'صفة المستفيد',
    '<select id="kind" name="kind"><option>مواطن</option><option>مقيم</option><option>زائر</option></select>');

  let fields = '';
  if (login.method === 'nid') {
    fields = fieldHtml('to', 'رقم الهوية أو الإقامة',
      '<input id="to" name="to" inputmode="numeric" maxlength="10" autocomplete="off">',
      'تحقق افتراضي. اكتب أي 10 أرقام تبدأ بـ1 للمواطن أو 2 للمقيم، ولا تكتب رقمك الحقيقي. لا يُحفظ الرقم.');
  } else if (login.method === 'sms') {
    fields = nameField + fieldHtml('to', 'رقم الجوال',
      '<input id="to" name="to" inputmode="tel" maxlength="14" autocomplete="off">',
      'مثال: 0500000000. لن تُرسل رسالة فعلية.') + kindField;
  } else {
    fields = nameField + fieldHtml('to', 'البريد الإلكتروني',
      '<input id="to" name="to" type="email" maxlength="80" autocomplete="off" dir="ltr" style="text-align:right">',
      'أي بريد بصيغة صحيحة. لن تُرسل رسالة فعلية.') + kindField;
  }

  return `
    <h1>${LOGIN_METHODS[login.method].name}</h1>
    <form data-form="login" novalidate>
      ${fields}
      <div class="err" role="alert"></div>
      <div class="row"><button class="p">متابعة</button>${BACK_BUTTON}</div>
    </form>`;
}

function matchNumberHtml() {
  const buttons = login.choices.map(number => `<button data-pick="${number}">${number}</button>`).join('');
  return `
    <h1>${LOGIN_METHODS.nid.name}</h1>
    <p class="hint">اختر الرقم الظاهر هنا من شاشة الجوال الافتراضية</p>
    <p class="num" id="code">${login.code}</p>
    <div class="sms">
      <p><b>شاشة الجوال الافتراضية</b></p>
      <p>طلب دخول إلى نظام الشكاوى. اختر الرقم المطابق:</p>
      <div class="pick">${buttons}</div>
    </div>
    <div class="err" role="alert">${login.error || ''}</div>
    <div class="row">${BACK_BUTTON}</div>`;
}

function enterCodeHtml() {
  return `
    <h1>${LOGIN_METHODS[login.method].name}</h1>
    <div class="sms">
      <p><b>رسالة تجريبية إلى <bdi dir="ltr">${escapeHtml(login.contact)}</bdi></b></p>
      <p>مرحبًا ${escapeHtml(login.name)}، رمز الدخول إلى نظام الشكاوى:</p>
      <strong id="code">${login.code}</strong>
    </div>
    <form data-form="code" novalidate>
      ${fieldHtml('otp', 'رمز التحقق',
        '<input id="otp" name="otp" inputmode="numeric" maxlength="4" autocomplete="off">',
        'يُقبل بالأرقام العربية أو الإنجليزية.')}
      <div class="err" role="alert"></div>
      <div class="row"><button class="p">دخول</button>${BACK_BUTTON}</div>
    </form>`;
}


// --- الشاشة الرئيسية ---

// هل الشكوى تنتظر إجراء المستخدم الحالي؟
function needsMyAction(complaint) {
  if (currentUser.role === 'admin') {
    return false;
  }
  // الباحث ينتظر الردود أولًا
  const openRequests = getOpenRequests(complaint);
  if (currentUser.role === 'res' && complaint.state === 'STUDY' && openRequests.length > 0) {
    return openRequests.some(request => isLate(request.due));
  }
  for (const actionName in ACTIONS) {
    if (actionName !== 'withdraw' && canDo(currentUser, actionName, complaint)) {
      return true;
    }
  }
  return false;
}

function homeScreen() {
  const isBeneficiary = currentUser.role === 'ben';
  const complaints = [...db.items];
  complaints.sort((a, b) => b.no - a.no); // الأحدث أولًا

  const waiting = complaints.filter(complaint => needsMyAction(complaint));
  const others = complaints.filter(complaint => !needsMyAction(complaint));

  let html = '<div class="top">';
  if (isBeneficiary) {
    html += '<h1>شكاواي</h1><button class="p" data-page="new">تقديم شكوى</button>';
  } else {
    html += '<h1>الشكاوى</h1>';
  }
  html += '</div>';

  if (waiting.length > 0) {
    html += `<h2>تحتاج إجراءك (${waiting.length})</h2>` + complaintListHtml(waiting);
  } else if (!isBeneficiary) {
    html += '<p class="empty">لا توجد شكوى تحتاج إجراءك الآن.</p>';
  }

  if (others.length > 0) {
    if (waiting.length > 0 || !isBeneficiary) {
      html += '<h2>للمتابعة</h2>';
    }
    html += complaintListHtml(others);
  }

  if (complaints.length === 0 && isBeneficiary) {
    html += '<p class="empty">لم تقدم أي شكوى بعد. ابدأ من زر "تقديم شكوى".</p>';
  }
  return html;
}


// --- شاشة تقديم شكوى ---

function categorySelectHtml() {
  let services = '';
  let others = '';
  for (const key in CATEGORIES) {
    const option = `<option value="${key}">${CATEGORIES[key].name}</option>`;
    if (CATEGORIES[key].rule === 'normal') {
      others += option;
    } else {
      services += option;
    }
  }
  return `
    <select id="cat" name="cat">
      <option value="">اختر</option>
      <optgroup label="خدمات التصعيد والبلاغات">${services}</optgroup>
      <optgroup label="شكاوى أخرى">${others}</optgroup>
    </select>`;
}

function newComplaintScreen() {
  const providers = {};
  for (const user of DEMO_USERS) {
    if (user.role === 'prov') {
      providers[user.id] = user.name;
    }
  }

  return `
    <h1>تقديم شكوى</h1>
    <form data-form="new" style="max-width:720px" novalidate>
      <div class="two">
        ${fieldHtml('prov', 'مقدم الخدمة', selectHtml('prov', 'prov', providers))}
        ${fieldHtml('cat', 'نوع الشكوى', categorySelectHtml())}
      </div>
      <p class="sms" id="about" hidden></p>
      <div class="two" id="categoryFields">
        ${fieldHtml('why', 'سبب التصعيد', selectHtml('why', 'why', ESCALATION_REASONS))}
        ${fieldHtml('channel', 'القناة التي حاولت عبرها', selectHtml('channel', 'channel', CHANNELS))}
        ${fieldHtml('place', 'الحي والمدينة', '<input id="place" name="place" maxlength="60" autocomplete="off">')}
        ${fieldHtml('ref', 'رقم شكواك لدى مقدم الخدمة', '<input id="ref" name="ref" autocomplete="off">')}
        ${fieldHtml('refDate', 'تاريخ الشكوى لدى مقدم الخدمة', '<input type="date" id="refDate" name="refDate">')}
      </div>
      ${fieldHtml('title', 'عنوان الشكوى', '<input id="title" name="title" maxlength="80">')}
      ${fieldHtml('desc', 'شرح المشكلة', '<textarea id="desc" name="desc" maxlength="1500"></textarea>', 'اذكر ما حدث ومتى وما الذي تطلبه.')}
      ${filesFieldHtml()}
      <div class="err" role="alert"></div>
      <div class="row"><button class="p">إرسال الشكوى</button><button type="button" data-page="home">إلغاء</button></div>
    </form>`;
}

function showField(id, isVisible) {
  getElement(id).closest('.f').hidden = !isVisible;
}

function setLabel(id, text) {
  document.querySelector(`label[for="${id}"]`).textContent = text;
}

// يظهر الحقول المناسبة للنوع المختار
function updateCategoryFields() {
  const category = CATEGORIES[getElement('cat').value];
  getElement('categoryFields').hidden = !category;
  getElement('about').hidden = !category || !category.about;
  if (!category) {
    return;
  }

  getElement('about').textContent = category.about;
  showField('why', category.rule === 'escalation');
  showField('channel', category.rule === 'noTicket');
  showField('place', category.rule === 'fiber');
  showField('ref', category.rule !== 'noTicket');

  setLabel('ref', 'رقم شكواك لدى مقدم الخدمة');
  setLabel('refDate', 'تاريخ الشكوى لدى مقدم الخدمة');
  if (category.rule === 'fiber') {
    setLabel('ref', 'رقم طلب الألياف الضوئية');
    setLabel('refDate', 'الموعد المحدد للإيصال');
  }
  if (category.rule === 'noTicket') {
    setLabel('refDate', 'تاريخ المحاولة');
  }
}


// --- شاشة تفاصيل الشكوى ---

// الموظف يرى البيانات الداخلية
function isStaff() {
  return ['dist', 'res', 'com', 'admin'].includes(currentUser.role);
}

function complaintScreen() {
  const complaint = findComplaint(currentNumber);
  if (!complaint) {
    return '<p class="empty">لا تملك صلاحية عرض هذه الشكوى.</p>';
  }

  return `
    <button class="back" data-page="home" aria-label="رجوع إلى القائمة" title="رجوع إلى القائمة">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
    </button>
    <div class="top" style="margin:8px 0 0">
      <div>
        <h1>${escapeHtml(complaint.title)}</h1>
        <p class="hint">شكوى رقم ${complaint.no}، قُدمت في ${formatDate(complaint.created)}</p>
      </div>
      ${stateChipHtml(complaint)}
    </div>
    ${stepsHtml(complaint)}
    ${holderHtml(complaint)}
    ${actionsHtml(complaint)}
    <div class="cols">
      <div>
        ${detailsHtml(complaint)}
        ${requestsHtml(complaint)}
        ${resultsHtml(complaint)}
      </div>
      ${logHtml(complaint)}
    </div>`;
}

// شريط المراحل الخمس
function stepsHtml(complaint) {
  const steps = ['الاستقبال', 'الدراسة', 'القرار', 'التنفيذ', 'الإغلاق'];
  const stepOfState = { NEW: 0, RETURNED: 0, STUDY: 1, COMMITTEE: 2, EXEC: 3, VERIFY: 3, CLOSED: 5 };
  const current = stepOfState[complaint.state];
  if (current === undefined) {
    return ''; // مسحوبة أو غير مقبولة
  }

  const wasDismissed = complaint.state === 'CLOSED' && complaint.decision.kind === 'dismiss';
  let html = '<ol class="track">';
  steps.forEach((step, index) => {
    if (step === 'التنفيذ' && wasDismissed) {
      html += `<li>${step} (لا ينطبق)</li>`;
    } else if (index < current) {
      html += `<li class="done">${step}</li>`;
    } else if (index === current) {
      html += `<li class="cur" aria-current="step">${step}</li>`;
    } else {
      html += `<li>${step}</li>`;
    }
  });
  return html + '</ol>';
}

function holderHtml(complaint) {
  const holder = complaint.holder;
  if (!holder) {
    return `<div class="hold end"><span>انتهت الشكوى في ${formatDate(complaint.since)}</span></div>`;
  }
  return `
    <div class="hold">
      <span>الشكوى الآن عند: <b>${escapeHtml(holder.name)}</b></span>
      <span>${deadlineText(holder.due)}</span>
    </div>`;
}

function detailsHtml(complaint) {
  const beneficiary = findUser(complaint.by);
  const category = CATEGORIES[complaint.cat];

  let referenceLabel = 'رقم التذكرة';
  let dateLabel = 'تاريخ التذكرة';
  if (category.rule === 'fiber') {
    referenceLabel = 'رقم الطلب';
    dateLabel = 'موعد الإيصال';
  }
  if (category.rule === 'noTicket') {
    dateLabel = 'تاريخ المحاولة';
  }

  let rows = `
    <dt>المستفيد</dt><dd>${escapeHtml(beneficiary.name)}، ${beneficiary.kind}</dd>
    <dt>مقدم الخدمة</dt><dd>${findUser(complaint.prov).name}</dd>
    <dt>النوع</dt><dd>${category.name}</dd>`;
  if (complaint.ref) {
    rows += `<dt>${referenceLabel}</dt><dd><bdi>${escapeHtml(complaint.ref)}</bdi></dd>`;
  }
  rows += `<dt>${dateLabel}</dt><dd>${formatDate(complaint.refDate)}</dd>`;
  for (const [label, value] of complaint.extra) {
    rows += `<dt>${label}</dt><dd>${escapeHtml(value)}</dd>`;
  }
  if (complaint.res && isStaff()) {
    rows += `<dt>الباحث</dt><dd>${findUser(complaint.res).name}، ${TEAMS[complaint.team]}</dd>`;
  }

  return `
    <section>
      <h2>تفاصيل الشكوى</h2>
      <dl>${rows}</dl>
      <p style="white-space:pre-line;margin-top:14px">${escapeHtml(complaint.desc)}${fileNamesHtml(complaint.files)}</p>
    </section>`;
}

function requestsHtml(complaint) {
  const requests = complaint.requests; // قاعدة البيانات تخفي ما لا يخص المستخدم
  if (requests.length === 0) {
    return '';
  }

  let html = '<section><h2>طلبات الإيضاح</h2>';
  for (const request of requests) {
    let answer = '';
    if (!request.answer) {
      answer = `<span class="chip now">بانتظار الرد</span> <span class="hint">${deadlineText(request.due)}</span>`;
    } else if (request.expired) {
      answer = `<span class="chip bad">${request.answer}</span>`;
    } else {
      answer = escapeHtml(request.answer) + fileNamesHtml(request.files);
    }
    html += `
      <div class="qa">
        <p><b>إلى ${findUser(request.to).name}:</b> ${escapeHtml(request.q)}</p>
        <p>${answer}</p>
      </div>`;
  }
  return html + '</section>';
}

// التوصية والقرار وإثبات التنفيذ
function resultsHtml(complaint) {
  let html = '';
  if (complaint.rec && isStaff()) {
    let silentText = '';
    if (complaint.rec.silent.length > 0) {
      silentText = `<p class="hint">لم يرد خلال المهلة: ${complaint.rec.silent.join('، ')}</p>`;
    }
    html += `
      <section><h2>توصية الباحث</h2>
        <p><b>${DECISIONS[complaint.rec.kind]}</b></p>
        <p>${escapeHtml(complaint.rec.text)}</p>${silentText}
      </section>`;
  }
  if (complaint.decision) {
    html += `
      <section><h2>قرار اللجنة</h2>
        <p><b>${DECISIONS[complaint.decision.kind]}</b></p>
        <p>${escapeHtml(complaint.decision.text)}</p>
      </section>`;
  }
  if (complaint.proof) {
    html += `
      <section><h2>إثبات التنفيذ</h2>
        <p>${escapeHtml(complaint.proof.text)}${fileNamesHtml(complaint.proof.files)}</p>
      </section>`;
  }
  return html;
}

function logHtml(complaint) {
  let items = '';
  for (const entry of complaint.log) {
    let author = '';
    if (isStaff()) {
      author = entry.by === null ? '، النظام' : '، ' + escapeHtml(findUser(entry.by).name);
    }
    // الأحدث في الأعلى
    items = `<li>${escapeHtml(entry.text)}<time>${formatDate(entry.at)}${author}</time></li>` + items;
  }
  return `<section><h2>سجل الشكوى</h2><ul class="log">${items}</ul></section>`;
}


// --- نماذج الإجراءات ---

function actionFormHtml(actionName, fields, buttonText, buttonClass = 'p') {
  return `
    <form data-form="action" data-action="${actionName}" novalidate>
      ${fields}
      <div class="err" role="alert"></div>
      <div class="row"><button class="${buttonClass}">${buttonText}</button></div>
    </form>`;
}

function textFieldHtml(actionName, label) {
  const id = 'text-' + actionName;
  return fieldHtml(id, label, `<textarea id="${id}" name="text" maxlength="1000"></textarea>`);
}

// خيار إضافي يفتح عند الضغط
function moreHtml(title, content) {
  return `<details><summary>${title}</summary>${content}</details>`;
}

function researcherFieldHtml(complaint) {
  let options = '';
  for (const user of db.users) {
    if (user.role === 'res') {
      const selected = user.team === complaint.team ? 'selected' : '';
      options += `<option value="${user.id}" ${selected}>${user.name}، ${TEAMS[user.team]}</option>`;
    }
  }
  return fieldHtml('res', 'الباحث', `<select id="res" name="res">${options}</select>`,
    `اقترح النظام ${TEAMS[complaint.team]} حسب نوع الشكوى، ويمكنك تغييره.`);
}

// يعرض الإجراءات المتاحة للمستخدم الحالي فقط
function actionsHtml(complaint) {
  const can = actionName => canDo(currentUser, actionName, complaint);
  let main = '';
  let more = '';

  if (can('complete')) {
    const returnLogs = complaint.log.filter(entry => entry.text.startsWith('أُعيدت'));
    const lastReason = returnLogs[returnLogs.length - 1].text;
    main = `<h2>استكمل بيانات شكواك</h2><p>${escapeHtml(lastReason)}</p>`
      + actionFormHtml('complete', textFieldHtml('complete', 'التوضيح') + filesFieldHtml(), 'إرسال الاستكمال');
  }

  if (can('withdraw')) {
    more = moreHtml('سحب الشكوى',
      actionFormHtml('withdraw', '<p>ستنتهي الشكوى ولا يمكن إعادة فتحها.</p>', 'تأكيد السحب', 'd'));
  }

  if (can('assign')) {
    main = '<h2>إحالة الشكوى</h2>' + actionFormHtml('assign', researcherFieldHtml(complaint), 'إحالة');
    more = moreHtml('إعادة للمستفيد للاستكمال',
        actionFormHtml('sendBack', textFieldHtml('sendBack', 'ما المطلوب استكماله؟'), 'إعادة للاستكمال', ''))
      + moreHtml('عدم قبول الشكوى',
        actionFormHtml('reject', textFieldHtml('reject', 'سبب عدم القبول'), 'عدم قبول الشكوى', 'd'));
  }

  if (can('ask')) {
    const targets = {};
    targets[complaint.prov] = findUser(complaint.prov).name;
    targets.i1 = findUser('i1').name;
    main = '<h2>دراسة الشكوى</h2>' + actionFormHtml('ask',
      fieldHtml('to', 'طلب إيضاح من', selectHtml('to', 'to', targets, 'اختر الجهة')) + textFieldHtml('ask', 'المطلوب'),
      'إرسال الطلب');
    more = moreHtml('رفع التوصية إلى اللجنة', actionFormHtml('recommend',
      textFieldHtml('recommend', 'نتائج الدراسة')
        + fieldHtml('recommendation', 'التوصية', selectHtml('recommendation', 'kind', DECISIONS)),
      'رفع إلى اللجنة'));
  }

  if (can('reply')) {
    const request = getOpenRequests(complaint).find(item => item.to === currentUser.id);
    main = `<h2>الرد على طلب الإيضاح</h2><p>${escapeHtml(request.q)}</p>`
      + actionFormHtml('reply', textFieldHtml('reply', 'الرد') + filesFieldHtml(), 'إرسال الرد');
  }

  if (can('decide')) {
    const choices = {
      uphold: DECISIONS.uphold,
      dismiss: DECISIONS.dismiss,
      more: 'إعادة إلى الباحث لاستكمال الدراسة'
    };
    main = '<h2>قرار اللجنة</h2>' + actionFormHtml('decide',
      fieldHtml('decision', 'القرار', selectHtml('decision', 'kind', choices)) + textFieldHtml('decide', 'أسباب القرار'),
      'اعتماد القرار');
  }

  if (can('execute')) {
    main = '<h2>تنفيذ القرار</h2>'
      + actionFormHtml('execute', textFieldHtml('execute', 'ما الذي نُفذ؟') + filesFieldHtml(), 'إرسال إثبات التنفيذ');
  }

  if (can('close')) {
    main = '<h2>التحقق من التنفيذ</h2><p>راجع إثبات التنفيذ أدناه قبل الإغلاق.</p>'
      + actionFormHtml('close', '', 'التنفيذ مكتمل، إغلاق الشكوى');
    more = moreHtml('التنفيذ غير مكتمل',
      actionFormHtml('redo', textFieldHtml('redo', 'ما الناقص؟'), 'إعادة إلى مقدم الخدمة', ''));
  }

  if (main) return `<div class="act">${main}${more}</div>`;
  if (more) return `<div class="alone">${more}</div>`;
  return '';
}


// --- شاشة الإشعارات ---

function notificationsScreen() {
  const notes = db.notes;
  if (notes.length === 0) {
    return '<h1>الإشعارات</h1><p class="empty" style="margin-top:20px">لا توجد إشعارات.</p>';
  }

  let items = '';
  for (const note of notes) {
    const newChip = note.read ? '' : '<span class="chip now">جديد</span> ';
    items += `
      <button class="item" data-complaint="${note.no}">
        <span class="no">${note.no}</span>
        <span>${newChip}${escapeHtml(note.text)}</span>
        <span class="hint">${formatDate(note.at)}</span>
      </button>`;
  }
  return `<h1>الإشعارات</h1><div class="list" style="margin-top:20px">${items}</div>`;
}


// --- شاشة مدير النظام ---

// 3 شكاوى من نوع واحد ضد مقدم واحد خلال 30 يومًا
function findRepeatedProblems() {
  const groups = {};
  for (const complaint of db.items) {
    const isRecent = getNow() - complaint.created <= 30 * ONE_DAY;
    const isCounted = complaint.state !== 'REJECTED' && complaint.state !== 'WITHDRAWN';
    if (isRecent && isCounted) {
      const key = complaint.prov + '-' + complaint.cat;
      if (!groups[key]) {
        groups[key] = [];
      }
      groups[key].push(complaint);
    }
  }
  return Object.values(groups).filter(group => group.length >= 3);
}

function averageClosingDays() {
  const closed = db.items.filter(complaint => complaint.state === 'CLOSED');
  if (closed.length === 0) {
    return 0;
  }
  let total = 0;
  for (const complaint of closed) {
    total += (complaint.since - complaint.created) / ONE_DAY;
  }
  return Math.round(total / closed.length);
}

function adminScreen() {
  const open = db.items.filter(complaint => !isEnded(complaint));
  const late = open.filter(complaint => isLate(complaint.holder.due));
  const returned = db.items.filter(complaint => complaint.backs);

  let alerts = '';
  for (const group of findRepeatedProblems()) {
    const first = group[0];
    alerts += `
      <div class="alert"><b>مشكلة متكررة:</b> ${group.length} شكاوى من نوع "${CATEGORIES[first.cat].name}"
      ضد ${findUser(first.prov).name} خلال 30 يومًا. يُنصح ببحث السبب مع مقدم الخدمة.</div>`;
  }

  let lateHtml = '';
  if (late.length > 0) {
    lateHtml = '<h2>تجاوزت المهلة</h2>' + complaintListHtml(late);
  }

  return `
    <div class="top"><h1>لوحة المتابعة</h1></div>
    <div class="kpi">
      <div><strong id="k-open">${open.length}</strong>مفتوحة</div>
      <div><strong id="k-late">${late.length}</strong>متأخرة عن مهلتها</div>
      <div><strong>${averageClosingDays()}</strong>متوسط أيام الإغلاق</div>
      <div><strong>${returned.length}</strong>أُعيدت للاستكمال</div>
    </div>
    ${alerts}
    ${lateHtml}
    <h2>كل الشكاوى حسب الحالة</h2>
    <div style="margin:8px 0 34px">${stateBarsHtml()}</div>
    ${complaintListHtml([...db.items].reverse())}
    <h2>الأدوار والصلاحيات</h2>
    ${permissionsHtml()}
    <h2 style="margin-top:36px">أدوات التجربة</h2>
    <p class="hint">قدّم الوقت لترى التصعيد التلقائي عند انتهاء المهل. يتغير الوقت لدى جميع المستخدمين.</p>
    <div class="row">
      <button data-tool="time">تقديم الوقت 7 أيام</button>
      <button data-tool="askReset">إعادة البيانات التجريبية</button>
    </div>
    <div class="alert" id="resetBox" style="margin-top:18px" hidden>
      <b>هل تريد إعادة البيانات التجريبية؟</b> ستُمسح كل الشكاوى المضافة لدى جميع المستخدمين ولا يمكن استرجاعها.
      <div class="row">
        <button class="d" data-tool="reset">نعم، امسح وأعد البيانات</button>
        <button data-tool="cancelReset">إلغاء</button>
      </div>
    </div>`;
}

function stateBarsHtml() {
  // عدد الشكاوى في كل حالة
  const counts = {};
  for (const complaint of db.items) {
    counts[complaint.state] = (counts[complaint.state] || 0) + 1;
  }
  const largest = Math.max(...Object.values(counts));

  let html = '';
  for (const state in STATES) {
    if (counts[state]) {
      const width = counts[state] / largest * 100;
      html += `<div class="bar"><span>${STATES[state]}</span><i style="width:${width}%"></i><span>${counts[state]}</span></div>`;
    }
  }
  return html;
}

function permissionsHtml() {
  const permissions = [
    { name: 'تقديم الشكوى وسحبها', roles: ['ben'] },
    { name: 'الإحالة أو الإعادة أو عدم القبول', roles: ['dist'] },
    { name: 'طلب الإيضاح ورفع التوصية', roles: ['res'] },
    { name: 'الرد على الإيضاح', roles: ['dept', 'prov'] },
    { name: 'إصدار القرار', roles: ['com'] },
    { name: 'إثبات التنفيذ', roles: ['prov'] },
    { name: 'التحقق والإغلاق', roles: ['res'] },
    { name: 'المؤشرات ومتابعة المهل', roles: ['admin'] }
  ];

  let html = '<div class="scroll"><table><tr><th>الصلاحية</th>';
  for (const role in ROLES) {
    html += `<th class="c">${ROLES[role]}</th>`;
  }
  html += '</tr>';
  for (const permission of permissions) {
    html += `<tr><td>${permission.name}</td>`;
    for (const role in ROLES) {
      html += `<td class="c">${permission.roles.includes(role) ? 'نعم' : ''}</td>`;
    }
    html += '</tr>';
  }
  return html + '</table></div>';
}


// ========== 8) الأحداث ==========

// ينفذ طلبًا واحدًا في كل مرة، ويعرض رسالة الخطأ في errorBox أو أسفل الشاشة
async function runTask(task, errorBox = null) {
  if (isBusy) {
    return;
  }
  isBusy = true;
  document.body.classList.add('busy');
  try {
    await task();
  } catch (error) {
    if (!(error instanceof RuleError)) {
      console.error(error); // خطأ برمجي أو انقطاع
    }
    const text = error instanceof RuleError ? error.message : 'حدث خطأ غير متوقع. حاول مرة أخرى.';
    if (errorBox && errorBox.isConnected) {
      errorBox.textContent = text;
      errorBox.scrollIntoView({ block: 'center' });
    } else {
      showMessage(text);
    }
  } finally {
    isBusy = false;
    document.body.classList.remove('busy');
  }
}

// كل الأزرار: نعرف المطلوب من خاصية data
document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) {
    return;
  }
  runTask(() => handleButton(button.dataset));
});

async function handleButton(data) {
  if (data.method !== undefined) {
    login = data.method ? { method: data.method } : null;
    showScreen();
  } else if (data.pick) {
    await pickLoginNumber(data.pick);
  } else if (data.user) {
    await enterAsStaff(data.user);
  } else if (data.page === 'logout') {
    await logout();
  } else if (data.page) {
    await openPage(data.page);
  } else if (data.complaint) {
    await openPage('item', Number(data.complaint));
  } else if (data.tool) {
    await useTool(data.tool);
  }
}

async function pickLoginNumber(number) {
  if (number === login.code) {
    await finishLogin();
  } else {
    createLoginCode();
    login.error = 'الرقم غير مطابق. ظهر رقم جديد، حاول مرة أخرى.';
    showScreen();
  }
}

// أدوات التجربة عند المدير
async function useTool(tool) {
  if (tool === 'time') {
    await callServer('advance_time');
    await loadData();
    showScreen();
    showMessage('تقدّم الوقت 7 أيام');
  } else if (tool === 'askReset') {
    getElement('resetBox').hidden = false;
    getElement('resetBox').scrollIntoView({ block: 'center' });
  } else if (tool === 'cancelReset') {
    getElement('resetBox').hidden = true;
  } else if (tool === 'reset') {
    await callServer('reset_demo');
    await loadData();
    showScreen();
    showMessage('أُعيدت البيانات التجريبية');
  }
}

// يتحقق من نوع الملفات وحجمها
function readFiles(form) {
  const input = form.querySelector('input[type="file"]');
  if (!input) {
    return [];
  }
  const files = [];
  for (const file of input.files) {
    if (!/\.(pdf|jpg|jpeg|png)$/i.test(file.name)) {
      stop('نوع الملف غير مدعوم: ' + file.name);
    }
    if (file.size > MAX_FILE_SIZE) {
      stop('حجم الملف أكبر من 5 ميجابايت: ' + file.name);
    }
    files.push({ name: file.name, size: file.size });
  }
  return files;
}

// كل النماذج
document.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  const errorBox = form.querySelector('.err');
  errorBox.textContent = '';

  runTask(() => handleForm(form), errorBox);
});

async function handleForm(form) {
  const values = Object.fromEntries(new FormData(form));
  const formName = form.dataset.form;

  if (formName === 'login') {
    startLogin(values);
    showScreen();
    return;
  }
  if (formName === 'code') {
    await checkLoginCode(values.otp);
    return;
  }

  values.files = readFiles(form);

  if (formName === 'new') {
    const number = await callServer('submit_complaint', { p_form: values });
    await openPage('item', number);
    showMessage('أُرسلت الشكوى، رقمها ' + number);
  }
  if (formName === 'action') {
    const buttonText = form.querySelector('button').textContent;
    await callServer('do_action', { p_action: form.dataset.action, p_no: currentNumber, p_form: values });
    await loadData();
    showScreen();
    showMessage('تم: ' + buttonText);
  }
}

// تغيير نوع الشكوى يغير الحقول
document.addEventListener('change', event => {
  if (event.target.id === 'cat') {
    updateCategoryFields();
  }
});


// ========== تشغيل النظام ==========

async function start() {
  getElement('app').innerHTML = '<p class="empty w" style="padding-top:40px">جارٍ الاتصال بقاعدة البيانات…</p>';
  try {
    connect();
    loadPage();
    await loadData();
    showScreen();
  } catch (error) {
    console.error(error);
    const text = error instanceof RuleError ? error.message : 'تعذر الاتصال بقاعدة البيانات.';
    getElement('app').innerHTML = `
      <div class="w" style="padding-top:40px"><h1>النظام غير متاح الآن</h1>
      <p class="empty">${escapeHtml(text)}</p><a href="">إعادة المحاولة</a></div>`;
  }
}

start();
