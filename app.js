const API_URL = 'https://script.google.com/macros/s/AKfycbwP0FTjz3qC_BDNGbLCLKslO_7uj2RvxZNECEnNFahzX-qny7j47W7cOYHgcndsnWzqOg/exec';
const PAGE_LIMIT = 25;

const PERMISSION_DEFS = new Array(
  { key: 'create_dtp', label: 'Создавать карточки ДТП' },
  { key: 'edit_own_dtp', label: 'Редактировать свои карточки ДТП' },
  { key: 'edit_any_dtp', label: 'Редактировать любые карточки ДТП отдела' },
  { key: 'create_kusp', label: 'Создавать и вести материалы КУСП' },
  { key: 'edit_any_kusp', label: 'Редактировать любые КУСП отдела' },
  { key: 'manage_otkaz', label: 'Вести раздел «Отказники» и снимать меру № 60' },
  { key: 'edit_schedule', label: 'Редактировать единый график дежурств' },
  { key: 'issue_orders', label: 'Выдавать поручения и смотреть контроль' }
);

let state = {
  vkId: null,
  currentUser: null,
  users: new Array(),
  tasks: new Array(),
  schedule: new Array(),
  notifications: new Array(),
  deptSubtab: 'dtp',
  dtpQuickFilter: 'all',
  kuspQuickFilter: 'all',
  myDtpQuickFilter: 'all',
  myKuspQuickFilter: 'all',
  myOtkazQuickFilter: 'all',
  activeTab: 'tasks',
  mySubtab: 'dtp',
  manageSubtab: 'control',
  expandedDtp: {},
  expandedKusp: {},
  expandedOtkaz: {},
  myProfileExpanded: false,
  selectedCalDate: null,
  dtpPageSize: PAGE_LIMIT,
  kuspPageSize: PAGE_LIMIT,
  isOffline: false
};

/* Запрет системного выделения и всплывающего поиска Google при нажатии на текст (кроме полей ввода) */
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
  const perms = getUserPermissions(state.currentUser);
  return !!perms[permKey];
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
    return Array.isArray(arr) ? arr.map(String) : new Array();
  } catch (e) {
    return new Array();
  }
}

function saveUserOrder(orderedIds) {
  try {
    localStorage.setItem('pwa_users_order', JSON.stringify(orderedIds.map(String)));
  } catch (e) {}
}

function sortUsersBySavedOrder(usersList) {
  const order = getSavedUserOrder();
  if (!order.length) return usersList.slice();
  return usersList.slice().sort(function(a, b) {
    const idxA = order.indexOf(String(a.vk_id));
    const idxB = order.indexOf(String(b.vk_id));
    const posA = idxA === -1 ? 9999 : idxA;
    const posB = idxB === -1 ? 9999 : idxB;
    return posA - posB;
  });
}

function moveUserInOrder(fromVkId, toVkId) {
  if (String(fromVkId) === String(toVkId)) return;
  const ids = state.users.map(function(u) { return String(u.vk_id); });
  const fromIdx = ids.indexOf(String(fromVkId));
  const toIdx = ids.indexOf(String(toVkId));
  if (fromIdx === -1 || toIdx === -1) return;

  const moved = ids.splice(fromIdx, 1).at(0);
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

const debouncedRenderTasks = debounce(function() {
  state.dtpPageSize = PAGE_LIMIT;
  renderTasks();
}, 150);

const debouncedRenderKusp = debounce(function() {
  state.kuspPageSize = PAGE_LIMIT;
  renderDeptKusp();
}, 150);

function saveCacheSnapshot() {
  if (!state.vkId || !state.currentUser) return;
  try {
    const payload = {
      user: state.currentUser,
      users: state.users,
      tasks: state.tasks,
      schedule: state.schedule,
      savedAt: Date.now()
    };
    localStorage.setItem('pwa_cache_' + state.vkId, JSON.stringify(payload));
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

function appendTemplateText(textareaId, text) {
  const ta = document.getElementById(textareaId);
  if (!ta) return;
  const cur = ta.value.trim();
  ta.value = cur ? (cur + ' ' + text) : text;
  triggerHaptic(12);
}

async function pasteFromDchSummary(mode) {
  let rawText = '';
  if (navigator.clipboard && navigator.clipboard.readText) {
    try {
      rawText = await navigator.clipboard.readText();
    } catch (e) {}
  }
  if (!rawText) {
    rawText = prompt('Вставьте текст сводки ДЧ сюда:') || '';
  }
  rawText = rawText.trim();
  if (!rawText) return;

  const numMatch = rawText.match(/(?:КУСП|ДТП|№)\s*№?\s*([0-9]+(?:\/[0-9]+)?)/i);
  const dateMatch = rawText.match(/(\d{2})\.(\d{2})\.(\d{4})/);
  const addrMatch = rawText.match(/((?:ул\.|улица|пр-т|проспект|пер\.|переулок|ш\.|шоссе|км\s*а\/д|д\.)[^,\n;]{3,65})/i);

  const parsedNum = numMatch ? numMatch.at(1) : '';
  const parsedDate = dateMatch ? (dateMatch.at(3) + '-' + dateMatch.at(2) + '-' + dateMatch.at(1)) : '';
  const parsedAddr = addrMatch ? addrMatch.at(1).trim() : '';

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
    onKuspStageChange();
  }
  triggerHaptic(20);
}

function startVoiceSearch(inputId, callbackFn) {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    alert('Голосовой ввод не поддерживается вашим браузером.');
    return;
  }
  const input = document.getElementById(inputId);
  const btn = input ? input.parentElement.querySelector('.voice-btn') : null;
  const recognition = new SpeechRec();
  recognition.lang = 'ru-RU';
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  if (btn) btn.classList.add('recording');
  triggerHaptic(20);

  recognition.onresult = function(event) {
    const transcript = event.results[0][0].transcript;
    if (input) {
      input.value = transcript;
      if (typeof callbackFn === 'function') callbackFn();
    }
  };
  recognition.onerror = function() {
    if (btn) btn.classList.remove('recording');
  };
  recognition.onend = function() {
    if (btn) btn.classList.remove('recording');
  };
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
    (Array.isArray(children) ? children : new Array(children)).forEach(function(ch) {
      if (ch === null || ch === undefined || ch === false) return;
      if (typeof ch === 'string' || typeof ch === 'number') {
        node.appendChild(document.createTextNode(String(ch)));
      } else {
        node.appendChild(ch);
      }
    });
  }
  return node;
}

function clearBox(id) {
  const box = document.getElementById(id);
  while (box.firstChild) box.removeChild(box.firstChild);
  return box;
}

function renderSkeletons(containerId, count) {
  const box = clearBox(containerId);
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
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return y + '-' + m + '-' + day;
    }
  }
  return s.slice(0, 10);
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
  return parts.at(2) + '.' + parts.at(1) + '.' + parts.at(0);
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
  return match ? match.at(0).replace(/[^\d+]/g, '') : '';
}

function getCleanUserName(u) {
  if (!u) return '';
  return String(u.full_name || '').replace(/\(?\+?\d[\d\-\(\)\s]{8,}\d\)?/g, '').trim();
}
function isRussianHoliday(dateStr) {
  const norm = normalizeDateStr(dateStr);
  const mmdd = norm.slice(5, 10);
  const fixedHolidays = new Array(
    '01-01', '01-02', '01-03', '01-04', '01-05', '01-06', '01-07', '01-08',
    '02-23', '03-08', '05-01', '05-09', '06-12', '11-04'
  );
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

function getKoapExactDates(dtpDateStr, initDateStr) {
  const normInit = normalizeDateStr(initDateStr);
  const normDtp = normalizeDateStr(dtpDateStr);
  let oneMonthEnd = '';
  let day60End = '';
  let day90End = '';
  let day91End = '';

  if (normInit) {
    const d = new Date(normInit + 'T12:00:00');
    if (!isNaN(d)) {
      d.setMonth(d.getMonth() + 1);
      const rawMonth = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      /* К сроку расследования (1 мес.) применяется перенос с выходного на рабочий день по ст. 4.8 КоАП РФ */
      oneMonthEnd = adjustDeadlineArt48(rawMonth);
    }
  }
  if (normDtp) {
    /* К срокам давности привлечения (60 дн. по механизму и 90 дн. по ч. 2 ст. 12.27) перенос выходных НЕ применяется (ч. 4.1 ст. 4.8 КоАП РФ) */
    day60End = addDaysToDateStr(normDtp, 60);
    day90End = addDaysToDateStr(normDtp, 90);
    day91End = addDaysToDateStr(normDtp, 91);
  }
  return {
    oneMonthEnd: oneMonthEnd,
    day60End: day60End,
    day90End: day90End,
    max91End: day91End
  };
}

function calculateKuspDeadline(kuspDateStr, effectiveStage, termDays) {
  const daysLimit = Number(termDays) === 3 ? 3 : 10;
  const normDate = normalizeDateStr(kuspDateStr);
  const rawDeadline = addDaysToDateStr(normDate, daysLimit);
  const deadlineStr = adjustDeadlineArt48(rawDeadline);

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
      reason: effectiveStage === 'На рассмотрении' ? ('Срок ' + daysLimit + ' сут.') : ('Решение: ' + effectiveStage)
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
      reason: 'Превышен срок ' + daysLimit + ' сут. (на ' + Math.abs(daysLeft) + ' дн.)'
    };
  }
  if (daysLeft === 0 || daysLeft === 1) {
    return {
      deadlineStr: deadlineStr,
      daysLimit: daysLimit,
      daysLeft: daysLeft,
      overdue: false,
      nearDeadline: true,
      progressPct: progressPct,
      reason: daysLeft === 0 ? ('Сегодня истекают ' + daysLimit + '-е сутки!') : ('Завтра истекают ' + daysLimit + '-е сутки')
    };
  }
  return {
    deadlineStr: deadlineStr,
    daysLimit: daysLimit,
    daysLeft: daysLeft,
    overdue: false,
    nearDeadline: false,
    progressPct: progressPct,
    reason: 'Осталось ' + daysLeft + ' дн. (срок ' + daysLimit + ' сут. до ' + formatDateRu(deadlineStr) + ')'
  };
}

function calculateKoapStatus(dtpDateStr, initDateStr, trueStatus, mechanism) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);

  const normDtp = normalizeDateStr(dtpDateStr);
  const normInit = normalizeDateStr(initDateStr);
  const exact = getKoapExactDates(normDtp, normInit);

  const dtpDate = normDtp ? new Date(normDtp + 'T00:00:00') : null;
  let daysSinceDtp = 0;
  if (dtpDate && !isNaN(dtpDate)) {
    daysSinceDtp = Math.floor((now - dtpDate) / (1000 * 60 * 60 * 24));
  }

  let exceedsOneMonth = false;
  if (exact.oneMonthEnd) {
    const oneMonthDate = new Date(exact.oneMonthEnd + 'T00:00:00');
    if (now > oneMonthDate) exceedsOneMonth = true;
  }

  let koapStage = 'Возбуждено';
  if (daysSinceDtp >= 91) {
    koapStage = 'Окончено';
  } else if (exceedsOneMonth) {
    koapStage = 'Продлено';
  }

  const progressPct = Math.min(100, Math.max(0, Math.round((daysSinceDtp / 90) * 100)));

  /* Параллельный контроль 60-дневного срока давности по механизму ДТП (ст. 4.5 КоАП РФ), если механизм не закрыт */
  let mechWarning = '';
  let mechUrgent = false;
  if (trueStatus !== 'Окончено' && mechanism === 'Решение не принято' && normDtp) {
    const daysLeftTo60 = 60 - daysSinceDtp;
    if (daysLeftTo60 < 0) {
      mechUrgent = true;
      mechWarning = 'Механизм ДТП: истёк 60-дневный срок давности привлечения за нарушение ПДД (ст. 4.5 КоАП РФ, истёк ' + formatDateRu(exact.day60End) + '). Оформите отказник по механизму ДТП.';
    } else if (daysLeftTo60 <= 5) {
      mechUrgent = true;
      mechWarning = 'Механизм ДТП: до истечения 60-дневного срока давности (ст. 4.5 КоАП РФ) осталось ' + daysLeftTo60 + ' дн. (до ' + formatDateRu(exact.day60End) + ').';
    }
  }

  if (trueStatus === 'Окончено') {
    return {
      status: koapStage,
      exceeded: false,
      progressPct: 100,
      daysSinceDtp: daysSinceDtp,
      reason: 'Дело окончено',
      advice: '',
      mechWarning: '',
      mechUrgent: false
    };
  }

  if (koapStage === 'Окончено') {
    return {
      status: 'Окончено',
      exceeded: true,
      progressPct: 100,
      daysSinceDtp: daysSinceDtp,
      reason: 'Истекли 90 дн. (наступил ' + daysSinceDtp + '-й день)',
      advice: 'Срок давности 90 дней по ч. 2 ст. 12.27 КоАП РФ истёк (' + formatDateRu(exact.day90End) + '): вынесите постановление о прекращении по п. 6 ч. 1 ст. 24.5 КоАП РФ.',
      mechWarning: mechWarning,
      mechUrgent: mechUrgent
    };
  }

  if (koapStage === 'Продлено' && trueStatus === 'Возбуждено') {
    return {
      status: 'Продлено',
      exceeded: true,
      progressPct: progressPct,
      daysSinceDtp: daysSinceDtp,
      reason: 'Превышен 1 месяц!',
      advice: 'Превышен 1 месяц расследования (истёк ' + formatDateRu(exact.oneMonthEnd) + '): продлите срок по ст. 28.7 КоАП РФ и направьте копию определения потерпевшему.',
      mechWarning: mechWarning,
      mechUrgent: mechUrgent
    };
  }

  const daysLeftTo90 = Math.max(0, 90 - daysSinceDtp);
  return {
    status: koapStage,
    exceeded: false,
    progressPct: progressPct,
    daysSinceDtp: daysSinceDtp,
    reason: koapStage === 'Продлено'
      ? ('Продлено (до 90 дн. осталось ' + daysLeftTo90 + ' дн.)')
      : 'В пределах 1 месяца',
    advice: '',
    mechWarning: mechWarning,
    mechUrgent: mechUrgent
  };
}

function buildTimelinePill(progressPct, isOverdue, isDone) {
  let color = '#10b981';
  if (isDone) color = '#6b7280';
  else if (isOverdue) color = '#ef4444';
  else if (progressPct >= 75) color = '#f59e0b';

  return el('div', { className: 'deadline-pill-wrap' }, new Array(
    el('div', { className: 'deadline-pill-track' }, new Array(
      el('div', { className: 'deadline-pill-fill', style: 'width:' + progressPct + '%; background:' + color + ';' })
    ))
  ));
}

