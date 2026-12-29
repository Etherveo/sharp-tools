const SUCCESS_AUTO_CLOSE_MS = 1100;
const JOB_POLL_INTERVAL_MS = 600;
const MAX_PREVIEW_ROWS = 50;

const SUPPORTED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'avif', 'tif', 'tiff', 'gif']);
const SUPPORTED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/tiff',
  'image/gif',
]);

const FALLBACK_RESOLUTION_PRESETS = [
  { name: '224x224', width: 224, height: 224, label: 'Square 224x224' },
  { name: 'avatar-128', width: 128, height: 128, label: 'Avatar 128x128' },
  { name: '480p', width: 854, height: 480, label: 'SD 480p (854x480)' },
  { name: '720p', width: 1280, height: 720, label: 'HD 720p (1280x720)' },
  { name: '1080p', width: 1920, height: 1080, label: 'Full HD 1080p (1920x1080)' },
  { name: '1440p', width: 2560, height: 1440, label: 'QHD 1440p (2560x1440)' },
  { name: '4K', width: 3840, height: 2160, label: 'UHD 4K (3840x2160)' },
  { name: 'banner-1280', width: 1280, height: 720, label: 'Banner 1280x720' },
];

const FALLBACK_PROCESSING_PRESETS = [
  {
    name: 'thumb-224',
    description: 'Thumbnail 224x224 cover ke WebP (q80)',
    options: { mode: 'resize-convert', resolution: { preset: '224x224', fit: 'cover' }, format: 'webp', quality: 80 },
  },
  {
    name: 'resize-224-only',
    description: 'Resize 224x224 cover dengan format asli',
    options: { mode: 'resize-only', resolution: { preset: '224x224', fit: 'cover' }, format: 'original' },
  },
  {
    name: 'convert-webp',
    description: 'Konversi gambar ke WebP (q80) tanpa resize',
    options: { mode: 'convert-only', format: 'webp', quality: 80 },
  },
  {
    name: 'convert-avif',
    description: 'Konversi gambar ke AVIF (q65) tanpa resize',
    options: { mode: 'convert-only', format: 'avif', quality: 65 },
  },
  {
    name: 'optimize-web',
    description: 'Optimasi format asli (q82) dan hapus metadata',
    options: { mode: 'optimize-only', format: 'original', quality: 82, manipulations: { stripMetadata: true } },
  },
  {
    name: 'avatar-128-webp',
    description: 'Avatar 128x128 cover ke WebP (q82)',
    options: { mode: 'resize-convert', resolution: { preset: 'avatar-128', fit: 'cover' }, format: 'webp', quality: 82 },
  },
  {
    name: 'hd-720p-webp',
    description: 'Fit inside 1280x720 ke WebP (q82)',
    options: { mode: 'resize-convert', resolution: { preset: '720p', fit: 'inside' }, format: 'webp', quality: 82 },
  },
  {
    name: 'fullhd-1080p-jpeg',
    description: 'Fit inside 1920x1080 ke JPEG (q85)',
    options: { mode: 'resize-convert', resolution: { preset: '1080p', fit: 'inside' }, format: 'jpeg', quality: 85 },
  },
  {
    name: 'banner-1280-webp',
    description: 'Banner 1280x720 cover ke WebP (q82)',
    options: { mode: 'resize-convert', resolution: { preset: 'banner-1280', fit: 'cover' }, format: 'webp', quality: 82 },
  },
];

const appState = {
  driveAuth: null,
  localInfo: null,
  resolutionPresets: FALLBACK_RESOLUTION_PRESETS,
  processingPresets: FALLBACK_PROCESSING_PRESETS,
  activeTab: 'local',
  activePollTimer: null,
  modalAutoCloseTimer: null,
  modalState: 'idle',
  selectedUploadFiles: [],
  uploadOrigObjectUrl: null,
  uploadOutObjectUrl: null,
  uploadBatchZipUrl: null,
  lastLocalOutputDir: '',
  folderBrowser: {
    targetInputId: null,
    currentDir: '',
    parentDir: null,
  },
};

function byId(id) {
  return document.getElementById(id);
}

function clearElement(el) {
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

function formatBytes(bytes) {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(num) / Math.log(1024)), units.length - 1);
  const value = num / Math.pow(1024, idx);
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

function formatPercent(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return '0%';
  }
  return `${num.toFixed(1)}%`;
}

function formatDuration(ms) {
  const num = Number(ms);
  if (!Number.isFinite(num) || num < 0) {
    return '0 ms';
  }
  if (num < 1000) {
    return `${Math.round(num)} ms`;
  }
  return `${(num / 1000).toFixed(2)} dtk`;
}

function safeExternalUrl(raw) {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return null;
  }
  try {
    const parsed = new URL(raw, window.location.origin);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

function authModeLabel(mode) {
  switch (mode) {
    case 'service-account':
      return 'Service Account';
    case 'oauth':
      return 'OAuth2';
    case 'api-key':
      return 'API Key';
    default:
      return 'Belum dikonfigurasi';
  }
}

function extractApiError(payload, fallbackMessage) {
  if (payload && typeof payload === 'object') {
    if (payload.error && typeof payload.error === 'object' && typeof payload.error.message === 'string') {
      return payload.error.message;
    }
    if (typeof payload.message === 'string' && payload.message.trim().length > 0) {
      return payload.message;
    }
  }
  return fallbackMessage;
}

async function readJsonSafe(response) {
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function revokeUrl(key) {
  if (appState[key]) {
    URL.revokeObjectURL(appState[key]);
    appState[key] = null;
  }
}

function isSupportedClientImage(file) {
  if (!file) return false;
  if (file.type && SUPPORTED_MIME_TYPES.has(file.type.toLowerCase())) {
    return true;
  }
  const dotIdx = file.name.lastIndexOf('.');
  if (dotIdx >= 0) {
    const ext = file.name.slice(dotIdx + 1).toLowerCase();
    return SUPPORTED_EXTENSIONS.has(ext);
  }
  return false;
}

function quoteCliArg(value) {
  const str = String(value ?? '');
  return `"${str.replace(/"/g, '\\"')}"`;
}

async function copyTextSafe(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(textarea);
  return ok;
}

function createFolderSvg() {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svgNS, 'path');
  path.setAttribute('d', 'M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z');
  svg.appendChild(path);
  return svg;
}

/* ---------- Single Status Modal Controller ---------- */

const modalEl = byId('status-modal');
const modalTitleEl = byId('status-modal-title');
const modalMessageEl = byId('status-modal-message');
const modalProgressEl = byId('status-modal-progress');
const modalProgressFillEl = byId('status-modal-progress-fill');
const modalProgressTextEl = byId('status-modal-progress-text');
const modalCountdownEl = byId('status-modal-countdown');
const modalCountdownBarEl = byId('status-modal-countdown-bar');
const modalActionsEl = byId('status-modal-actions');
const modalCloseBtn = byId('status-modal-close');

function clearModalTimer() {
  if (appState.modalAutoCloseTimer !== null) {
    window.clearTimeout(appState.modalAutoCloseTimer);
    appState.modalAutoCloseTimer = null;
  }
}

function hideStatusModal() {
  clearModalTimer();
  appState.modalState = 'idle';
  modalCountdownBarEl.classList.remove('is-running');
  modalCountdownEl.hidden = true;
  modalProgressEl.hidden = true;
  modalActionsEl.hidden = true;
  modalEl.hidden = true;
}

function setStatusModal(state, title, message, options = {}) {
  clearModalTimer();
  appState.modalState = state;
  modalEl.dataset.state = state;
  modalTitleEl.textContent = title;
  modalMessageEl.textContent = message;

  if (typeof options.percent === 'number' && state === 'processing') {
    const pct = Math.max(0, Math.min(100, Math.round(options.percent)));
    modalProgressEl.hidden = false;
    modalProgressFillEl.style.width = `${pct}%`;
    modalProgressTextEl.textContent = options.progressText || `${pct}%`;
  } else {
    modalProgressEl.hidden = true;
  }

  modalCountdownBarEl.classList.remove('is-running');
  modalCountdownEl.hidden = true;

  if (state === 'processing') {
    modalActionsEl.hidden = true;
  } else if (state === 'success') {
    modalActionsEl.hidden = true;
    modalCountdownEl.hidden = false;
    void modalCountdownBarEl.offsetWidth;
    modalCountdownBarEl.classList.add('is-running');
    appState.modalAutoCloseTimer = window.setTimeout(() => {
      if (appState.modalState === 'success') {
        hideStatusModal();
      }
    }, SUCCESS_AUTO_CLOSE_MS);
  } else {
    modalActionsEl.hidden = false;
    window.setTimeout(() => {
      if (!modalEl.hidden && (appState.modalState === 'warning' || appState.modalState === 'error')) {
        modalCloseBtn.focus();
      }
    }, 0);
  }

  modalEl.hidden = false;
}

function updateProcessingModalProgress(message, percent, progressText) {
  if (appState.modalState !== 'processing' || modalEl.hidden) {
    return;
  }
  modalMessageEl.textContent = message;
  const pct = Math.max(0, Math.min(100, Math.round(percent)));
  modalProgressEl.hidden = false;
  modalProgressFillEl.style.width = `${pct}%`;
  modalProgressTextEl.textContent = progressText || `${pct}%`;
}

modalCloseBtn.addEventListener('click', () => {
  if (appState.modalState !== 'processing') {
    hideStatusModal();
  }
});

modalEl.addEventListener('click', (event) => {
  if (event.target === modalEl && appState.modalState !== 'processing') {
    hideStatusModal();
  }
});

/* ---------- Tabs ---------- */

function activateTab(tabName) {
  appState.activeTab = tabName;
  const buttons = document.querySelectorAll('.tab-button');
  const panels = {
    local: byId('panel-local'),
    upload: byId('panel-upload'),
    drive: byId('panel-drive'),
    presets: byId('panel-presets'),
  };

  buttons.forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  Object.entries(panels).forEach(([key, panel]) => {
    panel.hidden = key !== tabName;
  });
}

function initTabs() {
  document.querySelectorAll('.tab-button').forEach((btn) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
  });
}

/* ---------- Health, Local Info & Presets ---------- */

