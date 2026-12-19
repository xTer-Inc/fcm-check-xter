import {
  OWNER_EMAIL,
  auth,
  db,
  googleProvider,
  state,
  $,
  showToast,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  doc,
  getDoc
} from './config.js';

export function isCurrentUserOwner() {
  return Boolean(
    state.user?.email &&
      state.user.email.trim().toLowerCase() === OWNER_EMAIL.toLowerCase()
  );
}

export function isAdminOrOwner() {
  return state.role === 'admin' || state.role === 'owner' || isCurrentUserOwner();
}

export async function handleGoogleSignIn() {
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

export async function handleSignOut() {
  await signOut(auth);
}

export async function resolveUserRole(user) {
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

export function updateRoleUI() {
  const isAuthed = Boolean(state.user);
  const isAdmin = isAdminOrOwner();
  const isOwner = isCurrentUserOwner();

  $('googleSignInBtn')?.classList.toggle('hidden', isAuthed);
  $('userChip')?.classList.toggle('hidden', !isAuthed);
  $('drawerSignInBtn')?.classList.toggle('hidden', isAuthed);
  $('drawerUserCard')?.classList.toggle('hidden', !isAuthed);
  $('drawerSignOutBtn')?.classList.toggle('hidden', !isAuthed);
  $('guestHero')?.classList.toggle('hidden', isAuthed);
  $('authedHomeSection')?.classList.toggle('hidden', !isAuthed);

  // Desktop & Drawer nav visibility
  document.querySelectorAll('[data-role="admin"]').forEach((el) => {
    el.classList.toggle('hidden', !isAdmin);
  });
  document.querySelectorAll('[data-role="owner"]').forEach((el) => {
    el.classList.toggle('hidden', !isOwner);
  });

  $('goToDevicesQuickBtn')?.classList.toggle('hidden', !isAdmin);
  $('addAdminForm')?.classList.toggle('hidden', !isOwner);
  if ($('addAdminSubmitBtn')) $('addAdminSubmitBtn').disabled = !isOwner;

  if (isAuthed) {
    const roleLabel = isOwner ? 'Owner' : isAdmin ? 'Admin' : 'Thành viên';
    if ($('userAvatar')) $('userAvatar').src = state.user.photoURL || './ic_launcher.png';
    if ($('userName')) $('userName').textContent = state.user.displayName || state.user.email;
    if ($('userRoleLabel')) $('userRoleLabel').textContent = roleLabel;

    if ($('drawerUserAvatar')) $('drawerUserAvatar').src = state.user.photoURL || './ic_launcher.png';
    if ($('drawerUserName')) $('drawerUserName').textContent = state.user.displayName || state.user.email;
    if ($('drawerUserRole')) $('drawerUserRole').textContent = `${roleLabel} • 🔒 Bảo mật`;

    if ($('homeUserAvatar')) $('homeUserAvatar').src = state.user.photoURL || './ic_launcher.png';
    if ($('homeUserName')) $('homeUserName').textContent = state.user.displayName || 'Người dùng Google';
    if ($('homeUserEmail')) $('homeUserEmail').textContent = state.user.email || '';
    if ($('homeUserRoleBadge')) {
      $('homeUserRoleBadge').textContent = isOwner ? '👑 Owner' : isAdmin ? '🛡️ Admin' : '👤 Thành viên';
    }
  }
}

export async function initAuth(onAuthResolved) {
  try {
    await getRedirectResult(auth);
  } catch (err) {
    showToast(`Lỗi đăng nhập Google: ${err.message}`, 'error');
  }

  onAuthStateChanged(auth, async (user) => {
    state.user = user || null;
    state.role = user ? await resolveUserRole(user) : 'guest';
    updateRoleUI();
    onAuthResolved();
  });
}
