const API_URL = 'https://script.google.com/macros/s/AKfycbxdJIrt1lVXns79bqxtSlOgQVHmcwHoNKTA-xyzMlwlWck6jTULFJOyVqi878cHCGdkmg/exec';

let state = {
  vkId: null,
  currentUser: null,
  users: new Array(),
  tasks: new Array(),
  schedule: new Array(),
  notifications: new Array(),
  quickFilter: 'all',
  activeTab: 'tasks',
  mySubtab: 'dtp',
  expandedAllDtp: {},
  expandedMyDtp: {},
  selectedCalDate: null
};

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

function formatDateRu(dateStr) {
  if (!dateStr) return '—';
  const clean = String(dateStr).slice(0, 10);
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
  const mmdd = dateStr.slice(5, 10);
  const fixedHolidays = new Array(
    '01-01', '01-02', '01-03', '01-04', '01-05', '01-06', '01-07', '01-08',
    '02-23', '03-08', '05-01', '05-09', '06-12', '11-04'
  );
  if (fixedHolidays.indexOf(mmdd) !== -1) return true;
  const d = new Date(dateStr + 'T00:00:00');
  const day = d.getDay();
  return day === 0 || day === 6;
}

function calculateKoapStatus(dtpDateStr, initDateStr, trueStatus) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);

  const dtpDate = dtpDateStr ? new Date(String(dtpDateStr).slice(0, 10) + 'T00:00:00') : null;
  const initDate = initDateStr ? new Date(String(initDateStr).slice(0, 10) + 'T00:00:00') : null;

  let daysSinceDtp = 0;
  if (dtpDate && !isNaN(dtpDate)) {
    daysSinceDtp = Math.floor((now - dtpDate) / (1000 * 60 * 60 * 24));
  }

  let exceedsOneMonth = false;
  if (initDate && !isNaN(initDate)) {
    const plusOneMonth = new Date(initDate);
    plusOneMonth.setMonth(plusOneMonth.getMonth() + 1);
    if (now > plusOneMonth) exceedsOneMonth = true;
  }

  if (daysSinceDtp > 91) {
    return { status: 'Окончено', exceeded: true, reason: 'Свыше 91 дня (' + daysSinceDtp + ' дн.)' };
  }
  if (trueStatus === 'Окончено') {
    return { status: 'Окончено', exceeded: false, reason: 'Окончено по решению' };
  }
  if (trueStatus === 'Продлено') {
    return {
      status: 'Продлено',
      exceeded: exceedsOneMonth,
      reason: exceedsOneMonth ? 'Продлено (более 1 мес.)' : 'Продлено в срок'
    };
  }
  return {
    status: 'Возбуждено',
    exceeded: exceedsOneMonth,
    reason: exceedsOneMonth ? 'Превышен 1 месяц!' : 'В пределах 1 месяца'
  };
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

  if (meta.recordType === 'otkaz' || String(t.project) === '__OTKAZ__') {
    return Object.assign({}, t, {
      isOtkaz: true,
      otkazNum: meta.otkazNum || t.title || '',
      issueDate: meta.issueDate || '',
      forceDate: meta.forceDate || (t.deadline ? String(t.deadline).slice(0, 10) : ''),
      cleanDesc: cleanDesc
    });
  }

  const dtpNum = meta.dtpNum || t.title || 'Без номера';
  const place = meta.place || t.project || 'Не указано';
  const dtpDate = meta.dtpDate || (t.deadline ? String(t.deadline).slice(0, 10) : '');
  const initDate = meta.initDate || dtpDate;
  const legacyMap = { new: 'Возбуждено', in_progress: 'Продлено', done: 'Окончено' };
  const trueStatus = meta.trueStatus || legacyMap[t.status] || t.status || 'Возбуждено';
  const curStatus = meta.curStatus || 'Не назначено';
  const mechanism = meta.mechanism || 'Отказ';
  const koap = calculateKoapStatus(dtpDate, initDate, trueStatus);

  return Object.assign({}, t, {
    isOtkaz: false,
    dtpNum: dtpNum,
    place: place,
    dtpDate: dtpDate,
    initDate: initDate,
    trueStatus: trueStatus,
    curStatus: curStatus,
    mechanism: mechanism,
    koapStatus: koap.status,
    koapExceeded: koap.exceeded,
    koapReason: koap.reason,
    cleanDesc: cleanDesc
  });
}

function sortOldestFirstDtp(list) {
  return list.slice().sort(function(a, b) {
    const da = a.dtpDate || a.initDate || '9999-12-31';
    const db = b.dtpDate || b.initDate || '9999-12-31';
    return String(da).localeCompare(String(db));
  });
}

function sortOldestFirstOtkaz(list) {
  return list.slice().sort(function(a, b) {
    const da = a.issueDate || a.forceDate || '9999-12-31';
    const db = b.issueDate || b.forceDate || '9999-12-31';
    return String(da).localeCompare(String(db));
  });
}

function getAllDtp() {
  return sortOldestFirstDtp(state.tasks.map(parseRecord).filter(function(r) { return !r.isOtkaz; }));
}

function getAllOtkaz() {
  return sortOldestFirstOtkaz(state.tasks.map(parseRecord).filter(function(r) { return r.isOtkaz; }));
}

function getUserDisplayName(vkId) {
  const u = state.users.find(function(item) { return String(item.vk_id) === String(vkId); });
  return u ? getCleanUserName(u) : String(vkId);
}

