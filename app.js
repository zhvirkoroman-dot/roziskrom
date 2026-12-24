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

// Расчёт «Статуса по КоАП РФ» и подсветки превышения сроков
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
      reason: `Свыше 91 дня (${daysSinceDtp} дн.)`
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

// Распаковка полей ДТП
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
  wrapper.addEventListener('touchstart', e => {
    if (e.target.closest('.stories-bar') || e.target.closest('.chips-row')) {
      touchStartX = 0;
      return;
    }
    touchStartX = e.changedTouches[0].screenX;
    touchStartY = e.changedTouches[0].screenY;
  }, { passive: true });

  wrapper.addEventListener('touchend', e => {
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

      const curIdx = tabs.findIndex(t => t.id === state.activeTab);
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
  sheet.addEventListener('touchstart', e => {
    if (sheet.scrollTop === 0) sheetStartY = e.changedTouches[0].screenY;
    else sheetStartY = 0;
  }, { passive: true });

  sheet.addEventListener('touchend', e => {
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

function showLoginScreen(errorMsg = '') {
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('bottom-nav').classList.add('hidden');
  document.getElementById('btn-refresh').classList.add('hidden');
  document.getElementById('btn-open-modal').classList.add('hidden');
  document.getElementById('btn-logout').classList.add('hidden');
  document.getElementById('header-title').innerText = 'Мой розыск';
  document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));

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
  showLoginScreen();
}

async function loadData() {
  showLoader(true);
  try {
    const res = await fetch(`${API_URL}?vk_id=${encodeURIComponent(state.vkId)}`);
    const data = await res.json();

    if (!data.access) {
      localStorage.removeItem('pwa_user_id');
      showLoginScreen(`ID «${state.vkId}» не найден. Обратитесь к администратору.`);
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

  const allItem = `
    <div class="story-item" onclick="filterByStory('')">
      <div class="story-ring ${!selectedUser ? 'active-filter' : ''}">
        <div class="story-avatar">Все</div>
      </div>
      <div class="story-name">Все</div>
    </div>
  `;

  const userItems = state.users.map(u => {
    const todayEvent = state.schedule.find(s => String(s.vk_id) === String(u.vk_id) && String(s.date).slice(0, 10) === today);
    const isDuty = todayEvent && todayEvent.type === 'duty';
    const isSelected = String(selectedUser) === String(u.vk_id);
    const ringClass = isSelected ? 'active-filter' : (isDuty ? 'duty' : '');

    return `
      <div class="story-item" onclick="filterByStory('${u.vk_id}')">
        <div class="story-ring ${ringClass}">
          <div class="story-avatar">
            ${getInitials(u.full_name)}
            ${todayEvent ? `<span class="story-badge">\${icons[todayEvent.type] || ''}</span>` : ''}
          </div>
        </div>
        <div class="story-name">${u.full_name.split(' ')[0]}</div>
      </div>
    `;
  }).join('');

  document.getElementById('stories-bar').innerHTML = allItem + userItems;
}

function filterByStory(userId) {
  const select = document.getElementById('filter-user');
  select.value = (select.value === String(userId)) ? '' : userId;
  renderStories();
  renderTasks();
}

function populateUserSelects() {
  const options = state.users.map(u => `<option value="${u.vk_id}">${u.full_name}</option>`).join('');
  document.getElementById('filter-user').innerHTML = `<option value="">Все инспекторы</option>` + options;
  document.getElementById('filter-sched-user').innerHTML = `<option value="">Все инспекторы</option>` + options;
  document.getElementById('t-assignee').innerHTML = options;
  document.getElementById('s-user').innerHTML = options;
}

function setQuickFilter(type, el) {
  state.quickFilter = type;
  document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  renderTasks();
}

// Лента карточек ДТП
function renderTasks() {
  const query = document.getElementById('search-text').value.toLowerCase();
  const fUser = document.getElementById('filter-user').value;
  const fStatus = document.getElementById('filter-status').value;

  const parsedTasks = state.tasks.map(parseDtpRecord);

  const filtered = parsedTasks.filter(t => {
    const assignee = state.users.find(u => String(u.vk_id) === String(t.assignee_id));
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

  container.innerHTML = filtered.slice().reverse().map(t => {
    const assignee = state.users.find(u => String(u.vk_id) === String(t.assignee_id));
    const inspectorName = assignee ? assignee.full_name : t.assignee_id;

    return `
      <div class="card">
        <div class="post-header">
          <div class="post-author">
            <div class="post-avatar">${getInitials(inspectorName)}</div>
            <div>
              <div class="card-title">ДТП № ${t.dtpNum}</div>
              <div class="meta">Инспектор: <b>${inspectorName}</b></div>
            </div>
          </div>
          <div class="row" style="gap: 6px;">
            <span class="koap-badge ${t.koapExceeded ? 'exceeded' : ''}" title="${t.koapReason}">
              ${t.koapStatus}
            </span>
            <button class="icon-btn" onclick="openEditModal('${t.task_id}')" title="Редактировать">✎</button>
          </div>
        </div>

        <div class="dtp-grid">
          <div style="grid-column: span 2;">
            <div class="dtp-field-label">Место ДТП</div>
            <div class="dtp-field-val">📍 ${t.place}</div>
          </div>
          <div>
            <div class="dtp-field-label">Дата ДТП</div>
            <div class="dtp-field-val">📅 ${t.dtpDate || '—'}</div>
          </div>
          <div>
            <div class="dtp-field-label">Дата возбуждения</div>
            <div class="dtp-field-val">📂 ${t.initDate || '—'}</div>
          </div>
        </div>

        ${t.cleanDesc ? `<p style="font-size:14px; margin: 6px 0 10px 0; white-space: pre-line;">\${t.cleanDesc}</p>` : ''}
        ${t.link ? `<div style="margin-bottom:10px;"><a href="\${t.link}" target="_blank" style="font-size:13px; color:var(--accent); text-decoration:none; font-weight:600;">📎 Открыть фото / схему ДТП ↗</a></div>` : ''}

        <div style="margin-top: 8px;">
          <label>Статус истина (выбирает инспектор):</label>
          <select onchange="updateTrueStatus('${t.task_id}', this.value)" style="margin-bottom:0; padding:8px 10px; font-weight:600;">
            <option value="Возбуждено" ${t.trueStatus === 'Возбуждено' ? 'selected' : ''}>Возбуждено</option>
            <option value="Продлено" ${t.trueStatus === 'Продлено' ? 'selected' : ''}>Продлено</option>
            <option value="Окончено" ${t.trueStatus === 'Окончено' ? 'selected' : ''}>Окончено</option>
          </select>
        </div>
      </div>
    `;
  }).join('');
}

function updateTrueStatus(taskId, newTrueStatus) {
  const raw = state.tasks.find(item => String(item.task_id) === String(taskId));
  if (!raw) return;
  const parsed = parseDtpRecord(raw);

  const metaObj = {
    dtpNum: parsed.dtpNum,
    place: parsed.place,
    dtpDate: parsed.dtpDate,
    initDate: parsed.initDate,
    trueStatus: newTrueStatus
  };

  const fullDescription = `${parsed.cleanDesc}\n|||DTP_META:${JSON.stringify(metaObj)}`.trim();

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

// ВКЛАДКА НАГРУЗКА: материалы за месяц + коэффициент отпусков и больничных
function renderWorkload() {
  const targetMonth = document.getElementById('workload-month').value;
  if (!targetMonth || !state.users.length) return;

  const [yearStr, monthStr] = targetMonth.split('-');
  const daysInMonth = new Date(Number(yearStr), Number(monthStr), 0).getDate();

  const parsedTasks = state.tasks.map(parseDtpRecord);

  const monthTasks = parsedTasks.filter(t => {
    const refDate = t.initDate || t.dtpDate || '';
    return refDate.startsWith(targetMonth);
  });

  const totalMonthTasks = monthTasks.length;
  const avgLoad = totalMonthTasks / state.users.length;

  document.getElementById('workload-summary').innerHTML = `
    <div style="font-size:13px; font-weight:700;">Всего ДТП: ${totalMonthTasks}</div>
    <div class="meta" style="font-size:11.5px;">Средняя: ${avgLoad.toFixed(1)} на инсп.</div>
  `;

  const stats = state.users.map(u => {
    const userTasks = monthTasks.filter(t => String(t.assignee_id) === String(u.vk_id));
    const actualCount = userTasks.length;

    const userEvents = state.schedule.filter(s => {
      const d = String(s.date).slice(0, 10);
      return String(s.vk_id) === String(u.vk_id) && d.startsWith(targetMonth);
    });

    const vacDays = userEvents.filter(s => s.type === 'vacation').length;
    const sickDays = userEvents.filter(s => s.type === 'sick' || s.type === 'day_off').length;
    const dutyDays = userEvents.filter(s => s.type === 'duty').length;
    const trainingDays = userEvents.filter(s => s.type === 'training').length;
    const absentDays = vacDays + sickDays;

    const absentRatio = absentDays / daysInMonth;
    const bonusLoad = avgLoad * absentRatio;
    const effectiveLoad = actualCount + bonusLoad;

    return {
      user: u,
      actualCount,
      vacDays,
      sickDays,
      dutyDays,
      trainingDays,
      absentDays,
      bonusLoad,
      effectiveLoad
    };
  });

  const maxLoad = Math.max(...stats.map(s => s.effectiveLoad), 5);

  document.getElementById('workload-list').innerHTML = stats.map(s => {
    const percent = Math.min(100, Math.round((s.effectiveLoad / maxLoad) * 100));
    const isOverloaded = s.effectiveLoad > avgLoad * 1.2 && s.effectiveLoad > 0;

    return `
      <div class="card">
        <div class="post-header" style="margin-bottom: 6px;">
          <div class="post-author">
            <div class="post-avatar">${getInitials(s.user.full_name)}</div>
            <div>
              <div class="card-title">${s.user.full_name} ${s.user.role === 'admin' ? '⭐' : ''}</div>
              <div class="meta">
                ДТП за месяц: <b>${s.actualCount}</b>
                ${s.absentDays > 0 ? ` • с коэф.: <b style="color:var(--accent);">s.effectiveLoad.toFixed(1)</b> (+{s.bonusLoad.toFixed(1)})` : ''}
              </div>
            </div>
          </div>
          <span class="tag" style="font-weight:700;">${s.effectiveLoad.toFixed(1)}</span>
        </div>

        <div class="row" style="gap: 6px; flex-wrap: wrap; margin-top: 6px;">
          <span class="badge type-duty">🚓 Дежурств: ${s.dutyDays}</span>
          ${s.trainingDays > 0 ? `<span class="badge type-training">📚 Занятий: \${s.trainingDays}</span>` : ''}
          ${s.vacDays > 0 ? `<span class="badge type-vacation">🌴 Отпуск: \${s.vacDays} дн.</span>` : ''}
          ${s.sickDays > 0 ? `<span class="badge type-sick">🏥 Больничный: \${s.sickDays} дн.</span>` : ''}
        </div>

        <div class="progress-bg">
          <div class="progress-fill" style="width: ${percent}%; background: ${isOverloaded ? 'var(--danger)' : 'var(--accent)'}"></div>
        </div>
      </div>
    `;
  }).join('');
}

// ВКЛАДКА КАЛЕНДАРЬ: визуальная сетка на месяц + список записей
function renderSchedule() {
  const fMonth = document.getElementById('filter-month').value;
  const fUser = document.getElementById('filter-sched-user').value;
  if (!fMonth) return;

  const [yearStr, monthStr] = fMonth.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const daysInMonth = new Date(year, month, 0).getDate();
  const firstWeekDay = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const todayStr = new Date().toISOString().slice(0, 10);

  const monthEvents = state.schedule.filter(s => {
    const dateStr = String(s.date).slice(0, 10);
    const matchMonth = dateStr.startsWith(fMonth);
    const matchUser = !fUser || String(s.vk_id) === fUser;
    return matchMonth && matchUser;
  });

  let gridHtml = '';
  for (let i = 0; i < firstWeekDay; i++) {
    gridHtml += `<div class="cal-cell empty"></div>`;
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dayPad = String(
