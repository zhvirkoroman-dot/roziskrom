const API_URL = 'https://script.google.com/macros/s/AKfycbxdJIrt1lVXns79bqxtSlOgQVHmcwHoNKTA-xyzMlwlWck6jTULFJOyVqi878cHCGdkmg/exec';

let state = {
  vkId: null, // оставляем имя переменной для совместимости с вашей Google Таблицей
  currentUser: null,
  users: [],
  tasks: [],
  schedule: [],
  quickFilter: 'all'
};

// Инициализация PWA приложения
async function init() {
  const savedTheme = localStorage.getItem('pwa_theme');
  if (savedTheme === 'dark' || (!savedTheme && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.body.classList.add('dark');
  }

  document.getElementById('filter-month').value = new Date().toISOString().slice(0, 7);

  const savedUserId = localStorage.getItem('pwa_user_id');
  if (savedUserId) {
    state.vkId = savedUserId;
    await loadData();
  } else {
    showLoginScreen();
  }
}

// Переключение светлой/темной темы
function toggleTheme() {
  const isDark = document.body.classList.toggle('dark');
  localStorage.setItem('pwa_theme', isDark ? 'dark' : 'light');
}

// Экран входа
function showLoginScreen(errorMsg = '') {
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('bottom-nav').classList.add('hidden');
  document.getElementById('btn-refresh').classList.add('hidden');
  document.getElementById('btn-open-modal').classList.add('hidden');
  document.getElementById('btn-logout').classList.add('hidden');
  document.getElementById('header-title').innerText = 'Рабочее пространство';
  document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));

  const errEl = document.getElementById('login-error');
  if (errorMsg) {
    errEl.innerText = errorMsg;
    errEl.classList.remove('hidden');
  } else {
    errEl.classList.add('hidden');
  }
}

// Обработка формы входа
async function handleLogin(e) {
  e.preventDefault();
  const inputId = document.getElementById('login-id-input').value.trim();
  if (!inputId) return;
  state.vkId = inputId;
  await loadData();
}

// Выход из аккаунта
function logout() {
  if (!confirm('Выйти из текущего аккаунта?')) return;
  localStorage.removeItem('pwa_user_id');
  state.vkId = null;
  state.currentUser = null;
  document.getElementById('login-id-input').value = '';
  showLoginScreen();
}

// Загрузка данных из Google Таблицы
async function loadData() {
  showLoader(true);
  try {
    const res = await fetch(`${API_URL}?vk_id=${encodeURIComponent(state.vkId)}`);
    const data = await res.json();

    if (!data.access) {
      localStorage.removeItem('pwa_user_id');
      showLoginScreen(`ID «${state.vkId}» не найден в базе. Проверьте правильность ввода или обратитесь к администратору.`);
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
      switchTab('tasks', 'Задачи', document.getElementById('nav-btn-tasks'));
    }

    if (state.currentUser.role === 'admin') {
      document.getElementById('nav-admin').classList.remove('hidden');
      document.getElementById('sched-user-wrap').classList.remove('hidden');
    } else {
      document.getElementById('nav-admin').classList.add('hidden');
      document.getElementById('sched-user-wrap').classList.add('hidden');
    }

    populateUserSelects();
    renderTasks();
    renderWorkload();
    renderSchedule();
    renderTeam();
  } catch (err) {
    alert('Ошибка соединения с таблицей: ' + err.message);
  }
  showLoader(false);
}

// Отправка POST-запросов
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

function populateUserSelects() {
  const options = state.users.map(u => `<option value="${u.vk_id}">${u.full_name}</option>`).join('');
  document.getElementById('filter-user').innerHTML = `<option value="">Все исполнители</option>` + options;
  document.getElementById('t-assignee').innerHTML = options;
  document.getElementById('s-user').innerHTML = options;
}

// Быстрые фильтры (чипсы)
function setQuickFilter(type, el) {
  state.quickFilter = type;
  document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  renderTasks();
}

