import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

export const firebaseConfig = {
  apiKey: "AIzaSyBjVPC1l782K5in5m0EwYxq6gaFsRSTcck",
  authDomain: "fcm-xter-cloud.firebaseapp.com",
  projectId: "fcm-xter-cloud",
  storageBucket: "fcm-xter-cloud.firebasestorage.app",
  messagingSenderId: "745049869859",
  appId: "1:745049869859:web:360e3759793444575feb96"
};

export const OWNER_EMAIL = "trannguyen200829@gmail.com";
export const OTA_CACHE_KEY = "fcm_xter_ota_cache";
export const FALLBACK_VERSION = "v1.2.277";
export const ACTIVE_WINDOW_MS = 10 * 60 * 1000;

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const state = {
  user: null,
  role: 'guest', // 'guest' | 'user' | 'admin' | 'owner'
  lang: localStorage.getItem('fcm_xter_lang') || 'vi',
  activeRoute: 'home',
  deviceFilter: 'all',
  searchQuery: '',
  updateConfig: null,
  myDevices: [],
  allDevices: [],
  accessMap: new Map(),
  adminsList: [],
  adminSearchQuery: '',
  activeSessions: [],
  webAnnouncements: [],
  appAnnouncements: [],
  selectedDeviceId: null,
  pendingDeleteId: null,
  pendingRemoveAdmin: null,
  unsubscribers: []
};

export const $ = (id) => document.getElementById(id);

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function showToast(message, type = 'info') {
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

export function toMillis(val) {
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

export function formatTimeAgo(val) {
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

export function openModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.add('open');
  el.setAttribute('aria-hidden', 'false');
}

export function closeModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.remove('open');
  el.setAttribute('aria-hidden', 'true');
}

export function clearSubscriptions() {
  state.unsubscribers.forEach((unsub) => {
    try { unsub(); } catch (_) {}
  });
  state.unsubscribers = [];
}

export {
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  collection,
  doc,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  serverTimestamp
};
