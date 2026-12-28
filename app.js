const API_URL = 'https://script.google.com/macros/s/AKfycbwP0FTjz3qC_BDNGbLCLKslO_7uj2RvxZNECEnNFahzX-qny7j47W7cOYHgcndsnWzqOg/exec';
const PAGE_LIMIT = 25;

const PERMISSION_DEFS = [
  { key: 'create_dtp', label: 'Создавать карточки ДТП' },
  { key: 'edit_own_dtp', label: 'Редактировать свои карточки ДТП' },
  { key: 'edit_any_dtp', label: 'Редактировать любые карточки ДТП отдела' },
  { key: 'forward_dtp', label: 'Пересылать карточки ДТП другим сотрудникам' },
  { key: 'create_kusp', label: 'Создавать и вести материалы КУСП' },
  { key: 'edit_any_kusp', label: 'Редактировать любые КУСП отдела' },
  { key: 'manage_otkaz', label: 'Вести раздел «Отказники» и снимать меру № 60' },
  { key: 'edit_schedule', label: 'Редактировать единый график дежурств' },
  { key: 'issue_orders', label: 'Выдавать поручения и смотреть контроль' }
];

const KUSP_CHECKLIST_BY_DECISION = {
  'Отказ в возбуждении дела об АП': [
    { key: 'kusp_ref_fis', label: 'Определение об отказе внесено в базу ФИС' },
    { key: 'kusp_ref_victim', label: 'Копия определения направлена / вручена потерпевшему' }
  ],
  'Возбуждение дела об АП': [
    { key: 'kusp_init_fis', label: 'Определение о возбуждении внесено в базу ФИС' },
    { key: 'kusp_init_victim', label: 'Копия определения направлена / вручена потерпевшему' }
  ]
};

const DTP_STAGE_CHECKLISTS = {
  'Дело возбуждено': [
    { key: 'init_fis', label: 'Определение о возбуждении внесено в базу ФИС' },
    { key: 'init_victim', label: 'Копия определения направлена / вручена потерпевшему' }
  ],
  'Дело продлено': [
    { key: 'ext_def', label: 'Вынесено определение о продлении срока (ст. 28.7 КоАП РФ)' },
    { key: 'ext_victim', label: 'Копия определения о продлении направлена потерпевшему' }
  ],
  'Составлен протокол и направлен в суд': [
    { key: 'prot_fis', label: 'Протокол об АП внесён в базу ФИС' },
    { key: 'prot_aius', label: 'Информация внесена в базу АИУС' }
  ],
  'Материал возвращен на доработку': [
    { key: 'ret_fis', label: 'Возврат на доработку отражён в базе ФИС' }
  ],
  'Рассмотрено судом': [
    { key: 'court_fis', label: 'Судебное постановление внесено в базу ФИС' }
  ],
  'Материал прекращен': [
    { key: 'stop_victim', label: 'Копия постановления направлена / вручена потерпевшему' },
    { key: 'stop_fis', label: 'Постановление о прекращении внесено в базу ФИС' },
    { key: 'stop_aius', label: 'Информация внесена в базу АИУС' }
  ],
  'Дело Завершено': [
    { key: 'done_fis', label: 'Итоговое решение внесено в базу ФИС' }
  ]
};

const MECH_STAGE_CHECKLISTS = {
  'Отказ в возбуждении': [
    { key: 'm_ref_fis', label: 'Определение об отказе внесено в базу ФИС' },
    { key: 'm_ref_victim', label: 'Копия определения направлена / вручена потерпевшему' }
  ],
  'Дело возбуждено': [
    { key: 'm_init_fis', label: 'Определение о возбуждении внесено в базу ФИС' },
    { key: 'm_init_victim', label: 'Копия определения направлена / вручена потерпевшему' }
  ],
  'Дело продлено': [
    { key: 'm_ext_def', label: 'Вынесено определение о продлении (ст. 28.7 КоАП РФ)' },
    { key: 'm_ext_victim', label: 'Копия определения направлена потерпевшему' }
  ],
  'Составлен протокол': [
    { key: 'm_prot_fis', label: 'Протокол об АП внесён в базу ФИС' }
  ],
  'Материал прекращен': [
    { key: 'm_stop_sides', label: 'Копия постановления направлена / вручена потерпевшему и виновнику' },
    { key: 'm_stop_fis', label: 'Постановление о прекращении внесено в базу ФИС' }
  ],
  'Дело Завершено': [
    { key: 'm_done_fis', label: 'Итоговое решение по механизму внесено в ФИС' }
  ]
};

let state = {
  vkId: null,
  password: '',
  currentUser: null,
  users: [],
  tasks: [],
  schedule: [],
  notifications: [],
  deptSubtab: 'dtp',
  dtpQuickFilter: 'all',
  kuspQuickFilter: 'all',
  myDtpQuickFilter: 'all',
  myKuspQuickFilter: 'all',
  myOtkazQuickFilter: 'all',
  otkazSubtab: 'kusp',
  controlSubFilter: 'overdue',
  activeTab: 'tasks',
  mySubtab: 'dtp',
  manageSubtab: 'control',
  expandedDtp: {},
  dtpCardTab: {},
  expandedKusp: {},
  expandedOtkaz: {},
  myProfileExpanded: false,
  dtpPageSize: PAGE_LIMIT,
  kuspPageSize: PAGE_LIMIT,
  isOffline: false
};

document.addEventListener('contextmenu', function(e) {
  const tag = e.target && e.target.tagName;
  if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT' && tag !== 'A') {
    e.preventDefault();
  }
});

function getDefaultPermissions(role) {
  const isAdmin = role === 'admin';
  return {
    create_dtp: true,
    edit_own_dtp: true,
    edit_any_dtp: isAdmin,
    forward_dtp: true,
    create_kusp: true,
    edit_any_kusp: isAdmin,
    manage_otkaz: true,
    edit_schedule: isAdmin,
    issue_orders: isAdmin,
    manage_team: isAdmin
  };
}

function getUserPermissions(u) {
  if (!u) return getDefaultPermissions('worker');
  const defaults = getDefaultPermissions(u.role);
  let serverPerms = null;
  if (u.permissions) {
    if (typeof u.permissions === 'string') {
      try { serverPerms = JSON.parse(u.permissions); } catch (e) {}
    } else if (typeof u.permissions === 'object') {
      serverPerms = u.permissions;
    }
  }
  const extra = getUserProfileExtra(u.vk_id);
  const merged = Object.assign({}, defaults, extra.permissions || {}, serverPerms || {});
  merged.manage_team = String(u.role) === 'admin';
  return merged;
}

function hasPerm(permKey) {
  if (!state.currentUser) return false;
  return !!getUserPermissions(state.currentUser)[permKey];
}

function canEditDtpRecord(assigneeId) {
  if (hasPerm('edit_any_dtp')) return true;
  if (hasPerm('edit_own_dtp') && String(assigneeId) === String(state.vkId)) return true;
  return false;
}

function canEditKuspRecord(assigneeId) {
  if (hasPerm('edit_any_kusp')) return true;
  if (hasPerm('create_kusp') && String(assigneeId) === String(state.vkId)) return true;
  return false;
}

function canEditOtkazRecord(assigneeId) {
  if (isSeniorInspector() || hasPerm('manage_team')) return true;
  if (hasPerm('manage_otkaz') && String(assigneeId) === String(state.vkId)) return true;
  return false;
}

