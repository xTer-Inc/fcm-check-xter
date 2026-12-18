import {
  OWNER_EMAIL,
  auth,
  db,
  googleProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  collection,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  serverTimestamp
} from './firebase-config.js';

const ACTIVE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

const state = {
  user: null,
  role: 'guest', // 'guest' | 'user' | 'admin' | 'owner'
  activeTab: 'home',
  deviceFilter: 'all',
  searchQuery: '',
  updateConfig: null,
  myDevices: [],
  allDevices: [],
  accessMap: new Map(),
  adminsList: [],
  adminSearchQuery: '',
  selectedDeviceId: null,
  pendingDeleteId: null,
  pendingRemoveAdmin: null,
  unsubscribers: []
};

function isCurrentUserOwner() {
  return Boolean(
    state.user?.email &&
      state.user.email.trim().toLowerCase() === OWNER_EMAIL.toLowerCase()
  );
}

const $ = (id) => document.getElementById(id);

// ---------- Utilities ----------

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, type = 'info') {
  const stack = $('toastStack');
  if (!stack) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  const icon = type === 'success' ? '✅' : type === 'error' ? '❌' : type === 'warning' ? '⚠️' : 'ℹ️';
  toast.innerHTML = `<span>${icon}</span><span>${escapeHtml(message)}</span>`;
  stack.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    toast.style.transition = '0.22s ease';
    setTimeout(() => toast.remove(), 240);
  }, 3400);
}

function toMillis(val) {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (typeof val.seconds === 'number') return val.seconds * 1000;
  return 0;
}

function formatTimeAgo(val) {
  const ms = toMillis(val);
  if (!ms) return 'Chưa rõ';
  const diff = Date.now() - ms;
  if (diff < 60_000) return 'Vừa xong';
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  return new Date(ms).toLocaleString('vi-VN');
}

function isDeviceActive(device) {
  if (!device || device.isActive !== true) return false;
  const lastSeenMs = toMillis(device.lastSeenAt);
  if (!lastSeenMs) return false;
  return Date.now() - lastSeenMs <= ACTIVE_WINDOW_MS;
}

function getAccessStatus(deviceId, device) {
  const acc = state.accessMap.get(deviceId);
  const raw = (acc?.status || device?.accessStatus || 'approved').toLowerCase();
  if (raw === 'banned') return 'banned';
  if (raw === 'pending_approval' || raw === 'deleted') return raw;
  return 'approved';
}

function getAccessBadgeHtml(status) {
  if (status === 'banned') {
    return '<span class="badge badge-red">Đã cấm</span>';
  }
  if (status === 'pending_approval' || status === 'deleted') {
    return '<span class="badge badge-amber">Chờ phê duyệt</span>';
  }
  return '<span class="badge badge-green">Bình thường</span>';
}

function getActiveBadgeHtml(device) {
  if (isDeviceActive(device)) {
    return '<span class="badge badge-green"><span class="dot-live"></span>Đang hoạt động</span>';
  }
  return '<span class="badge badge-gray">Ngoại tuyến</span>';
}