function updateDriveAuthBanner(driveAuth) {
  const banner = byId('drive-auth-banner');
  const titleEl = byId('drive-auth-banner-title');
  const textEl = byId('drive-auth-banner-text');
  const useZipBtn = byId('drive-use-zip-btn');
  const badge = byId('health-badge');
  const badgeText = byId('health-badge-text');

  badge.className = 'status-pill';

  if (!driveAuth || !driveAuth.configured || driveAuth.mode === 'none') {
    badge.classList.add('status-pill--warning');
    badgeText.textContent = 'Drive: Belum dikonfigurasi';
    banner.hidden = false;
    titleEl.textContent = 'Kredensial Google Drive belum dikonfigurasi';
    textEl.textContent =
      'Fitur Google Drive memerlukan Service Account, OAuth2, atau API Key di file .env. Tab Batch Folder Lokal dan Upload tetap dapat digunakan penuh.';
    useZipBtn.hidden = true;
    return;
  }

  if (driveAuth.canWrite) {
    badge.classList.add('status-pill--success');
    badgeText.textContent = `Drive: ${authModeLabel(driveAuth.mode)} · Baca/Tulis`;
    banner.hidden = true;
    return;
  }

  badge.classList.add('status-pill--warning');
  badgeText.textContent = `Drive: ${authModeLabel(driveAuth.mode)} · Baca saja`;
  banner.hidden = false;
  titleEl.textContent = 'Mode API Key hanya baca (read-only)';
  textEl.textContent =
    'Akses API Key hanya dapat membaca folder publik dan tidak bisa mengunggah hasil balik ke Google Drive. Pilih Target Output "Unduh sebagai arsip ZIP" agar hasil tetap tersimpan.';
  useZipBtn.hidden = false;
}

async function loadHealth() {
  const badge = byId('health-badge');
  const badgeText = byId('health-badge-text');
  try {
    const response = await fetch('/health', { headers: { Accept: 'application/json' } });
    const payload = await readJsonSafe(response);
    if (!response.ok || !payload?.data) {
      throw new Error(extractApiError(payload, 'Gagal membaca status server.'));
    }
    appState.driveAuth = payload.data.driveAuth || null;
    updateDriveAuthBanner(appState.driveAuth);
  } catch {
    badge.className = 'status-pill status-pill--error';
    badgeText.textContent = 'Server tidak terjangkau';
  }
}

async function loadLocalInfo() {
  try {
    const response = await fetch('/api/v1/local/info', { headers: { Accept: 'application/json' } });
    const payload = await readJsonSafe(response);
    if (!response.ok || !payload?.data) {
      return;
    }
    const info = payload.data;
    appState.localInfo = info;

    const inputEl = byId('local-input-dir');
    const outputEl = byId('local-output-dir');
    if (!inputEl.value.trim() && info.defaultSourceDir) {
      inputEl.value = info.defaultSourceDir;
    }
    if (!outputEl.value.trim() && info.defaultOutputDir) {
      outputEl.value = info.defaultOutputDir;
    }

    const concEl = byId('local-concurrency');
    if (info.maxConcurrency) {
      concEl.value = String(info.maxConcurrency);
    }

    const platformHint = byId('local-platform-hint');
    platformHint.textContent = `Platform: ${info.platform} · Maks concurrency: ${info.maxConcurrency}`;

    const rootsBtn = byId('folder-roots-btn');
    rootsBtn.hidden = info.platform !== 'win32';

    updateCliPreview();
  } catch {
    // Keep manual inputs available
  }
}

function populateResolutionSelect(selectEl, presets) {
  const previous = selectEl.value || '224x224';
  clearElement(selectEl);

  presets.forEach((preset) => {
    const opt = document.createElement('option');
    opt.value = preset.name;
    opt.textContent = `${preset.name} (${preset.width}x${preset.height})`;
    selectEl.appendChild(opt);
  });

  const customOpt = document.createElement('option');
  customOpt.value = 'custom';
  customOpt.textContent = 'Custom (Lebar / Tinggi / Skala)';
  selectEl.appendChild(customOpt);

  const hasPrevious = Array.from(selectEl.options).some((opt) => opt.value === previous);
  selectEl.value = hasPrevious ? previous : '224x224';
}

async function loadPresets() {
  try {
    const response = await fetch('/api/v1/images/presets', { headers: { Accept: 'application/json' } });
    const payload = await readJsonSafe(response);
    if (response.ok && payload?.data) {
      if (Array.isArray(payload.data.resolutionPresets) && payload.data.resolutionPresets.length > 0) {
        appState.resolutionPresets = payload.data.resolutionPresets;
      }
      if (Array.isArray(payload.data.processingPresets) && payload.data.processingPresets.length > 0) {
        appState.processingPresets = payload.data.processingPresets;
      }
    }
  } catch {
    // Fallback preset definitions remain active
  }

  populateResolutionSelect(byId('local-preset'), appState.resolutionPresets);
  populateResolutionSelect(byId('upload-preset'), appState.resolutionPresets);
  populateResolutionSelect(byId('drive-preset'), appState.resolutionPresets);
  renderPresetGallery();
  updateCliPreview();
}

/* ---------- Shared Processing Control Binding ---------- */

function getSelectedMode(scope) {
  const checked = document.querySelector(`input[name="${scope}Mode"]:checked`);
  return checked ? checked.value : 'resize-convert';
}

function setSelectedMode(scope, mode) {
  const radio = document.querySelector(`input[name="${scope}Mode"][value="${mode}"]`);
  if (radio) {
    radio.checked = true;
  }
}

function syncBackgroundVisibility(scope) {
  const fitEl = byId(`${scope}-fit`);
  const wrap = byId(`${scope}-background-wrap`);
  wrap.hidden = fitEl.value !== 'contain';
}

function syncModeControls(scope) {
  const mode = getSelectedMode(scope);
  const disableResolution = mode === 'convert-only' || mode === 'optimize-only';
  const disableFormat = mode === 'resize-only' || mode === 'optimize-only';

  const group = document.querySelector(`.mode-grid[data-scope="${scope}"]`);
  if (group) {
    group.querySelectorAll('.mode-card').forEach((card) => {
      const radio = card.querySelector('input[type="radio"]');
      card.classList.toggle('is-selected', Boolean(radio && radio.checked));
    });
  }

  const resContainer = byId(`${scope}-resolution-controls`);
  const resNote = byId(`${scope}-resolution-note`);
  const resIds = [
    'preset',
    'scale',
    'width',
    'height',
    'fit',
    'position',
    'background-picker',
    'background-text',
    'without-enlargement',
  ];
  resIds.forEach((suffix) => {
    const el = byId(`${scope}-${suffix}`);
    if (el) {
      el.disabled = disableResolution;
    }
  });
  resContainer.classList.toggle('is-disabled', disableResolution);
  if (disableResolution) {
    resNote.textContent = `Mode ${mode}: resolusi dinonaktifkan, dimensi asli dipertahankan.`;
    resNote.classList.add('is-notice');
  } else {
    resNote.textContent = 'Preset default adalah 224x224 dengan fit cover.';
    resNote.classList.remove('is-notice');
  }

  const formatSelect = byId(`${scope}-format`);
  const losslessCheck = byId(`${scope}-lossless`);
  const formatNote = byId(`${scope}-format-note`);
  formatSelect.disabled = disableFormat;
  losslessCheck.disabled = disableFormat;

  if (disableFormat) {
    formatNote.textContent = `Mode ${mode}: format asli dipertahankan otomatis.`;
    formatNote.classList.add('is-notice');
  } else {
    formatNote.textContent = 'Atur format output, kualitas kompresi, dan opsi encoding.';
    formatNote.classList.remove('is-notice');
  }

  syncBackgroundVisibility(scope);
}

function bindSharedFormControls(scope, onChangeCallback) {
  const notify = () => {
    if (typeof onChangeCallback === 'function') {
      onChangeCallback();
    }
  };

  document.querySelectorAll(`input[name="${scope}Mode"]`).forEach((radio) => {
    radio.addEventListener('change', () => {
      syncModeControls(scope);
      notify();
    });
  });

  const presetEl = byId(`${scope}-preset`);
  const scaleEl = byId(`${scope}-scale`);
  const widthEl = byId(`${scope}-width`);
  const heightEl = byId(`${scope}-height`);
  const fitEl = byId(`${scope}-fit`);
  const bgPicker = byId(`${scope}-background-picker`);
  const bgText = byId(`${scope}-background-text`);
  const qualityEl = byId(`${scope}-quality`);
  const qualityValEl = byId(`${scope}-quality-value`);

  presetEl.addEventListener('change', () => {
    if (presetEl.value !== 'custom') {
      scaleEl.value = '';
      widthEl.value = '';
      heightEl.value = '';
    }
    notify();
  });

  [scaleEl, widthEl, heightEl].forEach((input) => {
    input.addEventListener('input', () => {
      if (input.value.trim().length > 0 && presetEl.value !== 'custom') {
        presetEl.value = 'custom';
      }
      notify();
    });
  });

  fitEl.addEventListener('change', () => {
    syncBackgroundVisibility(scope);
    notify();
  });

  bgPicker.addEventListener('input', () => {
    bgText.value = bgPicker.value;
    notify();
  });

  bgText.addEventListener('input', () => {
    if (/^#[0-9a-fA-F]{6}$/.test(bgText.value.trim())) {
      bgPicker.value = bgText.value.trim();
    }
    notify();
  });

  qualityEl.addEventListener('input', () => {
    qualityValEl.textContent = qualityEl.value;
    notify();
  });

  syncModeControls(scope);
}