function checkAllNotifications() {
  if (!state.currentUser) return;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const todayStr = new Date().toISOString().slice(0, 10);

  const isAdmin = isSeniorInspector();
  const alerts = new Array();

  getAllDtp().forEach(function(t) {
    if (!isAdmin && String(t.assignee_id) !== String(state.vkId)) return;
    if (t.trueStatus === 'Окончено') return;

    const inspectorName = getUserDisplayName(t.assignee_id);

    if (t.trueStatus === 'Возбуждено' && t.initDate) {
      const initDate = new Date(String(t.initDate).slice(0, 10) + 'T00:00:00');
      if (!isNaN(initDate)) {
        const limit = new Date(initDate);
        limit.setMonth(limit.getMonth() + 1);
        const daysLeft = Math.round((limit - now) / (1000 * 60 * 60 * 24));

        if (daysLeft === 1 || daysLeft === 0) {
          alerts.push({
            type: 'dtp',
            id: t.task_id,
            urgent: false,
            title: 'ДТП № ' + t.dtpNum + ' — требуется продление',
            text: (daysLeft === 1 ? 'Завтра истекает 1 месяц' : 'Сегодня истекает 1 месяц') + ' с возбуждения (' + formatDateRu(t.initDate) + ').',
            inspector: inspectorName
          });
        } else if (daysLeft < 0) {
          alerts.push({
            type: 'dtp',
            id: t.task_id,
            urgent: true,
            title: 'ДТП № ' + t.dtpNum + ' — просрочено продление!',
            text: 'Превышен 1 месяц с возбуждения (' + formatDateRu(t.initDate) + ') на ' + Math.abs(daysLeft) + ' дн.',
            inspector: inspectorName
          });
        }
      }
    }

    if (t.dtpDate) {
      const dtpDate = new Date(String(t.dtpDate).slice(0, 10) + 'T00:00:00');
      if (!isNaN(dtpDate)) {
        const daysPassed = Math.floor((now - dtpDate) / (1000 * 60 * 60 * 24));
        const daysTo91 = 91 - daysPassed;

        if (daysTo91 === 1 || daysTo91 === 0) {
          alerts.push({
            type: 'dtp',
            id: t.task_id,
            urgent: false,
            title: 'ДТП № ' + t.dtpNum + ' — истекает 91 день',
            text: (daysTo91 === 1 ? 'Завтра наступает 91-й день' : 'Сегодня 91-й день') + ' с даты ДТП (' + formatDateRu(t.dtpDate) + ').',
            inspector: inspectorName
          });
        } else if (daysTo91 < 0) {
          alerts.push({
            type: 'dtp',
            id: t.task_id,
            urgent: true,
            title: 'ДТП № ' + t.dtpNum + ' — превышен 91 день!',
            text: 'Прошло ' + daysPassed + ' дн. с даты ДТП (' + formatDateRu(t.dtpDate) + ').',
            inspector: inspectorName
          });
        }
      }
    }
  });

  getAllOtkaz().forEach(function(o) {
    if (!isAdmin && String(o.assignee_id) !== String(state.vkId)) return;
    if (o.forceDate && todayStr >= o.forceDate) {
      alerts.push({
        type: 'otkaz',
        id: o.task_id,
        urgent: true,
        title: 'Отказник № ' + o.otkazNum + ' вступил в силу!',
        text: 'Вступление в силу: ' + formatDateRu(o.forceDate) + ' (вынесено ' + formatDateRu(o.issueDate) + ').',
        inspector: getUserDisplayName(o.assignee_id)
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
  const todayKey = 'notif_sent_' + new Date().toISOString().slice(0, 10) + '_' + state.vkId;
  if (localStorage.getItem(todayKey)) return;

  try {
    new Notification('Мой розыск — напоминание', {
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
          if (n.type === 'otkaz') {
            switchTab('control', 'Контроль', document.getElementById('nav-btn-control'));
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
  const koap = calculateKoapStatus(
    document.getElementById('t-dtp-date').value,
    document.getElementById('t-init-date').value,
    document.getElementById('t-true-status').value
  );
  const box = document.getElementById('t-koap-preview');
  box.textContent = koap.status;
  box.classList.toggle('exceeded', koap.exceeded);
}
async function init() {
  const savedTheme = localStorage.getItem('pwa_theme');
  if (savedTheme === 'dark' || (!savedTheme && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.body.classList.add('dark');
  }

  const curMonth = new Date().toISOString().slice(0, 7);
  document.getElementById('filter-month').value = curMonth;
  document.getElementById('workload-month').value = curMonth;

  /* По умолчанию везде статус "В производстве" */
  document.getElementById('filter-status').value = 'active_only';
  document.getElementById('my-dtp-status-filter').value = 'active_only';

  setupSwipeNavigation();

  const savedUserId = localStorage.getItem('pwa_user_id');
  if (savedUserId) {
    state.vkId = savedUserId;
    await loadData();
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
    touchStartX = e.changedTouches.item(0).screenX;
    touchStartY = e.changedTouches.item(0).screenY;
  }, { passive: true });

  wrapper.addEventListener('touchend', function(e) {
    if (!touchStartX || !state.currentUser) return;
    const dx = e.changedTouches.item(0).screenX - touchStartX;
    const dy = e.changedTouches.item(0).screenY - touchStartY;

    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      const tabs = new Array(
        { id: 'tasks', title: 'Все ДТП', btnId: 'nav-btn-tasks' },
        { id: 'my', title: 'Мои дела', btnId: 'nav-btn-my' },
        { id: 'control', title: 'Контроль', btnId: 'nav-btn-control' },
        { id: 'workload', title: 'Нагрузка', btnId: 'nav-btn-workload' },
        { id: 'schedule', title: 'Календарь', btnId: 'nav-btn-schedule' }
      );
      if (isSeniorInspector()) {
        tabs.push({ id: 'admin', title: 'Команда', btnId: 'nav-admin' });
      }

      const curIdx = tabs.findIndex(function(t) { return t.id === state.activeTab; });
      if (dx < 0 && curIdx < tabs.length - 1) {
        const next = tabs.at(curIdx + 1);
        switchTab(next.id, next.title, document.getElementById(next.btnId));
      } else if (dx > 0 && curIdx > 0) {
        const prev = tabs.at(curIdx - 1);
        switchTab(prev.id, prev.title, document.getElementById(prev.btnId));
      }
    }
    touchStartX = 0;
  }, { passive: true });
}

function toggleTheme() {
  const isDark = document.body.classList.toggle('dark');
  localStorage.setItem('pwa_theme', isDark ? 'dark' : 'light');
}

function showLoginScreen(errorMsg) {
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('bottom-nav').classList.add('hidden');
  document.getElementById('btn-notifs').classList.add('hidden');
  document.getElementById('btn-refresh').classList.add('hidden');
  document.getElementById('btn-open-modal').classList.add('hidden');
  document.getElementById('btn-logout').classList.add('hidden');
  document.getElementById('header-title').textContent = 'Мой розыск';
  document.querySelectorAll('.tab-content').forEach(function(node) { node.classList.remove('active'); });

  const errEl = document.getElementById('login-error');
  if (errorMsg) {
    errEl.textContent = errorMsg;
    errEl.classList.remove('hidden');
  } else {
    errEl.classList.add('hidden');
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const inputId = document.getElementById('login-id-input').value.trim();
  if (!inputId) return;
  state.vkId = inputId;
  await loadData();
}

function logout() {
  if (!confirm('Выйти из аккаунта?')) return;
  localStorage.removeItem('pwa_user_id');
  state.vkId = null;
  state.currentUser = null;
  document.getElementById('login-id-input').value = '';
  showLoginScreen('');
}

async function loadData() {
  showLoader(true);
  try {
    const res = await fetch(API_URL + '?vk_id=' + encodeURIComponent(state.vkId));
    const data = await res.json();

    if (!data.access) {
      localStorage.removeItem('pwa_user_id');
      showLoginScreen('ID «' + state.vkId + '» не найден. Обратитесь к старшему инспектору.');
      showLoader(false);
      return;
    }

    localStorage.setItem('pwa_user_id', state.vkId);
    document.getElementById('login-screen').classList.add('hidden');

    state.currentUser = data.user;
    state.users = data.users;
    state.tasks = data.tasks;
    state.schedule = data.schedule;

    document.getElementById('bottom-nav').classList.remove('hidden');
    document.getElementById('btn-notifs').classList.remove('hidden');
    document.getElementById('btn-refresh').classList.remove('hidden');
    document.getElementById('btn-open-modal').classList.remove('hidden');
    document.getElementById('btn-logout').classList.remove('hidden');

    if (!document.querySelector('.tab-content.active')) {
      switchTab('tasks', 'Все ДТП', document.getElementById('nav-btn-tasks'));
    }

    if (isSeniorInspector()) {
      document.getElementById('nav-admin').classList.remove('hidden');
    } else {
      document.getElementById('nav-admin').classList.add('hidden');
    }

    populateUserSelects();
    renderStories();
    renderTasks();
    renderMyCabinet();
    renderControlTab();
    renderWorkload();
    renderSchedule();
    renderTeam();
    checkAllNotifications();
  } catch (err) {
    alert('Ошибка соединения с таблицей: ' + err.message);
  }
  showLoader(false);
}

async function postAPI(payload) {
  showLoader(true);
  payload.vk_id = state.vkId;
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    const result = await res.json();
    if (result.error) throw new Error(result.error);
    await loadData();
  } catch (err) {
    alert('Ошибка: ' + err.message);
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
  const today = new Date().toISOString().slice(0, 10);
  const selectedUser = document.getElementById('filter-user').value;
  const icons = { duty: '🚓', training: '📚', sick: '🏥', day_off: '⚪', vacation: '🌴', important: '⭐' };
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
      return String(s.vk_id) === String(u.vk_id) && String(s.date).slice(0, 10) === today;
    });
    const isDuty = todayEvent && todayEvent.type === 'duty';
    const isSelected = String(selectedUser) === String(u.vk_id);
    const ringClass = isSelected ? 'active-filter' : (isDuty ? 'duty' : '');

    bar.appendChild(el('div', { className: 'story-item', onclick: function() { filterByStory(u.vk_id); } }, new Array(
      el('div', { className: 'story-ring ' + ringClass }, new Array(
        el('div', { className: 'story-avatar' }, new Array(
          getInitials(cleanName),
          todayEvent ? el('span', { className: 'story-badge', text: icons[todayEvent.type] || '' }) : null
        ))
      )),
      el('div', { className: 'story-name', text: cleanName.split(' ').at(0) })
    )));
  });
}

function filterByStory(userId) {
  const select = document.getElementById('filter-user');
  select.value = (select.value === String(userId)) ? '' : userId;
  renderStories();
  renderTasks();
}

function populateUserSelects() {
  new Array('filter-user', 't-assignee', 's-user').forEach(function(selId) {
    const sel = clearBox(selId);
    if (selId === 'filter-user') {
      sel.appendChild(el('option', { value: '', text: 'Все сотрудники' }));
    }
    state.users.forEach(function(u) {
      sel.appendChild(el('option', { value: u.vk_id, text: getCleanUserName(u) }));
    });
  });
}

function setQuickFilter(type, btn) {
  state.quickFilter = type;
  document.querySelectorAll('.chip').forEach(function(c) { c.classList.remove('active'); });
  btn.classList.add('active');
  renderTasks();
}

function toggleAllDtpExpand(taskId) {
  state.expandedAllDtp[taskId] = !state.expandedAllDtp[taskId];
  renderTasks();
}

function renderTasks() {
  const query = document.getElementById('search-text').value.toLowerCase();
  const fUser = document.getElementById('filter-user').value;
  const fStatus = document.getElementById('filter-status').value;

  const filtered = getAllDtp().filter(function(t) {
    const inspectorName = getUserDisplayName(t.assignee_id).toLowerCase();

    if (state.quickFilter === 'mine' && String(t.assignee_id) !== String(state.vkId)) return false;
    if (state.quickFilter === 'overdue' && !t.koapExceeded) return false;
    if (state.quickFilter === 'extended' && t.koapStatus !== 'Продлено') return false;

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

  const container = clearBox('tasks-list');
  if (!filtered.length) {
    container.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:28px;', text: 'Материалы ДТП не найдены' }));
    return;
  }

  filtered.forEach(function(t) {
    const inspectorName = getUserDisplayName(t.assignee_id);
    const isExpanded = !!state.expandedAllDtp[t.task_id];
    const isOverdue = t.koapExceeded && t.trueStatus !== 'Окончено';
    const allowedToEdit = canEditRecord(t.assignee_id);

    const headerRow = el('div', {
      className: 'compact-dtp-header',
      onclick: function() { toggleAllDtpExpand(t.task_id); }
    }, new Array(
      el('div', { style: 'min-width:0; flex:1;' }, new Array(
        el('div', { className: 'compact-place-title', text: '📍 ' + t.place }),
        el('div', {
          className: 'compact-sub-meta',
          text: 'ДТП № ' + t.dtpNum + ' • ' + formatDateRu(t.dtpDate) + ' • ' + inspectorName
        })
      )),
      el('div', { className: 'row', style: 'gap:6px; flex-shrink:0;' }, new Array(
        el('span', { className: 'koap-badge' + (isOverdue ? ' exceeded' : ''), text: t.trueStatus }),
        el('span', { style: 'font-size:12px; color:var(--text-meta); padding:0 4px;', text: isExpanded ? '▲' : '▼' })
      ))
    ));

    const cardChildren = new Array(headerRow);

    if (isExpanded) {
      const statusSel = el('select', {
        style: 'margin-bottom:0; padding:8px 10px; font-weight:600;',
        disabled: !allowedToEdit,
        onchange: function() { updateDtpQuickField(t.task_id, 'trueStatus', this.value); }
      }, new Array('Возбуждено', 'Продлено', 'Окончено').map(function(st) {
        const opt = el('option', { value: st, text: st });
        if (t.trueStatus === st) opt.selected = true;
        return opt;
      }));

      const detailsBox = el('div', {
        className: 'compact-dtp-details',
        onclick: function(e) { e.stopPropagation(); }
      }, new Array(
        el('div', { className: 'row', style: 'justify-content:space-between; margin-bottom:8px; gap:8px;' }, new Array(
          el('span', { className: 'koap-badge' + (isOverdue ? ' exceeded' : ''), text: 'КоАП РФ: ' + t.koapStatus + ' (' + t.koapReason + ')' }),
          allowedToEdit
            ? el('button', { className: 'small secondary', text: '✎ Редактировать', onclick: function() { openEditModal(t.task_id); } })
            : el('span', { className: 'meta', style: 'font-size:11.5px;', text: '🔒 Только просмотр' })
        )),
        el('div', { className: 'dtp-grid' }, new Array(
          el('div', null, new Array(
            el('div', { className: 'dtp-field-label', text: 'Инспектор' }),
            el('div', { className: 'dtp-field-val', text: inspectorName })
          )),
          el('div', null, new Array(
            el('div', { className: 'dtp-field-label', text: '№ ДТП' }),
            el('div', { className: 'dtp-field-val', text: t.dtpNum })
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
        t.link ? el('div', { style: 'margin-bottom:10px;' }, new Array(
          el('a', { href: t.link, target: '_blank', style: 'font-size:13px; color:var(--accent); text-decoration:none; font-weight:600;', text: '📎 Открыть фото / схему ДТП ↗' })
        )) : null,
        el('div', { style: 'margin-top:8px;' }, new Array(
          el('label', { text: allowedToEdit ? 'Статус истина:' : 'Статус истина (изменяет ответственный):' }),
          statusSel
        ))
      ));

      cardChildren.push(detailsBox);
    }

    const cardCls = 'card compact-dtp-card' + (isOverdue && !isExpanded ? ' urgent-blink' : (isOverdue ? ' urgent-border' : ''));
    container.appendChild(el('div', { className: cardCls }, cardChildren));
  });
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

  const metaObj = {
    dtpNum: parsed.dtpNum,
    place: parsed.place,
    dtpDate: parsed.dtpDate,
    initDate: parsed.initDate,
    trueStatus: fieldName === 'trueStatus' ? newValue : parsed.trueStatus,
    curStatus: fieldName === 'curStatus' ? newValue : parsed.curStatus,
    mechanism: fieldName === 'mechanism' ? newValue : parsed.mechanism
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
      link: parsed.link || '',
      description: fullDescription
    }
  });
}
function switchMySubtab(sub) {
  state.mySubtab = sub;
  document.getElementById('my-subtab-dtp').classList.toggle('hidden', sub !== 'dtp');
  document.getElementById('my-subtab-otkaz').classList.toggle('hidden', sub !== 'otkaz');
  document.getElementById('subtab-btn-dtp').classList.toggle('secondary', sub !== 'dtp');
  document.getElementById('subtab-btn-otkaz').classList.toggle('secondary', sub !== 'otkaz');
}

function toggleMyDtpExpand(taskId) {
  state.expandedMyDtp[taskId] = !state.expandedMyDtp[taskId];
  renderMyCabinet();
}

function renderMyCabinet() {
  if (!state.currentUser) return;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const todayStr = now.toISOString().slice(0, 10);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toISOString().slice(0, 10);

  const mySchedule = state.schedule.filter(function(s) { return String(s.vk_id) === String(state.vkId); });
  const isDutyToday = mySchedule.some(function(s) { return s.type === 'duty' && String(s.date).slice(0, 10) === todayStr; });
  const isDutyTomorrow = mySchedule.some(function(s) { return s.type === 'duty' && String(s.date).slice(0, 10) === tomorrowStr; });

  const upcomingDuties = mySchedule
    .filter(function(s) { return s.type === 'duty' && String(s.date).slice(0, 10) >= todayStr; })
    .sort(function(a, b) { return String(a.date).localeCompare(String(b.date)); });

  let dutyBadge;
  if (isDutyToday) {
    dutyBadge = el('span', { className: 'badge type-duty', style: 'font-size:12px; padding:5px 10px;', text: '🚓 Сегодня на дежурстве!' });
  } else if (isDutyTomorrow) {
    dutyBadge = el('span', { className: 'badge type-sick', style: 'font-size:12px; padding:5px 10px;', text: '🚓 Завтра дежурство (' + formatDateRu(tomorrowStr) + ')' });
  } else if (upcomingDuties.length > 0) {
    dutyBadge = el('span', { className: 'badge type-duty', text: '🚓 Ближайшее дежурство: ' + formatDateRu(String(upcomingDuties.at(0).date).slice(0, 10)) });
  } else {
    dutyBadge = el('span', { className: 'tag', text: 'Дежурств не назначено' });
  }

  const allMyDtp = getAllDtp().filter(function(t) { return String(t.assignee_id) === String(state.vkId); });
  const myOtkaz = getAllOtkaz().filter(function(o) { return String(o.assignee_id) === String(state.vkId); });

  const nearDeadlines = new Array();
  allMyDtp.forEach(function(t) {
    if (t.trueStatus === 'Окончено') return;
    if (t.trueStatus === 'Возбуждено' && t.initDate) {
      const limit = new Date(String(t.initDate).slice(0, 10) + 'T00:00:00');
      limit.setMonth(limit.getMonth() + 1);
      const limitStr = limit.toISOString().slice(0, 10);
      if (limitStr === todayStr) nearDeadlines.push('Сегодня истекает 1 мес. по ДТП № ' + t.dtpNum);
      else if (limitStr === tomorrowStr) nearDeadlines.push('Завтра истекает 1 мес. по ДТП № ' + t.dtpNum);
    }
    if (t.dtpDate) {
      const d91 = new Date(String(t.dtpDate).slice(0, 10) + 'T00:00:00');
      d91.setDate(d91.getDate() + 91);
      const d91Str = d91.toISOString().slice(0, 10);
      if (d91Str === todayStr) nearDeadlines.push('Сегодня 91-й день по ДТП № ' + t.dtpNum);
      else if (d91Str === tomorrowStr) nearDeadlines.push('Завтра 91-й день по ДТП № ' + t.dtpNum);
    }
  });

  myOtkaz.forEach(function(o) {
    if (o.forceDate === todayStr) nearDeadlines.push('Сегодня вступает в силу Отказник № ' + o.otkazNum);
    else if (o.forceDate === tomorrowStr) nearDeadlines.push('Завтра вступает в силу Отказник № ' + o.otkazNum);
  });

  const cleanMyName = getCleanUserName(state.currentUser);
  const statusCard = clearBox('my-status-card');
  statusCard.appendChild(el('div', { className: 'row', style: 'justify-content:space-between; flex-wrap:wrap; gap:8px;' }, new Array(
    el('div', { className: 'post-author' }, new Array(
      el('div', { className: 'post-avatar', text: getInitials(cleanMyName) }),
      el('div', null, new Array(
        el('div', { className: 'card-title', text: cleanMyName }),
        el('div', { className: 'meta', text: getRoleLabel(state.currentUser.role) + ' • Моих ДТП: ' + allMyDtp.length + ' • Отказников: ' + myOtkaz.length })
      ))
    )),
    dutyBadge
  )));

  if (nearDeadlines.length > 0) {
    const box = el('div', { style: 'margin-top:10px; padding:8px 10px; border-radius:10px; background:var(--danger-bg); color:var(--danger); font-size:12.5px; font-weight:600;' });
    box.appendChild(el('div', { text: '⏰ Дедлайны на сегодня и завтра:' }));
    nearDeadlines.forEach(function(line) {
      box.appendChild(el('div', { text: '• ' + line }));
    });
    statusCard.appendChild(box);
  } else {
    statusCard.appendChild(el('div', { className: 'meta', style: 'margin-top:8px; font-size:12px;', text: '✅ Дедлайнов на сегодня и завтра нет' }));
  }

  const filterEl = document.getElementById('my-dtp-status-filter');
  const statusFilter = filterEl ? filterEl.value : 'active_only';

  const visibleMyDtp = allMyDtp.filter(function(t) {
    if (statusFilter === 'active_only') {
      return (t.trueStatus === 'Возбуждено' || t.trueStatus === 'Продлено') && t.koapStatus !== 'Окончено';
    }
    if (statusFilter === 'all') return true;
    return t.trueStatus === statusFilter;
  });

  const dtpContainer = clearBox('my-dtp-list');
  if (!visibleMyDtp.length) {
    dtpContainer.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:24px;', text: 'По выбранному фильтру материалов ДТП нет' }));
  } else {
    visibleMyDtp.forEach(function(t) {
      const isExpanded = !!state.expandedMyDtp[t.task_id];
      const isOverdue = t.koapExceeded && t.trueStatus !== 'Окончено';

      const headerRow = el('div', {
        className: 'compact-dtp-header',
        onclick: function() { toggleMyDtpExpand(t.task_id); }
      }, new Array(
        el('div', { style: 'min-width:0; flex:1;' }, new Array(
          el('div', { className: 'compact-place-title', text: '📍 ' + t.place }),
          el('div', { className: 'compact-sub-meta', text: 'ДТП № ' + t.dtpNum + ' • ' + formatDateRu(t.dtpDate) })
        )),
        el('div', { className: 'row', style: 'gap:6px; flex-shrink:0;' }, new Array(
          el('span', { className: 'koap-badge' + (isOverdue ? ' exceeded' : ''), text: t.trueStatus }),
          el('span', { style: 'font-size:12px; color:var(--text-meta); padding:0 4px;', text: isExpanded ? '▲' : '▼' })
        ))
      ));

      const cardChildren = new Array(headerRow);

      if (isExpanded) {
        const trueSel = el('select', {
          style: 'margin-bottom:0; padding:7px 8px; font-weight:600;',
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

        const detailsBox = el('div', {
          className: 'compact-dtp-details',
          onclick: function(e) { e.stopPropagation(); }
        }, new Array(
          el('div', { className: 'row', style: 'justify-content:space-between; margin-bottom:8px;' }, new Array(
            el('span', { className: 'koap-badge' + (isOverdue ? ' exceeded' : ''), text: 'КоАП РФ: ' + t.koapStatus }),
            el('button', { className: 'small secondary', text: '✎ Редактировать', onclick: function() { openEditModal(t.task_id); } })
          )),
          el('div', { className: 'dtp-grid' }, new Array(
            el('div', null, new Array(el('div', { className: 'dtp-field-label', text: '№ ДТП' }), el('div', { className: 'dtp-field-val', text: t.dtpNum }))),
            el('div', null, new Array(el('div', { className: 'dtp-field-label', text: 'Дата ДТП' }), el('div', { className: 'dtp-field-val', text: formatDateRu(t.dtpDate) }))),
            el('div', { style: 'grid-column: span 2;' }, new Array(el('div', { className: 'dtp-field-label', text: 'Возбуждено' }), el('div', { className: 'dtp-field-val', text: formatDateRu(t.initDate) })))
          )),
          t.cleanDesc ? el('p', { style: 'font-size:13.5px; margin:6px 0 10px 0; white-space:pre-line;', text: t.cleanDesc }) : null,
          t.link ? el('div', { style: 'margin-bottom:10px;' }, new Array(
            el('a', { href: t.link, target: '_blank', style: 'font-size:13px; color:var(--accent); text-decoration:none; font-weight:600;', text: '📎 Открыть фото / схему ДТП ↗' })
          )) : null,
          el('div', { style: 'margin-bottom:8px;' }, new Array(
            el('label', { text: 'Статус истина' }),
            trueSel
          )),
          el('div', { className: 'row', style: 'gap:8px;' }, new Array(
            el('div', { style: 'flex:1;' }, new Array(el('label', { text: 'Текущий статус' }), curSel)),
            el('div', { style: 'flex:1;' }, new Array(el('label', { text: 'Механизм' }), mechSel))
          ))
        ));
        cardChildren.push(detailsBox);
      }

      const cardCls = 'card compact-dtp-card' + (isOverdue && !isExpanded ? ' urgent-blink' : (isOverdue ? ' urgent-border' : ''));
      dtpContainer.appendChild(el('div', { className: cardCls }, cardChildren));
    });
  }

  const activeOtkazCount = myOtkaz.filter(function(o) { return o.forceDate && todayStr >= o.forceDate; }).length;
  document.getElementById('otkaz-badge-count').textContent = activeOtkazCount > 0 ? '(' + activeOtkazCount + ' в силе)' : '';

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
              text: inForce ? '🚨 Вступило в законную силу!' : 'Ожидает вступления в силу'
            })
          )),
          el('button', { className: 'icon-btn', title: 'Редактировать', text: '✎', onclick: function() { openOtkazModal(o.task_id); } })
        )),
        el('div', { className: 'dtp-grid' }, new Array(
          el('div', null, new Array(el('div', { className: 'dtp-field-label', text: 'Дата вынесения' }), el('div', { className: 'dtp-field-val', text: formatDateRu(o.issueDate) }))),
          el('div', null, new Array(
            el('div', { className: 'dtp-field-label', text: 'Вступление в силу' }),
            el('div', { className: 'dtp-field-val', style: inForce ? 'color:var(--danger);' : '', text: formatDateRu(o.forceDate) })
          ))
        )),
        o.cleanDesc ? el('div', { className: 'meta', text: o.cleanDesc }) : null
      )));
    });
  }
}