function pickField(obj, keys, fallback = '—') {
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

function formatVersionLabel(ver) {
  if (!ver) return '';
  const clean = String(ver).trim();
  return clean.startsWith('v') ? clean : `v${clean}`;
}

function clearSubscriptions() {
  state.unsubscribers.forEach((unsub) => {
    try { unsub(); } catch (_) {}
  });
  state.unsubscribers = [];
}

// ---------- Navigation & Tabs ----------

function switchTab(tabName) {
  state.activeTab = tabName;
  const tabs = ['home', 'devices', 'ota', 'admins'];
  tabs.forEach((t) => {
    const viewEl = $(`view${t.charAt(0).toUpperCase() + t.slice(1)}`);
    const navEl = $(`nav${t.charAt(0).toUpperCase() + t.slice(1)}Btn`);
    if (viewEl) viewEl.classList.toggle('hidden', t !== tabName);
    if (navEl) navEl.classList.toggle('active', t === tabName);
  });
}

function updateRoleUI() {
  const isAuthed = Boolean(state.user);
  const isAdmin = state.role === 'admin' || state.role === 'owner';
  const isOwner = isCurrentUserOwner();

  $('googleSignInBtn').classList.toggle('hidden', isAuthed);
  $('userChip').classList.toggle('hidden', !isAuthed);
  $('guestHero').classList.toggle('hidden', isAuthed);
  $('authedHomeSection').classList.toggle('hidden', !isAuthed);

  $('navDevicesBtn').classList.toggle('hidden', !isAdmin);
  $('navOtaBtn').classList.toggle('hidden', !isAdmin);
  $('navAdminsBtn').classList.toggle('hidden', !isOwner);
  $('goToDevicesQuickBtn').classList.toggle('hidden', !isAdmin);
  $('addAdminForm').classList.toggle('hidden', !isOwner);
  $('addAdminSubmitBtn').disabled = !isOwner;

  if (isAuthed) {
    const roleLabel = isOwner ? 'Owner' : isAdmin ? 'Admin' : 'Thành viên';
    $('userAvatar').src = state.user.photoURL || './ic_launcher.png';
    $('userName').textContent = state.user.displayName || state.user.email;
    $('userRoleLabel').textContent = roleLabel;

    $('homeUserAvatar').src = state.user.photoURL || './ic_launcher.png';
    $('homeUserName').textContent = state.user.displayName || 'Người dùng Google';
    $('homeUserEmail').textContent = state.user.email || '';
    $('homeUserRoleBadge').textContent = isOwner ? '👑 Owner' : isAdmin ? '🛡️ Admin' : '👤 Thành viên';
  }

  if (!isAdmin && (state.activeTab === 'devices' || state.activeTab === 'ota')) {
    switchTab('home');
  }
  if (!isOwner && state.activeTab === 'admins') {
    switchTab('home');
  }
}

// ---------- Auth (Google-Only) ----------

async function handleGoogleSignIn() {
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (err) {
    const code = err?.code || '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      showToast('Trình duyệt chặn popup, đang chuyển hướng đăng nhập Google...', 'info');
      await signInWithRedirect(auth, googleProvider);
    } else if (code !== 'auth/popup-closed-by-user') {
      showToast(`Lỗi đăng nhập: ${err.message}`, 'error');
    }
  }
}

async function resolveUserRole(user) {
  if (!user || !user.email) return 'guest';
  const email = user.email.trim();
  if (email.toLowerCase() === OWNER_EMAIL.toLowerCase()) {
    return 'owner';
  }
  try {
    const exactSnap = await getDoc(doc(db, 'admins', email));
    if (exactSnap.exists()) return 'admin';
    const lowerEmail = email.toLowerCase();
    if (lowerEmail !== email) {
      const lowerSnap = await getDoc(doc(db, 'admins', lowerEmail));
      if (lowerSnap.exists()) return 'admin';
    }
  } catch (err) {
    console.warn('Không thể kiểm tra quyền admin:', err);
  }
  return 'user';
}

// ---------- Update Banner & app_config/update ----------

function renderUpdateConfig() {
  const cfg = state.updateConfig;
  const heroChip = $('heroLatestVersionChip');
  const heroDl = $('heroDownloadApkBtn');
  const homeDl = $('homeDownloadApkBtn');
  const homeVerLabel = $('homeLatestVerLabel');
  const banner = $('updateBanner');

  if (!cfg) {
    heroChip.textContent = 'Phiên bản v1.2.22';
    banner.classList.add('hidden');
    return;
  }

  const latestName = cfg.latestVersionName || '1.2.22';
  const versionText = formatVersionLabel(latestName);
  const downloadUrl = cfg.downloadUrl || '';
  const forceUpdate = Boolean(cfg.forceUpdate);
  const message = cfg.message || 'Đã có phiên bản mới với nhiều cải tiến hiệu năng và độ ổn định.';

  $('headerAppVersion').textContent = versionText;
  heroChip.textContent = `Mới nhất: ${versionText}`;

  if (downloadUrl) {
    heroDl.href = downloadUrl;
    heroDl.classList.remove('hidden');
    homeDl.href = downloadUrl;
    homeDl.classList.remove('hidden');
    homeVerLabel.textContent = versionText;
    $('bannerDownloadBtn').href = downloadUrl;
    $('bannerDownloadBtn').classList.remove('hidden');
  } else {
    heroDl.classList.add('hidden');
    homeDl.classList.add('hidden');
    $('bannerDownloadBtn').classList.add('hidden');
  }

  // Check whether any of the user's synced devices has a different version
  const hasOutdatedDevice = state.myDevices.some(
    (d) => d.appVersionName && String(d.appVersionName).replace(/^v/i, '') !== String(latestName).replace(/^v/i, '')
  );
  const dismissedVer = sessionStorage.getItem('fcm_xter_dismissed_ver');
  const shouldShowBanner =
    (forceUpdate || hasOutdatedDevice || Boolean(cfg.latestVersionName)) &&
    dismissedVer !== String(latestName);

  if (shouldShowBanner) {
    $('bannerVersionBadge').textContent = versionText;
    $('bannerMessage').textContent = message;
    $('bannerForceBadge').classList.toggle('hidden', !forceUpdate);
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }

  // Populate Admin OTA form if present
  $('otaLatestVersionName').value = cfg.latestVersionName || '';
  $('otaLatestVersionCode').value = Number(cfg.latestVersionCode ?? 0) || '';
  $('otaMinSupportedCode').value = Number(cfg.minSupportedVersionCode ?? 0) || 0;
  $('otaForceUpdate').checked = forceUpdate;
  $('otaDownloadUrl').value = downloadUrl;
  $('otaMessage').value = cfg.message || '';
  if (cfg.updatedAt) {
    $('otaLastSavedInfo').textContent = `Cập nhật lần cuối: ${formatTimeAgo(cfg.updatedAt)}${cfg.updatedBy ? ` bởi ${cfg.updatedBy}` : ''}`;
  }
}