function readProcessingParams(scope, includeManipulations) {
  const mode = getSelectedMode(scope);
  const disableResolution = mode === 'convert-only' || mode === 'optimize-only';
  const disableFormat = mode === 'resize-only' || mode === 'optimize-only';

  const params = {
    mode,
    quality: Number(byId(`${scope}-quality`).value),
  };

  const effortRaw = byId(`${scope}-effort`).value.trim();
  if (effortRaw !== '') {
    const effort = Number(effortRaw);
    if (!Number.isInteger(effort) || effort < 0 || effort > 10) {
      throw new Error('Effort harus berupa bilangan bulat antara 0 sampai 10.');
    }
    params.effort = effort;
  }

  if (!disableFormat) {
    params.format = byId(`${scope}-format`).value;
    params.lossless = byId(`${scope}-lossless`).checked;
  } else {
    params.format = 'original';
  }

  if (!disableResolution) {
    const preset = byId(`${scope}-preset`).value;
    const scaleRaw = byId(`${scope}-scale`).value.trim();
    const widthRaw = byId(`${scope}-width`).value.trim();
    const heightRaw = byId(`${scope}-height`).value.trim();

    if (preset && preset !== 'custom') {
      params.preset = preset;
    } else if (scaleRaw !== '') {
      const scale = Number(scaleRaw);
      if (!Number.isFinite(scale) || scale < 1 || scale > 1000) {
        throw new Error('Skala persen harus di antara 1 sampai 1000.');
      }
      params.scale = scale;
    } else {
      if (widthRaw !== '') {
        const width = Number(widthRaw);
        if (!Number.isInteger(width) || width < 1 || width > 16384) {
          throw new Error('Lebar custom harus antara 1 sampai 16384 px.');
        }
        params.width = width;
      }
      if (heightRaw !== '') {
        const height = Number(heightRaw);
        if (!Number.isInteger(height) || height < 1 || height > 16384) {
          throw new Error('Tinggi custom harus antara 1 sampai 16384 px.');
        }
        params.height = height;
      }
      if (params.width === undefined && params.height === undefined) {
        params.preset = '224x224';
      }
    }

    params.fit = byId(`${scope}-fit`).value;
    params.position = byId(`${scope}-position`).value;
    params.withoutEnlargement = byId(`${scope}-without-enlargement`).checked;

    if (params.fit === 'contain') {
      const bg = byId(`${scope}-background-text`).value.trim();
      if (bg) {
        params.background = bg;
      }
    }
  }

  if (includeManipulations) {
    params.autoRotate = byId(`${scope}-auto-rotate`).checked;
    params.grayscale = byId(`${scope}-grayscale`).checked;
    params.flip = byId(`${scope}-flip`).checked;
    params.flop = byId(`${scope}-flop`).checked;
    params.keepMetadata = byId(`${scope}-keep-metadata`).checked;

    const blurRaw = byId(`${scope}-blur`).value.trim();
    if (blurRaw !== '') {
      const blur = Number(blurRaw);
      if (!Number.isFinite(blur) || blur < 0.3 || blur > 1000) {
        throw new Error('Blur sigma harus berada antara 0.3 sampai 1000.');
      }
      params.blur = blur;
    }

    const sharpenCheck = byId(`${scope}-sharpen-check`).checked;
    const sharpenSigmaRaw = byId(`${scope}-sharpen-sigma`).value.trim();
    if (sharpenSigmaRaw !== '') {
      const sharpenSigma = Number(sharpenSigmaRaw);
      if (!Number.isFinite(sharpenSigma) || sharpenSigma <= 0 || sharpenSigma > 100) {
        throw new Error('Sharpen sigma harus berada antara 0.1 sampai 100.');
      }
      params.sharpen = sharpenSigma;
    } else if (sharpenCheck) {
      params.sharpen = true;
    }
  }

  return params;
}

function applyPresetToScope(scope, preset, kind) {
  if (kind === 'resolution') {
    const currentMode = getSelectedMode(scope);
    if (currentMode === 'convert-only' || currentMode === 'optimize-only') {
      setSelectedMode(scope, 'resize-convert');
    }
    byId(`${scope}-preset`).value = preset.name;
    byId(`${scope}-scale`).value = '';
    byId(`${scope}-width`).value = '';
    byId(`${scope}-height`).value = '';
    syncModeControls(scope);
    if (scope === 'local') {
      updateCliPreview();
    }
    activateTab(scope);
    setStatusModal('success', 'Preset resolusi diterapkan', `${preset.name} (${preset.width}x${preset.height}) diterapkan ke ${scope === 'local' ? 'Batch Folder Lokal' : 'Upload & Batch ZIP'}.`);
    return;
  }

  const opts = preset.options || {};
  setSelectedMode(scope, opts.mode || 'resize-convert');

  if (opts.resolution && typeof opts.resolution === 'object') {
    if (opts.resolution.preset) {
      byId(`${scope}-preset`).value = opts.resolution.preset;
      byId(`${scope}-scale`).value = '';
      byId(`${scope}-width`).value = '';
      byId(`${scope}-height`).value = '';
    } else if (opts.resolution.width || opts.resolution.height) {
      byId(`${scope}-preset`).value = 'custom';
      byId(`${scope}-width`).value = opts.resolution.width ? String(opts.resolution.width) : '';
      byId(`${scope}-height`).value = opts.resolution.height ? String(opts.resolution.height) : '';
      byId(`${scope}-scale`).value = '';
    }
    if (opts.resolution.fit) {
      byId(`${scope}-fit`).value = opts.resolution.fit;
    }
    if (opts.resolution.position) {
      byId(`${scope}-position`).value = opts.resolution.position;
    }
    if (opts.resolution.background) {
      byId(`${scope}-background-text`).value = opts.resolution.background;
      if (/^#[0-9a-fA-F]{6}$/.test(opts.resolution.background)) {
        byId(`${scope}-background-picker`).value = opts.resolution.background;
      }
    }
    byId(`${scope}-without-enlargement`).checked = Boolean(opts.resolution.withoutEnlargement);
  }

  if (opts.format && opts.format !== 'original') {
    byId(`${scope}-format`).value = opts.format;
  }
  if (typeof opts.quality === 'number') {
    byId(`${scope}-quality`).value = String(opts.quality);
    byId(`${scope}-quality-value`).textContent = String(opts.quality);
  }
  byId(`${scope}-lossless`).checked = Boolean(opts.lossless);
  byId(`${scope}-effort`).value = typeof opts.effort === 'number' ? String(opts.effort) : '';

  const manip = opts.manipulations || {};
  byId(`${scope}-auto-rotate`).checked = manip.autoRotate !== false;
  byId(`${scope}-grayscale`).checked = Boolean(manip.grayscale);
  byId(`${scope}-flip`).checked = Boolean(manip.flip);
  byId(`${scope}-flop`).checked = Boolean(manip.flop);
  if (manip.keepMetadata !== undefined) {
    byId(`${scope}-keep-metadata`).checked = Boolean(manip.keepMetadata);
  } else if (manip.stripMetadata !== undefined) {
    byId(`${scope}-keep-metadata`).checked = !manip.stripMetadata;
  } else {
    byId(`${scope}-keep-metadata`).checked = false;
  }
  byId(`${scope}-blur`).value = typeof manip.blur === 'number' ? String(manip.blur) : '';
  if (typeof manip.sharpen === 'number') {
    byId(`${scope}-sharpen-check`).checked = true;
    byId(`${scope}-sharpen-sigma`).value = String(manip.sharpen);
  } else {
    byId(`${scope}-sharpen-check`).checked = Boolean(manip.sharpen);
    byId(`${scope}-sharpen-sigma`).value = '';
  }

  syncModeControls(scope);
  if (scope === 'local') {
    updateCliPreview();
  }
  activateTab(scope);
  setStatusModal('success', 'Preset diterapkan', `Preset "${preset.name}" berhasil diisi ke ${scope === 'local' ? 'Batch Folder Lokal' : 'Upload & Batch ZIP'}.`);
}

/* ---------- Live CLI Command Preview ---------- */

function buildLocalCliCommand() {
  const inputDir = byId('local-input-dir').value.trim() || './input';
  const outputDir = byId('local-output-dir').value.trim() || './output';
  const mode = getSelectedMode('local');
  const disableResolution = mode === 'convert-only' || mode === 'optimize-only';
  const disableFormat = mode === 'resize-only' || mode === 'optimize-only';

  const parts = ['npm start -- batch', quoteCliArg(inputDir), quoteCliArg(outputDir), `--mode ${mode}`];

  if (!disableResolution) {
    const preset = byId('local-preset').value;
    const scaleRaw = byId('local-scale').value.trim();
    const widthRaw = byId('local-width').value.trim();
    const heightRaw = byId('local-height').value.trim();

    if (preset && preset !== 'custom') {
      parts.push(`--preset ${preset}`);
    } else if (scaleRaw !== '') {
      parts.push(`--scale ${scaleRaw}`);
    } else {
      if (widthRaw !== '') {
        parts.push(`--width ${widthRaw}`);
      }
      if (heightRaw !== '') {
        parts.push(`--height ${heightRaw}`);
      }
      if (widthRaw === '' && heightRaw === '') {
        parts.push('--preset 224x224');
      }
    }

    const fit = byId('local-fit').value;
    parts.push(`--fit ${fit}`);

    const position = byId('local-position').value;
    if (position && position !== 'center') {
      parts.push(`--position ${position}`);
    }

    if (fit === 'contain') {
      const bg = byId('local-background-text').value.trim();
      if (bg) {
        parts.push(`--background ${quoteCliArg(bg)}`);
      }
    }

    if (byId('local-without-enlargement').checked) {
      parts.push('--without-enlargement');
    }
  }

  if (!disableFormat) {
    parts.push(`--format ${byId('local-format').value}`);
    if (byId('local-lossless').checked) {
      parts.push('--lossless');
    }
  }

  parts.push(`--quality ${byId('local-quality').value}`);

  const effortRaw = byId('local-effort').value.trim();
  if (effortRaw !== '') {
    parts.push(`--effort ${effortRaw}`);
  }

  if (!byId('local-auto-rotate').checked) {
    parts.push('--no-auto-rotate');
  }
  if (byId('local-grayscale').checked) {
    parts.push('--grayscale');
  }
  if (byId('local-flip').checked) {
    parts.push('--flip');
  }
  if (byId('local-flop').checked) {
    parts.push('--flop');
  }
  if (byId('local-keep-metadata').checked) {
    parts.push('--keep-metadata');
  }

  const blurRaw = byId('local-blur').value.trim();
  if (blurRaw !== '') {
    parts.push(`--blur ${blurRaw}`);
  }

  const sharpenSigmaRaw = byId('local-sharpen-sigma').value.trim();
  if (sharpenSigmaRaw !== '') {
    parts.push(`--sharpen ${sharpenSigmaRaw}`);
  } else if (byId('local-sharpen-check').checked) {
    parts.push('--sharpen');
  }

  if (byId('local-recursive').checked) {
    parts.push('--recursive');
  }

  const concurrencyRaw = byId('local-concurrency').value.trim();
  if (concurrencyRaw !== '') {
    parts.push(`--concurrency ${concurrencyRaw}`);
  }

  const suffix = byId('local-suffix').value.trim();
  if (suffix !== '') {
    parts.push(`--suffix ${quoteCliArg(suffix)}`);
  }

  if (byId('local-skip-existing').checked) {
    parts.push('--skip-existing');
  }
  if (byId('local-overwrite').checked) {
    parts.push('--overwrite');
  }
  if (byId('local-dry-run').checked) {
    parts.push('--dry-run');
  }

  return parts.join(' ');
}

