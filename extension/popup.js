const DEFAULTS = {
  delayMs: 1000,
  maxStable: 6,
  includeThoughts: false
};

function t(key, subs) {
  return chrome.i18n.getMessage(key, subs) || key;
}

function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const msg = t(el.getAttribute('data-i18n'));
    if (msg) el.textContent = msg;
  });
}

applyI18n();

const delayInput = document.getElementById('delayMs');
const stableInput = document.getElementById('maxStable');
const thoughtsInput = document.getElementById('includeThoughts');
const saveBtn = document.getElementById('saveBtn');
const loadBtn = document.getElementById('loadBtn');
const exportBtn = document.getElementById('exportBtn');
const statusEl = document.getElementById('status');

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.className = isError ? 'error' : '';
}

chrome.storage.local.get(DEFAULTS, (cfg) => {
  delayInput.value = cfg.delayMs;
  stableInput.value = cfg.maxStable;
  thoughtsInput.checked = Boolean(cfg.includeThoughts);
});

saveBtn.addEventListener('click', () => {
  const delayMs = Math.max(300, Math.min(10000, parseInt(delayInput.value, 10) || DEFAULTS.delayMs));
  const maxStable = Math.max(2, Math.min(20, parseInt(stableInput.value, 10) || DEFAULTS.maxStable));
  const includeThoughts = thoughtsInput.checked;

  delayInput.value = delayMs;
  stableInput.value = maxStable;

  chrome.storage.local.set({ delayMs, maxStable, includeThoughts }, () => {
    setStatus(t('statusSaved', [String(delayMs), String(maxStable)]));
  });
});

function sendToActiveTab(message) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    if (!tab || !tab.id) {
      setStatus(t('statusNoTab'), true);
      return;
    }
    chrome.tabs.sendMessage(tab.id, message, (res) => {
      if (chrome.runtime.lastError) {
        setStatus(t('statusWrongPage'), true);
        return;
      }
      if (res && res.message) {
        setStatus(res.message, !res.ok);
      }
    });
  });
}

loadBtn.addEventListener('click', () => sendToActiveTab({ type: 'TOGGLE_LOAD' }));
exportBtn.addEventListener('click', () => sendToActiveTab({ type: 'EXPORT_MD' }));