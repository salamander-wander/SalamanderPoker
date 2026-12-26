/**
 * Salamander Poker v5 — Local Player Photos (IndexedDB), Consent, Interactive 500x500 Cropper & Excel/ZIP Export
 */
const PHOTO_CONSENT_KEY = 'salamander_photo_consent_v1';
const PHOTO_DB_NAME = 'SalamanderPokerMediaV5';
const PHOTO_STORE = 'playerPhotos';
const MAX_PHOTO_PX = 500;

let _photoDbPromise = null;
const _photoUrlCache = new Map(); // playerId -> dataUrl string

function openPhotoDb() {
  if (_photoDbPromise) return _photoDbPromise;
  _photoDbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(PHOTO_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PHOTO_STORE)) {
        db.createObjectStore(PHOTO_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return _photoDbPromise;
}

async function savePlayerPhotoLocal(playerId, dataUrl) {
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, 'readwrite');
    tx.objectStore(PHOTO_STORE).put({ id: String(playerId), dataUrl, updated: Date.now() });
    tx.oncomplete = () => {
      _photoUrlCache.set(String(playerId), dataUrl);
      resolve(true);
    };
    tx.onerror = () => reject(tx.error);
  });
}

async function deletePlayerPhotoLocal(playerId) {
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, 'readwrite');
    tx.objectStore(PHOTO_STORE).delete(String(playerId));
    tx.oncomplete = () => {
      _photoUrlCache.delete(String(playerId));
      resolve(true);
    };
    tx.onerror = () => reject(tx.error);
  });
}

async function loadAllPlayerPhotosLocal() {
  try {
    const db = await openPhotoDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE, 'readonly');
      const req = tx.objectStore(PHOTO_STORE).getAll();
      req.onsuccess = () => {
        _photoUrlCache.clear();
        (req.result || []).forEach(rec => {
          if (rec && rec.id && rec.dataUrl) _photoUrlCache.set(String(rec.id), rec.dataUrl);
        });
        resolve(_photoUrlCache);
      };
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    return _photoUrlCache;
  }
}

function getCachedPlayerPhoto(playerId) {
  return _photoUrlCache.get(String(playerId)) || '';
}

/* ---------- LEGAL CONSENT MODAL ---------- */
function hasPhotoConsent() {
  return localStorage.getItem(PHOTO_CONSENT_KEY) === 'accepted';
}

function triggerPlayerPhotoPicker() {
  if (!hasPhotoConsent()) {
    const modal = document.getElementById('consentModal');
    const chk = document.getElementById('consentCheckbox');
    const btn = document.getElementById('consentConfirmBtn');
    if (chk) chk.checked = false;
    if (btn) btn.disabled = true;
    if (modal) modal.classList.remove('hidden');
    return;
  }
  const inp = document.getElementById('pl_photo_input');
  if (inp) { inp.value = ''; inp.click(); }
}

function onConsentCheckboxChange() {
  const chk = document.getElementById('consentCheckbox');
  const btn = document.getElementById('consentConfirmBtn');
  if (btn && chk) btn.disabled = !chk.checked;
}

function closeConsentModal() {
  const modal = document.getElementById('consentModal');
  if (modal) modal.classList.add('hidden');
}

function confirmPhotoConsent() {
  const chk = document.getElementById('consentCheckbox');
  if (!chk || !chk.checked) return;
  localStorage.setItem(PHOTO_CONSENT_KEY, 'accepted');
  closeConsentModal();
  const inp = document.getElementById('pl_photo_input');
  if (inp) { inp.value = ''; inp.click(); }
}

/* ---------- INTERACTIVE SQUARE CROPPER (MAX 500x500 PX) ---------- */
const cropState = {
  img: null,
  viewSize: 280,
  baseScale: 1,
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  dragging: false,
  lastX: 0,
  lastY: 0,
  pendingDataUrl: null, // staged photo for current player form
  removeFlag: false
};

function onPlayerPhotoFileSelected(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => openCropModal(img);
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
  e.target.value = '';
}

function openCropModal(img) {
  cropState.img = img;
  const canvas = document.getElementById('cropCanvas');
  const vs = Math.min(280, Math.max(220, window.innerWidth - 72));
  cropState.viewSize = vs;
  canvas.width = vs;
  canvas.height = vs;

  // Base scale so image completely covers the square viewport
  cropState.baseScale = Math.max(vs / img.naturalWidth, vs / img.naturalHeight);
  cropState.zoom = 1;
  cropState.offsetX = 0;
  cropState.offsetY = 0;

  const slider = document.getElementById('cropZoomSlider');
  if (slider) slider.value = '1';
  document.getElementById('cropModal').classList.remove('hidden');
  drawCropPreview();
}

function closeCropModal() {
  document.getElementById('cropModal').classList.add('hidden');
  cropState.img = null;
}

