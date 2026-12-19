import {
  db,
  state,
  $,
  showToast,
  openModal,
  closeModal,
  clearSubscriptions,
  collection,
  onSnapshot,
  query,
  where
} from './config.js';
import {
  handleGoogleSignIn,
  handleSignOut,
  initAuth,
  isAdminOrOwner,
  isCurrentUserOwner
} from './auth.js';
import { initRouter, applyRoute, parseHashRoute, navigateTo, closeNavDrawer } from './router.js';
import {
  startSessionTracking,
  stopSessionTracking,
  openSecurityModal,
  initSessionsEvents
} from './sessions.js';
import {
  renderMyDevices,
  renderAdminDevices,
  executePermanentDelete,
  closeDeviceModal,
  initDevicesEvents
} from './devices.js';
import {
  renderAdminsList,
  renderAdminSearchResults,
  executeRemoveAdmin,
  initAdminsEvents
} from './admins.js';
import {
  subscribeWebAnnouncements,
  subscribeAppAnnouncements,
  initNotificationsEvents
} from './notifications.js';
import {
  hydrateOtaFromCache,
  subscribeUpdateConfig,
  renderUpdateConfig,
  initOtaEvents
} from './ota.js';

const I18N = {
  vi: {
    loginGoogle: 'Đăng nhập Google',
    donate: 'Ủng hộ',
    home: 'Trang chủ',
    devices: 'Thiết bị',
    approvals: 'Phê duyệt',
    ota: 'Cập nhật OTA',
    admins: 'Quản trị viên'
  },
  en: {
    loginGoogle: 'Sign in with Google',
    donate: 'Donate',
    home: 'Home',
    devices: 'Devices',
    approvals: 'Approvals',
    ota: 'OTA Update',
    admins: 'Admins'
  }
};

function applyLanguage(lang) {
  state.lang = lang === 'en' ? 'en' : 'vi';
  localStorage.setItem('fcm_xter_lang', state.lang);
  document.documentElement.lang = state.lang;

  document.querySelectorAll('.lang-opt').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-lang') === state.lang);
  });

  const dict = I18N[state.lang];
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (dict[key]) el.textContent = dict[key];
  });
}

function setupRoleSubscriptions() {
  clearSubscriptions();

  // Real-time OTA & Web announcements always active
  state.unsubscribers.push(subscribeUpdateConfig());
  state.unsubscribers.push(subscribeWebAnnouncements());

  if (!state.user) {
    stopSessionTracking();
    state.myDevices = [];
    state.allDevices = [];
    state.accessMap.clear();
    state.adminsList = [];
    state.appAnnouncements = [];
    return;
  }

  startSessionTracking(state.user);

  // Current user's own devices
  const myQuery = query(collection(db, 'devices'), where('email', '==', state.user.email));
  state.unsubscribers.push(
    onSnapshot(
      myQuery,
      (snap) => {
        state.myDevices = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
        renderMyDevices();
        renderUpdateConfig();
      },
      (err) => console.warn('myDevices listener:', err.message)
    )
  );

  // Owner & Admin shared subscriptions
  if (isAdminOrOwner()) {
    state.unsubscribers.push(subscribeAppAnnouncements());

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

  // Admin & Owner: read admins list so role icons render in Devices table
  if (isAdminOrOwner()) {
    state.unsubscribers.push(
      onSnapshot(
        collection(db, 'admins'),
        (snap) => {
          state.adminsList = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
          renderAdminDevices();
          if (isCurrentUserOwner()) {
            renderAdminsList();
            renderAdminSearchResults();
          }
        },
        (err) => {
          if (isCurrentUserOwner()) {
            showToast(`Lỗi tải danh sách Admin: ${err.message}`, 'error');
          }
        }
      )
    );
  }
}

function bindGlobalEvents() {
  $('googleSignInBtn')?.addEventListener('click', handleGoogleSignIn);
  $('heroGoogleSignInBtn')?.addEventListener('click', handleGoogleSignIn);
  $('drawerSignInBtn')?.addEventListener('click', handleGoogleSignIn);
  $('dropdownSignOutBtn')?.addEventListener('click', () => {
    $('profileDropdown')?.classList.add('hidden');
    handleSignOut();
  });
  $('drawerSignOutBtn')?.addEventListener('click', () => {
    closeNavDrawer();
    handleSignOut();
  });
  $('goToDevicesQuickBtn')?.addEventListener('click', () => navigateTo('devices'));

  // Desktop profile dropdown & Security modal
  $('profileMenuBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const dd = $('profileDropdown');
    const willOpen = dd?.classList.contains('hidden');
    dd?.classList.toggle('hidden');
    $('profileMenuBtn')?.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
  });

  $('openSecurityBtn')?.addEventListener('click', () => {
    $('profileDropdown')?.classList.add('hidden');
    openSecurityModal();
  });

  $('drawerUserCard')?.addEventListener('click', () => {
    closeNavDrawer();
    openSecurityModal();
  });

  document.addEventListener('click', (e) => {
    const dd = $('profileDropdown');
    if (dd && !dd.classList.contains('hidden') && !e.target.closest('.profile-menu-wrap')) {
      dd.classList.add('hidden');
      $('profileMenuBtn')?.setAttribute('aria-expanded', 'false');
    }
  });

  // Language switcher
  document.querySelectorAll('.lang-opt').forEach((btn) => {
    btn.addEventListener('click', () => applyLanguage(btn.getAttribute('data-lang')));
  });

  // Donate modal
  $('openDonateBtn')?.addEventListener('click', () => openModal('donateModal'));
  $('drawerDonateBtn')?.addEventListener('click', () => openModal('donateModal'));
  $('homeOpenDonateBtn')?.addEventListener('click', () => openModal('donateModal'));
  $('homeQrThumb')?.addEventListener('click', () => openModal('donateModal'));
  $('closeDonateModalBtn')?.addEventListener('click', () => closeModal('donateModal'));
  $('copyBankBtn')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText('0394783249');
      showToast('Đã sao chép số tài khoản 0394783249 (MB Bank)', 'success');
    } catch (_) {
      showToast('Số tài khoản: 0394783249', 'info');
    }
  });

  // Confirm modal
  $('closeConfirmModalBtn')?.addEventListener('click', () => closeModal('confirmModal'));
  $('cancelConfirmBtn')?.addEventListener('click', () => closeModal('confirmModal'));
  $('confirmDeleteBtn')?.addEventListener('click', () => {
    if (state.pendingRemoveAdmin) {
      executeRemoveAdmin();
    } else {
      executePermanentDelete();
    }
  });

  // Backdrop click close
  ['deviceModal', 'donateModal', 'confirmModal'].forEach((id) => {
    $(id)?.addEventListener('click', (e) => {
      if (e.target === $(id)) {
        if (id === 'deviceModal') closeDeviceModal();
        else closeModal(id);
      }
    });
  });
}

function init() {
  applyLanguage(state.lang);
  hydrateOtaFromCache();
  bindGlobalEvents();
  initDevicesEvents();
  initAdminsEvents();
  initNotificationsEvents();
  initOtaEvents();
  initSessionsEvents();
  initRouter();

  initAuth(() => {
    applyRoute(parseHashRoute());
    setupRoleSubscriptions();
  });
}

init();