// Отрисовка списка задач
function renderTasks() {
  const query = document.getElementById('search-text').value.toLowerCase();
  const fUser = document.getElementById('filter-user').value;
  const fStatus = document.getElementById('filter-status').value;
  const today = new Date().toISOString().slice(0, 10);

  const filtered = state.tasks.filter(t => {
    const deadline = t.deadline ? String(t.deadline).slice(0, 10) : '';
    const isOverdue = deadline && deadline < today && t.status !== 'done';

    if (state.quickFilter === 'mine' && String(t.assignee_id) !== state.vkId) return false;
    if (state.quickFilter === 'overdue' && !isOverdue) return false;
    if (state.quickFilter === 'high' && t.priority !== 'high') return false;

    const matchText = (t.title + ' ' + t.project + ' ' + t.description).toLowerCase().includes(query);
    const matchUser = !fUser || String(t.assignee_id) === fUser;

    let matchStatus = true;
    if (fStatus === 'active_only') matchStatus = t.status !== 'done';
    else if (fStatus) matchStatus = t.status === fStatus;

    return matchText && matchUser && matchStatus;
  });

  const prioNames = { high: 'Высокий', medium: 'Средний', low: 'Низкий' };
  const container = document.getElementById('tasks-list');

  if (!filtered.length) {
    container.innerHTML = '<div class="card meta" style="text-align:center; padding: 24px;">По этим фильтрам задач не найдено</div>';
    return;
  }

  container.innerHTML = filtered.slice().reverse().map(t => {
    const assignee = state.users.find(u => String(u.vk_id) === String(t.assignee_id));
    const deadline = t.deadline ? String(t.deadline).slice(0, 10) : '';
    const isOverdue = deadline && deadline < today && t.status !== 'done';

    return `
      <div class="card ${isOverdue ? 'overdue' : ''}">
        <div class="card-header">
          <div class="card-title">${t.title}</div>
          <div class="row" style="gap: 6px;">
            <span class="badge prio-${t.priority}">${prioNames[t.priority] || t.priority}</span>
            <button class="icon-btn" onclick="openEditModal('${t.task_id}')" title="Редактировать">✎</button>
          </div>
        </div>
        <div class="meta" style="margin-bottom: 8px;">
          👤 <b>${assignee ? assignee.full_name : t.assignee_id}</b>
          ${deadline ? ` • 📅 <span style="${isOverdue ? 'color:var(--danger);font-weight:600;' : ''}">${deadline}${isOverdue ? ' (Просрочено)' : ''}</span>` : ''}
          ${t.project ? ` • <span class="tag">${t.project}</span>` : ''}
        </div>
        ${t.description ? `<p style="font-size:14px; margin: 6px 0 10px 0; white-space: pre-line;">${t.description}</p>` : ''}
        ${t.link ? `<div style="margin-bottom:10px;"><a href="${t.link}" target="_blank" style="font-size:13px; color:var(--accent); text-decoration:none; font-weight:500;">🔗 Открыть прикрепленную ссылку ↗</a></div>` : ''}
        <select onchange="updateTaskStatus('${t.task_id}', this.value)" style="margin-bottom:0; padding:7px 10px; font-weight:500;">
          <option value="new" ${t.status === 'new' ? 'selected' : ''}>🔵 Новая</option>
          <option value="in_progress" ${t.status === 'in_progress' ? 'selected' : ''}>🟡 В работе</option>
          <option value="done" ${t.status === 'done' ? 'selected' : ''}>🟢 Выполнено</option>
        </select>
      </div>
    `;
  }).join('');
}

// Отрисовка нагрузки
function renderWorkload() {
  const today = new Date().toISOString().slice(0, 10);
  const typeLabels = { duty: '🔵 На дежурстве', day_off: '⚪ Выходной', vacation: '🟢 В отпуске' };

  const counts = state.users.map(u => state.tasks.filter(t => String(t.assignee_id) === String(u.vk_id) && t.status !== 'done').length);
  const maxTasks = Math.max(...counts, 5);

  document.getElementById('workload-list').innerHTML = state.users.map((u, idx) => {
    const activeCount = counts[idx];
    const doneCount = state.tasks.filter(t => String(t.assignee_id) === String(u.vk_id) && t.status === 'done').length;
    const todayEvent = state.schedule.find(s => String(s.vk_id) === String(u.vk_id) && String(s.date).slice(0, 10) === today);
    const statusText = todayEvent ? typeLabels[todayEvent.type] : '💼 Рабочий день';
    const percent = Math.min(100, Math.round((activeCount / maxTasks) * 100));

    return `
      <div class="card">
        <div class="card-header">
          <div class="card-title">${u.full_name} ${u.role === 'admin' ? '⭐' : ''}</div>
          <span class="tag">Активных: <b>${activeCount}</b></span>
        </div>
        <div class="meta">Сегодня: <b>${statusText}</b> • Выполнено всего: ${doneCount}</div>
        <div class="progress-bg">
          <div class="progress-fill" style="width: ${percent}%; background: ${activeCount >= 5 ? 'var(--danger)' : 'var(--accent)'}"></div>
        </div>
      </div>
    `;
  }).join('');
}