function canOpenManageTab() {
  return isSeniorInspector() || hasPerm('issue_orders');
}
function getSavedUserOrder() {
  try {
    const raw = localStorage.getItem('pwa_users_order');
    const arr = raw ? JSON.parse(raw) : null;
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch (e) {
    return [];
  }
}

function saveUserOrder(orderedIds) {
  try { localStorage.setItem('pwa_users_order', JSON.stringify(orderedIds.map(String))); } catch (e) {}
}

function sortUsersBySavedOrder(usersList) {
  const order = getSavedUserOrder();
  if (!order.length) return usersList.slice();
  return usersList.slice().sort(function(a, b) {
    const idxA = order.indexOf(String(a.vk_id));
    const idxB = order.indexOf(String(b.vk_id));
    return (idxA === -1 ? 9999 : idxA) - (idxB === -1 ? 9999 : idxB);
  });
}

function moveUserInOrder(fromVkId, toVkId) {
  if (String(fromVkId) === String(toVkId)) return;
  const ids = state.users.map(function(u) { return String(u.vk_id); });
  const fromIdx = ids.indexOf(String(fromVkId));
  const toIdx = ids.indexOf(String(toVkId));
  if (fromIdx === -1 || toIdx === -1) return;

  const moved = ids.splice(fromIdx, 1)[0];
  ids.splice(toIdx, 0, moved);
  saveUserOrder(ids);
  state.users = sortUsersBySavedOrder(state.users);
  saveCacheSnapshot();
  triggerHaptic(20);

  if (isSeniorInspector()) {
    postAPI({ action: 'reorder_users', ordered_ids: ids });
  }
}

function debounce(fn, delay) {
  let timer = null;
  return function() {
    const args = arguments;
    clearTimeout(timer);
    timer = setTimeout(function() { fn.apply(null, args); }, delay || 150);
  };
}

const debouncedRenderTasks = debounce(function() { state.dtpPageSize = PAGE_LIMIT; renderTasks(); }, 150);
const debouncedRenderKusp = debounce(function() { state.kuspPageSize = PAGE_LIMIT; renderDeptKusp(); }, 150);

function saveCacheSnapshot() {
  if (!state.vkId || !state.currentUser) return;
  try {
    localStorage.setItem('pwa_cache_' + state.vkId, JSON.stringify({
      user: state.currentUser,
      users: state.users,
      tasks: state.tasks,
      schedule: state.schedule,
      savedAt: Date.now()
    }));
  } catch (e) {}
}

function loadCacheSnapshot(vkId) {
  try {
    const raw = localStorage.getItem('pwa_cache_' + vkId);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function setOfflineBadge(offline) {
  state.isOffline = offline;
  const pill = document.getElementById('offline-pill');
  if (pill) pill.classList.toggle('hidden', !offline);
}

function triggerHaptic(ms) {
  if ('vibrate' in navigator) {
    try { navigator.vibrate(ms || 15); } catch (e) {}
  }
}

function triggerShake(elId) {
  const node = document.getElementById(elId);
  if (!node) return;
  node.classList.remove('shake-anim');
  void node.offsetWidth;
  node.classList.add('shake-anim');
  triggerHaptic(45);
}

async function pasteFromDchSummary(mode) {
  let rawText = '';
  if (navigator.clipboard && navigator.clipboard.readText) {
    try { rawText = await navigator.clipboard.readText(); } catch (e) {}
  }
  if (!rawText) rawText = prompt('Вставьте текст сводки ДЧ сюда:') || '';
  rawText = rawText.trim();
  if (!rawText) return;

  const numMatch = rawText.match(/(?:КУСП|ДТП|№)\s*№?\s*([0-9]+(?:\/[0-9]+)?)/i);
  const dateMatch = rawText.match(/(\d{2})\.(\d{2})\.(\d{4})/);
  const addrMatch = rawText.match(/((?:ул\.|улица|пр-т|проспект|пер\.|переулок|ш\.|шоссе|км\s*а\/д|д\.)[^,\n;]{3,65})/i);

  const parsedNum = numMatch ? numMatch[1] : '';
  const parsedDate = dateMatch ? (dateMatch[3] + '-' + dateMatch[2] + '-' + dateMatch[1]) : '';
  const parsedAddr = addrMatch ? addrMatch[1].trim() : '';

  if (mode === 'dtp') {
    if (parsedNum) document.getElementById('t-dtp-num').value = parsedNum;
    if (parsedDate) {
      document.getElementById('t-dtp-date').value = parsedDate;
      document.getElementById('t-init-date').value = parsedDate;
    }
    if (parsedAddr) document.getElementById('t-place').value = parsedAddr;
    document.getElementById('t-desc').value = rawText;
    previewKoapStatus();
  } else if (mode === 'kusp') {
    if (parsedNum) document.getElementById('k-num').value = parsedNum;
    if (parsedDate) document.getElementById('k-date').value = parsedDate;
    document.getElementById('k-note').value = rawText;
    onKuspDecisionFormChange();
  }
  triggerHaptic(20);
}

function startVoiceSearch(inputId, callbackFn) {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) return alert('Голосовой ввод не поддерживается браузером.');
  const input = document.getElementById(inputId);
  const btn = input ? input.parentElement.querySelector('.voice-btn') : null;
  const recognition = new SpeechRec();
  recognition.lang = 'ru-RU';
  if (btn) btn.classList.add('recording');
  triggerHaptic(20);
  recognition.onresult = function(event) {
    if (input) {
      input.value = event.results[0][0].transcript;
      if (typeof callbackFn === 'function') callbackFn();
    }
  };
  recognition.onerror = function() { if (btn) btn.classList.remove('recording'); };
  recognition.onend = function() { if (btn) btn.classList.remove('recording'); };
  recognition.start();
}

function el(tag, props, children) {
  const node = document.createElement(tag);
  if (props) {
    Object.keys(props).forEach(function(k) {
      if (k === 'className') node.className = props[k];
      else if (k === 'text') node.textContent = props[k];
      else if (k === 'style') node.style.cssText = props[k];
      else if (k.indexOf('on') === 0) node[k] = props[k];
      else node.setAttribute(k, props[k]);
    });
  }
  if (children) {
    (Array.isArray(children) ? children : [children]).forEach(function(ch) {
      if (ch === null || ch === undefined || ch === false) return;
      if (typeof ch === 'string' || typeof ch === 'number') node.appendChild(document.createTextNode(String(ch)));
      else node.appendChild(ch);
    });
  }
  return node;
}

function clearBox(id) {
  const box = document.getElementById(id);
  if (!box) return null;
  while (box.firstChild) box.removeChild(box.firstChild);
  return box;
}

function renderSkeletons(containerId, count) {
  const box = clearBox(containerId);
  if (!box) return;
  for (let i = 0; i < (count || 4); i++) {
    box.appendChild(el('div', { className: 'skeleton-card' }));
  }
}

function normalizeDateStr(val) {
  if (!val) return '';
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (s.indexOf('T') !== -1) {
    const d = new Date(s);
    if (!isNaN(d)) {
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
  }
  return s.slice(0, 10);
}

/* Дежурство инспектора длится с 09:00 текущих суток до 09:00 следующих суток */
function getDutyDateStr() {
  const now = new Date();
  if (now.getHours() < 9) {
    now.setDate(now.getDate() - 1);
  }
  return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
}

function getTodayLocalStr() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function addDaysToDateStr(dateStr, days) {
  const norm = normalizeDateStr(dateStr);
  if (!norm) return '';
  const d = new Date(norm + 'T12:00:00');
  if (isNaN(d)) return '';
  d.setDate(d.getDate() + days);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function formatDateRu(dateStr) {
  const clean = normalizeDateStr(dateStr);
  if (!clean) return '—';
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  return parts[2] + '.' + parts[1] + '.' + parts[0];
}

function isSeniorInspector() {
  return state.currentUser && state.currentUser.role === 'admin';
}

function getRoleLabel(role) {
  return role === 'admin' ? 'Старший инспектор' : 'Инспектор';
}

function parseUserPhone(u) {
  if (!u) return '';
  if (u.phone) return String(u.phone).trim();
  const match = String(u.full_name || '').match(/(\+?\d[\d\-\(\)\s]{8,}\d)/);
  return match ? match[0].replace(/[^\d+]/g, '') : '';
}

function getCleanUserName(u) {
  if (!u) return '';
  return String(u.full_name || '').replace(/\(?\+?\d[\d\-\(\)\s]{8,}\d\)?/g, '').trim();
}

function getUserDisplayName(vkId) {
  const u = state.users.find(function(item) { return String(item.vk_id) === String(vkId); });
  return u ? getCleanUserName(u) : String(vkId);
}

function isRussianHoliday(dateStr) {
  const norm = normalizeDateStr(dateStr);
  const mmdd = norm.slice(5, 10);
  const fixedHolidays = [
    '01-01', '01-02', '01-03', '01-04', '01-05', '01-06', '01-07', '01-08',
    '02-23', '03-08', '05-01', '05-09', '06-12', '11-04'
  ];
  if (fixedHolidays.indexOf(mmdd) !== -1) return true;
  const d = new Date(norm + 'T12:00:00');
  const day = d.getDay();
  return day === 0 || day === 6;
}

function adjustDeadlineArt48(dateStr) {
  let cur = normalizeDateStr(dateStr);
  if (!cur) return '';
  let guard = 0;
  while (isRussianHoliday(cur) && guard < 14) {
    cur = addDaysToDateStr(cur, 1);
    guard++;
  }
  return cur;
}

function getKoapExactDates(dtpDateStr, initDateStr, mechInitDateStr) {
  const normInit = normalizeDateStr(initDateStr);
  const normMechInit = normalizeDateStr(mechInitDateStr) || normInit;
  const normDtp = normalizeDateStr(dtpDateStr);
  let oneMonthEnd = '';
  let mechOneMonthEnd = '';
  let day60End = '';
  let day90End = '';

  if (normInit) {
    const d = new Date(normInit + 'T12:00:00');
    if (!isNaN(d)) {
      d.setMonth(d.getMonth() + 1);
      oneMonthEnd = adjustDeadlineArt48(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'));
    }
  }
  if (normMechInit) {
    const dm = new Date(normMechInit + 'T12:00:00');
    if (!isNaN(dm)) {
      dm.setMonth(dm.getMonth() + 1);
      mechOneMonthEnd = adjustDeadlineArt48(dm.getFullYear() + '-' + String(dm.getMonth() + 1).padStart(2, '0') + '-' + String(dm.getDate()).padStart(2, '0'));
    }
  }
  if (normDtp) {
    day60End = addDaysToDateStr(normDtp, 60);
    day90End = addDaysToDateStr(normDtp, 90);
  }
  return {
    oneMonthEnd: oneMonthEnd,
    mechOneMonthEnd: mechOneMonthEnd,
    day60End: day60End,
    day90End: day90End
  };
}
/* Срок проверки КУСП = 7 дней с даты регистрации */
function calculateKuspDeadline(kuspDateStr, effectiveStage) {
  const daysLimit = 7;
  const normDate = normalizeDateStr(kuspDateStr);
  const deadlineStr = adjustDeadlineArt48(addDaysToDateStr(normDate, daysLimit));

  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const startDate = normDate ? new Date(normDate + 'T00:00:00') : now;
  const elapsedDays = Math.max(0, Math.round((now - startDate) / (1000 * 60 * 60 * 24)));
  const progressPct = Math.min(100, Math.round((elapsedDays / daysLimit) * 100));

  if (!normDate || effectiveStage !== 'На рассмотрении') {
    return {
      deadlineStr: deadlineStr,
      daysLimit: daysLimit,
      daysLeft: null,
      overdue: false,
      nearDeadline: false,
      progressPct: 100,
      reason: effectiveStage === 'На рассмотрении' ? 'Срок 7 дней' : effectiveStage
    };
  }

  const dlDate = new Date(deadlineStr + 'T00:00:00');
  const daysLeft = Math.round((dlDate - now) / (1000 * 60 * 60 * 24));

  if (daysLeft < 0) {
    return {
      deadlineStr: deadlineStr,
      daysLimit: daysLimit,
      daysLeft: daysLeft,
      overdue: true,
      nearDeadline: false,
      progressPct: 100,
      reason: 'Превышен срок 7 дн. (на ' + Math.abs(daysLeft) + ' дн.)'
    };
  }
  if (daysLeft <= 1) {
    return {
      deadlineStr: deadlineStr,
      daysLimit: daysLimit,
      daysLeft: daysLeft,
      overdue: false,
      nearDeadline: true,
      progressPct: progressPct,
      reason: daysLeft === 0 ? 'Сегодня истекает 7-й день проверки!' : 'Завтра истекает 7-й день проверки'
    };
  }
  return {
    deadlineStr: deadlineStr,
    daysLimit: daysLimit,
    daysLeft: daysLeft,
    overdue: false,
    nearDeadline: false,
    progressPct: progressPct,
    reason: 'Осталось ' + daysLeft + ' дн. (до ' + formatDateRu(deadlineStr) + ')'
  };
}

function calculateKoapStatus(dtpObj) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);

  const normDtp = normalizeDateStr(dtpObj.dtpDate);
  const exact = getKoapExactDates(normDtp, dtpObj.initDate, dtpObj.mechInitDate);
  const dtpDate = normDtp ? new Date(normDtp + 'T00:00:00') : null;
  let daysSinceDtp = 0;
  if (dtpDate && !isNaN(dtpDate)) {
    daysSinceDtp = Math.floor((now - dtpDate) / (1000 * 60 * 60 * 24));
  }

  const isMainDone = dtpObj.trueStatus === 'Дело Завершено' || dtpObj.trueStatus === 'Окончено';
  const isMechDone = dtpObj.mechStatus === 'Дело Завершено';

  let exceedsOneMonth = false;
  if (exact.oneMonthEnd) {
    const oneMonthDate = new Date(exact.oneMonthEnd + 'T00:00:00');
    if (now > oneMonthDate) exceedsOneMonth = true;
  }

  let koapStage = 'Дело возбуждено';
  if (daysSinceDtp >= 91) koapStage = 'Дело Завершено';
  else if (exceedsOneMonth) koapStage = 'Дело продлено';

  let exceeded = false;
  let reason = 'В пределах 1 месяца';
  let advice = '';

  if (isMainDone) {
    koapStage = 'Дело Завершено';
    reason = 'Дело Завершено';
  } else if (daysSinceDtp >= 91) {
    exceeded = true;
    reason = 'Истекли 90 дн. (наступил ' + daysSinceDtp + '-й день)';
    advice = 'Срок давности 90 дней по ч. 2 ст. 12.27 КоАП РФ истёк (' + formatDateRu(exact.day90End) + '): вынесите постановление о прекращении по ст. 24.5 КоАП РФ.';
  } else if (exceedsOneMonth && dtpObj.trueStatus === 'Дело возбуждено') {
    exceeded = true;
    reason = 'Превышен 1 месяц!';
    advice = 'Истёк 1 месяц расследования (' + formatDateRu(exact.oneMonthEnd) + '): вынесите определение о продлении срока и переведите статус в «Дело продлено».';
  } else if (dtpObj.trueStatus === 'Дело продлено') {
    reason = 'Продлено (до 90 дн. осталось ' + Math.max(0, 90 - daysSinceDtp) + ' дн.)';
  }

  /* Ветка «Механизм ДТП» (1 мес. продление + 60 дней давности + контроль при направлении основного дела в суд) */
  let mechWarning = '';
  let mechUrgent = false;

  if (!isMechDone && normDtp) {
    let mechExceedsMonth = false;
    if (exact.mechOneMonthEnd) {
      const mLimit = new Date(exact.mechOneMonthEnd + 'T00:00:00');
      if (now > mLimit) mechExceedsMonth = true;
    }

    if (daysSinceDtp >= 61) {
      mechUrgent = true;
      mechWarning = 'Механизм ДТП: истёк 60-дневный срок давности (ст. 4.5 КоАП РФ, истёк ' + formatDateRu(exact.day60End) + '). Прекратите материал.';
    } else if (mechExceedsMonth && dtpObj.mechStatus === 'Дело возбуждено') {
      mechUrgent = true;
      mechWarning = 'Механизм ДТП: истёк 1 месяц расследования (' + formatDateRu(exact.mechOneMonthEnd) + ') — вынесите определение о продлении срока.';
    } else if (60 - daysSinceDtp <= 5 && 60 - daysSinceDtp >= 0) {
      mechUrgent = true;
      mechWarning = 'Механизм ДТП: до истечения 60 дней осталось ' + (60 - daysSinceDtp) + ' дн. (до ' + formatDateRu(exact.day60End) + ').';
    } else if ((dtpObj.trueStatus === 'Составлен протокол и направлен в суд' || isMainDone) && (dtpObj.mechStatus === 'Не назначено' || dtpObj.mechStatus === 'Дело возбуждено')) {
      mechUrgent = true;
      mechWarning = 'Основное дело по ч. 2 ст. 12.27 направлено в суд/завершено, но во вкладке «Механизм ДТП» ещё не принято итоговое решение!';
    }
  }

  const progressPct = isMainDone ? 100 : Math.min(100, Math.max(0, Math.round((daysSinceDtp / 90) * 100)));

  return {
    status: koapStage,
    exceeded: exceeded,
    progressPct: progressPct,
    daysSinceDtp: daysSinceDtp,
    reason: reason,
    advice: advice,
    mechWarning: mechWarning,
    mechUrgent: mechUrgent,
    exactDates: exact
  };
}

function buildTimelinePill(progressPct, isOverdue, isDone) {
  let color = '#0052cc';
  if (isDone) color = '#059669';
  else if (isOverdue) color = '#dc2626';
  else if (progressPct >= 75) color = '#d97706';

  return el('div', { className: 'deadline-pill-wrap' }, [
    el('div', { className: 'deadline-pill-track' }, [
      el('div', { className: 'deadline-pill-fill', style: 'width:' + progressPct + '%; background:' + color + ';' })
    ])
  ]);
}

function getDtpStatusCardClass(t) {
  const isDone = t.trueStatus === 'Дело Завершено' || t.trueStatus === 'Окончено';
  const isOverdue = (t.koapExceeded || t.mechUrgent) && !isDone;
  if (isOverdue) return ' urgent-blink';
  if (isDone) return ' status-done-green';
  if (t.trueStatus === 'Дело продлено') return ' status-extended-amber';
  if (t.trueStatus === 'Составлен протокол и направлен в суд' || t.trueStatus === 'Материал возвращен на доработку') return ' status-court-purple';
  return ' status-active-blue';
}

function parseRecord(t) {
  let meta = {};
  let cleanDesc = t.description || '';
  const marker = '|||DTP_META:';
  if (cleanDesc.indexOf(marker) !== -1) {
    const parts = cleanDesc.split(marker);
    cleanDesc = parts[0].trim();
    try { meta = JSON.parse(parts[1]); } catch (e) {}
  }

  if (meta.recordType === 'kusp' || String(t.project) === '__KUSP__') {
    const legacyStageMap = { 'Вынесен отказ': 'Дело Завершено', 'Дело возбуждено': 'Дело Завершено' };
    const rawStage = meta.kuspStage || 'На рассмотрении';
    return Object.assign({}, t, {
      recordKind: 'kusp',
      isKusp: true,
      kuspNum: meta.kuspNum || t.title || '',
      kuspDate: normalizeDateStr(meta.kuspDate || t.deadline),
      kuspStage: legacyStageMap[rawStage] || rawStage,
      kuspDecision: meta.kuspDecision || 'Решение не принято',
      kuspDecNum: meta.kuspDecNum || '',
      kuspDecDate: normalizeDateStr(meta.kuspDecDate),
      checklist: meta.checklist || {},
      cleanDesc: cleanDesc
    });
  }

  if (meta.recordType === 'order' || String(t.project) === '__ORDER__') {
    return Object.assign({}, t, {
      recordKind: 'order',
      isOrder: true,
      orderDate: normalizeDateStr(meta.orderDate || t.deadline),
      issuerId: meta.issuerId || '',
      completedByUser: !!meta.completedByUser,
      completedAt: meta.completedAt || '',
      cleanDesc: cleanDesc
    });
  }

  if (meta.recordType === 'otkaz' || String(t.project) === '__OTKAZ__') {
    const src = meta.otkazSource === 'mechanism' ? 'mechanism' : 'kusp';
    return Object.assign({}, t, {
      recordKind: 'otkaz',
      isOtkaz: true,
      otkazSource: src,
      otkazNum: meta.otkazNum || t.title || '',
      linkedKuspId: meta.linkedKuspId || '',
      linkedDtpId: meta.linkedDtpId || '',
      parentNum: meta.parentNum || '',
      pddClause: meta.pddClause || '',
      issueDate: normalizeDateStr(meta.issueDate),
      handDate: normalizeDateStr(meta.handDate),
      forceDate: normalizeDateStr(meta.forceDate || t.deadline),
      measure60Done: !!meta.measure60Done,
      measure60DoneAt: meta.measure60DoneAt || '',
      cleanDesc: cleanDesc
    });
  }

  const legacyDtpStatus = {
    'Возбуждено': 'Дело возбуждено',
    'Продлено': 'Дело продлено',
    'Окончено': 'Дело Завершено',
    'new': 'Дело возбуждено',
    'in_progress': 'Дело продлено',
    'done': 'Дело Завершено'
  };
  const rawTrueStatus = meta.trueStatus || t.status || 'Дело возбуждено';
  const trueStatus = legacyDtpStatus[rawTrueStatus] || rawTrueStatus;

  const baseObj = Object.assign({}, t, {
    recordKind: 'dtp',
    dtpNum: meta.dtpNum || t.title || 'Без номера',
    linkedKuspId: meta.linkedKuspId || '',
    kuspNumText: meta.kuspNumText || '',
    kuspDateText: normalizeDateStr(meta.kuspDateText),
    place: meta.place || t.project || 'Не указано',
    dtpDate: normalizeDateStr(meta.dtpDate || t.deadline),
    initNum: meta.initNum || '',
    initDate: normalizeDateStr(meta.initDate || meta.dtpDate || t.deadline),
    trueStatus: trueStatus,
    curStatus: meta.curStatus || 'Не назначено',

    art1227ProtNum: meta.art1227ProtNum || meta.art1227Num || '',
    art1227ProtDate: normalizeDateStr(meta.art1227ProtDate || meta.art1227Date),
    courtDate: normalizeDateStr(meta.courtDate),
    courtPenalty: meta.courtPenalty || '',
    art1227StopNum: meta.art1227StopNum || '',
    art1227StopDate: normalizeDateStr(meta.art1227StopDate),
    art1227Clause: meta.art1227Clause || '',

    mechStatus: meta.mechStatus || (meta.mechanism === 'Отказник' || meta.mechanism === 'Протокол' ? 'Дело Завершено' : 'Не назначено'),
    mechDecision: meta.mechDecision || meta.mechanism || 'Решение не принято',
    mechInitNum: meta.mechInitNum || '',
    mechInitDate: normalizeDateStr(meta.mechInitDate),
    mechDocNum: meta.mechDocNum || meta.mechNum || '',
    mechDocDate: normalizeDateStr(meta.mechDocDate || meta.mechDate),
    mechClause: meta.mechClause || meta.mechPdd || '',

    checklist: meta.checklist || {},
    cleanDesc: cleanDesc
  });

  const koap = calculateKoapStatus(baseObj);
  return Object.assign(baseObj, {
    koapStatus: koap.status,
    koapExceeded: koap.exceeded,
    koapProgress: koap.progressPct,
    koapDaysPassed: koap.daysSinceDtp,
    koapReason: koap.reason,
    koapAdvice: koap.advice,
    mechWarning: koap.mechWarning,
    mechUrgent: koap.mechUrgent,
    oneMonthEnd: koap.exactDates.oneMonthEnd,
    mechOneMonthEnd: koap.exactDates.mechOneMonthEnd,
    day60End: koap.exactDates.day60End,
    day90End: koap.exactDates.day90End
  });
}

function sortNewestFirstBy(list, fieldA, fieldB) {
  return list.slice().sort(function(a, b) {
    const da = a[fieldA] || a[fieldB] || '0000-01-01';
    const db = b[fieldA] || b[fieldB] || '0000-01-01';
    return String(db).localeCompare(String(da));
  });
}

function getAllDtp() {
  return sortNewestFirstBy(state.tasks.map(parseRecord).filter(function(r) { return r.recordKind === 'dtp'; }), 'dtpDate', 'initDate');
}
function getAllKusp() {
  return sortNewestFirstBy(state.tasks.map(parseRecord).filter(function(r) { return r.recordKind === 'kusp'; }), 'kuspDate', 'kuspDate');
}
function getAllOtkaz() {
  return sortNewestFirstBy(state.tasks.map(parseRecord).filter(function(r) { return r.recordKind === 'otkaz'; }), 'issueDate', 'forceDate');
}
function getAllOrders() {
  return state.tasks.map(parseRecord).filter(function(r) { return r.recordKind === 'order'; });
}

function getLinkedRecordsForDtp(dtpObj) {
  const linkedKusp = dtpObj.linkedKuspId
    ? (getAllKusp().find(function(k) { return String(k.task_id) === String(dtpObj.linkedKuspId); }) || null)
    : null;

  const linkedMechOtkaz = getAllOtkaz().find(function(o) {
    if (o.otkazSource !== 'mechanism') return false;
    if (o.linkedDtpId && String(o.linkedDtpId) === String(dtpObj.task_id)) return true;
    const pNum = String(o.parentNum || '').toLowerCase().replace(/\s+/g, '');
    const dNum = String(dtpObj.dtpNum || '').toLowerCase().replace(/\s+/g, '');
    return pNum && pNum === dNum;
  }) || null;

  return { linkedKusp: linkedKusp, linkedMechOtkaz: linkedMechOtkaz };
}

function getKuspLinkedState(kuspObj) {
  const linkedKuspOtkaz = getAllOtkaz().find(function(o) {
    if (o.otkazSource !== 'kusp') return false;
    if (o.linkedKuspId && String(o.linkedKuspId) === String(kuspObj.task_id)) return true;
    const pNum = String(o.parentNum || '').toLowerCase().replace(/\s+/g, '');
    const kNum = String(kuspObj.kuspNum || '').toLowerCase().replace(/\s+/g, '');
    return pNum && pNum === kNum;
  }) || null;

  const linkedDtp = getAllDtp().find(function(d) {
    return d.linkedKuspId && String(d.linkedKuspId) === String(kuspObj.task_id);
  }) || null;

  let effectiveStage = kuspObj.kuspStage;
  if (effectiveStage === 'На рассмотрении' && (linkedKuspOtkaz || linkedDtp)) {
    effectiveStage = 'Дело Завершено';
  }

  const deadlineInfo = calculateKuspDeadline(kuspObj.kuspDate, effectiveStage);
  return {
    effectiveStage: effectiveStage,
    linkedOtkaz: linkedKuspOtkaz,
    linkedDtp: linkedDtp,
    deadlineInfo: deadlineInfo
  };
}
/* Проверка обязательных пунктов чек-листа перед закрытием дела («Светофор готовности») */
function areChecklistItemsCompleted(itemsDef, checklistData) {
  if (!itemsDef || !itemsDef.length) return true;
  return itemsDef.every(function(item) {
    const st = checklistData && checklistData[item.key];
    return st && !!st.done;
  });
}

/* Виджет чек-листа с проверкой старшим инспектором и возможностью оставить замечание */
function buildChecklistWidget(itemsDef, checklistData, canEdit, onToggleDone, onVerifyAction) {
  if (!itemsDef || !itemsDef.length) return null;
  const rows = [
    el('div', { style: 'font-weight:800; font-size:11.5px; text-transform:uppercase; color:var(--text-meta); margin-bottom:4px;', text: '☑️ Чек-лист действий по этапу' })
  ];

  itemsDef.forEach(function(item) {
    const st = checklistData[item.key] || { done: false, verified: false, remark: '' };
    const chk = el('input', {
      type: 'checkbox',
      className: 'perm-checkbox',
      style: 'width:18px; height:18px;',
      disabled: !canEdit,
      onchange: function() { onToggleDone(item.key, !!this.checked); }
    });
    chk.checked = !!st.done;

    let rightControl = null;
    if (isSeniorInspector()) {
      rightControl = el('div', { className: 'row', style: 'gap:4px;' }, [
        el('button', {
          type: 'button',
          className: 'chk-verify-pill' + (st.verified ? ' verified' : ''),
          text: st.verified ? '✅ Проверено' : '🔍 Проверить',
          onclick: function() { onVerifyAction(item.key, !st.verified, st.remark || ''); }
        }),
        el('button', {
          type: 'button',
          className: 'chk-verify-pill',
          title: 'Замечание старшего инспектора',
          text: '💬',
          onclick: function() {
            const txt = prompt('Замечание по пункту «' + item.label + '» (оставьте пустым, чтобы снять замечание):', st.remark || '');
            if (txt === null) return;
            onVerifyAction(item.key, txt.trim() ? false : st.verified, txt.trim());
          }
        })
      ]);
    } else if (st.verified) {
      rightControl = el('span', { className: 'chk-verify-pill verified', style: 'cursor:default;', text: '✅ Проверено ст. инсп.' });
    }

    rows.push(el('div', null, [
      el('div', { className: 'checklist-row' }, [
        el('label', { style: 'display:flex; align-items:center; gap:8px; margin:0; cursor:pointer; color:var(--text); flex:1;' }, [
          chk,
          el('span', { style: st.done ? 'text-decoration:line-through; opacity:0.78;' : '', text: item.label })
        ]),
        rightControl
      ]),
      st.remark ? el('div', { className: 'chk-remark-banner', text: '💬 Замечание ст. инспектора: ' + st.remark }) : null
    ]));
  });

  return el('div', { className: 'checklist-box' }, rows);
}

function updateTabAlertHighlights(flags) {
  const map = {
    'nav-btn-tasks': flags.deptHasAlert,
    'dept-sub-btn-dtp': flags.deptDtpAlert,
    'dept-sub-btn-kusp': flags.deptKuspAlert,
    'nav-btn-my': flags.myHasAlert,
    'subtab-btn-dtp': flags.myDtpAlert,
    'subtab-btn-kusp': flags.myKuspAlert,
    'subtab-btn-otkaz': flags.myOtkazAlert,
    'subtab-btn-orders': flags.myOrdersAlert,
    'otkaz-sub-kusp': flags.myOtkazKuspAlert,
    'otkaz-sub-mech': flags.myOtkazMechAlert
  };
  Object.keys(map).forEach(function(id) {
    const node = document.getElementById(id);
    if (node) node.classList.toggle('has-alert-dot', !!map[id]);
  });
}

function checkAllNotifications() {
  if (!state.currentUser) return;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const todayStr = getTodayLocalStr();
  const isAdmin = isSeniorInspector();
  const alerts = [];

  const flags = {
    deptDtpAlert: false,
    deptKuspAlert: false,
    deptHasAlert: false,
    myDtpAlert: false,
    myKuspAlert: false,
    myOtkazAlert: false,
    myOtkazKuspAlert: false,
    myOtkazMechAlert: false,
    myOrdersAlert: false,
    myHasAlert: false
  };

  getAllDtp().forEach(function(t) {
    const isDone = t.trueStatus === 'Дело Завершено' || t.trueStatus === 'Окончено';
    const isMine = String(t.assignee_id) === String(state.vkId);
    const hasRemark = Object.keys(t.checklist || {}).some(function(k) { return !!(t.checklist[k] && t.checklist[k].remark); });

    if ((!isDone && (t.koapExceeded || t.mechUrgent)) || hasRemark) {
      flags.deptDtpAlert = true;
      if (isMine) flags.myDtpAlert = true;
    }

    if (!isAdmin && !isMine) return;
    const inspectorName = getUserDisplayName(t.assignee_id);

    if (hasRemark && isMine) {
      alerts.push({
        type: 'dtp',
        id: t.task_id,
        urgent: true,
        title: '💬 Замечание ст. инспектора по ДТП № ' + t.dtpNum,
        text: 'Откройте карточку ДТП и проверьте замечания в чек-листе.',
        inspector: inspectorName
      });
    }

    if (isDone) return;

    if (t.mechWarning) {
      alerts.push({
        type: 'dtp',
        id: t.task_id,
        urgent: true,
        title: 'ДТП № ' + t.dtpNum + ' — Механизм ДТП',
        text: t.mechWarning,
        inspector: inspectorName
      });
    }

    if (t.trueStatus === 'Дело возбуждено' && t.oneMonthEnd) {
      const limit = new Date(t.oneMonthEnd + 'T00:00:00');
      if (!isNaN(limit)) {
        const daysLeft = Math.round((limit - now) / (1000 * 60 * 60 * 24));
        if (daysLeft <= 1) {
          alerts.push({
            type: 'dtp',
            id: t.task_id,
            urgent: daysLeft < 0,
            title: 'ДТП № ' + t.dtpNum + (daysLeft < 0 ? ' — просрочено продление!' : ' — истекает 1 месяц расследования'),
            text: 'Вынесите определение о продлении срока и переведите статус в «Дело продлено» (1 мес.: ' + formatDateRu(t.oneMonthEnd) + ').',
            inspector: inspectorName
          });
        }
      }
    }

    if (t.dtpDate) {
      const daysTo90 = 90 - t.koapDaysPassed;
      if (daysTo90 <= 1) {
        alerts.push({
          type: 'dtp',
          id: t.task_id,
          urgent: true,
          title: 'ДТП № ' + t.dtpNum + (daysTo90 < 0 ? ' — истекли 90 дней!' : ' — истекает 90-й день (ч. 2 ст. 12.27)!'),
          text: 'Прекратите материал по срокам давности (ст. 24.5 КоАП РФ, 90-й день: ' + formatDateRu(t.day90End) + ').',
          inspector: inspectorName
        });
      }
    }
  });

  getAllKusp().forEach(function(k) {
    const linkInfo = getKuspLinkedState(k);
    if (linkInfo.effectiveStage !== 'На рассмотрении') return;
    const isMine = String(k.assignee_id) === String(state.vkId);
    const dl = linkInfo.deadlineInfo;
    if (dl.overdue || dl.nearDeadline) {
      flags.deptKuspAlert = true;
      if (isMine) flags.myKuspAlert = true;
    }
    if (!isAdmin && !isMine) return;
    if (dl.overdue || dl.nearDeadline) {
      alerts.push({
        type: 'kusp',
        id: k.task_id,
        urgent: dl.overdue,
        title: 'КУСП № ' + k.kuspNum + ' от ' + formatDateRu(k.kuspDate) + (dl.overdue ? ' — ПРЕВЫШЕН СРОК 7 ДН.!' : ' — истекает 7-й день проверки'),
        text: dl.reason + ' (срок до ' + formatDateRu(dl.deadlineStr) + ').',
        inspector: getUserDisplayName(k.assignee_id)
      });
    }
  });

  getAllOtkaz().forEach(function(o) {
    if (o.measure60Done) return;
    const isMine = String(o.assignee_id) === String(state.vkId);
    const inForce = !!(o.forceDate && todayStr >= o.forceDate);
    if (inForce && isMine) {
      flags.myOtkazAlert = true;
      if (o.otkazSource === 'mechanism') flags.myOtkazMechAlert = true;
      else flags.myOtkazKuspAlert = true;
    }
    if (!isAdmin && !isMine) return;
    if (inForce) {
      const srcLabel = o.otkazSource === 'mechanism' ? 'по механизму ДТП' : 'по КУСП';
      alerts.push({
        type: 'otkaz',
        id: o.task_id,
        urgent: true,
        title: 'Отказник № ' + o.otkazNum + ' (' + srcLabel + ') вступил в силу — внесите меру № 60 в ФИС!',
        text: 'Вступление в силу: ' + formatDateRu(o.forceDate) + '. После внесения в ФИС нажмите «Выполнено».',
        inspector: getUserDisplayName(o.assignee_id)
      });
    }
  });

  getAllOrders().forEach(function(ord) {
    const orderText = ord.cleanDesc || ord.title || 'Письменное поручение';
    if (String(ord.assignee_id) === String(state.vkId) && !ord.completedByUser) {
      flags.myOrdersAlert = true;
      alerts.push({
        type: 'order_mine',
        id: ord.task_id,
        urgent: true,
        title: '📌 Поручение / карточка от ' + getUserDisplayName(ord.issuerId),
        text: orderText,
        inspector: getUserDisplayName(ord.assignee_id)
      });
    }
  });

  flags.deptHasAlert = flags.deptDtpAlert || flags.deptKuspAlert;
  flags.myHasAlert = flags.myDtpAlert || flags.myKuspAlert || flags.myOtkazAlert || flags.myOrdersAlert;
  updateTabAlertHighlights(flags);

  alerts.sort(function(a, b) { return (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0); });
  state.notifications = alerts;

  const badge = document.getElementById('notif-badge');
  const bellIcon = document.getElementById('notif-bell-icon');
  if (alerts.length > 0) {
    badge.textContent = alerts.length;
    badge.classList.remove('hidden');
    if (bellIcon) bellIcon.classList.add('bell-ringing');
  } else {
    badge.classList.add('hidden');
    if (bellIcon) bellIcon.classList.remove('bell-ringing');
  }

  if ('setAppBadge' in navigator) {
    if (alerts.length > 0) navigator.setAppBadge(alerts.length).catch(function() {});
    else navigator.clearAppBadge().catch(function() {});
  }
}

function requestNotifPermission() {
  if (!('Notification' in window)) return alert('Браузер не поддерживает уведомления.');
  Notification.requestPermission().then(function(perm) {
    updateNotifPermBox();
    if (perm === 'granted') alert('Уведомления включены!');
  });
}

function updateNotifPermBox() {
  const box = document.getElementById('notif-perm-box');
  if (!box) return;
  if (!('Notification' in window) || Notification.permission === 'granted') box.classList.add('hidden');
  else box.classList.remove('hidden');
}

function openNotifModal() {
  updateNotifPermBox();
  const isAdmin = isSeniorInspector();
  const container = clearBox('notif-list');

  if (!state.notifications.length) {
    container.appendChild(el('div', { className: 'meta', style: 'text-align:center; padding:24px;', text: '✅ Срочных уведомлений нет' }));
  } else {
    state.notifications.forEach(function(n) {
      container.appendChild(el('div', {
        className: 'notif-item' + (n.urgent ? ' urgent' : ''),
        onclick: function() {
          closeNotifModal();
          if (n.type === 'order_mine') {
            switchTab('my', document.getElementById('nav-btn-my'));
            switchMySubtab('orders');
          } else if (n.type === 'kusp') {
            openKuspModal(n.id);
          } else if (n.type === 'otkaz') {
            switchTab('my', document.getElementById('nav-btn-my'));
            switchMySubtab('otkaz');
            state.expandedOtkaz[n.id] = true;
            renderMyCabinet();
          } else {
            openEditModal(n.id);
          }
        }
      }, [
        el('div', { style: 'font-weight:700; font-size:14px; margin-bottom:3px;', text: (n.urgent ? '🚨 ' : '⏳ ') + n.title }),
        el('div', { style: 'font-size:13px; margin-bottom:4px;', text: n.text }),
        isAdmin ? el('div', { className: 'meta', style: 'font-size:11.5px;', text: 'Сотрудник: ' + n.inspector }) : null
      ]));
    });
  }
  document.getElementById('notif-modal').classList.remove('hidden');
}

function closeNotifModal() {
  document.getElementById('notif-modal').classList.add('hidden');
}

/* Пересылка полной информации о ДТП при удержании карточки */
function attachLongPressForward(cardEl, dtpObj) {
  let pressTimer = null;
  cardEl.addEventListener('touchstart', function(e) {
    if (!hasPerm('forward_dtp')) return;
    if (e.target.closest('button') || e.target.closest('select') || e.target.closest('input')) return;
    pressTimer = setTimeout(function() {
      triggerHaptic(30);
      openForwardDtpDialog(dtpObj);
    }, 550);
  }, { passive: true });
  cardEl.addEventListener('touchend', function() { clearTimeout(pressTimer); });
  cardEl.addEventListener('touchmove', function() { clearTimeout(pressTimer); });
}

function openForwardDtpDialog(dtpObj) {
  if (!hasPerm('forward_dtp')) return alert('У вас нет права на пересылку карточек ДТП.');
  const candidates = state.users.filter(function(u) { return String(u.vk_id) !== String(state.vkId); });
  if (!candidates.length) return alert('Нет других сотрудников для отправки.');

  const listPrompt = candidates.map(function(u, idx) {
    return (idx + 1) + '. ' + getCleanUserName(u) + ' (ID: ' + u.vk_id + ')';
  }).join('\n');

  const choice = prompt('📤 Переслать карточку ДТП № ' + dtpObj.dtpNum + ' сотруднику.\nВведите номер из списка:\n\n' + listPrompt);
  if (!choice) return;
  const targetUser = candidates[parseInt(choice, 10) - 1];
  if (!targetUser) return alert('Неверный номер сотрудника.');

  const summary = [
    '🚓 ПЕРЕДАЧА КАРТОЧКИ ДТП № ' + dtpObj.dtpNum + ' от ' + formatDateRu(dtpObj.dtpDate),
    '📍 Место ДТП: ' + dtpObj.place,
    dtpObj.kuspNumText ? ('📋 КУСП № ' + dtpObj.kuspNumText + ' от ' + formatDateRu(dtpObj.kuspDateText)) : '',
    dtpObj.initNum ? ('📄 Определение о возб. № ' + dtpObj.initNum + ' от ' + formatDateRu(dtpObj.initDate)) : '',
    '⚖️ Этап (ч. 2 ст. 12.27): ' + dtpObj.trueStatus,
    '🚗 Механизм ДТП: ' + dtpObj.mechStatus + ' (' + dtpObj.mechDecision + ')',
    dtpObj.cleanDesc ? ('📝 Фабула: ' + dtpObj.cleanDesc) : ''
  ].filter(Boolean).join('\n');

  const todayStr = getTodayLocalStr();
  const metaObj = {
    recordType: 'order',
    orderType: 'dtp_forward',
    orderDate: todayStr,
    issuerId: state.vkId,
    completedByUser: false,
    completedAt: ''
  };

  postAPI({
    action: 'add_task',
    status: 'Поручено',
    data: {
      title: 'Карточка ДТП № ' + dtpObj.dtpNum,
      assignee_id: targetUser.vk_id,
      priority: 'high',
      deadline: todayStr,
      project: '__ORDER__',
      link: '',
      description: summary + '\n|||DTP_META:' + JSON.stringify(metaObj)
    }
  }, function() {
    alert('✅ Вся информация по ДТП № ' + dtpObj.dtpNum + ' отправлена сотруднику: ' + getCleanUserName(targetUser));
  });
}
function getUserProfileExtra(vkId) {
  try {
    const raw = localStorage.getItem('pwa_profile_extra_' + vkId);
    return raw ? JSON.parse(raw) : {};
  } catch (e) {
    return {};
  }
}

function saveUserProfileExtra(vkId, extraObj) {
  try { localStorage.setItem('pwa_profile_extra_' + vkId, JSON.stringify(extraObj)); } catch (e) {}
}

function getUserAvatarUrl(u) {
  if (!u) return '';
  if (u.avatar) return u.avatar;
  return getUserProfileExtra(u.vk_id).avatar || '';
}

function getUserAboutText(u) {
  if (!u) return '';
  if (u.about) return u.about;
  return getUserProfileExtra(u.vk_id).about || '';
}

function buildAvatarNode(u, baseClass, extraStyle) {
  const cleanName = getCleanUserName(u);
  const avatarUrl = getUserAvatarUrl(u);
  const props = { className: baseClass };
  if (extraStyle) props.style = extraStyle;

  if (avatarUrl) {
    const img = el('img', {
      className: 'avatar-img',
      src: avatarUrl,
      alt: cleanName,
      onerror: function() {
        this.remove();
        node.textContent = getInitials(cleanName);
      }
    });
    const node = el('div', props, [img]);
    return node;
  }
  props.text = getInitials(cleanName);
  return el('div', props);
}

async function init() {
  const savedTheme = localStorage.getItem('pwa_theme');
  if (savedTheme === 'dark' || (!savedTheme && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.body.classList.add('dark');
  }

  const curMonth = getTodayLocalStr().slice(0, 7);
  document.getElementById('filter-month').value = curMonth;
  document.getElementById('workload-month').value = curMonth;

  setupSwipeNavigation();

  window.addEventListener('online', function() {
    setOfflineBadge(false);
    if (state.vkId) loadData(true);
  });
  window.addEventListener('offline', function() { setOfflineBadge(true); });

  const savedUserId = localStorage.getItem('pwa_user_id');
  const savedUserPass = localStorage.getItem('pwa_user_pass') || '';
  if (savedUserId) {
    state.vkId = savedUserId;
    state.password = savedUserPass;
    await loadData(false);
  } else {
    showLoginScreen('');
  }
}

function setupSwipeNavigation() {
  let touchStartX = 0;
  let touchStartY = 0;
  const wrapper = document.getElementById('swipe-wrapper');
  wrapper.addEventListener('touchstart', function(e) {
    if (e.target.closest('.stories-bar') || e.target.closest('.chips-row') || e.target.closest('.roster-wrap')) {
      touchStartX = 0;
      return;
    }
    touchStartX = e.changedTouches[0].screenX;
    touchStartY = e.changedTouches[0].screenY;
  }, { passive: true });

  wrapper.addEventListener('touchend', function(e) {
    if (!touchStartX || !state.currentUser) return;
    const dx = e.changedTouches[0].screenX - touchStartX;
    const dy = e.changedTouches[0].screenY - touchStartY;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      const tabs = [
        { id: 'tasks', btnId: 'nav-btn-tasks' },
        { id: 'my', btnId: 'nav-btn-my' },
        { id: 'workload', btnId: 'nav-btn-workload' },
        { id: 'schedule', btnId: 'nav-btn-schedule' }
      ];
      if (canOpenManageTab()) tabs.push({ id: 'manage', btnId: 'nav-manage' });

      const curIdx = tabs.findIndex(function(t) { return t.id === state.activeTab; });
      if (dx < 0 && curIdx < tabs.length - 1) {
        switchTab(tabs[curIdx + 1].id, document.getElementById(tabs[curIdx + 1].btnId));
      } else if (dx > 0 && curIdx > 0) {
        switchTab(tabs[curIdx - 1].id, document.getElementById(tabs[curIdx - 1].btnId));
      }
    }
    touchStartX = 0;
  }, { passive: true });
}

function toggleTheme() {
  const isDark = document.body.classList.toggle('dark');
  localStorage.setItem('pwa_theme', isDark ? 'dark' : 'light');
  triggerHaptic(12);
}

function showLoginScreen(errorMsg) {
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('bottom-nav').classList.add('hidden');
  document.getElementById('btn-notifs').classList.add('hidden');
  document.getElementById('btn-refresh').classList.add('hidden');
  document.getElementById('btn-logout').classList.add('hidden');
  document.querySelectorAll('.tab-content').forEach(function(node) { node.classList.remove('active'); });

  const errEl = document.getElementById('login-error');
  if (errorMsg) {
    errEl.textContent = errorMsg;
    errEl.classList.remove('hidden');
    triggerShake('login-pass-input');
  } else {
    errEl.classList.add('hidden');
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const inputId = document.getElementById('login-id-input').value.trim();
  const inputPass = document.getElementById('login-pass-input').value.trim();
  if (!inputId) return;
  state.vkId = inputId;
  state.password = inputPass;
  await loadData(false);
}

function logout() {
  if (!confirm('Выйти из аккаунта?')) return;
  localStorage.removeItem('pwa_user_id');
  localStorage.removeItem('pwa_user_pass');
  state.vkId = null;
  state.password = '';
  state.currentUser = null;
  state.tasks = [];
  document.getElementById('login-id-input').value = '';
  document.getElementById('login-pass-input').value = '';
  showLoginScreen('');
}

function applyLoadedState(data) {
  document.getElementById('login-screen').classList.add('hidden');

  const usersWithExtras = (data.users || []).map(function(u) {
    const extra = getUserProfileExtra(u.vk_id);
    return Object.assign({}, u, {
      full_name: extra.full_name || u.full_name,
      phone: extra.phone || u.phone || '',
      avatar: extra.avatar || u.avatar || '',
      about: extra.about || u.about || '',
      permissions: extra.permissions || u.permissions || null
    });
  });

  const meExtra = getUserProfileExtra(data.user.vk_id);
  state.currentUser = Object.assign({}, data.user, {
    full_name: meExtra.full_name || data.user.full_name,
    phone: meExtra.phone || data.user.phone || '',
    avatar: meExtra.avatar || data.user.avatar || '',
    about: meExtra.about || data.user.about || '',
    permissions: meExtra.permissions || data.user.permissions || null
  });
  state.users = sortUsersBySavedOrder(usersWithExtras);
  state.tasks = data.tasks || [];
  state.schedule = data.schedule || [];

  document.getElementById('bottom-nav').classList.remove('hidden');
  document.getElementById('btn-notifs').classList.remove('hidden');
  document.getElementById('btn-refresh').classList.remove('hidden');
  document.getElementById('btn-logout').classList.remove('hidden');

  if (!document.querySelector('.tab-content.active')) {
    switchTab('tasks', document.getElementById('nav-btn-tasks'));
  }

  const canDtp = hasPerm('create_dtp');
  const canKusp = hasPerm('create_kusp');
  const canOtkaz = hasPerm('manage_otkaz');
  ['btn-add-dtp-dept', 'btn-add-dtp-my'].forEach(function(id) {
    const b = document.getElementById(id);
    if (b) b.classList.toggle('hidden', !canDtp);
  });
  ['btn-add-kusp-dept', 'btn-add-kusp-my'].forEach(function(id) {
    const b = document.getElementById(id);
    if (b) b.classList.toggle('hidden', !canKusp);
  });
  const btnOtkaz = document.getElementById('btn-add-otkaz-my');
  if (btnOtkaz) btnOtkaz.classList.toggle('hidden', !canOtkaz);

  const navManage = document.getElementById('nav-manage');
  if (navManage) navManage.classList.toggle('hidden', !canOpenManageTab());

  renderActiveAndGlobalViews();
}

function renderActiveAndGlobalViews() {
  populateUserSelects();
  checkAllNotifications();

  if (state.activeTab === 'tasks') {
    renderStories();
    renderDeptTodayBanner();
    if (state.deptSubtab === 'dtp') renderTasks();
    else renderDeptKusp();
  } else if (state.activeTab === 'my') {
    renderMyCabinet();
  } else if (state.activeTab === 'workload') {
    renderWorkload();
    renderAnalyticsDashboard();
  } else if (state.activeTab === 'schedule') {
    renderSchedule();
  } else if (state.activeTab === 'manage') {
    renderManageTab();
  }
}

async function loadData(silentBackground) {
  const cached = loadCacheSnapshot(state.vkId);
  if (cached && cached.user && !silentBackground) {
    applyLoadedState(cached);
    silentBackground = true;
  } else if (!state.tasks.length && !silentBackground) {
    renderSkeletons('tasks-list', 4);
    renderSkeletons('my-dtp-list', 3);
  } else if (!silentBackground) {
    showLoader(true);
  }

  try {
    const url = API_URL + '?vk_id=' + encodeURIComponent(state.vkId) + '&password=' + encodeURIComponent(state.password || '');
    const res = await fetch(url);
    const data = await res.json();
    setOfflineBadge(false);

    if (!data.access) {
      localStorage.removeItem('pwa_user_id');
      localStorage.removeItem('pwa_user_pass');
      showLoginScreen(data.error || 'Неверный ID или пароль инспектора.');
      showLoader(false);
      return;
    }

    localStorage.setItem('pwa_user_id', state.vkId);
    localStorage.setItem('pwa_user_pass', state.password || '');
    applyLoadedState(data);
    saveCacheSnapshot();
  } catch (err) {
    setOfflineBadge(true);
    if (!cached && !state.currentUser) {
      alert('Нет соединения с сервером и отсутствует сохранённый кэш: ' + err.message);
    }
  }
  showLoader(false);
}

async function postAPI(payload, afterReloadCallback, optimisticFn) {
  payload.vk_id = state.vkId;
  const prevTasksSnapshot = state.tasks.slice();

  if (typeof optimisticFn === 'function') {
    optimisticFn();
    renderActiveAndGlobalViews();
    saveCacheSnapshot();
    triggerHaptic(18);
  } else {
    showLoader(true);
  }

  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    const result = await res.json();
    if (result.error) throw new Error(result.error);
    setOfflineBadge(false);

    if (typeof optimisticFn === 'function') {
      loadData(true);
    } else {
      triggerHaptic(18);
      await loadData(false);
    }
    if (typeof afterReloadCallback === 'function') {
      afterReloadCallback(result);
    }
  } catch (err) {
    if (typeof optimisticFn === 'function') {
      state.tasks = prevTasksSnapshot;
      renderActiveAndGlobalViews();
    }
    alert('Ошибка синхронизации с сервером: ' + err.message);
    showLoader(false);
  }
}
function getInitials(name) {
  if (!name) return '👤';
  const clean = name.replace(/\(?\+?\d[\d\-\(\)\s]{8,}\d\)?/g, '').trim();
  const parts = clean.split(/\s+/);
  return parts.length > 1 ? (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase() : clean.slice(0, 2).toUpperCase();
}

function renderStories() {
  const dutyDate = getDutyDateStr();
  const selectedUser = state.deptSubtab === 'dtp'
    ? document.getElementById('filter-user').value
    : document.getElementById('kusp-filter-user').value;
  const icons = { duty: '🚓', training: '📚', shooting: '🎯', phd: '🧹', sick: '🏥', day_off: '⚪', vacation: '🌴', important: '⭐' };
  const bar = clearBox('stories-bar');
  if (!bar) return;

  bar.appendChild(el('div', { className: 'story-item', onclick: function() { filterByStory(''); } }, [
    el('div', { className: 'story-ring' + (!selectedUser ? ' active-filter' : '') }, [
      el('div', { className: 'story-avatar', text: 'Все' })
    ]),
    el('div', { className: 'story-name', text: 'Все' })
  ]));

  state.users.forEach(function(u) {
    const cleanName = getCleanUserName(u);
    const todayEvent = state.schedule.find(function(s) {
      return String(s.vk_id) === String(u.vk_id) && normalizeDateStr(s.date) === dutyDate;
    });
    const isDuty = todayEvent && todayEvent.type === 'duty';
    const isSelected = String(selectedUser) === String(u.vk_id);
    const ringClass = isSelected ? 'active-filter' : (isDuty ? 'duty' : '');

    const avatarNode = buildAvatarNode(u, 'story-avatar');
    if (todayEvent) {
      avatarNode.appendChild(el('span', { className: 'story-badge', text: icons[todayEvent.type] || '' }));
    }

    bar.appendChild(el('div', { className: 'story-item', onclick: function() { filterByStory(u.vk_id); } }, [
      el('div', { className: 'story-ring ' + ringClass }, [avatarNode]),
      el('div', { className: 'story-name', text: cleanName.split(' ')[0] })
    ]));
  });
}

function renderDeptTodayBanner() {
  const box = clearBox('dept-today-banner');
  if (!box) return;

  const dutyDate = getDutyDateStr();
  const todayStr = getTodayLocalStr();
  const dutyEvents = state.schedule.filter(function(s) { return normalizeDateStr(s.date) === dutyDate; });
  const todayEvents = state.schedule.filter(function(s) { return normalizeDateStr(s.date) === todayStr; });

  const dutyNames = dutyEvents
    .filter(function(s) { return s.type === 'duty'; })
    .map(function(s) { return getUserDisplayName(s.vk_id); });

  const eventLabels = {
    training: '📚 День занятий',
    shooting: '🎯 Стрельбы',
    phd: '🧹 ПХД',
    important: '⭐ Важное событие'
  };

  const deptEvents = todayEvents
    .filter(function(s) { return eventLabels[s.type]; })
    .map(function(s) { return eventLabels[s.type] + (s.comment ? ' (' + s.comment + ')' : ''); });

  const badges = [
    el('span', {
      className: 'badge type-duty',
      text: '🚓 Дежурный (с 09:00 ' + formatDateRu(dutyDate) + '): ' + (dutyNames.length ? dutyNames.join(', ') : 'не назначен')
    })
  ];

  deptEvents.forEach(function(evText) {
    badges.push(el('span', { className: 'badge type-training', text: evText }));
  });

  if (!deptEvents.length) {
    badges.push(el('span', { className: 'tag', text: '📅 Событий отдела на сегодня нет' }));
  }

  box.appendChild(el('div', { className: 'row', style: 'gap: 6px; flex-wrap: wrap;' }, badges));
}

function filterByStory(userId) {
  triggerHaptic(10);
  const selId = state.deptSubtab === 'dtp' ? 'filter-user' : 'kusp-filter-user';
  const select = document.getElementById(selId);
  select.value = (select.value === String(userId)) ? '' : userId;
  renderStories();
  if (state.deptSubtab === 'dtp') renderTasks();
  else renderDeptKusp();
}

function populateUserSelects() {
  ['filter-user', 'kusp-filter-user', 't-assignee', 'k-assignee', 'ord-assignee'].forEach(function(selId) {
    const sel = document.getElementById(selId);
    if (!sel) return;
    const prevVal = sel.value;
    clearBox(selId);
    if (selId === 'filter-user' || selId === 'kusp-filter-user') {
      sel.appendChild(el('option', { value: '', text: 'Все сотрудники' }));
    }
    state.users.forEach(function(u) {
      sel.appendChild(el('option', { value: u.vk_id, text: getCleanUserName(u) }));
    });
    if (prevVal) sel.value = prevVal;
  });
}

function switchDeptSubtab(sub) {
  triggerHaptic(10);
  state.deptSubtab = sub;
  document.getElementById('dept-part-dtp').classList.toggle('hidden', sub !== 'dtp');
  document.getElementById('dept-part-kusp').classList.toggle('hidden', sub !== 'kusp');
  document.getElementById('dept-sub-btn-dtp').classList.toggle('active', sub === 'dtp');
  document.getElementById('dept-sub-btn-kusp').classList.toggle('active', sub === 'kusp');
  renderStories();
  if (sub === 'dtp') renderTasks();
  else renderDeptKusp();
}

function setDtpQuickFilter(type, btn) {
  triggerHaptic(10);
  state.dtpQuickFilter = type;
  state.dtpPageSize = PAGE_LIMIT;
  document.querySelectorAll('#dept-part-dtp .chip').forEach(function(c) { c.classList.remove('active'); });
  btn.classList.add('active');
  renderTasks();
}

function setKuspQuickFilter(type, btn) {
  triggerHaptic(10);
  state.kuspQuickFilter = type;
  state.kuspPageSize = PAGE_LIMIT;
  document.querySelectorAll('#dept-part-kusp .chip').forEach(function(c) { c.classList.remove('active'); });
  btn.classList.add('active');
  renderDeptKusp();
}

function updateRecordChecklist(taskId, itemKey, field, val) {
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
  if (!raw) return;
  const parsed = parseRecord(raw);

  const nextChecklist = Object.assign({}, parsed.checklist);
  const prevItem = nextChecklist[itemKey] || { done: false, verified: false, remark: '' };
  nextChecklist[itemKey] = Object.assign({}, prevItem);
  nextChecklist[itemKey][field] = val;

  const marker = '|||DTP_META:';
  const parts = String(raw.description || '').split(marker);
  let metaObj = {};
  try { metaObj = JSON.parse(parts[1] || '{}'); } catch (e) {}
  metaObj.checklist = nextChecklist;
  const fullDesc = (parsed.cleanDesc + '\n|||DTP_META:' + JSON.stringify(metaObj)).trim();

  postAPI({
    action: 'update_task',
    task_id: taskId,
    status: raw.status,
    data: {
      title: raw.title,
      assignee_id: raw.assignee_id,
      priority: raw.priority || 'medium',
      deadline: raw.deadline,
      project: raw.project,
      link: '',
      description: fullDesc
    }
  }, null, function() {
    raw.description = fullDesc;
  });
}

function verifyRecordChecklist(taskId, itemKey, verifiedBool, remarkStr) {
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
  if (!raw) return;
  const parsed = parseRecord(raw);

  const nextChecklist = Object.assign({}, parsed.checklist);
  const prevItem = nextChecklist[itemKey] || { done: false, verified: false, remark: '' };
  nextChecklist[itemKey] = {
    done: !!prevItem.done,
    verified: !!verifiedBool,
    remark: remarkStr || ''
  };

  const marker = '|||DTP_META:';
  const parts = String(raw.description || '').split(marker);
  let metaObj = {};
  try { metaObj = JSON.parse(parts[1] || '{}'); } catch (e) {}
  metaObj.checklist = nextChecklist;
  const fullDesc = (parsed.cleanDesc + '\n|||DTP_META:' + JSON.stringify(metaObj)).trim();

  postAPI({
    action: 'update_task',
    task_id: taskId,
    status: raw.status,
    data: {
      title: raw.title,
      assignee_id: raw.assignee_id,
      priority: raw.priority || 'medium',
      deadline: raw.deadline,
      project: raw.project,
      link: '',
      description: fullDesc
    }
  }, null, function() {
    raw.description = fullDesc;
  });
}

/* КАРТОЧКА ДТП (со вкладками «ч. 2 ст. 12.27» и «Механизм ДТП») */
function buildDtpCardNode(t, contextMode) {
  const inspectorName = getUserDisplayName(t.assignee_id);
  const isExpanded = !!state.expandedDtp[t.task_id];
  const activeInnerTab = state.dtpCardTab[t.task_id] || 'main';
  const isDone = t.trueStatus === 'Дело Завершено' || t.trueStatus === 'Окончено';
  const isOverdue = (t.koapExceeded || t.mechUrgent) && !isDone;
  const allowedToEdit = canEditDtpRecord(t.assignee_id);
  const links = getLinkedRecordsForDtp(t);
  const kuspLabel = t.kuspNumText || (links.linkedKusp ? links.linkedKusp.kuspNum : '');
  const kuspSub = kuspLabel ? (' • КУСП № ' + kuspLabel) : '';

  const headerRow = el('div', {
    className: 'compact-dtp-header',
    onclick: function() {
      state.expandedDtp[t.task_id] = !state.expandedDtp[t.task_id];
      if (contextMode === 'my') renderMyCabinet();
      else renderTasks();
    }
  }, [
    el('div', { style: 'min-width:0; flex:1;' }, [
      el('div', { className: 'compact-place-title', text: '📍 ' + t.place }),
      el('div', {
        className: 'compact-sub-meta',
        text: 'ДТП № ' + t.dtpNum + ' от ' + formatDateRu(t.dtpDate) + kuspSub + ' • ' + inspectorName
      })
    ]),
    el('div', { className: 'row', style: 'gap:6px; flex-shrink:0;' }, [
      el('span', { className: 'koap-badge' + (isOverdue ? ' exceeded' : (isDone ? ' success' : '')), text: t.trueStatus }),
      el('span', { style: 'font-size:12px; color:var(--text-meta); padding:0 4px;', text: isExpanded ? '▲' : '▼' })
    ])
  ]);

  const cardChildren = [
    headerRow,
    buildTimelinePill(t.koapProgress, isOverdue, isDone)
  ];

  if (isExpanded) {
    const innerTabs = el('div', { className: 'dtp-inner-tabs' }, [
      el('button', {
        type: 'button',
        className: 'dtp-inner-tab-btn' + (activeInnerTab === 'main' ? ' active' : ''),
        text: '⚖️ ч. 2 ст. 12.27 (' + t.trueStatus + ')',
        onclick: function() {
          state.dtpCardTab[t.task_id] = 'main';
          renderActiveAndGlobalViews();
        }
      }),
      el('button', {
        type: 'button',
        className: 'dtp-inner-tab-btn' + (activeInnerTab === 'mech' ? ' active' : '') + (t.mechUrgent ? ' has-alert-dot' : ''),
        text: '🚗 Механизм ДТП (' + t.mechStatus + ')',
        onclick: function() {
          state.dtpCardTab[t.task_id] = 'mech';
          renderActiveAndGlobalViews();
        }
      })
    ]);

    let tabBody = null;
    if (activeInnerTab === 'main') {
      const checklistNode = buildChecklistWidget(
        DTP_STAGE_CHECKLISTS[t.trueStatus] || [],
        t.checklist,
        allowedToEdit,
        function(key, val) { updateRecordChecklist(t.task_id, key, 'done', val); },
        function(key, ver, rem) { verifyRecordChecklist(t.task_id, key, ver, rem); }
      );

      let decisionInfo = 'В производстве';
      if (t.trueStatus === 'Составлен протокол и направлен в суд' || t.trueStatus === 'Рассмотрено судом' || t.trueStatus === 'Материал возвращен на доработку' || t.art1227ProtNum) {
        decisionInfo = 'Протокол № ' + (t.art1227ProtNum || '—') + ' от ' + formatDateRu(t.art1227ProtDate);
        if (t.courtPenalty) {
          decisionInfo += ' • Суд (' + formatDateRu(t.courtDate) + '): ' + t.courtPenalty;
        }
      } else if (t.trueStatus === 'Материал прекращен' || t.art1227StopNum) {
        decisionInfo = 'Постановление о прекращении № ' + (t.art1227StopNum || '—') + ' от ' + formatDateRu(t.art1227StopDate) + (t.art1227Clause ? ' (' + t.art1227Clause + ')' : '');
      }

      tabBody = el('div', null, [
        t.koapAdvice ? el('div', { className: 'koap-advice-banner', text: '⚠️ ' + t.koapAdvice }) : null,
        el('div', { className: 'stages-compare-box' }, [
          el('div', { className: 'stage-col' }, [
            el('div', { className: 'dtp-field-label', text: 'Статус карточки ДТП' }),
            el('div', { style: 'font-weight:800; font-size:13.5px;', text: t.trueStatus })
          ]),
          el('div', { className: 'stage-col' + (t.koapExceeded && !isDone ? ' mismatch' : '') }, [
            el('div', { className: 'dtp-field-label', text: 'Статус по КоАП РФ' }),
            el('div', { style: 'font-weight:800; font-size:13.5px; color:' + (t.koapExceeded && !isDone ? 'var(--danger)' : 'var(--text)'), text: t.koapStatus }),
            el('div', { className: 'meta', style: 'font-size:11px;', text: t.koapReason })
          ])
        ]),
        el('div', { className: 'dtp-grid' }, [
          el('div', null, [
            el('div', { className: 'dtp-field-label', text: 'КУСП (номер и дата)' }),
            el('div', { className: 'dtp-field-val', text: kuspLabel ? ('№ ' + kuspLabel + ' от ' + formatDateRu(t.kuspDateText || (links.linkedKusp && links.linkedKusp.kuspDate))) : '—' })
          ]),
          el('div', null, [
            el('div', { className: 'dtp-field-label', text: 'Определение о возбуждении' }),
            el('div', { className: 'dtp-field-val', text: (t.initNum ? ('№ ' + t.initNum + ' от ') : 'от ') + formatDateRu(t.initDate) })
          ]),
          el('div', { style: 'grid-column: span 2;' }, [
            el('div', { className: 'dtp-field-label', text: 'Решение по ч. 2 ст. 12.27 КоАП РФ' }),
            el('div', { className: 'dtp-field-val', text: decisionInfo })
          ]),
          el('div', null, [
            el('div', { className: 'dtp-field-label', text: '1 мес. расследования' }),
            el('div', { className: 'dtp-field-val', text: 'до ' + formatDateRu(t.oneMonthEnd) })
          ]),
          el('div', null, [
            el('div', { className: 'dtp-field-label', text: 'Срок давности (90 дн.)' }),
            el('div', { className: 'dtp-field-val', text: formatDateRu(t.day90End) })
          ])
        ]),
        checklistNode
      ]);
    } else {
      const mechChecklistNode = buildChecklistWidget(
        MECH_STAGE_CHECKLISTS[t.mechStatus] || [],
        t.checklist,
        allowedToEdit,
        function(key, val) { updateRecordChecklist(t.task_id, key, 'done', val); },
        function(key, ver, rem) { verifyRecordChecklist(t.task_id, key, ver, rem); }
      );

      let mechDocSummary = t.mechDecision || 'Решение не принято';
      if (t.mechDocNum) mechDocSummary += ' № ' + t.mechDocNum + ' от ' + formatDateRu(t.mechDocDate);
      if (t.mechClause) mechDocSummary += ' (' + t.mechClause + ')';

      tabBody = el('div', null, [
        t.mechWarning ? el('div', { className: 'koap-advice-banner', text: '⚠️ ' + t.mechWarning }) : null,
        el('div', { className: 'dtp-grid' }, [
          el('div', null, [
            el('div', { className: 'dtp-field-label', text: 'Статус механизма ДТП' }),
            el('div', { className: 'dtp-field-val', text: t.mechStatus })
          ]),
          el('div', null, [
            el('div', { className: 'dtp-field-label', text: 'Срок давности (60 дн.)' }),
            el('div', { className: 'dtp-field-val', text: 'до ' + formatDateRu(t.day60End) })
          ]),
          t.mechInitNum ? el('div', { style: 'grid-column: span 2;' }, [
            el('div', { className: 'dtp-field-label', text: 'Определение о возбуждении (механизм)' }),
            el('div', { className: 'dtp-field-val', text: '№ ' + t.mechInitNum + ' от ' + formatDateRu(t.mechInitDate) })
          ]) : null,
          el('div', { style: 'grid-column: span 2;' }, [
            el('div', { className: 'dtp-field-label', text: 'Принятое решение по механизму' }),
            el('div', { className: 'dtp-field-val', text: mechDocSummary })
          ])
        ]),
        links.linkedMechOtkaz ? el('div', {
          className: 'linked-case-box',
          text: '🔗 Отказник по механизму ДТП № ' + links.linkedMechOtkaz.otkazNum + ' (в силе с ' + formatDateRu(links.linkedMechOtkaz.forceDate) + ')'
        }) : null,
        mechChecklistNode
      ]);
    }

    cardChildren.push(el('div', {
      className: 'compact-dtp-details',
      onclick: function(e) { e.stopPropagation(); }
    }, [
      innerTabs,
      tabBody,
      t.cleanDesc ? el('p', { style: 'font-size:13.5px; margin:6px 0 10px 0; white-space:pre-line;', text: t.cleanDesc }) : null,
      el('div', { className: 'row', style: 'justify-content:space-between; gap:8px;' }, [
        hasPerm('forward_dtp') ? el('button', {
          className: 'small secondary',
          text: '📤 Переслать',
          onclick: function() { openForwardDtpDialog(t); }
        }) : el('span'),
        allowedToEdit ? el('button', {
          className: 'small secondary',
          text: '✎ Редактировать дело / механизм',
          onclick: function() { openEditModal(t.task_id); }
        }) : el('span', { className: 'meta', style: 'font-size:11.5px;', text: '🔒 Только просмотр' })
      ])
    ]));
  }

  const cardEl = el('div', { className: 'card compact-dtp-card' + getDtpStatusCardClass(t) }, cardChildren);
  attachLongPressForward(cardEl, t);
  return cardEl;
}
/* КАРТОЧКА КУСП */
function buildKuspCardNode(k, contextMode) {
  const inspectorName = getUserDisplayName(k.assignee_id);
  const linkInfo = getKuspLinkedState(k);
  const dl = linkInfo.deadlineInfo;
  const isDone = linkInfo.effectiveStage === 'Дело Завершено';
  const allowedToEdit = canEditKuspRecord(k.assignee_id);
  const isExpanded = !!state.expandedKusp[k.task_id];

  const headerRow = el('div', {
    className: 'compact-dtp-header',
    onclick: function() {
      state.expandedKusp[k.task_id] = !state.expandedKusp[k.task_id];
      if (contextMode === 'my') renderMyCabinet();
      else renderDeptKusp();
    }
  }, [
    el('div', { style: 'min-width:0; flex:1;' }, [
      el('div', { className: 'compact-place-title', text: '📋 КУСП № ' + k.kuspNum + ' от ' + formatDateRu(k.kuspDate) }),
      el('div', {
        className: 'compact-sub-meta',
        text: inspectorName + ' • Срок 7 дн. до ' + formatDateRu(dl.deadlineStr) + ' • ' + dl.reason
      })
    ]),
    el('div', { className: 'row', style: 'gap:6px; flex-shrink:0;' }, [
      el('span', {
        className: 'koap-badge' + (dl.overdue ? ' exceeded' : (isDone ? ' success' : '')),
        text: linkInfo.effectiveStage
      }),
      el('span', { style: 'font-size:12px; color:var(--text-meta); padding:0 4px;', text: isExpanded ? '▲' : '▼' })
    ])
  ]);

  const cardChildren = [
    headerRow,
    buildTimelinePill(dl.progressPct, dl.overdue, isDone)
  ];

  if (isExpanded) {
    let linkTag = null;
    if (linkInfo.linkedDtp) {
      linkTag = el('span', {
        className: 'koap-badge success',
        style: 'cursor:pointer; margin-bottom:8px;',
        text: '🔗 Возбуждено ДТП № ' + linkInfo.linkedDtp.dtpNum + ' от ' + formatDateRu(linkInfo.linkedDtp.dtpDate) + ' (открыть ↗)',
        onclick: function() {
          if (contextMode === 'my') switchMySubtab('dtp');
          else switchDeptSubtab('dtp');
          state.expandedDtp[linkInfo.linkedDtp.task_id] = true;
          renderActiveAndGlobalViews();
        }
      });
    } else if (linkInfo.linkedOtkaz) {
      linkTag = el('span', {
        className: 'koap-badge success',
        style: 'margin-bottom:8px;',
        text: '🔗 Отказник по КУСП № ' + linkInfo.linkedOtkaz.otkazNum + ' (в силе с ' + formatDateRu(linkInfo.linkedOtkaz.forceDate) + ')'
      });
    }

    const kuspChecklistNode = buildChecklistWidget(
      KUSP_CHECKLIST_BY_DECISION[k.kuspDecision] || [],
      k.checklist,
      allowedToEdit,
      function(key, val) { updateRecordChecklist(k.task_id, key, 'done', val); },
      function(key, ver, rem) { verifyRecordChecklist(k.task_id, key, ver, rem); }
    );

    cardChildren.push(el('div', {
      className: 'compact-dtp-details',
      onclick: function(e) { e.stopPropagation(); }
    }, [
      dl.overdue ? el('div', { className: 'koap-advice-banner', text: '⚠️ ' + dl.reason }) : null,
      linkTag,
      el('div', { className: 'dtp-grid' }, [
        el('div', null, [el('div', { className: 'dtp-field-label', text: 'Исполнитель' }), el('div', { className: 'dtp-field-val', text: inspectorName })]),
        el('div', null, [el('div', { className: 'dtp-field-label', text: 'Срок проверки (7 дн.)' }), el('div', { className: 'dtp-field-val', text: 'до ' + formatDateRu(dl.deadlineStr) })]),
        el('div', { style: 'grid-column: span 2;' }, [
          el('div', { className: 'dtp-field-label', text: 'Решение по КУСП' }),
          el('div', {
            className: 'dtp-field-val',
            text: k.kuspDecision + (k.kuspDecNum ? (' (опр. № ' + k.kuspDecNum + ' от ' + formatDateRu(k.kuspDecDate) + ')') : '')
          })
        ])
      ]),
      kuspChecklistNode,
      k.cleanDesc ? el('p', { style: 'font-size:13.5px; margin:6px 0 10px 0; white-space:pre-line;', text: k.cleanDesc }) : null,
      el('div', { className: 'row', style: 'justify-content:flex-end;' }, [
        allowedToEdit
          ? el('button', { className: 'small secondary', text: '✎ Редактировать / Принять решение', onclick: function() { openKuspModal(k.task_id); } })
          : el('span', { className: 'meta', style: 'font-size:11.5px;', text: '🔒 Только просмотр' })
      ])
    ]));
  }

  const cardCls = 'card compact-dtp-card ' + (isDone ? 'status-done-green' : 'status-kusp-accent') + (dl.overdue ? ' urgent-blink' : (dl.nearDeadline ? ' urgent-border' : ''));
  return el('div', { className: cardCls }, cardChildren);
}

/* КАРТОЧКА ОТКАЗНИКА (с кнопкой «✅ Выполнено (мера № 60 внесена)») */
function buildOtkazCardNode(o) {
  const todayStr = getTodayLocalStr();
  const inForce = !!(o.forceDate && todayStr >= o.forceDate);
  const needControl = inForce && !o.measure60Done;
  const isExpanded = !!state.expandedOtkaz[o.task_id];
  const isMech = o.otkazSource === 'mechanism';
  const allowedToEdit = canEditOtkazRecord(o.assignee_id);

  let parentLabel = o.parentNum || '—';
  if (isMech && o.linkedDtpId) {
    const dObj = getAllDtp().find(function(d) { return String(d.task_id) === String(o.linkedDtpId); });
    if (dObj) parentLabel = 'ДТП № ' + dObj.dtpNum + ' от ' + formatDateRu(dObj.dtpDate);
  } else if (!isMech && o.linkedKuspId) {
    const kObj = getAllKusp().find(function(k) { return String(k.task_id) === String(o.linkedKuspId); });
    if (kObj) parentLabel = 'КУСП № ' + kObj.kuspNum + ' от ' + formatDateRu(kObj.kuspDate);
  }

  let progressPct = 100;
  if (!inForce && o.issueDate && o.forceDate) {
    const start = new Date((o.handDate || o.issueDate) + 'T00:00:00');
    const end = new Date(o.forceDate + 'T00:00:00');
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const total = Math.max(1, Math.round((end - start) / (1000 * 60 * 60 * 24)));
    const passed = Math.max(0, Math.round((now - start) / (1000 * 60 * 60 * 24)));
    progressPct = Math.min(100, Math.round((passed / total) * 100));
  }

  const sourceTitle = isMech
    ? ('🚗 Отказник № ' + o.otkazNum + ' (механизм ' + parentLabel + ')')
    : ('📋 Отказник № ' + o.otkazNum + ' (' + parentLabel + ')');

  let badgeText = 'Ожидает 10 сут.';
  let badgeCls = 'koap-badge';
  if (o.measure60Done) {
    badgeText = '✅ Мера № 60 внесена';
    badgeCls = 'koap-badge success';
  } else if (inForce) {
    badgeText = 'Мера № 60 в ФИС';
    badgeCls = 'koap-badge exceeded';
  }

  const headerRow = el('div', {
    className: 'compact-dtp-header',
    onclick: function() {
      state.expandedOtkaz[o.task_id] = !state.expandedOtkaz[o.task_id];
      renderMyCabinet();
    }
  }, [
    el('div', { style: 'min-width:0; flex:1;' }, [
      el('div', { className: 'compact-place-title', text: sourceTitle }),
      el('div', {
        className: 'compact-sub-meta',
        text: 'Вынесено: ' + formatDateRu(o.issueDate) + ' • В силе с ' + formatDateRu(o.forceDate) + (o.pddClause ? ' • ' + o.pddClause : '')
      })
    ]),
    el('div', { className: 'row', style: 'gap:6px; flex-shrink:0;' }, [
      el('span', { className: badgeCls, text: badgeText }),
      el('span', { style: 'font-size:12px; color:var(--text-meta); padding:0 4px;', text: isExpanded ? '▲' : '▼' })
    ])
  ]);

  const cardChildren = [
    headerRow,
    buildTimelinePill(progressPct, needControl, o.measure60Done)
  ];

  if (isExpanded) {
    cardChildren.push(el('div', {
      className: 'compact-dtp-details',
      onclick: function(e) { e.stopPropagation(); }
    }, [
      needControl ? el('div', { className: 'koap-advice-banner', text: '🚨 Определение вступило в силу — внесите меру № 60 в ФИС и нажмите «Выполнено»!' }) : null,
      o.measure60Done ? el('div', {
        style: 'background:var(--success-bg); color:var(--success); border:1px solid rgba(5,150,105,0.4); border-radius:10px; padding:7px 10px; font-size:12px; font-weight:700; margin-bottom:8px;',
        text: '✅ Снято с контроля: мера № 60 внесена в ФИС' + (o.measure60DoneAt ? ' (' + o.measure60DoneAt + ')' : '')
      }) : null,
      el('div', { className: 'dtp-grid' }, [
        el('div', null, [
          el('div', { className: 'dtp-field-label', text: 'Основание' }),
          el('div', { className: 'dtp-field-val', text: (isMech ? 'Механизм: ' : 'КУСП: ') + parentLabel })
        ]),
        el('div', null, [
          el('div', { className: 'dtp-field-label', text: 'Пункт ПДД РФ' }),
          el('div', { className: 'dtp-field-val', text: o.pddClause || '—' })
        ]),
        el('div', null, [
          el('div', { className: 'dtp-field-label', text: 'Вынесено / Вручено' }),
          el('div', { className: 'dtp-field-val', text: formatDateRu(o.issueDate) + (o.handDate ? ' / ' + formatDateRu(o.handDate) : '') })
        ]),
        el('div', null, [
          el('div', { className: 'dtp-field-label', text: 'Вступление в силу' }),
          el('div', { className: 'dtp-field-val', text: formatDateRu(o.forceDate) })
        ])
      ]),
      o.cleanDesc ? el('p', { style: 'font-size:13.5px; margin:6px 0 10px 0; white-space:pre-line;', text: o.cleanDesc }) : null,
      el('div', { className: 'row', style: 'justify-content:space-between; gap:8px; flex-wrap:wrap;' }, [
        (!o.measure60Done && allowedToEdit)
          ? el('button', {
              className: 'small',
              style: 'flex: 1;',
              text: '✅ Выполнено (мера № 60 внесена)',
              onclick: function() { markOtkazMeasure60Done(o.task_id); }
            })
          : el('span'),
        allowedToEdit
          ? el('button', { className: 'small secondary', text: '✎ Редактировать', onclick: function() { openOtkazModal(o.task_id); } })
          : null
      ])
    ]));
  }

  const cardCls = 'card compact-dtp-card ' + (o.measure60Done ? 'status-done-green' : (isMech ? 'status-otkaz-mech' : 'status-otkaz-kusp')) + (needControl ? ' urgent-blink' : '');
  return el('div', { className: cardCls }, cardChildren);
}

function markOtkazMeasure60Done(taskId) {
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
  if (!raw) return;
  const o = parseRecord(raw);
  if (!canEditOtkazRecord(o.assignee_id)) return alert('У вас нет прав на изменение этого отказника.');

  const doneAt = formatDateRu(getTodayLocalStr());
  const metaObj = {
    recordType: 'otkaz',
    otkazSource: o.otkazSource,
    otkazNum: o.otkazNum,
    linkedKuspId: o.linkedKuspId,
    linkedDtpId: o.linkedDtpId,
    parentNum: o.parentNum,
    pddClause: o.pddClause,
    issueDate: o.issueDate,
    handDate: o.handDate,
    forceDate: o.forceDate,
    measure60Done: true,
    measure60DoneAt: doneAt
  };
  const fullDesc = (o.cleanDesc + '\n|||DTP_META:' + JSON.stringify(metaObj)).trim();

  postAPI({
    action: 'update_task',
    task_id: taskId,
    status: 'Мера 60 внесена',
    data: {
      title: 'ОТКАЗНИК № ' + o.otkazNum,
      assignee_id: o.assignee_id,
      priority: 'low',
      deadline: o.forceDate,
      project: '__OTKAZ__',
      link: '',
      description: fullDesc
    }
  }, null, function() {
    raw.status = 'Мера 60 внесена';
    raw.description = fullDesc;
  });
}

function renderTasks() {
  const query = document.getElementById('search-text').value.toLowerCase();
  const fUser = document.getElementById('filter-user').value;
  const fStatus = document.getElementById('filter-status').value;
  const container = clearBox('tasks-list');
  if (!container) return;

  const allDtps = getAllDtp();
  const overdueDtpCount = allDtps.filter(function(t) {
    const isDone = t.trueStatus === 'Дело Завершено' || t.trueStatus === 'Окончено';
    return (t.koapExceeded || t.mechUrgent) && !isDone;
  }).length;
  const chipDtpAll = document.getElementById('chip-dtp-all');
  const chipDtpOver = document.getElementById('chip-dtp-overdue');
  if (chipDtpAll) chipDtpAll.textContent = 'Все этапы (' + allDtps.length + ')';
  if (chipDtpOver) chipDtpOver.textContent = '⚠ Превышен срок (' + overdueDtpCount + ')';

  const filtered = allDtps.filter(function(t) {
    const inspectorName = getUserDisplayName(t.assignee_id).toLowerCase();
    const links = getLinkedRecordsForDtp(t);
    const kuspNumStr = t.kuspNumText || (links.linkedKusp ? links.linkedKusp.kuspNum : '');
    const isDone = t.trueStatus === 'Дело Завершено' || t.trueStatus === 'Окончено';

    if (state.dtpQuickFilter === 'overdue' && !((t.koapExceeded || t.mechUrgent) && !isDone)) return false;

    const searchHaystack = (t.dtpNum + ' ' + kuspNumStr + ' ' + t.place + ' ' + t.cleanDesc + ' ' + inspectorName + ' ' + formatDateRu(t.dtpDate)).toLowerCase();
    const matchText = searchHaystack.indexOf(query) !== -1;
    const matchUser = !fUser || String(t.assignee_id) === String(fUser);

    let matchStatus = true;
    if (fStatus === 'active_only') matchStatus = !isDone;
    else if (fStatus) matchStatus = t.trueStatus === fStatus;

    return matchText && matchUser && matchStatus;
  });

  if (!filtered.length) {
    container.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:28px;', text: 'Материалы ДТП не найдены' }));
    return;
  }

  filtered.slice(0, state.dtpPageSize).forEach(function(t) {
    container.appendChild(buildDtpCardNode(t, 'dept'));
  });

  if (filtered.length > state.dtpPageSize) {
    container.appendChild(el('button', {
      className: 'secondary load-more-btn',
      text: 'Показать ещё (' + (filtered.length - state.dtpPageSize) + ' шт.)',
      onclick: function() {
        state.dtpPageSize += PAGE_LIMIT;
        renderTasks();
      }
    }));
  }
}

function renderDeptKusp() {
  const query = document.getElementById('kusp-search-text').value.toLowerCase();
  const fUser = document.getElementById('kusp-filter-user').value;
  const fStage = document.getElementById('kusp-filter-stage').value;
  const container = clearBox('dept-kusp-list');
  if (!container) return;

  const allKusps = getAllKusp();
  const overdueKuspCount = allKusps.filter(function(k) {
    const info = getKuspLinkedState(k);
    return info.effectiveStage === 'На рассмотрении' && info.deadlineInfo.overdue;
  }).length;
  const chipKuspAll = document.getElementById('chip-kusp-all');
  const chipKuspOver = document.getElementById('chip-kusp-overdue');
  if (chipKuspAll) chipKuspAll.textContent = 'Все этапы (' + allKusps.length + ')';
  if (chipKuspOver) chipKuspOver.textContent = '⚠ Превышен срок 7 дн. (' + overdueKuspCount + ')';

  const filtered = allKusps.filter(function(k) {
    const inspectorName = getUserDisplayName(k.assignee_id).toLowerCase();
    const linkInfo = getKuspLinkedState(k);
    if (state.kuspQuickFilter === 'overdue' && !(linkInfo.effectiveStage === 'На рассмотрении' && linkInfo.deadlineInfo.overdue)) return false;

    const matchText = (k.kuspNum + ' ' + k.cleanDesc + ' ' + inspectorName + ' ' + formatDateRu(k.kuspDate)).toLowerCase().indexOf(query) !== -1;
    const matchUser = !fUser || String(k.assignee_id) === String(fUser);
    const matchStage = !fStage || linkInfo.effectiveStage === fStage;
    return matchText && matchUser && matchStage;
  });

  if (!filtered.length) {
    container.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:28px;', text: 'Материалы КУСП не найдены' }));
    return;
  }

  filtered.slice(0, state.kuspPageSize).forEach(function(k) {
    container.appendChild(buildKuspCardNode(k, 'dept'));
  });

  if (filtered.length > state.kuspPageSize) {
    container.appendChild(el('button', {
      className: 'secondary load-more-btn',
      text: 'Показать ещё (' + (filtered.length - state.kuspPageSize) + ' шт.)',
      onclick: function() {
        state.kuspPageSize += PAGE_LIMIT;
        renderDeptKusp();
      }
    }));
  }
}
let tempAvatarDataUrl = '';

function openProfileModal() {
  if (!state.currentUser) return;
  const u = state.currentUser;
  tempAvatarDataUrl = getUserAvatarUrl(u);
  document.getElementById('prof-name').value = getCleanUserName(u);
  document.getElementById('prof-phone').value = parseUserPhone(u);
  document.getElementById('prof-about').value = getUserAboutText(u);
  renderProfileAvatarPreview();
  document.getElementById('profile-modal').classList.remove('hidden');
}

function closeProfileModal() {
  document.getElementById('profile-modal').classList.add('hidden');
}

function renderProfileAvatarPreview() {
  const box = clearBox('prof-avatar-preview');
  const clearBtn = document.getElementById('prof-avatar-clear');
  if (tempAvatarDataUrl) {
    box.appendChild(el('img', { className: 'avatar-img', src: tempAvatarDataUrl, alt: 'Аватар' }));
    if (clearBtn) clearBtn.classList.remove('hidden');
  } else {
    box.textContent = getInitials(document.getElementById('prof-name').value || getCleanUserName(state.currentUser));
    if (clearBtn) clearBtn.classList.add('hidden');
  }
}

function handleAvatarUpload(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(ev) {
    const img = new Image();
    img.onload = function() {
      const canvas = document.createElement('canvas');
      const size = 128;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      const minSide = Math.min(img.width, img.height);
      ctx.drawImage(img, (img.width - minSide) / 2, (img.height - minSide) / 2, minSide, minSide, 0, 0, size, size);
      tempAvatarDataUrl = canvas.toDataURL('image/jpeg', 0.78);
      renderProfileAvatarPreview();
      triggerHaptic(15);
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
}

function clearAvatarPhoto() {
  tempAvatarDataUrl = '';
  const fileInput = document.getElementById('prof-avatar-file');
  if (fileInput) fileInput.value = '';
  renderProfileAvatarPreview();
  triggerHaptic(12);
}

function submitMyProfile(e) {
  e.preventDefault();
  if (!state.currentUser) return;
  const newName = document.getElementById('prof-name').value.trim();
  const newPhone = document.getElementById('prof-phone').value.trim();
  const newAbout = document.getElementById('prof-about').value.trim();
  if (!newName) return;

  const existingExtra = getUserProfileExtra(state.vkId);
  const extraObj = Object.assign({}, existingExtra, {
    full_name: newName,
    phone: newPhone,
    avatar: tempAvatarDataUrl,
    about: newAbout
  });
  saveUserProfileExtra(state.vkId, extraObj);

  state.currentUser.full_name = newName;
  state.currentUser.phone = newPhone;
  state.currentUser.avatar = tempAvatarDataUrl;
  state.currentUser.about = newAbout;

  state.users = state.users.map(function(u) {
    return String(u.vk_id) === String(state.vkId) ? Object.assign({}, u, extraObj) : u;
  });

  saveCacheSnapshot();
  closeProfileModal();
  renderActiveAndGlobalViews();
  triggerHaptic(20);
}

function switchMySubtab(sub) {
  triggerHaptic(10);
  state.mySubtab = sub;
  document.getElementById('my-subtab-dtp').classList.toggle('hidden', sub !== 'dtp');
  document.getElementById('my-subtab-kusp').classList.toggle('hidden', sub !== 'kusp');
  document.getElementById('my-subtab-otkaz').classList.toggle('hidden', sub !== 'otkaz');
  document.getElementById('my-subtab-orders').classList.toggle('hidden', sub !== 'orders');

  document.getElementById('subtab-btn-dtp').classList.toggle('secondary', sub !== 'dtp');
  document.getElementById('subtab-btn-kusp').classList.toggle('secondary', sub !== 'kusp');
  document.getElementById('subtab-btn-otkaz').classList.toggle('secondary', sub !== 'otkaz');
  document.getElementById('subtab-btn-orders').classList.toggle('secondary', sub !== 'orders');
}

function switchOtkazSubtab(sub) {
  triggerHaptic(10);
  state.otkazSubtab = sub;
  const btnKusp = document.getElementById('otkaz-sub-kusp');
  const btnMech = document.getElementById('otkaz-sub-mech');
  const boxKusp = document.getElementById('my-otkaz-list-kusp');
  const boxMech = document.getElementById('my-otkaz-list-mech');

  if (btnKusp) btnKusp.classList.toggle('active', sub === 'kusp');
  if (btnMech) btnMech.classList.toggle('active', sub === 'mechanism');
  if (boxKusp) boxKusp.classList.toggle('hidden', sub !== 'kusp');
  if (boxMech) boxMech.classList.toggle('hidden', sub !== 'mechanism');
}

function setMyDtpQuickFilter(type, btn) {
  triggerHaptic(10);
  state.myDtpQuickFilter = type;
  document.querySelectorAll('#my-subtab-dtp .chip').forEach(function(c) { c.classList.remove('active'); });
  btn.classList.add('active');
  renderMyCabinet();
}

function setMyKuspQuickFilter(type, btn) {
  triggerHaptic(10);
  state.myKuspQuickFilter = type;
  document.querySelectorAll('#my-subtab-kusp .chip').forEach(function(c) { c.classList.remove('active'); });
  btn.classList.add('active');
  renderMyCabinet();
}

function setMyOtkazQuickFilter(type, btn) {
  triggerHaptic(10);
  state.myOtkazQuickFilter = type;
  document.querySelectorAll('#my-subtab-otkaz .chip').forEach(function(c) { c.classList.remove('active'); });
  btn.classList.add('active');
  renderMyCabinet();
}

function toggleMyProfileExpand() {
  triggerHaptic(10);
  state.myProfileExpanded = !state.myProfileExpanded;
  renderMyCabinet();
}

function renderMyCabinet() {
  if (!state.currentUser) return;
  const dutyDate = getDutyDateStr();
  const todayStr = getTodayLocalStr();
  const tomorrowStr = addDaysToDateStr(dutyDate, 1);

  const mySchedule = state.schedule.filter(function(s) { return String(s.vk_id) === String(state.vkId); });
  const isDutyNow = mySchedule.some(function(s) { return s.type === 'duty' && normalizeDateStr(s.date) === dutyDate; });
  const isDutyTomorrow = mySchedule.some(function(s) { return s.type === 'duty' && normalizeDateStr(s.date) === tomorrowStr; });

  const upcomingDuties = mySchedule
    .filter(function(s) { return s.type === 'duty' && normalizeDateStr(s.date) >= dutyDate; })
    .sort(function(a, b) { return normalizeDateStr(a.date).localeCompare(normalizeDateStr(b.date)); });

  let dutyBadge;
  if (isDutyNow) {
    dutyBadge = el('span', { className: 'badge type-duty', style: 'font-size:12px; padding:5px 10px;', text: '🚓 Вы на дежурстве (с 09:00 ' + formatDateRu(dutyDate) + ')' });
  } else if (isDutyTomorrow) {
    dutyBadge = el('span', { className: 'badge type-sick', style: 'font-size:12px; padding:5px 10px;', text: '🚓 Заступаете завтра в 09:00 (' + formatDateRu(tomorrowStr) + ')' });
  } else if (upcomingDuties.length > 0) {
    dutyBadge = el('span', { className: 'badge type-duty', text: '🚓 Ближайшее дежурство: ' + formatDateRu(upcomingDuties[0].date) + ' (с 09:00)' });
  } else {
    dutyBadge = el('span', { className: 'tag', text: 'Дежурств не назначено' });
  }

  const allMyDtp = getAllDtp().filter(function(t) { return String(t.assignee_id) === String(state.vkId); });
  const allMyKusp = getAllKusp().filter(function(k) { return String(k.assignee_id) === String(state.vkId); });
  const allMyOtkaz = getAllOtkaz().filter(function(o) { return String(o.assignee_id) === String(state.vkId); });
  const myOrders = getAllOrders().filter(function(ord) { return String(ord.assignee_id) === String(state.vkId); });

  const cleanMyName = getCleanUserName(state.currentUser);
  const myPhone = parseUserPhone(state.currentUser);
  const myAbout = getUserAboutText(state.currentUser);
  const statusCard = clearBox('my-status-card');

  const avatarBtn = buildAvatarNode(state.currentUser, 'post-avatar', 'cursor:pointer; box-shadow: 0 2px 8px rgba(0,82,204,0.22);');
  avatarBtn.onclick = toggleMyProfileExpand;

  const leftCol = [avatarBtn];
  if (state.myProfileExpanded) {
    leftCol.push(el('div', null, [
      el('div', { className: 'card-title', text: cleanMyName }),
      el('div', { className: 'meta', text: getRoleLabel(state.currentUser.role) + (myPhone ? ' • ' + myPhone : '') }),
      myAbout ? el('div', { className: 'meta', style: 'font-size:12px;', text: myAbout }) : null,
      el('div', { className: 'meta', style: 'font-size:11.5px; margin-top:2px;', text: 'ДТП: ' + allMyDtp.length + ' • КУСП: ' + allMyKusp.length + ' • Отказников: ' + allMyOtkaz.length }),
      el('button', {
        className: 'small secondary',
        style: 'margin-top:6px; padding:5px 10px; font-size:11.5px;',
        text: '📷 Фото и данные профиля',
        onclick: openProfileModal
      })
    ]));
  } else {
    leftCol.push(el('span', {
      className: 'meta',
      style: 'font-size:12px; font-weight:700; cursor:pointer;',
      text: '👤 ' + cleanMyName.split(' ')[0] + ' ▾',
      onclick: toggleMyProfileExpand
    }));
  }

  statusCard.appendChild(el('div', { className: 'row', style: 'justify-content:space-between; flex-wrap:wrap; gap:8px;' }, [
    el('div', { className: 'post-author' }, leftCol),
    dutyBadge
  ]));

  const activeOrders = myOrders.filter(function(o) { return !o.completedByUser; });
  const alertBox = clearBox('my-orders-alert-box');
  if (activeOrders.length > 0) {
    alertBox.appendChild(el('div', {
      className: 'card urgent-blink',
      style: 'padding:12px 14px; cursor:pointer;',
      onclick: function() { switchMySubtab('orders'); }
    }, [
      el('div', { style: 'font-weight:800; font-size:14px; color:var(--danger);', text: '📌 Новые поручения / переданные карточки ДТП: ' + activeOrders.length + ' шт.' }),
      el('div', { className: 'meta', style: 'font-size:12px; margin-top:2px;', text: 'Нажмите, чтобы открыть и отметить выполнение' })
    ]));
  }

  /* 1. Мои ДТП */
  const myOverdueDtpCount = allMyDtp.filter(function(t) {
    const isDone = t.trueStatus === 'Дело Завершено' || t.trueStatus === 'Окончено';
    return (t.koapExceeded || t.mechUrgent) && !isDone;
  }).length;
  const myChipDtpAll = document.getElementById('my-chip-dtp-all');
  const myChipDtpOver = document.getElementById('my-chip-dtp-overdue');
  if (myChipDtpAll) myChipDtpAll.textContent = 'Все этапы (' + allMyDtp.length + ')';
  if (myChipDtpOver) myChipDtpOver.textContent = '⚠ Превышен срок (' + myOverdueDtpCount + ')';

  const myDtpQuery = (document.getElementById('my-dtp-search-text').value || '').toLowerCase();
  const statusFilter = document.getElementById('my-dtp-status-filter').value;

  const visibleMyDtp = allMyDtp.filter(function(t) {
    const isDone = t.trueStatus === 'Дело Завершено' || t.trueStatus === 'Окончено';
    if (state.myDtpQuickFilter === 'overdue' && !((t.koapExceeded || t.mechUrgent) && !isDone)) return false;

    const links = getLinkedRecordsForDtp(t);
    const kuspNumStr = t.kuspNumText || (links.linkedKusp ? links.linkedKusp.kuspNum : '');
    const hay = (t.dtpNum + ' ' + kuspNumStr + ' ' + t.place + ' ' + t.cleanDesc + ' ' + formatDateRu(t.dtpDate)).toLowerCase();
    if (myDtpQuery && hay.indexOf(myDtpQuery) === -1) return false;

    if (statusFilter === 'active_only') return !isDone;
    if (statusFilter === 'all') return true;
    return t.trueStatus === statusFilter;
  }).sort(function(a, b) {
    const aDone = a.trueStatus === 'Дело Завершено' || a.trueStatus === 'Окончено';
    const bDone = b.trueStatus === 'Дело Завершено' || b.trueStatus === 'Окончено';
    const aUrg = (a.koapExceeded || a.mechUrgent) && !aDone ? 1 : 0;
    const bUrg = (b.koapExceeded || b.mechUrgent) && !bDone ? 1 : 0;
    if (aUrg !== bUrg) return bUrg - aUrg;
    return String(b.dtpDate || '').localeCompare(String(a.dtpDate || ''));
  });

  const dtpContainer = clearBox('my-dtp-list');
  if (!visibleMyDtp.length) {
    dtpContainer.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:24px;', text: 'По выбранному фильтру материалов ДТП нет' }));
  } else {
    visibleMyDtp.forEach(function(t) { dtpContainer.appendChild(buildDtpCardNode(t, 'my')); });
  }

  /* 2. Мои КУСПы */
  const myOverdueKuspCount = allMyKusp.filter(function(k) {
    const info = getKuspLinkedState(k);
    return info.effectiveStage === 'На рассмотрении' && info.deadlineInfo.overdue;
  }).length;
  const myChipKuspAll = document.getElementById('my-chip-kusp-all');
  const myChipKuspOver = document.getElementById('my-chip-kusp-overdue');
  if (myChipKuspAll) myChipKuspAll.textContent = 'Все этапы (' + allMyKusp.length + ')';
  if (myChipKuspOver) myChipKuspOver.textContent = '⚠ Превышен срок (' + myOverdueKuspCount + ')';

  const activeKuspCount = allMyKusp.filter(function(k) { return getKuspLinkedState(k).effectiveStage === 'На рассмотрении'; }).length;
  document.getElementById('kusp-badge-count').textContent = activeKuspCount > 0 ? '(' + activeKuspCount + ')' : '';

  const myKuspQuery = (document.getElementById('my-kusp-search-text').value || '').toLowerCase();
  const kuspFilter = document.getElementById('my-kusp-status-filter').value;

  const visibleMyKusp = allMyKusp.filter(function(k) {
    const info = getKuspLinkedState(k);
    if (state.myKuspQuickFilter === 'overdue' && !(info.effectiveStage === 'На рассмотрении' && info.deadlineInfo.overdue)) return false;

    const hay = (k.kuspNum + ' ' + k.cleanDesc + ' ' + formatDateRu(k.kuspDate)).toLowerCase();
    if (myKuspQuery && hay.indexOf(myKuspQuery) === -1) return false;

    if (kuspFilter === 'active_only') return info.effectiveStage === 'На рассмотрении';
    if (kuspFilter === 'all') return true;
    return info.effectiveStage === kuspFilter;
  });

  const kuspContainer = clearBox('my-kusp-list');
  if (!visibleMyKusp.length) {
    kuspContainer.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:24px;', text: 'Материалов КУСП по выбранному фильтру нет' }));
  } else {
    visibleMyKusp.forEach(function(k) { kuspContainer.appendChild(buildKuspCardNode(k, 'my')); });
  }

  /* 3. Мои Отказники (2 подраздела: Отказники по КУСПам и Отказники по механизму ДТП) */
  const needControlOtkazCount = allMyOtkaz.filter(function(o) { return o.forceDate && todayStr >= o.forceDate && !o.measure60Done; }).length;
  document.getElementById('otkaz-badge-count').textContent = needControlOtkazCount > 0 ? '(' + needControlOtkazCount + ')' : '';

  const myChipOtkazAll = document.getElementById('my-chip-otkaz-all');
  const myChipOtkazOver = document.getElementById('my-chip-otkaz-overdue');
  if (myChipOtkazAll) myChipOtkazAll.textContent = 'Все этапы (' + allMyOtkaz.length + ')';
  if (myChipOtkazOver) myChipOtkazOver.textContent = '⚠ На контроле (' + needControlOtkazCount + ')';

  const myOtkazQuery = (document.getElementById('my-otkaz-search-text').value || '').toLowerCase();
  const filteredOtkaz = allMyOtkaz.filter(function(o) {
    const needControl = !!(o.forceDate && todayStr >= o.forceDate && !o.measure60Done);
    if (state.myOtkazQuickFilter === 'overdue' && !needControl) return false;
    const hay = (o.otkazNum + ' ' + o.parentNum + ' ' + o.pddClause + ' ' + o.cleanDesc + ' ' + formatDateRu(o.issueDate)).toLowerCase();
    if (myOtkazQuery && hay.indexOf(myOtkazQuery) === -1) return false;
    return true;
  });

  const kuspOtkazList = filteredOtkaz.filter(function(o) { return o.otkazSource !== 'mechanism'; });
  const mechOtkazList = filteredOtkaz.filter(function(o) { return o.otkazSource === 'mechanism'; });

  const btnSubKusp = document.getElementById('otkaz-sub-kusp');
  const btnSubMech = document.getElementById('otkaz-sub-mech');
  if (btnSubKusp) btnSubKusp.textContent = '📋 Отказники по КУСПам (' + kuspOtkazList.length + ')';
  if (btnSubMech) btnSubMech.textContent = '🚗 По механизму ДТП (' + mechOtkazList.length + ')';

  const boxOtkazKusp = clearBox('my-otkaz-list-kusp');
  const boxOtkazMech = clearBox('my-otkaz-list-mech');

  if (boxOtkazKusp) {
    if (!kuspOtkazList.length) {
      boxOtkazKusp.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:24px;', text: 'Отказников по КУСПам нет' }));
    } else {
      kuspOtkazList.forEach(function(o) { boxOtkazKusp.appendChild(buildOtkazCardNode(o)); });
    }
  }
  if (boxOtkazMech) {
    if (!mechOtkazList.length) {
      boxOtkazMech.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:24px;', text: 'Отказников по механизму ДТП нет' }));
    } else {
      mechOtkazList.forEach(function(o) { boxOtkazMech.appendChild(buildOtkazCardNode(o)); });
    }
  }

  /* 4. Задания и переданные карточки */
  document.getElementById('orders-badge-count').textContent = activeOrders.length > 0 ? '(' + activeOrders.length + ')' : '';
  const ordersContainer = clearBox('my-orders-list');

  if (!myOrders.length) {
    ordersContainer.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:24px;', text: 'Поручений и переданных карточек нет' }));
  } else {
    myOrders.slice().reverse().forEach(function(ord) {
      ordersContainer.appendChild(el('div', { className: 'card' + (!ord.completedByUser ? ' urgent-border' : '') }, [
        el('div', { className: 'post-header', style: 'margin-bottom:6px;' }, [
          el('div', null, [
            el('div', { className: 'card-title', text: '📌 ' + (ord.title || 'Письменное поручение') }),
            el('div', { className: 'meta', text: 'От: ' + getUserDisplayName(ord.issuerId) + (ord.orderDate ? ' • ' + formatDateRu(ord.orderDate) : '') })
          ]),
          el('span', {
            className: 'koap-badge' + (ord.completedByUser ? ' success' : ' exceeded'),
            text: ord.completedByUser ? 'Принято / Выполнено' : 'Новое'
          })
        ]),
        el('p', { style: 'font-size:13.5px; margin:6px 0 10px 0; white-space:pre-line;', text: ord.cleanDesc || ord.title }),
        !ord.completedByUser
          ? el('button', {
            style: 'width:100%;',
            text: '✅ Ознакомлен / Выполнено',
            onclick: function() { completeOrderByUser(ord.task_id); }
          })
          : el('div', { className: 'meta', style: 'font-size:12px;', text: '✅ Выполнено' + (ord.completedAt ? ' (' + ord.completedAt + ')' : '') })
      ]));
    });
  }
}

function completeOrderByUser(taskId) {
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
  if (!raw) return;
  const ord = parseRecord(raw);

  const nowStr = formatDateRu(getTodayLocalStr());
  const metaObj = {
    recordType: 'order',
    orderDate: ord.orderDate,
    issuerId: ord.issuerId,
    completedByUser: true,
    completedAt: nowStr
  };
  const fullDesc = (ord.cleanDesc + '\n|||DTP_META:' + JSON.stringify(metaObj)).trim();

  postAPI({
    action: 'update_task',
    task_id: taskId,
    status: 'Выполнено',
    data: {
      title: ord.title,
      assignee_id: ord.assignee_id,
      priority: 'high',
      deadline: ord.orderDate || getTodayLocalStr(),
      project: '__ORDER__',
      link: '',
      description: fullDesc
    }
  }, null, function() {
    raw.status = 'Выполнено';
    raw.description = fullDesc;
  });
}
/* МОДАЛЬНОЕ ОКНО КУСП (7 дней + автоматическое создание Отказника или Карточки ДТП) */
function onKuspDecisionFormChange() {
  const decision = document.getElementById('k-decision').value;
  const dateVal = document.getElementById('k-date').value;
  const fieldsBox = document.getElementById('k-decision-fields');
  const numLbl = document.getElementById('k-dec-num-lbl');
  const dateLbl = document.getElementById('k-dec-date-lbl');
  const hint = document.getElementById('k-link-hint');
  const dlStr = dateVal ? formatDateRu(adjustDeadlineArt48(addDaysToDateStr(dateVal, 7))) : '—';

  if (decision === 'Решение не принято') {
    fieldsBox.classList.add('hidden');
    hint.textContent = '⏳ Срок проверки КУСП равен 7 дням с даты регистрации (истекает: ' + dlStr + ').';
  } else if (decision === 'Отказ в возбуждении дела об АП') {
    fieldsBox.classList.remove('hidden');
    numLbl.textContent = '№ определения об отказе *';
    dateLbl.textContent = 'Дата вынесения определения *';
    if (!document.getElementById('k-dec-date').value) document.getElementById('k-dec-date').value = getTodayLocalStr();
    hint.textContent = '🔗 КУСП получит статус «Дело Завершено», а карточка в подразделе «Отказники по КУСПам» создастся автоматически.';
  } else if (decision === 'Возбуждение дела об АП') {
    fieldsBox.classList.remove('hidden');
    numLbl.textContent = '№ определения о возбуждении *';
    dateLbl.textContent = 'Дата вынесения определения *';
    if (!document.getElementById('k-dec-date').value) document.getElementById('k-dec-date').value = getTodayLocalStr();
    hint.textContent = '🔗 КУСП получит статус «Дело Завершено», а карточка ДТП создастся с автозаполнением № КУСП, даты КУСП и определения о возбуждении.';
  }
}

function openKuspModal(kuspId) {
  document.getElementById('k-id').value = kuspId || '';
  if (kuspId) {
    const raw = state.tasks.find(function(item) { return String(item.task_id) === String(kuspId); });
    const k = parseRecord(raw);
    if (!canEditKuspRecord(k.assignee_id)) return alert('У вас нет прав на редактирование этого КУСП.');

    document.getElementById('modal-kusp-title').textContent = 'КУСП № ' + k.kuspNum;
    document.getElementById('k-num').value = k.kuspNum;
    document.getElementById('k-date').value = k.kuspDate;
    document.getElementById('k-assignee').value = k.assignee_id;
    document.getElementById('k-assignee').disabled = !hasPerm('edit_any_kusp');
    document.getElementById('k-decision').value = k.kuspDecision || 'Решение не принято';
    document.getElementById('k-dec-num').value = k.kuspDecNum || '';
    document.getElementById('k-dec-date').value = k.kuspDecDate || '';
    document.getElementById('k-note').value = k.cleanDesc || '';
    document.getElementById('k-delete-btn').classList.remove('hidden');
  } else {
    if (!hasPerm('create_kusp')) return alert('У вас нет разрешения на регистрацию КУСП.');
    document.getElementById('modal-kusp-title').textContent = '📋 Регистрация КУСП';
    document.getElementById('k-num').value = '';
    document.getElementById('k-date').value = getTodayLocalStr();
    document.getElementById('k-assignee').value = state.vkId;
    document.getElementById('k-assignee').disabled = false;
    document.getElementById('k-decision').value = 'Решение не принято';
    document.getElementById('k-dec-num').value = '';
    document.getElementById('k-dec-date').value = '';
    document.getElementById('k-note').value = '';
    document.getElementById('k-delete-btn').classList.add('hidden');
  }
  onKuspDecisionFormChange();
  document.getElementById('kusp-modal').classList.remove('hidden');
}

function closeKuspModal() {
  document.getElementById('kusp-modal').classList.add('hidden');
}

function submitKusp(e) {
  e.preventDefault();
  const id = document.getElementById('k-id').value;
  const kuspNum = document.getElementById('k-num').value.trim();
  const kuspDate = document.getElementById('k-date').value;
  const assigneeId = document.getElementById('k-assignee').value;
  const kuspDecision = document.getElementById('k-decision').value;
  const kuspDecNum = kuspDecision !== 'Решение не принято' ? document.getElementById('k-dec-num').value.trim() : '';
  const kuspDecDate = kuspDecision !== 'Решение не принято' ? document.getElementById('k-dec-date').value : '';
  const note = document.getElementById('k-note').value.trim();

  if (kuspDecision !== 'Решение не принято' && (!kuspDecNum || !kuspDecDate)) {
    triggerShake('k-dec-num');
    return alert('Укажите номер и дату вынесения определения!');
  }

  let prevChecklist = {};
  if (id) {
    const raw = state.tasks.find(function(item) { return String(item.task_id) === String(id); });
    if (raw) {
      if (!canEditKuspRecord(raw.assignee_id)) return alert('Нет прав на редактирование чужого КУСП.');
      prevChecklist = parseRecord(raw).checklist || {};
    }
  }

  const kuspStage = kuspDecision === 'Решение не принято' ? 'На рассмотрении' : 'Дело Завершено';
  const metaObj = {
    recordType: 'kusp',
    kuspNum: kuspNum,
    kuspDate: kuspDate,
    kuspStage: kuspStage,
    kuspDecision: kuspDecision,
    kuspDecNum: kuspDecNum,
    kuspDecDate: kuspDecDate,
    checklist: prevChecklist
  };
  const fullDesc = (note + '\n|||DTP_META:' + JSON.stringify(metaObj)).trim();

  const payloadData = {
    title: 'КУСП № ' + kuspNum,
    assignee_id: assigneeId,
    priority: 'medium',
    deadline: kuspDate,
    project: '__KUSP__',
    link: '',
    description: fullDesc
  };

  closeKuspModal();

  const afterSave = function(apiRes) {
    const savedKusp = getAllKusp().find(function(k) {
      return (id && String(k.task_id) === String(id)) || (apiRes && apiRes.task_id && String(k.task_id) === String(apiRes.task_id)) || (k.kuspNum === kuspNum && k.kuspDate === kuspDate);
    });
    const kuspTaskId = savedKusp ? savedKusp.task_id : (id || (apiRes && apiRes.task_id) || '');

    if (kuspDecision === 'Отказ в возбуждении дела об АП') {
      const alreadyOtkaz = getAllOtkaz().some(function(o) {
        return o.otkazSource === 'kusp' && ((kuspTaskId && String(o.linkedKuspId) === String(kuspTaskId)) || o.otkazNum === kuspDecNum);
      });
      if (!alreadyOtkaz) {
        const forceDate = adjustDeadlineArt48(addDaysToDateStr(kuspDecDate, 10));
        const otkazMeta = {
          recordType: 'otkaz',
          otkazSource: 'kusp',
          otkazNum: kuspDecNum,
          linkedKuspId: kuspTaskId,
          linkedDtpId: '',
          parentNum: kuspNum,
          pddClause: '',
          issueDate: kuspDecDate,
          handDate: '',
          forceDate: forceDate,
          measure60Done: false,
          measure60DoneAt: ''
        };
        const otkazNote = 'Отказ в возбуждении дела об АП по КУСП № ' + kuspNum + ' от ' + formatDateRu(kuspDate) + (note ? '. ' + note : '');
        postAPI({
          action: 'add_task',
          status: 'Отказник',
          data: {
            title: 'ОТКАЗНИК № ' + kuspDecNum,
            assignee_id: assigneeId,
            priority: 'medium',
            deadline: forceDate,
            project: '__OTKAZ__',
            link: '',
            description: otkazNote + '\n|||DTP_META:' + JSON.stringify(otkazMeta)
          }
        }, function() {
          alert('✅ КУСП завершён. В подразделе «Отказники по КУСПам» автоматически создана карточка № ' + kuspDecNum + '.');
        });
      }
    } else if (kuspDecision === 'Возбуждение дела об АП') {
      const alreadyDtp = getAllDtp().some(function(d) {
        return kuspTaskId && String(d.linkedKuspId) === String(kuspTaskId);
      });
      if (!alreadyDtp) {
        openCreateModalWithPrefill({
          linkedKuspId: kuspTaskId,
          kuspNumText: kuspNum,
          kuspDateText: kuspDate,
          initNum: kuspDecNum,
          initDate: kuspDecDate,
          dtpDate: kuspDate,
          assigneeId: assigneeId,
          place: note,
          desc: 'Возбуждено по материалу КУСП № ' + kuspNum + ' от ' + formatDateRu(kuspDate)
        });
      }
    }
  };

  if (id) postAPI({ action: 'update_task', task_id: id, status: kuspStage, data: payloadData }, afterSave);
  else postAPI({ action: 'add_task', status: kuspStage, data: payloadData }, afterSave);
}

function deleteCurrentKusp() {
  const id = document.getElementById('k-id').value;
  if (!id) return;
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(id); });
  if (raw && !canEditKuspRecord(raw.assignee_id)) return alert('Нет прав на удаление чужого КУСП.');
  if (!confirm('Удалить запись КУСП?')) return;
  closeKuspModal();
  postAPI({ action: 'delete_task', task_id: id });
}

/* МОДАЛЬНОЕ ОКНО ДТП (ч. 2 ст. 12.27 + вкладка «Механизм ДТП») */
function switchDtpFormTab(tab) {
  document.getElementById('form-dtp-part-main').classList.toggle('hidden', tab !== 'main');
  document.getElementById('form-dtp-part-mech').classList.toggle('hidden', tab !== 'mech');
  document.getElementById('form-dtp-tab-main').classList.toggle('active', tab === 'main');
  document.getElementById('form-dtp-tab-mech').classList.toggle('active', tab === 'mech');
}

function onDtpStatusFormChange() {
  const st = document.getElementById('t-true-status').value;
  const courtBlock = document.getElementById('t-court-block');
  const courtDecFields = document.getElementById('t-court-decision-fields');
  const stopBlock = document.getElementById('t-stop-block');

  const needCourtBlock = (st === 'Составлен протокол и направлен в суд' || st === 'Материал возвращен на доработку' || st === 'Рассмотрено судом');
  courtBlock.classList.toggle('hidden', !needCourtBlock);
  courtDecFields.classList.toggle('hidden', st !== 'Рассмотрено судом');
  stopBlock.classList.toggle('hidden', st !== 'Материал прекращен');

  if (st === 'Рассмотрено судом' && !document.getElementById('t-court-date').value) {
    document.getElementById('t-court-date').value = getTodayLocalStr();
  }
  if (st === 'Материал прекращен' && !document.getElementById('t-stop-date').value) {
    document.getElementById('t-stop-date').value = getTodayLocalStr();
  }
  previewKoapStatus();
}

function onMechFormChange() {
  const st = document.getElementById('t-mech-status').value;
  const initFields = document.getElementById('t-mech-init-fields');
  const docFields = document.getElementById('t-mech-doc-fields');
  const numLbl = document.getElementById('t-mech-doc-num-lbl');
  const dateLbl = document.getElementById('t-mech-doc-date-lbl');
  const clauseLbl = document.getElementById('t-mech-clause-lbl');

  const showInit = (st === 'Дело возбуждено' || st === 'Дело продлено' || st === 'Составлен протокол' || st === 'Материал прекращен');
  const showDoc = (st === 'Отказ в возбуждении' || st === 'Составлен протокол' || st === 'Материал прекращен');

  initFields.classList.toggle('hidden', !showInit);
  docFields.classList.toggle('hidden', !showDoc);

  if (st === 'Отказ в возбуждении') {
    numLbl.textContent = '№ определения об отказе *';
    dateLbl.textContent = 'Дата вынесения определения *';
    clauseLbl.textContent = 'Пункт ПДД РФ';
  } else if (st === 'Составлен протокол') {
    numLbl.textContent = '№ протокола об АП *';
    dateLbl.textContent = 'Дата составления протокола *';
    clauseLbl.textContent = 'Статья КоАП РФ / пункт ПДД';
  } else if (st === 'Материал прекращен') {
    numLbl.textContent = '№ постановления о прекращении *';
    dateLbl.textContent = 'Дата постановления *';
    clauseLbl.textContent = 'Пункт ст. 24.5 КоАП РФ';
  }
  previewKoapStatus();
}

function previewKoapStatus() {
  const dtpVal = document.getElementById('t-dtp-date').value;
  const initVal = document.getElementById('t-init-date').value;
  const mechInitVal = document.getElementById('t-mech-init-date').value;
  const trueSt = document.getElementById('t-true-status').value;
  const mechSt = document.getElementById('t-mech-status').value;

  const koap = calculateKoapStatus({
    dtpDate: dtpVal,
    initDate: initVal,
    mechInitDate: mechInitVal,
    trueStatus: trueSt,
    mechStatus: mechSt
  });
  const exact = koap.exactDates;

  const calcBox = document.getElementById('t-koap-calc-dates');
  if (calcBox) {
    calcBox.textContent = '📅 1 мес. расследования до ' + formatDateRu(exact.oneMonthEnd) + ' • 60 дн. (мех.): ' + formatDateRu(exact.day60End) + ' • 90 дн. (ч. 2 ст. 12.27): ' + formatDateRu(exact.day90End);
  }

  const mechHint = document.getElementById('t-mech-hint');
  if (mechHint) {
    if (mechSt === 'Отказ в возбуждении') {
      mechHint.textContent = '🔗 При сохранении вкладка «Механизм ДТП» получит статус «Дело Завершено», а карточка в подразделе «Отказники по механизму ДТП» создастся автоматически.';
    } else {
      mechHint.textContent = '⏱ Срок 1 мес. по механизму до ' + formatDateRu(exact.mechOneMonthEnd) + ', срок давности 60 дней истекает ' + formatDateRu(exact.day60End) + '.';
    }
  }

  const box = document.getElementById('t-koap-preview');
  box.textContent = koap.status;
  box.classList.toggle('exceeded', koap.exceeded);

  const adviceBox = document.getElementById('t-koap-advice');
  const combinedAdvice = [koap.advice, koap.mechWarning].filter(Boolean).join('\n');
  if (combinedAdvice) {
    adviceBox.textContent = '⚠️ ' + combinedAdvice;
    adviceBox.classList.remove('hidden');
  } else {
    adviceBox.classList.add('hidden');
  }
}

function populateDtpKuspSelect(selectedKuspId) {
  const sel = clearBox('t-linked-kusp');
  sel.appendChild(el('option', { value: '', text: '— Не привязан —' }));
  getAllKusp().forEach(function(k) {
    const opt = el('option', {
      value: k.task_id,
      text: 'КУСП № ' + k.kuspNum + ' от ' + formatDateRu(k.kuspDate)
    });
    if (selectedKuspId && String(k.task_id) === String(selectedKuspId)) opt.selected = true;
    sel.appendChild(opt);
  });
}

function onDtpLinkedKuspChange() {
  const kuspId = document.getElementById('t-linked-kusp').value;
  if (!kuspId) return;
  const kObj = getAllKusp().find(function(k) { return String(k.task_id) === String(kuspId); });
  if (kObj) {
    document.getElementById('t-kusp-num-text').value = kObj.kuspNum;
    document.getElementById('t-kusp-date-text').value = kObj.kuspDate;
    if (kObj.kuspDecNum && !document.getElementById('t-init-num').value) {
      document.getElementById('t-init-num').value = kObj.kuspDecNum;
    }
    if (kObj.kuspDecDate) {
      document.getElementById('t-init-date').value = kObj.kuspDecDate;
    }
    previewKoapStatus();
  }
}

function openCreateModalWithPrefill(prefill) {
  if (!hasPerm('create_dtp')) return alert('У вас нет разрешения на создание карточек ДТП.');
  document.getElementById('form-task').reset();
  switchDtpFormTab('main');
  document.getElementById('t-id').value = '';
  document.getElementById('modal-dtp-title').textContent = 'Новая карточка ДТП';
  const today = getTodayLocalStr();

  populateDtpKuspSelect(prefill.linkedKuspId || '');
  document.getElementById('t-dtp-num').value = prefill.dtpNum || '';
  document.getElementById('t-place').value = prefill.place || '';
  document.getElementById('t-dtp-date').value = prefill.dtpDate || today;
  document.getElementById('t-kusp-num-text').value = prefill.kuspNumText || '';
  document.getElementById('t-kusp-date-text').value = prefill.kuspDateText || '';
  document.getElementById('t-init-num').value = prefill.initNum || '';
  document.getElementById('t-init-date').value = prefill.initDate || today;
  document.getElementById('t-true-status').value = 'Дело возбуждено';
  document.getElementById('t-cur-status').value = 'Не назначено';
  document.getElementById('t-assignee').value = prefill.assigneeId || state.vkId;
  document.getElementById('t-assignee').disabled = false;

  document.getElementById('t-prot-num').value = '';
  document.getElementById('t-prot-date').value = '';
  document.getElementById('t-court-date').value = '';
  document.getElementById('t-stop-num').value = '';
  document.getElementById('t-stop-date').value = '';

  document.getElementById('t-mech-status').value = 'Не назначено';
  document.getElementById('t-mech-init-num').value = '';
  document.getElementById('t-mech-init-date').value = '';
  document.getElementById('t-mech-doc-num').value = '';
  document.getElementById('t-mech-doc-date').value = '';
  document.getElementById('t-mech-clause').value = '';

  document.getElementById('t-desc').value = prefill.desc || '';
  onDtpStatusFormChange();
  onMechFormChange();

  document.getElementById('t-submit-btn').textContent = 'Создать карточку ДТП';
  document.getElementById('t-delete-btn').classList.add('hidden');
  document.getElementById('modal').classList.remove('hidden');
}

function openEditModal(taskId) {
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
  if (!raw) return;
  const t = parseRecord(raw);
  if (!canEditDtpRecord(t.assignee_id)) return alert('У вас нет прав на редактирование этой карточки ДТП.');

  switchDtpFormTab('main');
  document.getElementById('t-id').value = t.task_id;
  document.getElementById('modal-dtp-title').textContent = 'Карточка ДТП № ' + t.dtpNum;
  populateDtpKuspSelect(t.linkedKuspId || '');
  document.getElementById('t-dtp-num').value = t.dtpNum;
  document.getElementById('t-place').value = t.place;
  document.getElementById('t-assignee').value = t.assignee_id;
  document.getElementById('t-assignee').disabled = !hasPerm('edit_any_dtp');
  document.getElementById('t-dtp-date').value = t.dtpDate;
  document.getElementById('t-kusp-num-text').value = t.kuspNumText || '';
  document.getElementById('t-kusp-date-text').value = t.kuspDateText || '';
  document.getElementById('t-init-num').value = t.initNum || '';
  document.getElementById('t-init-date').value = t.initDate;
  document.getElementById('t-true-status').value = t.trueStatus;
  document.getElementById('t-cur-status').value = t.curStatus;

  document.getElementById('t-prot-num').value = t.art1227ProtNum || '';
  document.getElementById('t-prot-date').value = t.art1227ProtDate || '';
  document.getElementById('t-court-date').value = t.courtDate || '';
  if (t.courtPenalty) document.getElementById('t-court-penalty').value = t.courtPenalty;
  document.getElementById('t-stop-num').value = t.art1227StopNum || '';
  document.getElementById('t-stop-date').value = t.art1227StopDate || '';
  if (t.art1227Clause) document.getElementById('t-stop-clause').value = t.art1227Clause;

  document.getElementById('t-mech-status').value = t.mechStatus || 'Не назначено';
  document.getElementById('t-mech-init-num').value = t.mechInitNum || '';
  document.getElementById('t-mech-init-date').value = t.mechInitDate || '';
  document.getElementById('t-mech-doc-num').value = t.mechDocNum || '';
  document.getElementById('t-mech-doc-date').value = t.mechDocDate || '';
  document.getElementById('t-mech-clause').value = t.mechClause || '';

  document.getElementById('t-desc').value = t.cleanDesc || '';
  onDtpStatusFormChange();
  onMechFormChange();

  document.getElementById('t-submit-btn').textContent = 'Сохранить изменения';
  document.getElementById('t-delete-btn').classList.remove('hidden');
  document.getElementById('modal').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modal').classList.add('hidden');
}

function submitTask(e) {
  e.preventDefault();
  const taskId = document.getElementById('t-id').value;
  let prevChecklist = {};

  if (taskId) {
    const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
    if (raw) {
      if (!canEditDtpRecord(raw.assignee_id)) return alert('У вас нет прав на редактирование этой карточки.');
      prevChecklist = parseRecord(raw).checklist || {};
    }
  }

  const dtpNum = document.getElementById('t-dtp-num').value.trim();
  const linkedKuspId = document.getElementById('t-linked-kusp').value;
  const kuspNumText = document.getElementById('t-kusp-num-text').value.trim();
  const kuspDateText = document.getElementById('t-kusp-date-text').value;
  const place = document.getElementById('t-place').value.trim();
  const assigneeId = document.getElementById('t-assignee').value;
  const dtpDate = document.getElementById('t-dtp-date').value;
  const initNum = document.getElementById('t-init-num').value.trim();
  const initDate = document.getElementById('t-init-date').value;
  let trueStatus = document.getElementById('t-true-status').value;
  const curStatus = document.getElementById('t-cur-status').value;

  const protNum = document.getElementById('t-prot-num').value.trim();
  const protDate = document.getElementById('t-prot-date').value;
  const courtDate = document.getElementById('t-court-date').value;
  const courtPenalty = document.getElementById('t-court-penalty').value;
  const stopClause = document.getElementById('t-stop-clause').value;
  const stopNum = document.getElementById('t-stop-num').value.trim();
  const stopDate = document.getElementById('t-stop-date').value;

  let mechStatus = document.getElementById('t-mech-status').value;
  const mechInitNum = document.getElementById('t-mech-init-num').value.trim();
  const mechInitDate = document.getElementById('t-mech-init-date').value;
  const mechDocNum = document.getElementById('t-mech-doc-num').value.trim();
  const mechDocDate = document.getElementById('t-mech-doc-date').value;
  const mechClause = document.getElementById('t-mech-clause').value.trim();
  const cleanDesc = document.getElementById('t-desc').value.trim();

  /* Светофор готовности закрытия дела: проверка обязательных пунктов чек-листа перед переводом в «Дело Завершено» */
  if (trueStatus === 'Дело Завершено' && taskId) {
    const rawCur = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
    const prevStage = rawCur ? parseRecord(rawCur).trueStatus : '';
    const reqItems = DTP_STAGE_CHECKLISTS[prevStage] || [];
    if (!areChecklistItemsCompleted(reqItems, prevChecklist)) {
      alert('⛔ Нельзя перевести дело в статус «Дело Завершено»: сначала отметьте все пункты чек-листа текущего этапа («' + prevStage + '») в карточке ДТП!');
      return;
    }
  }

  /* Автоматический переход в «Дело Завершено» по схеме 3.2.1.А, 3.2.1.В, 4.1.1, 4.3.1, 4.4.1 */
  if (trueStatus === 'Рассмотрено судом' || trueStatus === 'Материал прекращен') {
    trueStatus = 'Дело Завершено';
  }
  const createAutoMechOtkaz = (mechStatus === 'Отказ в возбуждении');
  if (mechStatus === 'Отказ в возбуждении' || mechStatus === 'Составлен протокол' || mechStatus === 'Материал прекращен') {
    mechStatus = 'Дело Завершено';
  }

  const normNum = dtpNum.toLowerCase().replace(/\s+/g, '');
  const duplicate = getAllDtp().find(function(existing) {
    if (taskId && String(existing.task_id) === String(taskId)) return false;
    return String(existing.dtpNum || '').toLowerCase().replace(/\s+/g, '') === normNum && String(existing.dtpDate) === String(dtpDate);
  });
  if (duplicate) {
    triggerShake('t-dtp-num');
    return alert('Запрет дублирования! Карточка ДТП № ' + dtpNum + ' от ' + formatDateRu(dtpDate) + ' уже есть в базе.');
  }

  const metaObj = {
    dtpNum: dtpNum,
    linkedKuspId: linkedKuspId,
    kuspNumText: kuspNumText,
    kuspDateText: kuspDateText,
    place: place,
    dtpDate: dtpDate,
    initNum: initNum,
    initDate: initDate,
    trueStatus: trueStatus,
    curStatus: curStatus,
    art1227ProtNum: protNum,
    art1227ProtDate: protDate,
    courtDate: courtDate,
    courtPenalty: courtPenalty,
    art1227StopNum: stopNum,
    art1227StopDate: stopDate,
    art1227Clause: stopClause,
    mechStatus: mechStatus,
    mechDecision: createAutoMechOtkaz ? 'Отказ в возбуждении' : mechStatus,
    mechInitNum: mechInitNum,
    mechInitDate: mechInitDate,
    mechDocNum: mechDocNum,
    mechDocDate: mechDocDate,
    mechClause: mechClause,
    checklist: prevChecklist
  };
  const fullDescription = (cleanDesc + '\n|||DTP_META:' + JSON.stringify(metaObj)).trim();

  const payloadData = {
    title: dtpNum,
    assignee_id: assigneeId,
    priority: 'medium',
    deadline: dtpDate,
    project: place,
    link: '',
    description: fullDescription
  };

  const afterSaveDtp = function(apiRes) {
    if (createAutoMechOtkaz) {
      const savedDtp = getAllDtp().find(function(d) {
        return (taskId && String(d.task_id) === String(taskId)) || (apiRes && apiRes.task_id && String(d.task_id) === String(apiRes.task_id)) || (d.dtpNum === dtpNum && d.dtpDate === dtpDate);
      });
      const dtpTaskId = savedDtp ? savedDtp.task_id : (taskId || (apiRes && apiRes.task_id) || '');
      const hasMechOtkaz = getAllOtkaz().some(function(o) {
        return o.otkazSource === 'mechanism' && ((dtpTaskId && String(o.linkedDtpId) === String(dtpTaskId)) || o.otkazNum === mechDocNum);
      });
      if (!hasMechOtkaz) {
        const issueDt = mechDocDate || getTodayLocalStr();
        const forceDt = adjustDeadlineArt48(addDaysToDateStr(issueDt, 10));
        const otkazMeta = {
          recordType: 'otkaz',
          otkazSource: 'mechanism',
          otkazNum: mechDocNum || dtpNum,
          linkedKuspId: '',
          linkedDtpId: dtpTaskId,
          parentNum: dtpNum,
          pddClause: mechClause,
          issueDate: issueDt,
          handDate: '',
          forceDate: forceDt,
          measure60Done: false,
          measure60DoneAt: ''
        };
        postAPI({
          action: 'add_task',
          status: 'Отказник',
          data: {
            title: 'ОТКАЗНИК № ' + (mechDocNum || dtpNum),
            assignee_id: assigneeId,
            priority: 'medium',
            deadline: forceDt,
            project: '__OTKAZ__',
            link: '',
            description: 'Отказник по механизму ДТП № ' + dtpNum + ' от ' + formatDateRu(dtpDate) + ' (' + place + ')\n|||DTP_META:' + JSON.stringify(otkazMeta)
          }
        }, function() {
          alert('✅ Вкладка «Механизм ДТП» завершена. В подразделе «Отказники по механизму ДТП» автоматически создана карточка.');
        });
      }
    }
  };

  closeModal();
  if (taskId) postAPI({ action: 'update_task', task_id: taskId, status: trueStatus, data: payloadData }, afterSaveDtp);
  else postAPI({ action: 'add_task', status: trueStatus, data: payloadData }, afterSaveDtp);
}

function deleteCurrentTask() {
  const taskId = document.getElementById('t-id').value;
  if (!taskId) return;
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
  if (raw && !canEditDtpRecord(raw.assignee_id)) return alert('У вас нет прав на удаление этой карточки.');
  if (!confirm('Удалить эту карточку ДТП?')) return;
  closeModal();
  postAPI({ action: 'delete_task', task_id: taskId });
}

/* МОДАЛЬНОЕ ОКНО ОТКАЗНИКА (ручное создание / редактирование) */
function populateOtkazParentSelects() {
  const kuspSel = clearBox('o-linked-kusp');
  kuspSel.appendChild(el('option', { value: '', text: '— Не выбран —' }));
  getAllKusp().forEach(function(k) {
    kuspSel.appendChild(el('option', { value: k.task_id, text: 'КУСП № ' + k.kuspNum + ' от ' + formatDateRu(k.kuspDate) }));
  });

  const dtpSel = clearBox('o-linked-dtp');
  dtpSel.appendChild(el('option', { value: '', text: '— Не выбрана —' }));
  getAllDtp().forEach(function(d) {
    dtpSel.appendChild(el('option', { value: d.task_id, text: 'ДТП № ' + d.dtpNum + ' от ' + formatDateRu(d.dtpDate) + ' — ' + d.place }));
  });
}

function onOtkazSourceChange() {
  const src = document.getElementById('o-source').value;
  document.getElementById('o-kusp-select-wrap').classList.toggle('hidden', src === 'mechanism');
  document.getElementById('o-dtp-select-wrap').classList.toggle('hidden', src !== 'mechanism');
  document.getElementById('o-pdd-wrap').classList.toggle('hidden', src !== 'mechanism');
}

function openOtkazModal(otkazId) {
  populateOtkazParentSelects();
  document.getElementById('o-id').value = otkazId || '';
  if (otkazId) {
    const raw = state.tasks.find(function(item) { return String(item.task_id) === String(otkazId); });
    const o = parseRecord(raw);
    if (!canEditOtkazRecord(o.assignee_id)) return alert('У вас нет прав на редактирование этого отказника.');
    document.getElementById('o-source').value = o.otkazSource || 'kusp';
    document.getElementById('o-num').value = o.otkazNum;
    document.getElementById('o-linked-kusp').value = o.linkedKuspId || '';
    document.getElementById('o-linked-dtp').value = o.linkedDtpId || '';
    document.getElementById('o-pdd').value = o.pddClause || '';
    document.getElementById('o-issue-date').value = o.issueDate;
    document.getElementById('o-hand-date').value = o.handDate || '';
    document.getElementById('o-force-date').value = o.forceDate;
    document.getElementById('o-note').value = o.cleanDesc || '';
    document.getElementById('o-delete-btn').classList.remove('hidden');
  } else {
    if (!hasPerm('manage_otkaz')) return alert('У вас нет разрешения на ведение раздела «Отказники».');
    document.getElementById('o-source').value = state.otkazSubtab === 'mechanism' ? 'mechanism' : 'kusp';
    document.getElementById('o-num').value = '';
    document.getElementById('o-linked-kusp').value = '';
    document.getElementById('o-linked-dtp').value = '';
    document.getElementById('o-pdd').value = '';
    document.getElementById('o-issue-date').value = getTodayLocalStr();
    document.getElementById('o-hand-date').value = '';
    autoFillOtkazForceDate();
    document.getElementById('o-note').value = '';
    document.getElementById('o-delete-btn').classList.add('hidden');
  }
  onOtkazSourceChange();
  document.getElementById('otkaz-modal').classList.remove('hidden');
}

function autoFillOtkazForceDate() {
  const handVal = document.getElementById('o-hand-date').value;
  const issueVal = document.getElementById('o-issue-date').value;
  const baseDate = handVal || issueVal;
  if (!baseDate) return;
  document.getElementById('o-force-date').value = adjustDeadlineArt48(addDaysToDateStr(baseDate, 10));
}

function closeOtkazModal() {
  document.getElementById('otkaz-modal').classList.add('hidden');
}

function submitOtkaz(e) {
  e.preventDefault();
  const id = document.getElementById('o-id').value;
  const otkazSource = document.getElementById('o-source').value === 'mechanism' ? 'mechanism' : 'kusp';
  const otkazNum = document.getElementById('o-num').value.trim();
  const linkedKuspId = otkazSource === 'kusp' ? document.getElementById('o-linked-kusp').value : '';
  const linkedDtpId = otkazSource === 'mechanism' ? document.getElementById('o-linked-dtp').value : '';
  const pddClause = otkazSource === 'mechanism' ? document.getElementById('o-pdd').value.trim() : '';
  const issueDate = document.getElementById('o-issue-date').value;
  const handDate = document.getElementById('o-hand-date').value;
  const forceDate = document.getElementById('o-force-date').value;
  const note = document.getElementById('o-note').value.trim();

  let parentNum = '';
  if (linkedKuspId) {
    const kObj = getAllKusp().find(function(k) { return String(k.task_id) === String(linkedKuspId); });
    if (kObj) parentNum = kObj.kuspNum;
  } else if (linkedDtpId) {
    const dObj = getAllDtp().find(function(d) { return String(d.task_id) === String(linkedDtpId); });
    if (dObj) parentNum = dObj.dtpNum;
  }

  let assigneeId = state.vkId;
  let prevMeasureDone = false;
  let prevMeasureDoneAt = '';
  if (id) {
    const raw = state.tasks.find(function(item) { return String(item.task_id) === String(id); });
    if (raw) {
      if (!canEditOtkazRecord(raw.assignee_id)) return alert('Нет прав на редактирование чужого отказника.');
      const oldParsed = parseRecord(raw);
      assigneeId = raw.assignee_id;
      prevMeasureDone = oldParsed.measure60Done;
      prevMeasureDoneAt = oldParsed.measure60DoneAt;
    }
  }

  const metaObj = {
    recordType: 'otkaz',
    otkazSource: otkazSource,
    otkazNum: otkazNum,
    linkedKuspId: linkedKuspId,
    linkedDtpId: linkedDtpId,
    parentNum: parentNum,
    pddClause: pddClause,
    issueDate: issueDate,
    handDate: handDate,
    forceDate: forceDate,
    measure60Done: prevMeasureDone,
    measure60DoneAt: prevMeasureDoneAt
  };
  const fullDesc = (note + '\n|||DTP_META:' + JSON.stringify(metaObj)).trim();

  const payloadData = {
    title: 'ОТКАЗНИК № ' + otkazNum,
    assignee_id: assigneeId,
    priority: 'medium',
    deadline: forceDate,
    project: '__OTKAZ__',
    link: '',
    description: fullDesc
  };

  closeOtkazModal();
  if (id) postAPI({ action: 'update_task', task_id: id, status: prevMeasureDone ? 'Мера 60 внесена' : 'Отказник', data: payloadData });
  else postAPI({ action: 'add_task', status: 'Отказник', data: payloadData });
}

function deleteCurrentOtkaz() {
  const id = document.getElementById('o-id').value;
  if (!id) return;
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(id); });
  if (raw && !canEditOtkazRecord(raw.assignee_id)) return alert('Нет прав на удаление чужого отказника.');
  if (!confirm('Удалить запись об отказнике?')) return;
  closeOtkazModal();
  postAPI({ action: 'delete_task', task_id: id });
}
/* РАЗДЕЛ УПРАВЛЕНИЯ (СТАРШИЙ ИНСПЕКТОР) */
function switchManageSubtab(sub) {
  triggerHaptic(10);
  state.manageSubtab = sub;
  document.getElementById('manage-sub-control').classList.toggle('hidden', sub !== 'control');
  document.getElementById('manage-sub-assign').classList.toggle('hidden', sub !== 'assign');
  document.getElementById('manage-sub-team').classList.toggle('hidden', sub !== 'team');

  document.getElementById('manage-btn-control').classList.toggle('secondary', sub !== 'control');
  document.getElementById('manage-btn-assign').classList.toggle('secondary', sub !== 'assign');
  document.getElementById('manage-btn-team').classList.toggle('secondary', sub !== 'team');

  if (sub === 'assign') renderOrderTemplatesBar();
}

function setControlSubFilter(mode, btn) {
  triggerHaptic(10);
  state.controlSubFilter = mode;
  document.querySelectorAll('#manage-sub-control .chip').forEach(function(c) { c.classList.remove('active'); });
  btn.classList.add('active');
  renderControlTab();
}

function getOrderTemplates() {
  const defaults = [
    'Внести расписанное ДТП в базу приложения.',
    'Закрыть материал КУСП и внести итоговое решение.',
    'Продлить срок расследования по ст. 28.7 КоАП РФ и уведомить потерпевшего.',
    'Внести меру № 60 в ФИС по вступившему в силу определению об отказе.'
  ];
  try {
    const raw = localStorage.getItem('pwa_order_templates');
    const custom = raw ? JSON.parse(raw) : [];
    return defaults.concat(Array.isArray(custom) ? custom : []);
  } catch (e) {
    return defaults;
  }
}

function saveCurrentOrderAsTemplate() {
  const txt = document.getElementById('ord-text').value.trim();
  if (!txt) return alert('Введите текст поручения, чтобы сохранить его в шаблоны.');
  try {
    const raw = localStorage.getItem('pwa_order_templates');
    const custom = raw ? JSON.parse(raw) : [];
    if (custom.indexOf(txt) === -1) {
      custom.push(txt);
      localStorage.setItem('pwa_order_templates', JSON.stringify(custom));
    }
    renderOrderTemplatesBar();
    triggerHaptic(20);
    alert('✅ Текст сохранён в быстрые шаблоны поручений!');
  } catch (e) {}
}

function renderOrderTemplatesBar() {
  const bar = clearBox('ord-templates-bar');
  if (!bar) return;
  getOrderTemplates().forEach(function(tpl) {
    const shortLabel = tpl.length > 34 ? (tpl.slice(0, 34) + '…') : tpl;
    bar.appendChild(el('span', {
      className: 'tpl-chip',
      title: tpl,
      text: '+ ' + shortLabel,
      onclick: function() {
        document.getElementById('ord-text').value = tpl;
        triggerHaptic(12);
      }
    }));
  });
}

function submitOrder(e) {
  e.preventDefault();
  if (!hasPerm('issue_orders')) return;
  const assigneeId = document.getElementById('ord-assignee').value;
  const orderText = document.getElementById('ord-text').value.trim();
  if (!orderText) return alert('Введите текст поручения.');

  const todayStr = getTodayLocalStr();
  const metaObj = {
    recordType: 'order',
    orderType: 'custom_order',
    orderDate: todayStr,
    issuerId: state.vkId,
    completedByUser: false,
    completedAt: ''
  };
  const fullDesc = (orderText + '\n|||DTP_META:' + JSON.stringify(metaObj)).trim();
  document.getElementById('ord-text').value = '';

  const targetUser = state.users.find(function(u) { return String(u.vk_id) === String(assigneeId); });
  const duplicateSmsAfter = function() {
    if (!targetUser) return;
    let phone = parseUserPhone(targetUser);
    const cleanName = getCleanUserName(targetUser);
    if (!phone) {
      const entered = prompt('Поручение отправлено.\nУ сотрудника «' + cleanName + '» не указан телефон. Введите номер для дублирования СМС (или Отмена):', '+7');
      if (!entered) return;
      phone = entered.replace(/[^\d+]/g, '');
    }
    if (phone && phone.length >= 6) {
      const smsBody = 'МОЙ РОЗЫСК. Поручение для ' + cleanName + ': ' + orderText;
      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
      window.location.href = 'sms:' + encodeURIComponent(phone) + (isIOS ? '&' : '?') + 'body=' + encodeURIComponent(smsBody);
    }
  };

  postAPI({
    action: 'add_task',
    status: 'Поручено',
    data: {
      title: 'Письменное поручение',
      assignee_id: assigneeId,
      priority: 'high',
      deadline: todayStr,
      project: '__ORDER__',
      link: '',
      description: fullDesc
    }
  }, duplicateSmsAfter);
}

function renderManageOrders() {
  const list = clearBox('manage-orders-list');
  if (!list) return;
  const orders = getAllOrders();
  if (!orders.length) {
    list.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:24px;', text: 'Выданных поручений пока нет' }));
    return;
  }

  orders.slice().reverse().forEach(function(ord) {
    list.appendChild(el('div', { className: 'card' + (!ord.completedByUser ? ' urgent-border' : '') }, [
      el('div', { className: 'post-header', style: 'margin-bottom:6px;' }, [
        el('div', null, [
          el('div', { className: 'card-title', text: '📌 ' + (ord.title || 'Письменное поручение') }),
          el('div', { className: 'meta', text: 'Исполнитель: ' + getUserDisplayName(ord.assignee_id) + (ord.orderDate ? ' • ' + formatDateRu(ord.orderDate) : '') })
        ]),
        el('div', { className: 'row', style: 'gap:6px;' }, [
          el('span', {
            className: 'koap-badge' + (ord.completedByUser ? ' success' : ' exceeded'),
            text: ord.completedByUser ? ('Выполнено' + (ord.completedAt ? ' (' + ord.completedAt + ')' : '')) : 'В работе'
          }),
          el('button', {
            className: 'icon-btn',
            title: 'Удалить',
            text: '✕',
            onclick: function() { if (confirm('Удалить запись?')) postAPI({ action: 'delete_task', task_id: ord.task_id }); }
          })
        ])
      ]),
      el('div', { style: 'font-size:13.5px; white-space:pre-line;', text: ord.cleanDesc || ord.title })
    ]));
  });
}

function copyDailyDepartmentReport() {
  const dutyDate = getDutyDateStr();
  const dtps = getAllDtp();
  const activeDtp = dtps.filter(function(t) { return t.trueStatus !== 'Дело Завершено' && t.trueStatus !== 'Окончено'; });
  const overdueDtp = activeDtp.filter(function(t) { return t.koapExceeded || t.mechUrgent; });
  const kusps = getAllKusp().filter(function(k) { return getKuspLinkedState(k).effectiveStage === 'На рассмотрении'; });
  const overdueKusp = kusps.filter(function(k) { return getKuspLinkedState(k).deadlineInfo.overdue; });
  const dutyUsers = state.schedule
    .filter(function(s) { return s.type === 'duty' && normalizeDateStr(s.date) === dutyDate; })
    .map(function(s) { return getUserDisplayName(s.vk_id); });

  const report = [
    '📊 СВОДКА «МОЙ РОЗЫСК» (смена с 09:00 ' + formatDateRu(dutyDate) + ')',
    '🚓 На дежурстве: ' + (dutyUsers.length ? dutyUsers.join(', ') : 'не назначено'),
    '🚗 ДТП в производстве: ' + activeDtp.length + ' (просрочено: ' + overdueDtp.length + ')',
    '📋 КУСП на рассмотрении (срок 7 дн.): ' + kusps.length + ' (просрочено: ' + overdueKusp.length + ')',
    '📄 Отказников в базе: ' + getAllOtkaz().length
  ].join('\n');

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(report).then(function() {
      triggerHaptic(25);
      alert('✅ Сводка скопирована в буфер обмена:\n\n' + report);
    }).catch(function() { prompt('Скопируйте сводку:', report); });
  } else {
    prompt('Скопируйте сводку:', report);
  }
}

function renderManageTab() {
  if (!canOpenManageTab()) return;
  renderControlTab();
  renderManageOrders();
  renderTeam();
}

function renderControlTab() {
  const container = clearBox('control-list');
  if (!container) return;
  const todayStr = getTodayLocalStr();

  /* Режим 2: Непроверенные старшим инспектором чек-листы */
  if (state.controlSubFilter === 'unverified') {
    const unverifiedItems = [];
    getAllDtp().forEach(function(t) {
      const stageItems = (DTP_STAGE_CHECKLISTS[t.trueStatus] || []).concat(MECH_STAGE_CHECKLISTS[t.mechStatus] || []);
      const pending = stageItems.filter(function(it) {
        const st = t.checklist && t.checklist[it.key];
        return st && st.done && !st.verified;
      });
      if (pending.length > 0) {
        unverifiedItems.push({ kind: 'dtp', record: t, items: pending });
      }
    });
    getAllKusp().forEach(function(k) {
      const stageItems = KUSP_CHECKLIST_BY_DECISION[k.kuspDecision] || [];
      const pending = stageItems.filter(function(it) {
        const st = k.checklist && k.checklist[it.key];
        return st && st.done && !st.verified;
      });
      if (pending.length > 0) {
        unverifiedItems.push({ kind: 'kusp', record: k, items: pending });
      }
    });

    if (!unverifiedItems.length) {
      container.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:32px;', text: '✅ Все выполненные пункты чек-листов проверены старшим инспектором' }));
      return;
    }

    unverifiedItems.forEach(function(entry) {
      const r = entry.record;
      const title = entry.kind === 'dtp'
        ? ('🚗 ДТП № ' + r.dtpNum + ' — ' + r.place)
        : ('📋 КУСП № ' + r.kuspNum + ' от ' + formatDateRu(r.kuspDate));
      container.appendChild(el('div', {
        className: 'card status-extended-amber',
        style: 'cursor:pointer;',
        onclick: function() {
          if (entry.kind === 'dtp') {
            switchTab('tasks', document.getElementById('nav-btn-tasks'));
            switchDeptSubtab('dtp');
            state.expandedDtp[r.task_id] = true;
            renderTasks();
          } else {
            switchTab('tasks', document.getElementById('nav-btn-tasks'));
            switchDeptSubtab('kusp');
            state.expandedKusp[r.task_id] = true;
            renderDeptKusp();
          }
        }
      }, [
        el('div', { className: 'card-title', text: title }),
        el('div', { className: 'meta', style: 'margin-bottom:6px;', text: 'Инспектор: ' + getUserDisplayName(r.assignee_id) + ' • Ожидает проверки: ' + entry.items.length + ' п.' }),
        el('div', null, entry.items.map(function(it) {
          return el('div', { className: 'meta', style: 'font-size:12px; color:var(--text);', text: '☑️ ' + it.label });
        }))
      ]));
    });
    return;
  }

  /* Режим 1: Просрочки по ДТП, КУСП и Отказникам */
  const overdueDtp = getAllDtp().filter(function(t) {
    const isDone = t.trueStatus === 'Дело Завершено' || t.trueStatus === 'Окончено';
    return (t.koapExceeded || t.mechUrgent) && !isDone;
  });

  const overdueKusp = getAllKusp().filter(function(k) {
    const info = getKuspLinkedState(k);
    return info.effectiveStage === 'На рассмотрении' && info.deadlineInfo.overdue;
  });

  const activeOtkaz = getAllOtkaz().filter(function(o) {
    return o.forceDate && todayStr >= o.forceDate && !o.measure60Done;
  });

  if (!overdueDtp.length && !overdueKusp.length && !activeOtkaz.length) {
    container.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:32px;', text: '✅ Просроченных материалов ДТП, КУСП (7 дн.) и отказников нет' }));
    return;
  }

  const grouped = {};
  state.users.forEach(function(u) {
    grouped[String(u.vk_id)] = { user: u, dtps: [], kusps: [], otkazs: [] };
  });

  overdueDtp.forEach(function(t) {
    const uid = String(t.assignee_id);
    if (!grouped[uid]) grouped[uid] = { user: { vk_id: uid, full_name: uid, role: 'worker' }, dtps: [], kusps: [], otkazs: [] };
    grouped[uid].dtps.push(t);
  });
  overdueKusp.forEach(function(k) {
    const uid = String(k.assignee_id);
    if (!grouped[uid]) grouped[uid] = { user: { vk_id: uid, full_name: uid, role: 'worker' }, dtps: [], kusps: [], otkazs: [] };
    grouped[uid].kusps.push(k);
  });
  activeOtkaz.forEach(function(o) {
    const uid = String(o.assignee_id);
    if (!grouped[uid]) grouped[uid] = { user: { vk_id: uid, full_name: uid, role: 'worker' }, dtps: [], kusps: [], otkazs: [] };
    grouped[uid].otkazs.push(o);
  });

  Object.keys(grouped).forEach(function(uid) {
    const entry = grouped[uid];
    const totalCount = entry.dtps.length + entry.kusps.length + entry.otkazs.length;
    if (!totalCount) return;

    const cleanName = getCleanUserName(entry.user);
    const phone = parseUserPhone(entry.user);
    const itemsList = [];

    entry.dtps.forEach(function(t) {
      itemsList.push(el('div', {
        className: 'notif-item urgent',
        style: 'margin-bottom:6px;',
        onclick: function() { openEditModal(t.task_id); }
      }, [
        el('div', { className: 'row', style: 'justify-content:space-between; gap:6px;' }, [
          el('div', { style: 'font-weight:700; font-size:14px;', text: '📍 ' + t.place }),
          el('span', { className: 'koap-badge exceeded', text: t.koapExceeded ? t.koapReason : 'Срок мех. 60 дн.' })
        ]),
        el('div', { className: 'meta', style: 'font-size:12px; margin-top:3px;', text: 'ДТП № ' + t.dtpNum + ' от ' + formatDateRu(t.dtpDate) + ' • ' + t.trueStatus })
      ]));
    });

    entry.kusps.forEach(function(k) {
      const dl = getKuspLinkedState(k).deadlineInfo;
      itemsList.push(el('div', {
        className: 'notif-item urgent',
        style: 'margin-bottom:6px;',
        onclick: function() { openKuspModal(k.task_id); }
      }, [
        el('div', { className: 'row', style: 'justify-content:space-between; gap:6px;' }, [
          el('div', { style: 'font-weight:700; font-size:14px;', text: '📋 КУСП № ' + k.kuspNum + ' от ' + formatDateRu(k.kuspDate) }),
          el('span', { className: 'koap-badge exceeded', text: dl.reason })
        ]),
        el('div', { className: 'meta', style: 'font-size:12px; margin-top:3px;', text: '7-дневный срок истёк ' + formatDateRu(dl.deadlineStr) })
      ]));
    });

    entry.otkazs.forEach(function(o) {
      const srcLbl = o.otkazSource === 'mechanism' ? 'Механизм ДТП' : 'КУСП';
      itemsList.push(el('div', {
        className: 'notif-item urgent',
        style: 'margin-bottom:6px; border-left-color: var(--warning);',
        onclick: function() { openOtkazModal(o.task_id); }
      }, [
        el('div', { className: 'row', style: 'justify-content:space-between; gap:6px;' }, [
          el('div', { style: 'font-weight:700; font-size:14px;', text: '📄 Отказник № ' + o.otkazNum + ' (' + srcLbl + ')' }),
          el('span', { className: 'koap-badge exceeded', text: 'Мера № 60 в ФИС!' })
        ]),
        el('div', { className: 'meta', style: 'font-size:12px; margin-top:3px;', text: 'Вступило в силу: ' + formatDateRu(o.forceDate) })
      ]));
    });

    container.appendChild(el('div', { className: 'card urgent-border' }, [
      el('div', { className: 'post-header', style: 'margin-bottom:10px; flex-wrap:wrap; gap:8px;' }, [
        el('div', { className: 'post-author' }, [
          buildAvatarNode(entry.user, 'post-avatar'),
          el('div', null, [
            el('div', { className: 'card-title', text: cleanName }),
            el('div', { className: 'meta', text: getRoleLabel(entry.user.role) + (phone ? ' • ' + phone : '') + ' • На контроле: ' + totalCount })
          ])
        ]),
        el('button', {
          className: 'small sms-btn',
          text: '💬 Отправить СМС',
          onclick: function() { sendControlSms(entry.user, entry.dtps, entry.kusps, entry.otkazs); }
        })
      ]),
      el('div', null, itemsList)
    ]));
  });
}

function sendControlSms(userObj, dtps, kusps, otkazs) {
  let phone = parseUserPhone(userObj);
  const cleanName = getCleanUserName(userObj);
  if (!phone) {
    const entered = prompt('У сотрудника «' + cleanName + '» не указан телефон.\nВведите номер для СМС:', '+7');
    if (!entered) return;
    phone = entered.replace(/[^\d+]/g, '');
  }
  const lines = ['МОЙ РОЗЫСК. ' + cleanName + ', у вас на контроле материалы:'];
  let n = 1;
  dtps.forEach(function(t) { lines.push((n++) + ') ДТП № ' + t.dtpNum + ' от ' + formatDateRu(t.dtpDate) + ' (' + t.place + ') — ' + t.koapReason + '.'); });
  kusps.forEach(function(k) { lines.push((n++) + ') КУСП № ' + k.kuspNum + ' от ' + formatDateRu(k.kuspDate) + ' — превышен срок 7 дн.'); });
  otkazs.forEach(function(o) { lines.push((n++) + ') Отказник № ' + o.otkazNum + ' вступил в силу ' + formatDateRu(o.forceDate) + ' — внесите меру № 60 в ФИС.'); });

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  window.location.href = 'sms:' + encodeURIComponent(phone) + (isIOS ? '&' : '?') + 'body=' + encodeURIComponent(lines.join('\n'));
}

/* СОСТАВ КОМАНДЫ, ПАРОЛИ И РАЗРЕШЕНИЯ */
function attachTeamRowDrag(rowNode, userId) {
  let pressTimer = null;
  let dragging = false;
  let targetId = null;

  rowNode.addEventListener('touchstart', function(e) {
    if (e.target.closest('button')) return;
    pressTimer = setTimeout(function() {
      dragging = true;
      rowNode.classList.add('row-dragging');
      triggerHaptic(25);
    }, 280);
  }, { passive: true });

  rowNode.addEventListener('touchmove', function(e) {
    if (!dragging) { clearTimeout(pressTimer); return; }
    e.preventDefault();
    const touch = e.touches[0];
    const elUnder = document.elementFromPoint(touch.clientX, touch.clientY);
    const overRow = elUnder ? elUnder.closest('.user-item') : null;
    document.querySelectorAll('.user-item').forEach(function(n) { n.classList.remove('row-drag-over'); });
    if (overRow && overRow !== rowNode) {
      overRow.classList.add('row-drag-over');
      targetId = overRow.getAttribute('data-vk-id');
    }
  }, { passive: false });

  rowNode.addEventListener('touchend', function() {
    clearTimeout(pressTimer);
    if (dragging) {
      dragging = false;
      rowNode.classList.remove('row-dragging');
      document.querySelectorAll('.user-item').forEach(function(n) { n.classList.remove('row-drag-over'); });
      if (targetId && String(targetId) !== String(userId)) {
        moveUserInOrder(userId, targetId);
        renderActiveAndGlobalViews();
      }
      targetId = null;
    }
  });
}

function renderTeam() {
  if (!canOpenManageTab()) return;
  const list = clearBox('team-list');
  if (!list) return;
  const canManage = isSeniorInspector() || hasPerm('manage_team');

  state.users.forEach(function(u) {
    const isSelf = String(u.vk_id) === String(state.vkId);
    const cleanName = getCleanUserName(u);
    const phone = parseUserPhone(u);
    const perms = getUserPermissions(u);
    const enabledCount = PERMISSION_DEFS.filter(function(p) { return !!perms[p.key]; }).length;

    const itemNode = el('div', { className: 'user-item', 'data-vk-id': String(u.vk_id) }, [
      el('div', { className: 'post-author' }, [
        canManage ? el('span', { className: 'drag-grip', text: '☰' }) : null,
        buildAvatarNode(u, 'post-avatar'),
        el('div', null, [
          el('div', { style: 'font-weight:700; font-size:14px;', text: cleanName + (isSelf ? ' (Вы)' : '') }),
          el('div', { className: 'meta', text: 'ID: ' + u.vk_id + ' • ' + getRoleLabel(u.role) + ' • Прав: ' + enabledCount + '/' + PERMISSION_DEFS.length + (phone ? ' • ' + phone : '') })
        ])
      ]),
      canManage ? el('div', { className: 'row', style: 'gap:6px; flex-wrap:wrap; justify-content:flex-end;' }, [
        el('button', {
          className: 'icon-btn',
          title: 'Настройки, пароль и разрешения',
          text: '🔐',
          onclick: function() { openEditUserModal(u.vk_id); }
        }),
        !isSelf ? el('button', {
          className: 'small danger',
          text: '✕',
          onclick: function() { removeUser(u.vk_id, cleanName); }
        }) : null
      ]) : null
    ]);

    if (canManage) attachTeamRowDrag(itemNode, u.vk_id);
    list.appendChild(itemNode);
  });
}

function addUser() {
  if (!isSeniorInspector()) return;
  const newId = document.getElementById('new-user-id').value.trim();
  const fullName = document.getElementById('new-user-name').value.trim();
  const password = document.getElementById('new-user-pass').value.trim();
  const phone = document.getElementById('new-user-phone').value.trim();
  const about = document.getElementById('new-user-about').value.trim();
  const role = document.getElementById('new-user-role').value;
  if (!newId || !fullName) return alert('Заполните ID и ФИО сотрудника');

  const storedName = phone ? (fullName + ' (' + phone + ')') : fullName;
  const defPerms = getDefaultPermissions(role);
  saveUserProfileExtra(newId, { full_name: fullName, phone: phone, about: about, permissions: defPerms });

  postAPI({
    action: 'add_user',
    new_vk_id: newId,
    full_name: storedName,
    role: role,
    password: password,
    permissions: JSON.stringify(defPerms)
  });

  document.getElementById('new-user-id').value = '';
  document.getElementById('new-user-name').value = '';
  document.getElementById('new-user-pass').value = '';
  document.getElementById('new-user-phone').value = '';
  document.getElementById('new-user-about').value = '';
}

function renderPermissionsCheckboxes(permsObj) {
  const box = clearBox('eu-perms-list');
  PERMISSION_DEFS.forEach(function(p) {
    const chk = el('input', { type: 'checkbox', className: 'perm-checkbox', id: 'perm-chk-' + p.key });
    chk.checked = !!permsObj[p.key];
    box.appendChild(el('label', { className: 'perm-row', style: 'margin-bottom:0; cursor:pointer; color:var(--text);' }, [
      el('span', { text: p.label }),
      chk
    ]));
  });
}

function applyDefaultPermissionsForRole() {
  renderPermissionsCheckboxes(getDefaultPermissions(document.getElementById('eu-role').value));
}

function openEditUserModal(targetVkId) {
  if (!isSeniorInspector()) return;
  const u = state.users.find(function(item) { return String(item.vk_id) === String(targetVkId); });
  if (!u) return;

  document.getElementById('eu-vk-id').value = u.vk_id;
  document.getElementById('eu-id-label').textContent = 'Персональный ID: ' + u.vk_id;
  document.getElementById('eu-name').value = getCleanUserName(u);
  document.getElementById('eu-password').value = '';
  document.getElementById('eu-phone').value = parseUserPhone(u);
  document.getElementById('eu-about').value = getUserAboutText(u);
  document.getElementById('eu-role').value = u.role || 'worker';
  document.getElementById('eu-role').disabled = String(u.vk_id) === String(state.vkId);
  renderPermissionsCheckboxes(getUserPermissions(u));
  document.getElementById('edit-user-modal').classList.remove('hidden');
}

function closeEditUserModal() {
  document.getElementById('edit-user-modal').classList.add('hidden');
}

function submitEditUser(e) {
  e.preventDefault();
  if (!isSeniorInspector()) return;
  const targetId = document.getElementById('eu-vk-id').value;
  const newName = document.getElementById('eu-name').value.trim();
  const newPassword = document.getElementById('eu-password').value.trim();
  const newPhone = document.getElementById('eu-phone').value.trim();
  const newAbout = document.getElementById('eu-about').value.trim();
  const newRole = document.getElementById('eu-role').value;
  if (!newName) return;

  const newPerms = {};
  PERMISSION_DEFS.forEach(function(p) {
    const chk = document.getElementById('perm-chk-' + p.key);
    newPerms[p.key] = chk ? !!chk.checked : false;
  });

  const existingExtra = getUserProfileExtra(targetId);
  saveUserProfileExtra(targetId, Object.assign({}, existingExtra, {
    full_name: newName,
    phone: newPhone,
    about: newAbout,
    permissions: newPerms
  }));

  const storedName = newPhone ? (newName + ' (' + newPhone + ')') : newName;
  closeEditUserModal();

  postAPI({
    action: 'manage_user',
    sub_action: 'update_full',
    target_vk_id: targetId,
    new_role: String(targetId) === String(state.vkId) ? 'admin' : newRole,
    full_name: storedName,
    password: newPassword,
    permissions: JSON.stringify(newPerms)
  });
}

function removeUser(targetId, name) {
  if (!isSeniorInspector()) return;
  if (!confirm('Удалить сотрудника ' + name + ' из команды?')) return;
  postAPI({ action: 'manage_user', sub_action: 'delete', target_vk_id: targetId });
}

/* ВЕСОВОЙ РАСЧЁТ НАГРУЗКИ (сложность закрытых дел + дежурства 09:00–09:00) */
function switchWorkloadSubtab(sub) {
  triggerHaptic(10);
  document.getElementById('wl-part-load').classList.toggle('hidden', sub !== 'load');
  document.getElementById('wl-part-analytics').classList.toggle('hidden', sub !== 'analytics');
  document.getElementById('wl-sub-btn-load').classList.toggle('active', sub === 'load');
  document.getElementById('wl-sub-btn-analytics').classList.toggle('active', sub === 'analytics');
  if (sub === 'analytics') renderAnalyticsDashboard();
}

function getWorkloadRank(effectiveLoad, avgLoad) {
  if (avgLoad <= 0) return effectiveLoad > 0 ? { label: '🛠️ Работяга', cls: 'rank-worker' } : { label: '🐢 Лентяй', cls: 'rank-sloth' };
  const ratio = effectiveLoad / avgLoad;
  if (ratio < 0.65) return { label: '🐢 Лентяй', cls: 'rank-sloth' };
  if (ratio <= 1.05) return { label: '🛠️ Работяга', cls: 'rank-worker' };
  if (ratio <= 1.25) return { label: '⚡ Мастер', cls: 'rank-master' };
  return { label: '👑 Легенда', cls: 'rank-legend' };
}

function createSvgRing(percent, color, labelText) {
  const svgNS = 'http://w3.org';
  const radius = 21;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const offset = circumference - (clamped / 100) * circumference;

  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'wl-ring-svg');
  svg.setAttribute('viewBox', '0 0 54 54');

  const bgCircle = document.createElementNS(svgNS, 'circle');
  bgCircle.setAttribute('class', 'wl-ring-bg');
  bgCircle.setAttribute('cx', '27');
  bgCircle.setAttribute('cy', '27');
  bgCircle.setAttribute('r', String(radius));

  const fgCircle = document.createElementNS(svgNS, 'circle');
  fgCircle.setAttribute('class', 'wl-ring-fg');
  fgCircle.setAttribute('cx', '27');
  fgCircle.setAttribute('cy', '27');
  fgCircle.setAttribute('r', String(radius));
  fgCircle.setAttribute('stroke', color);
  fgCircle.setAttribute('stroke-dasharray', String(circumference));
  fgCircle.setAttribute('stroke-dashoffset', String(offset));

  svg.appendChild(bgCircle);
  svg.appendChild(fgCircle);

  return el('div', { className: 'wl-ring-wrap' }, [
    svg,
    el('div', { className: 'wl-ring-text', text: labelText })
  ]);
}