function updateCliPreview() {
  byId('cli-preview-text').textContent = buildLocalCliCommand();
}

/* ---------- Folder Browser Modal ---------- */

const folderModalEl = byId('folder-modal');
const folderPathEl = byId('folder-current-path');
const folderListEl = byId('folder-dir-list');
const folderUpBtn = byId('folder-up-btn');
const folderRootsBtn = byId('folder-roots-btn');
const folderSelectBtn = byId('folder-select-btn');
const folderStatEl = byId('folder-image-stat');
const folderErrorEl = byId('folder-modal-error');
const folderSampleWrap = byId('folder-sample-wrap');
const folderSampleList = byId('folder-sample-list');

function closeFolderModal() {
  folderModalEl.hidden = true;
  appState.folderBrowser.targetInputId = null;
}

async function browseDirectory(dirPath) {
  folderErrorEl.hidden = true;
  folderUpBtn.disabled = true;
  folderSelectBtn.disabled = true;
  clearElement(folderListEl);

  const loadingLi = document.createElement('li');
  loadingLi.className = 'folder-item-empty';
  loadingLi.textContent = 'Memuat daftar folder...';
  folderListEl.appendChild(loadingLi);

  try {
    const body = dirPath ? { dirPath } : {};
    const response = await fetch('/api/v1/local/browse-dir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await readJsonSafe(response);
    if (!response.ok || !payload?.data) {
      throw new Error(extractApiError(payload, 'Gagal membuka direktori lokal.'));
    }

    const data = payload.data;
    appState.folderBrowser.currentDir = data.currentDir;
    appState.folderBrowser.parentDir = data.parentDir ?? null;

    const isRoots = data.currentDir === '__ROOTS__';
    folderPathEl.textContent = isRoots ? 'Daftar Drive Sistem' : data.currentDir;
    folderUpBtn.disabled = data.parentDir === null || data.parentDir === undefined;
    folderSelectBtn.disabled = isRoots;
    folderStatEl.textContent = isRoots ? 'Pilih drive' : `${data.imageCount ?? 0} gambar`;

    clearElement(folderListEl);
    const dirs = Array.isArray(data.directories) ? data.directories : [];
    if (dirs.length === 0) {
      const emptyLi = document.createElement('li');
      emptyLi.className = 'folder-item-empty';
      emptyLi.textContent = 'Tidak ada subfolder di lokasi ini.';
      folderListEl.appendChild(emptyLi);
    } else {
      dirs.forEach((dir) => {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'folder-item-btn';
        btn.appendChild(createFolderSvg());
        const label = document.createElement('span');
        label.textContent = dir.name;
        btn.appendChild(label);
        btn.addEventListener('click', () => {
          void browseDirectory(dir.path);
        });
        li.appendChild(btn);
        folderListEl.appendChild(li);
      });
    }

    const samples = Array.isArray(data.sampleImages) ? data.sampleImages : [];
    clearElement(folderSampleList);
    if (samples.length > 0 && !isRoots) {
      folderSampleWrap.hidden = false;
      samples.forEach((img) => {
        const li = document.createElement('li');
        li.className = 'folder-sample-chip';
        li.textContent = `${img.name} (${formatBytes(img.size)})`;
        folderSampleList.appendChild(li);
      });
    } else {
      folderSampleWrap.hidden = true;
    }
  } catch (error) {
    clearElement(folderListEl);
    folderErrorEl.textContent = error instanceof Error ? error.message : 'Direktori tidak dapat diakses.';
    folderErrorEl.hidden = false;
    folderUpBtn.disabled = appState.folderBrowser.parentDir === null;
    folderSelectBtn.disabled = !appState.folderBrowser.currentDir || appState.folderBrowser.currentDir === '__ROOTS__';
  }
}

function openFolderModal(targetInputId, titleText) {
  appState.folderBrowser.targetInputId = targetInputId;
  byId('folder-modal-title').textContent = titleText;
  const initialDir = byId(targetInputId).value.trim() || appState.localInfo?.cwd || '';
  folderModalEl.hidden = false;
  void browseDirectory(initialDir);
}

function initFolderModal() {
  byId('folder-modal-x-btn').addEventListener('click', closeFolderModal);
  byId('folder-cancel-btn').addEventListener('click', closeFolderModal);
  folderModalEl.addEventListener('click', (event) => {
    if (event.target === folderModalEl) {
      closeFolderModal();
    }
  });

  folderUpBtn.addEventListener('click', () => {
    if (appState.folderBrowser.parentDir) {
      void browseDirectory(appState.folderBrowser.parentDir);
    }
  });

  folderRootsBtn.addEventListener('click', () => {
    void browseDirectory('__ROOTS__');
  });

  folderSelectBtn.addEventListener('click', () => {
    const targetId = appState.folderBrowser.targetInputId;
    const chosen = appState.folderBrowser.currentDir;
    if (targetId && chosen && chosen !== '__ROOTS__') {
      byId(targetId).value = chosen;
      updateCliPreview();
    }
    closeFolderModal();
  });
}

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') {
    return;
  }
  if (!modalEl.hidden && appState.modalState !== 'processing') {
    hideStatusModal();
    return;
  }
  if (!folderModalEl.hidden && modalEl.hidden) {
    closeFolderModal();
  }
});

/* ---------- Tab 1: Batch Folder Lokal ---------- */

function renderLocalScanResult(data) {
  byId('local-scan-empty').hidden = true;
  byId('local-scan-content').hidden = false;

  const badge = byId('local-scan-badge');
  const count = data.imageCount ?? 0;
  badge.className = count > 0 ? 'badge badge--success' : 'badge badge--warning';
  badge.textContent = count > 0 ? `${count} gambar` : 'Kosong';

  byId('local-scan-count').textContent = String(count);
  byId('local-scan-size').textContent = formatBytes(data.totalBytes ?? 0);
  byId('local-scan-dir').textContent = `${data.inputDir}${data.recursive ? ' (rekursif)' : ' (level atas saja)'}`;

  const tbody = byId('local-scan-files');
  clearElement(tbody);

  const files = Array.isArray(data.files) ? data.files : [];
  if (files.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 2;
    td.textContent = 'Tidak ditemukan file gambar yang didukung pada folder ini.';
    tr.appendChild(td);
    tbody.appendChild(tr);
  } else {
    files.slice(0, MAX_PREVIEW_ROWS).forEach((file) => {
      const tr = document.createElement('tr');
      const pathTd = document.createElement('td');
      pathTd.textContent = file.relativePath;
      const sizeTd = document.createElement('td');
      sizeTd.className = 'col-num tabular';
      sizeTd.textContent = formatBytes(file.size);
      tr.appendChild(pathTd);
      tr.appendChild(sizeTd);
      tbody.appendChild(tr);
    });
  }

  const moreEl = byId('local-scan-more');
  if (count > MAX_PREVIEW_ROWS) {
    moreEl.hidden = false;
    moreEl.textContent = `Menampilkan ${Math.min(MAX_PREVIEW_ROWS, files.length)} sampel pertama dari ${count} gambar.`;
  } else {
    moreEl.hidden = true;
  }
}

async function handleScanLocalFolder() {
  const inputDir = byId('local-input-dir').value.trim();
  const outputDir = byId('local-output-dir').value.trim();
  const recursive = byId('local-recursive').checked;

  if (!inputDir) {
    setStatusModal('warning', 'Folder input kosong', 'Pilih atau isi path folder input terlebih dahulu.');
    return;
  }

  const scanBtn = byId('local-scan-btn');
  scanBtn.disabled = true;
  setStatusModal('processing', 'Memindai folder lokal...', 'Menghitung gambar dan ukuran total di direktori sumber.');

  try {
    const body = { inputDir, recursive };
    if (outputDir) {
      body.outputDir = outputDir;
    }
    const response = await fetch('/api/v1/local/scan-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await readJsonSafe(response);
    if (!response.ok || !payload?.data) {
      throw new Error(extractApiError(payload, 'Gagal memindai folder lokal.'));
    }

    renderLocalScanResult(payload.data);
    const count = payload.data.imageCount ?? 0;
    if (count === 0) {
      setStatusModal('warning', 'Tidak ada gambar ditemukan', 'Folder yang dipilih tidak memiliki file gambar yang didukung.');
    } else {
      setStatusModal('success', 'Pemindaian selesai', `Ditemukan ${count} gambar (${formatBytes(payload.data.totalBytes)}).`);
    }
  } catch (error) {
    const badge = byId('local-scan-badge');
    badge.className = 'badge badge--error';
    badge.textContent = 'Gagal';
    setStatusModal('error', 'Pemindaian gagal', error instanceof Error ? error.message : 'Terjadi kesalahan saat memindai folder.');
  } finally {
    scanBtn.disabled = false;
  }
}

function renderLocalBatchResult(data) {
  byId('local-result-empty').hidden = true;
  byId('local-result-content').hidden = false;

  const succeeded = data.succeeded ?? 0;
  const skipped = data.skipped ?? 0;
  const failed = data.failed ?? 0;
  const dryRun = Boolean(data.dryRun);

  byId('local-sum-succeeded').textContent = String(succeeded);
  byId('local-sum-skipped').textContent = String(skipped);
  byId('local-sum-failed').textContent = String(failed);
  byId('local-sum-duration').textContent = formatDuration(data.durationMs ?? 0);
  byId('local-result-output-path').textContent = data.outputDir || '-';
  appState.lastLocalOutputDir = data.outputDir || '';

  const badge = byId('local-result-badge');
  const noteEl = byId('local-result-note');
  if (succeeded === 0 && failed > 0) {
    badge.className = 'badge badge--error';
    badge.textContent = 'Gagal';
  } else if (dryRun) {
    badge.className = 'badge badge--warning';
    badge.textContent = 'Dry Run';
  } else if (failed > 0 || skipped > 0) {
    badge.className = 'badge badge--warning';
    badge.textContent = 'Selesai dengan catatan';
  } else {
    badge.className = 'badge badge--success';
    badge.textContent = 'Selesai';
  }

  if (dryRun) {
    noteEl.hidden = false;
    noteEl.textContent = 'Mode dry run aktif: tidak ada file yang ditulis ke folder output.';
  } else {
    noteEl.hidden = true;
  }

  byId('local-open-output-btn').disabled = !appState.lastLocalOutputDir;
}

async function handleOpenOutputFolder() {
  const folderPath = appState.lastLocalOutputDir || byId('local-output-dir').value.trim();
  if (!folderPath) {
    setStatusModal('warning', 'Folder output kosong', 'Tentukan folder output terlebih dahulu.');
    return;
  }

  const btn = byId('local-open-output-btn');
  btn.disabled = true;
  setStatusModal('processing', 'Membuka folder output...', folderPath);

  try {
    const response = await fetch('/api/v1/local/open-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ folderPath }),
    });
    const payload = await readJsonSafe(response);
    if (!response.ok || !payload?.data) {
      throw new Error(extractApiError(payload, 'Gagal membuka folder output di sistem operasi.'));
    }
    setStatusModal('success', 'Folder dibuka', payload.data.folderPath || folderPath);
  } catch (error) {
    setStatusModal('error', 'Gagal membuka folder', error instanceof Error ? error.message : 'Folder tidak dapat dibuka.');
  } finally {
    btn.disabled = false;
  }
}

