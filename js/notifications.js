import {
  db,
  state,
  $,
  escapeHtml,
  showToast,
  formatTimeAgo,
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp
} from './config.js';
import { isAdminOrOwner } from './auth.js';

const READ_KEY = 'fcm_xter_read_notifs';
let currentAnnTab = 'web'; // 'web' | 'app'
let editingAnnId = null;

function getReadIds() {
  try {
    const raw = localStorage.getItem(READ_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch (_) {
    return new Set();
  }
}

function markAllWebAsRead() {
  const ids = state.webAnnouncements.filter((a) => a.isActive !== false).map((a) => a._id);
  try {
    localStorage.setItem(READ_KEY, JSON.stringify(ids));
  } catch (_) {}
  renderBellNotifications();
}

export function renderBellNotifications() {
  const badge = $('bellBadge');
  const listEl = $('notifPopoverList');
  const activeWeb = state.webAnnouncements.filter((a) => a.isActive !== false);
  const readSet = getReadIds();
  const unreadCount = activeWeb.filter((a) => !readSet.has(a._id)).length;

  if (badge) {
    badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
    badge.classList.toggle('hidden', unreadCount === 0);
  }

  if (!listEl) return;
  if (!activeWeb.length) {
    listEl.innerHTML = '<div class="section-sub" style="padding:12px 4px;text-align:center;">Không có thông báo mới.</div>';
    return;
  }

  listEl.innerHTML = activeWeb
    .map((item) => {
      const isUnread = !readSet.has(item._id);
      return `
        <div class="toggle-row" style="flex-direction:column;align-items:flex-start;gap:4px;margin-bottom:8px;${isUnread ? 'border-color:rgba(139,92,246,0.5);background:rgba(139,92,246,0.12);' : ''}">
          <div style="display:flex;align-items:center;justify-content:space-between;width:100%;gap:8px;">
            <strong style="font-size:0.84rem;">${escapeHtml(item.title || 'Thông báo')}</strong>
            ${isUnread ? '<span class="badge badge-red" style="font-size:0.65rem;padding:2px 7px;">Mới</span>' : ''}
          </div>
          <div style="font-size:0.8rem;color:var(--text-primary);white-space:pre-line;">${escapeHtml(item.body || item.message || '')}</div>
          <div style="font-size:0.7rem;color:var(--text-muted);">${escapeHtml(formatTimeAgo(item.createdAt))}</div>
        </div>
      `;
    })
    .join('');
}

function getActiveCollectionName() {
  return currentAnnTab === 'app' ? 'announcements_app' : 'announcements_web';
}

export function renderAnnouncementsManager() {
  const listEl = $('announcementsManageList');
  if (!listEl) return;
  if (!isAdminOrOwner()) {
    listEl.innerHTML = '';
    return;
  }

  const items = currentAnnTab === 'app' ? state.appAnnouncements : state.webAnnouncements;
  if (!items.length) {
    listEl.innerHTML = `<div class="empty-state">Chưa có thông báo nào trong <span class="mono">${getActiveCollectionName()}</span>.</div>`;
    return;
  }

  listEl.innerHTML = items
    .map((item) => {
      const active = item.isActive !== false;
      return `
        <div class="toggle-row" style="flex-wrap:wrap;">
          <div style="flex:1;min-width:210px;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
              <strong>${escapeHtml(item.title || 'Thông báo')}</strong>
              <span class="badge ${active ? 'badge-green' : 'badge-gray'}">${active ? 'Đang bật' : 'Đã tắt'}</span>
            </div>
            <div style="font-size:0.82rem;color:var(--text-secondary);white-space:pre-line;">${escapeHtml(item.body || item.message || '')}</div>
            <div style="font-size:0.72rem;color:var(--text-muted);margin-top:4px;">
              ${escapeHtml(item.updatedBy || item.createdBy || 'Admin')} • ${escapeHtml(formatTimeAgo(item.updatedAt || item.createdAt))}
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-glass btn-sm" data-ann-toggle="${escapeHtml(item._id)}" data-ann-active="${active}">${active ? 'Tắt' : 'Bật'}</button>
            <button type="button" class="btn btn-glass btn-sm" data-ann-edit="${escapeHtml(item._id)}">Sửa</button>
            <button type="button" class="btn btn-danger btn-sm" data-ann-delete="${escapeHtml(item._id)}">Xóa</button>
          </div>
        </div>
      `;
    })
    .join('');

  const colName = getActiveCollectionName();

  listEl.querySelectorAll('[data-ann-toggle]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!isAdminOrOwner()) return;
      const id = btn.getAttribute('data-ann-toggle');
      const cur = btn.getAttribute('data-ann-active') === 'true';
      try {
        await updateDoc(doc(db, colName, id), {
          isActive: !cur,
          updatedBy: state.user.email,
          updatedAt: serverTimestamp()
        });
        showToast(!cur ? 'Đã bật thông báo' : 'Đã tắt thông báo', 'success');
      } catch (err) {
        showToast(`Lỗi cập nhật: ${err.message}`, 'error');
      }
    });
  });

  listEl.querySelectorAll('[data-ann-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-ann-edit');
      const found = items.find((i) => i._id === id);
      if (!found) return;
      editingAnnId = id;
      $('annTitleInput').value = found.title || '';
      $('annBodyInput').value = found.body || found.message || '';
      $('annActiveInput').checked = found.isActive !== false;
      $('annSubmitBtn').textContent = '💾 Cập nhật thông báo';
      $('annCancelEditBtn').classList.remove('hidden');
      $('annTitleInput').focus();
    });
  });

  listEl.querySelectorAll('[data-ann-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!isAdminOrOwner()) return;
      const id = btn.getAttribute('data-ann-delete');
      try {
        await deleteDoc(doc(db, colName, id));
        showToast('Đã xóa thông báo', 'success');
      } catch (err) {
        showToast(`Lỗi xóa thông báo: ${err.message}`, 'error');
      }
    });
  });
}