/* Новая вкладка: КОНТРОЛЬ */
function renderControlTab() {
  const container = clearBox('control-list');
  const todayStr = new Date().toISOString().slice(0, 10);
  const senior = isSeniorInspector();

  const overdueDtp = getAllDtp().filter(function(t) {
    return t.koapExceeded && t.trueStatus !== 'Окончено';
  });

  const activeOtkaz = getAllOtkaz().filter(function(o) {
    return o.forceDate && todayStr >= o.forceDate;
  });

  if (!overdueDtp.length && !activeOtkaz.length) {
    container.appendChild(el('div', { className: 'card meta', style: 'text-align:center; padding:32px;', text: '✅ Просроченных материалов ДТП и вступивших в силу отказников нет' }));
    return;
  }

  const grouped = {};
  state.users.forEach(function(u) {
    grouped[String(u.vk_id)] = { user: u, dtps: new Array(), otkazs: new Array() };
  });

  overdueDtp.forEach(function(t) {
    const uid = String(t.assignee_id);
    if (!grouped[uid]) grouped[uid] = { user: { vk_id: uid, full_name: uid, role: 'worker' }, dtps: new Array(), otkazs: new Array() };
    grouped[uid].dtps.push(t);
  });

  activeOtkaz.forEach(function(o) {
    const uid = String(o.assignee_id);
    if (!grouped[uid]) grouped[uid] = { user: { vk_id: uid, full_name: uid, role: 'worker' }, dtps: new Array(), otkazs: new Array() };
    grouped[uid].otkazs.push(o);
  });

  Object.keys(grouped).forEach(function(uid) {
    const entry = grouped[uid];
    if (!entry.dtps.length && !entry.otkazs.length) return;

    const cleanName = getCleanUserName(entry.user);
    const phone = parseUserPhone(entry.user);

    const headerActions = new Array();
    if (senior) {
      headerActions.push(el('button', {
        className: 'small sms-btn',
        text: '💬 Отправить СМС',
        onclick: function() { sendControlSms(entry.user, entry.dtps, entry.otkazs); }
      }));
    }

    const itemsList = new Array();

    entry.dtps.forEach(function(t) {
      const canEdit = canEditRecord(t.assignee_id);
      itemsList.push(el('div', {
        className: 'notif-item urgent',
        style: 'margin-bottom:6px;',
        onclick: function() { if (canEdit) openEditModal(t.task_id); }
      }, new Array(
        el('div', { className: 'row', style: 'justify-content:space-between; gap:6px;' }, new Array(
          el('div', { style: 'font-weight:700; font-size:14px;', text: '📍 ' + t.place }),
          el('span', { className: 'koap-badge exceeded', text: t.koapReason })
        )),
        el('div', {
          className: 'meta',
          style: 'font-size:12px; margin-top:3px;',
          text: 'ДТП № ' + t.dtpNum + ' • Дата ДТП: ' + formatDateRu(t.dtpDate) + ' • Возб.: ' + formatDateRu(t.initDate)
        })
      )));
    });

    entry.otkazs.forEach(function(o) {
      const canEdit = canEditRecord(o.assignee_id);
      itemsList.push(el('div', {
        className: 'notif-item urgent',
        style: 'margin-bottom:6px; border-left-color: var(--warning);',
        onclick: function() { if (canEdit) openOtkazModal(o.task_id); }
      }, new Array(
        el('div', { className: 'row', style: 'justify-content:space-between; gap:6px;' }, new Array(
          el('div', { style: 'font-weight:700; font-size:14px;', text: '📄 Отказник № ' + o.otkazNum }),
          el('span', { className: 'koap-badge exceeded', text: 'В силе с ' + formatDateRu(o.forceDate) })
        )),
        el('div', {
          className: 'meta',
          style: 'font-size:12px; margin-top:3px;',
          text: 'Вынесено: ' + formatDateRu(o.issueDate) + (o.cleanDesc ? ' • ' + o.cleanDesc : '')
        })
      )));
    });

    container.appendChild(el('div', { className: 'card urgent-border' }, new Array(
      el('div', { className: 'post-header', style: 'margin-bottom:10px; flex-wrap:wrap; gap:8px;' }, new Array(
        el('div', { className: 'post-author' }, new Array(
          el('div', { className: 'post-avatar', text: getInitials(cleanName) }),
          el('div', null, new Array(
            el('div', { className: 'card-title', text: cleanName }),
            el('div', {
              className: 'meta',
              text: getRoleLabel(entry.user.role) + (phone ? ' • ' + phone : '') + ' • Просрочено: ' + (entry.dtps.length + entry.otkazs.length)
            })
          ))
        )),
        el('div', { className: 'row', style: 'gap:6px;' }, headerActions)
      )),
      el('div', null, itemsList)
    )));
  });
}