async function handleLocalBatchSubmit(event) {
  event.preventDefault();

  const inputDir = byId('local-input-dir').value.trim();
  const outputDir = byId('local-output-dir').value.trim();
  if (!inputDir || !outputDir) {
    setStatusModal('warning', 'Path folder belum lengkap', 'Pastikan Folder Input dan Folder Output sudah diisi sebelum memproses.');
    return;
  }

  let processing;
  try {
    processing = readProcessingParams('local', true);
  } catch (error) {
    setStatusModal('warning', 'Parameter tidak valid', error instanceof Error ? error.message : 'Periksa kembali pengaturan Anda.');
    return;
  }

  const concurrencyRaw = byId('local-concurrency').value.trim();
  const concurrency = concurrencyRaw ? Number(concurrencyRaw) : 4;
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 64) {
    setStatusModal('warning', 'Concurrency tidak valid', 'Masukkan bilangan bulat antara 1 sampai 64.');
    return;
  }

  const body = {
    inputDir,
    outputDir,
    ...processing,
    recursive: byId('local-recursive').checked,
    concurrency,
    skipExisting: byId('local-skip-existing').checked,
    overwrite: byId('local-overwrite').checked,
    dryRun: byId('local-dry-run').checked,
  };

  const suffix = byId('local-suffix').value.trim();
  if (suffix) {
    body.suffix = suffix;
  }

  const submitBtn = byId('local-submit-btn');
  submitBtn.disabled = true;
  byId('local-result-badge').className = 'badge badge--info';
  byId('local-result-badge').textContent = 'Berjalan';

  setStatusModal('processing', 'Memproses folder lokal...', 'Engine Sharp sedang memproses gambar. Jangan tutup halaman ini sampai selesai.');

  try {
    const response = await fetch('/api/v1/local/batch-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await readJsonSafe(response);
    if (!response.ok || !payload?.data) {
      throw new Error(extractApiError(payload, 'Pemrosesan batch folder lokal gagal.'));
    }

    const result = payload.data;
    renderLocalBatchResult(result);

    const succeeded = result.succeeded ?? 0;
    const skipped = result.skipped ?? 0;
    const failed = result.failed ?? 0;
    const dur = formatDuration(result.durationMs ?? 0);

    if (succeeded === 0 && failed > 0) {
      setStatusModal('error', 'Batch gagal diproses', `${failed} file gagal diproses (${dur}). Periksa nama file dan izin folder.`);
    } else if (result.dryRun || failed > 0 || skipped > 0) {
      const parts = [`${succeeded} sukses`];
      if (skipped > 0) parts.push(`${skipped} dilewati`);
      if (failed > 0) parts.push(`${failed} gagal`);
      const dryNote = result.dryRun ? ' Mode dry run aktif, tidak ada file ditulis.' : '';
      setStatusModal('warning', result.dryRun ? 'Simulasi batch selesai' : 'Batch selesai dengan catatan', `${parts.join(', ')} dalam ${dur}.${dryNote}`);
    } else {
      setStatusModal('success', 'Batch folder selesai', `${succeeded} gambar selesai diproses dalam ${dur}.`);
    }
  } catch (error) {
    byId('local-result-badge').className = 'badge badge--error';
    byId('local-result-badge').textContent = 'Gagal';
    setStatusModal('error', 'Gagal memproses folder', error instanceof Error ? error.message : 'Terjadi kesalahan saat memproses batch lokal.');
  } finally {
    submitBtn.disabled = false;
  }
}

function initLocalSection() {
  bindSharedFormControls('local', updateCliPreview);

  const form = byId('local-form');
  form.addEventListener('input', updateCliPreview);
  form.addEventListener('change', updateCliPreview);

  byId('local-overwrite').addEventListener('change', (event) => {
    if (event.target.checked) {
      byId('local-skip-existing').checked = false;
    }
    updateCliPreview();
  });
  byId('local-skip-existing').addEventListener('change', (event) => {
    if (event.target.checked) {
      byId('local-overwrite').checked = false;
    }
    updateCliPreview();
  });

  byId('local-browse-input-btn').addEventListener('click', () => openFolderModal('local-input-dir', 'Pilih Folder Input'));
  byId('local-browse-output-btn').addEventListener('click', () => openFolderModal('local-output-dir', 'Pilih Folder Output'));
  byId('local-scan-btn').addEventListener('click', handleScanLocalFolder);
  byId('local-open-output-btn').addEventListener('click', handleOpenOutputFolder);
  form.addEventListener('submit', handleLocalBatchSubmit);

  byId('cli-copy-btn').addEventListener('click', async () => {
    const command = buildLocalCliCommand();
    const ok = await copyTextSafe(command);
    if (ok) {
      setStatusModal('success', 'Perintah disalin', 'Perintah CLI telah disalin ke clipboard.');
    } else {
      setStatusModal('warning', 'Gagal menyalin otomatis', 'Salin perintah secara manual dari kotak pratinjau CLI.');
    }
  });

  updateCliPreview();
}

/* ---------- Tab 2: Upload & Batch ZIP ---------- */

function resetUploadResultPanels() {
  revokeUrl('uploadOrigObjectUrl');
  revokeUrl('uploadOutObjectUrl');
  revokeUrl('uploadBatchZipUrl');

  byId('upload-metrics-panel').hidden = true;
  byId('upload-download-btn').hidden = true;
  byId('upload-output-filename').hidden = true;
  byId('upload-out-img').hidden = true;
  byId('upload-out-placeholder').hidden = false;
  byId('upload-out-meta').textContent = 'Menunggu pemrosesan';
  byId('upload-orig-meta').textContent = '-';

  byId('upload-batch-download-btn').hidden = true;
  byId('upload-batch-zip-size').textContent = '-';
  byId('upload-result-badge').className = 'badge badge--neutral';
  byId('upload-result-badge').textContent = 'Menunggu';
}

function renderSelectedUploadFiles() {
  const files = appState.selectedUploadFiles;
  const wrap = byId('upload-selected-wrap');
  const listEl = byId('upload-selected-list');
  const submitBtn = byId('upload-submit-btn');

  resetUploadResultPanels();

  if (files.length === 0) {
    wrap.hidden = true;
    byId('upload-preview-empty').hidden = false;
    byId('upload-single-content').hidden = true;
    byId('upload-batch-content').hidden = true;
    byId('upload-result-title').textContent = 'Pratinjau & Hasil';
    submitBtn.textContent = 'Proses Gambar';
    return;
  }

  wrap.hidden = false;
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  byId('upload-selected-summary').textContent = `${files.length} file dipilih (${formatBytes(totalBytes)})`;

  clearElement(listEl);
  files.forEach((file, idx) => {
    const li = document.createElement('li');
    li.className = 'selected-file-item';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'selected-file-name';
    nameSpan.textContent = file.name;

    const metaSpan = document.createElement('span');
    metaSpan.className = 'selected-file-meta tabular';
    metaSpan.textContent = formatBytes(file.size);

    const rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.className = 'chip-clear-btn';
    rmBtn.textContent = 'Hapus';
    rmBtn.addEventListener('click', () => {
      appState.selectedUploadFiles = appState.selectedUploadFiles.filter((_, i) => i !== idx);
      renderSelectedUploadFiles();
    });

    li.appendChild(nameSpan);
    li.appendChild(metaSpan);
    li.appendChild(rmBtn);
    listEl.appendChild(li);
  });

  byId('upload-preview-empty').hidden = true;

  if (files.length === 1) {
    const file = files[0];
    byId('upload-result-title').textContent = 'Pratinjau Berdampingan';
    byId('upload-single-content').hidden = false;
    byId('upload-batch-content').hidden = true;
    submitBtn.textContent = 'Proses Gambar';

    const origUrl = URL.createObjectURL(file);
    appState.uploadOrigObjectUrl = origUrl;
    const origImg = byId('upload-orig-img');
    origImg.onload = () => {
      byId('upload-orig-meta').textContent = `${origImg.naturalWidth}x${origImg.naturalHeight} px · ${formatBytes(file.size)}`;
    };
    origImg.onerror = () => {
      byId('upload-orig-meta').textContent = `${formatBytes(file.size)} (pratinjau tidak tersedia di browser)`;
    };
    origImg.src = origUrl;
  } else {
    byId('upload-result-title').textContent = 'Ringkasan Batch ZIP';
    byId('upload-single-content').hidden = true;
    byId('upload-batch-content').hidden = false;
    byId('upload-batch-count').textContent = String(files.length);
    byId('upload-batch-input-size').textContent = formatBytes(totalBytes);
    submitBtn.textContent = `Proses ${files.length} Gambar ke ZIP`;
  }
}

