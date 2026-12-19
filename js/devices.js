import {
  OWNER_EMAIL,
  ACTIVE_WINDOW_MS,
  db,
  state,
  $,
  escapeHtml,
  showToast,
  toMillis,
  formatTimeAgo,
  openModal,
  closeModal,
  collection,
  doc,
  setDoc,
  addDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp
} from './config.js';
import { isAdminOrOwner } from './auth.js';
import { resolveSocName } from './socLookup.js';
import { mapModelCodeToMarketing } from './modelLookup.js';

let inboxUnsubscribe = null;
const CHAT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const CHAT_MAX_MESSAGES = 50;
let isCleaningChat = false;

export function isDeviceActive(device) {
  if (!device || device.isActive !== true) return false;
  const lastSeenMs = toMillis(device.lastSeenAt);
  if (!lastSeenMs) return false;
  return Date.now() - lastSeenMs <= ACTIVE_WINDOW_MS;
}

export function getAccessStatus(deviceId, device) {
  const acc = state.accessMap.get(deviceId);
  const raw = (acc?.status || device?.accessStatus || device?.status || 'approved').toLowerCase();
  if (raw === 'banned') return 'banned';
  if (raw === 'pending_approval' || raw === 'deleted') return raw;
  return 'approved';
}

export function getAccessBadgeHtml(status) {
  if (status === 'banned') return '<span class="badge badge-red">Đã cấm</span>';
  if (status === 'pending_approval' || status === 'deleted') {
    return '<span class="badge badge-amber">Chờ phê duyệt</span>';
  }
  return '<span class="badge badge-green">Bình thường</span>';
}

export function getActiveBadgeHtml(device) {
  if (isDeviceActive(device)) {
    return '<span class="badge badge-green"><span class="dot-live"></span>Đang hoạt động</span>';
  }
  return '<span class="badge badge-gray">Ngoại tuyến</span>';
}

export function pickField(obj, keys, fallback = '—') {
  if (!obj) return fallback;
  for (const path of keys) {
    const parts = path.split('.');
    let cur = obj;
    for (const part of parts) {
      if (cur && typeof cur === 'object' && part in cur) {
        cur = cur[part];
      } else {
        cur = undefined;
        break;
      }
    }
    if (cur !== undefined && cur !== null && cur !== '') {
      if (Array.isArray(cur)) return cur.join(', ');
      return String(cur);
    }
  }
  return fallback;
}

function formatUnit(val, unit) {
  if (val === '—' || val === '' || val === null || val === undefined) return '—';
  const s = String(val).trim();
  if (!s) return '—';
  return s.toLowerCase().includes(unit.toLowerCase()) ? s : `${s} ${unit}`;
}

export function formatVersionLabel(ver) {
  if (!ver) return '';
  const clean = String(ver).trim();
  return clean.startsWith('v') ? clean : `v${clean}`;
}

function getDeviceDisplayModel(dev) {
  const regionModel = pickField(dev, ['deviceRegionModel', 'deviceDisplayName'], '');
  if (regionModel) return mapModelCodeToMarketing(regionModel);
  const mfg = pickField(dev, ['manufacturer', 'brand'], '');
  const mdl = pickField(dev, ['model', 'deviceName'], '');
  if (mfg && mdl && !mdl.toLowerCase().startsWith(mfg.toLowerCase())) {
    return mapModelCodeToMarketing(`${mfg} ${mdl}`);
  }
  return mapModelCodeToMarketing(mdl || mfg) || 'Android Device';
}

function getUserRoleBadgeHtml(email) {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized) return '';
  if (normalized === OWNER_EMAIL.toLowerCase()) {
    return '<span class="badge badge-amber" style="padding:2px 7px;font-size:0.68rem;" title="Owner">👑 Owner</span>';
  }
  const isAdm = state.adminsList.some(
    (adm) => String(adm.email || adm._id || '').trim().toLowerCase() === normalized
  );
  if (isAdm) {
    return '<span class="badge badge-purple" style="padding:2px 7px;font-size:0.68rem;" title="Admin">🛡️ Admin</span>';
  }
  return '<span style="font-size:0.75rem;opacity:0.7;" title="Người dùng">👤</span>';
}