function renderWorkload() {
  const monthInput = document.getElementById('workload-month');
  if (monthInput) monthInput.disabled = !isSeniorInspector();
  const targetMonth = monthInput.value;
  if (!targetMonth || !state.users.length) return;

  const parts = targetMonth.split('-');
  const daysInMonth = new Date(Number(parts[0]), Number(parts[1]), 0).getDate();

  const monthTasks = getAllDtp().filter(function(t) {
    return (t.initDate || t.dtpDate || '').indexOf(targetMonth) === 0;
  });

  const stats = state.users.map(function(u) {
    const userDtps = monthTasks.filter(function(t) { return String(t.assignee_id) === String(u.vk_id); });
    let weightedPoints = 0;
    userDtps.forEach(function(t) {
      if (t.courtPenalty || t.art1227ProtNum) weightedPoints += 1.5;
      else weightedPoints += 1.0;
    });

    const userEvents = state.schedule.filter(function(s) {
      return String(s.vk_id) === String(u.vk_id) && normalizeDateStr(s.date).indexOf(targetMonth) === 0;
    });

    const vacDays = userEvents.filter(function(s) { return s.type === 'vacation'; }).length;
    const sickDays = userEvents.filter(function(s) { return s.type === 'sick'; }).length;
    const dutyDays = userEvents.filter(function(s) { return s.type === 'duty'; }).length;
    const absentDays = vacDays + sickDays;

    /* Каждое дежурство 09:00–09:00 добавляет +0.5 балла */
    const dutyPoints = dutyDays * 0.5;
    const basePoints = weightedPoints + dutyPoints;

    return {
      user: u,
      actualCount: userDtps.length,
      basePoints: basePoints,
      vacDays: vacDays,
      sickDays: sickDays,
      dutyDays: dutyDays,
      absentDays: absentDays
    };
  });

  const totalPoints = stats.reduce(function(acc, s) { return acc + s.basePoints; }, 0);
  const avgLoad = totalPoints / state.users.length;

  stats.forEach(function(s) {
    s.bonusLoad = avgLoad * (s.absentDays / daysInMonth);
    s.effectiveLoad = s.basePoints + s.bonusLoad;
  });

  stats.sort(function(a, b) { return b.effectiveLoad - a.effectiveLoad; });

  const summaryBox = clearBox('workload-summary');
  summaryBox.appendChild(el('div', { style: 'font-size:13px; font-weight:800;', text: 'Всего ДТП: ' + monthTasks.length }));
  summaryBox.appendChild(el('div', { className: 'meta', style: 'font-size:11.5px;', text: 'Средний балл: ' + avgLoad.toFixed(1) }));

  const maxLoad = Math.max.apply(null, stats.map(function(s) { return s.effectiveLoad; }).concat([5]));
  const listBox = clearBox('workload-list');

  stats.forEach(function(s, index) {
    const cleanName = getCleanUserName(s.user);
    const totalPct = Math.min(100, Math.round((s.effectiveLoad / maxLoad) * 100));
    const actualPct = Math.min(100, Math.round((s.basePoints / maxLoad) * 100));
    const bonusPct = Math.max(0, totalPct - actualPct);
    const isOverloaded = s.effectiveLoad > avgLoad * 1.2 && s.effectiveLoad > 0;
    const ringColor = isOverloaded ? '#dc2626' : '#0052cc';
    const rank = getWorkloadRank(s.effectiveLoad, avgLoad);

    const stackedSegments = isOverloaded
      ? [el('div', { className: 'wl-seg-over', style: 'width:' + totalPct + '%;' })]
      : [
          el('div', { className: 'wl-seg-actual', style: 'width:' + actualPct + '%;' }),
          bonusPct > 0 ? el('div', { className: 'wl-seg-bonus', style: 'width:' + bonusPct + '%;' }) : null
        ];

    listBox.appendChild(el('div', { className: 'card' }, [
      el('div', { className: 'wl-card-top' }, [
        el('div', { className: 'post-author' }, [
          buildAvatarNode(s.user, 'post-avatar'),
          el('div', null, [
            el('div', { className: 'row', style: 'flex-wrap:wrap; gap:4px;' }, [
              el('span', { className: 'card-title', text: cleanName + (s.user.role === 'admin' ? ' ⭐' : '') }),
              el('span', { className: 'rank-badge ' + rank.cls, text: rank.label })
            ]),
            el('div', { className: 'meta', text: '#' + (index + 1) + ' • ДТП: ' + s.actualCount + ' • Дежурств: ' + s.dutyDays + ' • Баллы: ' + s.effectiveLoad.toFixed(1) })
          ])
        ]),
        createSvgRing(totalPct, ringColor, s.effectiveLoad.toFixed(1))
      ]),
      el('div', { className: 'wl-stacked-bar' }, stackedSegments)
    ]));
  });
}