function sendControlSms(userObj, dtps, otkazs) {
  let phone = parseUserPhone(userObj);
  const cleanName = getCleanUserName(userObj);

  if (!phone) {
    const entered = prompt('У сотрудника «' + cleanName + '» не указан телефон.\nВведите номер телефона для отправки СМС:', '+7');
    if (!entered) return;
    phone = entered.replace(/[^\d+]/g, '');
  }

  const lines = new Array('Мой розыск. ' + cleanName + ', у вас на контроле просроченные материалы:');
  dtps.forEach(function(t, idx) {
    lines.push((idx + 1) + ') ДТП № ' + t.dtpNum + ' от ' + formatDateRu(t.dtpDate) + ' (' + t.place + ') — ' + t.koapReason + '.');
  });
  otkazs.forEach(function(o, idx) {
    lines.push((dtps.length + idx + 1) + ') Отказник № ' + o.otkazNum + ' — вступил в силу ' + formatDateRu(o.forceDate) + '.');
  });

  const smsText = lines.join('\n');
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const sep = isIOS ? '&' : '?';
  window.location.href = 'sms:' + encodeURIComponent(phone) + sep + 'body=' + encodeURIComponent(smsText);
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
    document.getElementById('o-force-date').value = o.forceDate;
    document.getElementById('o-note').value = o.cleanDesc || '';
    document.getElementById('o-delete-btn').classList.remove('hidden');
  } else {
    document.getElementById('o-num').value = '';
    const today = new Date().toISOString().slice(0, 10);
    document.getElementById('o-issue-date').value = today;
    autoFillOtkazForceDate();
    document.getElementById('o-note').value = '';
    document.getElementById('o-delete-btn').classList.add('hidden');
  }
  document.getElementById('otkaz-modal').classList.remove('hidden');
}

