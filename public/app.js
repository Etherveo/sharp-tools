const SUCCESS_AUTO_CLOSE_MS = 1100;
const JOB_POLL_INTERVAL_MS = 600;
const MAX_INSPECT_PREVIEW_ROWS = 40;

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
  { name: '244x244', width: 244, height: 244, label: 'Square 244x244' },
  { name: 'avatar-128', width: 128, height: 128, label: 'Avatar 128x128' },
  { name: '480p', width: 854, height: 480, label: 'SD 480p (854x480)' },
  { name: '720p', width: 1280, height: 720, label: 'HD 720p (1280x720)' },
  { name: '1080p', width: 1920, height: 1080, label: 'Full HD 1080p (1920x1080)' },
  { name: '1440p', width: 2560, height: 1440, label: 'QHD 1440p (2560x1440)' },
  { name: '4K', width: 3840, height: 2160, label: 'UHD 4K (3840x2160)' },
  { name: 'banner-1280', width: 1280, height: 720, label: 'Banner 1280x720' },
];

const appState = {
  driveAuth: null,
  activePollTimer: null,
  modalAutoCloseTimer: null,
  modalState: 'idle',
  selectedUploadFile: null,
  uploadOrigObjectUrl: null,
  uploadOutObjectUrl: null,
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

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !modalEl.hidden && appState.modalState !== 'processing') {
    hideStatusModal();
  }
});

/* ---------- Tabs ---------- */

function initTabs() {
  const buttons = document.querySelectorAll('.tab-button');
  const drivePanel = byId('panel-drive');
  const uploadPanel = byId('panel-upload');

  function activateTab(tabName) {
    buttons.forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    drivePanel.hidden = tabName !== 'drive';
    uploadPanel.hidden = tabName !== 'upload';
  }

  buttons.forEach((btn) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
  });
}

/* ---------- Health & Presets ---------- */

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
      'Fitur Google Drive memerlukan Service Account, OAuth2, atau API Key di file .env. Anda tetap bisa memakai tab Upload Gambar Langsung.';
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

function populateResolutionSelect(selectEl, presets) {
  const previous = selectEl.value || '244x244';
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
  selectEl.value = hasPrevious ? previous : '244x244';
}

async function loadPresets() {
  let resolutionPresets = FALLBACK_RESOLUTION_PRESETS;
  try {
    const response = await fetch('/api/v1/images/presets', { headers: { Accept: 'application/json' } });
    const payload = await readJsonSafe(response);
    if (response.ok && Array.isArray(payload?.data?.resolutionPresets) && payload.data.resolutionPresets.length > 0) {
      resolutionPresets = payload.data.resolutionPresets;
    }
  } catch {
    resolutionPresets = FALLBACK_RESOLUTION_PRESETS;
  }

  populateResolutionSelect(byId('drive-preset'), resolutionPresets);
  populateResolutionSelect(byId('upload-preset'), resolutionPresets);
}

/* ---------- Shared Processing Control Binding ---------- */