function getDeviceRom(dev) {
  return pickField(dev, ['romType', 'romName', 'rom', 'osName'], 'Android');
}

export function findDeviceById(deviceId) {
  return (
    state.allDevices.find((d) => (d.deviceId || d._id) === deviceId) ||
    state.myDevices.find((d) => (d.deviceId || d._id) === deviceId) ||
    null
  );
}

// ---------- Normal User Devices ----------

export function renderMyDevices() {
  const list = $('myDevicesList');
  const countBadge = $('homeDeviceCountBadge');
  const syncState = $('myDevicesSyncState');
  if (!list) return;

  if (countBadge) countBadge.textContent = `${state.myDevices.length} thiết bị`;
  if (syncState) syncState.textContent = state.myDevices.length ? 'Đã đồng bộ' : 'Chưa có thiết bị';

  if (!state.myDevices.length) {
    list.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1;">
        Chưa tìm thấy thiết bị nào đồng bộ với email <strong>${escapeHtml(state.user?.email || '')}</strong>.<br/>
        Hãy mở ứng dụng <strong>FCM xTer</strong> trên điện thoại và đăng nhập cùng tài khoản Google này.
      </div>
    `;
    return;
  }

  list.innerHTML = state.myDevices
    .map((dev) => {
      const id = dev.deviceId || dev._id;
      const model = getDeviceDisplayModel(dev);
      const rom = getDeviceRom(dev);
      const androidVer = pickField(dev, ['androidVersion', 'osVersion'], '—');
      const appVer = formatVersionLabel(pickField(dev, ['appVersionName', 'appVersion'], '—'));
      const activeBadge = getActiveBadgeHtml(dev);
      const accessStatus = getAccessStatus(id, dev);
      const accessBadge = getAccessBadgeHtml(accessStatus);

      return `
        <div class="glass-card glass-card-hover card-pad" style="cursor:pointer;" data-open-device="${escapeHtml(id)}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;">
            <div>
              <div style="font-weight:700;font-size:1rem;">${escapeHtml(model)}</div>
              <div class="mono" style="font-size:0.75rem;color:var(--text-secondary);">${escapeHtml(id)}</div>
            </div>
            ${activeBadge}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
            <span class="badge badge-purple">${escapeHtml(rom)}</span>
            <span class="badge badge-gray">Android ${escapeHtml(androidVer)}</span>
            <span class="badge badge-gray mono">${escapeHtml(appVer)}</span>
            ${accessBadge}
          </div>
          <div class="section-sub" style="font-size:0.78rem;">
            Hoạt động cuối: ${escapeHtml(formatTimeAgo(dev.lastSeenAt))} • Nhấn để xem thông số DevCheck
          </div>
        </div>
      `;
    })
    .join('');

  list.querySelectorAll('[data-open-device]').forEach((el) => {
    el.addEventListener('click', () => openDeviceModal(el.getAttribute('data-open-device')));
  });
}

// ---------- Admin & Owner Devices Table ----------

export function renderAdminDevices() {
  const tbody = $('devicesTableBody');
  const empty = $('devicesEmptyState');
  if (!tbody) return;

  let activeCount = 0;
  let pendingCount = 0;
  let bannedCount = 0;

  const enriched = state.allDevices.map((dev) => {
    const id = dev.deviceId || dev._id;
    const active = isDeviceActive(dev);
    const accessStatus = getAccessStatus(id, dev);
    if (active) activeCount += 1;
    if (accessStatus === 'pending_approval' || accessStatus === 'deleted') pendingCount += 1;
    if (accessStatus === 'banned') bannedCount += 1;
    return { dev, id, active, accessStatus };
  });

  if ($('statTotalDevices')) $('statTotalDevices').textContent = enriched.length;
  if ($('statActiveDevices')) $('statActiveDevices').textContent = activeCount;
  if ($('statPendingDevices')) $('statPendingDevices').textContent = pendingCount;
  if ($('statBannedDevices')) $('statBannedDevices').textContent = bannedCount;

  document.querySelectorAll('[data-pending-badge]').forEach((badge) => {
    badge.textContent = pendingCount;
    badge.classList.toggle('hidden', pendingCount === 0);
  });

  const q = state.searchQuery.trim().toLowerCase();
  const filtered = enriched.filter(({ dev, id, active, accessStatus }) => {
    if (state.deviceFilter === 'active' && !active) return false;
    if (state.deviceFilter === 'pending_approval' && accessStatus !== 'pending_approval' && accessStatus !== 'deleted') return false;
    if (state.deviceFilter === 'banned' && accessStatus !== 'banned') return false;
    if (state.deviceFilter === 'normal' && accessStatus !== 'approved') return false;

    if (!q) return true;
    const haystack = [
      dev.displayName,
      dev.name,
      dev.email,
      id,
      dev.deviceRegionModel,
      dev.deviceDisplayName,
      dev.model,
      dev.manufacturer,
      dev.romType,
      dev.romName,
      dev.rom,
      dev.androidVersion,
      dev.appVersionName
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  if (!filtered.length) {
    tbody.innerHTML = '';
    empty?.classList.remove('hidden');
    return;
  }

  empty?.classList.add('hidden');
  tbody.innerHTML = filtered
    .map(({ dev, id, accessStatus }) => {
      const avatar = dev.photoURL || './ic_launcher.png';
      const displayName = pickField(dev, ['displayName', 'name'], 'Người dùng');
      const email = pickField(dev, ['email'], '—');
      const model = getDeviceDisplayModel(dev);
      const rom = getDeviceRom(dev);
      const androidVer = pickField(dev, ['androidVersion', 'osVersion'], '—');
      const appVer = formatVersionLabel(pickField(dev, ['appVersionName', 'appVersion'], '—'));
      const isPending = accessStatus === 'pending_approval' || accessStatus === 'deleted';
      const showApprove = isPending || accessStatus === 'banned';

      return `
        <tr data-row-id="${escapeHtml(id)}" class="${isPending ? 'row-pending' : ''}">
          <td>
            <div class="device-user-cell">
              <img src="${escapeHtml(avatar)}" alt="" class="avatar-img" onerror="this.src='./ic_launcher.png'" />
              <div>
                <div style="font-weight:600;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <span>${escapeHtml(displayName)}</span>
                  ${getUserRoleBadgeHtml(email)}
                </div>
                <div style="font-size:0.75rem;color:var(--text-secondary);">${escapeHtml(email)}</div>
              </div>
            </div>
          </td>
          <td><span class="device-id-chip mono" title="${escapeHtml(id)}">${escapeHtml(id)}</span></td>
          <td>
            <div style="font-weight:600;">${escapeHtml(model)}</div>
            <div style="font-size:0.76rem;color:#c4b5fd;">${escapeHtml(rom)}</div>
          </td>
          <td>
            <div>Android ${escapeHtml(androidVer)}</div>
            <div class="mono" style="font-size:0.75rem;color:var(--text-secondary);">${escapeHtml(appVer)}</div>
          </td>
          <td>
            ${getActiveBadgeHtml(dev)}
            <div style="font-size:0.72rem;color:var(--text-muted);margin-top:3px;">${escapeHtml(formatTimeAgo(dev.lastSeenAt))}</div>
          </td>
          <td>${getAccessBadgeHtml(accessStatus)}</td>
          <td>
            <div class="row-actions" data-stop-prop="true">
              <button type="button" class="btn btn-glass btn-sm" data-action="message" data-id="${escapeHtml(id)}" title="Nhắn tin riêng">💬</button>
              ${showApprove ? `<button type="button" class="btn btn-success btn-sm" data-action="approve" data-id="${escapeHtml(id)}">Phê duyệt</button>` : ''}
              ${accessStatus !== 'banned' ? `<button type="button" class="btn btn-warning btn-sm" data-action="ban" data-id="${escapeHtml(id)}">Cấm</button>` : ''}
              <button type="button" class="btn btn-danger btn-sm" data-action="delete" data-id="${escapeHtml(id)}">Xóa</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('tr[data-row-id]').forEach((row) => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('[data-stop-prop]')) return;
      openDeviceModal(row.getAttribute('data-row-id'));
    });
  });

  tbody.querySelectorAll('button[data-action]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const action = btn.getAttribute('data-action');
      const id = btn.getAttribute('data-id');
      if (action === 'message') {
        openDeviceModal(id, { focusInbox: true });
      } else {
        handleModerationAction(action, id);
      }
    });
  });
}

