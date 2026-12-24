const API_URL = 'https://script.google.com/macros/s/AKfycbxdJIrt1lVXns79bqxtSlOgQVHmcwHoNKTA-xyzMlwlWck6jTULFJOyVqi878cHCGdkmg/exec';

let state = {
  vkId: null,
  currentUser: null,
  users: [],
  tasks: [],
  schedule: [],
  quickFilter: 'all',
  activeTab: 'tasks',
  selectedCalDate: null
};

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
    if (now > plusOneMonth) {
      exceedsOneMonth = true;
    }
  }

  if (daysSinceDtp > 91) {
    return {
      status: 'Окончено',
      exceeded: true,
      reason: 'Свыше 91 дня (' + daysSinceDtp + ' дн.)'
    };
  }

  if (trueStatus === 'Окончено') {
    return {
      status: 'Окончено',
      exceeded: false,
      reason: 'Окончено по решению'
    };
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

function parseDtpRecord(t) {
  let meta = {};
  let cleanDesc = t.description || '';
  const marker = '|||DTP_META:';
  if (cleanDesc.includes(marker)) {
    const parts = cleanDesc.split(marker);
    cleanDesc = parts[0].trim();
    try {
      meta = JSON.parse(parts[1]);
    } catch (e) {}
  }

  const dtpNum = meta.dtpNum || t.title || 'Без номера';
  const place = meta.place || t.project || 'Не указано';
  const dtpDate = meta.dtpDate || (t.deadline ? String(t.deadline).slice(0, 10) : '');
  const initDate = meta.initDate || dtpDate;

  const legacyMap = { new: 'Возбуждено', in_progress: 'Продлено', done: 'Окончено' };
  const trueStatus = meta.trueStatus || legacyMap[t.status] || t.status || 'Возбуждено';
  const koap = calculateKoapStatus(dtpDate, initDate, trueStatus);

  return {
    ...t,
    dtpNum,
    place,
    dtpDate,
    initDate,
    trueStatus,
    koapStatus: koap.status,
    koapExceeded: koap.exceeded,
    koapReason: koap.reason,
    cleanDesc
  };
}

function previewKoapStatus() {
  const dtpDate = document.getElementById('t-dtp-date').value;
  const initDate = document.getElementById('t-init-date').value;
  const trueStatus = document.getElementById('t-true-status').value;

  const koap = calculateKoapStatus(dtpDate, initDate, trueStatus);
  const box = document.getElementById('t-koap-preview');
  box.innerText = koap.status;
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

  setupSwipeNavigation();

  const savedUserId = localStorage.getItem('pwa_user_id');
  if (savedUserId) {
    state.vkId = savedUserId;
    await loadData();
  } else {
    showLoginScreen();
  }
}

function setupSwipeNavigation() {
  let touchStartX = 0;
  let touchStartY = 0;

  const wrapper = document.getElementById('swipe-wrapper');
  wrapper.addEventListener('touchstart', function(e) {
    if (e.target.closest('.stories-bar') || e.target.closest('.chips-row')) {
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
        { id: 'tasks', title: 'Все ДТП', btnId: 'nav-btn-tasks' },
        { id: 'workload', title: 'Нагрузка', btnId: 'nav-btn-workload' },
        { id: 'schedule', title: 'Календарь', btnId: 'nav-btn-schedule' }
      ];
      if (state.currentUser.role === 'admin') {
        tabs.push({ id: 'admin', title: 'Команда', btnId: 'nav-admin' });
      }

      const curIdx = tabs.findIndex(function(t) { return t.id === state.activeTab; });
      if (dx < 0 && curIdx < tabs.length - 1) {
        const next = tabs[curIdx + 1];
        switchTab(next.id, next.title, document.getElementById(next.btnId));
      } else if (dx > 0 && curIdx > 0) {
        const prev = tabs[curIdx - 1];
        switchTab(prev.id, prev.title, document.getElementById(prev.btnId));
      }
    }
    touchStartX = 0;
  }, { passive: true });

  const sheet = document.getElementById('modal-sheet');
  let sheetStartY = 0;
  sheet.addEventListener('touchstart', function(e) {
    if (sheet.scrollTop === 0) sheetStartY = e.changedTouches[0].screenY;
    else sheetStartY = 0;
  }, { passive: true });

  sheet.addEventListener('touchend', function(e) {
    if (sheetStartY && e.changedTouches[0].screenY - sheetStartY > 90) {
      closeModal();
    }
    sheetStartY = 0;
  }, { passive: true });
}