function subscribeUpdateConfig() {
  return onSnapshot(
    doc(db, 'app_config', 'update'),
    (snap) => {
      state.updateConfig = snap.exists() ? snap.data() : null;
      renderUpdateConfig();
    },
    (err) => {
      console.warn('app_config/update listener:', err.message);
    }
  );
}

// ---------- Normal User Devices ----------

function renderMyDevices() {
  const list = $('myDevicesList');
  const countBadge = $('homeDeviceCountBadge');
  const syncState = $('myDevicesSyncState');

  countBadge.textContent = `${state.myDevices.length} thiết bị`;
  syncState.textContent = state.myDevices.length ? 'Đã đồng bộ' : 'Chưa có thiết bị';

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
      const model = pickField(dev, ['model', 'deviceName', 'manufacturer'], 'Android Device');
      const rom = pickField(dev, ['romName', 'rom', 'osName'], 'Android');
      const androidVer = pickField(dev, ['androidVersion', 'osVersion'], '—');
      const appVer = formatVersionLabel(pickField(dev, ['appVersionName'], '1.2.22'));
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

// ---------- Admin / Owner Devices Table ----------

function renderAdminDevices() {
  const tbody = $('devicesTableBody');
  const empty = $('devicesEmptyState');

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

  $('statTotalDevices').textContent = enriched.length;
  $('statActiveDevices').textContent = activeCount;
  $('statPendingDevices').textContent = pendingCount;
  $('statBannedDevices').textContent = bannedCount;

  const pendingBadge = $('pendingCountBadge');
  pendingBadge.textContent = pendingCount;
  pendingBadge.classList.toggle('hidden', pendingCount === 0);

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
      dev.model,
      dev.manufacturer,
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
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  tbody.innerHTML = filtered
    .map(({ dev, id, accessStatus }) => {
      const avatar = dev.photoURL || './ic_launcher.png';
      const displayName = pickField(dev, ['displayName', 'name'], 'Người dùng');
      const email = pickField(dev, ['email'], '—');
      const model = pickField(dev, ['model', 'deviceName'], 'Unknown Model');
      const rom = pickField(dev, ['romName', 'rom', 'osName'], 'Stock');
      const androidVer = pickField(dev, ['androidVersion', 'osVersion'], '—');
      const appVer = formatVersionLabel(pickField(dev, ['appVersionName'], '—'));
      const showApprove = accessStatus === 'pending_approval' || accessStatus === 'banned' || accessStatus === 'deleted';

      return `
        <tr data-row-id="${escapeHtml(id)}">
          <td>
            <div class="device-user-cell">
              <img src="${escapeHtml(avatar)}" alt="" class="avatar-img" onerror="this.src='./ic_launcher.png'" />
              <div>
                <div style="font-weight:600;">${escapeHtml(displayName)}</div>
                <div style="font-size:0.76rem;color:var(--text-secondary);">${escapeHtml(email)}</div>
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
      handleModerationAction(action, id);
    });
  });
}

// ---------- Moderation Actions ----------

async function handleModerationAction(action, deviceId) {
  if (!deviceId || (state.role !== 'admin' && state.role !== 'owner')) return;

  if (action === 'delete') {
    state.pendingRemoveAdmin = null;
    state.pendingDeleteId = deviceId;
    const modalTitle = $('confirmModal').querySelector('.section-title');
    if (modalTitle) modalTitle.textContent = '⚠️ Xác nhận xóa vĩnh viễn';
    $('confirmDeleteBtn').textContent = 'Xóa vĩnh viễn';
    $('confirmModalText').innerHTML = `Bạn có chắc muốn xóa vĩnh viễn thiết bị <span class="mono" style="color:#fff;">${escapeHtml(deviceId)}</span>? Thiết bị sẽ bị xóa khỏi <strong>devices</strong> và đặt trạng thái <strong>deleted</strong> trong <strong>access_control</strong> để yêu cầu Admin phê duyệt lại khi đăng nhập lại.`;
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

async function executePermanentDelete() {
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
    closeModal('deviceModal');
    showToast(`Đã xóa vĩnh viễn ${deviceId} và yêu cầu duyệt lại.`, 'success');
  } catch (err) {
    showToast(`Lỗi khi xóa thiết bị: ${err.message}`, 'error');
  } finally {
    state.pendingDeleteId = null;
  }
}

// ---------- Full DevCheck Hardware Modal ----------

function findDeviceById(deviceId) {
  return (
    state.allDevices.find((d) => (d.deviceId || d._id) === deviceId) ||
    state.myDevices.find((d) => (d.deviceId || d._id) === deviceId) ||
    null
  );
}

function renderSpecItems(items) {
  return items
    .map(
      ([label, value]) => `
      <div class="spec-item">
        <div class="spec-label">${escapeHtml(label)}</div>
        <div class="spec-value">${escapeHtml(value)}</div>
      </div>
    `
    )
    .join('');
}

function openDeviceModal(deviceId) {
  const dev = findDeviceById(deviceId);
  if (!dev) return;
  state.selectedDeviceId = deviceId;

  const isAdmin = state.role === 'admin' || state.role === 'owner';
  const accessStatus = getAccessStatus(deviceId, dev);

  $('modalDeviceAvatar').src = dev.photoURL || './ic_launcher.png';
  $('modalDeviceTitle').textContent = `${pickField(dev, ['model', 'deviceName'], 'Android Device')} • ${pickField(dev, ['displayName', 'name'], '')}`;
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

  const ramUsed = pickField(dev, ['ramUsed', 'ramUsedMb', 'memory.used'], '');
  const ramTotal = pickField(dev, ['ramTotal', 'ramTotalMb', 'memory.total'], '');
  const ramText = ramUsed || ramTotal ? `${ramUsed || '?'} / ${ramTotal || '?'}` : '—';

  const storageFree = pickField(dev, ['storageFree', 'storageFreeGb', 'storage.free'], '');
  const storageTotal = pickField(dev, ['storageTotal', 'storageTotalGb', 'storage.total'], '');
  const storageText = storageFree || storageTotal ? `${storageFree || '?'} trống / ${storageTotal || '?'}` : '—';

  const cpuSpecs = [
    ['SoC / Chipset', pickField(dev, ['soc', 'chipset', 'hardware', 'board', 'cpu.soc'])],
    ['Số nhân CPU', pickField(dev, ['cpuCores', 'cores', 'cpu.cores'])],
    ['Kiến trúc ABI', pickField(dev, ['abi', 'supportedAbis', 'cpu.abi'])],
    ['RAM (Đã dùng / Tổng)', ramText],
    ['Bộ nhớ trong', storageText],
    ['Nhà sản xuất', pickField(dev, ['manufacturer', 'brand'])]
  ];

  const displaySpecs = [
    ['Độ phân giải', pickField(dev, ['resolution', 'screenResolution', 'display.resolution'])],
    ['Mật độ điểm ảnh (DPI)', pickField(dev, ['dpi', 'densityDpi', 'display.dpi'])],
    ['Tần số quét', pickField(dev, ['refreshRate', 'fps', 'display.refreshRate'])]
  ];

  const batterySpecs = [
    ['Mức pin (%)', pickField(dev, ['batteryLevel', 'batteryPercent', 'battery.level'])],
    ['Nhiệt độ pin', pickField(dev, ['batteryTemp', 'temperature', 'battery.temp'])],
    ['Điện áp (Voltage)', pickField(dev, ['batteryVoltage', 'voltage', 'battery.voltage'])],
    ['Công nghệ pin', pickField(dev, ['batteryTech', 'technology', 'battery.tech'])]
  ];

  const systemSpecs = [
    ['Hệ điều hành / ROM', pickField(dev, ['romName', 'rom', 'osName'])],
    ['Phiên bản Android', pickField(dev, ['androidVersion', 'osVersion'])],
    ['Phiên bản App', `${formatVersionLabel(pickField(dev, ['appVersionName'], '—'))} (${pickField(dev, ['appVersionCode'], '—')})`],
    ['Kernel', pickField(dev, ['kernel', 'kernelVersion', 'system.kernel'])],
    ['Bản vá bảo mật', pickField(dev, ['securityPatch', 'system.securityPatch'])],
    ['Build ID', pickField(dev, ['buildId', 'buildNumber', 'system.buildId'])]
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

    <details style="margin-top:18px;">
      <summary style="cursor:pointer;font-size:0.82rem;color:var(--text-secondary);">Xem dữ liệu Firestore thô (JSON)</summary>
      <pre class="mono" style="margin-top:10px;padding:12px;border-radius:12px;background:rgba(0,0,0,0.45);overflow-x:auto;font-size:0.75rem;color:#cbd5e1;">${escapeHtml(JSON.stringify(dev, null, 2))}</pre>
    </details>
  `;

  openModal('deviceModal');
}

// ---------- Admin Management (Owner Only) ----------

function findAdminRecordByEmail(email) {
  const target = String(email || '').trim().toLowerCase();
  if (!target) return null;
  return (
    state.adminsList.find(
      (adm) => String(adm.email || adm._id || '').trim().toLowerCase() === target
    ) || null
  );
}

async function addAdminByEmail(rawEmail) {
  if (!isCurrentUserOwner()) return;
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email) return;

  if (email === OWNER_EMAIL.toLowerCase()) {
    showToast('Tài khoản Owner đã có toàn quyền quản trị.', 'info');
    return;
  }

  if (findAdminRecordByEmail(email)) {
    showToast(`${email} đã có trong danh sách Admin.`, 'info');
    return;
  }

  try {
    await setDoc(doc(db, 'admins', email), {
      email,
      addedBy: state.user.email,
      addedAt: serverTimestamp()
    });
    $('newAdminEmailInput').value = '';
    state.adminSearchQuery = '';
    renderAdminSearchResults();
    showToast(`Đã cấp quyền Admin cho ${email}`, 'success');
  } catch (err) {
    showToast(`Lỗi thêm Admin: ${err.message}`, 'error');
  }
}

function promptRemoveAdmin(adminDocId, email) {
  if (!isCurrentUserOwner()) return;
  const normalized = String(email || adminDocId || '').trim().toLowerCase();
  if (!normalized || normalized === OWNER_EMAIL.toLowerCase()) {
    showToast('Không thể xóa quyền của tài khoản Owner.', 'warning');
    return;
  }

  state.pendingDeleteId = null;
  state.pendingRemoveAdmin = { id: adminDocId, email: email || adminDocId };
  const modalTitle = $('confirmModal').querySelector('.section-title');
  if (modalTitle) modalTitle.textContent = '⚠️ Xác nhận thu hồi quyền Admin';
  $('confirmDeleteBtn').textContent = 'Xóa quyền';
  $('confirmModalText').innerHTML = `Bạn có chắc muốn thu hồi quyền Admin của <span class="mono" style="color:#fff;">${escapeHtml(email || adminDocId)}</span> khỏi collection <strong>admins</strong>?`;
  openModal('confirmModal');
}

async function executeRemoveAdmin() {
  if (!isCurrentUserOwner()) return;
  const target = state.pendingRemoveAdmin;
  if (!target?.id) return;

  const normalized = String(target.email || target.id).trim().toLowerCase();
  if (normalized === OWNER_EMAIL.toLowerCase()) {
    state.pendingRemoveAdmin = null;
    closeModal('confirmModal');
    return;
  }

  try {
    await deleteDoc(doc(db, 'admins', target.id));
    closeModal('confirmModal');
    showToast(`Đã thu hồi quyền Admin của ${target.email || target.id}`, 'success');
  } catch (err) {
    showToast(`Lỗi khi xóa Admin: ${err.message}`, 'error');
  } finally {
    state.pendingRemoveAdmin = null;
  }
}

function renderAdminSearchResults() {
  const container = $('adminSearchResults');
  if (!container) return;

  if (!isCurrentUserOwner()) {
    container.innerHTML = '';
    container.classList.add('hidden');
    return;
  }

  const q = state.adminSearchQuery.trim().toLowerCase();
  if (!q) {
    container.innerHTML = '';
    container.classList.add('hidden');
    return;
  }

  // Gather unique user accounts from synced devices + current admins
  const accountMap = new Map();
  state.allDevices.forEach((dev) => {
    const email = String(dev.email || '').trim();
    if (!email) return;
    const key = email.toLowerCase();
    if (!accountMap.has(key)) {
      accountMap.set(key, {
        email,
        displayName: dev.displayName || dev.name || '',
        photoURL: dev.photoURL || ''
      });
    }
  });
  state.adminsList.forEach((adm) => {
    const email = String(adm.email || adm._id || '').trim();
    if (!email) return;
    const key = email.toLowerCase();
    if (!accountMap.has(key)) {
      accountMap.set(key, { email, displayName: '', photoURL: '' });
    }
  });

  const matches = Array.from(accountMap.values())
    .filter(
      (acc) =>
        acc.email.toLowerCase().includes(q) ||
        acc.displayName.toLowerCase().includes(q)
    )
    .slice(0, 6);

  const exactExists = accountMap.has(q);
  const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q);

  if (!matches.length && !looksLikeEmail) {
    container.innerHTML = '<div class="section-sub" style="padding:8px 4px;">Không tìm thấy tài khoản khớp. Nhập đầy đủ địa chỉ Gmail để thêm Admin mới.</div>';
    container.classList.remove('hidden');
    return;
  }

  const rowsHtml = matches
    .map((acc) => {
      const lower = acc.email.toLowerCase();
      const isOwnerAcc = lower === OWNER_EMAIL.toLowerCase();
      const adminRec = findAdminRecordByEmail(acc.email);
      const actionBtn = isOwnerAcc
        ? '<span class="badge badge-gradient">Owner</span>'
        : adminRec
          ? `<button type="button" class="btn btn-danger btn-sm" data-search-remove="${escapeHtml(adminRec._id)}" data-search-email="${escapeHtml(acc.email)}">Xóa quyền Admin</button>`
          : `<button type="button" class="btn btn-success btn-sm" data-search-add="${escapeHtml(acc.email)}">Thêm Admin</button>`;

      return `
        <div class="toggle-row">
          <div style="display:flex;align-items:center;gap:10px;min-width:0;">
            <img src="${escapeHtml(acc.photoURL || './ic_launcher.png')}" alt="" class="avatar-img" onerror="this.src='./ic_launcher.png'" />
            <div style="min-width:0;">
              <div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(acc.email)}</div>
              ${acc.displayName ? `<div style="font-size:0.76rem;color:var(--text-secondary);">${escapeHtml(acc.displayName)}</div>` : ''}
            </div>
          </div>
          ${actionBtn}
        </div>
      `;
    })
    .join('');

  const directAddHtml =
    looksLikeEmail && !exactExists && q !== OWNER_EMAIL.toLowerCase()
      ? `
        <div class="toggle-row" style="border-style:dashed;">
          <div>
            <div style="font-weight:600;">${escapeHtml(q)}</div>
            <div style="font-size:0.76rem;color:var(--text-secondary);">Gmail mới chưa đồng bộ thiết bị</div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-search-add="${escapeHtml(q)}">Thêm Admin</button>
        </div>
      `
      : '';

  container.innerHTML = rowsHtml + directAddHtml;
  container.classList.remove('hidden');

  container.querySelectorAll('[data-search-add]').forEach((btn) => {
    btn.addEventListener('click', () => addAdminByEmail(btn.getAttribute('data-search-add')));
  });

  container.querySelectorAll('[data-search-remove]').forEach((btn) => {
    btn.addEventListener('click', () =>
      promptRemoveAdmin(
        btn.getAttribute('data-search-remove'),
        btn.getAttribute('data-search-email')
      )
    );
  });
}

function renderAdminsList() {
  const container = $('adminsList');
  const countBadge = $('adminsCountBadge');
  const isOwner = isCurrentUserOwner();

  if (countBadge) {
    countBadge.textContent = `${state.adminsList.length} Admin`;
  }

  if (!isOwner) {
    container.innerHTML = '';
    return;
  }

  if (!state.adminsList.length) {
    container.innerHTML = '<div class="empty-state">Chưa có quản trị viên phụ nào trong danh sách.</div>';
    return;
  }

  container.innerHTML = state.adminsList
    .map((adm) => {
      const email = adm.email || adm._id;
      const isOwnerAccount = email.toLowerCase() === OWNER_EMAIL.toLowerCase();
      const addedAtMs = toMillis(adm.addedAt);
      const addedAtText = addedAtMs
        ? `${new Date(addedAtMs).toLocaleString('vi-VN')} (${formatTimeAgo(adm.addedAt)})`
        : 'Chưa rõ';

      return `
        <div class="toggle-row">
          <div>
            <div style="font-weight:600;">${escapeHtml(email)} ${isOwnerAccount ? '<span class="badge badge-gradient">Owner</span>' : '<span class="badge badge-purple">Admin</span>'}</div>
            <div style="font-size:0.76rem;color:var(--text-secondary);">Thêm bởi: ${escapeHtml(adm.addedBy || 'Hệ thống')} • ${escapeHtml(addedAtText)}</div>
          </div>
          ${isOwnerAccount || !isOwner ? '' : `<button type="button" class="btn btn-danger btn-sm" data-remove-admin="${escapeHtml(adm._id)}" data-remove-email="${escapeHtml(email)}">Xóa quyền</button>`}
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('[data-remove-admin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      promptRemoveAdmin(
        btn.getAttribute('data-remove-admin'),
        btn.getAttribute('data-remove-email')
      );
    });
  });
}

// ---------- Modal Helpers ----------

function openModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.add('open');
  el.setAttribute('aria-hidden', 'false');
}

function closeModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.remove('open');
  el.setAttribute('aria-hidden', 'true');
}

// ---------- Firestore Subscriptions by Role ----------

function setupRoleSubscriptions() {
  clearSubscriptions();
  state.unsubscribers.push(subscribeUpdateConfig());

  if (!state.user) {
    state.myDevices = [];
    state.allDevices = [];
    state.accessMap.clear();
    state.adminsList = [];
    return;
  }

  // Always subscribe to current user's own devices
  const myQuery = query(collection(db, 'devices'), where('email', '==', state.user.email));
  state.unsubscribers.push(
    onSnapshot(
      myQuery,
      (snap) => {
        state.myDevices = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
        renderMyDevices();
        renderUpdateConfig();
      },
      (err) => {
        console.warn('myDevices listener:', err.message);
      }
    )
  );

  // Admin & Owner subscriptions
  if (state.role === 'admin' || state.role === 'owner') {
    state.unsubscribers.push(
      onSnapshot(
        collection(db, 'devices'),
        (snap) => {
          state.allDevices = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
          renderAdminDevices();
          if (isCurrentUserOwner()) renderAdminSearchResults();
        },
        (err) => showToast(`Lỗi tải danh sách thiết bị: ${err.message}`, 'error')
      )
    );

    state.unsubscribers.push(
      onSnapshot(
        collection(db, 'access_control'),
        (snap) => {
          state.accessMap.clear();
          snap.docs.forEach((d) => state.accessMap.set(d.id, d.data()));
          renderAdminDevices();
          renderMyDevices();
        },
        (err) => console.warn('access_control listener:', err.message)
      )
    );
  }

  // Owner-only admins subscription
  if (isCurrentUserOwner()) {
    state.unsubscribers.push(
      onSnapshot(
        collection(db, 'admins'),
        (snap) => {
          state.adminsList = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
          renderAdminsList();
          renderAdminSearchResults();
        },
        (err) => showToast(`Lỗi tải danh sách Admin: ${err.message}`, 'error')
      )
    );
  }
}

// ---------- Event Listeners & Init ----------

function bindEvents() {
  $('googleSignInBtn').addEventListener('click', handleGoogleSignIn);
  $('heroGoogleSignInBtn').addEventListener('click', handleGoogleSignIn);
  $('signOutBtn').addEventListener('click', () => signOut(auth));

  $('brandHomeBtn').addEventListener('click', (e) => {
    e.preventDefault();
    switchTab('home');
  });
  $('navHomeBtn').addEventListener('click', () => switchTab('home'));
  $('navDevicesBtn').addEventListener('click', () => switchTab('devices'));
  $('navOtaBtn').addEventListener('click', () => switchTab('ota'));
  $('navAdminsBtn').addEventListener('click', () => switchTab('admins'));
  $('goToDevicesQuickBtn').addEventListener('click', () => switchTab('devices'));

  // Banner dismiss
  $('dismissBannerBtn').addEventListener('click', () => {
    const ver = state.updateConfig?.latestVersionName || '1.2.23';
    sessionStorage.setItem('fcm_xter_dismissed_ver', String(ver));
    $('updateBanner').classList.add('hidden');
  });

  // Donate Modal
  $('openDonateBtn').addEventListener('click', () => openModal('donateModal'));
  $('homeOpenDonateBtn').addEventListener('click', () => openModal('donateModal'));
  $('homeQrThumb').addEventListener('click', () => openModal('donateModal'));
  $('closeDonateModalBtn').addEventListener('click', () => closeModal('donateModal'));
  $('copyBankBtn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText('0394783249');
      showToast('Đã sao chép số tài khoản 0394783249 (MB Bank)', 'success');
    } catch (_) {
      showToast('Số tài khoản: 0394783249', 'info');
    }
  });

  // Device & Confirm Modals
  $('closeDeviceModalBtn').addEventListener('click', () => closeModal('deviceModal'));
  $('closeConfirmModalBtn').addEventListener('click', () => closeModal('confirmModal'));
  $('cancelConfirmBtn').addEventListener('click', () => closeModal('confirmModal'));
  $('confirmDeleteBtn').addEventListener('click', () => {
    if (state.pendingRemoveAdmin) {
      executeRemoveAdmin();
    } else {
      executePermanentDelete();
    }
  });

  ['deviceModal', 'donateModal', 'confirmModal'].forEach((id) => {
    $(id).addEventListener('click', (e) => {
      if (e.target === $(id)) closeModal(id);
    });
  });

  // Filter tabs & Search
  document.querySelectorAll('.filter-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.deviceFilter = btn.getAttribute('data-filter');
      renderAdminDevices();
    });
  });

  $('deviceSearchInput').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderAdminDevices();
  });

  // OTA Form Submit
  $('otaForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.role !== 'admin' && state.role !== 'owner') return;

    const latestVersionName = $('otaLatestVersionName').value.trim();
    const latestVersionCode = Number($('otaLatestVersionCode').value);
    const minSupportedVersionCode = Number($('otaMinSupportedCode').value);
    const forceUpdate = $('otaForceUpdate').checked;
    const downloadUrl = $('otaDownloadUrl').value.trim();
    const message = $('otaMessage').value.trim();

    try {
      await setDoc(
        doc(db, 'app_config', 'update'),
        {
          latestVersionName,
          latestVersionCode: Number.isFinite(latestVersionCode) ? latestVersionCode : 0,
          minSupportedVersionCode: Number.isFinite(minSupportedVersionCode) ? minSupportedVersionCode : 0,
          forceUpdate,
          downloadUrl,
          message,
          updatedBy: state.user.email,
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );
      showToast('Đã lưu cấu hình cập nhật OTA thành công!', 'success');
    } catch (err) {
      showToast(`Lỗi lưu cấu hình OTA: ${err.message}`, 'error');
    }
  });

  // Admin Search & Add Form Submit (Owner only)
  $('newAdminEmailInput').addEventListener('input', (e) => {
    if (!isCurrentUserOwner()) return;
    state.adminSearchQuery = e.target.value;
    renderAdminSearchResults();
  });

  $('addAdminForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!isCurrentUserOwner()) return;
    await addAdminByEmail($('newAdminEmailInput').value);
  });
}

async function init() {
  bindEvents();
  try {
    await getRedirectResult(auth);
  } catch (err) {
    showToast(`Lỗi đăng nhập Google: ${err.message}`, 'error');
  }

  onAuthStateChanged(auth, async (user) => {
    state.user = user || null;
    state.role = user ? await resolveUserRole(user) : 'guest';
    updateRoleUI();
    setupRoleSubscriptions();
  });
}

init();
