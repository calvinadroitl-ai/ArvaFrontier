import { apiRequest, clearAuthToken, setAuthToken, setOnUnauthorized } from './api.js';
import { getOffsetDateIso } from './utils.js';

export const store = {
  loading: true,
  apiError: '',
  appState: null,
  demoAccounts: [],
  adminBootstrap: {
    configured: true,
    bootstrapRequired: false,
  },
  session: {
    isAuthenticated: false,
    activeRole: null,
  },
  farmerPage: 'dashboard',
  buyerPage: 'catalog',
  adminPage: 'overview',
  selectedProductId: null,
  selectedOrderId: null,
  confirmDeleteId: null,
  drawerOpen: null, // 'notifications' | 'order-detail' | null
  modal: null, // { type: string, data?: any }
  weatherLoading: false,
  buyerCatalogFilters: {
    search: '',
    category: 'Semua',
    grade: 'Semua',
    priceRange: 'Semua',
    sort: 'rating',
  },
  farmerOrderFilters: {
    search: '',
    status: 'semua',
  },
  buyerOrderTab: 'aktif',
  financeFilter: 'all',
  selectedWeatherDayIdx: 0,
  assistantFilter: 'all',
};

const listeners = new Set();
let syncTimer = null;
let lastFingerprint = '';

// Penyimpanan lokal browser untuk data sementara/harian (tanpa tabel DB):
// keranjang buyer, checklist cuaca, catatan kebun, dan status baca notifikasi.
function readLocalJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch (_e) {
    return fallback;
  }
}

function writeLocalJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (_e) {
    // Abaikan jika localStorage tidak tersedia
  }
}

function getCurrentActorId(appState = store.appState) {
  if (!appState) return 'anon';
  if (appState.currentRole === 'petani') return appState.farmerProfile?.userId || appState.farmerProfile?.id || 'farmer';
  if (appState.currentRole === 'admin') return appState.adminProfile?.id || 'admin';
  return appState.buyerProfile?.id || 'buyer';
}

function getCartStorageKey(buyerId) {
  return `kh_cart_${buyerId}`;
}

function getChecklistStorageKey(companyId) {
  return `kh_checklist_${companyId}`;
}

function getGardenNotesStorageKey(companyId) {
  return `kh_notes_${companyId}`;
}

function getNotifReadStorageKey(actorId) {
  return `kh_read_notifs_${actorId}`;
}

function buildDynamicWeatherChecklist(companyId, weatherForecast = []) {
  const today = weatherForecast[0] || {};
  const rain = Number(today.rainChance || 0);
  const humidity = Number(today.humidity || 72);
  const savedChecked = readLocalJson(getChecklistStorageKey(companyId), {});

  const templates = [
    {
      id: 'wc-1',
      label:
        rain >= 70
          ? `Bersihkan parit drainase kebun segera (peluang hujan ${rain}% hari ini)`
          : 'Periksa kondisi parit drainase dan kelembapan bedengan utama',
    },
    {
      id: 'wc-2',
      label:
        rain >= 60
          ? 'Majukan jadwal petik sayur daun & buah ke sesi pagi sebelum hujan turun'
          : 'Jadwalkan pemetikan pagi agar kesegaran komoditas tetap optimal',
    },
    {
      id: 'wc-3',
      label: 'Siapkan peti berventilasi dan terpal pelindung di area muat kebun',
    },
    {
      id: 'wc-4',
      label:
        humidity >= 85
          ? `Buka ventilasi greenhouse untuk menekan kelembapan tinggi (${humidity}%)`
          : 'Lakukan pemupukan rutin & pengecekan gulma pada blok panen berikutnya',
    },
  ];

  return templates.map((item) => ({
    id: item.id,
    label: item.label,
    checked: Boolean(savedChecked[item.id]),
  }));
}

function hydrateCartForBuyer(buyerId, products = []) {
  const rawCart = readLocalJson(getCartStorageKey(buyerId), []);
  if (!Array.isArray(rawCart)) return [];
  const productMap = new Map(products.map((p) => [p.id, p]));
  return rawCart.map((ci) => {
    const prod = productMap.get(ci.productId);
    const isAvailable = Boolean(prod && Number(prod.stock) > 0);
    return {
      productId: ci.productId,
      productName: prod?.name || ci.productName || ci.productId,
      qty: Number(ci.qty) || 1,
      deliveryDate: ci.deliveryDate || getOffsetDateIso(1),
      timeSlot: ci.timeSlot || '06:00 - 09:00',
      notes: ci.notes || '',
      isAvailable,
      availableStock: prod ? Number(prod.stock) : 0,
    };
  });
}

