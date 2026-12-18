import {
  OWNER_EMAIL,
  db,
  state,
  $,
  escapeHtml,
  showToast,
  toMillis,
  formatTimeAgo,
  openModal,
  closeModal,
  doc,
  setDoc,
  deleteDoc
} from './config.js';
import { isCurrentUserOwner } from './auth.js';

function findAdminRecordByEmail(email) {
  const target = String(email || '').trim().toLowerCase();
  if (!target) return null;
  return (
    state.adminsList.find(
      (adm) => String(adm.email || adm._id || '').trim().toLowerCase() === target
    ) || null
  );
}

export async function addAdminByEmail(rawEmail) {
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
      addedAt: new Date().toISOString()
    });
    if ($('newAdminEmailInput')) $('newAdminEmailInput').value = '';
    state.adminSearchQuery = '';
    renderAdminSearchResults();
    showToast(`Đã cấp quyền Admin cho ${email}`, 'success');
  } catch (err) {
    showToast(`Lỗi thêm Admin: ${err.message}`, 'error');
  }
}

export function promptRemoveAdmin(adminDocId, email) {
  if (!isCurrentUserOwner()) return;
  const normalized = String(email || adminDocId || '').trim().toLowerCase();
  if (!normalized || normalized === OWNER_EMAIL.toLowerCase()) {
    showToast('Không thể xóa quyền của tài khoản Owner.', 'warning');
    return;
  }

  state.pendingDeleteId = null;
  state.pendingRemoveAdmin = { id: adminDocId, email: email || adminDocId };
  const modalTitle = $('confirmModal')?.querySelector('.section-title');
  if (modalTitle) modalTitle.textContent = '⚠️ Xác nhận thu hồi quyền Admin';
  if ($('confirmDeleteBtn')) $('confirmDeleteBtn').textContent = 'Xóa quyền';
  if ($('confirmModalText')) {
    $('confirmModalText').innerHTML = `Bạn có chắc muốn thu hồi quyền Admin của <span class="mono" style="color:#fff;">${escapeHtml(email || adminDocId)}</span> khỏi collection <strong>admins</strong>?`;
  }
  openModal('confirmModal');
}

export async function executeRemoveAdmin() {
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

export function renderAdminSearchResults() {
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

export function renderAdminsList() {
  const container = $('adminsList');
  const countBadge = $('adminsCountBadge');
  const isOwner = isCurrentUserOwner();

  if (countBadge) {
    countBadge.textContent = `${state.adminsList.length} Admin`;
  }
  if (!container) return;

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

export function initAdminsEvents() {
  $('newAdminEmailInput')?.addEventListener('input', (e) => {
    if (!isCurrentUserOwner()) return;
    state.adminSearchQuery = e.target.value;
    renderAdminSearchResults();
  });

  $('addAdminForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!isCurrentUserOwner()) return;
    await addAdminByEmail($('newAdminEmailInput')?.value || '');
  });
}