function getDtpStatusCardClass(t) {
  const isOverdue = (t.koapExceeded || t.mechUrgent) && t.trueStatus !== 'Окончено';
  if (isOverdue) return ' urgent-blink';
  if (t.curStatus === 'Судебный') return ' status-sud';
  if (t.curStatus === 'Глухарь') return ' status-gluhar';
  return '';
}
function parseRecord(t) {
  let meta = {};
  let cleanDesc = t.description || '';
  const marker = '|||DTP_META:';
  if (cleanDesc.indexOf(marker) !== -1) {
    const parts = cleanDesc.split(marker);
    cleanDesc = parts.at(0).trim();
    try { meta = JSON.parse(parts.at(1)); } catch (e) {}
  }

  if (meta.recordType === 'kusp' || String(t.project) === '__KUSP__') {
    return Object.assign({}, t, {
      recordKind: 'kusp',
      isKusp: true,
      isOtkaz: false,
      isOrder: false,
      kuspNum: meta.kuspNum || t.title || '',
      kuspDate: normalizeDateStr(meta.kuspDate || t.deadline),
      kuspTermDays: Number(meta.kuspTermDays) === 3 ? 3 : 10,
      kuspStage: meta.kuspStage || 'На рассмотрении',
      cleanDesc: cleanDesc
    });
  }

  if (meta.recordType === 'order' || String(t.project) === '__ORDER__') {
    return Object.assign({}, t, {
      recordKind: 'order',
      isKusp: false,
      isOtkaz: false,
      isOrder: true,
      orderType: 'custom_order',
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
      isKusp: false,
      isOtkaz: true,
      isOrder: false,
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

  const dtpNum = meta.dtpNum || t.title || 'Без номера';
  const place = meta.place || t.project || 'Не указано';
  const dtpDate = normalizeDateStr(meta.dtpDate || t.deadline);
  const initDate = normalizeDateStr(meta.initDate) || dtpDate;
  const legacyMap = { new: 'Возбуждено', in_progress: 'Продлено', done: 'Окончено' };
  const trueStatus = meta.trueStatus || legacyMap[t.status] || t.status || 'Возбуждено';
  const curStatus = meta.curStatus || 'Не назначено';
  const linkedKuspId = meta.linkedKuspId || '';

  /* Ветка 1: Решение по ч. 2 ст. 12.27 КоАП РФ */
  const art1227Decision = meta.art1227Decision || 'Решение не принято';
  const art1227Num = meta.art1227Num || '';
  const art1227Date = normalizeDateStr(meta.art1227Date);
  const art1227Clause = meta.art1227Clause || '';

  /* Ветка 2: Механизм ДТП */
  let mechanism = meta.mechanism || 'Решение не принято';
  if (mechanism === 'Отказ') mechanism = 'Отказник';
  const mechNum = meta.mechNum || '';
  const mechDate = normalizeDateStr(meta.mechDate);
  const mechPdd = meta.mechPdd || '';

  const koap = calculateKoapStatus(dtpDate, initDate, trueStatus, mechanism);
  const exactDates = getKoapExactDates(dtpDate, initDate);

  return Object.assign({}, t, {
    recordKind: 'dtp',
    isKusp: false,
    isOtkaz: false,
    isOrder: false,
    dtpNum: dtpNum,
    linkedKuspId: linkedKuspId,
    place: place,
    dtpDate: dtpDate,
    initDate: initDate,
    trueStatus: trueStatus,
    curStatus: curStatus,
    art1227Decision: art1227Decision,
    art1227Num: art1227Num,
    art1227Date: art1227Date,
    art1227Clause: art1227Clause,
    mechanism: mechanism,
    mechNum: mechNum,
    mechDate: mechDate,
    mechPdd: mechPdd,
    koapStatus: koap.status,
    koapExceeded: koap.exceeded,
    koapProgress: koap.progressPct,
    koapDaysPassed: koap.daysSinceDtp,
    koapReason: koap.reason,
    koapAdvice: koap.advice,
    mechWarning: koap.mechWarning,
    mechUrgent: koap.mechUrgent,
    oneMonthEnd: exactDates.oneMonthEnd,
    day60End: exactDates.day60End,
    day90End: exactDates.day90End,
    max91End: exactDates.max91End,
    cleanDesc: cleanDesc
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

/* Жёсткое разделение: в карточку ДТП попадает ТОЛЬКО явно привязанный КУСП по ID и ТОЛЬКО отказник по механизму ДТП (otkazSource === 'mechanism'), но НЕ по КУСП */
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

/* Жёсткое разделение: КУСП связывается ТОЛЬКО с отказником по решению КУСП (otkazSource === 'kusp') или с карточкой ДТП по linkedKuspId */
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
  if (effectiveStage === 'На рассмотрении') {
    if (linkedKuspOtkaz) effectiveStage = 'Вынесен отказ';
    else if (linkedDtp) effectiveStage = 'Дело возбуждено';
  }

  const deadlineInfo = calculateKuspDeadline(kuspObj.kuspDate, effectiveStage, kuspObj.kuspTermDays);

  return {
    effectiveStage: effectiveStage,
    linkedOtkaz: linkedKuspOtkaz,
    linkedDtp: linkedDtp,
    deadlineInfo: deadlineInfo
  };
}
function getUserDisplayName(vkId) {
  const u = state.users.find(function(item) { return String(item.vk_id) === String(vkId); });
  return u ? getCleanUserName(u) : String(vkId);
}

function checkAllNotifications() {
  if (!state.currentUser) return;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const todayStr = getTodayLocalStr();

  const isAdmin = isSeniorInspector();
  const alerts = new Array();

  getAllDtp().forEach(function(t) {
    if (!isAdmin && String(t.assignee_id) !== String(state.vkId)) return;
    if (t.trueStatus === 'Окончено') return;

    const inspectorName = getUserDisplayName(t.assignee_id);

    if (t.mechWarning) {
      alerts.push({
        type: 'dtp',
        id: t.task_id,
        urgent: true,
        title: 'ДТП № ' + t.dtpNum + ' — срок давности по механизму (60 дн.)',
        text: t.mechWarning,
        inspector: inspectorName
      });
    }

    if (t.trueStatus === 'Возбуждено' && t.oneMonthEnd) {
      const limit = new Date(t.oneMonthEnd + 'T00:00:00');
      if (!isNaN(limit)) {
        const daysLeft = Math.round((limit - now) / (1000 * 60 * 60 * 24));
        if (daysLeft === 1 || daysLeft === 0) {
          alerts.push({
            type: 'dtp',
            id: t.task_id,
            urgent: false,
            title: 'ДТП № ' + t.dtpNum + ' — требуется продление (ст. 28.7 КоАП РФ)',
            text: (daysLeft === 1 ? 'Завтра истекает 1 месяц' : 'Сегодня истекает 1 месяц') + ' (срок по ст. 4.8 КоАП РФ: ' + formatDateRu(t.oneMonthEnd) + '). Продлите на 1 мес. и направьте копию определения потерпевшему.',
            inspector: inspectorName
          });
        } else if (daysLeft < 0) {
          alerts.push({
            type: 'dtp',
            id: t.task_id,
            urgent: true,
            title: 'ДТП № ' + t.dtpNum + ' — просрочено продление!',
            text: 'Рекомендуется продлить материал на 1 мес. согласно ст. 28.7 КоАП РФ и отправить копию определения о продлении потерпевшему (превышен 1 мес. на ' + Math.abs(daysLeft) + ' дн.).',
            inspector: inspectorName
          });
        }
      }
    }

    if (t.dtpDate) {
      const dtpDate = new Date(t.dtpDate + 'T00:00:00');
      if (!isNaN(dtpDate)) {
        const daysPassed = Math.floor((now - dtpDate) / (1000 * 60 * 60 * 24));
        const daysTo90 = 90 - daysPassed;

        if (daysTo90 === 1 || daysTo90 === 0) {
          alerts.push({
            type: 'dtp',
            id: t.task_id,
            urgent: true,
            title: 'ДТП № ' + t.dtpNum + ' — истекает срок давности 90 дней!',
            text: (daysTo90 === 1 ? 'Завтра 90-й день' : 'Сегодня 90-й день') + ' (' + formatDateRu(t.day90End) + ') по ч. 2 ст. 12.27 КоАП РФ.',
            inspector: inspectorName
          });
        } else if (daysPassed >= 91) {
          alerts.push({
            type: 'dtp',
            id: t.task_id,
            urgent: true,
            title: 'ДТП № ' + t.dtpNum + ' — материал просрочен (свыше 90 дн.)!',
            text: 'Вынесите постановление о прекращении производства по п. 6 ч. 1 ст. 24.5 КоАП РФ (прошло ' + daysPassed + ' дн.).',
            inspector: inspectorName
          });
        }
      }
    }
  });

  getAllKusp().forEach(function(k) {
    if (!isAdmin && String(k.assignee_id) !== String(state.vkId)) return;
    const linkInfo = getKuspLinkedState(k);
    if (linkInfo.effectiveStage !== 'На рассмотрении') return;

    const dl = linkInfo.deadlineInfo;
    if (dl.overdue || dl.nearDeadline) {
      alerts.push({
        type: 'kusp',
        id: k.task_id,
        urgent: dl.overdue,
        title: 'КУСП № ' + k.kuspNum + ' от ' + formatDateRu(k.kuspDate) + (dl.overdue ? ' — ПРЕВЫШЕН СРОК!' : ' — истекает срок ' + dl.daysLimit + ' сут.'),
        text: dl.reason + ' (срок до ' + formatDateRu(dl.deadlineStr) + ').',
        inspector: getUserDisplayName(k.assignee_id)
      });
    }
  });

  /* Отказники: если мера № 60 уже отмечена выполненной (measure60Done), снимаем с уведомлений */
  getAllOtkaz().forEach(function(o) {
    if (o.measure60Done) return;
    if (!isAdmin && String(o.assignee_id) !== String(state.vkId)) return;
    if (o.forceDate && todayStr >= o.forceDate) {
      const srcLabel = o.otkazSource === 'mechanism'
        ? ('по механизму ДТП' + (o.parentNum ? ' № ' + o.parentNum : ''))
        : ('по КУСП' + (o.parentNum ? ' № ' + o.parentNum : ''));
      alerts.push({
        type: 'otkaz',
        id: o.task_id,
        urgent: true,
        title: 'Отказник № ' + o.otkazNum + ' (' + srcLabel + ') вступил в силу — внесите меру № 60 в ФИС!',
        text: 'Вступление в силу: ' + formatDateRu(o.forceDate) + '. После внесения меры № 60 нажмите «Выполнено» в карточке отказника.',
        inspector: getUserDisplayName(o.assignee_id)
      });
    }
  });

  /* Поручения: у выполнившего пользователя выполненное поручение сразу убирается из уведомлений */
  getAllOrders().forEach(function(ord) {
    const orderText = ord.cleanDesc || ord.title || 'Письменное поручение';

    if (String(ord.assignee_id) === String(state.vkId) && !ord.completedByUser) {
      alerts.push({
        type: 'order_mine',
        id: ord.task_id,
        urgent: true,
        title: '📌 Поручение от ' + getUserDisplayName(ord.issuerId),
        text: orderText,
        inspector: getUserDisplayName(ord.assignee_id)
      });
    }

    if (hasPerm('issue_orders') && ord.completedByUser && String(ord.assignee_id) !== String(state.vkId)) {
      alerts.push({
        type: 'order_done',
        id: ord.task_id,
        urgent: false,
        title: '✅ Поручение выполнено (' + getUserDisplayName(ord.assignee_id) + ')',
        text: orderText + (ord.completedAt ? ' • Отметка: ' + ord.completedAt : ''),
        inspector: getUserDisplayName(ord.assignee_id)
      });
    }
  });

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

  sendDailySystemNotification(alerts);
}

function sendDailySystemNotification(alerts) {
  if (!alerts.length || !('Notification' in window) || Notification.permission !== 'granted') return;
  const todayKey = 'notif_sent_' + getTodayLocalStr() + '_' + state.vkId;
  if (localStorage.getItem(todayKey)) return;

  try {
    new Notification('МОЙ РОЗЫСК — напоминание', {
      body: alerts.at(0).title + ': ' + alerts.at(0).text,
      icon: './icon.png'
    });
    localStorage.setItem(todayKey, '1');
  } catch (e) {}
}

function requestNotifPermission() {
  if (!('Notification' in window)) return alert('Браузер не поддерживает пуш-уведомления.');
  Notification.requestPermission().then(function(perm) {
    updateNotifPermBox();
    if (perm === 'granted') alert('Уведомления включены!');
  });
}

function updateNotifPermBox() {
  const box = document.getElementById('notif-perm-box');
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
      const item = el('div', {
        className: 'notif-item' + (n.urgent ? ' urgent' : ''),
        onclick: function() {
          closeNotifModal();
          if (n.type === 'order_mine') {
            switchTab('my', document.getElementById('nav-btn-my'));
            switchMySubtab('orders');
          } else if (n.type === 'order_done') {
            switchTab('manage', document.getElementById('nav-manage'));
            switchManageSubtab('assign');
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
      }, new Array(
        el('div', { style: 'font-weight:700; font-size:14px; margin-bottom:3px;', text: (n.urgent ? '🚨 ' : '⏳ ') + n.title }),
        el('div', { style: 'font-size:13px; margin-bottom:4px;', text: n.text }),
        isAdmin ? el('div', { className: 'meta', style: 'font-size:11.5px;', text: 'Сотрудник: ' + n.inspector }) : null
      ));
      container.appendChild(item);
    });
  }
  document.getElementById('notif-modal').classList.remove('hidden');
}

function closeNotifModal() {
  document.getElementById('notif-modal').classList.add('hidden');
}

/* Ветка 1 в модальном окне ДТП: Решение по ч. 2 ст. 12.27 КоАП РФ */
function onArt1227DecisionChange() {
  const val = document.getElementById('t-art1227-decision').value;
  const details = document.getElementById('t-art1227-details');
  const clauseWrap = document.getElementById('t-art1227-clause-wrap');
  const numLbl = document.getElementById('t-art1227-num-lbl');
  const dateLbl = document.getElementById('t-art1227-date-lbl');

  if (val === 'Решение не принято') {
    details.classList.add('hidden');
    clauseWrap.classList.add('hidden');
  } else if (val === 'Протокол') {
    details.classList.remove('hidden');
    clauseWrap.classList.add('hidden');
    numLbl.textContent = 'Номер протокола *';
    dateLbl.textContent = 'Дата протокола *';
    if (!document.getElementById('t-art1227-date').value) {
      document.getElementById('t-art1227-date').value = getTodayLocalStr();
    }
  } else if (val === 'Прекращён') {
    details.classList.remove('hidden');
    clauseWrap.classList.remove('hidden');
    numLbl.textContent = 'Номер постановления *';
    dateLbl.textContent = 'Дата постановления *';
    if (!document.getElementById('t-art1227-date').value) {
      document.getElementById('t-art1227-date').value = getTodayLocalStr();
    }
  }
}

/* Ветка 2 в модальном окне ДТП: Механизм ДТП */
function onMechanismChange() {
  const val = document.getElementById('t-mechanism').value;
  const details = document.getElementById('t-mech-details');
  const pddWrap = document.getElementById('t-mech-pdd-wrap');
  const numLbl = document.getElementById('t-mech-num-lbl');
  const dateLbl = document.getElementById('t-mech-date-lbl');

  if (val === 'Решение не принято') {
    details.classList.add('hidden');
    pddWrap.classList.add('hidden');
  } else if (val === 'Протокол') {
    details.classList.remove('hidden');
    pddWrap.classList.add('hidden');
    numLbl.textContent = 'Номер протокола *';
    dateLbl.textContent = 'Дата протокола *';
    if (!document.getElementById('t-mech-date').value) {
      document.getElementById('t-mech-date').value = getTodayLocalStr();
    }
  } else if (val === 'Отказник') {
    details.classList.remove('hidden');
    pddWrap.classList.remove('hidden');
    numLbl.textContent = 'Номер определения *';
    dateLbl.textContent = 'Дата определения *';
    if (!document.getElementById('t-mech-date').value) {
      document.getElementById('t-mech-date').value = getTodayLocalStr();
    }
  }
  previewKoapStatus();
}

function previewKoapStatus() {
  const dtpVal = document.getElementById('t-dtp-date').value;
  const initVal = document.getElementById('t-init-date').value;
  const trueSt = document.getElementById('t-true-status').value;
  const mech = document.getElementById('t-mechanism').value;

  const koap = calculateKoapStatus(dtpVal, initVal, trueSt, mech);
  const exact = getKoapExactDates(dtpVal, initVal);

  const calcBox = document.getElementById('t-koap-calc-dates');
  if (calcBox) {
    calcBox.textContent = '📅 Ст. 28.7 и 4.5 КоАП РФ: 1 мес. расследования до ' + formatDateRu(exact.oneMonthEnd) + ' • 90-й день (ч. 2 ст. 12.27): ' + formatDateRu(exact.day90End);
  }

  const mechHint = document.getElementById('t-mech-hint');
  if (mechHint) {
    if (mech === 'Решение не принято') {
      mechHint.textContent = '⏱ Срок давности по механизму ДТП — 60 дней (истекает ' + formatDateRu(exact.day60End) + ', ч. 1 ст. 4.5 КоАП РФ).';
    } else if (mech === 'Протокол') {
      mechHint.textContent = '✅ По механизму ДТП составлен протокол об АП.';
    } else {
      mechHint.textContent = '📄 По механизму ДТП выносится определение об отказе — будет связано с разделом «Отказники (по механизму ДТП)».';
    }
  }

  const box = document.getElementById('t-koap-preview');
  box.textContent = koap.status;
  box.classList.toggle('exceeded', koap.exceeded);

  const adviceBox = document.getElementById('t-koap-advice');
  const combinedAdvice = new Array(koap.advice, koap.mechWarning).filter(Boolean).join('\n');
  if (combinedAdvice) {
    adviceBox.textContent = '⚠️ ' + combinedAdvice;
    adviceBox.classList.remove('hidden');
  } else {
    adviceBox.classList.add('hidden');
  }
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
  try {
    localStorage.setItem('pwa_profile_extra_' + vkId, JSON.stringify(extraObj));
  } catch (e) {}
}

function getUserAvatarUrl(u) {
  if (!u) return '';
  if (u.avatar) return u.avatar;
  const extra = getUserProfileExtra(u.vk_id);
  return extra.avatar || '';
}

function getUserAboutText(u) {
  if (!u) return '';
  if (u.about) return u.about;
  const extra = getUserProfileExtra(u.vk_id);
  return extra.about || '';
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
    const node = el('div', props, new Array(img));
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

  document.getElementById('filter-status').value = '';
  document.getElementById('kusp-filter-stage').value = '';
  document.getElementById('my-dtp-status-filter').value = 'active_only';
  document.getElementById('my-kusp-status-filter').value = 'active_only';

  setupSwipeNavigation();

  window.addEventListener('online', function() {
    setOfflineBadge(false);
    if (state.vkId) loadData(true);
  });
  window.addEventListener('offline', function() {
    setOfflineBadge(true);
  });

  const savedUserId = localStorage.getItem('pwa_user_id');
  if (savedUserId) {
    state.vkId = savedUserId;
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
    if (e.target.closest('.stories-bar') || e.target.closest('.chips-row') || e.target.closest('.roster-wrap') || e.target.closest('.swipe-dtp-item')) {
      touchStartX = 0;
      return;
    }
    touchStartX = e.changedTouches.item(0).screenX;
    touchStartY = e.changedTouches.item(0).screenY;
  }, { passive: true });

  wrapper.addEventListener('touchend', function(e) {
    if (!touchStartX || !state.currentUser) return;
    const dx = e.changedTouches.item(0).screenX - touchStartX;
    const dy = e.changedTouches.item(0).screenY - touchStartY;

    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      const tabs = new Array(
        { id: 'tasks', btnId: 'nav-btn-tasks' },
        { id: 'my', btnId: 'nav-btn-my' },
        { id: 'workload', btnId: 'nav-btn-workload' },
        { id: 'schedule', btnId: 'nav-btn-schedule' }
      );
      if (canOpenManageTab()) {
        tabs.push({ id: 'manage', btnId: 'nav-manage' });
      }

      const curIdx = tabs.findIndex(function(t) { return t.id === state.activeTab; });
      if (dx < 0 && curIdx < tabs.length - 1) {
        const next = tabs.at(curIdx + 1);
        switchTab(next.id, document.getElementById(next.btnId));
      } else if (dx > 0 && curIdx > 0) {
        const prev = tabs.at(curIdx - 1);
        switchTab(prev.id, document.getElementById(prev.btnId));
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
    triggerShake('login-id-input');
  } else {
    errEl.classList.add('hidden');
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const inputId = document.getElementById('login-id-input').value.trim();
  if (!inputId) return;
  state.vkId = inputId;
  await loadData(false);
}

function logout() {
  if (!confirm('Выйти из аккаунта?')) return;
  localStorage.removeItem('pwa_user_id');
  state.vkId = null;
  state.currentUser = null;
  state.tasks = new Array();
  document.getElementById('login-id-input').value = '';
  showLoginScreen('');
}

function applyLoadedState(data) {
  document.getElementById('login-screen').classList.add('hidden');

  const usersWithExtras = (data.users || new Array()).map(function(u) {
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
  state.tasks = data.tasks || new Array();
  state.schedule = data.schedule || new Array();

  document.getElementById('bottom-nav').classList.remove('hidden');
  document.getElementById('btn-notifs').classList.remove('hidden');
  document.getElementById('btn-refresh').classList.remove('hidden');
  document.getElementById('btn-logout').classList.remove('hidden');

  if (!document.querySelector('.tab-content.active')) {
    switchTab('tasks', document.getElementById('nav-btn-tasks'));
  }

  /* Видимость кнопок добавления в соответствии с матрицей разрешений */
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

  if (canOpenManageTab()) {
    document.getElementById('nav-manage').classList.remove('hidden');
  } else {
    document.getElementById('nav-manage').classList.add('hidden');
  }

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
    const res = await fetch(API_URL + '?vk_id=' + encodeURIComponent(state.vkId));
    const data = await res.json();
    setOfflineBadge(false);

    if (!data.access) {
      localStorage.removeItem('pwa_user_id');
      showLoginScreen('ID «' + state.vkId + '» не найден. Обратитесь к старшему инспектору.');
      showLoader(false);
      return;
    }

    localStorage.setItem('pwa_user_id', state.vkId);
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
      afterReloadCallback();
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
  return parts.length > 1 ? (parts.at(0).charAt(0) + parts.at(1).charAt(0)).toUpperCase() : clean.slice(0, 2).toUpperCase();
}

function renderStories() {
  const today = getTodayLocalStr();
  const selectedUser = state.deptSubtab === 'dtp'
    ? document.getElementById('filter-user').value
    : document.getElementById('kusp-filter-user').value;
  const icons = { duty: '🚓', training: '📚', shooting: '🎯', phd: '🧹', sick: '🏥', day_off: '⚪', vacation: '🌴', important: '⭐' };
  const bar = clearBox('stories-bar');

  bar.appendChild(el('div', { className: 'story-item', onclick: function() { filterByStory(''); } }, new Array(
    el('div', { className: 'story-ring' + (!selectedUser ? ' active-filter' : '') }, new Array(
      el('div', { className: 'story-avatar', text: 'Все' })
    )),
    el('div', { className: 'story-name', text: 'Все' })
  )));

  state.users.forEach(function(u) {
    const cleanName = getCleanUserName(u);
    const todayEvent = state.schedule.find(function(s) {
      return String(s.vk_id) === String(u.vk_id) && normalizeDateStr(s.date) === today;
    });
    const isDuty = todayEvent && todayEvent.type === 'duty';
    const isSelected = String(selectedUser) === String(u.vk_id);
    const ringClass = isSelected ? 'active-filter' : (isDuty ? 'duty' : '');

    const avatarNode = buildAvatarNode(u, 'story-avatar');
    if (todayEvent) {
      avatarNode.appendChild(el('span', { className: 'story-badge', text: icons[todayEvent.type] || '' }));
    }

    bar.appendChild(el('div', { className: 'story-item', onclick: function() { filterByStory(u.vk_id); } }, new Array(
      el('div', { className: 'story-ring ' + ringClass }, new Array(avatarNode)),
      el('div', { className: 'story-name', text: cleanName.split(' ').at(0) })
    )));
  });
}

function renderDeptTodayBanner() {
  const box = document.getElementById('dept-today-banner');
  if (!box) return;
  clearBox('dept-today-banner');

  const todayStr = getTodayLocalStr();
  const todayEvents = state.schedule.filter(function(s) {
    return normalizeDateStr(s.date) === todayStr;
  });

  const dutyNames = todayEvents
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
    .map(function(s) {
      return eventLabels[s.type] + (s.comment ? ' (' + s.comment + ')' : '');
    });

  const badges = new Array(
    el('span', {
      className: 'badge type-duty',
      text: '🚓 Дежурный (' + formatDateRu(todayStr) + '): ' + (dutyNames.length ? dutyNames.join(', ') : 'не назначен')
    })
  );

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
  new Array('filter-user', 'kusp-filter-user', 't-assignee', 'k-assignee', 'ord-assignee').forEach(function(selId) {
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

function toggleDtpExpand(taskId, contextMode) {
  triggerHaptic(8);
  state.expandedDtp[taskId] = !state.expandedDtp[taskId];
  if (contextMode === 'my') renderMyCabinet();
  else renderTasks();
}

function toggleKuspExpand(kuspId, contextMode) {
  triggerHaptic(8);
  state.expandedKusp[kuspId] = !state.expandedKusp[kuspId];
  if (contextMode === 'my') renderMyCabinet();
  else renderDeptKusp();
}

function toggleOtkazExpand(otkazId) {
  triggerHaptic(8);
  state.expandedOtkaz[otkazId] = !state.expandedOtkaz[otkazId];
  renderMyCabinet();
}

function buildLinkedCaseBlock(dtpObj) {
  const links = getLinkedRecordsForDtp(dtpObj);
  if (!links.linkedKusp && !links.linkedMechOtkaz) return null;

  const rows = new Array(
    el('div', { style: 'font-weight:800; font-size:12px; color:var(--accent); margin-bottom:4px;', text: '🔗 Связанные материалы по этому делу:' })
  );

  if (links.linkedKusp) {
    const k = links.linkedKusp;
    const kInfo = getKuspLinkedState(k);
    rows.push(el('div', { className: 'linked-case-row' }, new Array(
      el('span', { text: '📋 КУСП № ' + k.kuspNum + ' от ' + formatDateRu(k.kuspDate) }),
      el('span', { className: 'koap-badge success', text: kInfo.effectiveStage })
    )));
  }

  if (links.linkedMechOtkaz) {
    const o = links.linkedMechOtkaz;
    rows.push(el('div', { className: 'linked-case-row' }, new Array(
      el('span', { text: '🚗 Отказник по механизму № ' + o.otkazNum + (o.pddClause ? ' (' + o.pddClause + ')' : '') }),
      el('span', { className: 'koap-badge' + (o.measure60Done ? ' success' : ''), text: o.measure60Done ? 'Мера № 60 внесена' : ('В силе с ' + formatDateRu(o.forceDate)) })
    )));
  }

  return el('div', { className: 'linked-case-box' }, rows);
}

/* ЕДИНЫЙ КОМПОНЕНТ КАРТОЧКИ ДТП ДЛЯ ВСЕХ РАЗДЕЛОВ («Дела отдела» и «Мои дела») */
function buildDtpCardNode(t, contextMode) {
  const inspectorName = getUserDisplayName(t.assignee_id);
  const isExpanded = !!state.expandedDtp[t.task_id];
  const isOverdue = (t.koapExceeded || t.mechUrgent) && t.trueStatus !== 'Окончено';
  const isDone = t.trueStatus === 'Окончено';
  const allowedToEdit = canEditDtpRecord(t.assignee_id);
  const links = getLinkedRecordsForDtp(t);
  const hasLinks = !!(links.linkedKusp || links.linkedMechOtkaz);
  const kuspSub = links.linkedKusp ? (' • КУСП № ' + links.linkedKusp.kuspNum) : '';

  const headerRow = el('div', {
    className: 'compact-dtp-header',
    onclick: function() { toggleDtpExpand(t.task_id, contextMode); }
  }, new Array(
    el('div', { style: 'min-width:0; flex:1;' }, new Array(
      el('div', { className: 'compact-place-title', text: '📍 ' + t.place }),
      el('div', {
        className: 'compact-sub-meta',
        text: 'ДТП № ' + t.dtpNum + ' • ' + formatDateRu(t.dtpDate) + kuspSub + ' • ' + inspectorName + (hasLinks ? ' • 🔗' : '')
      })
    )),
    el('div', { className: 'row', style: 'gap:6px; flex-shrink:0;' }, new Array(
      el('span', { className: 'koap-badge' + (isOverdue ? ' exceeded' : (isDone ? ' success' : '')), text: t.trueStatus }),
      el('span', { style: 'font-size:12px; color:var(--text-meta); padding:0 4px;', text: isExpanded ? '▲' : '▼' })
    ))
  ));

  const cardChildren = new Array(
    headerRow,
    buildTimelinePill(t.koapProgress, isOverdue, isDone)
  );

  if (isExpanded) {
    const statusSel = el('select', {
      style: 'margin-bottom:0; padding:7px 8px; font-weight:700;',
      disabled: !allowedToEdit,
      onchange: function() { updateDtpQuickField(t.task_id, 'trueStatus', this.value); }
    }, new Array('Возбуждено', 'Продлено', 'Окончено').map(function(st) {
      const opt = el('option', { value: st, text: st });
      if (t.trueStatus === st) opt.selected = true;
      return opt;
    }));

    const curSel = el('select', {
      style: 'margin-bottom:0; padding:7px 8px; font-weight:600;',
      disabled: !allowedToEdit,
      onchange: function() { updateDtpQuickField(t.task_id, 'curStatus', this.value); }
    }, new Array('Не назначено', 'Судебный', 'Глухарь').map(function(v) {
      const opt = el('option', { value: v, text: v });
      if (t.curStatus === v) opt.selected = true;
      return opt;
    }));

    const combinedAdvice = new Array(t.koapAdvice, t.mechWarning).filter(Boolean).join('\n');

    let art1227Summary = t.art1227Decision || 'Решение не принято';
    if (t.art1227Decision === 'Протокол') {
      art1227Summary = 'Протокол № ' + (t.art1227Num || '—') + ' от ' + formatDateRu(t.art1227Date);
    } else if (t.art1227Decision === 'Прекращён') {
      art1227Summary = 'Прекращён (пост. № ' + (t.art1227Num || '—') + ' от ' + formatDateRu(t.art1227Date) + (t.art1227Clause ? ', ' + t.art1227Clause : '') + ')';
    }

    let mechSummary = t.mechanism || 'Решение не принято';
    if (t.mechanism === 'Протокол') {
      mechSummary = 'Протокол № ' + (t.mechNum || '—') + ' от ' + formatDateRu(t.mechDate);
    } else if (t.mechanism === 'Отказник') {
      mechSummary = 'Отказник № ' + (t.mechNum || '—') + ' от ' + formatDateRu(t.mechDate) + (t.mechPdd ? ' (' + t.mechPdd + ')' : '');
    }

    const detailsBox = el('div', {
      className: 'compact-dtp-details',
      onclick: function(e) { e.stopPropagation(); }
    }, new Array(
      combinedAdvice ? el('div', { className: 'koap-advice-banner', style: 'white-space:pre-line;', text: '⚠️ ' + combinedAdvice }) : null,
      buildLinkedCaseBlock(t),
      el('div', {
        className: 'meta',
        style: 'font-size:11.5px; margin-bottom:8px;',
        text: '📅 Ст. 28.7 и 4.5 КоАП РФ: 1 мес. до ' + formatDateRu(t.oneMonthEnd) + ' • 60 дн. (мех.): ' + formatDateRu(t.day60End) + ' • 90 дн. (ч. 2 ст. 12.27): ' + formatDateRu(t.day90End)
      }),
      el('div', { className: 'stages-compare-box' }, new Array(
        el('div', { className: 'stage-col' + (t.koapExceeded && !isDone ? ' mismatch' : '') }, new Array(
          el('div', { className: 'dtp-field-label', text: 'Этап производства' }),
          statusSel
        )),
        el('div', { className: 'stage-col' + (t.koapExceeded && !isDone ? ' mismatch' : '') }, new Array(
          el('div', { className: 'dtp-field-label', text: 'Этап согласно КоАП РФ' }),
          el('div', {
            style: 'font-weight:800; font-size:14px; padding-top:6px; color:' + (t.koapExceeded && !isDone ? 'var(--danger)' : 'var(--text)'),
            text: t.koapStatus
          }),
          el('div', { className: 'meta', style: 'font-size:11px;', text: t.koapReason })
        ))
      )),
      el('div', { className: 'dtp-grid' }, new Array(
        el('div', { style: 'grid-column: span 2;' }, new Array(
          el('div', { className: 'dtp-field-label', text: '1. Решение по ч. 2 ст. 12.27 КоАП РФ' }),
          el('div', { className: 'dtp-field-val', text: art1227Summary })
        )),
        el('div', { style: 'grid-column: span 2;' }, new Array(
          el('div', { className: 'dtp-field-label', text: '2. Механизм ДТП (нарушение ПДД)' }),
          el('div', { className: 'dtp-field-val', text: mechSummary })
        )),
        el('div', null, new Array(
          el('div', { className: 'dtp-field-label', text: 'Инспектор' }),
          el('div', { className: 'dtp-field-val', text: inspectorName })
        )),
        el('div', null, new Array(
          el('div', { className: 'dtp-field-label', text: 'Текущий статус' }),
          curSel
        )),
        el('div', null, new Array(
          el('div', { className: 'dtp-field-label', text: 'Дата ДТП' }),
          el('div', { className: 'dtp-field-val', text: formatDateRu(t.dtpDate) })
        )),
        el('div', null, new Array(
          el('div', { className: 'dtp-field-label', text: 'Дата возбуждения' }),
          el('div', { className: 'dtp-field-val', text: formatDateRu(t.initDate) })
        ))
      )),
      t.cleanDesc ? el('p', { style: 'font-size:13.5px; margin:6px 0 10px 0; white-space:pre-line;', text: t.cleanDesc }) : null,
      el('div', { className: 'row', style: 'justify-content:flex-end;' }, new Array(
        allowedToEdit
          ? el('button', { className: 'small secondary', text: '✎ Редактировать', onclick: function() { openEditModal(t.task_id); } })
          : el('span', { className: 'meta', style: 'font-size:11.5px;', text: '🔒 Только просмотр' })
      ))
    ));

    cardChildren.push(detailsBox);
  }

  const cardCls = 'card compact-dtp-card' + (contextMode === 'my' ? ' swipe-dtp-item' : '') + getDtpStatusCardClass(t);
  const cardEl = el('div', { className: cardCls }, cardChildren);
  if (contextMode === 'my') {
    attachCardSwipeActions(cardEl, t);
  }
  return cardEl;
}

/* ЕДИНЫЙ КОМПОНЕНТ КАРТОЧКИ КУСП ДЛЯ ВСЕХ РАЗДЕЛОВ */
function buildKuspCardNode(k, contextMode) {
  const inspectorName = getUserDisplayName(k.assignee_id);
  const linkInfo = getKuspLinkedState(k);
  const dl = linkInfo.deadlineInfo;
  const isDone = linkInfo.effectiveStage !== 'На рассмотрении';
  const allowedToEdit = canEditKuspRecord(k.assignee_id);
  const isExpanded = !!state.expandedKusp[k.task_id];

  const headerRow = el('div', {
    className: 'compact-dtp-header',
    onclick: function() { toggleKuspExpand(k.task_id, contextMode); }
  }, new Array(
    el('div', { style: 'min-width:0; flex:1;' }, new Array(
      el('div', { className: 'compact-place-title', text: '📋 КУСП № ' + k.kuspNum + ' от ' + formatDateRu(k.kuspDate) }),
      el('div', {
        className: 'compact-sub-meta',
        text: inspectorName + ' • Срок ' + dl.daysLimit + ' сут. до ' + formatDateRu(dl.deadlineStr) + ' • ' + dl.reason
      })
    )),
    el('div', { className: 'row', style: 'gap:6px; flex-shrink:0;' }, new Array(
      el('span', {
        className: 'koap-badge' + (dl.overdue ? ' exceeded' : (isDone ? ' success' : '')),
        text: linkInfo.effectiveStage
      }),
      el('span', { style: 'font-size:12px; color:var(--text-meta); padding:0 4px;', text: isExpanded ? '▲' : '▼' })
    ))
  ));

  const cardChildren = new Array(
    headerRow,
    buildTimelinePill(dl.progressPct, dl.overdue, isDone)
  );

  if (isExpanded) {
    let linkTag = null;
    if (linkInfo.linkedDtp) {
      linkTag = el('span', {
        className: 'koap-badge success',
        style: 'cursor:pointer; margin-bottom:8px;',
        text: '🔗 Привязано к ДТП № ' + linkInfo.linkedDtp.dtpNum + ' от ' + formatDateRu(linkInfo.linkedDtp.dtpDate) + ' (открыть ↗)',
        onclick: function() {
          if (contextMode === 'my') {
            switchMySubtab('dtp');
          } else {
            switchDeptSubtab('dtp');
          }
          state.expandedDtp[linkInfo.linkedDtp.task_id] = true;
          renderActiveAndGlobalViews();
        }
      });
    } else if (linkInfo.linkedOtkaz) {
      linkTag = el('span', {
        className: 'koap-badge success',
        style: 'margin-bottom:8px;',
        text: '🔗 Отказник по решению КУСП № ' + linkInfo.linkedOtkaz.otkazNum
      });
    }

    cardChildren.push(el('div', {
      className: 'compact-dtp-details',
      onclick: function(e) { e.stopPropagation(); }
    }, new Array(
      dl.overdue ? el('div', { className: 'koap-advice-banner', text: '⚠️ ' + dl.reason }) : null,
      linkTag,
      el('div', { className: 'dtp-grid' }, new Array(
        el('div', null, new Array(el('div', { className: 'dtp-field-label', text: 'Исполнитель' }), el('div', { className: 'dtp-field-val', text: inspectorName }))),
        el('div', null, new Array(el('div', { className: 'dtp-field-label', text: 'Срок проверки' }), el('div', { className: 'dtp-field-val', text: dl.daysLimit + ' сут. (до ' + formatDateRu(dl.deadlineStr) + ')' })))
      )),
      k.cleanDesc ? el('p', { style: 'font-size:13.5px; margin:6px 0 10px 0; white-space:pre-line;', text: k.cleanDesc }) : null,
      el('div', { className: 'row', style: 'justify-content:flex-end;' }, new Array(
        allowedToEdit
          ? el('button', { className: 'small secondary', text: '✎ Редактировать', onclick: function() { openKuspModal(k.task_id); } })
          : el('span', { className: 'meta', style: 'font-size:11.5px;', text: '🔒 Только просмотр' })
      ))
    )));
  }

  const cardCls = 'card compact-dtp-card status-kusp-accent' + (dl.overdue ? ' urgent-blink' : (dl.nearDeadline ? ' urgent-border' : ''));
  return el('div', { className: cardCls }, cardChildren);
}

/* ЕДИНЫЙ КОМПОНЕНТ КАРТОЧКИ ОТКАЗНИКА с кнопкой «✅ Выполнено (мера № 60 внесена)» для снятия контроля */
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
    ? ('🚗 Отказник № ' + o.otkazNum + ' (по механизму ' + parentLabel + ')')
    : ('📋 Отказник № ' + o.otkazNum + ' (по ' + parentLabel + ')');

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
    onclick: function() { toggleOtkazExpand(o.task_id); }
  }, new Array(
    el('div', { style: 'min-width:0; flex:1;' }, new Array(
      el('div', { className: 'compact-place-title', text: sourceTitle }),
      el('div', {
        className: 'compact-sub-meta',
        text: 'Вынесено: ' + formatDateRu(o.issueDate) + ' • В силе с ' + formatDateRu(o.forceDate) + (o.pddClause ? ' • ' + o.pddClause : '')
      })
    )),
    el('div', { className: 'row', style: 'gap:6px; flex-shrink:0;' }, new Array(
      el('span', { className: badgeCls, text: badgeText }),
      el('span', { style: 'font-size:12px; color:var(--text-meta); padding:0 4px;', text: isExpanded ? '▲' : '▼' })
    ))
  ));

  const cardChildren = new Array(
    headerRow,
    buildTimelinePill(progressPct, needControl, o.measure60Done)
  );

  if (isExpanded) {
    cardChildren.push(el('div', {
      className: 'compact-dtp-details',
      onclick: function(e) { e.stopPropagation(); }
    }, new Array(
      needControl ? el('div', { className: 'koap-advice-banner', text: '🚨 Определение вступило в силу — внесите меру № 60 в ФИС и нажмите «Выполнено» для снятия с контроля!' }) : null,
      o.measure60Done ? el('div', {
        style: 'background:var(--success-bg); color:var(--text); border:1px solid rgba(16,185,129,0.35); border-radius:10px; padding:7px 10px; font-size:12px; font-weight:700; margin-bottom:8px;',
        text: '✅ Снято с контроля: мера № 60 внесена в ФИС' + (o.measure60DoneAt ? ' (' + o.measure60DoneAt + ')' : '')
      }) : null,
      el('div', { className: 'dtp-grid' }, new Array(
        el('div', null, new Array(
          el('div', { className: 'dtp-field-label', text: 'Основание' }),
          el('div', { className: 'dtp-field-val', text: (isMech ? 'Механизм: ' : 'Решение: ') + parentLabel })
        )),
        el('div', null, new Array(
          el('div', { className: 'dtp-field-label', text: 'Пункт ПДД РФ' }),
          el('div', { className: 'dtp-field-val', text: o.pddClause || '—' })
        )),
        el('div', null, new Array(
          el('div', { className: 'dtp-field-label', text: 'Вынесено / Вручено' }),
          el('div', { className: 'dtp-field-val', text: formatDateRu(o.issueDate) + (o.handDate ? ' / ' + formatDateRu(o.handDate) : '') })
        )),
        el('div', null, new Array(
          el('div', { className: 'dtp-field-label', text: 'Вступление в силу' }),
          el('div', { className: 'dtp-field-val', text: formatDateRu(o.forceDate) })
        ))
      )),
      o.cleanDesc ? el('p', { style: 'font-size:13.5px; margin:6px 0 10px 0; white-space:pre-line;', text: o.cleanDesc }) : null,
      el('div', { className: 'row', style: 'justify-content:space-between; gap:8px; flex-wrap:wrap;' }, new Array(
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
      ))
    )));
  }

  const cardCls = 'card compact-dtp-card ' + (isMech ? 'status-otkaz-mech' : 'status-otkaz-kusp') + (needControl ? ' urgent-blink' : '');
  return el('div', { className: cardCls }, cardChildren);
}

function markOtkazMeasure60Done(taskId) {
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
  if (!raw) return;
  const o = parseRecord(raw);
  if (!canEditOtkazRecord(o.assignee_id)) {
    alert('У вас нет прав на изменение этого отказника.');
    return;
  }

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

  const allDtps = getAllDtp();
  const overdueDtpCount = allDtps.filter(function(t) {
    return (t.koapExceeded || t.mechUrgent) && t.trueStatus !== 'Окончено';
  }).length;
  const chipDtpAll = document.getElementById('chip-dtp-all');
  const chipDtpOver = document.getElementById('chip-dtp-overdue');
  if (chipDtpAll) chipDtpAll.textContent = 'Все этапы (' + allDtps.length + ')';
  if (chipDtpOver) chipDtpOver.textContent = '⚠ Превышен срок (' + overdueDtpCount + ')';

  const filtered = allDtps.filter(function(t) {
    const inspectorName = getUserDisplayName(t.assignee_id).toLowerCase();
    const links = getLinkedRecordsForDtp(t);
    const kuspNumStr = links.linkedKusp ? links.linkedKusp.kuspNum : '';

    if (state.dtpQuickFilter === 'overdue' && !((t.koapExceeded || t.mechUrgent) && t.trueStatus !== 'Окончено')) return false;

    const searchHaystack = (t.dtpNum + ' ' + kuspNumStr + ' ' + t.place + ' ' + t.cleanDesc + ' ' + t.art1227Num + ' ' + t.mechNum + ' ' + t.mechPdd + ' ' + inspectorName + ' ' + formatDateRu(t.dtpDate)).toLowerCase();
    const matchText = searchHaystack.indexOf(query) !== -1;
    const matchUser = !fUser || String(t.assignee_id) === String(fUser);

    let matchStatus = true;
    if (fStatus === 'active_only') {
      matchStatus = (t.trueStatus === 'Возбуждено' || t.trueStatus === 'Продлено') && t.koapStatus !== 'Окончено';
    } else if (fStatus) {
      matchStatus = t.trueStatus === fStatus || t.koapStatus === fStatus;
    }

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

  const allKusps = getAllKusp();
  const overdueKuspCount = allKusps.filter(function(k) {
    const info = getKuspLinkedState(k);
    return info.effectiveStage === 'На рассмотрении' && info.deadlineInfo.overdue;
  }).length;
  const chipKuspAll = document.getElementById('chip-kusp-all');
  const chipKuspOver = document.getElementById('chip-kusp-overdue');
  if (chipKuspAll) chipKuspAll.textContent = 'Все этапы (' + allKusps.length + ')';
  if (chipKuspOver) chipKuspOver.textContent = '⚠ Превышен срок (' + overdueKuspCount + ')';

  const filtered = allKusps.filter(function(k) {
    const inspectorName = getUserDisplayName(k.assignee_id).toLowerCase();
    const linkInfo = getKuspLinkedState(k);

    if (state.kuspQuickFilter === 'overdue' && !(linkInfo.effectiveStage === 'На рассмотрении' && linkInfo.deadlineInfo.overdue)) {
      return false;
    }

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

function updateDtpQuickField(taskId, fieldName, newValue) {
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
  if (!raw) return;
  const parsed = parseRecord(raw);

  if (!canEditDtpRecord(parsed.assignee_id)) {
    alert('У вас нет прав на редактирование этой карточки.');
    renderTasks();
    renderMyCabinet();
    return;
  }

  const metaObj = {
    dtpNum: parsed.dtpNum,
    linkedKuspId: parsed.linkedKuspId,
    place: parsed.place,
    dtpDate: parsed.dtpDate,
    initDate: parsed.initDate,
    trueStatus: fieldName === 'trueStatus' ? newValue : parsed.trueStatus,
    curStatus: fieldName === 'curStatus' ? newValue : parsed.curStatus,
    art1227Decision: parsed.art1227Decision,
    art1227Num: parsed.art1227Num,
    art1227Date: parsed.art1227Date,
    art1227Clause: parsed.art1227Clause,
    mechanism: parsed.mechanism,
    mechNum: parsed.mechNum,
    mechDate: parsed.mechDate,
    mechPdd: parsed.mechPdd
  };

  const fullDescription = (parsed.cleanDesc + '\n|||DTP_META:' + JSON.stringify(metaObj)).trim();

  postAPI({
    action: 'update_task',
    task_id: taskId,
    status: metaObj.trueStatus,
    data: {
      title: parsed.dtpNum,
      assignee_id: parsed.assignee_id,
      priority: 'medium',
      deadline: parsed.dtpDate,
      project: parsed.place,
      link: '',
      description: fullDescription
    }
  }, null, function() {
    raw.status = metaObj.trueStatus;
    raw.description = fullDescription;
  });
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
  const file = e.target.files && e.target.files.item(0);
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
      const sx = (img.width - minSide) / 2;
      const sy = (img.height - minSide) / 2;
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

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

  const preservedRole = state.currentUser.role;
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
  state.currentUser.role = preservedRole;

  state.users = state.users.map(function(u) {
    if (String(u.vk_id) === String(state.vkId)) {
      return Object.assign({}, u, extraObj, { role: preservedRole });
    }
    return u;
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

function attachCardSwipeActions(cardNode, dtpObj) {
  let sx = 0;
  let sy = 0;
  cardNode.addEventListener('touchstart', function(e) {
    sx = e.changedTouches.item(0).screenX;
    sy = e.changedTouches.item(0).screenY;
  }, { passive: true });

  cardNode.addEventListener('touchend', function(e) {
    if (!sx) return;
    const dx = e.changedTouches.item(0).screenX - sx;
    const dy = e.changedTouches.item(0).screenY - sy;
    sx = 0;
    if (Math.abs(dx) > 75 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0) {
        const nextMap = { 'Возбуждено': 'Продлено', 'Продлено': 'Окончено' };
        const nextSt = nextMap[dtpObj.trueStatus];
        if (nextSt && confirm('Перевести ДТП № ' + dtpObj.dtpNum + ' в этап «' + nextSt + '»?')) {
          updateDtpQuickField(dtpObj.task_id, 'trueStatus', nextSt);
        }
      } else {
        openEditModal(dtpObj.task_id);
      }
    }
  }, { passive: true });
}

function renderMyCabinet() {
  if (!state.currentUser) return;
  const todayStr = getTodayLocalStr();
  const tomorrowStr = addDaysToDateStr(todayStr, 1);

  const mySchedule = state.schedule.filter(function(s) { return String(s.vk_id) === String(state.vkId); });
  const isDutyToday = mySchedule.some(function(s) { return s.type === 'duty' && normalizeDateStr(s.date) === todayStr; });
  const isDutyTomorrow = mySchedule.some(function(s) { return s.type === 'duty' && normalizeDateStr(s.date) === tomorrowStr; });

  const upcomingDuties = mySchedule
    .filter(function(s) { return s.type === 'duty' && normalizeDateStr(s.date) >= todayStr; })
    .sort(function(a, b) { return normalizeDateStr(a.date).localeCompare(normalizeDateStr(b.date)); });

  let dutyBadge;
  if (isDutyToday) {
    dutyBadge = el('span', { className: 'badge type-duty', style: 'font-size:12px; padding:5px 10px;', text: '🚓 Сегодня на дежурстве!' });
  } else if (isDutyTomorrow) {
    dutyBadge = el('span', { className: 'badge type-sick', style: 'font-size:12px; padding:5px 10px;', text: '🚓 Завтра дежурство (' + formatDateRu(tomorrowStr) + ')' });
  } else if (upcomingDuties.length > 0) {
    dutyBadge = el('span', { className: 'badge type-duty', text: '🚓 Ближайшее дежурство: ' + formatDateRu(upcomingDuties.at(0).date) });
  } else {
    dutyBadge = el('span', { className: 'tag', text: 'Дежурств не назначено' });
  }

  const allMyDtp = getAllDtp().filter(function(t) { return String(t.assignee_id) === String(state.vkId); });
  const allMyKusp = getAllKusp().filter(function(k) { return String(k.assignee_id) === String(state.vkId); });
  const allMyOtkaz = getAllOtkaz().filter(function(o) { return String(o.assignee_id) === String(state.vkId); });
  const myOrders = getAllOrders().filter(function(ord) { return String(ord.assignee_id) === String(state.vkId); });

  const nearDeadlines = new Array();
  allMyDtp.forEach(function(t) {
    if (t.trueStatus === 'Окончено') return;
    if (t.mechUrgent) nearDeadlines.push('ДТП № ' + t.dtpNum + ': истекают/истекли 60 дн. по механизму!');
    if (t.trueStatus === 'Возбуждено' && t.oneMonthEnd) {
      if (t.oneMonthEnd === todayStr) nearDeadlines.push('Сегодня истекает 1 мес. по ДТП № ' + t.dtpNum + ' — продлите и отправьте копию потерпевшему');
      else if (t.oneMonthEnd === tomorrowStr) nearDeadlines.push('Завтра истекает 1 мес. по ДТП № ' + t.dtpNum);
    }
    if (t.day90End) {
      if (t.day90End === todayStr) nearDeadlines.push('Сегодня 90-й день (срок давности ч. 2 ст. 12.27) по ДТП № ' + t.dtpNum);
      else if (t.day90End === tomorrowStr) nearDeadlines.push('Завтра 90-й день по ДТП № ' + t.dtpNum);
      else if (t.koapDaysPassed >= 91) nearDeadlines.push('ДТП № ' + t.dtpNum + ' просрочено (>90 дн.) — прекратите по п. 6 ч. 1 ст. 24.5 КоАП РФ');
    }
  });

  allMyKusp.forEach(function(k) {
    const linkInfo = getKuspLinkedState(k);
    if (linkInfo.effectiveStage !== 'На рассмотрении') return;
    const dl = linkInfo.deadlineInfo;
    if (dl.overdue) nearDeadlines.push('Превышен срок КУСП № ' + k.kuspNum + ' (истёк ' + formatDateRu(dl.deadlineStr) + ')');
    else if (dl.deadlineStr === todayStr) nearDeadlines.push('Сегодня истекают ' + dl.daysLimit + '-е сутки по КУСП № ' + k.kuspNum);
    else if (dl.deadlineStr === tomorrowStr) nearDeadlines.push('Завтра истекают ' + dl.daysLimit + '-е сутки по КУСП № ' + k.kuspNum);
  });

  allMyOtkaz.forEach(function(o) {
    if (o.measure60Done) return;
    if (o.forceDate && todayStr >= o.forceDate) nearDeadlines.push('Отказник № ' + o.otkazNum + ' вступил в силу — внесите меру № 60 в ФИС и нажмите «Выполнено»!');
    else if (o.forceDate === tomorrowStr) nearDeadlines.push('Завтра вступает в силу Отказник № ' + o.otkazNum);
  });

  const cleanMyName = getCleanUserName(state.currentUser);
  const myPhone = parseUserPhone(state.currentUser);
  const myAbout = getUserAboutText(state.currentUser);
  const statusCard = clearBox('my-status-card');

  const avatarBtn = buildAvatarNode(state.currentUser, 'post-avatar', 'cursor:pointer; box-shadow: 0 2px 8px rgba(0,102,255,0.22);');
  avatarBtn.title = 'Нажмите, чтобы показать/скрыть данные профиля';
  avatarBtn.onclick = toggleMyProfileExpand;

  const leftCol = new Array(avatarBtn);
  if (state.myProfileExpanded) {
    leftCol.push(el('div', null, new Array(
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
    )));
  } else {
    leftCol.push(el('span', {
      className: 'meta',
      style: 'font-size:11.5px; cursor:pointer;',
      text: '👤 Профиль ▾',
      onclick: toggleMyProfileExpand
    }));
  }

  statusCard.appendChild(el('div', { className: 'row', style: 'justify-content:space-between; flex-wrap:wrap; gap:8px;' }, new Array(
    el('div', { className: 'post-author' }, leftCol),
    dutyBadge
  )));

  if (nearDeadlines.length > 0) {
    const box = el('div', { style: 'margin-top:10px; padding:8px 10px; border-radius:10px; background:var(--danger-bg); color:var(--danger); font-size:12.5px; font-weight:600;' });
    box.appendChild(el('div', { text: '⏰ Ближайшие сроки и рекомендации:' }));
    nearDeadlines.forEach(function(line) {
      box.appendChild(el('div', { text: '• ' + line }));
    });
    statusCard.appendChild(box);
  } else {
    statusCard.appendChild(el('div', { className: 'meta', style: 'margin-top:8px; font-size:12px;', text: '✅ Срочных дедлайнов на сегодня и завтра нет' }));
  }

  const activeOrders = myOrders.filter(function(o) { return !o.completedByUser; });
  const alertBox = clearBox('my-orders-alert-box');
  if (activeOrders.length > 0) {
    alertBox.appendChild(el('div', {
      className: 'card urgent-blink',
      style: 'padding:12px 14px; cursor:pointer;',
      onclick: function() { switchMySubtab('orders'); }
    }, new Array(
      el('div', { style: 'font-weight:800; font-size:14px; color:var(--danger);', text: '📌 У вас есть невыполненные поручения: ' + activeOrders.length + ' шт.' }),
      el('div', { className: 'meta', style: 'font-size:12px; margin-top:2px;', text: 'Нажмите, чтобы открыть задания и отметить выполнение' })
    )));
  }

  /* 1. Мои ДТП */
  const myOverdueDtpCount = allMyDtp.filter(function(t) {
    return (t.koapExceeded || t.mechUrgent) && t.trueStatus !== 'Окончено';
  }).length;
  const myChipDtpAll = document.getElementById('my-chip-dtp-all');
  const myChipDtpOver = document.getElementById('my-chip-dtp-overdue');
  if (myChipDtpAll) myChipDtpAll.textContent = 'Все этапы (' + allMyDtp.length + ')';
  if (myChipDtpOver) myChipDtpOver.textContent = '⚠ Превышен срок (' + myOverdueDtpCount + ')';

  const myDtpQuery = (document.getElementById('my-dtp-search-text').value || '').toLowerCase();
  const statusFilter = document.getElementById('my-dtp-status-filter').value;

  const visibleMyDtp = allMyDtp.filter(function(t) {
    if (state.myDtpQuickFilter === 'overdue' && !((t.koapExceeded || t.mechUrgent) && t.trueStatus !== 'Окончено')) return false;

    const links = getLinkedRecordsForDtp(t);
    const kuspNumStr = links.linkedKusp ? links.linkedKusp.kuspNum : '';
    const hay = (t.dtpNum + ' ' + kuspNumStr + ' ' + t.place + ' ' + t.cleanDesc + ' ' + t.art1227Num + ' ' + t.mechNum + ' ' + t.mechPdd + ' ' + formatDateRu(t.dtpDate)).toLowerCase();
    if (myDtpQuery && hay.indexOf(myDtpQuery) === -1) return false;

    if (statusFilter === 'active_only') {
      return (t.trueStatus === 'Возбуждено' || t.trueStatus === 'Продлено') && t.koapStatus !== 'Окончено';
    }
    if (statusFilter === 'all') return true;
    return t.trueStatus === statusFilter;
  }).sort(function(a, b) {
    const aUrg = (a.koapExceeded || a.mechUrgent) && a.trueStatus !== 'Окончено' ? 1 : 0;
    const bUrg = (b.koapExceeded || b.mechUrgent) && b.trueStatus !== 'Окончено' ? 1 : 0;
    if (aUrg !== bUrg) return bUrg - aUrg;
    return String(b.dtpDate || '').localeCompare(String(a.dtpDate || ''));
  });

  const dtpContainer = clearBox('my-dtp-list');
  if (!visibleMyDtp.length) {
    dtpContainer.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:24px;', text: 'По выбранному фильтру материалов ДТП нет' }));
  } else {
    visibleMyDtp.forEach(function(t) {
      dtpContainer.appendChild(buildDtpCardNode(t, 'my'));
    });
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
    visibleMyKusp.forEach(function(k) {
      kuspContainer.appendChild(buildKuspCardNode(k, 'my'));
    });
  }

  /* 3. Мои Отказники */
  const needControlOtkazCount = allMyOtkaz.filter(function(o) { return o.forceDate && todayStr >= o.forceDate && !o.measure60Done; }).length;
  document.getElementById('otkaz-badge-count').textContent = needControlOtkazCount > 0 ? '(' + needControlOtkazCount + ')' : '';

  const myChipOtkazAll = document.getElementById('my-chip-otkaz-all');
  const myChipOtkazOver = document.getElementById('my-chip-otkaz-overdue');
  if (myChipOtkazAll) myChipOtkazAll.textContent = 'Все этапы (' + allMyOtkaz.length + ')';
  if (myChipOtkazOver) myChipOtkazOver.textContent = '⚠ На контроле (' + needControlOtkazCount + ')';

  const myOtkazQuery = (document.getElementById('my-otkaz-search-text').value || '').toLowerCase();
  const otkazSrcFilter = document.getElementById('my-otkaz-source-filter').value;

  const visibleMyOtkaz = allMyOtkaz.filter(function(o) {
    const needControl = !!(o.forceDate && todayStr >= o.forceDate && !o.measure60Done);
    if (state.myOtkazQuickFilter === 'overdue' && !needControl) return false;
    if (otkazSrcFilter !== 'all' && o.otkazSource !== otkazSrcFilter) return false;

    const hay = (o.otkazNum + ' ' + o.parentNum + ' ' + o.pddClause + ' ' + o.cleanDesc + ' ' + formatDateRu(o.issueDate)).toLowerCase();
    if (myOtkazQuery && hay.indexOf(myOtkazQuery) === -1) return false;

    return true;
  });

  const otkazContainer = clearBox('my-otkaz-list');
  if (!visibleMyOtkaz.length) {
    otkazContainer.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:24px;', text: 'Определений об отказе по выбранному фильтру нет' }));
  } else {
    visibleMyOtkaz.forEach(function(o) {
      otkazContainer.appendChild(buildOtkazCardNode(o));
    });
  }

  /* 4. Письменные поручения */
  document.getElementById('orders-badge-count').textContent = activeOrders.length > 0 ? '(' + activeOrders.length + ')' : '';
  const ordersContainer = clearBox('my-orders-list');

  if (!myOrders.length) {
    ordersContainer.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:24px;', text: 'Поручений нет' }));
  } else {
    myOrders.slice().reverse().forEach(function(ord) {
      ordersContainer.appendChild(el('div', { className: 'card' + (!ord.completedByUser ? ' urgent-border' : '') }, new Array(
        el('div', { className: 'post-header', style: 'margin-bottom:6px;' }, new Array(
          el('div', null, new Array(
            el('div', { className: 'card-title', text: '📌 Письменное поручение' }),
            el('div', { className: 'meta', text: 'Выдал: ' + getUserDisplayName(ord.issuerId) + (ord.orderDate ? ' • ' + formatDateRu(ord.orderDate) : '') })
          )),
          el('span', {
            className: 'koap-badge' + (ord.completedByUser ? ' success' : ' exceeded'),
            text: ord.completedByUser ? 'Выполнено' : 'В работе'
          })
        )),
        el('p', { style: 'font-size:14px; margin:6px 0 10px 0; white-space:pre-line;', text: ord.cleanDesc || ord.title }),
        !ord.completedByUser
          ? el('button', {
            style: 'width:100%;',
            text: '✅ Отметить выполненным',
            onclick: function() { completeOrderByUser(ord.task_id); }
          })
          : el('div', { className: 'meta', style: 'font-size:12px;', text: '✅ Выполнено' + (ord.completedAt ? ' (' + ord.completedAt + ')' : '') + ' — убрано из ваших уведомлений.' })
      )));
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
    orderType: 'custom_order',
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

function onKuspStageChange() {
  const stage = document.getElementById('k-stage').value;
  const termDays = document.getElementById('k-term-days').value;
  const dateVal = document.getElementById('k-date').value;
  const hint = document.getElementById('k-link-hint');
  const dlStr = dateVal ? formatDateRu(adjustDeadlineArt48(addDaysToDateStr(dateVal, Number(termDays)))) : '—';

  if (stage === 'Дело возбуждено') {
    hint.textContent = '🔗 После сохранения система предложит создать карточку ДТП со своим номером и привязать её к этому КУСП.';
  } else if (stage === 'Вынесен отказ') {
    hint.textContent = '🔗 Материал связывается с разделом «Отказники (по решению КУСП)» и НЕ попадает в карточку ДТП.';
  } else {
    hint.textContent = '⏳ Срок рассмотрения КУСП (' + termDays + ' сут. по ст. 28.1 КоАП РФ) истекает: ' + dlStr + '.';
  }
}

function openKuspModal(kuspId) {
  document.getElementById('k-id').value = kuspId || '';
  if (kuspId) {
    const raw = state.tasks.find(function(item) { return String(item.task_id) === String(kuspId); });
    const k = parseRecord(raw);
    if (!canEditKuspRecord(k.assignee_id)) {
      alert('У вас нет прав на редактирование этого КУСП.');
      return;
    }
    document.getElementById('modal-kusp-title').textContent = 'Редактировать КУСП № ' + k.kuspNum;
    document.getElementById('k-num').value = k.kuspNum;
    document.getElementById('k-date').value = k.kuspDate;
    document.getElementById('k-term-days').value = String(k.kuspTermDays || 10);
    document.getElementById('k-assignee').value = k.assignee_id;
    document.getElementById('k-assignee').disabled = !hasPerm('edit_any_kusp');
    document.getElementById('k-stage').value = k.kuspStage;
    document.getElementById('k-note').value = k.cleanDesc || '';
    document.getElementById('k-delete-btn').classList.remove('hidden');
  } else {
    if (!hasPerm('create_kusp')) {
      alert('У вас нет разрешения на создание КУСП.');
      return;
    }
    document.getElementById('modal-kusp-title').textContent = '📋 Новый материал КУСП';
    document.getElementById('k-num').value = '';
    document.getElementById('k-date').value = getTodayLocalStr();
    document.getElementById('k-term-days').value = '10';
    document.getElementById('k-assignee').value = state.vkId;
    document.getElementById('k-assignee').disabled = false;
    document.getElementById('k-stage').value = 'На рассмотрении';
    document.getElementById('k-note').value = '';
    document.getElementById('k-delete-btn').classList.add('hidden');
  }
  onKuspStageChange();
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
  const kuspTermDays = Number(document.getElementById('k-term-days').value) === 3 ? 3 : 10;
  const assigneeId = document.getElementById('k-assignee').value;
  const kuspStage = document.getElementById('k-stage').value;
  const note = document.getElementById('k-note').value.trim();

  if (id) {
    const raw = state.tasks.find(function(item) { return String(item.task_id) === String(id); });
    if (raw && !canEditKuspRecord(raw.assignee_id)) {
      alert('Нет прав на редактирование чужого КУСП.');
      return;
    }
  }

  const metaObj = {
    recordType: 'kusp',
    kuspNum: kuspNum,
    kuspDate: kuspDate,
    kuspTermDays: kuspTermDays,
    kuspStage: kuspStage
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

  const afterSave = function() {
    const savedKusp = getAllKusp().find(function(k) {
      return (id && String(k.task_id) === String(id)) || (k.kuspNum === kuspNum && k.kuspDate === kuspDate);
    });
    const kuspTaskId = savedKusp ? savedKusp.task_id : id;
    const alreadyLinkedDtp = kuspTaskId ? getAllDtp().find(function(d) { return String(d.linkedKuspId) === String(kuspTaskId); }) : null;
    const alreadyLinkedOtkaz = kuspTaskId ? getAllOtkaz().find(function(o) { return o.otkazSource === 'kusp' && String(o.linkedKuspId) === String(kuspTaskId); }) : null;

    if (kuspStage === 'Дело возбуждено' && !alreadyLinkedDtp) {
      if (confirm('По КУСП № ' + kuspNum + ' от ' + formatDateRu(kuspDate) + ' возбуждено дело.\n\nСоздать привязанную карточку ДТП (со своим номером ДТП) сейчас?')) {
        openCreateModalWithPrefill({
          linkedKuspId: kuspTaskId || '',
          dtpDate: kuspDate,
          initDate: getTodayLocalStr(),
          assigneeId: assigneeId,
          place: note,
          desc: 'Возбуждено по материалу КУСП № ' + kuspNum + ' от ' + formatDateRu(kuspDate)
        });
      }
    } else if (kuspStage === 'Вынесен отказ' && !alreadyLinkedOtkaz) {
      if (confirm('По КУСП № ' + kuspNum + ' вынесен отказ.\n\nВнести определение в раздел «Отказники (по решению КУСП)» сейчас?')) {
        openOtkazModalWithPrefill({
          otkazSource: 'kusp',
          linkedKuspId: kuspTaskId || '',
          parentNum: kuspNum,
          issueDate: getTodayLocalStr(),
          note: note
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
  if (raw && !canEditKuspRecord(raw.assignee_id)) {
    alert('Нет прав на удаление чужого КУСП.');
    return;
  }
  if (!confirm('Удалить запись КУСП?')) return;
  closeKuspModal();
  postAPI({ action: 'delete_task', task_id: id });
}

function populateOtkazParentSelects() {
  const kuspSel = clearBox('o-linked-kusp');
  kuspSel.appendChild(el('option', { value: '', text: '— Не выбран —' }));
  getAllKusp().forEach(function(k) {
    kuspSel.appendChild(el('option', {
      value: k.task_id,
      text: 'КУСП № ' + k.kuspNum + ' от ' + formatDateRu(k.kuspDate) + ' (' + getUserDisplayName(k.assignee_id) + ')'
    }));
  });

  const dtpSel = clearBox('o-linked-dtp');
  dtpSel.appendChild(el('option', { value: '', text: '— Не выбрана —' }));
  getAllDtp().forEach(function(d) {
    dtpSel.appendChild(el('option', {
      value: d.task_id,
      text: 'ДТП № ' + d.dtpNum + ' от ' + formatDateRu(d.dtpDate) + ' — ' + d.place
    }));
  });
}

function onOtkazSourceChange() {
  const src = document.getElementById('o-source').value;
  const kuspWrap = document.getElementById('o-kusp-select-wrap');
  const dtpWrap = document.getElementById('o-dtp-select-wrap');
  const pddWrap = document.getElementById('o-pdd-wrap');

  if (src === 'mechanism') {
    kuspWrap.classList.add('hidden');
    dtpWrap.classList.remove('hidden');
    pddWrap.classList.remove('hidden');
  } else {
    kuspWrap.classList.remove('hidden');
    dtpWrap.classList.add('hidden');
    pddWrap.classList.add('hidden');
  }
}

function openOtkazModal(otkazId) {
  populateOtkazParentSelects();
  document.getElementById('o-id').value = otkazId || '';
  if (otkazId) {
    const raw = state.tasks.find(function(item) { return String(item.task_id) === String(otkazId); });
    const o = parseRecord(raw);
    if (!canEditOtkazRecord(o.assignee_id)) {
      alert('У вас нет прав на редактирование этого отказника.');
      return;
    }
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
    if (!hasPerm('manage_otkaz')) {
      alert('У вас нет разрешения на ведение раздела «Отказники».');
      return;
    }
    document.getElementById('o-source').value = 'kusp';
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

function openOtkazModalWithPrefill(prefill) {
  openOtkazModal('');
  if (prefill.otkazSource) {
    document.getElementById('o-source').value = prefill.otkazSource;
    onOtkazSourceChange();
  }
  if (prefill.otkazNum) document.getElementById('o-num').value = prefill.otkazNum;
  if (prefill.linkedKuspId) document.getElementById('o-linked-kusp').value = prefill.linkedKuspId;
  if (prefill.linkedDtpId) document.getElementById('o-linked-dtp').value = prefill.linkedDtpId;
  if (prefill.pddClause) document.getElementById('o-pdd').value = prefill.pddClause;
  if (prefill.issueDate) {
    document.getElementById('o-issue-date').value = prefill.issueDate;
    autoFillOtkazForceDate();
  }
  if (prefill.note) document.getElementById('o-note').value = prefill.note;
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
      if (!canEditOtkazRecord(raw.assignee_id)) {
        alert('Нет прав на редактирование чужого отказника.');
        return;
      }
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
  if (raw && !canEditOtkazRecord(raw.assignee_id)) {
    alert('Нет прав на удаление чужого отказника.');
    return;
  }
  if (!confirm('Удалить запись об отказнике?')) return;
  closeOtkazModal();
  postAPI({ action: 'delete_task', task_id: id });
}

function switchManageSubtab(sub) {
  triggerHaptic(10);
  state.manageSubtab = sub;
  document.getElementById('manage-sub-control').classList.toggle('hidden', sub !== 'control');
  document.getElementById('manage-sub-assign').classList.toggle('hidden', sub !== 'assign');
  document.getElementById('manage-sub-team').classList.toggle('hidden', sub !== 'team');

  document.getElementById('manage-btn-control').classList.toggle('secondary', sub !== 'control');
  document.getElementById('manage-btn-assign').classList.toggle('secondary', sub !== 'assign');
  document.getElementById('manage-btn-team').classList.toggle('secondary', sub !== 'team');

  if (sub === 'assign') {
    renderOrderTemplatesBar();
  }
}

/* Шаблоны письменных поручений */
function getOrderTemplates() {
  const defaults = new Array(
    'Внести расписанное ДТП в базу приложения.',
    'Закрыть материал КУСП и внести итоговое решение.',
    'Продлить срок расследования по ст. 28.7 КоАП РФ и уведомить потерпевшего.',
    'Внести меру № 60 в ФИС по вступившему в силу определению об отказе.'
  );
  try {
    const raw = localStorage.getItem('pwa_order_templates');
    const custom = raw ? JSON.parse(raw) : new Array();
    return defaults.concat(Array.isArray(custom) ? custom : new Array());
  } catch (e) {
    return defaults;
  }
}

function saveCurrentOrderAsTemplate() {
  const txt = document.getElementById('ord-text').value.trim();
  if (!txt) {
    alert('Введите текст поручения, чтобы сохранить его в шаблоны.');
    return;
  }
  try {
    const raw = localStorage.getItem('pwa_order_templates');
    const custom = raw ? JSON.parse(raw) : new Array();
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
  const bar = document.getElementById('ord-templates-bar');
  if (!bar) return;
  clearBox('ord-templates-bar');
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
  if (!orderText) {
    alert('Введите текст поручения.');
    return;
  }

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
      const entered = prompt('Поручение отправлено в приложение.\nУ сотрудника «' + cleanName + '» не указан телефон. Введите номер для дублирования СМС (или нажмите Отмена):', '+7');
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
  const orders = getAllOrders();
  if (!orders.length) {
    list.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:24px;', text: 'Выданных поручений пока нет' }));
    return;
  }

  orders.slice().reverse().forEach(function(ord) {
    list.appendChild(el('div', { className: 'card' + (!ord.completedByUser ? ' urgent-border' : '') }, new Array(
      el('div', { className: 'post-header', style: 'margin-bottom:6px;' }, new Array(
        el('div', null, new Array(
          el('div', { className: 'card-title', text: '📌 Письменное поручение' }),
          el('div', { className: 'meta', text: 'Исполнитель: ' + getUserDisplayName(ord.assignee_id) + (ord.orderDate ? ' • ' + formatDateRu(ord.orderDate) : '') })
        )),
        el('div', { className: 'row', style: 'gap:6px;' }, new Array(
          el('span', {
            className: 'koap-badge' + (ord.completedByUser ? ' success' : ' exceeded'),
            text: ord.completedByUser ? ('Выполнено' + (ord.completedAt ? ' (' + ord.completedAt + ')' : '')) : 'В работе'
          }),
          el('button', {
            className: 'icon-btn',
            title: 'Удалить поручение',
            text: '✕',
            onclick: function() { if (confirm('Удалить поручение?')) postAPI({ action: 'delete_task', task_id: ord.task_id }); }
          })
        ))
      )),
      el('div', { style: 'font-size:13.5px; white-space:pre-line;', text: ord.cleanDesc || ord.title })
    )));
  });
}

/* Перетаскивание сотрудников вверх/вниз в команде */
function attachTeamRowDrag(rowNode, userId) {
  let pressTimer = null;
  let dragging = false;
  let targetId = null;

  const startDrag = function() {
    dragging = true;
    rowNode.classList.add('row-dragging');
    triggerHaptic(25);
  };

  rowNode.addEventListener('touchstart', function(e) {
    if (e.target.closest('button')) return;
    pressTimer = setTimeout(startDrag, 280);
  }, { passive: true });

  rowNode.addEventListener('touchmove', function(e) {
    if (!dragging) {
      clearTimeout(pressTimer);
      return;
    }
    e.preventDefault();
    const touch = e.touches.item(0);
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

  rowNode.addEventListener('touchcancel', function() {
    clearTimeout(pressTimer);
    dragging = false;
    rowNode.classList.remove('row-dragging');
  });
}
function copyDailyDepartmentReport() {
  const todayStr = getTodayLocalStr();
  const dtps = getAllDtp();
  const activeDtp = dtps.filter(function(t) { return t.trueStatus !== 'Окончено'; });
  const overdueDtp = activeDtp.filter(function(t) { return t.koapExceeded || t.mechUrgent; });
  const kusps = getAllKusp().filter(function(k) { return getKuspLinkedState(k).effectiveStage === 'На рассмотрении'; });
  const overdueKusp = kusps.filter(function(k) { return getKuspLinkedState(k).deadlineInfo.overdue; });
  const dutyUsers = state.schedule
    .filter(function(s) { return s.type === 'duty' && normalizeDateStr(s.date) === todayStr; })
    .map(function(s) { return getUserDisplayName(s.vk_id); });

  const report = new Array(
    '📊 СВОДКА «МОЙ РОЗЫСК» за ' + formatDateRu(todayStr),
    '🚓 На дежурстве: ' + (dutyUsers.length ? dutyUsers.join(', ') : 'не назначено'),
    '🚗 ДТП в производстве: ' + activeDtp.length + ' (превышен срок: ' + overdueDtp.length + ')',
    '📋 КУСП на рассмотрении: ' + kusps.length + ' (превышен срок: ' + overdueKusp.length + ')',
    '📄 Отказников в базе: ' + getAllOtkaz().length
  ).join('\n');

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(report).then(function() {
      triggerHaptic(25);
      alert('✅ Сводка скопирована в буфер обмена:\n\n' + report);
    }).catch(function() {
      prompt('Скопируйте сводку:', report);
    });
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
  const todayStr = getTodayLocalStr();

  const overdueDtp = getAllDtp().filter(function(t) {
    return (t.koapExceeded || t.mechUrgent) && t.trueStatus !== 'Окончено';
  });

  const overdueKusp = getAllKusp().filter(function(k) {
    const info = getKuspLinkedState(k);
    return info.effectiveStage === 'На рассмотрении' && info.deadlineInfo.overdue;
  });

  const activeOtkaz = getAllOtkaz().filter(function(o) {
    return o.forceDate && todayStr >= o.forceDate && !o.measure60Done;
  });

  if (!overdueDtp.length && !overdueKusp.length && !activeOtkaz.length) {
    container.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:32px;', text: '✅ Просроченных материалов ДТП, КУСП и вступивших в силу отказников нет' }));
    return;
  }

  const grouped = {};
  state.users.forEach(function(u) {
    grouped[String(u.vk_id)] = { user: u, dtps: new Array(), kusps: new Array(), otkazs: new Array() };
  });

  overdueDtp.forEach(function(t) {
    const uid = String(t.assignee_id);
    if (!grouped[uid]) grouped[uid] = { user: { vk_id: uid, full_name: uid, role: 'worker' }, dtps: new Array(), kusps: new Array(), otkazs: new Array() };
    grouped[uid].dtps.push(t);
  });

  overdueKusp.forEach(function(k) {
    const uid = String(k.assignee_id);
    if (!grouped[uid]) grouped[uid] = { user: { vk_id: uid, full_name: uid, role: 'worker' }, dtps: new Array(), kusps: new Array(), otkazs: new Array() };
    grouped[uid].kusps.push(k);
  });

  activeOtkaz.forEach(function(o) {
    const uid = String(o.assignee_id);
    if (!grouped[uid]) grouped[uid] = { user: { vk_id: uid, full_name: uid, role: 'worker' }, dtps: new Array(), kusps: new Array(), otkazs: new Array() };
    grouped[uid].otkazs.push(o);
  });

  Object.keys(grouped).forEach(function(uid) {
    const entry = grouped[uid];
    const totalCount = entry.dtps.length + entry.kusps.length + entry.otkazs.length;
    if (!totalCount) return;

    const cleanName = getCleanUserName(entry.user);
    const phone = parseUserPhone(entry.user);
    const itemsList = new Array();

    entry.dtps.forEach(function(t) {
      itemsList.push(el('div', {
        className: 'notif-item urgent',
        style: 'margin-bottom:6px;',
        onclick: function() { openEditModal(t.task_id); }
      }, new Array(
        el('div', { className: 'row', style: 'justify-content:space-between; gap:6px;' }, new Array(
          el('div', { style: 'font-weight:700; font-size:14px;', text: '📍 ' + t.place }),
          el('span', { className: 'koap-badge exceeded', text: t.koapExceeded ? t.koapReason : 'Срок мех. 60 дн.' })
        )),
        el('div', {
          className: 'meta',
          style: 'font-size:12px; margin-top:3px;',
          text: 'ДТП № ' + t.dtpNum + ' • Дата ДТП: ' + formatDateRu(t.dtpDate) + ' • Этап: ' + t.trueStatus
        })
      )));
    });

    entry.kusps.forEach(function(k) {
      const dl = getKuspLinkedState(k).deadlineInfo;
      itemsList.push(el('div', {
        className: 'notif-item urgent',
        style: 'margin-bottom:6px;',
        onclick: function() { openKuspModal(k.task_id); }
      }, new Array(
        el('div', { className: 'row', style: 'justify-content:space-between; gap:6px;' }, new Array(
          el('div', { style: 'font-weight:700; font-size:14px;', text: '📋 КУСП № ' + k.kuspNum + ' от ' + formatDateRu(k.kuspDate) }),
          el('span', { className: 'koap-badge exceeded', text: dl.reason })
        )),
        el('div', {
          className: 'meta',
          style: 'font-size:12px; margin-top:3px;',
          text: 'Срок ' + dl.daysLimit + ' сут. истёк ' + formatDateRu(dl.deadlineStr) + (k.cleanDesc ? ' • ' + k.cleanDesc : '')
        })
      )));
    });

    entry.otkazs.forEach(function(o) {
      const srcLbl = o.otkazSource === 'mechanism' ? 'Механизм ДТП' : 'КУСП';
      itemsList.push(el('div', {
        className: 'notif-item urgent',
        style: 'margin-bottom:6px; border-left-color: var(--warning);',
        onclick: function() { openOtkazModal(o.task_id); }
      }, new Array(
        el('div', { className: 'row', style: 'justify-content:space-between; gap:6px;' }, new Array(
          el('div', { style: 'font-weight:700; font-size:14px;', text: '📄 Отказник № ' + o.otkazNum + ' (' + srcLbl + ')' }),
          el('span', { className: 'koap-badge exceeded', text: 'Мера № 60 в ФИС!' })
        )),
        el('div', {
          className: 'meta',
          style: 'font-size:12px; margin-top:3px;',
          text: 'Вступило в силу: ' + formatDateRu(o.forceDate) + ' (рекомендуется внести меру № 60 в ФИС)'
        })
      )));
    });

    container.appendChild(el('div', { className: 'card urgent-border' }, new Array(
      el('div', { className: 'post-header', style: 'margin-bottom:10px; flex-wrap:wrap; gap:8px;' }, new Array(
        el('div', { className: 'post-author' }, new Array(
          buildAvatarNode(entry.user, 'post-avatar'),
          el('div', null, new Array(
            el('div', { className: 'card-title', text: cleanName }),
            el('div', {
              className: 'meta',
              text: getRoleLabel(entry.user.role) + (phone ? ' • ' + phone : '') + ' • На контроле: ' + totalCount
            })
          ))
        )),
        el('button', {
          className: 'small sms-btn',
          text: '💬 Отправить СМС',
          onclick: function() { sendControlSms(entry.user, entry.dtps, entry.kusps, entry.otkazs); }
        })
      )),
      el('div', null, itemsList)
    )));
  });
}

function sendControlSms(userObj, dtps, kusps, otkazs) {
  let phone = parseUserPhone(userObj);
  const cleanName = getCleanUserName(userObj);

  if (!phone) {
    const entered = prompt('У сотрудника «' + cleanName + '» не указан телефон.\nВведите номер телефона для отправки СМС:', '+7');
    if (!entered) return;
    phone = entered.replace(/[^\d+]/g, '');
  }

  const lines = new Array('МОЙ РОЗЫСК. ' + cleanName + ', у вас на контроле материалы:');
  let n = 1;
  dtps.forEach(function(t) {
    lines.push((n++) + ') ДТП № ' + t.dtpNum + ' от ' + formatDateRu(t.dtpDate) + ' (' + t.place + ') — ' + (t.koapExceeded ? t.koapReason : 'истекает 60 дн. по механизму') + '.');
  });
  kusps.forEach(function(k) {
    const dl = getKuspLinkedState(k).deadlineInfo;
    lines.push((n++) + ') КУСП № ' + k.kuspNum + ' от ' + formatDateRu(k.kuspDate) + ' — ' + dl.reason + '.');
  });
  otkazs.forEach(function(o) {
    lines.push((n++) + ') Отказник № ' + o.otkazNum + ' вступил в силу ' + formatDateRu(o.forceDate) + ' — внесите меру № 60 в ФИС.');
  });

  const smsText = lines.join('\n');
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  window.location.href = 'sms:' + encodeURIComponent(phone) + (isIOS ? '&' : '?') + 'body=' + encodeURIComponent(smsText);
}

function renderTeam() {
  if (!canOpenManageTab()) return;
  const list = clearBox('team-list');
  const canManage = isSeniorInspector() || hasPerm('manage_team');

  state.users.forEach(function(u) {
    const isSelf = String(u.vk_id) === String(state.vkId);
    const cleanName = getCleanUserName(u);
    const phone = parseUserPhone(u);
    const perms = getUserPermissions(u);
    const enabledCount = PERMISSION_DEFS.filter(function(p) { return !!perms[p.key]; }).length;

    const itemNode = el('div', { className: 'user-item', 'data-vk-id': String(u.vk_id) }, new Array(
      el('div', { className: 'post-author' }, new Array(
        canManage ? el('span', { className: 'drag-grip', text: '☰', title: 'Удерживайте и двигайте вверх/вниз' }) : null,
        buildAvatarNode(u, 'post-avatar'),
        el('div', null, new Array(
          el('div', { style: 'font-weight:600; font-size:14px;', text: cleanName + (isSelf ? ' (Вы)' : '') }),
          el('div', {
            className: 'meta',
            text: 'ID: ' + u.vk_id + ' • ' + getRoleLabel(u.role) + ' • Прав: ' + enabledCount + '/' + PERMISSION_DEFS.length + (phone ? ' • ' + phone : '')
          })
        ))
      )),
      canManage ? el('div', { className: 'row', style: 'gap:6px; flex-wrap:wrap; justify-content:flex-end;' }, new Array(
        el('button', {
          className: 'icon-btn',
          title: 'Редактировать сотрудника и меню разрешений',
          text: '🔐',
          onclick: function() { openEditUserModal(u.vk_id); }
        }),
        !isSelf ? el('button', {
          className: 'small danger',
          title: 'Удалить из команды',
          text: '✕',
          onclick: function() { removeUser(u.vk_id, cleanName); }
        }) : null
      )) : null
    ));

    if (canManage) {
      attachTeamRowDrag(itemNode, u.vk_id);
    }
    list.appendChild(itemNode);
  });
}

function switchWorkloadSubtab(sub) {
  triggerHaptic(10);
  document.getElementById('wl-part-load').classList.toggle('hidden', sub !== 'load');
  document.getElementById('wl-part-analytics').classList.toggle('hidden', sub !== 'analytics');
  document.getElementById('wl-sub-btn-load').classList.toggle('secondary', sub !== 'load');
  document.getElementById('wl-sub-btn-analytics').classList.toggle('secondary', sub !== 'analytics');
  if (sub === 'analytics') renderAnalyticsDashboard();
}

function getWorkloadRank(effectiveLoad, avgLoad) {
  if (avgLoad <= 0) {
    return effectiveLoad > 0
      ? { label: '🛠️ Работяга', cls: 'rank-worker' }
      : { label: '🐢 Лентяй', cls: 'rank-sloth' };
  }
  const ratio = effectiveLoad / avgLoad;
  if (ratio < 0.65) {
    return { label: '🐢 Лентяй', cls: 'rank-sloth' };
  }
  if (ratio <= 1.05) {
    return { label: '🛠️ Работяга', cls: 'rank-worker' };
  }
  if (ratio <= 1.25) {
    return { label: '⚡ Мастер', cls: 'rank-master' };
  }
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

  return el('div', { className: 'wl-ring-wrap' }, new Array(
    svg,
    el('div', { className: 'wl-ring-text', text: labelText })
  ));
}

function renderWorkload() {
  const monthInput = document.getElementById('workload-month');
  const senior = isSeniorInspector();
  if (monthInput) {
    monthInput.disabled = !senior;
  }

  const targetMonth = monthInput.value;
  if (!targetMonth || !state.users.length) return;

  const parts = targetMonth.split('-');
  const daysInMonth = new Date(Number(parts.at(0)), Number(parts.at(1)), 0).getDate();

  const monthTasks = getAllDtp().filter(function(t) {
    const refDate = t.initDate || t.dtpDate || '';
    return refDate.indexOf(targetMonth) === 0;
  });

  const totalMonthTasks = monthTasks.length;
  const avgLoad = totalMonthTasks / state.users.length;

  const summaryBox = clearBox('workload-summary');
  summaryBox.appendChild(el('div', { style: 'font-size:13px; font-weight:800;', text: 'Всего ДТП: ' + totalMonthTasks }));
  summaryBox.appendChild(el('div', { className: 'meta', style: 'font-size:11.5px;', text: 'Средняя: ' + avgLoad.toFixed(1) + ' / сотр.' }));
  if (!senior) {
    summaryBox.appendChild(el('div', { className: 'meta', style: 'font-size:10.5px; margin-top:2px;', text: '🔒 Только просмотр' }));
  }

  const stats = state.users.map(function(u) {
    const actualCount = monthTasks.filter(function(t) { return String(t.assignee_id) === String(u.vk_id); }).length;
    const userEvents = state.schedule.filter(function(s) {
      return String(s.vk_id) === String(u.vk_id) && normalizeDateStr(s.date).indexOf(targetMonth) === 0;
    });

    const vacDays = userEvents.filter(function(s) { return s.type === 'vacation'; }).length;
    const sickDays = userEvents.filter(function(s) { return s.type === 'sick'; }).length;
    const dutyDays = userEvents.filter(function(s) { return s.type === 'duty'; }).length;
    const trainingDays = userEvents.filter(function(s) { return s.type === 'training'; }).length;
    const absentDays = vacDays + sickDays;

    const bonusLoad = avgLoad * (absentDays / daysInMonth);
    const effectiveLoad = actualCount + bonusLoad;

    return {
      user: u,
      actualCount: actualCount,
      vacDays: vacDays,
      sickDays: sickDays,
      dutyDays: dutyDays,
      trainingDays: trainingDays,
      absentDays: absentDays,
      bonusLoad: bonusLoad,
      effectiveLoad: effectiveLoad
    };
  });

  /* Сортировка от большей нагрузки к меньшей */
  stats.sort(function(a, b) {
    if (b.effectiveLoad !== a.effectiveLoad) return b.effectiveLoad - a.effectiveLoad;
    return b.actualCount - a.actualCount;
  });

  const maxLoad = Math.max.apply(null, stats.map(function(s) { return s.effectiveLoad; }).concat(new Array(5)));
  const listBox = clearBox('workload-list');

  stats.forEach(function(s, index) {
    const cleanName = getCleanUserName(s.user);
    const totalPct = Math.min(100, Math.round((s.effectiveLoad / maxLoad) * 100));
    const actualPct = Math.min(100, Math.round((s.actualCount / maxLoad) * 100));
    const bonusPct = Math.max(0, totalPct - actualPct);
    const isOverloaded = s.effectiveLoad > avgLoad * 1.2 && s.effectiveLoad > 0;
    const ringColor = isOverloaded ? '#ef4444' : '#0066ff';
    const rank = getWorkloadRank(s.effectiveLoad, avgLoad);

    const metaText = '#' + (index + 1) + ' • Факт ДТП: ' + s.actualCount + (s.absentDays > 0 ? ' • Коэф. отсутствия: +' + s.bonusLoad.toFixed(1) : ' • Без пропусков');

    const stackedSegments = isOverloaded
      ? new Array(el('div', { className: 'wl-seg-over', style: 'width:' + totalPct + '%;' }))
      : new Array(
          el('div', { className: 'wl-seg-actual', style: 'width:' + actualPct + '%;' }),
          bonusPct > 0 ? el('div', { className: 'wl-seg-bonus', style: 'width:' + bonusPct + '%;' }) : null
        );

    listBox.appendChild(el('div', { className: 'card' }, new Array(
      el('div', { className: 'wl-card-top' }, new Array(
        el('div', { className: 'post-author' }, new Array(
          buildAvatarNode(s.user, 'post-avatar'),
          el('div', null, new Array(
            el('div', { className: 'row', style: 'flex-wrap:wrap; gap:4px;' }, new Array(
              el('span', { className: 'card-title', text: cleanName + (s.user.role === 'admin' ? ' ⭐' : '') }),
              el('span', { className: 'rank-badge ' + rank.cls, text: rank.label })
            )),
            el('div', { className: 'meta', text: metaText })
          ))
        )),
        createSvgRing(totalPct, ringColor, s.effectiveLoad.toFixed(1))
      )),
      el('div', { className: 'row', style: 'gap:6px; flex-wrap:wrap; margin-top:8px;' }, new Array(
        el('span', { className: 'badge type-duty', text: '🚓 Дежурств: ' + s.dutyDays }),
        s.trainingDays > 0 ? el('span', { className: 'badge type-training', text: '📚 Занятий: ' + s.trainingDays }) : null,
        s.vacDays > 0 ? el('span', { className: 'badge type-vacation', text: '🌴 Отпуск: ' + s.vacDays + ' дн.' }) : null,
        s.sickDays > 0 ? el('span', { className: 'badge type-sick', text: '🏥 Больничный: ' + s.sickDays + ' дн.' }) : null
      )),
      el('div', { className: 'wl-stacked-bar' }, stackedSegments),
      el('div', { className: 'wl-legend' }, new Array(
        el('span', { text: isOverloaded ? '🚨 Повышенная нагрузка' : '● Синий: факт ДТП' + (bonusPct > 0 ? '  ● Зелёный: поправка' : '') }),
        el('span', { style: 'font-weight:700;', text: totalPct + '% от пика' })
      ))
    )));
  });
}

function renderAnalyticsDashboard() {
  const box = document.getElementById('analytics-dashboard');
  if (!box) return;
  clearBox('analytics-dashboard');

  const periodSel = document.getElementById('analytics-period');
  const period = periodSel ? periodSel.value : 'month';
  const targetMonth = document.getElementById('workload-month').value;

  const dtps = getAllDtp().filter(function(t) {
    if (period === 'all') return true;
    const refDate = t.initDate || t.dtpDate || '';
    return refDate.indexOf(targetMonth) === 0;
  });

  if (!dtps.length) {
    box.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:28px;', text: 'За выбранный период материалов ДТП нет' }));
    return;
  }

  const total = dtps.length;
  const cntVozb = dtps.filter(function(t) { return t.trueStatus === 'Возбуждено'; }).length;
  const cntProd = dtps.filter(function(t) { return t.trueStatus === 'Продлено'; }).length;
  const cntOkon = dtps.filter(function(t) { return t.trueStatus === 'Окончено'; }).length;

  const cntSud = dtps.filter(function(t) { return t.curStatus === 'Судебный'; }).length;
  const cntGluh = dtps.filter(function(t) { return t.curStatus === 'Глухарь'; }).length;
  const cntNenazn = dtps.filter(function(t) { return t.curStatus === 'Не назначено'; }).length;

  const cntProt = dtps.filter(function(t) { return t.mechanism === 'Протокол'; }).length;
  const cntOtkaz = dtps.filter(function(t) { return t.mechanism === 'Отказник'; }).length;
  const cntNoMech = Math.max(0, total - cntProt - cntOtkaz);

  const pctVozb = Math.round((cntVozb / total) * 100);
  const pctProd = Math.round((cntProd / total) * 100);
  const pctOkon = Math.max(0, 100 - pctVozb - pctProd);

  const pctProt = Math.round((cntProt / total) * 100);
  const pctOtkaz = Math.round((cntOtkaz / total) * 100);
  const pctNoMech = Math.max(0, 100 - pctProt - pctOtkaz);

  box.appendChild(el('div', { className: 'card' }, new Array(
    el('div', { className: 'card-title', style: 'margin-bottom:10px;', text: '📈 Воронка производства (Всего: ' + total + ')' }),
    el('div', { className: 'an-kpi-grid' }, new Array(
      el('div', { className: 'an-kpi-item' }, new Array(
        el('div', { className: 'an-kpi-num', style: 'color:var(--accent);', text: cntVozb }),
        el('div', { className: 'an-kpi-lbl', text: 'Возбуждено' })
      )),
      el('div', { className: 'an-kpi-item' }, new Array(
        el('div', { className: 'an-kpi-num', style: 'color:var(--warning);', text: cntProd }),
        el('div', { className: 'an-kpi-lbl', text: 'Продлено' })
      )),
      el('div', { className: 'an-kpi-item' }, new Array(
        el('div', { className: 'an-kpi-num', style: 'color:var(--success);', text: cntOkon }),
        el('div', { className: 'an-kpi-lbl', text: 'Окончено' })
      ))
    )),
    el('div', { className: 'an-split-bar' }, new Array(
      el('div', { style: 'width:' + pctVozb + '%; background:#0066ff;' }),
      el('div', { style: 'width:' + pctProd + '%; background:#f59e0b;' }),
      el('div', { style: 'width:' + pctOkon + '%; background:#10b981;' })
    )),
    el('div', { className: 'wl-legend' }, new Array(
      el('span', { text: '● Возб: ' + pctVozb + '%  ● Продл: ' + pctProd + '%' }),
      el('span', { text: '● Оконч: ' + pctOkon + '%' })
    ))
  )));

  box.appendChild(el('div', { className: 'card' }, new Array(
    el('div', { className: 'card-title', style: 'margin-bottom:10px;', text: '⚖️ Категории и механизм ДТП' }),
    el('div', { className: 'an-kpi-grid' }, new Array(
      el('div', { className: 'an-kpi-item' }, new Array(
        el('div', { className: 'an-kpi-num', style: 'color:var(--success);', text: cntSud }),
        el('div', { className: 'an-kpi-lbl', text: 'Судебные' })
      )),
      el('div', { className: 'an-kpi-item' }, new Array(
        el('div', { className: 'an-kpi-num', style: 'color:var(--danger);', text: cntGluh }),
        el('div', { className: 'an-kpi-lbl', text: 'Глухари' })
      )),
      el('div', { className: 'an-kpi-item' }, new Array(
        el('div', { className: 'an-kpi-num', style: 'color:var(--text-meta);', text: cntNenazn }),
        el('div', { className: 'an-kpi-lbl', text: 'Не назначено' })
      ))
    )),
    el('div', { className: 'meta', style: 'font-size:12px; margin-top:6px;', text: 'Механизм: Протокол (' + cntProt + ') • Отказник (' + cntOtkaz + ') • Не принято (' + cntNoMech + ')' }),
    el('div', { className: 'an-split-bar' }, new Array(
      el('div', { style: 'width:' + pctProt + '%; background:var(--accent-grad);' }),
      el('div', { style: 'width:' + pctOtkaz + '%; background:var(--purple);' }),
      el('div', { style: 'width:' + pctNoMech + '%; background:rgba(156,163,175,0.4);' })
    ))
  )));

  const placeCounts = {};
  dtps.forEach(function(t) {
    const rawPlace = String(t.place || '').trim();
    if (!rawPlace || rawPlace === 'Не указано') return;
    const key = rawPlace.toLowerCase();
    if (!placeCounts[key]) placeCounts[key] = { title: rawPlace, count: 0 };
    placeCounts[key].count++;
  });

  const topPlaces = Object.keys(placeCounts)
    .map(function(k) { return placeCounts[k]; })
    .sort(function(a, b) { return b.count - a.count; })
    .slice(0, 5);

  const placesCardChildren = new Array(
    el('div', { className: 'card-title', style: 'margin-bottom:10px;', text: '📍 Топ мест ДТП (очаги аварийности)' })
  );

  if (!topPlaces.length) {
    placesCardChildren.push(el('div', { className: 'meta', text: 'Недостаточно данных по адресам' }));
  } else {
    topPlaces.forEach(function(p, idx) {
      placesCardChildren.push(el('div', { className: 'an-place-row' }, new Array(
        el('span', { style: 'font-weight:600;', text: (idx + 1) + '. ' + p.title }),
        el('span', { className: 'koap-badge' + (p.count > 1 ? ' exceeded' : ''), text: p.count + ' ДТП' })
      )));
    });
  }
  box.appendChild(el('div', { className: 'card' }, placesCardChildren));
}

/* Перетаскивание колонок сотрудников влево/вправо в графике удержанием шапки */
function attachRosterColumnDrag(thNode, userId) {
  let pressTimer = null;
  let dragging = false;
  let targetUserId = null;

  const startDrag = function() {
    dragging = true;
    thNode.classList.add('col-dragging');
    triggerHaptic(25);
  };

  thNode.addEventListener('touchstart', function() {
    pressTimer = setTimeout(startDrag, 280);
  }, { passive: true });

  thNode.addEventListener('touchmove', function(e) {
    if (!dragging) {
      clearTimeout(pressTimer);
      return;
    }
    e.preventDefault();
    const touch = e.touches.item(0);
    const elUnder = document.elementFromPoint(touch.clientX, touch.clientY);
    const overTh = elUnder ? elUnder.closest('th[data-user-col]') : null;
    document.querySelectorAll('th[data-user-col]').forEach(function(n) { n.classList.remove('col-drag-over'); });
    if (overTh && overTh !== thNode) {
      overTh.classList.add('col-drag-over');
      targetUserId = overTh.getAttribute('data-user-col');
    }
  }, { passive: false });

  thNode.addEventListener('touchend', function() {
    clearTimeout(pressTimer);
    if (dragging) {
      dragging = false;
      thNode.classList.remove('col-dragging');
      document.querySelectorAll('th[data-user-col]').forEach(function(n) { n.classList.remove('col-drag-over'); });
      if (targetUserId && String(targetUserId) !== String(userId)) {
        moveUserInOrder(userId, targetUserId);
        renderActiveAndGlobalViews();
      }
      targetUserId = null;
    }
  });

  thNode.addEventListener('touchcancel', function() {
    clearTimeout(pressTimer);
    dragging = false;
    thNode.classList.remove('col-dragging');
  });
}

function renderSchedule() {
  const fMonth = document.getElementById('filter-month').value;
  if (!fMonth) return;

  const canEditSched = hasPerm('edit_schedule');
  const roleHint = document.getElementById('roster-role-hint');
  if (roleHint) {
    roleHint.textContent = canEditSched
      ? 'Удерживайте сотрудника в шапке и двигайте влево/вправо для смены порядка. Нажмите на ячейку для отметки.'
      : 'Удерживайте сотрудника в шапке и двигайте влево/вправо, чтобы настроить удобный порядок колонок.';
  }

  const parts = fMonth.split('-');
  const year = Number(parts.at(0));
  const month = Number(parts.at(1));
  const daysInMonth = new Date(year, month, 0).getDate();
  const todayStr = getTodayLocalStr();

  const monthEvents = state.schedule.filter(function(s) {
    return normalizeDateStr(s.date).indexOf(fMonth) === 0;
  });

  const dayNamesShort = new Array('Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб');
  const matrixWrap = clearBox('roster-matrix-wrap');
  const table = el('table', { className: 'v-roster-table' });

  const thead = el('thead');
  const headRow = el('tr', null, new Array(
    el('th', { className: 'v-day-col', text: 'День' }),
    el('th', { className: 'v-events-col' }, new Array(
      el('div', { className: 'v-user-head' }, new Array(
        el('div', { className: 'v-user-avatar', style: 'background:var(--purple-bg); color:var(--purple);', text: '📅' }),
        el('div', { className: 'v-user-name', text: 'Отдел' })
      ))
    ))
  ));

  state.users.forEach(function(u) {
    const cleanName = getCleanUserName(u);
    const shortName = cleanName.split(' ').at(0);
    const thNode = el('th', { title: cleanName, 'data-user-col': String(u.vk_id) }, new Array(
      el('div', { className: 'v-user-head' }, new Array(
        buildAvatarNode(u, 'v-user-avatar'),
        el('div', { className: 'v-user-name', text: shortName })
      ))
    ));
    attachRosterColumnDrag(thNode, u.vk_id);
    headRow.appendChild(thNode);
  });

  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = el('tbody');
  const deptEventTypes = new Array('training', 'shooting', 'phd', 'important');
  const eventIcons = { training: '📚', shooting: '🎯', phd: '🧹', important: '⭐' };
  const userEventTypes = new Array('duty', 'day_off', 'vacation', 'sick');

  for (let d = 1; d <= daysInMonth; d++) {
    const fullDate = fMonth + '-' + String(d).padStart(2, '0');
    const holiday = isRussianHoliday(fullDate);
    const isToday = fullDate === todayStr;
    const wd = dayNamesShort.at(new Date(fullDate + 'T12:00:00').getDay());

    const trProps = {
      className: (holiday ? 'v-holiday-row ' : '') + (isToday ? 'v-today-row' : '')
    };
    if (isToday) trProps.id = 'roster-today-row';

    const rowCells = new Array(
      el('td', { className: 'v-day-col' }, new Array(
        String(d),
        el('span', { style: 'font-size:10px; font-weight:500; margin-left:3px; opacity:0.8;', text: wd })
      ))
    );

    const dayEvs = monthEvents.filter(function(e) {
      return normalizeDateStr(e.date) === fullDate && deptEventTypes.indexOf(e.type) !== -1;
    });
    const firstEv = dayEvs.at(0);
    let deptText = '';
    let deptCls = 'roster-cell v-events-col';
    if (firstEv) {
      deptText = eventIcons[firstEv.type] || '⭐';
      if (dayEvs.length > 1) deptText += dayEvs.length;
      deptCls += ' cell-' + firstEv.type;
    }

    const deptTdProps = {
      className: deptCls,
      style: canEditSched ? 'cursor:pointer;' : 'cursor:default;',
      text: deptText,
      title: firstEv && firstEv.comment ? firstEv.comment : ''
    };
    if (canEditSched) {
      deptTdProps.onclick = function() {
        openCellScheduleModal('dept', null, fullDate, firstEv || null);
      };
    }
    rowCells.push(el('td', deptTdProps));

    state.users.forEach(function(u) {
      const rec = monthEvents.find(function(e) {
        return String(e.vk_id) === String(u.vk_id) &&
          normalizeDateStr(e.date) === fullDate &&
          userEventTypes.indexOf(e.type) !== -1;
      });

      let cellText = '';
      let cellCls = 'roster-cell';
      if (rec) {
        if (rec.type === 'duty') { cellText = 'Д'; cellCls += ' cell-duty'; }
        else if (rec.type === 'day_off') { cellText = 'В'; cellCls += ' cell-day_off'; }
        else if (rec.type === 'vacation') { cellText = 'О'; cellCls += ' cell-vacation'; }
        else if (rec.type === 'sick') { cellText = 'Б'; cellCls += ' cell-sick'; }
      }

      const tdProps = {
        className: cellCls,
        style: canEditSched ? 'cursor:pointer;' : 'cursor:default;',
        text: cellText,
        title: rec && rec.comment ? rec.comment : ''
      };
      if (canEditSched) {
        tdProps.onclick = function() {
          openCellScheduleModal('user', u, fullDate, rec || null);
        };
      }
      rowCells.push(el('td', tdProps));
    });

    tbody.appendChild(el('tr', trProps, rowCells));
  }

  table.appendChild(tbody);
  matrixWrap.appendChild(table);
  centerRosterOnToday();
}

function centerRosterOnToday() {
  setTimeout(function() {
    const wrap = document.getElementById('roster-matrix-wrap');
    const todayRow = document.getElementById('roster-today-row');
    if (wrap && todayRow) {
      const targetTop = todayRow.offsetTop - (wrap.clientHeight / 2) + (todayRow.clientHeight / 2);
      wrap.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    }
  }, 60);
}

function openCellScheduleModal(mode, userObj, dateStr, existingRec) {
  if (!hasPerm('edit_schedule')) return;
  triggerHaptic(12);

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
    targetLabel.textContent = 'Общее событие отдела • Дата: ' + formatDateRu(dateStr);

    new Array(
      { value: 'training', text: '📚 День занятий' },
      { value: 'shooting', text: '🎯 Стрельбы' },
      { value: 'phd', text: '🧹 ПХД' },
      { value: 'important', text: '⭐ Иное' }
    ).forEach(function(opt) {
      typeSelect.appendChild(el('option', { value: opt.value, text: opt.text }));
    });
    typeSelect.value = existingRec ? existingRec.type : 'training';
  } else {
    const cleanName = getCleanUserName(userObj);
    document.getElementById('sched-modal-title').textContent = '👤 График сотрудника';
    document.getElementById('s-user').value = userObj.vk_id;
    targetLabel.textContent = 'Сотрудник: ' + cleanName + ' • Дата: ' + formatDateRu(dateStr);

    new Array(
      { value: 'duty', text: '🚓 Дежурство (Д)' },
      { value: 'day_off', text: '⚪ Выходной (В)' },
      { value: 'vacation', text: '🌴 Отпуск (О)' },
      { value: 'sick', text: '🏥 Больничный (Б)' }
    ).forEach(function(opt) {
      typeSelect.appendChild(el('option', { value: opt.value, text: opt.text }));
    });
    typeSelect.value = existingRec ? existingRec.type : 'duty';
  }

  const clearBtn = document.getElementById('s-clear-btn');
  if (existingRec) clearBtn.classList.remove('hidden');
  else clearBtn.classList.add('hidden');

  document.getElementById('sched-modal').classList.remove('hidden');
}

function closeSchedModal() {
  document.getElementById('sched-modal').classList.add('hidden');
}

function submitSchedule(e) {
  e.preventDefault();
  if (!hasPerm('edit_schedule')) {
    alert('Нет прав на изменение графика.');
    return;
  }
  const existingId = document.getElementById('s-existing-rec-id').value;
  const sType = document.getElementById('s-type').value;
  const mode = document.getElementById('s-mode').value;

  const payload = {
    action: 'add_schedule',
    data: {
      vk_id: mode === 'user' ? document.getElementById('s-user').value : state.vkId,
      date_start: document.getElementById('s-date-start').value,
      date_end: document.getElementById('s-date-end').value,
      type: sType,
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

function populateDtpKuspSelect(selectedKuspId) {
  const sel = clearBox('t-linked-kusp');
  sel.appendChild(el('option', { value: '', text: '— Не привязан —' }));
  getAllKusp().forEach(function(k) {
    const opt = el('option', {
      value: k.task_id,
      text: 'КУСП № ' + k.kuspNum + ' от ' + formatDateRu(k.kuspDate) + ' (' + getUserDisplayName(k.assignee_id) + ')'
    });
    if (selectedKuspId && String(k.task_id) === String(selectedKuspId)) {
      opt.selected = true;
    }
    sel.appendChild(opt);
  });
}

function openCreateModalWithPrefill(prefill) {
  if (!hasPerm('create_dtp')) {
    alert('У вас нет разрешения на создание карточек ДТП.');
    return;
  }
  document.getElementById('form-task').reset();
  document.getElementById('t-id').value = '';
  document.getElementById('modal-dtp-title').textContent = 'Новое ДТП (ч. 2 ст. 12.27 КоАП РФ)';
  const today = getTodayLocalStr();
  populateDtpKuspSelect(prefill.linkedKuspId || '');
  document.getElementById('t-dtp-num').value = prefill.dtpNum || '';
  document.getElementById('t-place').value = prefill.place || '';
  document.getElementById('t-dtp-date').value = prefill.dtpDate || today;
  document.getElementById('t-init-date').value = prefill.initDate || today;
  document.getElementById('t-true-status').value = 'Возбуждено';
  document.getElementById('t-cur-status').value = 'Не назначено';
  document.getElementById('t-assignee').value = prefill.assigneeId || state.vkId;
  document.getElementById('t-assignee').disabled = false;

  document.getElementById('t-art1227-decision').value = 'Решение не принято';
  document.getElementById('t-art1227-num').value = '';
  document.getElementById('t-art1227-date').value = '';
  onArt1227DecisionChange();

  document.getElementById('t-mechanism').value = 'Решение не принято';
  document.getElementById('t-mech-num').value = '';
  document.getElementById('t-mech-date').value = '';
  document.getElementById('t-mech-pdd').value = '';
  onMechanismChange();

  document.getElementById('t-desc').value = prefill.desc || '';
  previewKoapStatus();

  document.getElementById('t-submit-btn').textContent = 'Создать карточку ДТП';
  document.getElementById('t-delete-btn').classList.add('hidden');
  document.getElementById('modal').classList.remove('hidden');
}

function openEditModal(taskId) {
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
  if (!raw) return;
  const t = parseRecord(raw);

  if (!canEditDtpRecord(t.assignee_id)) {
    alert('У вас нет прав на редактирование этой карточки ДТП.');
    return;
  }

  document.getElementById('t-id').value = t.task_id;
  document.getElementById('modal-dtp-title').textContent = 'Редактировать ДТП № ' + t.dtpNum;
  populateDtpKuspSelect(t.linkedKuspId || '');
  document.getElementById('t-dtp-num').value = t.dtpNum;
  document.getElementById('t-place').value = t.place;
  document.getElementById('t-assignee').value = t.assignee_id;
  document.getElementById('t-assignee').disabled = !hasPerm('edit_any_dtp');
  document.getElementById('t-dtp-date').value = t.dtpDate;
  document.getElementById('t-init-date').value = t.initDate;
  document.getElementById('t-true-status').value = t.trueStatus;
  document.getElementById('t-cur-status').value = t.curStatus;

  document.getElementById('t-art1227-decision').value = t.art1227Decision || 'Решение не принято';
  document.getElementById('t-art1227-num').value = t.art1227Num || '';
  document.getElementById('t-art1227-date').value = t.art1227Date || '';
  if (t.art1227Clause) document.getElementById('t-art1227-clause').value = t.art1227Clause;
  onArt1227DecisionChange();

  document.getElementById('t-mechanism').value = t.mechanism || 'Решение не принято';
  document.getElementById('t-mech-num').value = t.mechNum || '';
  document.getElementById('t-mech-date').value = t.mechDate || '';
  document.getElementById('t-mech-pdd').value = t.mechPdd || '';
  onMechanismChange();

  document.getElementById('t-desc').value = t.cleanDesc || '';
  previewKoapStatus();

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

  if (taskId) {
    const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
    if (raw && !canEditDtpRecord(raw.assignee_id)) {
      alert('У вас нет прав на редактирование этой карточки.');
      return;
    }
  }

  const dtpNum = document.getElementById('t-dtp-num').value.trim();
  const linkedKuspId = document.getElementById('t-linked-kusp').value;
  const place = document.getElementById('t-place').value.trim();
  const assigneeId = document.getElementById('t-assignee').value;
  const dtpDate = document.getElementById('t-dtp-date').value;
  const initDate = document.getElementById('t-init-date').value;
  const trueStatus = document.getElementById('t-true-status').value;
  const curStatus = document.getElementById('t-cur-status').value;

  const art1227Decision = document.getElementById('t-art1227-decision').value;
  const art1227Num = art1227Decision !== 'Решение не принято' ? document.getElementById('t-art1227-num').value.trim() : '';
  const art1227Date = art1227Decision !== 'Решение не принято' ? document.getElementById('t-art1227-date').value : '';
  const art1227Clause = art1227Decision === 'Прекращён' ? document.getElementById('t-art1227-clause').value : '';

  const mechanism = document.getElementById('t-mechanism').value;
  const mechNum = mechanism !== 'Решение не принято' ? document.getElementById('t-mech-num').value.trim() : '';
  const mechDate = mechanism !== 'Решение не принято' ? document.getElementById('t-mech-date').value : '';
  const mechPdd = mechanism === 'Отказник' ? document.getElementById('t-mech-pdd').value.trim() : '';

  const cleanDesc = document.getElementById('t-desc').value.trim();

  const normNum = dtpNum.toLowerCase().replace(/\s+/g, '');
  const duplicate = getAllDtp().find(function(existing) {
    if (taskId && String(existing.task_id) === String(taskId)) return false;
    const exNum = String(existing.dtpNum || '').toLowerCase().replace(/\s+/g, '');
    return exNum === normNum && String(existing.dtpDate) === String(dtpDate);
  });

  if (duplicate) {
    triggerShake('t-dtp-num');
    alert('Запрет дублирования! Карточка ДТП № ' + dtpNum + ' от ' + formatDateRu(dtpDate) + ' уже существует в базе (ответственный: ' + getUserDisplayName(duplicate.assignee_id) + ').');
    return;
  }

  const metaObj = {
    dtpNum: dtpNum,
    linkedKuspId: linkedKuspId,
    place: place,
    dtpDate: dtpDate,
    initDate: initDate,
    trueStatus: trueStatus,
    curStatus: curStatus,
    art1227Decision: art1227Decision,
    art1227Num: art1227Num,
    art1227Date: art1227Date,
    art1227Clause: art1227Clause,
    mechanism: mechanism,
    mechNum: mechNum,
    mechDate: mechDate,
    mechPdd: mechPdd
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

  /* Предлагаем внести отказник ТОЛЬКО по механизму ДТП (otkazSource = 'mechanism') с привязкой к этой карточке ДТП по ID */
  const offerOtkazByMech = function() {
    if (mechanism === 'Отказник') {
      const savedDtp = getAllDtp().find(function(d) {
        return (taskId && String(d.task_id) === String(taskId)) || (d.dtpNum === dtpNum && d.dtpDate === dtpDate);
      });
      const dtpTaskId = savedDtp ? savedDtp.task_id : taskId;
      const hasMechOtkaz = getAllOtkaz().some(function(o) {
        return o.otkazSource === 'mechanism' && dtpTaskId && String(o.linkedDtpId) === String(dtpTaskId);
      });
      if (!hasMechOtkaz && confirm('По механизму ДТП № ' + dtpNum + ' вынесен «Отказник».\n\nДобавить определение в раздел «Отказники (по механизму ДТП)» для контроля 10 сут. до меры № 60 в ФИС?')) {
        openOtkazModalWithPrefill({
          otkazSource: 'mechanism',
          otkazNum: mechNum || '',
          linkedDtpId: dtpTaskId || '',
          pddClause: mechPdd,
          issueDate: mechDate || getTodayLocalStr(),
          note: 'Отказник по механизму ДТП № ' + dtpNum + ' от ' + formatDateRu(dtpDate) + ' (' + place + ')'
        });
      }
    }
  };

  closeModal();
  if (taskId) {
    const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
    postAPI({ action: 'update_task', task_id: taskId, status: trueStatus, data: payloadData }, offerOtkazByMech, function() {
      if (raw) {
        raw.title = dtpNum;
        raw.assignee_id = assigneeId;
        raw.deadline = dtpDate;
        raw.project = place;
        raw.status = trueStatus;
        raw.description = fullDescription;
      }
    });
  } else {
    postAPI({ action: 'add_task', status: trueStatus, data: payloadData }, offerOtkazByMech);
  }
}

function deleteCurrentTask() {
  const taskId = document.getElementById('t-id').value;
  if (!taskId) return;
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
  if (raw && !canEditDtpRecord(raw.assignee_id)) {
    alert('У вас нет прав на удаление этой карточки.');
    return;
  }
  if (!confirm('Удалить эту карточку ДТП?')) return;
  closeModal();
  postAPI({ action: 'delete_task', task_id: taskId }, null, function() {
    state.tasks = state.tasks.filter(function(item) { return String(item.task_id) !== String(taskId); });
  });
}

function addUser() {
  if (!isSeniorInspector() && !hasPerm('manage_team')) return;
  const newId = document.getElementById('new-user-id').value.trim();
  const fullName = document.getElementById('new-user-name').value.trim();
  const phone = document.getElementById('new-user-phone').value.trim();
  const about = document.getElementById('new-user-about').value.trim();
  const role = document.getElementById('new-user-role').value;
  if (!newId || !fullName) return alert('Заполните ID и ФИО сотрудника');

  const storedName = phone ? (fullName + ' (' + phone + ')') : fullName;
  saveUserProfileExtra(newId, {
    full_name: fullName,
    phone: phone,
    about: about,
    permissions: getDefaultPermissions(role)
  });

  postAPI({ action: 'add_user', new_vk_id: newId, full_name: storedName, role: role });
  document.getElementById('new-user-id').value = '';
  document.getElementById('new-user-name').value = '';
  document.getElementById('new-user-phone').value = '';
  document.getElementById('new-user-about').value = '';
}

function renderPermissionsCheckboxes(permsObj) {
  const box = clearBox('eu-perms-list');
  PERMISSION_DEFS.forEach(function(p) {
    const chk = el('input', {
      type: 'checkbox',
      className: 'perm-checkbox',
      id: 'perm-chk-' + p.key
    });
    chk.checked = !!permsObj[p.key];

    box.appendChild(el('label', { className: 'perm-row', style: 'margin-bottom:0; cursor:pointer; color:var(--text);' }, new Array(
      el('span', { text: p.label }),
      chk
    )));
  });
}

function applyDefaultPermissionsForRole() {
  const role = document.getElementById('eu-role').value;
  renderPermissionsCheckboxes(getDefaultPermissions(role));
}

function openEditUserModal(targetVkId) {
  if (!isSeniorInspector() && !hasPerm('manage_team')) return;
  const u = state.users.find(function(item) { return String(item.vk_id) === String(targetVkId); });
  if (!u) return;

  document.getElementById('eu-vk-id').value = u.vk_id;
  document.getElementById('eu-id-label').textContent = 'Персональный ID: ' + u.vk_id;
  document.getElementById('eu-name').value = getCleanUserName(u);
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
  const updatedExtra = Object.assign({}, existingExtra, {
    full_name: newName,
    phone: newPhone,
    about: newAbout,
    permissions: newPerms
  });
  saveUserProfileExtra(targetId, updatedExtra);

  const storedName = newPhone ? (newName + ' (' + newPhone + ')') : newName;
  closeEditUserModal();

  postAPI({
    action: 'manage_user',
    sub_action: 'update_full',
    target_vk_id: targetId,
    new_role: String(targetId) === String(state.vkId) ? 'admin' : newRole,
    full_name: storedName,
    permissions: JSON.stringify(newPerms)
  });
}

function removeUser(targetId, name) {
  if (!isSeniorInspector() && !hasPerm('manage_team')) return;
  if (!confirm('Удалить сотрудника ' + name + ' из команды?')) return;
  postAPI({ action: 'manage_user', sub_action: 'delete', target_vk_id: targetId });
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