function resetAnnForm() {
  editingAnnId = null;
  if ($('annTitleInput')) $('annTitleInput').value = '';
  if ($('annBodyInput')) $('annBodyInput').value = '';
  if ($('annActiveInput')) $('annActiveInput').checked = true;
  if ($('annSubmitBtn')) $('annSubmitBtn').textContent = '📢 Đăng thông báo';
  $('annCancelEditBtn')?.classList.add('hidden');
}

export function subscribeWebAnnouncements() {
  const q = query(collection(db, 'announcements_web'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      state.webAnnouncements = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
      renderBellNotifications();
      renderAnnouncementsManager();
    },
    (err) => console.warn('announcements_web listener:', err.message)
  );
}

export function subscribeAppAnnouncements() {
  const q = query(collection(db, 'announcements_app'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      state.appAnnouncements = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
      renderAnnouncementsManager();
    },
    (err) => console.warn('announcements_app listener:', err.message)
  );
}

export function initNotificationsEvents() {
  const bellBtn = $('bellBtn');
  const popover = $('notifPopover');

  bellBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = popover?.classList.contains('hidden');
    popover?.classList.toggle('hidden');
    if (willOpen) markAllWebAsRead();
  });

  $('markNotifsReadBtn')?.addEventListener('click', markAllWebAsRead);

  document.addEventListener('click', (e) => {
    if (popover && !popover.classList.contains('hidden') && !e.target.closest('.bell-wrap')) {
      popover.classList.add('hidden');
    }
  });

  document.querySelectorAll('[data-ann-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-ann-tab]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentAnnTab = btn.getAttribute('data-ann-tab');
      resetAnnForm();
      renderAnnouncementsManager();
    });
  });

  $('annCancelEditBtn')?.addEventListener('click', resetAnnForm);

  $('announcementForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!isAdminOrOwner()) return;

    const title = $('annTitleInput').value.trim();
    const body = $('annBodyInput').value.trim();
    const isActive = $('annActiveInput').checked;
    if (!title || !body) return;

    const colName = getActiveCollectionName();
    try {
      if (editingAnnId) {
        await updateDoc(doc(db, colName, editingAnnId), {
          title,
          body,
          message: body,
          isActive,
          updatedBy: state.user.email,
          updatedAt: serverTimestamp()
        });
        showToast('Đã cập nhật thông báo!', 'success');
      } else {
        await addDoc(collection(db, colName), {
          title,
          body,
          message: body,
          isActive,
          createdBy: state.user.email,
          updatedBy: state.user.email,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        showToast('Đã đăng thông báo mới!', 'success');
      }
      resetAnnForm();
    } catch (err) {
      showToast(`Lỗi lưu thông báo: ${err.message}`, 'error');
    }
  });
}