function getSelectedMode(scope) {
  const checked = document.querySelector(`input[name="${scope}Mode"]:checked`);
  return checked ? checked.value : 'resize-convert';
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
  const resIds = ['preset', 'scale', 'width', 'height', 'fit', 'position', 'background-picker', 'background-text', 'without-enlargement'];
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
    resNote.textContent = 'Preset default adalah 244x244 dengan fit cover.';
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

function syncBackgroundVisibility(scope) {
  const fitEl = byId(`${scope}-fit`);
  const wrap = byId(`${scope}-background-wrap`);
  wrap.hidden = fitEl.value !== 'contain';
}

function bindSharedFormControls(scope) {
  const modeRadios = document.querySelectorAll(`input[name="${scope}Mode"]`);
  modeRadios.forEach((radio) => {
    radio.addEventListener('change', () => syncModeControls(scope));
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
  });

  [scaleEl, widthEl, heightEl].forEach((input) => {
    input.addEventListener('input', () => {
      if (input.value.trim().length > 0 && presetEl.value !== 'custom') {
        presetEl.value = 'custom';
      }
    });
  });

  fitEl.addEventListener('change', () => syncBackgroundVisibility(scope));

  bgPicker.addEventListener('input', () => {
    bgText.value = bgPicker.value;
  });

  bgText.addEventListener('input', () => {
    if (/^#[0-9a-fA-F]{6}$/.test(bgText.value.trim())) {
      bgPicker.value = bgText.value.trim();
    }
  });

  qualityEl.addEventListener('input', () => {
    qualityValEl.textContent = qualityEl.value;
  });

  syncModeControls(scope);
}

function readProcessingParams(scope) {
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
    if (!Number.isInteger(effort) || effort < 0 || effort > 9) {
      throw new Error('Effort harus berupa bilangan bulat antara 0 sampai 9.');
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
        params.preset = '244x244';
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

  return params;
}

/* ---------- Drive Workflow ---------- */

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
    files.slice(0, MAX_INSPECT_PREVIEW_ROWS).forEach((file) => {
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
  if (files.length > MAX_INSPECT_PREVIEW_ROWS) {
    moreEl.hidden = false;
    moreEl.textContent = `Menampilkan ${MAX_INSPECT_PREVIEW_ROWS} dari ${files.length} file.`;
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
    const query = new URLSearchParams({
      url: rawUrl,
      recursive: String(recursive),
      outputFolderName,
    });
    const response = await fetch(`/api/v1/drive/inspect?${query.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    const payload = await readJsonSafe(response);
    if (!response.ok || !payload?.data) {
      throw new Error(extractApiError(payload, 'Gagal memeriksa link Google Drive.'));
    }

    const data = payload.data;
    renderDriveInspect(data);

    if ((data.imageCount ?? 0) === 0) {
      setStatusModal('warning', 'Tidak ada gambar ditemukan', `Item "${data.name}" tidak memiliki file gambar yang didukung.`);
    } else if (data.canWrite === false) {
      setStatusModal(
        'warning',
        'Inspeksi selesai (mode baca saja)',
        `Ditemukan ${data.imageCount} gambar (${formatBytes(data.totalBytes)}). Karena akses Drive bersifat read-only, gunakan Target Output ZIP.`,
      );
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
    const response = await fetch(`/api/v1/jobs/${encodeURIComponent(jobId)}`, {
      headers: { Accept: 'application/json' },
    });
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
      appState.activePollTimer = window.setTimeout(() => pollDriveJob(jobId), JOB_POLL_INTERVAL_MS);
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
      const parts = [];
      parts.push(`${succeeded} sukses`);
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
    processing = readProcessingParams('drive');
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

/* ---------- Direct Upload Workflow ---------- */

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

function clearUploadSelection() {
  appState.selectedUploadFile = null;
  byId('upload-file').value = '';
  revokeUrl('uploadOrigObjectUrl');
  revokeUrl('uploadOutObjectUrl');

  byId('upload-selected-info').hidden = true;
  byId('upload-preview-empty').hidden = false;
  byId('upload-preview-content').hidden = true;
  byId('upload-metrics-panel').hidden = true;
  byId('upload-download-btn').hidden = true;
  byId('upload-output-filename').hidden = true;
  byId('upload-out-img').hidden = true;
  byId('upload-out-placeholder').hidden = false;
  byId('upload-orig-meta').textContent = '-';
  byId('upload-out-meta').textContent = '-';
}

function selectUploadFile(file) {
  if (!isSupportedClientImage(file)) {
    setStatusModal(
      'warning',
      'Format file tidak didukung',
      'Pilih file gambar berformat JPEG, PNG, WebP, AVIF, TIFF, atau GIF. Validasi magic bytes juga dijalankan di server.',
    );
    return;
  }

  appState.selectedUploadFile = file;
  revokeUrl('uploadOrigObjectUrl');
  revokeUrl('uploadOutObjectUrl');

  const origUrl = URL.createObjectURL(file);
  appState.uploadOrigObjectUrl = origUrl;

  byId('upload-selected-name').textContent = file.name;
  byId('upload-selected-meta').textContent = formatBytes(file.size);
  byId('upload-selected-info').hidden = false;

  byId('upload-preview-empty').hidden = true;
  byId('upload-preview-content').hidden = false;
  byId('upload-metrics-panel').hidden = true;
  byId('upload-download-btn').hidden = true;
  byId('upload-output-filename').hidden = true;
  byId('upload-out-img').hidden = true;
  byId('upload-out-placeholder').hidden = false;
  byId('upload-out-meta').textContent = 'Menunggu pemrosesan';

  const origImg = byId('upload-orig-img');
  origImg.onload = () => {
    byId('upload-orig-meta').textContent = `${origImg.naturalWidth}x${origImg.naturalHeight} px · ${formatBytes(file.size)}`;
  };
  origImg.onerror = () => {
    byId('upload-orig-meta').textContent = `${formatBytes(file.size)} (pratinjau tidak tersedia di browser)`;
  };
  origImg.src = origUrl;
}

async function handleUploadSubmit(event) {
  event.preventDefault();

  if (!appState.selectedUploadFile) {
    setStatusModal('warning', 'Belum ada gambar dipilih', 'Pilih atau seret satu file gambar sebelum menekan Proses Gambar.');
    return;
  }

  let processing;
  try {
    processing = readProcessingParams('upload');
  } catch (error) {
    setStatusModal('warning', 'Parameter tidak valid', error instanceof Error ? error.message : 'Periksa kembali pengaturan Anda.');
    return;
  }

  const formData = new FormData();
  formData.append('file', appState.selectedUploadFile);
  formData.append('responseType', 'binary');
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

  formData.append('autoRotate', String(byId('upload-auto-rotate').checked));
  formData.append('grayscale', String(byId('upload-grayscale').checked));
  formData.append('flip', String(byId('upload-flip').checked));
  formData.append('flop', String(byId('upload-flop').checked));
  formData.append('keepMetadata', String(byId('upload-keep-metadata').checked));

  const blurRaw = byId('upload-blur').value.trim();
  if (blurRaw !== '') {
    const blur = Number(blurRaw);
    if (!Number.isFinite(blur) || blur < 0.3 || blur > 1000) {
      setStatusModal('warning', 'Nilai blur tidak valid', 'Blur sigma harus berada antara 0.3 sampai 1000.');
      return;
    }
    formData.append('blur', String(blur));
  }

  const sharpenCheck = byId('upload-sharpen-check').checked;
  const sharpenSigmaRaw = byId('upload-sharpen-sigma').value.trim();
  if (sharpenSigmaRaw !== '') {
    const sharpenSigma = Number(sharpenSigmaRaw);
    if (!Number.isFinite(sharpenSigma) || sharpenSigma <= 0 || sharpenSigma > 100) {
      setStatusModal('warning', 'Nilai sharpen tidak valid', 'Sharpen sigma harus berada antara 0.1 sampai 100.');
      return;
    }
    formData.append('sharpen', String(sharpenSigma));
  } else if (sharpenCheck) {
    formData.append('sharpen', 'true');
  }

  const submitBtn = byId('upload-submit-btn');
  submitBtn.disabled = true;
  setStatusModal('processing', 'Memproses gambar...', 'Mengunggah dan menjalankan engine Sharp di server.');

  try {
    const response = await fetch('/api/v1/images/process', {
      method: 'POST',
      body: formData,
    });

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
    const origSize = Number(response.headers.get('X-Image-Original-Size') || appState.selectedUploadFile.size);
    const outSize = Number(response.headers.get('X-Image-Output-Size') || blob.size);
    const savedPercentRaw = response.headers.get('X-Image-Saved-Percent');
    const savedPercent = savedPercentRaw !== null ? Number(savedPercentRaw) : (origSize > 0 ? ((origSize - outSize) / origSize) * 100 : 0);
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

    setStatusModal(
      'success',
      'Gambar berhasil diproses',
      `${outWidth}x${outHeight} px · ${outFormat} · ${formatBytes(outSize)} (hemat ${formatPercent(savedPercent)}).`,
    );
  } catch (error) {
    setStatusModal('error', 'Pemrosesan gambar gagal', error instanceof Error ? error.message : 'Terjadi kesalahan saat memproses gambar.');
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
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      selectUploadFile(file);
    }
  });

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) {
      selectUploadFile(file);
    }
  });

  byId('upload-clear-btn').addEventListener('click', clearUploadSelection);
  byId('upload-form').addEventListener('submit', handleUploadSubmit);
}

/* ---------- Bootstrap ---------- */

function init() {
  initTabs();
  initDriveSection();
  initUploadSection();
  loadHealth();
  loadPresets();
}

init();
