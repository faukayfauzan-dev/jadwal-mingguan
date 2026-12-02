import {
  DAYS,
  PRIORITY_LABEL,
  addOrRescheduleEvent,
  applyAiActions,
  findEmptySlots,
  sortEvents,
} from './scheduler.js';
import { askScheduleAi } from './ai.js';
import { fetchCloudState, saveCloudState } from './supabase.js';

const STORAGE_EVENTS = 'jadwalku_events_v1';
const STORAGE_CONFIG = 'jadwalku_ai_config_v1';
const STORAGE_CHAT = 'jadwalku_chat_v1';

const DEFAULT_CONFIG = {
  provider: 'gemini',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gemini-3.5-flash-lite',
  apiKey: 'AQ.Ab8RN6KBK2M79cpBNg5loC-q7Q8TM5vXVVyGXCY43OKP_5TZFw',
  syncId: 'default',
};

const SAMPLE_EVENTS = [
  { id: 's1', title: 'Kerja / Kuliah Pagi', day: 'Senin', start: '08:00', end: '12:00', priority: 'high', note: 'Fokus utama' },
  { id: 's2', title: 'Main Game / Santai', day: 'Senin', start: '19:00', end: '21:00', priority: 'low', note: 'Boleh digeser jika ada tugas' },
  { id: 's3', title: 'Olahraga Sore', day: 'Rabu', start: '17:00', end: '18:00', priority: 'medium', note: 'Lari / Gym' },
  { id: 's4', title: 'Evaluasi Mingguan', day: 'Minggu', start: '16:00', end: '17:00', priority: 'medium', note: 'Rencana minggu depan' },
];

let events = loadJson(STORAGE_EVENTS, []);
const savedConfig = loadJson(STORAGE_CONFIG, {});
const resolvedModel =
  savedConfig.model && savedConfig.model !== 'gemini-2.5-flash'
    ? savedConfig.model
    : DEFAULT_CONFIG.model;
let config = {
  ...DEFAULT_CONFIG,
  ...savedConfig,
  model: resolvedModel,
  apiKey: savedConfig.apiKey || DEFAULT_CONFIG.apiKey,
};
let chatHistory = loadJson(STORAGE_CHAT, [
  {
    role: 'ai',
    text: 'Halo! Saya asisten jadwal mingguan Anda. Ceritakan kegiatan Anda, tambahkan jadwal baru lewat chat, atau minta saran kegiatan untuk jam kosong Anda.',
  },
]);
let selectedDay = 'Semua';

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveLocalState() {
  localStorage.setItem(STORAGE_EVENTS, JSON.stringify(events));
  localStorage.setItem(STORAGE_CONFIG, JSON.stringify(config));
  localStorage.setItem(STORAGE_CHAT, JSON.stringify(chatHistory.slice(-40)));
}

let cloudSyncTimer = null;
function saveState() {
  saveLocalState();
  clearTimeout(cloudSyncTimer);
  setSyncStatus('syncing', '☁️ Menyimpan...');
  cloudSyncTimer = setTimeout(async () => {
    try {
      await saveCloudState(config.syncId, { events, chatHistory });
      setSyncStatus('synced', '☁️ Tersinkron', `Tersinkron ke Supabase (${config.syncId})`);
    } catch (err) {
      setSyncStatus('error', '☁️ Lokal', `Gagal sinkronisasi: ${err.message}`);
    }
  }, 250);
}

// DOM Refs
const dayFilterEl = document.getElementById('dayFilter');
const scheduleListEl = document.getElementById('scheduleList');
const chatMessagesEl = document.getElementById('chatMessages');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');
const btnSend = document.getElementById('btnSend');
const aiStatusDot = document.getElementById('aiStatusDot');
const aiModelLabel = document.getElementById('aiModelLabel');

const settingsModal = document.getElementById('settingsModal');
const settingsForm = document.getElementById('settingsForm');
const cfgProvider = document.getElementById('cfgProvider');
const cfgBaseUrl = document.getElementById('cfgBaseUrl');
const fieldBaseUrl = document.getElementById('fieldBaseUrl');
const cfgModel = document.getElementById('cfgModel');
const cfgApiKey = document.getElementById('cfgApiKey');
const cfgSyncId = document.getElementById('cfgSyncId');
const syncStatusEl = document.getElementById('syncStatus');

function setSyncStatus(state, text, title = '') {
  if (!syncStatusEl) return;
  syncStatusEl.className = `sync-badge ${state}`;
  syncStatusEl.textContent = text;
  if (title) syncStatusEl.title = title;
}

