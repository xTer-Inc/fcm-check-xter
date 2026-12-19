import {
  auth,
  db,
  state,
  $,
  escapeHtml,
  showToast,
  toMillis,
  formatTimeAgo,
  openModal,
  closeModal,
  signOut,
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp
} from './config.js';

const SESSION_ID_KEY = 'fcm_xter_session_id';
let sessionsUnsubscribe = null;
let heartbeatTimer = null;
let hasSeenCurrentSession = false;

export function getOrCreateSessionId() {
  let id = localStorage.getItem(SESSION_ID_KEY);
  if (!id) {
    id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(SESSION_ID_KEY, id);
  }
  return id;
}

function parseUserAgent(ua) {
  const s = ua || navigator.userAgent || '';
  let browser = 'Trình duyệt Web';
  if (/Edg\//i.test(s)) browser = 'Microsoft Edge';
  else if (/OPR\//i.test(s) || /Opera/i.test(s)) browser = 'Opera';
  else if (/Chrome\//i.test(s) && !/Edg\//i.test(s)) browser = 'Google Chrome';
  else if (/Safari\//i.test(s) && !/Chrome\//i.test(s)) browser = 'Safari';
  else if (/Firefox\//i.test(s)) browser = 'Mozilla Firefox';

  let os = 'Thiết bị không rõ';
  if (/Windows NT/i.test(s)) os = 'Windows';
  else if (/iPhone/i.test(s)) os = 'iPhone (iOS)';
  else if (/iPad/i.test(s)) os = 'iPad (iPadOS)';
  else if (/Android/i.test(s)) os = 'Android';
  else if (/Mac OS X/i.test(s)) os = 'macOS';
  else if (/Linux/i.test(s)) os = 'Linux';

  return {
    browser,
    os,
    deviceName: `${browser} trên ${os}`
  };
}

async function fetchApproxIp() {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    const res = await fetch('https://api.ipify.org?format=json', { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return 'Không xác định';
    const data = await res.json();
    return data?.ip || 'Không xác định';
  } catch (_) {
    return 'Không xác định';
  }
}

export function stopSessionTracking() {
  if (sessionsUnsubscribe) {
    try { sessionsUnsubscribe(); } catch (_) {}
    sessionsUnsubscribe = null;
  }
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  hasSeenCurrentSession = false;
  state.activeSessions = [];
}

export async function startSessionTracking(user) {
  stopSessionTracking();
  if (!user?.uid) return;

  const sessionId = getOrCreateSessionId();
  const { browser, os, deviceName } = parseUserAgent(navigator.userAgent);
  const ipAddress = await fetchApproxIp();
  const sessionRef = doc(db, 'user_sessions', user.uid, 'sessions', sessionId);

  try {
    await setDoc(
      sessionRef,
      {
        sessionId,
        deviceName,
        browser,
        os,
        ipAddress,
        userAgent: navigator.userAgent || '',
        loginAt: serverTimestamp(),
        lastActiveAt: serverTimestamp()
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('Không thể ghi nhận phiên đăng nhập:', err.message);
  }

  heartbeatTimer = setInterval(() => {
    if (!state.user?.uid) return;
    setDoc(
      doc(db, 'user_sessions', state.user.uid, 'sessions', sessionId),
      { lastActiveAt: serverTimestamp() },
      { merge: true }
    ).catch(() => {});
  }, 120_000);

  const q = query(
    collection(db, 'user_sessions', user.uid, 'sessions'),
    orderBy('lastActiveAt', 'desc')
  );

  sessionsUnsubscribe = onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
      state.activeSessions = list;

      const currentExists = list.some((s) => (s.sessionId || s._id) === sessionId);
      if (currentExists) {
        hasSeenCurrentSession = true;
      } else if (hasSeenCurrentSession && state.user) {
        // Session was revoked remotely from another device
        hasSeenCurrentSession = false;
        showToast('Phiên đăng nhập này đã bị đăng xuất từ xa.', 'warning');
        signOut(auth);
        return;
      }

      renderSessionsList();
    },
    (err) => {
      console.warn('user_sessions listener:', err.message);
    }
  );
}

export function renderSessionsList() {
  const container = $('securitySessionsList');
  if (!container) return;

  const list = state.activeSessions || [];
  const currentId = getOrCreateSessionId();

  if (!list.length) {
    container.innerHTML = '<div class="empty-state">Chưa có phiên đăng nhập nào được ghi nhận.</div>';
    return;
  }

  container.innerHTML = list
    .map((sess) => {
      const sid = sess.sessionId || sess._id;
      const isCurrent = sid === currentId;
      const loginText = toMillis(sess.loginAt)
        ? new Date(toMillis(sess.loginAt)).toLocaleString('vi-VN')
        : 'Vừa đăng nhập';
      const activeText = formatTimeAgo(sess.lastActiveAt);

      return `
        <div class="session-item">
          <div class="session-info">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong style="font-size:0.9rem;">${escapeHtml(sess.deviceName || 'Trình duyệt Web')}</strong>
              ${isCurrent ? '<span class="badge badge-green">Thiết bị này</span>' : ''}
            </div>
            <div style="font-size:0.76rem;color:var(--text-secondary);margin-top:3px;">
              IP: <span class="mono">${escapeHtml(sess.ipAddress || 'Không xác định')}</span>
            </div>
            <div style="font-size:0.74rem;color:var(--text-muted);margin-top:2px;">
              Đăng nhập: ${escapeHtml(loginText)} • Hoạt động: ${escapeHtml(activeText)}
            </div>
          </div>

          <div class="session-menu-wrap">
            <button type="button" class="btn btn-glass btn-icon session-dots-btn" data-session-dots="${escapeHtml(sid)}" aria-label="Tùy chọn phiên">
              ⋮
            </button>
            <div class="session-dropdown hidden" id="sessMenu_${escapeHtml(sid)}">
              <button type="button" class="dropdown-item dropdown-item-danger" data-revoke-session="${escapeHtml(sid)}">
                🚪 Đăng xuất thiết bị này
              </button>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('[data-session-dots]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const sid = btn.getAttribute('data-session-dots');
      const targetMenu = $(`sessMenu_${sid}`);
      const isOpen = targetMenu && !targetMenu.classList.contains('hidden');
      container.querySelectorAll('.session-dropdown').forEach((m) => m.classList.add('hidden'));
      if (targetMenu && !isOpen) {
        targetMenu.classList.remove('hidden');
      }
    });
  });

  container.querySelectorAll('[data-revoke-session]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const sid = btn.getAttribute('data-revoke-session');
      if (!state.user?.uid || !sid) return;
      try {
        await deleteDoc(doc(db, 'user_sessions', state.user.uid, 'sessions', sid));
        showToast('Đã đăng xuất phiên thiết bị.', 'success');
        if (sid === currentId) {
          closeModal('securityModal');
          await signOut(auth);
        }
      } catch (err) {
        showToast(`Không thể đăng xuất phiên: ${err.message}`, 'error');
      }
    });
  });
}

export function openSecurityModal() {
  renderSessionsList();
  openModal('securityModal');
}

export function initSessionsEvents() {
  $('closeSecurityModalBtn')?.addEventListener('click', () => closeModal('securityModal'));

  $('securityModal')?.addEventListener('click', (e) => {
    if (e.target === $('securityModal')) {
      closeModal('securityModal');
    } else if (!e.target.closest('.session-menu-wrap')) {
      $('securitySessionsList')?.querySelectorAll('.session-dropdown').forEach((m) => m.classList.add('hidden'));
    }
  });
}