function toggleTheme() {
  const isDark = document.body.classList.toggle('dark');
  localStorage.setItem('pwa_theme', isDark ? 'dark' : 'light');
}

function showLoginScreen(errorMsg) {
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('bottom-nav').classList.add('hidden');
  document.getElementById('btn-refresh').classList.add('hidden');
  document.getElementById('btn-open-modal').classList.add('hidden');
  document.getElementById('btn-logout').classList.add('hidden');
  document.getElementById('header-title').innerText = 'Мой розыск';
  document.querySelectorAll('.tab-content').forEach(function(el) { el.classList.remove('active'); });

  const errEl = document.getElementById('login-error');
  if (errorMsg) {
    errEl.innerText = errorMsg;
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
      showLoginScreen('ID «' + state.vkId + '» не найден. Обратитесь к администратору.');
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
    document.getElementById('btn-refresh').classList.remove('hidden');
    document.getElementById('btn-open-modal').classList.remove('hidden');
    document.getElementById('btn-logout').classList.remove('hidden');

    if (!document.querySelector('.tab-content.active')) {
      switchTab('tasks', 'Все ДТП', document.getElementById('nav-btn-tasks'));
    }

    if (state.currentUser.role === 'admin') {
      document.getElementById('nav-admin').classList.remove('hidden');
      document.getElementById('sched-user-wrap').classList.remove('hidden');
    } else {
      document.getElementById('nav-admin').classList.add('hidden');
      document.getElementById('sched-user-wrap').classList.add('hidden');
    }

    populateUserSelects();
    renderStories();
    renderTasks();
    renderWorkload();
    renderSchedule();
    renderTeam();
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
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? (parts[0][0] + parts[1][0]).toUpperCase() : name.slice(0, 2).toUpperCase();
}

function renderStories() {
  const today = new Date().toISOString().slice(0, 10);
  const selectedUser = document.getElementById('filter-user').value;
  const icons = { duty: '🚓', training: '📚', sick: '🏥', day_off: '🏥', vacation: '🌴' };

  let html = '<div class="story-item" onclick="filterByStory(\'\')">' +
    '<div class="story-ring ' + (!selectedUser ? 'active-filter' : '') + '">' +
      '<div class="story-avatar">Все</div>' +
    '</div>' +
    '<div class="story-name">Все</div>' +
  '</div>';

  html += state.users.map(function(u) {
    const todayEvent = state.schedule.find(function(s) {
      return String(s.vk_id) === String(u.vk_id) && String(s.date).slice(0, 10) === today;
    });
    const isDuty = todayEvent && todayEvent.type === 'duty';
    const isSelected = String(selectedUser) === String(u.vk_id);
    const ringClass = isSelected ? 'active-filter' : (isDuty ? 'duty' : '');
    const badgeHtml = todayEvent ? '<span class="story-badge">' + (icons[todayEvent.type] || '') + '</span>' : '';

    return '<div class="story-item" onclick="filterByStory(\'' + esc(u.vk_id) + '\')">' +
      '<div class="story-ring ' + ringClass + '">' +
        '<div class="story-avatar">' + esc(getInitials(u.full_name)) + badgeHtml + '</div>' +
      '</div>' +
      '<div class="story-name">' + esc(u.full_name.split(' ')[0]) + '</div>' +
    '</div>';
  }).join('');

  document.getElementById('stories-bar').innerHTML = html;
}

function filterByStory(userId) {
  const select = document.getElementById('filter-user');
  select.value = (select.value === String(userId)) ? '' : userId;
  renderStories();
  renderTasks();
}

function populateUserSelects() {
  const options = state.users.map(function(u) {
    return '<option value="' + esc(u.vk_id) + '">' + esc(u.full_name) + '</option>';
  }).join('');
  document.getElementById('filter-user').innerHTML = '<option value="">Все инспекторы</option>' + options;
  document.getElementById('filter-sched-user').innerHTML = '<option value="">Все инспекторы</option>' + options;
  document.getElementById('t-assignee').innerHTML = options;
  document.getElementById('s-user').innerHTML = options;
}

function setQuickFilter(type, el) {
  state.quickFilter = type;
  document.querySelectorAll('.chip').forEach(function(c) { c.classList.remove('active'); });
  el.classList.add('active');
  renderTasks();
}

function renderTasks() {
  const query = document.getElementById('search-text').value.toLowerCase();
  const fUser = document.getElementById('filter-user').value;
  const fStatus = document.getElementById('filter-status').value;

  const parsedTasks = state.tasks.map(parseDtpRecord);

  const filtered = parsedTasks.filter(function(t) {
    const assignee = state.users.find(function(u) { return String(u.vk_id) === String(t.assignee_id); });
    const inspectorName = assignee ? assignee.full_name.toLowerCase() : '';

    if (state.quickFilter === 'mine' && String(t.assignee_id) !== state.vkId) return false;
    if (state.quickFilter === 'overdue' && !t.koapExceeded) return false;
    if (state.quickFilter === 'extended' && t.koapStatus !== 'Продлено') return false;

    const matchText = (t.dtpNum + ' ' + t.place + ' ' + t.cleanDesc + ' ' + inspectorName).toLowerCase().includes(query);
    const matchUser = !fUser || String(t.assignee_id) === fUser;

    let matchStatus = true;
    if (fStatus === 'active_only') matchStatus = t.koapStatus !== 'Окончено';
    else if (fStatus) matchStatus = t.koapStatus === fStatus;

    return matchText && matchUser && matchStatus;
  });

  const container = document.getElementById('tasks-list');
  if (!filtered.length) {
    container.innerHTML = '<div class="card meta" style="text-align:center; padding: 28px;">Материалы ДТП не найдены</div>';
    return;
  }

  container.innerHTML = filtered.slice().reverse().map(function(t) {
    const assignee = state.users.find(function(u) { return String(u.vk_id) === String(t.assignee_id); });
    const inspectorName = assignee ? assignee.full_name : t.assignee_id;

    return '<div class="card">' +
      '<div class="post-header">' +
        '<div class="post-author">' +
          '<div class="post-avatar">' + esc(getInitials(inspectorName)) + '</div>' +
          '<div>' +
            '<div class="card-title">ДТП № ' + esc(t.dtpNum) + '</div>' +
            '<div class="meta">Инспектор: <b>' + esc(inspectorName) + '</b></div>' +
          '</div>' +
        '</div>' +
        '<div class="row" style="gap: 6px;">' +
          '<span class="koap-badge ' + (t.koapExceeded ? 'exceeded' : '') + '" title="' + esc(t.koapReason) + '">' + esc(t.koapStatus) + '</span>' +
          '<button class="icon-btn" onclick="openEditModal(\'' + esc(t.task_id) + '\')" title="Редактировать">✎</button>' +
        '</div>' +
      '</div>' +
      '<div class="dtp-grid">' +
        '<div style="grid-column: span 2;">' +
          '<div class="dtp-field-label">Место ДТП</div>' +
          '<div class="dtp-field-val">📍 ' + esc(t.place) + '</div>' +
        '</div>' +
        '<div>' +
          '<div class="dtp-field-label">Дата ДТП</div>' +
          '<div class="dtp-field-val">📅 ' + esc(t.dtpDate || '—') + '</div>' +
        '</div>' +
        '<div>' +
          '<div class="dtp-field-label">Дата возбуждения</div>' +
          '<div class="dtp-field-val">📂 ' + esc(t.initDate || '—') + '</div>' +
        '</div>' +
      '</div>' +
      (t.cleanDesc ? '<p style="font-size:14px; margin: 6px 0 10px 0; white-space: pre-line;">' + esc(t.cleanDesc) + '</p>' : '') +
      (t.link ? '<div style="margin-bottom:10px;"><a href="' + esc(t.link) + '" target="_blank" style="font-size:13px; color:var(--accent); text-decoration:none; font-weight:600;">📎 Открыть фото / схему ДТП ↗</a></div>' : '') +
      '<div style="margin-top: 8px;">' +
        '<label>Статус истина (выбирает инспектор):</label>' +
        '<select onchange="updateTrueStatus(\'' + esc(t.task_id) + '\', this.value)" style="margin-bottom:0; padding:8px 10px; font-weight:600;">' +
          '<option value="Возбуждено" ' + (t.trueStatus === 'Возбуждено' ? 'selected' : '') + '>Возбуждено</option>' +
          '<option value="Продлено" ' + (t.trueStatus === 'Продлено' ? 'selected' : '') + '>Продлено</option>' +
          '<option value="Окончено" ' + (t.trueStatus === 'Окончено' ? 'selected' : '') + '>Окончено</option>' +
        '</select>' +
      '</div>' +
    '</div>';
  }).join('');
}

function updateTrueStatus(taskId, newTrueStatus) {
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
  if (!raw) return;
  const parsed = parseDtpRecord(raw);

  const metaObj = {
    dtpNum: parsed.dtpNum,
    place: parsed.place,
    dtpDate: parsed.dtpDate,
    initDate: parsed.initDate,
    trueStatus: newTrueStatus
  };

  const fullDescription = (parsed.cleanDesc + '\n|||DTP_META:' + JSON.stringify(metaObj)).trim();

  postAPI({
    action: 'update_task',
    task_id: taskId,
    status: newTrueStatus,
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

function renderWorkload() {
  const targetMonth = document.getElementById('workload-month').value;
  if (!targetMonth || !state.users.length) return;

  const parts = targetMonth.split('-');
  const daysInMonth = new Date(Number(parts[0]), Number(parts[1]), 0).getDate();

  const parsedTasks = state.tasks.map(parseDtpRecord);

  const monthTasks = parsedTasks.filter(function(t) {
    const refDate = t.initDate || t.dtpDate || '';
    return refDate.startsWith(targetMonth);
  });

  const totalMonthTasks = monthTasks.length;
  const avgLoad = totalMonthTasks / state.users.length;

  document.getElementById('workload-summary').innerHTML =
    '<div style="font-size:13px; font-weight:700;">Всего ДТП: ' + totalMonthTasks + '</div>' +
    '<div class="meta" style="font-size:11.5px;">Средняя: ' + avgLoad.toFixed(1) + ' на инсп.</div>';

  const stats = state.users.map(function(u) {
    const userTasks = monthTasks.filter(function(t) { return String(t.assignee_id) === String(u.vk_id); });
    const actualCount = userTasks.length;

    const userEvents = state.schedule.filter(function(s) {
      const d = String(s.date).slice(0, 10);
      return String(s.vk_id) === String(u.vk_id) && d.startsWith(targetMonth);
    });

    const vacDays = userEvents.filter(function(s) { return s.type === 'vacation'; }).length;
    const sickDays = userEvents.filter(function(s) { return s.type === 'sick' || s.type === 'day_off'; }).length;
    const dutyDays = userEvents.filter(function(s) { return s.type === 'duty'; }).length;
    const trainingDays = userEvents.filter(function(s) { return s.type === 'training'; }).length;
    const absentDays = vacDays + sickDays;

    const absentRatio = absentDays / daysInMonth;
    const bonusLoad = avgLoad * absentRatio;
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

  const maxLoad = Math.max.apply(null, stats.map(function(s) { return s.effectiveLoad; }).concat([5]));

  document.getElementById('workload-list').innerHTML = stats.map(function(s) {
    const percent = Math.min(100, Math.round((s.effectiveLoad / maxLoad) * 100));
    const isOverloaded = s.effectiveLoad > avgLoad * 1.2 && s.effectiveLoad > 0;

    return '<div class="card">' +
      '<div class="post-header" style="margin-bottom: 6px;">' +
        '<div class="post-author">' +
          '<div class="post-avatar">' + esc(getInitials(s.user.full_name)) + '</div>' +
          '<div>' +
            '<div class="card-title">' + esc(s.user.full_name) + (s.user.role === 'admin' ? ' ⭐' : '') + '</div>' +
            '<div class="meta">' +
              'ДТП за месяц: <b>' + s.actualCount + '</b>' +
              (s.absentDays > 0 ? ' • с коэф.: <b style="color:var(--accent);">' + s.effectiveLoad.toFixed(1) + '</b> (+' + s.bonusLoad.toFixed(1) + ')' : '') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<span class="tag" style="font-weight:700;">' + s.effectiveLoad.toFixed(1) + '</span>' +
      '</div>' +
      '<div class="row" style="gap: 6px; flex-wrap: wrap; margin-top: 6px;">' +
        '<span class="badge type-duty">🚓 Дежурств: ' + s.dutyDays + '</span>' +
        (s.trainingDays > 0 ? '<span class="badge type-training">📚 Занятий: ' + s.trainingDays + '</span>' : '') +
        (s.vacDays > 0 ? '<span class="badge type-vacation">🌴 Отпуск: ' + s.vacDays + ' дн.</span>' : '') +
        (s.sickDays > 0 ? '<span class="badge type-sick">🏥 Больничный: ' + s.sickDays + ' дн.</span>' : '') +
      '</div>' +
      '<div class="progress-bg">' +
        '<div class="progress-fill" style="width: ' + percent + '%; background: ' + (isOverloaded ? 'var(--danger)' : 'var(--accent)') + '"></div>' +
      '</div>' +
    '</div>';
  }).join('');
}

function renderSchedule() {
  const fMonth = document.getElementById('filter-month').value;
  const fUser = document.getElementById('filter-sched-user').value;
  if (!fMonth) return;

  const parts = fMonth.split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const daysInMonth = new Date(year, month, 0).getDate();
  const firstWeekDay = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const todayStr = new Date().toISOString().slice(0, 10);

  const monthEvents = state.schedule.filter(function(s) {
    const dateStr = String(s.date).slice(0, 10);
    const matchMonth = dateStr.startsWith(fMonth);
    const matchUser = !fUser || String(s.vk_id) === fUser;
    return matchMonth && matchUser;
  });

  let gridHtml = '';
  for (let i = 0; i < firstWeekDay; i++) {
    gridHtml += '<div class="cal-cell empty"></div>';
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dayPad = String(day).padStart(2, '0');
    const fullDate = fMonth + '-' + dayPad;
    const dayEvents = monthEvents.filter(function(e) { return String(e.date).slice(0, 10) === fullDate; });

    const isToday = fullDate === todayStr;
    const isSelected = state.selectedCalDate === fullDate;

    const dotsHtml = dayEvents.map(function(ev) {
      let dotClass = 'duty';
      if (ev.type === 'vacation') dotClass = 'vacation';
      else if (ev.type === 'training') dotClass = 'training';
      else if (ev.type === 'sick' || ev.type === 'day_off') dotClass = 'sick';
      return '<span class="dot ' + dotClass + '"></span>';
    }).join('');

    const cellClasses = 'cal-cell' + (isToday ? ' today' : '') + (isSelected ? ' selected' : '');
    gridHtml += '<div class="' + cellClasses + '" onclick="selectCalDay(\'' + fullDate + '\')">' +
      '<div class="cal-day-num">' + day + '</div>' +
      '<div class="cal-dots">' + dotsHtml + '</div>' +
    '</div>';
  }

  document.getElementById('calendar-grid').innerHTML = gridHtml;

  const listEvents = state.selectedCalDate
    ? monthEvents.filter(function(e) { return String(e.date).slice(0, 10) === state.selectedCalDate; })
    : monthEvents.slice();

  listEvents.sort(function(a, b) { return String(a.date).localeCompare(String(b.date)); });

  document.getElementById('selected-day-title').innerHTML = state.selectedCalDate
    ? 'События на <b>' + esc(state.selectedCalDate) + '</b> (<a href="javascript:void(0)" onclick="selectCalDay(null)" style="color:var(--accent);">показать весь месяц</a>)'
    : 'Все записи за месяц (' + listEvents.length + ')';

  const typeLabels = {
    duty: '🚓 Дежурство',
    training: '📚 День занятий',
    vacation: '🌴 Отпуск',
    sick: '🏥 Больничный',
    day_off: '🏥 Больничный / Вых.'
  };

  const container = document.getElementById('schedule-list');
  if (!listEvents.length) {
    container.innerHTML = '<div class="card meta" style="text-align:center; padding: 20px;">Записей нет. Нажмите «+ Внести» или на дату, чтобы добавить.</div>';
    return;
  }

  container.innerHTML = listEvents.map(function(s) {
    const user = state.users.find(function(u) { return String(u.vk_id) === String(s.vk_id); });
    const dateStr = String(s.date).slice(0, 10);
    const canDelete = state.currentUser.role === 'admin' || String(s.vk_id) === state.vkId;

    let badgeClass = 'type-duty';
    if (s.type === 'vacation') badgeClass = 'type-vacation';
    else if (s.type === 'training') badgeClass = 'type-training';
    else if (s.type === 'sick' || s.type === 'day_off') badgeClass = 'type-sick';

    return '<div class="card">' +
      '<div class="row" style="justify-content: space-between; gap: 8px;">' +
        '<div>' +
          '<div class="card-title" style="font-size:15px;">' + esc(dateStr) + ' — ' + esc(user ? user.full_name : s.vk_id) + '</div>' +
          (s.comment ? '<div class="meta" style="margin-top:4px;">' + esc(s.comment) + '</div>' : '') +
        '</div>' +
        '<div class="row" style="gap: 6px;">' +
          '<span class="badge ' + badgeClass + '">' + esc(typeLabels[s.type] || s.type) + '</span>' +
          (canDelete ? '<button class="icon-btn" onclick="deleteSchedule(\'' + esc(s.record_id) + '\')" title="Удалить">✕</button>' : '') +
        '</div>' +
      '</div>' +
    '</div>';
  }).join('');
}

function selectCalDay(dateStr) {
  if (state.selectedCalDate === dateStr && dateStr !== null) {
    openScheduleModal(dateStr);
    return;
  }
  state.selectedCalDate = dateStr;
  renderSchedule();
}

function openScheduleModal(prefillDate) {
  document.getElementById('form-sched').reset();
  const dateToSet = prefillDate || state.selectedCalDate || new Date().toISOString().slice(0, 10);
  document.getElementById('s-date-start').value = dateToSet;
  document.getElementById('s-user').value = state.vkId;

  document.getElementById('modal-switcher').classList.remove('hidden');
  switchModalForm('sched');
  document.getElementById('modal').classList.remove('hidden');
}

function renderTeam() {
  if (state.currentUser.role !== 'admin') return;
  document.getElementById('team-list').innerHTML = state.users.map(function(u) {
    const isSelf = String(u.vk_id) === state.vkId;
    const actionsHtml = !isSelf
      ? '<div class="row" style="gap: 6px;">' +
          '<button class="small secondary" onclick="toggleRole(\'' + esc(u.vk_id) + '\', \'' + esc(u.role) + '\')">' + (u.role === 'admin' ? 'worker' : 'admin') + '</button>' +
          '<button class="small danger" onclick="removeUser(\'' + esc(u.vk_id) + '\', \'' + esc(u.full_name) + '\')">✕</button>' +
        '</div>'
      : '';

    return '<div class="user-item">' +
      '<div class="post-author">' +
        '<div class="post-avatar">' + esc(getInitials(u.full_name)) + '</div>' +
        '<div>' +
          '<div style="font-weight:600; font-size:14px;">' + esc(u.full_name) + (isSelf ? ' (Вы)' : '') + '</div>' +
          '<div class="meta">ID: <b>' + esc(u.vk_id) + '</b> • ' + esc(u.role) + '</div>' +
        '</div>' +
      '</div>' +
      actionsHtml +
    '</div>';
  }).join('');
}

function openCreateModal() {
  if (state.activeTab === 'schedule') {
    openScheduleModal('');
    return;
  }
  document.getElementById('form-task').reset();
  document.getElementById('t-id').value = '';
  const today = new Date().toISOString().slice(0, 10);
  document.getElementById('t-dtp-date').value = today;
  document.getElementById('t-init-date').value = today;
  document.getElementById('t-true-status').value = 'Возбуждено';
  document.getElementById('t-assignee').value = state.vkId;
  previewKoapStatus();

  document.getElementById('t-submit-btn').innerText = 'Создать карточку ДТП';
  document.getElementById('t-delete-btn').classList.add('hidden');
  document.getElementById('modal-switcher').classList.remove('hidden');
  switchModalForm('task');
  document.getElementById('modal').classList.remove('hidden');
}

function openEditModal(taskId) {
  const raw = state.tasks.find(function(item) { return String(item.task_id) === String(taskId); });
  if (!raw) return;
  const t = parseDtpRecord(raw);

  document.getElementById('t-id').value = t.task_id;
  document.getElementById('t-dtp-num').value = t.dtpNum;
  document.getElementById('t-place').value = t.place;
  document.getElementById('t-assignee').value = t.assignee_id;
  document.getElementById('t-dtp-date').value = t.dtpDate;
  document.getElementById('t-init-date').value = t.initDate;
  document.getElementById('t-true-status').value = t.trueStatus;
  document.getElementById('t-link').value = t.link || '';
  document.getElementById('t-desc').value = t.cleanDesc || '';
  previewKoapStatus();

  document.getElementById('t-submit-btn').innerText = 'Сохранить изменения';
  document.getElementById('t-delete-btn').classList.remove('hidden');
  document.getElementById('modal-switcher').classList.add('hidden');
  switchModalForm('task');
  document.getElementById('modal').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modal').classList.add('hidden');
}

function switchModalForm(type) {
  document.getElementById('form-task').classList.toggle('hidden', type !== 'task');
  document.getElementById('form-sched').classList.toggle('hidden', type !== 'sched');
  document.getElementById('m-tab-task').classList.toggle('secondary', type !== 'task');
  document.getElementById('m-tab-sched').classList.toggle('secondary', type !== 'sched');
}

function submitTask(e) {
  e.preventDefault();
  const taskId = document.getElementById('t-id').value;
  const dtpNum = document.getElementById('t-dtp-num').value.trim();
  const place = document.getElementById('t-place').value.trim();
  const assigneeId = document.getElementById('t-assignee').value;
  const dtpDate = document.getElementById('t-dtp-date').value;
  const initDate = document.getElementById('t-init-date').value;
  const trueStatus = document.getElementById('t-true-status').value;
  const link = document.getElementById('t-link').value.trim();
  const cleanDesc = document.getElementById('t-desc').value.trim();

  const metaObj = {
    dtpNum: dtpNum,
    place: place,
    dtpDate: dtpDate,
    initDate: initDate,
    trueStatus: trueStatus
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
  if (taskId) {
    postAPI({ action: 'update_task', task_id: taskId, status: trueStatus, data: payloadData });
  } else {
    postAPI({ action: 'add_task', status: trueStatus, data: payloadData });
  }
}

function deleteCurrentTask() {
  const taskId = document.getElementById('t-id').value;
  if (!taskId || !confirm('Удалить эту карточку ДТП?')) return;
  closeModal();
  postAPI({ action: 'delete_task', task_id: taskId });
}

function submitSchedule(e) {
  e.preventDefault();
  const userId = state.currentUser.role === 'admin'
    ? document.getElementById('s-user').value
    : state.vkId;

  closeModal();
  postAPI({
    action: 'add_schedule',
    data: {
      vk_id: userId,
      date_start: document.getElementById('s-date-start').value,
      date_end: document.getElementById('s-date-end').value,
      type: document.getElementById('s-type').value,
      comment: document.getElementById('s-comment').value
    }
  });
  e.target.reset();
}

function deleteSchedule(recordId) {
  if (!confirm('Удалить эту запись из календаря?')) return;
  postAPI({ action: 'delete_schedule', record_id: recordId });
}

function addUser() {
  const newId = document.getElementById('new-user-id').value.trim();
  const fullName = document.getElementById('new-user-name').value.trim();
  const role = document.getElementById('new-user-role').value;
  if (!newId || !fullName) return alert('Заполните ID и Имя');
  postAPI({ action: 'add_user', new_vk_id: newId, full_name: fullName, role: role });
  document.getElementById('new-user-id').value = '';
  document.getElementById('new-user-name').value = '';
}

function toggleRole(targetId, currentRole) {
  const newRole = currentRole === 'admin' ? 'worker' : 'admin';
  postAPI({ action: 'manage_user', sub_action: 'role', target_vk_id: targetId, new_role: newRole });
}

function removeUser(targetId, name) {
  if (!confirm('Удалить сотрудника ' + name + '?')) return;
  postAPI({ action: 'manage_user', sub_action: 'delete', target_vk_id: targetId });
}

function switchTab(tabId, title, btn) {
  state.activeTab = tabId;
  document.querySelectorAll('.tab-content').forEach(function(el) { el.classList.remove('active'); });
  document.getElementById('tab-' + tabId).classList.add('active');
  document.getElementById('header-title').innerText = title;
  document.querySelectorAll('nav button').forEach(function(b) { b.classList.remove('active'); });
  if (btn) btn.classList.add('active');
}

function showLoader(show) {
  document.getElementById('loader').classList.toggle('hidden', !show);
}

init();