function autoFillOtkazForceDate() {
  const issueVal = document.getElementById('o-issue-date').value;
  if (!issueVal) return;
  const d = new Date(issueVal + 'T00:00:00');
  d.setDate(d.getDate() + 10);
  document.getElementById('o-force-date').value = d.toISOString().slice(0, 10);
}

function closeOtkazModal() {
  document.getElementById('otkaz-modal').classList.add('hidden');
}

function submitOtkaz(e) {
  e.preventDefault();
  const id = document.getElementById('o-id').value;
  const otkazNum = document.getElementById('o-num').value.trim();
  const issueDate = document.getElementById('o-issue-date').value;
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
function renderWorkload() {
  const targetMonth = document.getElementById('workload-month').value;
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
  summaryBox.appendChild(el('div', { style: 'font-size:13px; font-weight:700;', text: 'Всего ДТП: ' + totalMonthTasks }));
  summaryBox.appendChild(el('div', { className: 'meta', style: 'font-size:11.5px;', text: 'Средняя: ' + avgLoad.toFixed(1) + ' на сотр.' }));

  const stats = state.users.map(function(u) {
    const actualCount = monthTasks.filter(function(t) { return String(t.assignee_id) === String(u.vk_id); }).length;
    const userEvents = state.schedule.filter(function(s) {
      return String(s.vk_id) === String(u.vk_id) && String(s.date).slice(0, 10).indexOf(targetMonth) === 0;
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
    const percent = Math.min(100, Math.round((s.effectiveLoad / maxLoad) * 100));
    const isOverloaded = s.effectiveLoad > avgLoad * 1.2 && s.effectiveLoad > 0;
    const metaText = 'ДТП за месяц: ' + s.actualCount + (s.absentDays > 0 ? ' • с коэф.: ' + s.effectiveLoad.toFixed(1) + ' (+' + s.bonusLoad.toFixed(1) + ')' : '');

    listBox.appendChild(el('div', { className: 'card' }, new Array(
      el('div', { className: 'post-header', style: 'margin-bottom:6px;' }, new Array(
        el('div', { className: 'post-author' }, new Array(
          el('div', { className: 'post-avatar', text: getInitials(cleanName) }),
          el('div', null, new Array(
            el('div', { className: 'card-title', text: cleanName + (s.user.role === 'admin' ? ' ⭐' : '') }),
            el('div', { className: 'meta', text: metaText })
          ))
        )),
        el('span', { className: 'tag', style: 'font-weight:700;', text: s.effectiveLoad.toFixed(1) })
      )),
      el('div', { className: 'row', style: 'gap:6px; flex-wrap:wrap; margin-top:6px;' }, new Array(
        el('span', { className: 'badge type-duty', text: '🚓 Дежурств: ' + s.dutyDays }),
        s.trainingDays > 0 ? el('span', { className: 'badge type-training', text: '📚 Занятий: ' + s.trainingDays }) : null,
        s.vacDays > 0 ? el('span', { className: 'badge type-vacation', text: '🌴 Отпуск: ' + s.vacDays + ' дн.' }) : null,
        s.sickDays > 0 ? el('span', { className: 'badge type-sick', text: '🏥 Больничный: ' + s.sickDays + ' дн.' }) : null
      )),
      el('div', { className: 'progress-bg' }, new Array(
        el('div', { className: 'progress-fill', style: 'width:' + percent + '%; background:' + (isOverloaded ? 'var(--danger)' : 'var(--accent)') })
      ))
    )));
  });
}

function renderSchedule() {
  const fMonth = document.getElementById('filter-month').value;
  if (!fMonth) return;

  const parts = fMonth.split('-');
  const year = Number(parts.at(0));
  const month = Number(parts.at(1));
  const daysInMonth = new Date(year, month, 0).getDate();
  const firstWeekDay = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const todayStr = new Date().toISOString().slice(0, 10);

  const monthEvents = state.schedule.filter(function(s) {
    return String(s.date).slice(0, 10).indexOf(fMonth) === 0;
  });

  /* 1. Главный большой график дежурств */
  const dayNamesShort = new Array('Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб');
  const matrixWrap = clearBox('roster-matrix-wrap');
  const table = el('table', { className: 'roster-table' });
  const thead = el('thead');
  const headRow = el('tr', null, new Array(el('th', { className: 'sticky-col', text: 'Сотрудник' })));

  for (let d = 1; d <= daysInMonth; d++) {
    const fullDate = fMonth + '-' + String(d).padStart(2, '0');
    const holiday = isRussianHoliday(fullDate);
    const wd = dayNamesShort.at(new Date(fullDate + 'T00:00:00').getDay());
    headRow.appendChild(el('th', { className: holiday ? 'holiday-col' : '' }, new Array(
      String(d),
      el('br'),
      el('span', { style: 'font-size:10px; font-weight:400;', text: wd })
    )));
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = el('tbody');
  state.users.forEach(function(u) {
    const cleanName = getCleanUserName(u);
    const row = el('tr', null, new Array(el('td', { className: 'sticky-col', title: cleanName, text: cleanName })));
    for (let d = 1; d <= daysInMonth; d++) {
      const fullDate = fMonth + '-' + String(d).padStart(2, '0');
      const holiday = isRussianHoliday(fullDate);

      const rec = monthEvents.find(function(e) {
        return String(e.vk_id) === String(u.vk_id) &&
          String(e.date).slice(0, 10) === fullDate &&
          (e.type === 'duty' || e.type === 'vacation' || e.type === 'sick');
      });

      let cellText = '';
      let cellCls = 'roster-cell' + (holiday ? ' holiday-col' : '');
      if (rec) {
        if (rec.type === 'duty') { cellText = 'Д'; cellCls += ' cell-duty'; }
        else if (rec.type === 'vacation') { cellText = 'О'; cellCls += ' cell-vacation'; }
        else if (rec.type === 'sick') { cellText = 'Б'; cellCls += ' cell-sick'; }
      }

      row.appendChild(el('td', {
        className: cellCls,
        text: cellText,
        onclick: function() {
          openRosterCellModal(u.vk_id, fullDate, rec ? rec.record_id : '', rec ? rec.type : 'duty');
        }
      }));
    }
    tbody.appendChild(row);
  });
  table.appendChild(tbody);
  matrixWrap.appendChild(table);

  /* 2. Общий календарь событий (добавление касанием на дату) */
  const generalTypes = new Array('training', 'day_off', 'important');
  const generalEvents = monthEvents.filter(function(e) { return generalTypes.indexOf(e.type) !== -1; });

  const calGrid = clearBox('calendar-grid');
  for (let i = 0; i < firstWeekDay; i++) {
    calGrid.appendChild(el('div', { className: 'cal-cell empty' }));
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const fullDate = fMonth + '-' + String(day).padStart(2, '0');
    const dayEvs = generalEvents.filter(function(e) { return String(e.date).slice(0, 10) === fullDate; });
    const holiday = isRussianHoliday(fullDate);

    const dots = el('div', { className: 'cal-dots' }, dayEvs.map(function(ev) {
      return el('span', { className: 'dot ' + ev.type });
    }));

    const cls = 'cal-cell' + (fullDate === todayStr ? ' today' : '') + (state.selectedCalDate === fullDate ? ' selected' : '') + (holiday ? ' holiday' : '');
    calGrid.appendChild(el('div', { className: cls, onclick: function() { selectCalDay(fullDate); } }, new Array(
      el('div', { className: 'cal-day-num', text: day }),
      dots
    )));
  }

  const shownGeneral = state.selectedCalDate
    ? generalEvents.filter(function(e) { return String(e.date).slice(0, 10) === state.selectedCalDate; })
    : generalEvents;

  const typeLabels = { training: '📚 День занятий', day_off: '⚪ Выходной', important: '⭐ Важное событие' };
  const evListEl = clearBox('cal-day-events');

  if (!shownGeneral.length) {
    evListEl.appendChild(el('div', {
      className: 'meta',
      style: 'font-size:12px; text-align:center; padding:6px;',
      text: state.selectedCalDate
        ? 'На ' + formatDateRu(state.selectedCalDate) + ' событий нет (нажмите на дату ещё раз, чтобы добавить)'
        : 'Коснитесь любой даты в календаре для просмотра или добавления события'
    }));
  } else {
    shownGeneral.forEach(function(s) {
      const dateStr = String(s.date).slice(0, 10);
      evListEl.appendChild(el('div', {
        className: 'row',
        style: 'justify-content:space-between; padding:6px 8px; background:var(--input-bg); border-radius:8px; margin-bottom:4px;'
      }, new Array(
        el('div', { style: 'font-size:12.5px;', text: formatDateRu(dateStr) + ' — ' + (typeLabels[s.type] || s.type) + (s.comment ? ' (' + s.comment + ')' : '') }),
        el('button', {
          className: 'icon-btn',
          style: 'width:26px; height:26px; font-size:12px;',
          text: '✕',
          onclick: function() { deleteSchedule(s.record_id); }
        })
      )));
    });
  }
}

function selectCalDay(dateStr) {
  if (state.selectedCalDate === dateStr && dateStr !== null) {
    openEventModal(dateStr);
    return;
  }
  state.selectedCalDate = dateStr;
  renderSchedule();
}

function openEventModal(prefillDate) {
  const targetDate = prefillDate || state.selectedCalDate || new Date().toISOString().slice(0, 10);
  document.getElementById('sched-modal-title').textContent = 'Событие на ' + formatDateRu(targetDate);
  document.getElementById('s-existing-rec-id').value = '';
  document.getElementById('s-user').value = state.vkId;
  document.getElementById('s-date-start').value = targetDate;
  document.getElementById('s-date-end').value = '';
  document.getElementById('s-end-wrap').classList.remove('hidden');
  document.getElementById('s-type').value = 'training';
  document.getElementById('s-comment').value = '';
  document.getElementById('s-clear-btn').classList.add('hidden');
  document.getElementById('sched-modal').classList.remove('hidden');
}

function openRosterCellModal(userId, dateStr, recId, currentType) {
  const cleanName = getUserDisplayName(userId);
  document.getElementById('sched-modal-title').textContent = cleanName + ' • ' + formatDateRu(dateStr);
  document.getElementById('s-existing-rec-id').value = recId || '';
  document.getElementById('s-user').value = userId;
  document.getElementById('s-date-start').value = dateStr;
  document.getElementById('s-date-end').value = '';
  document.getElementById('s-end-wrap').classList.remove('hidden');
  document.getElementById('s-type').value = currentType || 'duty';
  document.getElementById('s-comment').value = '';
  document.getElementById('s-clear-btn').classList.toggle('hidden', !recId);
  document.getElementById('sched-modal').classList.remove('hidden');
}

function closeSchedModal() {
  document.getElementById('sched-modal').classList.add('hidden');
}

function submitSchedule(e) {
  e.preventDefault();
  const existingId = document.getElementById('s-existing-rec-id').value;
  const payload = {
    action: 'add_schedule',
    data: {
      vk_id: document.getElementById('s-user').value,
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
  const existingId = document.getElementById('s-existing-rec-id').value;
  if (!existingId) return;
  closeSchedModal();
  postAPI({ action: 'delete_schedule', record_id: existingId });
}

function deleteSchedule(recordId) {
  if (!confirm('Удалить запись?')) return;
  postAPI({ action: 'delete_schedule', record_id: recordId });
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
        el('div', { className: 'post-avatar', text: getInitials(cleanName) }),
        el('div', null, new Array(
          el('div', { style: 'font-weight:600; font-size:14px;', text: cleanName + (isSelf ? ' (Вы)' : '') }),
          el('div', {
            className: 'meta',
            text: 'ID: ' + u.vk_id + ' • ' + getRoleLabel(u.role) + (phone ? ' • ' + phone : '')
          })
        ))
      )),
      !isSelf ? el('div', { className: 'row', style: 'gap:6px; flex-wrap:wrap; justify-content:flex-end;' }, new Array(
        el('button', {
          className: 'small secondary',
          text: u.role === 'admin' ? 'Сделать инспектором' : 'Сделать старшим',
          onclick: function() { toggleRole(u.vk_id, u.role); }
        }),
        el('button', {
          className: 'small danger',
          text: '✕',
          onclick: function() { removeUser(u.vk_id, cleanName); }
        })
      )) : null
    )));
  });
}

