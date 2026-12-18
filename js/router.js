import { state, $ } from './config.js';
import { isAdminOrOwner, isCurrentUserOwner } from './auth.js';

const VALID_ROUTES = ['home', 'devices', 'approvals', 'ota', 'admins'];

let onRouteChangeCallback = null;

export function parseHashRoute() {
  const raw = (window.location.hash || '#home').replace(/^#/, '').trim().toLowerCase();
  return VALID_ROUTES.includes(raw) ? raw : 'home';
}

export function applyRoute(route, { updateHash = false } = {}) {
  let target = VALID_ROUTES.includes(route) ? route : 'home';

  // Enforce role guards when user is resolved (or keep hash if still loading)
  if (state.user) {
    if ((target === 'devices' || target === 'approvals' || target === 'ota') && !isAdminOrOwner()) {
      target = 'home';
    }
    if (target === 'admins' && !isCurrentUserOwner()) {
      target = 'home';
    }
  }

  state.activeRoute = target;
  if (updateHash && window.location.hash !== `#${target}`) {
    window.location.hash = `#${target}`;
  }

  // Both #devices and #approvals render #viewDevices (approvals sets filter = pending_approval)
  const viewKey = target === 'approvals' ? 'devices' : target;
  const views = ['home', 'devices', 'ota', 'admins'];
  views.forEach((v) => {
    const el = $(`view${v.charAt(0).toUpperCase() + v.slice(1)}`);
    if (el) el.classList.toggle('hidden', v !== viewKey);
  });

  if (target === 'approvals') {
    state.deviceFilter = 'pending_approval';
    document.querySelectorAll('.filter-tab').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-filter') === 'pending_approval');
    });
  } else if (target === 'devices' && state.deviceFilter === 'pending_approval') {
    state.deviceFilter = 'all';
    document.querySelectorAll('.filter-tab').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-filter') === 'all');
    });
  }

  // Highlight active nav pills in both top header and drawer
  document.querySelectorAll('[data-route]').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-route') === target);
  });

  if (typeof onRouteChangeCallback === 'function') {
    onRouteChangeCallback(target);
  }
}

export function navigateTo(route) {
  applyRoute(route, { updateHash: true });
  closeNavDrawer();
}

export function openNavDrawer() {
  $('navDrawerBackdrop')?.classList.add('open');
  $('navDrawer')?.classList.add('open');
}

export function closeNavDrawer() {
  $('navDrawerBackdrop')?.classList.remove('open');
  $('navDrawer')?.classList.remove('open');
}

export function initRouter(onRouteChange) {
  onRouteChangeCallback = onRouteChange;

  document.querySelectorAll('[data-route]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      navigateTo(btn.getAttribute('data-route'));
    });
  });

  $('hamburgerBtn')?.addEventListener('click', openNavDrawer);
  $('closeDrawerBtn')?.addEventListener('click', closeNavDrawer);
  $('navDrawerBackdrop')?.addEventListener('click', closeNavDrawer);

  window.addEventListener('hashchange', () => {
    applyRoute(parseHashRoute());
  });

  // Apply initial hash route immediately on load
  applyRoute(parseHashRoute());
}