function renderAnalyticsDashboard() {
  const box = clearBox('analytics-dashboard');
  if (!box) return;
  const period = document.getElementById('analytics-period').value;
  const targetMonth = document.getElementById('workload-month').value;

  const dtps = getAllDtp().filter(function(t) {
    if (period === 'all') return true;
    return (t.initDate || t.dtpDate || '').indexOf(targetMonth) === 0;
  });

  if (!dtps.length) {
    box.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:28px;', text: 'За выбранный период материалов ДТП нет' }));
    return;
  }

  const total = dtps.length;
  const cntVozb = dtps.filter(function(t) { return t.trueStatus === 'Дело возбуждено'; }).length;
  const cntProd = dtps.filter(function(t) { return t.trueStatus === 'Дело продлено'; }).length;
  const cntOkon = dtps.filter(function(t) { return t.trueStatus === 'Дело Завершено' || t.trueStatus === 'Окончено'; }).length;

  box.appendChild(el('div', { className: 'card' }, [
    el('div', { className: 'card-title', style: 'margin-bottom:10px;', text: '📈 Воронка производства (Всего: ' + total + ')' }),
    el('div', { className: 'an-kpi-grid' }, [
      el('div', { className: 'an-kpi-item' }, [el('div', { className: 'an-kpi-num', style: 'color:var(--accent);', text: cntVozb }), el('div', { className: 'an-kpi-lbl', text: 'Возбуждено' })]),
      el('div', { className: 'an-kpi-item' }, [el('div', { className: 'an-kpi-num', style: 'color:var(--warning);', text: cntProd }), el('div', { className: 'an-kpi-lbl', text: 'Продлено' })]),
      el('div', { className: 'an-kpi-item' }, [el('div', { className: 'an-kpi-num', style: 'color:var(--success);', text: cntOkon }), el('div', { className: 'an-kpi-lbl', text: 'Дело Завершено' })])
    ])
  ]));
}