function addUploadFiles(fileList) {
  const incoming = Array.from(fileList || []);
  if (incoming.length === 0) {
    return;
  }

  const valid = [];
  const rejected = [];
  incoming.forEach((file) => {
    if (isSupportedClientImage(file)) {
      valid.push(file);
    } else {
      rejected.push(file.name);
    }
  });

  if (valid.length > 0) {
    appState.selectedUploadFiles = valid;
    renderSelectedUploadFiles();
  }

  if (rejected.length > 0) {
    setStatusModal(
      'warning',
      'Beberapa file dilewati',
      `Format tidak didukung untuk: ${rejected.slice(0, 5).join(', ')}. Gunakan JPEG, PNG, WebP, AVIF, TIFF, atau GIF.`,
    );
  }
}

function appendProcessingToFormData(formData, processing) {
  formData.append('mode', processing.mode);
  formData.append('quality', String(processing.quality));
  if (processing.preset) formData.append('preset', processing.preset);
  if (processing.width !== undefined) formData.append('width', String(processing.width));
  if (processing.height !== undefined) formData.append('height', String(processing.height));
  if (processing.scale !== undefined) formData.append('scale', String(processing.scale));
  if (processing.fit) formData.append('fit', processing.fit);
  if (processing.position) formData.append('position', processing.position);
  if (processing.background) formData.append('background', processing.background);
  if (processing.withoutEnlargement !== undefined) {
    formData.append('withoutEnlargement', String(processing.withoutEnlargement));
  }
  if (processing.format) formData.append('format', processing.format);
  if (processing.lossless !== undefined) formData.append('lossless', String(processing.lossless));
  if (processing.effort !== undefined) formData.append('effort', String(processing.effort));
  if (processing.autoRotate !== undefined) formData.append('autoRotate', String(processing.autoRotate));
  if (processing.grayscale !== undefined) formData.append('grayscale', String(processing.grayscale));
  if (processing.flip !== undefined) formData.append('flip', String(processing.flip));
  if (processing.flop !== undefined) formData.append('flop', String(processing.flop));
  if (processing.keepMetadata !== undefined) formData.append('keepMetadata', String(processing.keepMetadata));
  if (processing.blur !== undefined) formData.append('blur', String(processing.blur));
  if (processing.sharpen !== undefined) formData.append('sharpen', String(processing.sharpen));
}

function triggerDownload(url, filename) {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

async function handleUploadSubmit(event) {
  event.preventDefault();

  const files = appState.selectedUploadFiles;
  if (files.length === 0) {
    setStatusModal('warning', 'Belum ada gambar dipilih', 'Pilih satu atau beberapa file gambar sebelum memproses.');
    return;
  }

  let processing;
  try {
    processing = readProcessingParams('upload', true);
  } catch (error) {
    setStatusModal('warning', 'Parameter tidak valid', error instanceof Error ? error.message : 'Periksa kembali pengaturan Anda.');
    return;
  }

  const suffix = byId('upload-suffix').value.trim();
  const submitBtn = byId('upload-submit-btn');
  const resultBadge = byId('upload-result-badge');
  submitBtn.disabled = true;

  const isBatch = files.length > 1;
  resultBadge.className = 'badge badge--info';
  resultBadge.textContent = 'Memproses';
  setStatusModal(
    'processing',
    isBatch ? `Memproses ${files.length} gambar...` : 'Memproses gambar...',
    isBatch ? 'Menjalankan batch di server dan mengemas arsip batch-result.zip.' : 'Mengunggah dan menjalankan engine Sharp di server.',
  );

  try {
    const formData = new FormData();
    appendProcessingToFormData(formData, processing);
    if (suffix) {
      formData.append('suffix', suffix);
    }

    if (!isBatch) {
      formData.append('file', files[0]);
      formData.append('responseType', 'binary');

      const response = await fetch('/api/v1/images/process', { method: 'POST', body: formData });
      if (!response.ok) {
        const errPayload = await readJsonSafe(response);
        throw new Error(extractApiError(errPayload, `Gagal memproses gambar (HTTP ${response.status}).`));
      }

      const blob = await response.blob();
      revokeUrl('uploadOutObjectUrl');
      const outUrl = URL.createObjectURL(blob);
      appState.uploadOutObjectUrl = outUrl;

      const outWidth = response.headers.get('X-Image-Width') || '-';
      const outHeight = response.headers.get('X-Image-Height') || '-';
      const inWidth = response.headers.get('X-Image-Input-Width') || '';
      const inHeight = response.headers.get('X-Image-Input-Height') || '';
      const outFormat = (response.headers.get('X-Image-Format') || '-').toUpperCase();
      const inFormat = (response.headers.get('X-Image-Input-Format') || '-').toUpperCase();
      const origSize = Number(response.headers.get('X-Image-Original-Size') || files[0].size);
      const outSize = Number(response.headers.get('X-Image-Output-Size') || blob.size);
      const savedRaw = response.headers.get('X-Image-Saved-Percent');
      const savedPercent = savedRaw !== null ? Number(savedRaw) : (origSize > 0 ? ((origSize - outSize) / origSize) * 100 : 0);
      const outFilename = response.headers.get('X-Image-Filename') || `hasil.${outFormat.toLowerCase()}`;

      const outImg = byId('upload-out-img');
      outImg.src = outUrl;
      outImg.hidden = false;
      byId('upload-out-placeholder').hidden = true;

      if (inWidth && inHeight) {
        byId('upload-orig-meta').textContent = `${inWidth}x${inHeight} px · ${inFormat} · ${formatBytes(origSize)}`;
      }
      byId('upload-out-meta').textContent = `${outWidth}x${outHeight} px · ${outFormat} · ${formatBytes(outSize)}`;

      byId('metric-format').textContent = `${inFormat} → ${outFormat}`;
      byId('metric-dimensions').textContent = `${outWidth}x${outHeight}`;
      byId('metric-size').textContent = formatBytes(outSize);
      byId('metric-saved').textContent = formatPercent(savedPercent);
      byId('upload-metrics-panel').hidden = false;

      const dlBtn = byId('upload-download-btn');
      dlBtn.href = outUrl;
      dlBtn.download = outFilename;
      dlBtn.hidden = false;

      const outNameNote = byId('upload-output-filename');
      outNameNote.textContent = `Nama file hasil: ${outFilename}`;
      outNameNote.hidden = false;

      resultBadge.className = 'badge badge--success';
      resultBadge.textContent = 'Selesai';
      setStatusModal('success', 'Gambar berhasil diproses', `${outWidth}x${outHeight} px · ${outFormat} · ${formatBytes(outSize)} (hemat ${formatPercent(savedPercent)}).`);
    } else {
      files.forEach((file) => {
        formData.append('files', file);
      });
      formData.append('responseType', 'zip');
      const concRaw = byId('upload-concurrency').value.trim();
      if (concRaw) {
        formData.append('concurrency', concRaw);
      }

      const response = await fetch('/api/v1/images/batch', { method: 'POST', body: formData });
      if (!response.ok) {
        const errPayload = await readJsonSafe(response);
        throw new Error(extractApiError(errPayload, `Gagal memproses batch upload (HTTP ${response.status}).`));
      }

      const zipBlob = await response.blob();
      revokeUrl('uploadBatchZipUrl');
      const zipUrl = URL.createObjectURL(zipBlob);
      appState.uploadBatchZipUrl = zipUrl;

      byId('upload-batch-zip-size').textContent = formatBytes(zipBlob.size);
      const redownloadBtn = byId('upload-batch-download-btn');
      redownloadBtn.href = zipUrl;
      redownloadBtn.download = 'batch-result.zip';
      redownloadBtn.hidden = false;

      triggerDownload(zipUrl, 'batch-result.zip');

      resultBadge.className = 'badge badge--success';
      resultBadge.textContent = 'ZIP Siap';
      setStatusModal('success', 'Batch ZIP selesai', `${files.length} gambar dikemas dalam batch-result.zip (${formatBytes(zipBlob.size)}).`);
    }
  } catch (error) {
    resultBadge.className = 'badge badge--error';
    resultBadge.textContent = 'Gagal';
    setStatusModal('error', 'Pemrosesan gagal', error instanceof Error ? error.message : 'Terjadi kesalahan saat memproses file.');
  } finally {
    submitBtn.disabled = false;
  }
}

function initUploadSection() {
  bindSharedFormControls('upload');

  const dropzone = byId('upload-dropzone');
  const fileInput = byId('upload-file');

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInput.click();
    }
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    dropzone.addEventListener(evt, (event) => {
      event.preventDefault();
      dropzone.classList.add('is-dragover');
    });
  });

  ['dragleave', 'drop'].forEach((evt) => {
    dropzone.addEventListener(evt, (event) => {
      event.preventDefault();
      dropzone.classList.remove('is-dragover');
    });
  });

  dropzone.addEventListener('drop', (event) => {
    addUploadFiles(event.dataTransfer?.files);
  });

  fileInput.addEventListener('change', () => {
    addUploadFiles(fileInput.files);
  });

  byId('upload-clear-btn').addEventListener('click', () => {
    appState.selectedUploadFiles = [];
    fileInput.value = '';
    renderSelectedUploadFiles();
  });

  byId('upload-form').addEventListener('submit', handleUploadSubmit);
}

/* ---------- Tab 3: Google Drive ---------- */

function syncDriveOutputControls() {
  const target = byId('drive-output-target').value;
  const inPlace = byId('drive-in-place').checked;
  const destinationFields = byId('drive-destination-fields');
  const outputFolder = byId('drive-output-folder');
  const outputUrl = byId('drive-output-url');
  const inPlaceCheck = byId('drive-in-place');

  const isZip = target === 'zip';
  destinationFields.classList.toggle('is-disabled', isZip);
  inPlaceCheck.disabled = isZip;
  outputFolder.disabled = isZip || inPlace;
  outputUrl.disabled = isZip || inPlace;
}