function openCreateModal() {
  if (state.activeTab === 'schedule') {
    openEventModal('');
    return;
  }
  if (state.activeTab === 'my' && state.mySubtab === 'otkaz') {
    openOtkazModal('');
    return;
  }
  document.getElementById('form-task').reset();
  document.getElementById('t-id').value = '';
  document.getElementById('modal-dtp-title').textContent = 'Новое ДТП';
  const today = new Date().toISOString().slice(0, 10);
  document.getElementById('t-dtp-date').value = today;
  document.getElementById('t-init-date').value = today;
  document.getElementById('t-true-status').value = 'Возбуждено';
  document.getElementById('t-cur-status').value = 'Не назначено';
  document.getElementById('t-mechanism').value = 'Отказ';
  document.getElementById('t-assignee').value = state.vkId;
  document.getElementById('t-assignee').disabled = false;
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
  document.getElementById('t-cur-status').value = t.curStatus;
  document.getElementById('t-mechanism').value = t.mechanism;
  document.getElementById('t-link').value = t.link || '';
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
  const curStatus = document.getElementById('t-cur-status').value;
  const mechanism = document.getElementById('t-mechanism').value;
  const link = document.getElementById('t-link').value.trim();
  const cleanDesc = document.getElementById('t-desc').value.trim();

  const normNum = dtpNum.toLowerCase().replace(/\s+/g, '');
  const duplicate = getAllDtp().find(function(existing) {
    if (taskId && String(existing.task_id) === String(taskId)) return false;
    const exNum = String(existing.dtpNum || '').toLowerCase().replace(/\s+/g, '');
    return exNum === normNum && String(existing.dtpDate) === String(dtpDate);
  });

  if (duplicate) {
    alert('Запрет дублирования! ДТП № ' + dtpNum + ' от ' + formatDateRu(dtpDate) + ' уже внесено в базу (сотрудник: ' + getUserDisplayName(duplicate.assignee_id) + ').');
    return;
  }

  const metaObj = {
    dtpNum: dtpNum,
    place: place,
    dtpDate: dtpDate,
    initDate: initDate,
    trueStatus: trueStatus,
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
    link: link,
    description: fullDescription
  };

  closeModal();
  if (taskId) postAPI({ action: 'update_task', task_id: taskId, status: trueStatus, data: payloadData });
  else postAPI({ action: 'add_task', status: trueStatus, data: payloadData });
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
  postAPI({ action: 'delete_task', task_id: taskId });
}