const addModal = document.getElementById('addModal');
const addForm = document.getElementById('addForm');
const evDaySelect = document.getElementById('evDay');

function renderDayFilter() {
  const options = ['Semua', ...DAYS];
  dayFilterEl.innerHTML = '';
  for (const d of options) {
    const btn = document.createElement('button');
    btn.className = `day-pill ${selectedDay === d ? 'active' : ''}`;
    btn.textContent = d;
    btn.onclick = () => {
      selectedDay = d;
      renderDayFilter();
      renderSchedule();
    };
    dayFilterEl.appendChild(btn);
  }
}

function renderSchedule() {
  const sorted = sortEvents(events);
  const daysToShow = selectedDay === 'Semua' ? DAYS : [selectedDay];
  scheduleListEl.innerHTML = '';

  for (const day of daysToShow) {
    const dayEvents = sorted.filter((e) => e.day === day);
    const free = findEmptySlots(sorted, day, 60);
    const section = document.createElement('div');
    section.className = 'day-section';

    const freeText = free.length
      ? `Kosong: ${free.slice(0, 2).map((s) => `${s.start}-${s.end}`).join(', ')}${free.length > 2 ? '…' : ''}`
      : 'Jadwal penuh';

    section.innerHTML = `
      <div class="day-heading">
        <span>${day}</span>
        <span class="free-summary">${freeText}</span>
      </div>
    `;

    if (dayEvents.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-day';
      empty.textContent = 'Belum ada jadwal. Chat AI untuk mengisi atau meminta saran.';
      section.appendChild(empty);
    } else {
      for (const ev of dayEvents) {
        const card = document.createElement('div');
        card.className = 'event-card';
        card.innerHTML = `
          <div class="event-main">
            <span class="event-time">${ev.start} – ${ev.end}</span>
            <span class="event-title"></span>
            ${ev.note ? '<span class="event-note"></span>' : ''}
          </div>
          <div class="event-actions">
            <span class="badge badge-${ev.priority}">${PRIORITY_LABEL[ev.priority] || ev.priority}</span>
            <button class="btn-icon-del" title="Hapus">✕</button>
          </div>
        `;
        card.querySelector('.event-title').textContent = ev.title;
        if (ev.note) card.querySelector('.event-note').textContent = ev.note;
        card.querySelector('.btn-icon-del').onclick = () => {
          events = events.filter((item) => item.id !== ev.id);
          saveState();
          renderSchedule();
        };
        section.appendChild(card);
      }
    }

    scheduleListEl.appendChild(section);
  }
}

function renderChat() {
  chatMessagesEl.innerHTML = '';
  for (const msg of chatHistory) {
    const div = document.createElement('div');
    div.className = `msg ${msg.role === 'user' ? 'msg-user' : 'msg-ai'}`;
    div.textContent = msg.text;
    if (msg.logs && msg.logs.length > 0) {
      const logsDiv = document.createElement('div');
      logsDiv.className = 'msg-logs';
      logsDiv.textContent = `✓ ${msg.logs.join(' ')}`;
      div.appendChild(logsDiv);
    }
    chatMessagesEl.appendChild(div);
  }
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
}

function updateAiStatus() {
  const configured = Boolean(config.apiKey);
  aiStatusDot.className = `status-dot ${configured ? 'online' : 'offline'}`;
  aiModelLabel.textContent = configured
    ? `${config.provider === 'gemini' ? 'Gemini' : 'OpenAI-API'} • ${config.model}`
    : 'Belum dikonfigurasi — klik Pengaturan AI';
}

async function handleSendMessage(text) {
  const trimmed = text.trim();
  if (!trimmed) return;

  chatHistory.push({ role: 'user', text: trimmed });
  saveState();
  renderChat();
  chatInput.value = '';
  btnSend.disabled = true;
  btnSend.textContent = '...';

  try {
    const res = await askScheduleAi({
      config,
      events,
      history: chatHistory.slice(0, -1),
      userMessage: trimmed,
    });

    let logs = [];
    if (res.actions && res.actions.length > 0) {
      const applied = applyAiActions(events, res.actions);
      events = applied.events;
      logs = applied.logs;
      renderSchedule();
    }

    chatHistory.push({ role: 'ai', text: res.reply, logs });
  } catch (err) {
    chatHistory.push({
      role: 'ai',
      text: `⚠️ Gagal menghubungi AI: ${err.message}`,
    });
  } finally {
    saveState();
    renderChat();
    btnSend.disabled = false;
    btnSend.textContent = 'Kirim';
  }
}

// Event Listeners
chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  handleSendMessage(chatInput.value);
});

chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    chatForm.requestSubmit();
  }
});

document.querySelectorAll('.chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    chatInput.value = chip.dataset.prompt || '';
    chatInput.focus();
  });
});

document.querySelectorAll('.mobile-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.mobile-tab').forEach((t) => t.classList.remove('active'));
    document.querySelectorAll('.pane').forEach((p) => p.classList.remove('active'));
    tab.classList.add('active');
    const targetId = tab.dataset.pane === 'chat' ? 'paneChat' : 'paneSchedule';
    document.getElementById(targetId).classList.add('active');
  });
});

document.getElementById('btnSample').onclick = () => {
  events = sortEvents(SAMPLE_EVENTS);
  saveState();
  renderSchedule();
};

document.getElementById('btnClearChat').onclick = () => {
  chatHistory = [{ role: 'ai', text: 'Chat dibersihkan. Ada jadwal apa yang ingin diatur?' }];
  saveState();
  renderChat();
};

// Settings Modal
document.getElementById('btnSettings').onclick = () => {
  cfgProvider.value = config.provider;
  cfgBaseUrl.value = config.baseUrl;
  cfgModel.value = config.model;
  cfgApiKey.value = config.apiKey;
  cfgSyncId.value = config.syncId || 'default';
  fieldBaseUrl.style.display = config.provider === 'openai' ? 'flex' : 'none';
  settingsModal.showModal();
};
document.getElementById('btnCloseSettings').onclick = () => settingsModal.close();

cfgProvider.onchange = () => {
  const isOpenAi = cfgProvider.value === 'openai';
  fieldBaseUrl.style.display = isOpenAi ? 'flex' : 'none';
  cfgModel.value = isOpenAi ? 'gpt-4o-mini' : 'gemini-3.5-flash-lite';
};

settingsForm.onsubmit = (e) => {
  e.preventDefault();
  const prevSyncId = config.syncId || 'default';
  const nextSyncId = cfgSyncId.value.trim() || 'default';
  config = {
    provider: cfgProvider.value,
    baseUrl: cfgBaseUrl.value.trim() || DEFAULT_CONFIG.baseUrl,
    model: cfgModel.value.trim() || (cfgProvider.value === 'gemini' ? 'gemini-3.5-flash-lite' : 'gpt-4o-mini'),
    apiKey: cfgApiKey.value.trim(),
    syncId: nextSyncId,
  };
  saveLocalState();
  updateAiStatus();
  settingsModal.close();
  if (nextSyncId !== prevSyncId) {
    syncFromCloud();
  }
};

document.getElementById('btnClearSchedule').onclick = () => {
  events = [];
  saveState();
  renderSchedule();
  settingsModal.close();
};

// Manual Add Modal
for (const d of DAYS) {
  const opt = document.createElement('option');
  opt.value = d;
  opt.textContent = d;
  evDaySelect.appendChild(opt);
}
document.getElementById('btnAddManual').onclick = () => addModal.showModal();
document.getElementById('btnCloseAdd').onclick = () => addModal.close();
addForm.onsubmit = (e) => {
  e.preventDefault();
  try {
    const res = addOrRescheduleEvent(events, {
      title: document.getElementById('evTitle').value,
      day: evDaySelect.value,
      priority: document.getElementById('evPriority').value,
      start: document.getElementById('evStart').value,
      end: document.getElementById('evEnd').value,
      note: document.getElementById('evNote').value,
    });
    if (!res.ok) {
      alert('Jadwal bentrok dengan kegiatan lain yang prioritasnya sama atau lebih tinggi.');
      return;
    }
    events = res.events;
    saveState();
    renderSchedule();
    addForm.reset();
    addModal.close();
  } catch (err) {
    alert(err.message);
  }
};

async function syncFromCloud() {
  const syncId = config.syncId || 'default';
  setSyncStatus('syncing', '☁️ Memuat...');
  try {
    const remote = await fetchCloudState(syncId);
    if (remote) {
      events = remote.events;
      if (remote.chatHistory.length > 0) {
        chatHistory = remote.chatHistory;
      }
      saveLocalState();
      renderSchedule();
      renderChat();
    } else if (events.length > 0 || chatHistory.length > 1) {
      await saveCloudState(syncId, { events, chatHistory });
    }
    setSyncStatus('synced', '☁️ Tersinkron', `Tersinkron ke Supabase (${syncId})`);
  } catch (err) {
    setSyncStatus('error', '☁️ Lokal', `Mode lokal: ${err.message}`);
  }
}

// Init
renderDayFilter();
renderSchedule();
renderChat();
updateAiStatus();
syncFromCloud();