function renderDriveInspect(data) {
  byId('drive-inspect-empty').hidden = true;
  byId('drive-inspect-content').hidden = false;

  const badge = byId('drive-inspect-badge');
  badge.className = 'badge badge--success';
  badge.textContent = data.type === 'folder' ? 'Folder' : 'File';

  byId('drive-inspect-name').textContent = data.name || data.id;
  byId('drive-inspect-meta').textContent = `ID: ${data.id} · Tipe: ${data.type === 'folder' ? 'Folder Google Drive' : 'File tunggal'}`;

  const driveLink = byId('drive-inspect-link');
  const safeHref = safeExternalUrl(data.webViewLink);
  if (safeHref) {
    driveLink.href = safeHref;
    driveLink.hidden = false;
  } else {
    driveLink.hidden = true;
  }

  byId('drive-inspect-count').textContent = String(data.imageCount ?? 0);
  byId('drive-inspect-size').textContent = formatBytes(data.totalBytes ?? 0);
  byId('drive-inspect-auth').textContent = data.canWrite ? `${authModeLabel(data.authMode)} (Tulis)` : `${authModeLabel(data.authMode)} (Baca)`;

  const tbody = byId('drive-inspect-files');
  clearElement(tbody);

  const files = Array.isArray(data.files) ? data.files : [];
  if (files.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 2;
    td.textContent = 'Tidak ada file gambar yang didukung pada sumber ini.';
    tr.appendChild(td);
    tbody.appendChild(tr);
  } else {
    files.slice(0, MAX_PREVIEW_ROWS).forEach((file) => {
      const tr = document.createElement('tr');
      const pathTd = document.createElement('td');
      pathTd.textContent = file.relativePath || file.name;
      const sizeTd = document.createElement('td');
      sizeTd.className = 'col-num tabular';
      sizeTd.textContent = formatBytes(file.size);
      tr.appendChild(pathTd);
      tr.appendChild(sizeTd);
      tbody.appendChild(tr);
    });
  }

  const moreEl = byId('drive-inspect-more');
  if (files.length > MAX_PREVIEW_ROWS) {
    moreEl.hidden = false;
    moreEl.textContent = `Menampilkan ${MAX_PREVIEW_ROWS} dari ${files.length} file.`;
  } else {
    moreEl.hidden = true;
  }
}

async function handleInspectDrive() {
  const rawUrl = byId('drive-url').value.trim();
  if (!rawUrl) {
    setStatusModal('warning', 'Link Google Drive kosong', 'Masukkan link folder, file, atau ID Google Drive terlebih dahulu.');
    return;
  }

  const recursive = byId('drive-recursive').checked;
  const outputFolderName = byId('drive-output-folder').value.trim() || 'output';
  const inspectBtn = byId('drive-inspect-btn');
  inspectBtn.disabled = true;

  setStatusModal('processing', 'Memeriksa link Drive...', 'Menghubungi Google Drive untuk membaca daftar gambar.');

  try {
    const query = new URLSearchParams({ url: rawUrl, recursive: String(recursive), outputFolderName });
    const response = await fetch(`/api/v1/drive/inspect?${query.toString()}`, { headers: { Accept: 'application/json' } });
    const payload = await readJsonSafe(response);
    if (!response.ok || !payload?.data) {
      throw new Error(extractApiError(payload, 'Gagal memeriksa link Google Drive.'));
    }

    const data = payload.data;
    renderDriveInspect(data);

    if ((data.imageCount ?? 0) === 0) {
      setStatusModal('warning', 'Tidak ada gambar ditemukan', `Item "${data.name}" tidak memiliki file gambar yang didukung.`);
    } else if (data.canWrite === false) {
      setStatusModal('warning', 'Inspeksi selesai (mode baca saja)', `Ditemukan ${data.imageCount} gambar (${formatBytes(data.totalBytes)}). Karena akses Drive bersifat read-only, gunakan Target Output ZIP.`);
    } else {
      setStatusModal('success', 'Inspeksi berhasil', `Ditemukan ${data.imageCount} gambar (${formatBytes(data.totalBytes)}).`);
    }
  } catch (error) {
    const badge = byId('drive-inspect-badge');
    badge.className = 'badge badge--error';
    badge.textContent = 'Gagal';
    setStatusModal('error', 'Inspeksi gagal', error instanceof Error ? error.message : 'Terjadi kesalahan saat memeriksa link.');
  } finally {
    inspectBtn.disabled = false;
  }
}

function stopJobPolling() {
  if (appState.activePollTimer !== null) {
    window.clearTimeout(appState.activePollTimer);
    appState.activePollTimer = null;
  }
}

function updateDriveProgressUi(progress, statusText) {
  byId('drive-job-empty').hidden = true;
  byId('drive-job-progress-wrap').hidden = false;

  const pct = Math.max(0, Math.min(100, Math.round(progress?.percent ?? 0)));
  const processed = progress?.processed ?? 0;
  const total = progress?.total ?? 0;
  const currentFile = progress?.currentFile || statusText || 'Memproses...';

  byId('drive-job-current-file').textContent = currentFile;
  byId('drive-job-percent').textContent = `${pct}%`;
  byId('drive-progress-fill').style.width = `${pct}%`;
  byId('drive-progress-bar').setAttribute('aria-valuenow', String(pct));
  byId('drive-job-counters').textContent = `${processed} / ${total} file diproses (sukses: ${progress?.succeeded ?? 0}, lewati: ${progress?.skipped ?? 0}, gagal: ${progress?.failed ?? 0})`;
}

