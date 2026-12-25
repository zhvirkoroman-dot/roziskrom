const API_URL = 'https://script.google.com/macros/s/AKfycbxdJIrt1lVXns79bqxtSlOgQVHmcwHoNKTA-xyzMlwlWck6jTULFJOyVqi878cHCGdkmg/exec';
const PAGE_LIMIT = 25;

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
  activeTab: 'tasks',
  mySubtab: 'dtp',
  manageSubtab: 'control',
  expandedAllDtp: {},
  expandedMyDtp: {},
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

/* Умный автопарсер текста сводки ДЧ из буфера обмена */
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

function canEditRecord(assigneeId) {
  if (isSeniorInspector()) return true;
  return String(assigneeId) === String(state.vkId);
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

function getRecommendedAssignee() {
  if (!state.users.length) return null;
  const todayStr = getTodayLocalStr();
  const curMonth = todayStr.slice(0, 7);
  const parts = curMonth.split('-');
  const daysInMonth = new Date(Number(parts.at(0)), Number(parts.at(1)), 0).getDate();

  const monthTasks = getAllDtp().filter(function(t) {
    return (t.initDate || t.dtpDate || '').indexOf(curMonth) === 0;
  });
  const avgLoad = monthTasks.length / state.users.length;

  const candidates = state.users.map(function(u) {
    const uid = String(u.vk_id);
    const todayRec = state.schedule.find(function(s) {
      return String(s.vk_id) === uid && normalizeDateStr(s.date) === todayStr;
    });
    const isAbsentToday = todayRec && (todayRec.type === 'vacation' || todayRec.type === 'sick');
    const isDutyToday = todayRec && todayRec.type === 'duty';

    const actualCount = monthTasks.filter(function(t) { return String(t.assignee_id) === uid; }).length;
    const absentDays = state.schedule.filter(function(s) {
      return String(s.vk_id) === uid &&
        normalizeDateStr(s.date).indexOf(curMonth) === 0 &&
        (s.type === 'vacation' || s.type === 'sick');
    }).length;
    const effectiveLoad = actualCount + avgLoad * (absentDays / daysInMonth);

    return {
      user: u,
      isAbsentToday: isAbsentToday,
      isDutyToday: isDutyToday,
      effectiveLoad: effectiveLoad
    };
  });

  const available = candidates.filter(function(c) { return !c.isAbsentToday; });
  const pool = available.length ? available : candidates;

  pool.sort(function(a, b) {
    return a.effectiveLoad - b.effectiveLoad;
  });

  return pool.at(0) || null;
}

function renderSmartAssigneeHint(hintBoxId, selectId) {
  const box = document.getElementById(hintBoxId);
  if (!box) return;
  while (box.firstChild) box.removeChild(box.firstChild);

  const rec = getRecommendedAssignee();
  if (!rec) {
    box.classList.add('hidden');
    return;
  }

  const cleanName = getCleanUserName(rec.user);
  const infoText = '💡 Рекомендуемый: ' + cleanName + ' (нагрузка: ' + rec.effectiveLoad.toFixed(1) + (rec.isDutyToday ? ', сегодня дежурит' : '') + ')';

  box.appendChild(el('span', { text: infoText }));
  box.appendChild(el('strong', { text: 'Выбрать →' }));
  box.onclick = function() {
    const sel = document.getElementById(selectId);
    if (sel && !sel.disabled) {
      sel.value = rec.user.vk_id;
      triggerHaptic(15);
    }
  };
  box.classList.remove('hidden');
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
      reason: 'Просрочен срок ' + daysLimit + ' сут. (на ' + Math.abs(daysLeft) + ' дн.)'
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

  /* Параллельный контроль срока давности по механизму ДТП (60 дней, ст. 4.5 КоАП РФ), если механизм = Протокол */
  let mechWarning = '';
  let mechUrgent = false;
  if (trueStatus !== 'Окончено' && mechanism === 'Протокол' && normDtp) {
    const daysLeftTo60 = 60 - daysSinceDtp;
    if (daysLeftTo60 < 0) {
      mechUrgent = true;
      mechWarning = 'Механизм ДТП (Протокол): истёк 60-дневный срок давности привлечения (ст. 4.5 КоАП РФ, истёк ' + formatDateRu(exact.day60End) + '). Привлечение по нарушению ПДД невозможно, осталось производство только по ч. 2 ст. 12.27 КоАП РФ (до 90 дн.).';
    } else if (daysLeftTo60 <= 5) {
      mechUrgent = true;
      mechWarning = 'Механизм ДТП (Протокол): до истечения 60-дневного срока давности (ст. 4.5 КоАП РФ) осталось ' + daysLeftTo60 + ' дн. (до ' + formatDateRu(exact.day60End) + '). Успейте привлечь виновника по нарушению ПДД!';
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
      advice: 'Срок давности 90 дней по ч. 2 ст. 12.27 КоАП РФ истёк (' + formatDateRu(exact.day90End) + '): рекомендуется вынести постановление о прекращении производства по п. 6 ч. 1 ст. 24.5 КоАП РФ.',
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
      advice: 'Просрочено продление (срок 1 мес. истёк ' + formatDateRu(exact.oneMonthEnd) + '): рекомендуется продлить материал на 1 мес. согласно ст. 28.7 КоАП РФ и направить копию определения о продлении потерпевшему.',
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
      orderType: meta.orderType || 'custom_order',
      orderNum: meta.orderNum || '',
      orderDate: normalizeDateStr(meta.orderDate || t.deadline),
      issuerId: meta.issuerId || '',
      completedByUser: !!meta.completedByUser,
      completedAt: meta.completedAt || '',
      cleanDesc: cleanDesc
    });
  }

  if (meta.recordType === 'otkaz' || String(t.project) === '__OTKAZ__') {
    return Object.assign({}, t, {
      recordKind: 'otkaz',
      isKusp: false,
      isOtkaz: true,
      isOrder: false,
      otkazNum: meta.otkazNum || t.title || '',
      issueDate: normalizeDateStr(meta.issueDate),
      handDate: normalizeDateStr(meta.handDate),
      forceDate: normalizeDateStr(meta.forceDate || t.deadline),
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
  const mechanism = meta.mechanism || 'Отказ';
  const outcome = meta.outcome || 'Протокол в суд';
  const koap = calculateKoapStatus(dtpDate, initDate, trueStatus, mechanism);
  const exactDates = getKoapExactDates(dtpDate, initDate);

  return Object.assign({}, t, {
    recordKind: 'dtp',
    isKusp: false,
    isOtkaz: false,
    isOrder: false,
    dtpNum: dtpNum,
    place: place,
    dtpDate: dtpDate,
    initDate: initDate,
    trueStatus: trueStatus,
    curStatus: curStatus,
    mechanism: mechanism,
    outcome: outcome,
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

function getLinkedRecordsForDtp(dtpObj) {
  const normNum = String(dtpObj.dtpNum || '').toLowerCase().replace(/\s+/g, '');
  const normDate = normalizeDateStr(dtpObj.dtpDate);

  const linkedKusp = getAllKusp().find(function(k) {
    const kNum = String(k.kuspNum || '').toLowerCase().replace(/\s+/g, '');
    return kNum === normNum && (!normDate || !k.kuspDate || k.kuspDate === normDate);
  }) || null;

  const linkedOtkaz = getAllOtkaz().find(function(o) {
    const oNum = String(o.otkazNum || '').toLowerCase().replace(/\s+/g, '');
    return oNum === normNum;
  }) || null;

  return { linkedKusp: linkedKusp, linkedOtkaz: linkedOtkaz };
}

function getKuspLinkedState(kuspObj) {
  const normNum = String(kuspObj.kuspNum || '').toLowerCase().replace(/\s+/g, '');
  const normDate = normalizeDateStr(kuspObj.kuspDate);

  const linkedOtkaz = getAllOtkaz().find(function(o) {
    return String(o.otkazNum || '').toLowerCase().replace(/\s+/g, '') === normNum;
  });

  const linkedDtp = getAllDtp().find(function(d) {
    const dNum = String(d.dtpNum || '').toLowerCase().replace(/\s+/g, '');
    return dNum === normNum && (!normDate || d.dtpDate === normDate);
  });

  let effectiveStage = kuspObj.kuspStage;
  if (effectiveStage === 'На рассмотрении') {
    if (linkedOtkaz) effectiveStage = 'Вынесен отказ';
    else if (linkedDtp) effectiveStage = 'Дело возбуждено';
  }

  const deadlineInfo = calculateKuspDeadline(kuspObj.kuspDate, effectiveStage, kuspObj.kuspTermDays);

  return {
    effectiveStage: effectiveStage,
    linkedOtkaz: linkedOtkaz || null,
    linkedDtp: linkedDtp || null,
    deadlineInfo: deadlineInfo
  };
}

function verifyOrderExecution(ord) {
  const normNum = String(ord.orderNum || '').toLowerCase().replace(/\s+/g, '');
  const normDate = normalizeDateStr(ord.orderDate);

  if (ord.orderType === 'add_dtp') {
    const foundDtp = getAllDtp().find(function(d) {
      const dNum = String(d.dtpNum || '').toLowerCase().replace(/\s+/g, '');
      const sameNum = dNum === normNum;
      const sameDate = !normDate || d.dtpDate === normDate;
      return sameNum && sameDate;
    });

    if (foundDtp) {
      return {
        verified: true,
        text: '✅ Подтверждено базой: карточка ДТП № ' + foundDtp.dtpNum + ' от ' + formatDateRu(foundDtp.dtpDate) + ' внесена (инспектор: ' + getUserDisplayName(foundDtp.assignee_id) + ').'
      };
    }
    return {
      verified: false,
      text: '⚠️ Не подтверждено базой: карточка ДТП № ' + ord.orderNum + (normDate ? ' от ' + formatDateRu(normDate) : '') + ' в базе НЕ найдена!'
    };
  }

  if (ord.orderType === 'close_kusp') {
    const foundKusp = getAllKusp().find(function(k) {
      const kNum = String(k.kuspNum || '').toLowerCase().replace(/\s+/g, '');
      const sameNum = kNum === normNum;
      const sameDate = !normDate || k.kuspDate === normDate;
      return sameNum && sameDate;
    });

    const foundOtkaz = getAllOtkaz().find(function(o) {
      return String(o.otkazNum || '').toLowerCase().replace(/\s+/g, '') === normNum;
    });

    const foundDtp = getAllDtp().find(function(d) {
      const dNum = String(d.dtpNum || '').toLowerCase().replace(/\s+/g, '');
      const sameNum = dNum === normNum;
      const sameDate = !normDate || d.dtpDate === normDate;
      return sameNum && sameDate;
    });

    if (foundKusp) {
      const linkInfo = getKuspLinkedState(foundKusp);
      if (linkInfo.effectiveStage === 'Вынесен отказ' || foundOtkaz) {
        return {
          verified: true,
          text: '✅ Материал закрыт/внесён в базу: КУСП № ' + foundKusp.kuspNum + ' от ' + formatDateRu(foundKusp.kuspDate) + ' — «Вынесен отказ»' + (foundOtkaz ? ' (связан с Отказником № ' + foundOtkaz.otkazNum + ')' : '') + '.'
        };
      }
      if (linkInfo.effectiveStage === 'Дело возбуждено' || foundDtp) {
        if (foundDtp) {
          return {
            verified: true,
            text: '✅ Материал закрыт/внесён в базу: по КУСП № ' + foundKusp.kuspNum + ' от ' + formatDateRu(foundKusp.kuspDate) + ' «Дело возбуждено» (связано с ДТП № ' + foundDtp.dtpNum + ', этап: ' + foundDtp.trueStatus + ').'
          };
        }
        return {
          verified: false,
          text: '⚠️ В КУСП № ' + foundKusp.kuspNum + ' указано «Дело возбуждено», но связанная карточка ДТП от ' + formatDateRu(foundKusp.kuspDate) + ' в базе не найдена!'
        };
      }
      return {
        verified: false,
        text: '⚠️ КУСП № ' + foundKusp.kuspNum + ' от ' + formatDateRu(foundKusp.kuspDate) + ' всё ещё на этапе «На рассмотрении» — требуется проверка.'
      };
    }

    if (foundOtkaz) {
      return {
        verified: true,
        text: '✅ Материал закрыт/внесён в базу: по № ' + foundOtkaz.otkazNum + ' вынесен отказ (внесено в Отказники).'
      };
    }
    if (foundDtp && foundDtp.trueStatus === 'Окончено') {
      return {
        verified: true,
        text: '✅ Материал закрыт/внесён в базу: по № ' + foundDtp.dtpNum + ' от ' + formatDateRu(foundDtp.dtpDate) + ' карточка ДТП имеет статус «Окончено».'
      };
    }

    return {
      verified: false,
      text: '⚠️ Подтверждающий материал по КУСП № ' + ord.orderNum + (normDate ? ' от ' + formatDateRu(normDate) : '') + ' в базе не найден — требуется проверка.'
    };
  }

  return {
    verified: ord.completedByUser,
    text: ord.completedByUser
      ? '✅ Исполнитель отметил выполнение' + (ord.completedAt ? ' (' + ord.completedAt + ')' : '') + '.'
      : '⏳ Ожидает отметки исполнителя.'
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
            text: 'Рекомендуется вынести постановление о прекращении производства согласно КоАП РФ (п. 6 ч. 1 ст. 24.5 КоАП РФ, прошло ' + daysPassed + ' дн.).',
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
        title: 'КУСП № ' + k.kuspNum + ' от ' + formatDateRu(k.kuspDate) + (dl.overdue ? ' — ПРОСРОЧЕН!' : ' — истекает срок ' + dl.daysLimit + ' сут.'),
        text: dl.reason + ' (срок до ' + formatDateRu(dl.deadlineStr) + ').',
        inspector: getUserDisplayName(k.assignee_id)
      });
    }
  });

  getAllOtkaz().forEach(function(o) {
    if (!isAdmin && String(o.assignee_id) !== String(state.vkId)) return;
    if (o.forceDate && todayStr >= o.forceDate) {
      alerts.push({
        type: 'otkaz',
        id: o.task_id,
        urgent: true,
        title: 'Отказник № ' + o.otkazNum + ' вступил в силу — внесите меру № 60 в ФИС!',
        text: 'Вступление в силу: ' + formatDateRu(o.forceDate) + '. Рекомендуется внести меру № 60 в ФИС.',
        inspector: getUserDisplayName(o.assignee_id)
      });
    }
  });

  getAllOrders().forEach(function(ord) {
    const orderLabel = ord.orderType === 'add_dtp'
      ? ('Внести ДТП № ' + ord.orderNum + ' от ' + formatDateRu(ord.orderDate))
      : (ord.orderType === 'close_kusp'
        ? ('Закрыть КУСП № ' + ord.orderNum + ' от ' + formatDateRu(ord.orderDate))
        : ('Поручение: ' + (ord.cleanDesc || ord.title)));

    if (String(ord.assignee_id) === String(state.vkId) && !ord.completedByUser) {
      alerts.push({
        type: 'order_mine',
        id: ord.task_id,
        urgent: true,
        title: '📌 Новое поручение от старшего инспектора',
        text: orderLabel + (ord.cleanDesc && ord.orderType !== 'custom_order' ? ' (' + ord.cleanDesc + ')' : ''),
        inspector: getUserDisplayName(ord.assignee_id)
      });
    }

    if (isAdmin && ord.completedByUser) {
      const checkRes = verifyOrderExecution(ord);
      alerts.push({
        type: 'order_done',
        id: ord.task_id,
        urgent: !checkRes.verified,
        title: 'Поручение выполнено (' + getUserDisplayName(ord.assignee_id) + ')',
        text: orderLabel + ' — ' + checkRes.text,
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

  const outcomeWrap = document.getElementById('t-outcome-wrap');
  if (outcomeWrap) {
    outcomeWrap.classList.toggle('hidden', trueSt !== 'Окончено');
  }

  const mechHint = document.getElementById('t-mech-hint');
  if (mechHint) {
    if (mech === 'Протокол') {
      mechHint.textContent = '⏱ Механизм ДТП (Протокол): срок давности привлечения по нарушению ПДД — 60 дней (истекает ' + formatDateRu(exact.day60End) + ', ч. 1 ст. 4.5 КоАП РФ).';
    } else {
      mechHint.textContent = '📄 Механизм ДТП (Отказ): по причине ДТП выносится определение по ч. 5 ст. 28.1 КоАП РФ (вносится в раздел «Отказники» со сроком 10 сут. до меры № 60 в ФИС).';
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
      if (isSeniorInspector()) {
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
  document.getElementById('btn-open-modal').classList.add('hidden');
  document.getElementById('fab-add-btn').classList.add('hidden');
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
      about: extra.about || u.about || ''
    });
  });

  const meExtra = getUserProfileExtra(data.user.vk_id);
  state.currentUser = Object.assign({}, data.user, {
    full_name: meExtra.full_name || data.user.full_name,
    phone: meExtra.phone || data.user.phone || '',
    avatar: meExtra.avatar || data.user.avatar || '',
    about: meExtra.about || data.user.about || ''
  });
  state.users = usersWithExtras;
  state.tasks = data.tasks || new Array();
  state.schedule = data.schedule || new Array();

  document.getElementById('bottom-nav').classList.remove('hidden');
  document.getElementById('btn-notifs').classList.remove('hidden');
  document.getElementById('btn-refresh').classList.remove('hidden');
  document.getElementById('btn-open-modal').classList.remove('hidden');
  document.getElementById('fab-add-btn').classList.remove('hidden');
  document.getElementById('btn-logout').classList.remove('hidden');

  if (!document.querySelector('.tab-content.active')) {
    switchTab('tasks', document.getElementById('nav-btn-tasks'));
  }

  if (isSeniorInspector()) {
    document.getElementById('nav-manage').classList.remove('hidden');
  } else {
    document.getElementById('nav-manage').classList.add('hidden');
  }

  renderActiveAndGlobalViews();
}

/* Точечная перерисовка: обновляем только активную вкладку и глобальные индикаторы */
function renderActiveAndGlobalViews() {
  populateUserSelects();
  checkAllNotifications();

  if (state.activeTab === 'tasks') {
    renderStories();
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

function toggleAllDtpExpand(taskId) {
  triggerHaptic(8);
  state.expandedAllDtp[taskId] = !state.expandedAllDtp[taskId];
  renderTasks();
}

function buildLinkedCaseBlock(dtpObj) {
  const links = getLinkedRecordsForDtp(dtpObj);
  if (!links.linkedKusp && !links.linkedOtkaz) return null;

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

  if (links.linkedOtkaz) {
    const o = links.linkedOtkaz;
    rows.push(el('div', { className: 'linked-case-row' }, new Array(
      el('span', { text: '📄 Отказник № ' + o.otkazNum + ' (от ' + formatDateRu(o.issueDate) + ')' }),
      el('span', { className: 'koap-badge', text: 'В силе с ' + formatDateRu(o.forceDate) })
    )));
  }

  return el('div', { className: 'linked-case-box' }, rows);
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

    if (state.dtpQuickFilter === 'overdue' && !((t.koapExceeded || t.mechUrgent) && t.trueStatus !== 'Окончено')) return false;

    const matchText = (t.dtpNum + ' ' + t.place + ' ' + t.cleanDesc + ' ' + inspectorName + ' ' + formatDateRu(t.dtpDate)).toLowerCase().indexOf(query) !== -1;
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

  const visibleSlice = filtered.slice(0, state.dtpPageSize);

  visibleSlice.forEach(function(t) {
    const inspectorName = getUserDisplayName(t.assignee_id);
    const isExpanded = !!state.expandedAllDtp[t.task_id];
    const isOverdue = (t.koapExceeded || t.mechUrgent) && t.trueStatus !== 'Окончено';
    const isDone = t.trueStatus === 'Окончено';
    const allowedToEdit = canEditRecord(t.assignee_id);
    const links = getLinkedRecordsForDtp(t);
    const hasLinks = !!(links.linkedKusp || links.linkedOtkaz);

    const headerRow = el('div', {
      className: 'compact-dtp-header',
      onclick: function() { toggleAllDtpExpand(t.task_id); }
    }, new Array(
      el('div', { style: 'min-width:0; flex:1;' }, new Array(
        el('div', { className: 'compact-place-title', text: '📍 ' + t.place }),
        el('div', {
          className: 'compact-sub-meta',
          text: 'ДТП № ' + t.dtpNum + ' • ' + formatDateRu(t.dtpDate) + ' • ' + inspectorName + (hasLinks ? ' • 🔗 Единое дело' : '')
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

      const combinedAdvice = new Array(t.koapAdvice, t.mechWarning).filter(Boolean).join('\n');

      const detailsBox = el('div', {
        className: 'compact-dtp-details',
        onclick: function(e) { e.stopPropagation(); }
      }, new Array(
        combinedAdvice ? el('div', { className: 'koap-advice-banner', style: 'white-space:pre-line;', text: '⚠️ ' + combinedAdvice }) : null,
        (t.curStatus === 'Судебный' && t.mechanism === 'Протокол' && !isDone)
          ? el('div', {
              style: 'background:var(--warning-bg); color:var(--text); border:1px solid rgba(245,158,11,0.4); border-radius:10px; padding:7px 10px; font-size:11.5px; margin-bottom:8px;',
              text: '⚖️ Ч. 2 ст. 12.27 КоАП РФ: проверьте явку/надлежащее извещение лица (ст. 28.2 КоАП РФ) и передачу в суд до ' + formatDateRu(t.day90End) + ' (90-й день).'
            })
          : null,
        isDone
          ? el('div', {
              style: 'background:var(--success-bg); color:var(--text); border:1px solid rgba(16,185,129,0.35); border-radius:10px; padding:7px 10px; font-size:12px; font-weight:700; margin-bottom:8px;',
              text: '✅ Итоговое решение по ч. 2 ст. 12.27 КоАП РФ: ' + t.outcome
            })
          : null,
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
          el('div', null, new Array(
            el('div', { className: 'dtp-field-label', text: 'Инспектор' }),
            el('div', { className: 'dtp-field-val', text: inspectorName })
          )),
          el('div', null, new Array(
            el('div', { className: 'dtp-field-label', text: 'Механизм ДТП' }),
            el('div', { className: 'dtp-field-val', text: t.mechanism })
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

    const cardCls = 'card compact-dtp-card' + getDtpStatusCardClass(t);
    container.appendChild(el('div', { className: cardCls }, cardChildren));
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
  if (chipKuspOver) chipKuspOver.textContent = '⚠ Просрочен срок (' + overdueKuspCount + ')';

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

  const visibleSlice = filtered.slice(0, state.kuspPageSize);

  visibleSlice.forEach(function(k) {
    const inspectorName = getUserDisplayName(k.assignee_id);
    const linkInfo = getKuspLinkedState(k);
    const dl = linkInfo.deadlineInfo;
    const isDone = linkInfo.effectiveStage !== 'На рассмотрении';
    const allowedToEdit = canEditRecord(k.assignee_id);

    let linkTag = null;
    if (linkInfo.linkedDtp) {
      linkTag = el('span', {
        className: 'koap-badge success',
        style: 'cursor:pointer;',
        text: '🔗 Объединено с ДТП № ' + linkInfo.linkedDtp.dtpNum + ' (открыть ↗)',
        onclick: function() {
          switchDeptSubtab('dtp');
          state.expandedAllDtp[linkInfo.linkedDtp.task_id] = true;
          renderTasks();
        }
      });
    } else if (linkInfo.linkedOtkaz) {
      linkTag = el('span', { className: 'koap-badge success', text: '🔗 Связано с Отказником № ' + linkInfo.linkedOtkaz.otkazNum });
    }

    const cardCls = 'card' + (dl.overdue ? ' urgent-blink' : (dl.nearDeadline ? ' urgent-border' : ''));
    container.appendChild(el('div', { className: cardCls }, new Array(
      el('div', { className: 'post-header', style: 'margin-bottom:6px;' }, new Array(
        el('div', null, new Array(
          el('div', { className: 'compact-place-title', text: '📋 КУСП № ' + k.kuspNum + ' от ' + formatDateRu(k.kuspDate) }),
          el('div', { className: 'compact-sub-meta', text: 'Исполнитель: ' + inspectorName + ' • Срок ' + dl.daysLimit + ' сут. до ' + formatDateRu(dl.deadlineStr) })
        )),
        el('div', { className: 'row', style: 'gap:6px;' }, new Array(
          el('span', {
            className: 'koap-badge' + (dl.overdue ? ' exceeded' : (isDone ? ' success' : '')),
            text: linkInfo.effectiveStage
          }),
          allowedToEdit ? el('button', { className: 'icon-btn', text: '✎', onclick: function() { openKuspModal(k.task_id); } }) : null
        ))
      )),
      dl.overdue ? el('div', { className: 'koap-advice-banner', text: '⚠️ ' + dl.reason }) : null,
      linkTag ? el('div', { style: 'margin-bottom:6px;' }, new Array(linkTag)) : null,
      k.cleanDesc ? el('div', { className: 'meta', text: k.cleanDesc }) : null,
      buildTimelinePill(dl.progressPct, dl.overdue, isDone)
    )));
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

  if (!canEditRecord(parsed.assignee_id)) {
    alert('У вас нет прав на редактирование чужой карточки.');
    renderTasks();
    renderMyCabinet();
    return;
  }

  let nextOutcome = parsed.outcome || 'Протокол в суд';
  if (fieldName === 'trueStatus' && newValue === 'Окончено' && parsed.curStatus === 'Глухарь') {
    nextOutcome = 'Прекращено п.6 ч.1 ст.24.5';
  }

  const metaObj = {
    dtpNum: parsed.dtpNum,
    place: parsed.place,
    dtpDate: parsed.dtpDate,
    initDate: parsed.initDate,
    trueStatus: fieldName === 'trueStatus' ? newValue : parsed.trueStatus,
    curStatus: fieldName === 'curStatus' ? newValue : parsed.curStatus,
    mechanism: fieldName === 'mechanism' ? newValue : parsed.mechanism,
    outcome: nextOutcome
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
  }, function() {
    if (fieldName === 'mechanism' && newValue === 'Отказ') {
      const normNum = String(parsed.dtpNum || '').toLowerCase().replace(/\s+/g, '');
      const hasOtkaz = getAllOtkaz().some(function(o) {
        return String(o.otkazNum || '').toLowerCase().replace(/\s+/g, '') === normNum;
      });
      if (!hasOtkaz && confirm('По механизму ДТП № ' + parsed.dtpNum + ' выбран «Отказ» (ч. 5 ст. 28.1 КоАП РФ).\n\nВнести определение в раздел «Отказники» для контроля 10 сут. до меры № 60 в ФИС?')) {
        openOtkazModalWithPrefill({
          otkazNum: parsed.dtpNum,
          issueDate: getTodayLocalStr(),
          note: 'Отказной материал по механизму ДТП № ' + parsed.dtpNum + ' от ' + formatDateRu(parsed.dtpDate) + ' (' + parsed.place + ')'
        });
      }
    }
  }, function() {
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

  const extraObj = {
    full_name: newName,
    phone: newPhone,
    avatar: tempAvatarDataUrl,
    about: newAbout
  };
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

function toggleMyDtpExpand(taskId) {
  triggerHaptic(8);
  state.expandedMyDtp[taskId] = !state.expandedMyDtp[taskId];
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
  const myOtkaz = getAllOtkaz().filter(function(o) { return String(o.assignee_id) === String(state.vkId); });
  const myOrders = getAllOrders().filter(function(ord) { return String(ord.assignee_id) === String(state.vkId); });

  const nearDeadlines = new Array();
  allMyDtp.forEach(function(t) {
    if (t.trueStatus === 'Окончено') return;
    if (t.mechUrgent) nearDeadlines.push('ДТП № ' + t.dtpNum + ': истекают/истекли 60 дн. по механизму (Протокол)!');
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
    if (dl.overdue) nearDeadlines.push('Просрочен КУСП № ' + k.kuspNum + ' (срок ' + dl.daysLimit + ' сут. истёк ' + formatDateRu(dl.deadlineStr) + ')');
    else if (dl.deadlineStr === todayStr) nearDeadlines.push('Сегодня истекают ' + dl.daysLimit + '-е сутки по КУСП № ' + k.kuspNum);
    else if (dl.deadlineStr === tomorrowStr) nearDeadlines.push('Завтра истекают ' + dl.daysLimit + '-е сутки по КУСП № ' + k.kuspNum);
  });

  myOtkaz.forEach(function(o) {
    if (o.forceDate && todayStr >= o.forceDate) nearDeadlines.push('Отказник № ' + o.otkazNum + ' вступил в силу — внесите меру № 60 в ФИС!');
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
      el('div', { className: 'meta', style: 'font-size:11.5px; margin-top:2px;', text: 'ДТП: ' + allMyDtp.length + ' • КУСП: ' + allMyKusp.length + ' • Отказников: ' + myOtkaz.length }),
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
  const filterEl = document.getElementById('my-dtp-status-filter');
  const statusFilter = filterEl ? filterEl.value : 'active_only';

  const visibleMyDtp = allMyDtp.filter(function(t) {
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
      const isExpanded = !!state.expandedMyDtp[t.task_id];
      const isOverdue = (t.koapExceeded || t.mechUrgent) && t.trueStatus !== 'Окончено';
      const isDone = t.trueStatus === 'Окончено';
      const links = getLinkedRecordsForDtp(t);
      const hasLinks = !!(links.linkedKusp || links.linkedOtkaz);

      const headerRow = el('div', {
        className: 'compact-dtp-header',
        onclick: function() { toggleMyDtpExpand(t.task_id); }
      }, new Array(
        el('div', { style: 'min-width:0; flex:1;' }, new Array(
          el('div', { className: 'compact-place-title', text: '📍 ' + t.place }),
          el('div', { className: 'compact-sub-meta', text: 'ДТП № ' + t.dtpNum + ' • ' + formatDateRu(t.dtpDate) + (hasLinks ? ' • 🔗 Единое дело' : '') })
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
        const trueSel = el('select', {
          style: 'margin-bottom:0; padding:7px 8px; font-weight:700;',
          onchange: function() { updateDtpQuickField(t.task_id, 'trueStatus', this.value); }
        }, new Array('Возбуждено', 'Продлено', 'Окончено').map(function(v) {
          const opt = el('option', { value: v, text: v });
          if (t.trueStatus === v) opt.selected = true;
          return opt;
        }));

        const curSel = el('select', {
          style: 'margin-bottom:0; padding:7px 8px; font-weight:600;',
          onchange: function() { updateDtpQuickField(t.task_id, 'curStatus', this.value); }
        }, new Array('Не назначено', 'Судебный', 'Глухарь').map(function(v) {
          const opt = el('option', { value: v, text: v });
          if (t.curStatus === v) opt.selected = true;
          return opt;
        }));

        const mechSel = el('select', {
          style: 'margin-bottom:0; padding:7px 8px; font-weight:600;',
          onchange: function() { updateDtpQuickField(t.task_id, 'mechanism', this.value); }
        }, new Array('Отказ', 'Протокол').map(function(v) {
          const opt = el('option', { value: v, text: v });
          if (t.mechanism === v) opt.selected = true;
          return opt;
        }));

        const combinedAdvice = new Array(t.koapAdvice, t.mechWarning).filter(Boolean).join('\n');

        const detailsBox = el('div', {
          className: 'compact-dtp-details',
          onclick: function(e) { e.stopPropagation(); }
        }, new Array(
          combinedAdvice ? el('div', { className: 'koap-advice-banner', style: 'white-space:pre-line;', text: '⚠️ ' + combinedAdvice }) : null,
          (t.curStatus === 'Судебный' && t.mechanism === 'Протокол' && !isDone)
            ? el('div', {
                style: 'background:var(--warning-bg); color:var(--text); border:1px solid rgba(245,158,11,0.4); border-radius:10px; padding:7px 10px; font-size:11.5px; margin-bottom:8px;',
                text: '⚖️ Ч. 2 ст. 12.27 КоАП РФ: проверьте явку/надлежащее извещение лица (ст. 28.2 КоАП РФ) и передачу в суд до ' + formatDateRu(t.day90End) + ' (90-й день).'
              })
            : null,
          isDone
            ? el('div', {
                style: 'background:var(--success-bg); color:var(--text); border:1px solid rgba(16,185,129,0.35); border-radius:10px; padding:7px 10px; font-size:12px; font-weight:700; margin-bottom:8px;',
                text: '✅ Итоговое решение по ч. 2 ст. 12.27 КоАП РФ: ' + t.outcome
              })
            : null,
          buildLinkedCaseBlock(t),
          el('div', {
            className: 'meta',
            style: 'font-size:11.5px; margin-bottom:8px;',
            text: '📅 Ст. 28.7 и 4.5 КоАП РФ: 1 мес. до ' + formatDateRu(t.oneMonthEnd) + ' • 60 дн. (мех.): ' + formatDateRu(t.day60End) + ' • 90 дн. (ч. 2 ст. 12.27): ' + formatDateRu(t.day90End)
          }),
          el('div', { className: 'stages-compare-box' }, new Array(
            el('div', { className: 'stage-col' + (t.koapExceeded && !isDone ? ' mismatch' : '') }, new Array(
              el('div', { className: 'dtp-field-label', text: 'Этап производства' }),
              trueSel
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
            el('div', null, new Array(el('div', { className: 'dtp-field-label', text: '№ ДТП' }), el('div', { className: 'dtp-field-val', text: t.dtpNum }))),
            el('div', null, new Array(el('div', { className: 'dtp-field-label', text: 'Дата ДТП' }), el('div', { className: 'dtp-field-val', text: formatDateRu(t.dtpDate) }))),
            el('div', { style: 'grid-column: span 2;' }, new Array(el('div', { className: 'dtp-field-label', text: 'Возбуждено' }), el('div', { className: 'dtp-field-val', text: formatDateRu(t.initDate) })))
          )),
          t.cleanDesc ? el('p', { style: 'font-size:13.5px; margin:6px 0 10px 0; white-space:pre-line;', text: t.cleanDesc }) : null,
          el('div', { className: 'row', style: 'gap:8px; margin-bottom:8px;' }, new Array(
            el('div', { style: 'flex:1;' }, new Array(el('label', { text: 'Текущий статус' }), curSel)),
            el('div', { style: 'flex:1;' }, new Array(el('label', { text: 'Механизм ДТП' }), mechSel))
          )),
          el('div', { className: 'row', style: 'justify-content:flex-end;' }, new Array(
            el('button', { className: 'small secondary', text: '✎ Редактировать', onclick: function() { openEditModal(t.task_id); } })
          ))
        ));
        cardChildren.push(detailsBox);
      }

      const cardCls = 'card compact-dtp-card swipe-dtp-item' + getDtpStatusCardClass(t);
      const cardEl = el('div', { className: cardCls }, cardChildren);
      attachCardSwipeActions(cardEl, t);
      dtpContainer.appendChild(cardEl);
    });
  }

  /* 2. Мои КУСПы */
  const kuspFilterEl = document.getElementById('my-kusp-status-filter');
  const kuspFilter = kuspFilterEl ? kuspFilterEl.value : 'active_only';
  const activeKuspCount = allMyKusp.filter(function(k) { return getKuspLinkedState(k).effectiveStage === 'На рассмотрении'; }).length;
  document.getElementById('kusp-badge-count').textContent = activeKuspCount > 0 ? '(' + activeKuspCount + ')' : '';

  const visibleMyKusp = allMyKusp.filter(function(k) {
    const eff = getKuspLinkedState(k).effectiveStage;
    if (kuspFilter === 'active_only') return eff === 'На рассмотрении';
    if (kuspFilter === 'all') return true;
    return eff === kuspFilter;
  });

  const kuspContainer = clearBox('my-kusp-list');
  if (!visibleMyKusp.length) {
    kuspContainer.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:24px;', text: 'Материалов КУСП по выбранному фильтру нет' }));
  } else {
    visibleMyKusp.forEach(function(k) {
      const linkInfo = getKuspLinkedState(k);
      const dl = linkInfo.deadlineInfo;
      const isDone = linkInfo.effectiveStage !== 'На рассмотрении';
      const cardCls = 'card' + (dl.overdue ? ' urgent-blink' : (dl.nearDeadline ? ' urgent-border' : ''));

      let linkBadge = null;
      if (linkInfo.linkedDtp) {
        linkBadge = el('span', { className: 'koap-badge success', text: '🔗 Объединено с ДТП № ' + linkInfo.linkedDtp.dtpNum });
      } else if (linkInfo.linkedOtkaz) {
        linkBadge = el('span', { className: 'koap-badge success', text: '🔗 Отказник № ' + linkInfo.linkedOtkaz.otkazNum });
      }

      kuspContainer.appendChild(el('div', { className: cardCls }, new Array(
        el('div', { className: 'post-header', style: 'margin-bottom:6px;' }, new Array(
          el('div', null, new Array(
            el('div', { className: 'compact-place-title', text: '📋 КУСП № ' + k.kuspNum + ' от ' + formatDateRu(k.kuspDate) }),
            el('div', { className: 'compact-sub-meta', text: 'Срок ' + dl.daysLimit + ' сут. до ' + formatDateRu(dl.deadlineStr) + ' • ' + dl.reason })
          )),
          el('div', { className: 'row', style: 'gap:6px;' }, new Array(
            el('span', {
              className: 'koap-badge' + (dl.overdue ? ' exceeded' : (isDone ? ' success' : '')),
              text: linkInfo.effectiveStage
            }),
            el('button', { className: 'icon-btn', text: '✎', onclick: function() { openKuspModal(k.task_id); } })
          ))
        )),
        dl.overdue ? el('div', { className: 'koap-advice-banner', text: '⚠️ ' + dl.reason }) : null,
        linkBadge ? el('div', { style: 'margin-bottom:6px;' }, new Array(linkBadge)) : null,
        k.cleanDesc ? el('div', { className: 'meta', text: k.cleanDesc }) : null,
        buildTimelinePill(dl.progressPct, dl.overdue, isDone)
      )));
    });
  }

  /* 3. Отказники */
  const activeOtkazCount = myOtkaz.filter(function(o) { return o.forceDate && todayStr >= o.forceDate; }).length;
  document.getElementById('otkaz-badge-count').textContent = activeOtkazCount > 0 ? '(' + activeOtkazCount + ')' : '';

  const otkazContainer = clearBox('my-otkaz-list');
  if (!myOtkaz.length) {
    otkazContainer.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:24px;', text: 'Раздел «Отказники» пуст' }));
  } else {
    myOtkaz.forEach(function(o) {
      const inForce = o.forceDate && todayStr >= o.forceDate;
      otkazContainer.appendChild(el('div', { className: 'card' + (inForce ? ' urgent-blink' : '') }, new Array(
        el('div', { className: 'post-header', style: 'margin-bottom:6px;' }, new Array(
          el('div', null, new Array(
            el('div', { className: 'card-title', text: 'Определение № ' + o.otkazNum }),
            el('div', {
              className: 'meta',
              style: inForce ? 'color:var(--danger); font-weight:700;' : '',
              text: inForce ? '🚨 Вступило в силу! Рекомендуется внести меру № 60 в ФИС' : 'Ожидает вступления в силу'
            })
          )),
          el('button', { className: 'icon-btn', title: 'Редактировать', text: '✎', onclick: function() { openOtkazModal(o.task_id); } })
        )),
        el('div', { className: 'dtp-grid' }, new Array(
          el('div', null, new Array(el('div', { className: 'dtp-field-label', text: 'Вынесено / Вручено' }), el('div', { className: 'dtp-field-val', text: formatDateRu(o.issueDate) + (o.handDate ? ' / ' + formatDateRu(o.handDate) : '') }))),
          el('div', null, new Array(
            el('div', { className: 'dtp-field-label', text: 'Вступление в силу' }),
            el('div', { className: 'dtp-field-val', style: inForce ? 'color:var(--danger);' : '', text: formatDateRu(o.forceDate) })
          ))
        )),
        o.cleanDesc ? el('div', { className: 'meta', text: o.cleanDesc }) : null
      )));
    });
  }

  /* 4. Поручения */
  document.getElementById('orders-badge-count').textContent = activeOrders.length > 0 ? '(' + activeOrders.length + ')' : '';
  const ordersContainer = clearBox('my-orders-list');

  if (!myOrders.length) {
    ordersContainer.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:24px;', text: 'Поручений нет' }));
  } else {
    myOrders.slice().reverse().forEach(function(ord) {
      const checkRes = verifyOrderExecution(ord);
      const typeTitle = ord.orderType === 'add_dtp'
        ? ('Внести расписанное ДТП № ' + ord.orderNum + ' от ' + formatDateRu(ord.orderDate))
        : (ord.orderType === 'close_kusp'
          ? ('Закрыть КУСП № ' + ord.orderNum + ' от ' + formatDateRu(ord.orderDate))
          : 'Поручение');

      ordersContainer.appendChild(el('div', { className: 'card' + (!ord.completedByUser ? ' urgent-border' : '') }, new Array(
        el('div', { className: 'post-header', style: 'margin-bottom:6px;' }, new Array(
          el('div', null, new Array(
            el('div', { className: 'card-title', text: '📌 ' + typeTitle }),
            el('div', { className: 'meta', text: 'Выдал: ' + getUserDisplayName(ord.issuerId) })
          )),
          el('span', {
            className: 'koap-badge' + (ord.completedByUser ? ' success' : ' exceeded'),
            text: ord.completedByUser ? 'Выполнено' : 'В работе'
          })
        )),
        ord.cleanDesc ? el('p', { style: 'font-size:13.5px; margin:6px 0 10px 0;', text: ord.cleanDesc }) : null,
        el('div', {
          style: 'font-size:12.5px; padding:8px 10px; border-radius:10px; margin-bottom:10px; background:var(--input-bg);',
          text: checkRes.text
        }),
        !ord.completedByUser
          ? el('button', {
            style: 'width:100%;',
            text: '✅ Отметить выполненным',
            onclick: function() { completeOrderByUser(ord.task_id); }
          })
          : el('div', { className: 'meta', style: 'font-size:12px;', text: 'Отметка о выполнении отправлена старшему инспектору.' })
      )));
    });
  }
}

function completeOrderByUser(taskId) {
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
  if (!raw) return;
  const ord = parseRecord(raw);

  const checkRes = verifyOrderExecution(ord);
  if ((ord.orderType === 'add_dtp' || ord.orderType === 'close_kusp') && !checkRes.verified) {
    if (!confirm(checkRes.text + '\n\nВсё равно отправить отметку о выполнении старшему инспектору?')) {
      return;
    }
  }

  const nowStr = formatDateRu(getTodayLocalStr());
  const metaObj = {
    recordType: 'order',
    orderType: ord.orderType,
    orderNum: ord.orderNum,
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
    hint.textContent = '🔗 После сохранения система свяжет КУСП с карточкой ДТП или предложит создать её.';
  } else if (stage === 'Вынесен отказ') {
    hint.textContent = '🔗 Материал связывается с разделом «Отказники» (ч. 5 ст. 28.1 КоАП РФ). После сохранения можно внести определение.';
  } else {
    hint.textContent = '⏳ Срок рассмотрения КУСП (' + termDays + ' сут. по ст. 28.1 КоАП РФ) истекает: ' + dlStr + '.';
  }
}

function openKuspModal(kuspId) {
  document.getElementById('k-id').value = kuspId || '';
  if (kuspId) {
    const raw = state.tasks.find(function(item) { return String(item.task_id) === String(kuspId); });
    const k = parseRecord(raw);
    if (!canEditRecord(k.assignee_id)) {
      alert('Инспектор может редактировать только свои материалы КУСП.');
      return;
    }
    document.getElementById('modal-kusp-title').textContent = 'Редактировать КУСП № ' + k.kuspNum;
    document.getElementById('k-num').value = k.kuspNum;
    document.getElementById('k-date').value = k.kuspDate;
    document.getElementById('k-term-days').value = String(k.kuspTermDays || 10);
    document.getElementById('k-assignee').value = k.assignee_id;
    document.getElementById('k-assignee').disabled = !isSeniorInspector();
    document.getElementById('k-stage').value = k.kuspStage;
    document.getElementById('k-note').value = k.cleanDesc || '';
    document.getElementById('k-delete-btn').classList.remove('hidden');
  } else {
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
  renderSmartAssigneeHint('k-smart-assignee-hint', 'k-assignee');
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
  let kuspStage = document.getElementById('k-stage').value;
  const note = document.getElementById('k-note').value.trim();

  if (id) {
    const raw = state.tasks.find(function(item) { return String(item.task_id) === String(id); });
    if (raw && !canEditRecord(raw.assignee_id)) {
      alert('Нет прав на редактирование чужого КУСП.');
      return;
    }
  }

  const normNum = kuspNum.toLowerCase().replace(/\s+/g, '');
  const existingDtp = getAllDtp().find(function(d) {
    return String(d.dtpNum || '').toLowerCase().replace(/\s+/g, '') === normNum && d.dtpDate === kuspDate;
  });
  const existingOtkaz = getAllOtkaz().find(function(o) {
    return String(o.otkazNum || '').toLowerCase().replace(/\s+/g, '') === normNum;
  });

  if (kuspStage === 'На рассмотрении') {
    if (existingDtp) kuspStage = 'Дело возбуждено';
    else if (existingOtkaz) kuspStage = 'Вынесен отказ';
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
    if (kuspStage === 'Дело возбуждено' && !existingDtp) {
      if (confirm('По КУСП № ' + kuspNum + ' от ' + formatDateRu(kuspDate) + ' возбуждено дело.\n\nСоздать объединённую карточку ДТП сейчас?')) {
        openCreateModalWithPrefill({
          dtpNum: kuspNum,
          dtpDate: kuspDate,
          initDate: getTodayLocalStr(),
          assigneeId: assigneeId,
          place: note,
          desc: 'Возбуждено по материалу КУСП № ' + kuspNum + ' от ' + formatDateRu(kuspDate)
        });
      }
    } else if (kuspStage === 'Вынесен отказ' && !existingOtkaz) {
      if (confirm('По КУСП № ' + kuspNum + ' вынесен отказ.\n\nВнести материал в раздел «Отказники» сейчас?')) {
        openOtkazModalWithPrefill({
          otkazNum: kuspNum,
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
  if (raw && !canEditRecord(raw.assignee_id)) {
    alert('Нет прав на удаление чужого КУСП.');
    return;
  }
  if (!confirm('Удалить запись КУСП?')) return;
  closeKuspModal();
  postAPI({ action: 'delete_task', task_id: id });
}

function openOtkazModal(otkazId) {
  document.getElementById('o-id').value = otkazId || '';
  if (otkazId) {
    const raw = state.tasks.find(function(item) { return String(item.task_id) === String(otkazId); });
    const o = parseRecord(raw);
    if (!canEditRecord(o.assignee_id)) {
      alert('Инспектор может редактировать только свои отказники.');
      return;
    }
    document.getElementById('o-num').value = o.otkazNum;
    document.getElementById('o-issue-date').value = o.issueDate;
    document.getElementById('o-hand-date').value = o.handDate || '';
    document.getElementById('o-force-date').value = o.forceDate;
    document.getElementById('o-note').value = o.cleanDesc || '';
    document.getElementById('o-delete-btn').classList.remove('hidden');
  } else {
    document.getElementById('o-num').value = '';
    document.getElementById('o-issue-date').value = getTodayLocalStr();
    document.getElementById('o-hand-date').value = '';
    autoFillOtkazForceDate();
    document.getElementById('o-note').value = '';
    document.getElementById('o-delete-btn').classList.add('hidden');
  }
  document.getElementById('otkaz-modal').classList.remove('hidden');
}

function openOtkazModalWithPrefill(prefill) {
  openOtkazModal('');
  if (prefill.otkazNum) document.getElementById('o-num').value = prefill.otkazNum;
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
  const otkazNum = document.getElementById('o-num').value.trim();
  const issueDate = document.getElementById('o-issue-date').value;
  const handDate = document.getElementById('o-hand-date').value;
  const forceDate = document.getElementById('o-force-date').value;
  const note = document.getElementById('o-note').value.trim();

  let assigneeId = state.vkId;
  if (id) {
    const raw = state.tasks.find(function(item) { return String(item.task_id) === String(id); });
    if (raw) {
      if (!canEditRecord(raw.assignee_id)) {
        alert('Нет прав на редактирование чужого отказника.');
        return;
      }
      assigneeId = raw.assignee_id;
    }
  }

  const metaObj = {
    recordType: 'otkaz',
    otkazNum: otkazNum,
    issueDate: issueDate,
    handDate: handDate,
    forceDate: forceDate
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
  if (id) postAPI({ action: 'update_task', task_id: id, status: 'Отказник', data: payloadData });
  else postAPI({ action: 'add_task', status: 'Отказник', data: payloadData });
}

function deleteCurrentOtkaz() {
  const id = document.getElementById('o-id').value;
  if (!id) return;
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(id); });
  if (raw && !canEditRecord(raw.assignee_id)) {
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
    renderSmartAssigneeHint('ord-smart-assignee-hint', 'ord-assignee');
  }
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
    '🚗 ДТП в производстве: ' + activeDtp.length + ' (требуют контроля сроков: ' + overdueDtp.length + ')',
    '📋 КУСП на рассмотрении: ' + kusps.length + ' (просрочено: ' + overdueKusp.length + ')',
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
  if (!isSeniorInspector()) return;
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
    return o.forceDate && todayStr >= o.forceDate;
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
      itemsList.push(el('div', {
        className: 'notif-item urgent',
        style: 'margin-bottom:6px; border-left-color: var(--warning);',
        onclick: function() { openOtkazModal(o.task_id); }
      }, new Array(
        el('div', { className: 'row', style: 'justify-content:space-between; gap:6px;' }, new Array(
          el('div', { style: 'font-weight:700; font-size:14px;', text: '📄 Отказник № ' + o.otkazNum }),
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
  const sep = isIOS ? '&' : '?';
  window.location.href = 'sms:' + encodeURIComponent(phone) + sep + 'body=' + encodeURIComponent(smsText);
}

function onOrderTypeChange() {
  const type = document.getElementById('ord-type').value;
  const numDateWrap = document.getElementById('ord-num-date-wrap');
  const numLabel = document.getElementById('ord-num-label');
  const dateLabel = document.getElementById('ord-date-label');
  const textLabel = document.getElementById('ord-text-label');

  if (type === 'add_dtp') {
    numDateWrap.classList.remove('hidden');
    numLabel.textContent = 'Номер ДТП *';
    dateLabel.textContent = 'Дата ДТП *';
    textLabel.textContent = 'Примечание (необязательно)';
  } else if (type === 'close_kusp') {
    numDateWrap.classList.remove('hidden');
    numLabel.textContent = 'Номер КУСП *';
    dateLabel.textContent = 'Дата КУСП *';
    textLabel.textContent = 'Примечание (необязательно)';
  } else {
    numDateWrap.classList.add('hidden');
    textLabel.textContent = 'Текст поручения *';
  }
}

function submitOrder(e) {
  e.preventDefault();
  if (!isSeniorInspector()) return;
  const assigneeId = document.getElementById('ord-assignee').value;
  const orderType = document.getElementById('ord-type').value;
  const orderNum = document.getElementById('ord-num').value.trim();
  const orderDate = document.getElementById('ord-date').value;
  const orderText = document.getElementById('ord-text').value.trim();

  if ((orderType === 'add_dtp' || orderType === 'close_kusp') && (!orderNum || !orderDate)) {
    alert('Укажите номер и дату материала.');
    return;
  }
  if (orderType === 'custom_order' && !orderText) {
    alert('Введите текст поручения.');
    return;
  }

  const titleMap = {
    add_dtp: 'Внести ДТП № ' + orderNum,
    close_kusp: 'Закрыть КУСП № ' + orderNum,
    custom_order: 'Поручение'
  };

  const metaObj = {
    recordType: 'order',
    orderType: orderType,
    orderNum: orderNum,
    orderDate: orderDate || getTodayLocalStr(),
    issuerId: state.vkId,
    completedByUser: false,
    completedAt: ''
  };
  const fullDesc = (orderText + '\n|||DTP_META:' + JSON.stringify(metaObj)).trim();

  document.getElementById('ord-num').value = '';
  document.getElementById('ord-text').value = '';

  postAPI({
    action: 'add_task',
    status: 'Поручено',
    data: {
      title: titleMap[orderType],
      assignee_id: assigneeId,
      priority: 'high',
      deadline: orderDate || getTodayLocalStr(),
      project: '__ORDER__',
      link: '',
      description: fullDesc
    }
  });
}
function renderManageOrders() {
  const list = clearBox('manage-orders-list');
  const orders = getAllOrders();
  if (!orders.length) {
    list.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:24px;', text: 'Выданных поручений пока нет' }));
    return;
  }

  orders.slice().reverse().forEach(function(ord) {
    const checkRes = verifyOrderExecution(ord);
    const typeTitle = ord.orderType === 'add_dtp'
      ? ('Внести ДТП № ' + ord.orderNum + ' от ' + formatDateRu(ord.orderDate))
      : (ord.orderType === 'close_kusp'
        ? ('Закрыть КУСП № ' + ord.orderNum + ' от ' + formatDateRu(ord.orderDate))
        : 'Текстовое поручение');

    list.appendChild(el('div', { className: 'card' + (ord.completedByUser && !checkRes.verified ? ' urgent-border' : '') }, new Array(
      el('div', { className: 'post-header', style: 'margin-bottom:6px;' }, new Array(
        el('div', null, new Array(
          el('div', { className: 'card-title', text: '📌 ' + typeTitle }),
          el('div', { className: 'meta', text: 'Исполнитель: ' + getUserDisplayName(ord.assignee_id) })
        )),
        el('div', { className: 'row', style: 'gap:6px;' }, new Array(
          el('span', {
            className: 'koap-badge' + (ord.completedByUser ? (checkRes.verified ? ' success' : ' exceeded') : ''),
            text: ord.completedByUser ? 'Отмечено выполненным' : 'Ожидает'
          }),
          el('button', {
            className: 'icon-btn',
            title: 'Удалить поручение',
            text: '✕',
            onclick: function() { if (confirm('Удалить поручение?')) postAPI({ action: 'delete_task', task_id: ord.task_id }); }
          })
        ))
      )),
      ord.cleanDesc ? el('div', { style: 'font-size:13px; margin-bottom:6px;', text: ord.cleanDesc }) : null,
      el('div', {
        style: 'font-size:12.5px; padding:8px 10px; border-radius:10px; background:var(--input-bg); font-weight:600;',
        text: checkRes.text
      })
    )));
  });
}

function renderTeam() {
  if (!isSeniorInspector()) return;
  const list = clearBox('team-list');

  state.users.forEach(function(u) {
    const isSelf = String(u.vk_id) === String(state.vkId);
    const cleanName = getCleanUserName(u);
    const phone = parseUserPhone(u);

    list.appendChild(el('div', { className: 'user-item' }, new Array(
      el('div', { className: 'post-author' }, new Array(
        buildAvatarNode(u, 'post-avatar'),
        el('div', null, new Array(
          el('div', { style: 'font-weight:600; font-size:14px;', text: cleanName + (isSelf ? ' (Вы)' : '') }),
          el('div', {
            className: 'meta',
            text: 'ID: ' + u.vk_id + ' • ' + getRoleLabel(u.role) + (phone ? ' • ' + phone : '')
          })
        ))
      )),
      el('div', { className: 'row', style: 'gap:6px; flex-wrap:wrap; justify-content:flex-end;' }, new Array(
        el('button', {
          className: 'icon-btn',
          title: 'Редактировать данные сотрудника',
          text: '✎',
          onclick: function() { openEditUserModal(u.vk_id); }
        }),
        !isSelf ? el('button', {
          className: 'small danger',
          title: 'Удалить из команды',
          text: '✕',
          onclick: function() { removeUser(u.vk_id, cleanName); }
        }) : null
      ))
    )));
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

  const maxLoad = Math.max.apply(null, stats.map(function(s) { return s.effectiveLoad; }).concat(new Array(5)));
  const listBox = clearBox('workload-list');

  stats.forEach(function(s) {
    const cleanName = getCleanUserName(s.user);
    const totalPct = Math.min(100, Math.round((s.effectiveLoad / maxLoad) * 100));
    const actualPct = Math.min(100, Math.round((s.actualCount / maxLoad) * 100));
    const bonusPct = Math.max(0, totalPct - actualPct);
    const isOverloaded = s.effectiveLoad > avgLoad * 1.2 && s.effectiveLoad > 0;
    const ringColor = isOverloaded ? '#ef4444' : '#0066ff';
    const rank = getWorkloadRank(s.effectiveLoad, avgLoad);

    const metaText = 'Факт ДТП: ' + s.actualCount + (s.absentDays > 0 ? ' • Коэф. отсутствия: +' + s.bonusLoad.toFixed(1) : ' • Без пропусков');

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
  const cntOtkaz = dtps.filter(function(t) { return t.mechanism === 'Отказ'; }).length;

  const pctVozb = Math.round((cntVozb / total) * 100);
  const pctProd = Math.round((cntProd / total) * 100);
  const pctOkon = Math.max(0, 100 - pctVozb - pctProd);

  const pctProt = Math.round((cntProt / total) * 100);
  const pctOtkaz = 100 - pctProt;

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
    el('div', { className: 'card-title', style: 'margin-bottom:10px;', text: '⚖️ Категории и механизмы решений' }),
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
    el('div', { className: 'meta', style: 'font-size:12px; margin-top:6px;', text: 'Механизм: Протокол (' + cntProt + ' / ' + pctProt + '%) vs Отказ (' + cntOtkaz + ' / ' + pctOtkaz + '%)' }),
    el('div', { className: 'an-split-bar' }, new Array(
      el('div', { style: 'width:' + pctProt + '%; background:var(--accent-grad);' }),
      el('div', { style: 'width:' + pctOtkaz + '%; background:var(--purple);' })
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

function renderSchedule() {
  const fMonth = document.getElementById('filter-month').value;
  if (!fMonth) return;

  const senior = isSeniorInspector();
  const roleHint = document.getElementById('roster-role-hint');
  if (roleHint) {
    roleHint.textContent = senior
      ? 'Нажмите на ячейку в колонке «Отдел» или в колонке сотрудника, чтобы внести или очистить отметку.'
      : 'Слева — дни месяца, сверху — сотрудники. Режим просмотра.';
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
    headRow.appendChild(el('th', { title: cleanName }, new Array(
      el('div', { className: 'v-user-head' }, new Array(
        buildAvatarNode(u, 'v-user-avatar'),
        el('div', { className: 'v-user-name', text: shortName })
      ))
    )));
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
      style: senior ? 'cursor:pointer;' : 'cursor:default;',
      text: deptText,
      title: firstEv && firstEv.comment ? firstEv.comment : ''
    };
    if (senior) {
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
        style: senior ? 'cursor:pointer;' : 'cursor:default;',
        text: cellText,
        title: rec && rec.comment ? rec.comment : ''
      };
      if (senior) {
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
    const todayRow = document.getElementById('roster-today-row');
    if (todayRow && todayRow.scrollIntoView) {
      todayRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, 60);
}

function openCellScheduleModal(mode, userObj, dateStr, existingRec) {
  if (!isSeniorInspector()) return;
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
  if (!isSeniorInspector()) {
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
  if (!isSeniorInspector()) return;
  const existingId = document.getElementById('s-existing-rec-id').value;
  if (!existingId) return;
  closeSchedModal();
  postAPI({ action: 'delete_schedule', record_id: existingId });
}

function openCreateModal() {
  if (state.activeTab === 'tasks' && state.deptSubtab === 'kusp') {
    openKuspModal('');
    return;
  }
  if (state.activeTab === 'my' && state.mySubtab === 'kusp') {
    openKuspModal('');
    return;
  }
  if (state.activeTab === 'my' && state.mySubtab === 'otkaz') {
    openOtkazModal('');
    return;
  }
  openCreateModalWithPrefill({});
}

function openCreateModalWithPrefill(prefill) {
  document.getElementById('form-task').reset();
  document.getElementById('t-id').value = '';
  document.getElementById('modal-dtp-title').textContent = 'Новое ДТП (ч. 2 ст. 12.27 КоАП РФ)';
  const today = getTodayLocalStr();
  document.getElementById('t-dtp-num').value = prefill.dtpNum || '';
  document.getElementById('t-place').value = prefill.place || '';
  document.getElementById('t-dtp-date').value = prefill.dtpDate || today;
  document.getElementById('t-init-date').value = prefill.initDate || today;
  document.getElementById('t-true-status').value = 'Возбуждено';
  document.getElementById('t-outcome').value = 'Протокол в суд';
  document.getElementById('t-cur-status').value = 'Не назначено';
  document.getElementById('t-mechanism').value = 'Отказ';
  document.getElementById('t-assignee').value = prefill.assigneeId || state.vkId;
  document.getElementById('t-assignee').disabled = false;
  document.getElementById('t-desc').value = prefill.desc || '';
  renderSmartAssigneeHint('t-smart-assignee-hint', 't-assignee');
  previewKoapStatus();

  document.getElementById('t-submit-btn').textContent = 'Создать карточку ДТП';
  document.getElementById('t-delete-btn').classList.add('hidden');
  document.getElementById('modal').classList.remove('hidden');
}

function openEditModal(taskId) {
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
  if (!raw) return;
  const t = parseRecord(raw);

  if (!canEditRecord(t.assignee_id)) {
    alert('Инспектор может редактировать только свои карточки ДТП.');
    return;
  }

  document.getElementById('t-id').value = t.task_id;
  document.getElementById('modal-dtp-title').textContent = 'Редактировать ДТП № ' + t.dtpNum;
  document.getElementById('t-dtp-num').value = t.dtpNum;
  document.getElementById('t-place').value = t.place;
  document.getElementById('t-assignee').value = t.assignee_id;
  document.getElementById('t-assignee').disabled = !isSeniorInspector();
  document.getElementById('t-dtp-date').value = t.dtpDate;
  document.getElementById('t-init-date').value = t.initDate;
  document.getElementById('t-true-status').value = t.trueStatus;
  document.getElementById('t-outcome').value = t.outcome || 'Протокол в суд';
  document.getElementById('t-cur-status').value = t.curStatus;
  document.getElementById('t-mechanism').value = t.mechanism;
  document.getElementById('t-desc').value = t.cleanDesc || '';
  document.getElementById('t-smart-assignee-hint').classList.add('hidden');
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
    if (raw && !canEditRecord(raw.assignee_id)) {
      alert('У вас нет прав на редактирование этой карточки.');
      return;
    }
  }

  const dtpNum = document.getElementById('t-dtp-num').value.trim();
  const place = document.getElementById('t-place').value.trim();
  const assigneeId = document.getElementById('t-assignee').value;
  const dtpDate = document.getElementById('t-dtp-date').value;
  const initDate = document.getElementById('t-init-date').value;
  const trueStatus = document.getElementById('t-true-status').value;
  const outcome = document.getElementById('t-outcome').value;
  const curStatus = document.getElementById('t-cur-status').value;
  const mechanism = document.getElementById('t-mechanism').value;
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
    place: place,
    dtpDate: dtpDate,
    initDate: initDate,
    trueStatus: trueStatus,
    outcome: outcome,
    curStatus: curStatus,
    mechanism: mechanism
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

  const offerOtkazByMech = function() {
    if (mechanism === 'Отказ') {
      const hasOtkaz = getAllOtkaz().some(function(o) {
        return String(o.otkazNum || '').toLowerCase().replace(/\s+/g, '') === normNum;
      });
      if (!hasOtkaz && confirm('По механизму ДТП № ' + dtpNum + ' выбран «Отказ» (ч. 5 ст. 28.1 КоАП РФ).\n\nВнести определение в раздел «Отказники» для контроля 10 сут. до меры № 60 в ФИС?')) {
        openOtkazModalWithPrefill({
          otkazNum: dtpNum,
          issueDate: getTodayLocalStr(),
          note: 'Отказной материал по механизму ДТП № ' + dtpNum + ' от ' + formatDateRu(dtpDate) + ' (' + place + ')'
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
  if (raw && !canEditRecord(raw.assignee_id)) {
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
  if (!isSeniorInspector()) return;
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
    about: about
  });

  postAPI({ action: 'add_user', new_vk_id: newId, full_name: storedName, role: role });
  document.getElementById('new-user-id').value = '';
  document.getElementById('new-user-name').value = '';
  document.getElementById('new-user-phone').value = '';
  document.getElementById('new-user-about').value = '';
}

function openEditUserModal(targetVkId) {
  if (!isSeniorInspector()) return;
  const u = state.users.find(function(item) { return String(item.vk_id) === String(targetVkId); });
  if (!u) return;

  document.getElementById('eu-vk-id').value = u.vk_id;
  document.getElementById('eu-id-label').textContent = 'Персональный ID: ' + u.vk_id;
  document.getElementById('eu-name').value = getCleanUserName(u);
  document.getElementById('eu-phone').value = parseUserPhone(u);
  document.getElementById('eu-about').value = getUserAboutText(u);
  document.getElementById('eu-role').value = u.role || 'worker';
  document.getElementById('eu-role').disabled = String(u.vk_id) === String(state.vkId);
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

  const targetUser = state.users.find(function(u) { return String(u.vk_id) === String(targetId); });
  const prevRole = targetUser ? targetUser.role : 'worker';

  const existingExtra = getUserProfileExtra(targetId);
  const updatedExtra = Object.assign({}, existingExtra, {
    full_name: newName,
    phone: newPhone,
    about: newAbout
  });
  saveUserProfileExtra(targetId, updatedExtra);

  const storedName = newPhone ? (newName + ' (' + newPhone + ')') : newName;
  closeEditUserModal();

  if (newRole !== prevRole && String(targetId) !== String(state.vkId)) {
    postAPI({
      action: 'manage_user',
      sub_action: 'role',
      target_vk_id: targetId,
      new_role: newRole,
      full_name: storedName
    });
  } else {
    state.users = state.users.map(function(u) {
      if (String(u.vk_id) === String(targetId)) {
        return Object.assign({}, u, updatedExtra);
      }
      return u;
    });
    saveCacheSnapshot();
    renderActiveAndGlobalViews();
    triggerHaptic(20);
  }
}

function toggleRole(targetId, currentRole) {
  if (!isSeniorInspector()) {
    alert('Изменять роль сотрудника может только старший инспектор.');
    return;
  }
  const newRole = currentRole === 'admin' ? 'worker' : 'admin';
  postAPI({ action: 'manage_user', sub_action: 'role', target_vk_id: targetId, new_role: newRole });
}

function removeUser(targetId, name) {
  if (!isSeniorInspector()) return;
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

  const hideAdd = (tabId === 'schedule' || tabId === 'manage' || tabId === 'workload');
  const topAddBtn = document.getElementById('btn-open-modal');
  const fabAddBtn = document.getElementById('fab-add-btn');
  if (topAddBtn && state.currentUser) {
    topAddBtn.classList.toggle('hidden', hideAdd);
  }
  if (fabAddBtn && state.currentUser) {
    fabAddBtn.classList.toggle('hidden', hideAdd);
  }

  renderActiveAndGlobalViews();
}

function showLoader(show) {
  document.getElementById('loader').classList.toggle('hidden', !show);
}

init();