// ---------- Moderation Actions (Owner & Admin) ----------

export async function handleModerationAction(action, deviceId) {
  if (!deviceId || !isAdminOrOwner()) return;

  if (action === 'delete') {
    state.pendingRemoveAdmin = null;
    state.pendingDeleteId = deviceId;
    const modalTitle = $('confirmModal')?.querySelector('.section-title');
    if (modalTitle) modalTitle.textContent = '⚠️ Xác nhận xóa vĩnh viễn';
    if ($('confirmDeleteBtn')) $('confirmDeleteBtn').textContent = 'Xóa vĩnh viễn';
    if ($('confirmModalText')) {
      $('confirmModalText').innerHTML = `Bạn có chắc muốn xóa vĩnh viễn thiết bị <span class="mono" style="color:#fff;">${escapeHtml(deviceId)}</span>? Thiết bị sẽ bị xóa khỏi <strong>devices</strong> và đặt trạng thái <strong>deleted</strong> trong <strong>access_control</strong> để yêu cầu Admin phê duyệt lại khi đăng nhập lại.`;
    }
    openModal('confirmModal');
    return;
  }

  const targetStatus = action === 'ban' ? 'banned' : 'approved';
  try {
    await setDoc(
      doc(db, 'access_control', deviceId),
      {
        status: targetStatus,
        updatedBy: state.user.email,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    showToast(
      targetStatus === 'banned'
        ? `Đã cấm thiết bị ${deviceId}`
        : `Đã phê duyệt thiết bị ${deviceId}`,
      'success'
    );
    if (state.selectedDeviceId === deviceId) {
      openDeviceModal(deviceId);
    }
  } catch (err) {
    showToast(`Thao tác thất bại: ${err.message}`, 'error');
  }
}

export async function executePermanentDelete() {
  if (!isAdminOrOwner()) return;
  const deviceId = state.pendingDeleteId;
  if (!deviceId) return;
  try {
    await deleteDoc(doc(db, 'devices', deviceId));
    await setDoc(
      doc(db, 'access_control', deviceId),
      {
        status: 'deleted',
        updatedBy: state.user.email,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    closeModal('confirmModal');
    closeDeviceModal();
    showToast(`Đã xóa vĩnh viễn ${deviceId} và yêu cầu duyệt lại.`, 'success');
  } catch (err) {
    showToast(`Lỗi khi xóa thiết bị: ${err.message}`, 'error');
  } finally {
    state.pendingDeleteId = null;
  }
}

// ---------- Per-Device Private Messaging Inbox ----------

// CHỈ dọn tin nhắn chat riêng giữa người dùng và Admin (> 30 ngày hoặc quá 50 tin)
async function cleanupDeviceChatOnly(deviceId, docs) {
  if (!isAdminOrOwner() || !deviceId || !Array.isArray(docs) || !docs.length || isCleaningChat) return;

  const cutoffTime = Date.now() - CHAT_RETENTION_MS;
  const idsToDelete = [];

  docs.forEach((docSnap, index) => {
    const data = docSnap.data();
    const msgTime = toMillis(data.createdAt);
    const isOlderThan30Days = msgTime > 0 && msgTime < cutoffTime;
    const isOverMaxCount = index < docs.length - CHAT_MAX_MESSAGES;

    if (isOlderThan30Days || isOverMaxCount) {
      idsToDelete.push(docSnap.id);
    }
  });

  if (!idsToDelete.length) return;

  isCleaningChat = true;
  try {
    await Promise.all(
      idsToDelete.map((msgId) =>
        deleteDoc(doc(db, 'device_messages', deviceId, 'messages', msgId))
      )
    );
  } catch (err) {
    console.warn('Không thể dọn tin nhắn cũ:', err);
  } finally {
    isCleaningChat = false;
  }
}

function stopInboxListener() {
  if (inboxUnsubscribe) {
    try { inboxUnsubscribe(); } catch (_) {}
    inboxUnsubscribe = null;
  }
}

function subscribeDeviceInbox(deviceId) {
  stopInboxListener();
  const listEl = $('deviceInboxMessages');
  if (!listEl) return;
  listEl.innerHTML = '<div class="section-sub">Đang tải tin nhắn...</div>';

  const q = query(
    collection(db, 'device_messages', deviceId, 'messages'),
    orderBy('createdAt', 'asc')
  );

  inboxUnsubscribe = onSnapshot(
    q,
    (snap) => {
      if (!snap.docs.length) {
        listEl.innerHTML = '<div class="section-sub">Chưa có tin nhắn nào. Hãy gửi tin nhắn đầu tiên cho thiết bị này.</div>';
        return;
      }

      // Tự động dọn tin nhắn chat riêng quá 30 ngày / quá 50 tin
      cleanupDeviceChatOnly(deviceId, snap.docs);

      listEl.innerHTML = snap.docs
        .map((d) => {
          const msg = d.data();
          const isFromAdmin = msg.sender === 'admin' || msg.senderRole === 'admin' || msg.senderRole === 'owner' || Boolean(msg.senderEmail);
          return `
            <div class="inbox-bubble ${isFromAdmin ? 'from-admin' : 'from-device'}">
              <div>${escapeHtml(msg.text || msg.message || '')}</div>
              <div class="inbox-meta">
                ${escapeHtml(isFromAdmin ? (msg.senderName || msg.senderEmail || 'Admin') : 'Thiết bị')} • ${escapeHtml(formatTimeAgo(msg.createdAt))}
              </div>
            </div>
          `;
        })
        .join('');
      listEl.scrollTop = listEl.scrollHeight;
    },
    (err) => {
      listEl.innerHTML = `<div class="section-sub">Không thể tải hộp thư: ${escapeHtml(err.message)}</div>`;
    }
  );
}

async function sendPrivateDeviceMessage(deviceId, text) {
  if (!isAdminOrOwner() || !deviceId || !text.trim()) return;
  try {
    await addDoc(collection(db, 'device_messages', deviceId, 'messages'), {
      text: text.trim(),
      sender: 'admin',
      senderRole: state.role,
      senderEmail: state.user.email,
      senderName: state.user.displayName || state.user.email,
      readByDevice: false,
      createdAt: serverTimestamp()
    });
    if ($('deviceInboxInput')) $('deviceInboxInput').value = '';
  } catch (err) {
    showToast(`Gửi tin nhắn thất bại: ${err.message}`, 'error');
  }
}

// ---------- Full DevCheck Hardware Modal ----------

function renderSpecItems(items) {
  return items
    .map(
      ([label, value]) => `
      <div class="spec-item">
        <div class="spec-label">${escapeHtml(label)}</div>
        <div class="spec-value">${value}</div>
      </div>
    `
    )
    .join('');
}

export function closeDeviceModal() {
  stopInboxListener();
  state.selectedDeviceId = null;
  closeModal('deviceModal');
}

export function openDeviceModal(deviceId, { focusInbox = false } = {}) {
  const dev = findDeviceById(deviceId);
  if (!dev) return;
  state.selectedDeviceId = deviceId;

  const isAdmin = isAdminOrOwner();
  const accessStatus = getAccessStatus(deviceId, dev);
  const displayModel = getDeviceDisplayModel(dev);

  $('modalDeviceAvatar').src = dev.photoURL || './ic_launcher.png';
  $('modalDeviceTitle').textContent = `${displayModel} • ${pickField(dev, ['displayName', 'name'], '')}`;
  $('modalDeviceSub').textContent = `${pickField(dev, ['email'], '—')} | ID: ${deviceId}`;

  const modBar = $('modalModerationBar');
  if (isAdmin) {
    modBar.classList.remove('hidden');
    $('modalStatusBadges').innerHTML = `${getActiveBadgeHtml(dev)} ${getAccessBadgeHtml(accessStatus)}`;
    const showApprove = accessStatus === 'pending_approval' || accessStatus === 'banned' || accessStatus === 'deleted';
    $('modalActionButtons').innerHTML = `
      ${showApprove ? `<button type="button" class="btn btn-success btn-sm" id="modalApproveBtn">Phê duyệt</button>` : ''}
      ${accessStatus !== 'banned' ? `<button type="button" class="btn btn-warning btn-sm" id="modalBanBtn">Cấm (Ban)</button>` : ''}
      <button type="button" class="btn btn-danger btn-sm" id="modalDeleteBtn">Xóa vĩnh viễn</button>
    `;
    $('modalApproveBtn')?.addEventListener('click', () => handleModerationAction('approve', deviceId));
    $('modalBanBtn')?.addEventListener('click', () => handleModerationAction('ban', deviceId));
    $('modalDeleteBtn')?.addEventListener('click', () => handleModerationAction('delete', deviceId));
  } else {
    modBar.classList.add('hidden');
  }

  // Strict field mapping so populated JSON fields never show "—"
  const socValue = resolveSocName(
    pickField(dev, ['soc', 'chipset', 'hardware', 'board', 'cpu.soc'], ''),
    pickField(dev, ['socMarketingName'], '')
  );

  const ramUsed = pickField(dev, ['ramUsed', 'ramUsedMb', 'ramUsedGb', 'memory.used'], '');
  const ramTotal = pickField(dev, ['ramTotal', 'ramTotalMb', 'ramTotalGb', 'memory.total'], '');
  const ramText = ramUsed || ramTotal ? `${ramUsed || '?'} / ${ramTotal || '?'}` : '—';

  const storageFree = pickField(dev, ['storageFree', 'storageFreeGb', 'storage.free'], '');
  const storageTotal = pickField(dev, ['storageTotal', 'storageTotalGb', 'storage.total'], '');
  const storageText = storageFree || storageTotal ? `${storageFree || '?'} trống / ${storageTotal || '?'}` : '—';

  const dpiRaw = pickField(dev, ['screenDensityDpi', 'dpi', 'densityDpi', 'display.dpi'], '—');
  const dpiText = formatUnit(dpiRaw, 'dpi');

  const refreshRaw = pickField(dev, ['refreshRateHz', 'refreshRate', 'fps', 'display.refreshRate'], '—');
  const supportedRefresh = pickField(dev, ['supportedRefreshRates'], '');
  const refreshText =
    refreshRaw !== '—'
      ? `${formatUnit(refreshRaw, 'Hz')}${supportedRefresh ? ` (${supportedRefresh})` : ''}`
      : '—';

  const batteryLevel = formatUnit(pickField(dev, ['batteryLevel', 'batteryPercent', 'battery.level'], '—'), '%');
  const batteryTemp = formatUnit(pickField(dev, ['batteryTempC', 'batteryTemp', 'temperature', 'battery.temp'], '—'), '°C');
  const batteryVolt = formatUnit(pickField(dev, ['batteryVoltageMv', 'batteryVoltage', 'voltage', 'battery.voltage'], '—'), 'mV');

  const locationAddr = pickField(dev, ['locationText', 'location.address', 'address'], '—');
  const lat = dev.location?.lat ?? dev.lat ?? dev.latitude;
  const lng = dev.location?.lng ?? dev.lng ?? dev.longitude;
  const locationHtml =
    lat !== undefined && lng !== undefined && lat !== null && lng !== null
      ? `${escapeHtml(locationAddr)} <a href="https://maps.google.com/?q=${encodeURIComponent(`${lat},${lng}`)}" target="_blank" rel="noopener noreferrer" style="color:#93c5fd;text-decoration:underline;margin-left:4px;">(Maps)</a>`
      : escapeHtml(locationAddr);

  const cpuSpecs = [
    ['Kiểu máy / Khu vực', escapeHtml(displayModel)],
    ['SoC / Chipset', escapeHtml(socValue)],
    ['Số nhân CPU', escapeHtml(pickField(dev, ['cpuCores', 'cores', 'cpu.cores']))],
    ['Kiến trúc ABI', escapeHtml(pickField(dev, ['abi', 'supportedAbis', 'cpu.abi']))],
    ['RAM (Đã dùng / Tổng)', escapeHtml(ramText)],
    ['Bộ nhớ trong', escapeHtml(storageText)],
    ['Vị trí thiết bị', locationHtml]
  ];

  const displaySpecs = [
    ['Độ phân giải', escapeHtml(pickField(dev, ['resolution', 'screenResolution', 'display.resolution']))],
    ['Mật độ điểm ảnh (DPI)', escapeHtml(dpiText)],
    ['Tần số quét', escapeHtml(refreshText)]
  ];

  const batterySpecs = [
    ['Mức pin (%)', escapeHtml(batteryLevel)],
    ['Nhiệt độ pin', escapeHtml(batteryTemp)],
    ['Điện áp (Voltage)', escapeHtml(batteryVolt)],
    ['Công nghệ pin', escapeHtml(pickField(dev, ['batteryTech', 'technology', 'battery.tech']))]
  ];

  const systemSpecs = [
    ['Hệ điều hành / ROM', escapeHtml(getDeviceRom(dev))],
    ['Phiên bản Android', escapeHtml(pickField(dev, ['androidVersion', 'osVersion']))],
    ['Phiên bản App', escapeHtml(`${formatVersionLabel(pickField(dev, ['appVersionName', 'appVersion'], '—'))} (${pickField(dev, ['appVersionCode'], '—')})`)],
    ['Kernel', escapeHtml(pickField(dev, ['kernel', 'kernelVersion', 'system.kernel']))],
    ['Bản vá bảo mật', escapeHtml(pickField(dev, ['securityPatch', 'system.securityPatch']))],
    ['Build ID', escapeHtml(pickField(dev, ['buildId', 'buildNumber', 'system.buildId']))]
  ];

  $('modalSpecsBody').innerHTML = `
    <div class="spec-section-title">CPU, Bộ nhớ &amp; Phần cứng</div>
    <div class="spec-grid">${renderSpecItems(cpuSpecs)}</div>

    <div class="spec-section-title">Màn hình</div>
    <div class="spec-grid">${renderSpecItems(displaySpecs)}</div>

    <div class="spec-section-title">Pin</div>
    <div class="spec-grid">${renderSpecItems(batterySpecs)}</div>

    <div class="spec-section-title">Hệ thống &amp; Phiên bản</div>
    <div class="spec-grid">${renderSpecItems(systemSpecs)}</div>

    <details style="margin-top:16px;">
      <summary style="cursor:pointer;font-size:0.82rem;color:var(--text-secondary);">Xem dữ liệu Firestore thô (JSON)</summary>
      <pre class="mono" style="margin-top:10px;padding:12px;border-radius:12px;background:rgba(0,0,0,0.45);overflow-x:auto;font-size:0.75rem;color:#cbd5e1;">${escapeHtml(JSON.stringify(dev, null, 2))}</pre>
    </details>
  `;

  // Per-device Private Inbox (Admin & Owner)
  const inboxPanel = $('deviceInboxPanel');
  if (inboxPanel) {
    inboxPanel.classList.toggle('hidden', !isAdmin);
    if (isAdmin) {
      subscribeDeviceInbox(deviceId);
    } else {
      stopInboxListener();
    }
  }

  openModal('deviceModal');
  if (focusInbox && isAdmin) {
    setTimeout(() => $('deviceInboxInput')?.focus(), 120);
  }
}

export function initDevicesEvents() {
  $('closeDeviceModalBtn')?.addEventListener('click', closeDeviceModal);

  $('deviceInboxForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.selectedDeviceId) return;
    await sendPrivateDeviceMessage(state.selectedDeviceId, $('deviceInboxInput')?.value || '');
  });

  document.querySelectorAll('.filter-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.deviceFilter = btn.getAttribute('data-filter');
      renderAdminDevices();
    });
  });

  $('deviceSearchInput')?.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderAdminDevices();
  });
}