function hydrateClientState(data) {
  if (!data) return data;
  const actorId = getCurrentActorId(data);
  const readList = readLocalJson(getNotifReadStorageKey(actorId), []);
  const readSet = new Set(Array.isArray(readList) ? readList : []);

  const next = {
    ...data,
    notifications: (data.notifications || []).map((n) => ({
      ...n,
      read: Boolean(n.read || readSet.has(n.id)),
    })),
  };

  if (data.currentRole === 'buyer' && data.buyerProfile?.id) {
    next.cart = hydrateCartForBuyer(data.buyerProfile.id, data.products || []);
  }

  if (data.currentRole === 'petani' && data.farmerProfile?.id) {
    const cid = data.farmerProfile.id;
    next.weatherChecklist = buildDynamicWeatherChecklist(cid, data.weatherForecast || []);
    const savedNotes = readLocalJson(getGardenNotesStorageKey(cid), []);
    next.gardenNotes = Array.isArray(savedNotes) ? savedNotes : [];
  }

  return next;
}

// Keranjang belanja lokal (Buyer)
export function addLocalCartItem({ productId, qty, deliveryDate = '', timeSlot = '06:00 - 09:00', notes = '' }) {
  const appState = store.appState;
  if (!appState || appState.currentRole !== 'buyer') return false;
  const buyerId = appState.buyerProfile?.id;
  const prod = (appState.products || []).find((p) => p.id === productId);
  if (!prod) {
    showToast('Produk tidak ditemukan di katalog aktif.', 'error');
    return false;
  }
  if (Number(prod.stock) <= 0) {
    showToast(`Stok ${prod.name} sedang habis.`, 'error');
    return false;
  }

  const rawCart = readLocalJson(getCartStorageKey(buyerId), []);
  const list = Array.isArray(rawCart) ? [...rawCart] : [];
  const idx = list.findIndex((i) => i.productId === productId);
  const addQty = Math.max(1, Number(qty) || Number(prod.moq) || 1);
  const existingQty = idx >= 0 ? Number(list[idx].qty) || 0 : 0;
  const nextQty = existingQty + addQty;

  if (nextQty < Number(prod.moq)) {
    showToast(`Jumlah minimal order ${prod.name} adalah ${prod.moq} ${prod.unit}.`, 'error');
    return false;
  }
  if (nextQty > Number(prod.stock)) {
    showToast(`Stok tersedia ${prod.name} hanya ${prod.stock} ${prod.unit}.`, 'error');
    return false;
  }

  const entry = {
    productId,
    productName: prod.name,
    qty: nextQty,
    deliveryDate: deliveryDate || (idx >= 0 ? list[idx].deliveryDate : getOffsetDateIso(1)),
    timeSlot: timeSlot || (idx >= 0 ? list[idx].timeSlot : '06:00 - 09:00'),
    notes: notes || (idx >= 0 ? list[idx].notes : ''),
  };
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);

  writeLocalJson(getCartStorageKey(buyerId), list);
  store.appState = hydrateClientState(store.appState);
  notify();
  return true;
}

export function updateLocalCartQty(productId, nextQty) {
  const appState = store.appState;
  if (!appState || appState.currentRole !== 'buyer') return false;
  const buyerId = appState.buyerProfile?.id;
  const prod = (appState.products || []).find((p) => p.id === productId);
  if (!prod) {
    showToast('Produk tidak lagi tersedia di katalog.', 'error');
    return false;
  }
  const target = Number(nextQty);
  if (target < Number(prod.moq)) {
    showToast(`Minimal order ${prod.name} adalah ${prod.moq} ${prod.unit}.`, 'error');
    return false;
  }
  if (target > Number(prod.stock)) {
    showToast(`Stok tersedia ${prod.name} hanya ${prod.stock} ${prod.unit}.`, 'error');
    return false;
  }

  const rawCart = readLocalJson(getCartStorageKey(buyerId), []);
  const list = (Array.isArray(rawCart) ? rawCart : []).map((ci) =>
    ci.productId === productId ? { ...ci, qty: target } : ci
  );
  writeLocalJson(getCartStorageKey(buyerId), list);
  store.appState = hydrateClientState(store.appState);
  notify();
  return true;
}

export function removeLocalCartItem(productId) {
  const appState = store.appState;
  if (!appState || appState.currentRole !== 'buyer') return;
  const buyerId = appState.buyerProfile?.id;
  const rawCart = readLocalJson(getCartStorageKey(buyerId), []);
  const list = (Array.isArray(rawCart) ? rawCart : []).filter((ci) => ci.productId !== productId);
  writeLocalJson(getCartStorageKey(buyerId), list);
  store.appState = hydrateClientState(store.appState);
  notify();
  showToast('Item dihapus dari keranjang.');
}