function clampCropOffsets() {
  if (!cropState.img) return;
  const scale = cropState.baseScale * cropState.zoom;
  const drawW = cropState.img.naturalWidth * scale;
  const drawH = cropState.img.naturalHeight * scale;
  const maxX = Math.max(0, (drawW - cropState.viewSize) / 2);
  const maxY = Math.max(0, (drawH - cropState.viewSize) / 2);
  cropState.offsetX = Math.max(-maxX, Math.min(maxX, cropState.offsetX));
  cropState.offsetY = Math.max(-maxY, Math.min(maxY, cropState.offsetY));
}

function drawCropPreview() {
  if (!cropState.img) return;
  clampCropOffsets();
  const canvas = document.getElementById('cropCanvas');
  const ctx = canvas.getContext('2d');
  const vs = cropState.viewSize;
  const scale = cropState.baseScale * cropState.zoom;
  const drawW = cropState.img.naturalWidth * scale;
  const drawH = cropState.img.naturalHeight * scale;
  const x = (vs - drawW) / 2 + cropState.offsetX;
  const y = (vs - drawH) / 2 + cropState.offsetY;

  ctx.clearRect(0, 0, vs, vs);
  ctx.fillStyle = '#0a0a0c';
  ctx.fillRect(0, 0, vs, vs);
  ctx.drawImage(cropState.img, x, y, drawW, drawH);

  // Subtle rule-of-thirds & circular avatar preview guide
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 208, 0, 0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(vs / 3, 0); ctx.lineTo(vs / 3, vs);
  ctx.moveTo((2 * vs) / 3, 0); ctx.lineTo((2 * vs) / 3, vs);
  ctx.moveTo(0, vs / 3); ctx.lineTo(vs, vs / 3);
  ctx.moveTo(0, (2 * vs) / 3); ctx.lineTo(vs, (2 * vs) / 3);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 208, 0, 0.72)';
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(vs / 2, vs / 2, vs / 2 - 4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function onCropZoomInput(val) {
  cropState.zoom = Math.max(1, Math.min(3.5, Number(val) || 1));
  drawCropPreview();
}

function resetCropPosition() {
  cropState.zoom = 1;
  cropState.offsetX = 0;
  cropState.offsetY = 0;
  const slider = document.getElementById('cropZoomSlider');
  if (slider) slider.value = '1';
  drawCropPreview();
}

function applyCropSelection() {
  if (!cropState.img) return;
  clampCropOffsets();
  const vs = cropState.viewSize;
  const scale = cropState.baseScale * cropState.zoom;
  const drawW = cropState.img.naturalWidth * scale;
  const drawH = cropState.img.naturalHeight * scale;
  const drawX = (vs - drawW) / 2 + cropState.offsetX;
  const drawY = (vs - drawH) / 2 + cropState.offsetY;

  // Map viewport square [0..vs, 0..vs] back to source image coordinates
  const sx = Math.max(0, -drawX / scale);
  const sy = Math.max(0, -drawY / scale);
  const sSize = Math.min(cropState.img.naturalWidth - sx, cropState.img.naturalHeight - sy, vs / scale);
  const outSize = Math.min(MAX_PHOTO_PX, Math.max(120, Math.round(sSize)));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outSize;
  outCanvas.height = outSize;
  const octx = outCanvas.getContext('2d');
  octx.fillStyle = '#000000';
  octx.fillRect(0, 0, outSize, outSize);
  octx.drawImage(cropState.img, sx, sy, sSize, sSize, 0, 0, outSize, outSize);

  const dataUrl = outCanvas.toDataURL('image/jpeg', 0.86);
  cropState.pendingDataUrl = dataUrl;
  cropState.removeFlag = false;
  closeCropModal();
  updatePlayerFormPhotoPreview(dataUrl);
  if (typeof toast === 'function') toast(t('toast_photo_ready'));
}

function initCropCanvasEvents() {
  const canvas = document.getElementById('cropCanvas');
  if (!canvas || canvas.dataset.bound) return;
  canvas.dataset.bound = '1';

  const getPt = ev => {
    if (ev.touches && ev.touches.length) return { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
    return { x: ev.clientX, y: ev.clientY };
  };
  const onDown = ev => {
    if (!cropState.img) return;
    ev.preventDefault();
    const p = getPt(ev);
    cropState.dragging = true;
    cropState.lastX = p.x;
    cropState.lastY = p.y;
  };
  const onMove = ev => {
    if (!cropState.dragging || !cropState.img) return;
    ev.preventDefault();
    const p = getPt(ev);
    cropState.offsetX += p.x - cropState.lastX;
    cropState.offsetY += p.y - cropState.lastY;
    cropState.lastX = p.x;
    cropState.lastY = p.y;
    drawCropPreview();
  };
  const onUp = () => { cropState.dragging = false; };

  canvas.addEventListener('mousedown', onDown);
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  canvas.addEventListener('touchstart', onDown, { passive: false });
  canvas.addEventListener('touchmove', onMove, { passive: false });
  canvas.addEventListener('touchend', onUp);
}

function updatePlayerFormPhotoPreview(dataUrl) {
  const wrap = document.getElementById('plPhotoPreviewWrap');
  const img = document.getElementById('plPhotoPreviewImg');
  const rmBtn = document.getElementById('plRemovePhotoBtn');
  if (!wrap || !img) return;
  if (dataUrl) {
    img.src = dataUrl;
    wrap.classList.remove('hidden');
    if (rmBtn) rmBtn.classList.remove('hidden');
  } else {
    img.src = '';
    wrap.classList.add('hidden');
    if (rmBtn) rmBtn.classList.add('hidden');
  }
}

function removeStagedPlayerPhoto() {
  cropState.pendingDataUrl = null;
  cropState.removeFlag = true;
  updatePlayerFormPhotoPreview('');
  if (typeof toast === 'function') toast(t('toast_photo_removed'));
}

/* ---------- PLAYER FILENAME BUILDER (nick - prijmeni - jmeno.jpg) ---------- */
function sanitizeFilenamePart(s) {
  return String(s || '')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ');
}

function buildPlayerPhotoFilenameMap(players) {
  const map = new Map();
  const used = new Set();
  players.forEach(p => {
    const photo = getCachedPlayerPhoto(p.id);
    if (!photo) return;
    // Order strictly: nick - prijmeni - jmeno
    const parts = [p.nick, p.prijmeni, p.jmeno].map(sanitizeFilenamePart).filter(Boolean);
    let base = parts.length ? parts.join(' - ') : sanitizeFilenamePart(p.id || 'player');
    let candidate = base + '.jpg';
    let counter = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${base} (${counter}).jpg`;
      counter++;
    }
    used.add(candidate.toLowerCase());
    map.set(String(p.id), candidate);
  });
  return map;
}

function dataUrlToUint8Array(dataUrl) {
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/* ---------- EXCEL (.xlsx) & ZIP EXPORT WITH CLICKABLE PHOTO HYPERLINKS ---------- */
function buildPlayersWorkbook(players, photoFileMap) {
  const isEn = (typeof currentLang !== 'undefined' && currentLang === 'en');
  const headers = isEn
    ? ['ID', 'Nickname', 'Last name', 'First name', 'Venue', 'Style', 'Notes', 'Photo (link)', 'Updated']
    : ['ID', 'Nick', 'Příjmení', 'Jméno', 'Herna', 'Styl', 'Poznámka', 'Fotka (odkaz)', 'Aktualizováno'];

  const aoa = [headers];
  players.forEach(p => {
    const fname = photoFileMap.get(String(p.id)) || '';
    aoa.push([
      p.id || '',
      p.nick || '',
      p.prijmeni || '',
      p.jmeno || '',
      p.herna || '',
      p.styl || '',
      p.poznamka || '',
      fname,
      p.aktualizovano || ''
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 14 }, { wch: 18 }, { wch: 16 }, { wch: 16 },
    { wch: 18 }, { wch: 24 }, { wch: 48 }, { wch: 32 }, { wch: 14 }
  ];

  // Attach real Excel hyperlinks (col H = index 7) pointing to fotky/<filename>
  players.forEach((p, idx) => {
    const fname = photoFileMap.get(String(p.id));
    if (!fname) return;
    const cellRef = XLSX.utils.encode_cell({ r: idx + 1, c: 7 });
    const relPath = 'fotky/' + fname;
    ws[cellRef] = {
      t: 's',
      v: fname,
      l: { Target: relPath, Tooltip: relPath }
    };
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, isEn ? 'Players' : 'Hraci');
  return wb;
}

async function exportPlayersExcelOnly() {
  const players = (typeof state !== 'undefined' && state.data && state.data.hraci) ? state.data.hraci : [];
  if (!players.length) return toast(t('toast_no_players'));
  if (typeof XLSX === 'undefined') return toast(t('toast_libs_offline'));

  await loadAllPlayerPhotosLocal();
  const photoMap = buildPlayerPhotoFilenameMap(players);
  const wb = buildPlayersWorkbook(players, photoMap);
  const outBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([outBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `salamander_hraci_${todayIso()}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  toast(t('toast_export_xlsx'));
}

async function exportPlayersZipBundle() {
  const players = (typeof state !== 'undefined' && state.data && state.data.hraci) ? state.data.hraci : [];
  if (!players.length) return toast(t('toast_no_players'));
  if (typeof XLSX === 'undefined' || typeof JSZip === 'undefined') return toast(t('toast_libs_offline'));

  await loadAllPlayerPhotosLocal();
  const photoMap = buildPlayerPhotoFilenameMap(players);
  const wb = buildPlayersWorkbook(players, photoMap);
  const xlsxBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

  const zip = new JSZip();
  const dateStr = todayIso();
  zip.file(`salamander_hraci_${dateStr}.xlsx`, xlsxBuf);

  const imgFolder = zip.folder('fotky');
  photoMap.forEach((fname, pid) => {
    const dataUrl = getCachedPlayerPhoto(pid);
    if (dataUrl) {
      imgFolder.file(fname, dataUrlToUint8Array(dataUrl));
    }
  });

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(zipBlob);
  a.download = `salamander_hraci_komplet_${dateStr}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(t('toast_export_zip'));
}