// Отрисовка календаря
function renderSchedule() {
  const fMonth = document.getElementById('filter-month').value;
  const fType = document.getElementById('filter-sched-type').value;
  const typeLabels = { duty: 'Дежурство', day_off: 'Выходной', vacation: 'Отпуск' };

  const filtered = state.schedule.filter(s => {
    const dateStr = String(s.date).slice(0, 10);
    return (!fMonth || dateStr.startsWith(fMonth)) && (!fType || s.type === fType);
  }).sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const container = document.getElementById('schedule-list');
  if (!filtered.length) {
    container.innerHTML = '<div class="card meta" style="text-align:center; padding: 24px;">На выбранный месяц записей нет</div>';
    return;
  }

  container.innerHTML = filtered.map(s => {
    const user = state.users.find(u => String(u.vk_id) === String(s.vk_id));
    const dateStr = String(s.date).slice(0, 10);
    const canDelete = state.currentUser.role === 'admin' || String(s.vk_id) === state.vkId;

    return `
      <div class="card">
        <div class="card-header" style="margin-bottom:0;">
          <div>
            <div class="card-title" style="font-size:15px;">${dateStr} — ${user ? user.full_name : s.vk_id}</div>
            ${s.comment ? `<div class="meta" style="margin-top:4px;">${s.comment}</div>` : ''}
          </div>
          <div class="row" style="gap: 6px;">
            <span class="badge type-${s.type}">${typeLabels[s.type] || s.type}</span>
            ${canDelete ? `<button class="icon-btn" onclick="deleteSchedule('${s.record_id}')" title="Удалить">✕</button>` : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

// Отрисовка списка участников в админке
function renderTeam() {
  if (state.currentUser.role !== 'admin') return;
  document.getElementById('team-list').innerHTML = state.users.map(u => `
    <div class="user-item">
      <div>
        <div style="font-weight:600; font-size:14px;">${u.full_name} ${String(u.vk_id) === state.vkId ? '(Вы)' : ''}</div>
        <div class="meta">Код входа (ID): <b>${u.vk_id}</b> • Роль: <b>${u.role}</b></div>
      </div>
      ${String(u.vk_id) !== state.vkId ? `
        <div class="row" style="gap: 6px;">
          <button class="small secondary" onclick="toggleRole('${u.vk_id}', '${u.role}')">${u.role === 'admin' ? 'Сделать worker' : 'Сделать admin'}</button>
          <button class="small danger" onclick="removeUser('${u.vk_id}', '${u.full_name}')">✕</button>
        </div>
      ` : ''}
    </div>
  `).join('');
}

// Модальные окна
function openCreateModal() {
  document.getElementById('form-task').reset();
  document.getElementById('t-id').value = '';
  document.getElementById('t-submit-btn').innerText = 'Создать задачу';
  document.getElementById('t-delete-btn').classList.add('hidden');
  document.getElementById('modal-switcher').classList.remove('hidden');
  switchModalForm('task');
  document.getElementById('modal').classList.remove('hidden');
}

function openEditModal(taskId) {
  const t = state.tasks.find(item => String(item.task_id) === String(taskId));
  if (!t) return;

  document.getElementById('t-id').value = t.task_id;
  document.getElementById('t-title').value = t.title;
  document.getElementById('t-assignee').value = t.assignee_id;
  document.getElementById('t-prio').value = t.priority;
  document.getElementById('t-deadline').value = t.deadline ? String(t.deadline).slice(0, 10) : '';
  document.getElementById('t-project').value = t.project || '';
  document.getElementById('t-link').value = t.link || '';
  document.getElementById('t-desc').value = t.description || '';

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

// Отправка форм и действий
function submitTask(e) {
  e.preventDefault();
  const taskId = document.getElementById('t-id').value;
  const payloadData = {
    title: document.getElementById('t-title').value,
    assignee_id: document.getElementById('t-assignee').value,
    priority: document.getElementById('t-prio').value,
    deadline: document.getElementById('t-deadline').value,
    project: document.getElementById('t-project').value,
    link: document.getElementById('t-link').value,
    description: document.getElementById('t-desc').value
  };
  closeModal();
  if (taskId) {
    postAPI({ action: 'update_task', task_id: taskId, data: payloadData });
  } else {
    postAPI({ action: 'add_task', data: payloadData });
  }
}

function deleteCurrentTask() {
  const taskId = document.getElementById('t-id').value;
  if (!taskId || !confirm('Точно удалить эту задачу?')) return;
  closeModal();
  postAPI({ action: 'delete_task', task_id: taskId });
}

function updateTaskStatus(taskId, newStatus) {
  postAPI({ action: 'update_task', task_id: taskId, status: newStatus });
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
  if (!confirm(`Удалить сотрудника ${name} из рабочего пространства?`)) return;
  postAPI({ action: 'manage_user', sub_action: 'delete', target_vk_id: targetId });
}

function switchTab(tabId, title, btn) {
  document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
  document.getElementById('tab-' + tabId).classList.add('active');
  document.getElementById('header-title').innerText = title;
  document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
}

function showLoader(show) {
  document.getElementById('loader').classList.toggle('hidden', !show);
}

init();