/* ЕДИНЫЙ ГРАФИК ДЕЖУРСТВ (09:00–09:00) */
function renderSchedule() {
  const fMonth = document.getElementById('filter-month').value;
  if (!fMonth) return;

  const canEditSched = hasPerm('edit_schedule');
  const roleHint = document.getElementById('roster-role-hint');
  if (roleHint) {
    roleHint.textContent = canEditSched
      ? 'Смена дежурного длится с 09:00 выбранного дня до 09:00 следующего дня. Нажмите на ячейку для отметки.'
      : 'Смена дежурного длится с 09:00 выбранного дня до 09:00 следующего дня.';
  }

  const parts = fMonth.split('-');
  const daysInMonth = new Date(Number(parts[0]), Number(parts[1]), 0).getDate();
  const dutyDate = getDutyDateStr();
  const monthEvents = state.schedule.filter(function(s) { return normalizeDateStr(s.date).indexOf(fMonth) === 0; });
  const dayNamesShort = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  const matrixWrap = clearBox('roster-matrix-wrap');
  const table = el('table', { className: 'v-roster-table' });

  const thead = el('thead');
  const headRow = el('tr', null, [
    el('th', { className: 'v-day-col', text: 'День' }),
    el('th', { className: 'v-events-col' }, [
      el('div', { className: 'v-user-head' }, [
        el('div', { className: 'v-user-avatar', style: 'background:var(--purple-bg); color:var(--purple);', text: '📅' }),
        el('div', { className: 'v-user-name', text: 'Отдел' })
      ])
    ])
  ]);

  state.users.forEach(function(u) {
    const cleanName = getCleanUserName(u);
    headRow.appendChild(el('th', { title: cleanName }, [
      el('div', { className: 'v-user-head' }, [
        buildAvatarNode(u, 'v-user-avatar'),
        el('div', { className: 'v-user-name', text: cleanName.split(' ')[0] })
      ])
    ]));
  });
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = el('tbody');
  const deptEventTypes = ['training', 'shooting', 'phd', 'important'];
  const eventIcons = { training: '📚', shooting: '🎯', phd: '🧹', important: '⭐' };
  const userEventTypes = ['duty', 'day_off', 'vacation', 'sick'];

  for (let d = 1; d <= daysInMonth; d++) {
    const fullDate = fMonth + '-' + String(d).padStart(2, '0');
    const holiday = isRussianHoliday(fullDate);
    const isToday = fullDate === dutyDate;
    const wd = dayNamesShort[new Date(fullDate + 'T12:00:00').getDay()];

    const trProps = { className: (holiday ? 'v-holiday-row ' : '') + (isToday ? 'v-today-row' : '') };
    if (isToday) trProps.id = 'roster-today-row';

    const rowCells = [
      el('td', { className: 'v-day-col' }, [String(d), el('span', { style: 'font-size:10px; font-weight:500; margin-left:3px; opacity:0.8;', text: wd })])
    ];

    const dayEvs = monthEvents.filter(function(e) { return normalizeDateStr(e.date) === fullDate && deptEventTypes.indexOf(e.type) !== -1; });
    const firstEv = dayEvs[0];
    let deptText = firstEv ? (eventIcons[firstEv.type] || '⭐') : '';
    let deptCls = 'roster-cell v-events-col' + (firstEv ? (' cell-' + firstEv.type) : '');

    const deptTdProps = { className: deptCls, style: canEditSched ? 'cursor:pointer;' : 'cursor:default;', text: deptText };
    if (canEditSched) deptTdProps.onclick = function() { openCellScheduleModal('dept', null, fullDate, firstEv || null); };
    rowCells.push(el('td', deptTdProps));

    state.users.forEach(function(u) {
      const rec = monthEvents.find(function(e) {
        return String(e.vk_id) === String(u.vk_id) && normalizeDateStr(e.date) === fullDate && userEventTypes.indexOf(e.type) !== -1;
      });
      let cellText = '';
      let cellCls = 'roster-cell';
      if (rec) {
        if (rec.type === 'duty') { cellText = 'Д'; cellCls += ' cell-duty'; }
        else if (rec.type === 'day_off') { cellText = 'В'; cellCls += ' cell-day_off'; }
        else if (rec.type === 'vacation') { cellText = 'О'; cellCls += ' cell-vacation'; }
        else if (rec.type === 'sick') { cellText = 'Б'; cellCls += ' cell-sick'; }
      }
      const tdProps = { className: cellCls, style: canEditSched ? 'cursor:pointer;' : 'cursor:default;', text: cellText };
      if (canEditSched) tdProps.onclick = function() { openCellScheduleModal('user', u, fullDate, rec || null); };
      rowCells.push(el('td', tdProps));
    });

    tbody.appendChild(el('tr', trProps, rowCells));
  }

  table.appendChild(tbody);
  matrixWrap.appendChild(table);
  setTimeout(function() {
    const todayRow = document.getElementById('roster-today-row');
    if (matrixWrap && todayRow) matrixWrap.scrollTo({ top: Math.max(0, todayRow.offsetTop - matrixWrap.clientHeight / 2), behavior: 'smooth' });
  }, 60);
}