export function clearUnavailableLocalCartItems() {
  const appState = store.appState;
  if (!appState || appState.currentRole !== 'buyer') return;
  const buyerId = appState.buyerProfile?.id;
  const validIds = new Set((appState.products || []).filter((p) => Number(p.stock) > 0).map((p) => p.id));
  const rawCart = readLocalJson(getCartStorageKey(buyerId), []);
  const list = (Array.isArray(rawCart) ? rawCart : []).filter((ci) => validIds.has(ci.productId));
  writeLocalJson(getCartStorageKey(buyerId), list);
  store.appState = hydrateClientState(store.appState);
  notify();
  showToast('Item tidak tersedia dibersihkan dari keranjang.');
}

export function clearLocalCart() {
  const appState = store.appState;
  if (!appState || appState.currentRole !== 'buyer') return;
  const buyerId = appState.buyerProfile?.id;
  writeLocalJson(getCartStorageKey(buyerId), []);
  store.appState = hydrateClientState(store.appState);
  notify();
}

// Checklist cuaca dan catatan kebun lokal (Petani)
export function toggleLocalWeatherChecklist(checklistId) {
  const cid = store.appState?.farmerProfile?.id;
  if (!cid) return;
  const saved = readLocalJson(getChecklistStorageKey(cid), {});
  saved[checklistId] = !saved[checklistId];
  writeLocalJson(getChecklistStorageKey(cid), saved);
  store.appState = hydrateClientState(store.appState);
  notify();
}

export function addLocalGardenNote({ title, note }) {
  const cid = store.appState?.farmerProfile?.id;
  if (!cid) return;
  const saved = readLocalJson(getGardenNotesStorageKey(cid), []);
  const list = Array.isArray(saved) ? [...saved] : [];
  list.unshift({
    id: `note-${Date.now()}`,
    date: getOffsetDateIso(0),
    title: String(title || '').trim(),
    note: String(note || '').trim(),
    actionsTaken: ['Observasi lapangan'],
  });
  writeLocalJson(getGardenNotesStorageKey(cid), list.slice(0, 50));
  store.appState = hydrateClientState(store.appState);
  notify();
  showToast('Catatan kebun berhasil disimpan.');
}

export function deleteLocalGardenNote(noteId) {
  const cid = store.appState?.farmerProfile?.id;
  if (!cid) return;
  const saved = readLocalJson(getGardenNotesStorageKey(cid), []);
  const list = (Array.isArray(saved) ? saved : []).filter((n) => String(n.id) !== String(noteId));
  writeLocalJson(getGardenNotesStorageKey(cid), list);
  store.appState = hydrateClientState(store.appState);
  notify();
  showToast('Catatan kebun dihapus.');
}

// Status baca notifikasi dinamis (lokal per pengguna)
export function markAllNotificationsReadLocal() {
  if (!store.appState) return;
  const actorId = getCurrentActorId(store.appState);
  const existing = readLocalJson(getNotifReadStorageKey(actorId), []);
  const readSet = new Set(Array.isArray(existing) ? existing : []);
  (store.appState.notifications || []).forEach((n) => readSet.add(n.id));
  writeLocalJson(getNotifReadStorageKey(actorId), Array.from(readSet).slice(-120));
  store.appState = hydrateClientState(store.appState);
  notify();
  showToast('Semua notifikasi ditandai dibaca.');
}

// Store dan sinkronisasi server
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify() {
  listeners.forEach((fn) => fn(store));
}

export function stopCrossDeviceSync() {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
  lastFingerprint = '';
}

export function startCrossDeviceSync() {
  stopCrossDeviceSync();
  syncTimer = setInterval(async () => {
    if (!store.session.isAuthenticated || store.modal) return;
    try {
      const hb = await apiRequest('/api/sync/heartbeat');
      if (hb && hb.fingerprint) {
        if (lastFingerprint && lastFingerprint !== hb.fingerprint) {
          await refreshState(true);
        }
        lastFingerprint = hb.fingerprint;
      }
    } catch (_e) {
      // Abaikan gangguan jaringan sementara saat sinkronisasi latar belakang
    }
  }, 12000);
}

export function logoutSession() {
  stopCrossDeviceSync();
  clearAuthToken();
  store.session = { isAuthenticated: false, activeRole: null };
  store.appState = null;
  store.modal = null;
  store.drawerOpen = null;
  store.apiError = '';
  notify();
  bootstrapAuthScreen();
}

