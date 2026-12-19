import {
  OTA_CACHE_KEY,
  FALLBACK_VERSION,
  db,
  state,
  $,
  formatTimeAgo,
  showToast,
  doc,
  setDoc,
  onSnapshot,
  serverTimestamp
} from './config.js';
import { isAdminOrOwner } from './auth.js';
import { formatVersionLabel } from './devices.js';

export function readOtaCache() {
  try {
    const raw = localStorage.getItem(OTA_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

export function writeOtaCache(data) {
  if (!data) return;
  try {
    localStorage.setItem(OTA_CACHE_KEY, JSON.stringify(data));
  } catch (_) {}
}

export function renderUpdateConfig() {
  const cfg = state.updateConfig;
  const heroChip = $('heroLatestVersionChip');
  const heroDl = $('heroDownloadApkBtn');
  const homeDl = $('homeDownloadApkBtn');
  const homeVerLabel = $('homeLatestVerLabel');
  const headerVer = $('headerAppVersion');
  const footerVer = $('footerAppVersion');
  const banner = $('updateBanner');

  if (!cfg) {
    if (headerVer) headerVer.textContent = FALLBACK_VERSION;
    if (footerVer) footerVer.textContent = FALLBACK_VERSION;
    if (heroChip) heroChip.textContent = `Mới nhất: ${FALLBACK_VERSION}`;
    banner?.classList.add('hidden');
    return;
  }

  const latestName = cfg.latestVersion || cfg.latestVersionName || '';
  const versionText = latestName ? formatVersionLabel(latestName) : FALLBACK_VERSION;
  const downloadUrl = cfg.apkUrlAndroid14 || cfg.downloadUrl || cfg.apkUrlLegacy || '';
  const forceUpdate = Boolean(cfg.forceUpdate);
  const message =
    cfg.changelog ||
    cfg.message ||
    'Đã có phiên bản mới với nhiều cải tiến hiệu năng và độ ổn định.';

  if (headerVer) headerVer.textContent = versionText;
  if (footerVer) footerVer.textContent = versionText;
  if (heroChip) heroChip.textContent = latestName ? `Mới nhất: ${versionText}` : '...';

  if (downloadUrl) {
    if (heroDl) {
      heroDl.href = downloadUrl;
      heroDl.classList.remove('hidden');
    }
    if (homeDl) {
      homeDl.href = downloadUrl;
      homeDl.classList.remove('hidden');
    }
    if (homeVerLabel) homeVerLabel.textContent = versionText;
    if ($('bannerDownloadBtn')) {
      $('bannerDownloadBtn').href = downloadUrl;
      $('bannerDownloadBtn').classList.remove('hidden');
    }
  } else {
    heroDl?.classList.add('hidden');
    homeDl?.classList.add('hidden');
    $('bannerDownloadBtn')?.classList.add('hidden');
  }

  const cleanLatest = String(latestName).replace(/^v/i, '');
  const hasOutdatedDevice = state.myDevices.some(
    (d) => d.appVersionName && String(d.appVersionName).replace(/^v/i, '') !== cleanLatest
  );
  const dismissedVer = sessionStorage.getItem('fcm_xter_dismissed_ver');
  const shouldShowBanner =
    Boolean(latestName) &&
    (forceUpdate || hasOutdatedDevice || Boolean(latestName)) &&
    dismissedVer !== cleanLatest;

  if (banner) {
    if (shouldShowBanner) {
      if ($('bannerVersionBadge')) $('bannerVersionBadge').textContent = versionText;
      if ($('bannerMessage')) $('bannerMessage').textContent = message;
      $('bannerForceBadge')?.classList.toggle('hidden', !forceUpdate);
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  }

  // Populate Admin/Owner OTA form
  if ($('otaLatestVersionName')) $('otaLatestVersionName').value = latestName;
  if ($('otaLatestVersionCode')) $('otaLatestVersionCode').value = Number(cfg.latestVersionCode ?? 0) || '';
  if ($('otaMinSupportedCode')) $('otaMinSupportedCode').value = Number(cfg.minSupportedVersionCode ?? 0) || 0;
  if ($('otaForceUpdate')) $('otaForceUpdate').checked = forceUpdate;
  if ($('otaDownloadUrl')) $('otaDownloadUrl').value = cfg.apkUrlAndroid14 || cfg.downloadUrl || '';
  if ($('otaApkUrlLegacy')) $('otaApkUrlLegacy').value = cfg.apkUrlLegacy || '';
  if ($('otaMessage')) $('otaMessage').value = cfg.changelog || cfg.message || '';
  if ($('otaLastSavedInfo') && cfg.updatedAt) {
    $('otaLastSavedInfo').textContent = `Cập nhật lần cuối: ${formatTimeAgo(cfg.updatedAt)}${cfg.updatedBy ? ` bởi ${cfg.updatedBy}` : ''}`;
  }
}

export function hydrateOtaFromCache() {
  const cached = readOtaCache();
  if (cached) {
    state.updateConfig = cached;
    renderUpdateConfig();
  }
}

export function subscribeUpdateConfig() {
  return onSnapshot(
    doc(db, 'app_config', 'update'),
    (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        state.updateConfig = data;
        writeOtaCache(data);
      } else {
        state.updateConfig = null;
      }
      renderUpdateConfig();
    },
    (err) => {
      console.warn('app_config/update listener:', err.message);
    }
  );
}

export function initOtaEvents() {
  $('dismissBannerBtn')?.addEventListener('click', () => {
    const ver = (state.updateConfig?.latestVersion || state.updateConfig?.latestVersionName || '').replace(/^v/i, '');
    sessionStorage.setItem('fcm_xter_dismissed_ver', ver);
    $('updateBanner')?.classList.add('hidden');
  });

  $('otaForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!isAdminOrOwner()) return;

    const latestVersion = $('otaLatestVersionName').value.trim();
    const latestVersionCode = Number($('otaLatestVersionCode').value);
    const minSupportedVersionCode = Number($('otaMinSupportedCode').value);
    const forceUpdate = $('otaForceUpdate').checked;
    const apkUrlAndroid14 = $('otaDownloadUrl').value.trim();
    const apkUrlLegacy = ($('otaApkUrlLegacy')?.value || '').trim();
    const changelog = $('otaMessage').value.trim();

    try {
      await setDoc(
        doc(db, 'app_config', 'update'),
        {
          latestVersion,
          latestVersionName: latestVersion,
          latestVersionCode: Number.isFinite(latestVersionCode) ? latestVersionCode : 0,
          minSupportedVersionCode: Number.isFinite(minSupportedVersionCode) ? minSupportedVersionCode : 0,
          forceUpdate,
          apkUrlAndroid14,
          apkUrlLegacy,
          downloadUrl: apkUrlAndroid14 || apkUrlLegacy,
          changelog,
          message: changelog,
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
}