function openCellScheduleModal(mode, userObj, dateStr, existingRec) {
  if (!hasPerm('edit_schedule')) return;
  document.getElementById('s-mode').value = mode;
  document.getElementById('s-existing-rec-id').value = existingRec ? existingRec.record_id : '';
  document.getElementById('s-date-start').value = dateStr;
  document.getElementById('s-date-end').value = '';
  document.getElementById('s-comment').value = existingRec ? (existingRec.comment || '') : '';

  const typeSelect = clearBox('s-type');
  const targetLabel = document.getElementById('s-target-label');

  if (mode === 'dept') {
    document.getElementById('sched-modal-title').textContent = '📅 Событие отдела';
    document.getElementById('s-user').value = state.vkId;
    targetLabel.textContent = 'Дата: ' + formatDateRu(dateStr);
    [
      { value: 'training', text: '📚 День занятий' },
      { value: 'shooting', text: '🎯 Стрельбы' },
      { value: 'phd', text: '🧹 ПХД' },
      { value: 'important', text: '⭐ Иное' }
    ].forEach(function(opt) { typeSelect.appendChild(el('option', opt)); });
    typeSelect.value = existingRec ? existingRec.type : 'training';
  } else {
    document.getElementById('sched-modal-title').textContent = '👤 График сотрудника';
    document.getElementById('s-user').value = userObj.vk_id;
    targetLabel.textContent = getCleanUserName(userObj) + ' • с 09:00 ' + formatDateRu(dateStr);
    [
      { value: 'duty', text: '🚓 Дежурство (Д, 09:00–09:00)' },
      { value: 'day_off', text: '⚪ Выходной (В)' },
      { value: 'vacation', text: '🌴 Отпуск (О)' },
      { value: 'sick', text: '🏥 Больничный (Б)' }
    ].forEach(function(opt) { typeSelect.appendChild(el('option', opt)); });
    typeSelect.value = existingRec ? existingRec.type : 'duty';
  }

  document.getElementById('s-clear-btn').classList.toggle('hidden', !existingRec);
  document.getElementById('sched-modal').classList.remove('hidden');
}