setOnUnauthorized((msg) => {
  logoutSession();
  showToast(msg || 'Sesi berakhir. Silakan masuk kembali.', 'error');
});

export function syncAppState(data) {
  store.appState = hydrateClientState(data);
  store.apiError = '';
  store.loading = false;
  if (data.currentRole) {
    store.session = {
      isAuthenticated: true,
      activeRole: data.currentRole,
    };
  }
  notify();
}

export async function bootstrapAuthScreen() {
  store.loading = true;
  store.apiError = '';
  notify();
  try {
    await apiRequest('/api/health');
    const fallbackDemoAccounts = [
      { userId: 'demo-farmer', name: 'Petani Demo', email: 'petani@demo.local', role: 'petani', businessName: 'Kebun Demo', verificationStatus: 'verified' },
      { userId: 'demo-buyer', name: 'Pembeli Demo', email: 'buyer@demo.local', role: 'buyer', businessName: 'Usaha Demo', verificationStatus: 'verified' },
    ];

    try {
      const [demoRes, bootRes] = await Promise.all([
        apiRequest('/api/auth/demo-accounts'),
        apiRequest('/api/auth/admin/bootstrap-status'),
      ]);
      store.demoAccounts = demoRes?.accounts?.length ? demoRes.accounts : fallbackDemoAccounts;
      store.adminBootstrap = bootRes || { configured: true, bootstrapRequired: false };
    } catch (_e) {
      store.demoAccounts = fallbackDemoAccounts;
      store.adminBootstrap = { configured: false, bootstrapRequired: true };
    }
    store.loading = false;
    notify();
  } catch (err) {
    store.loading = false;
    store.apiError = err.message || 'Gagal terhubung ke layanan ArvaFrontier.';
    notify();
  }
}

export async function refreshState(silent = false) {
  if (!store.session.isAuthenticated) {
    return bootstrapAuthScreen();
  }
  try {
    const data = await apiRequest('/api/state');
    syncAppState(data);
  } catch (err) {
    if (!silent) {
      store.loading = false;
      store.apiError = err.message || 'Gagal memuat data terbaru.';
      notify();
    }
  }
}

export async function authenticateSession(path, bodyPayload, successToast = '') {
  try {
    const res = await apiRequest(path, {
      method: 'POST',
      body: JSON.stringify(bodyPayload),
    });
    if (res?.token) {
      setAuthToken(res.token);
    }
    if (res?.state) {
      syncAppState(res.state);
      startCrossDeviceSync();
    }
    if (successToast) showToast(successToast);
    return res;
  } catch (err) {
    showToast(err.message || 'Autentikasi gagal.', 'error');
    throw err;
  }
}

export async function refreshLiveWeather(locationOverride = '', forceRefresh = true) {
  if (!store.appState) return;
  store.weatherLoading = true;
  notify();
  try {
    const loc = (locationOverride || store.appState.farmerProfile?.location || '').trim();
    const qs = new URLSearchParams();
    if (loc) qs.set('location', loc);
    if (forceRefresh) qs.set('force', 'true');
    const data = await apiRequest(`/api/weather/live?${qs.toString()}`);
    if (data?.forecast) {
      store.appState = hydrateClientState({
        ...store.appState,
        weatherForecast: data.forecast,
        weatherMeta: data.meta || store.appState.weatherMeta,
      });
      showToast('Prakiraan cuaca live diperbarui untuk lokasi kebun.');
    }
  } catch (err) {
    showToast(err.message || 'Gagal memperbarui cuaca live.', 'error');
  } finally {
    store.weatherLoading = false;
    notify();
  }
}

export async function mutateState(path, options = {}, successToast = '') {
  try {
    const data = await apiRequest(path, options);
    syncAppState(data);
    if (successToast) showToast(successToast);
    return data;
  } catch (err) {
    showToast(err.message || 'Terjadi kesalahan saat menyimpan data.', 'error');
    throw err;
  }
}

export function showToast(message, tone = 'default') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${tone === 'error' ? 'error' : ''}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3400);
}

export function openModal(type, data = null) {
  store.modal = { type, data };
  notify();
}

export function closeModal() {
  store.modal = null;
  notify();
}

export function openDrawer(drawerType, data = null) {
  store.drawerOpen = drawerType;
  if (drawerType === 'order-detail' && data) {
    store.selectedOrderId = data;
  }
  notify();
}

export function closeDrawer() {
  store.drawerOpen = null;
  notify();
}