function addUser() {
  if (!isSeniorInspector()) return;
  const newId = document.getElementById('new-user-id').value.trim();
  const fullName = document.getElementById('new-user-name').value.trim();
  const phone = document.getElementById('new-user-phone').value.trim();
  const role = document.getElementById('new-user-role').value;
  if (!newId || !fullName) return alert('Заполните ID и ФИО сотрудника');

  const storedName = phone ? (fullName + ' (' + phone + ')') : fullName;

  postAPI({ action: 'add_user', new_vk_id: newId, full_name: storedName, role: role });
  document.getElementById('new-user-id').value = '';
  document.getElementById('new-user-name').value = '';
  document.getElementById('new-user-phone').value = '';
}

function toggleRole(targetId, currentRole) {
  if (!isSeniorInspector()) return;
  const newRole = currentRole === 'admin' ? 'worker' : 'admin';
  postAPI({ action: 'manage_user', sub_action: 'role', target_vk_id: targetId, new_role: newRole });
}

function removeUser(targetId, name) {
  if (!isSeniorInspector()) return;
  if (!confirm('Удалить сотрудника ' + name + '?')) return;
  postAPI({ action: 'manage_user', sub_action: 'delete', target_vk_id: targetId });
}

function switchTab(tabId, title, btn) {
  state.activeTab = tabId;
  document.querySelectorAll('.tab-content').forEach(function(node) { node.classList.remove('active'); });
  document.getElementById('tab-' + tabId).classList.add('active');
  document.getElementById('header-title').textContent = title;
  document.querySelectorAll('nav button').forEach(function(b) { b.classList.remove('active'); });
  if (btn) btn.classList.add('active');
}

function showLoader(show) {
  document.getElementById('loader').classList.toggle('hidden', !show);
}

init();