function closeSchedModal() { document.getElementById('sched-modal').classList.add('hidden'); }

function submitSchedule(e) {
  e.preventDefault();
  if (!hasPerm('edit_schedule')) return;
  const existingId = document.getElementById('s-existing-rec-id').value;
  const mode = document.getElementById('s-mode').value;
  const payload = {
    action: 'add_schedule',
    data: {
      vk_id: mode === 'user' ? document.getElementById('s-user').value : state.vkId,
      date_start: document.getElementById('s-date-start').value,
      date_end: document.getElementById('s-date-end').value,
      type: document.getElementById('s-type').value,
      comment: document.getElementById('s-comment').value
    }
  };
  closeSchedModal();
  if (existingId) {
    fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ vk_id: state.vkId, action: 'delete_schedule', record_id: existingId })
    }).then(function() { postAPI(payload); });
  } else {
    postAPI(payload);
  }
}

function clearExistingSchedule() {
  if (!hasPerm('edit_schedule')) return;
  const existingId = document.getElementById('s-existing-rec-id').value;
  if (!existingId) return;
  closeSchedModal();
  postAPI({ action: 'delete_schedule', record_id: existingId });
}

function switchTab(tabId, btn) {
  triggerHaptic(10);
  state.activeTab = tabId;
  document.querySelectorAll('.tab-content').forEach(function(node) { node.classList.remove('active'); });
  document.getElementById('tab-' + tabId).classList.add('active');
  document.querySelectorAll('nav button').forEach(function(b) { b.classList.remove('active'); });
  if (btn) btn.classList.add('active');
  renderActiveAndGlobalViews();
}

function showLoader(show) {
  document.getElementById('loader').classList.toggle('hidden', !show);
}

init();