function renderDriveJobSummary(result, downloadUrl) {
  byId('drive-job-summary').hidden = false;

  byId('sum-succeeded').textContent = String(result.succeeded ?? 0);
  byId('sum-skipped').textContent = String(result.skipped ?? 0);
  byId('sum-failed').textContent = String(result.failed ?? 0);
  byId('sum-saved').textContent = formatPercent(result.savedPercent ?? 0);
  byId('sum-input-size').textContent = formatBytes(result.totalInputBytes ?? 0);
  byId('sum-output-size').textContent = formatBytes(result.totalOutputBytes ?? 0);
  byId('sum-duration').textContent = formatDuration(result.durationMs ?? 0);

  const actionsRow = byId('drive-result-actions');
  const folderLink = byId('drive-result-folder-link');
  const zipLink = byId('drive-result-zip-link');

  const safeFolderHref = safeExternalUrl(result.outputWebViewLink);
  const safeZipHref = safeExternalUrl(downloadUrl);

  if (safeFolderHref) {
    folderLink.href = safeFolderHref;
    folderLink.hidden = false;
  } else {
    folderLink.hidden = true;
  }

  if (safeZipHref) {
    zipLink.href = safeZipHref;
    zipLink.hidden = false;
  } else {
    zipLink.hidden = true;
  }

  actionsRow.hidden = !safeFolderHref && !safeZipHref;

  const tbody = byId('drive-result-files');
  clearElement(tbody);

  const files = Array.isArray(result.files) ? result.files : [];
  if (files.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 5;
    td.textContent = 'Tidak ada file dalam ringkasan job.';
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  files.forEach((file) => {
    const tr = document.createElement('tr');

    const nameTd = document.createElement('td');
    const nameMain = document.createElement('span');
    nameMain.textContent = file.outputName || file.relativePath || file.name;
    nameTd.appendChild(nameMain);

    if (file.error) {
      const errNote = document.createElement('span');
      errNote.className = 'file-subnote file-subnote--error';
      errNote.textContent = file.error;
      nameTd.appendChild(errNote);
    } else if (file.reason) {
      const reasonNote = document.createElement('span');
      reasonNote.className = 'file-subnote';
      reasonNote.textContent = file.reason;
      nameTd.appendChild(reasonNote);
    }

    const statusTd = document.createElement('td');
    const pill = document.createElement('span');
    if (file.status === 'succeeded') {
      pill.className = 'badge badge--success';
      pill.textContent = 'Sukses';
    } else if (file.status === 'skipped') {
      pill.className = 'badge badge--warning';
      pill.textContent = 'Dilewati';
    } else {
      pill.className = 'badge badge--error';
      pill.textContent = 'Gagal';
    }
    statusTd.appendChild(pill);

    const inTd = document.createElement('td');
    inTd.className = 'col-num tabular';
    inTd.textContent = formatBytes(file.inputBytes ?? 0);

    const outTd = document.createElement('td');
    outTd.className = 'col-num tabular';
    outTd.textContent = file.status === 'failed' ? '-' : formatBytes(file.outputBytes ?? 0);

    const savedTd = document.createElement('td');
    savedTd.className = 'col-num tabular';
    savedTd.textContent = file.status === 'succeeded' && typeof file.savedPercent === 'number'
      ? formatPercent(file.savedPercent)
      : '-';

    tr.appendChild(nameTd);
    tr.appendChild(statusTd);
    tr.appendChild(inTd);
    tr.appendChild(outTd);
    tr.appendChild(savedTd);
    tbody.appendChild(tr);
  });
}

async function pollDriveJob(jobId) {
  const submitBtn = byId('drive-submit-btn');
  const jobBadge = byId('drive-job-badge');

  try {
    const response = await fetch(`/api/v1/jobs/${encodeURIComponent(jobId)}`, { headers: { Accept: 'application/json' } });
    const payload = await readJsonSafe(response);
    if (!response.ok || !payload?.data) {
      throw new Error(extractApiError(payload, 'Gagal mengambil status job.'));
    }

    const job = payload.data;
    const progress = job.progress || { processed: 0, total: 0, succeeded: 0, failed: 0, skipped: 0, percent: 0, currentFile: '' };
    updateDriveProgressUi(progress, job.status);

    if (job.status === 'queued' || job.status === 'running') {
      jobBadge.className = 'badge badge--info';
      jobBadge.textContent = job.status === 'queued' ? 'Antre' : 'Berjalan';
      const msg = progress.currentFile
        ? `Memproses: ${progress.currentFile}`
        : `Memproses ${progress.processed} dari ${progress.total} file...`;
      updateProcessingModalProgress(msg, progress.percent ?? 0, `${progress.processed ?? 0} / ${progress.total ?? 0} file (${Math.round(progress.percent ?? 0)}%)`);
      appState.activePollTimer = window.setTimeout(() => {
        void pollDriveJob(jobId);
      }, JOB_POLL_INTERVAL_MS);
      return;
    }

    stopJobPolling();
    submitBtn.disabled = false;

    if (job.status === 'failed') {
      jobBadge.className = 'badge badge--error';
      jobBadge.textContent = 'Gagal';
      const errMsg = job.error?.message || (typeof job.error === 'string' ? job.error : 'Pemrosesan Google Drive gagal.');
      setStatusModal('error', 'Pemrosesan Drive gagal', errMsg);
      return;
    }

    const result = job.result || {};
    renderDriveJobSummary(result, job.downloadUrl);

    const succeeded = result.succeeded ?? 0;
    const failed = result.failed ?? 0;
    const skipped = result.skipped ?? 0;
    const saved = formatPercent(result.savedPercent ?? 0);

    if (succeeded === 0 && failed > 0) {
      jobBadge.className = 'badge badge--error';
      jobBadge.textContent = 'Gagal';
      setStatusModal('error', 'Semua file gagal diproses', `${failed} file gagal diproses. Periksa rincian error pada tabel hasil.`);
    } else if (failed > 0 || skipped > 0 || result.dryRun) {
      jobBadge.className = 'badge badge--warning';
      jobBadge.textContent = result.dryRun ? 'Dry Run' : 'Selesai dengan catatan';
      const parts = [`${succeeded} sukses`];
      if (skipped > 0) parts.push(`${skipped} dilewati`);
      if (failed > 0) parts.push(`${failed} gagal`);
      const extra = result.dryRun ? ' Mode simulasi aktif, tidak ada file yang diunggah.' : '';
      setStatusModal('warning', result.dryRun ? 'Simulasi (Dry Run) selesai' : 'Selesai dengan peringatan', `${parts.join(', ')} (hemat ${saved}).${extra}`);
    } else {
      jobBadge.className = 'badge badge--success';
      jobBadge.textContent = 'Selesai';
      setStatusModal('success', 'Pemrosesan Drive selesai', `${succeeded} gambar selesai diproses. Hemat ruang ${saved}.`);
    }
  } catch (error) {
    stopJobPolling();
    submitBtn.disabled = false;
    jobBadge.className = 'badge badge--error';
    jobBadge.textContent = 'Gagal';
    setStatusModal('error', 'Gagal memantau job', error instanceof Error ? error.message : 'Koneksi terputus saat memantau job.');
  }
}

async function handleDriveSubmit(event) {
  event.preventDefault();
  stopJobPolling();

  const driveUrl = byId('drive-url').value.trim();
  if (!driveUrl) {
    setStatusModal('warning', 'Link Google Drive kosong', 'Masukkan link folder atau file Google Drive sebelum memulai proses.');
    return;
  }

  let processing;
  try {
    processing = readProcessingParams('drive', false);
  } catch (error) {
    setStatusModal('warning', 'Parameter tidak valid', error instanceof Error ? error.message : 'Periksa kembali input Anda.');
    return;
  }

  const outputTarget = byId('drive-output-target').value;
  if (outputTarget === 'drive' && appState.driveAuth && appState.driveAuth.canWrite === false) {
    setStatusModal(
      'warning',
      'Mode baca saja tidak bisa upload ke Drive',
      `Auth saat ini (${authModeLabel(appState.driveAuth.mode)}) tidak memiliki izin tulis. Ubah Target Output ke "Unduh sebagai arsip ZIP" atau konfigurasi Service Account / OAuth2.`,
    );
    return;
  }

  const concurrency = Number(byId('drive-concurrency').value) || 4;
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8) {
    setStatusModal('warning', 'Concurrency tidak valid', 'Masukkan nilai concurrency antara 1 sampai 8.');
    return;
  }

  const body = {
    ...processing,
    driveUrl,
    outputTarget,
    recursive: byId('drive-recursive').checked,
    skipExisting: byId('drive-skip-existing').checked,
    overwrite: byId('drive-overwrite').checked,
    dryRun: byId('drive-dry-run').checked,
    concurrency,
  };

  if (outputTarget === 'drive') {
    const inPlace = byId('drive-in-place').checked;
    body.inPlace = inPlace;
    const suffix = byId('drive-suffix').value.trim();
    if (suffix) {
      body.suffix = suffix;
    }
    if (!inPlace) {
      const outputFolderName = byId('drive-output-folder').value.trim();
      if (outputFolderName) {
        body.outputFolderName = outputFolderName;
      }
      const outputDriveUrl = byId('drive-output-url').value.trim();
      if (outputDriveUrl) {
        body.outputDriveUrl = outputDriveUrl;
      }
    }
  }

  const submitBtn = byId('drive-submit-btn');
  const jobBadge = byId('drive-job-badge');
  submitBtn.disabled = true;
  jobBadge.className = 'badge badge--info';
  jobBadge.textContent = 'Mengirim';
  byId('drive-job-summary').hidden = true;
  updateDriveProgressUi({ processed: 0, total: 0, succeeded: 0, failed: 0, skipped: 0, percent: 0, currentFile: 'Mendaftarkan job...' }, 'Mengirim');

  setStatusModal('processing', 'Memulai job Google Drive...', 'Mengirim permintaan pemrosesan ke server.', {
    percent: 0,
    progressText: 'Menyiapkan antrean...',
  });

  try {
    const response = await fetch('/api/v1/drive/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await readJsonSafe(response);
    if (!response.ok || !payload?.data?.jobId) {
      throw new Error(extractApiError(payload, 'Server menolak permintaan pemrosesan Drive.'));
    }
    await pollDriveJob(payload.data.jobId);
  } catch (error) {
    submitBtn.disabled = false;
    jobBadge.className = 'badge badge--error';
    jobBadge.textContent = 'Gagal';
    setStatusModal('error', 'Gagal memulai job Drive', error instanceof Error ? error.message : 'Terjadi kesalahan jaringan.');
  }
}

function initDriveSection() {
  bindSharedFormControls('drive');
  syncDriveOutputControls();

  byId('drive-output-target').addEventListener('change', syncDriveOutputControls);
  byId('drive-in-place').addEventListener('change', syncDriveOutputControls);

  byId('drive-overwrite').addEventListener('change', (event) => {
    if (event.target.checked) {
      byId('drive-skip-existing').checked = false;
    }
  });
  byId('drive-skip-existing').addEventListener('change', (event) => {
    if (event.target.checked) {
      byId('drive-overwrite').checked = false;
    }
  });

  byId('drive-use-zip-btn').addEventListener('click', () => {
    byId('drive-output-target').value = 'zip';
    syncDriveOutputControls();
    setStatusModal('success', 'Target output diubah ke ZIP', 'Hasil akan dikemas sebagai file ZIP yang bisa langsung diunduh.');
  });

  byId('drive-inspect-btn').addEventListener('click', handleInspectDrive);
  byId('drive-form').addEventListener('submit', handleDriveSubmit);
}

/* ---------- Tab 4: Galeri Preset ---------- */

function createPresetActionButtons(preset, kind) {
  const actions = document.createElement('div');
  actions.className = 'preset-card-actions';

  const localBtn = document.createElement('button');
  localBtn.type = 'button';
  localBtn.className = 'btn btn-primary btn-sm';
  localBtn.textContent = 'Pakai di Batch Lokal';
  localBtn.addEventListener('click', () => applyPresetToScope('local', preset, kind));

  const uploadBtn = document.createElement('button');
  uploadBtn.type = 'button';
  uploadBtn.className = 'btn btn-secondary btn-sm';
  uploadBtn.textContent = 'Pakai di Upload';
  uploadBtn.addEventListener('click', () => applyPresetToScope('upload', preset, kind));

  actions.appendChild(localBtn);
  actions.appendChild(uploadBtn);
  return actions;
}

function renderPresetGallery() {
  const procGrid = byId('processing-presets-grid');
  const resGrid = byId('resolution-presets-grid');
  clearElement(procGrid);
  clearElement(resGrid);

  const procPresets = appState.processingPresets;
  byId('processing-presets-count').textContent = `${procPresets.length} preset`;

  procPresets.forEach((preset) => {
    const card = document.createElement('article');
    card.className = 'preset-card';

    const top = document.createElement('div');
    top.className = 'preset-card-top';

    const head = document.createElement('div');
    head.className = 'preset-card-head';

    const title = document.createElement('h3');
    title.className = 'preset-name';
    title.textContent = preset.name;

    const modeBadge = document.createElement('span');
    modeBadge.className = 'badge badge--info';
    modeBadge.textContent = preset.options?.mode || 'resize-convert';

    head.appendChild(title);
    head.appendChild(modeBadge);

    const desc = document.createElement('p');
    desc.className = 'preset-desc';
    desc.textContent = preset.description || '';

    const tags = document.createElement('div');
    tags.className = 'preset-tags';
    const opts = preset.options || {};
    const tagValues = [];
    if (opts.resolution?.preset) tagValues.push(`res:${opts.resolution.preset}`);
    if (opts.resolution?.fit) tagValues.push(`fit:${opts.resolution.fit}`);
    if (opts.format) tagValues.push(`fmt:${opts.format}`);
    if (typeof opts.quality === 'number') tagValues.push(`q:${opts.quality}`);
    if (opts.manipulations?.stripMetadata) tagValues.push('strip-meta');

    tagValues.forEach((label) => {
      const span = document.createElement('span');
      span.className = 'preset-tag';
      span.textContent = label;
      tags.appendChild(span);
    });

    top.appendChild(head);
    top.appendChild(desc);
    top.appendChild(tags);

    card.appendChild(top);
    card.appendChild(createPresetActionButtons(preset, 'processing'));
    procGrid.appendChild(card);
  });

  const resPresets = appState.resolutionPresets;
  byId('resolution-presets-count').textContent = `${resPresets.length} preset`;

  resPresets.forEach((preset) => {
    const card = document.createElement('article');
    card.className = 'preset-card';

    const top = document.createElement('div');
    top.className = 'preset-card-top';

    const title = document.createElement('h3');
    title.className = 'preset-name';
    title.textContent = preset.name;

    const dims = document.createElement('div');
    dims.className = 'preset-dims tabular';
    dims.textContent = `${preset.width} x ${preset.height} px`;

    const desc = document.createElement('p');
    desc.className = 'preset-desc';
    desc.textContent = preset.label || `${preset.width}x${preset.height}`;

    top.appendChild(title);
    top.appendChild(dims);
    top.appendChild(desc);

    card.appendChild(top);
    card.appendChild(createPresetActionButtons(preset, 'resolution'));
    resGrid.appendChild(card);
  });
}

/* ---------- Bootstrap ---------- */

function init() {
  initTabs();
  initFolderModal();
  initLocalSection();
  initUploadSection();
  initDriveSection();
  renderPresetGallery();
  void loadHealth();
  void loadLocalInfo();
  void loadPresets();
}

init();
