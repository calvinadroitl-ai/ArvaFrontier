export const FREE_SHIPPING_THRESHOLD = 750000;

export const UNIT_WEIGHT_KG = {
  kg: 1,
  ikat: 0.5,
  peti: 15,
  karung: 25,
};

export const SAMPLE_GALLERY_PHOTOS = [
  { id: 'gal-tomat', label: 'Tomat Ceri', url: 'assets/images/tomat_ceri_organik_1796308317467.jpg' },
  { id: 'gal-bayam', label: 'Bayam Segar', url: 'assets/images/bayam_organik_segar_1796308316097.jpg' },
  { id: 'gal-kentang', label: 'Kentang Granola', url: 'assets/images/kentang_granola_panen_1796308317246.jpg' },
  { id: 'gal-selada', label: 'Selada Romaine', url: 'assets/images/selada_romaine_segar_1796308316606.jpg' },
  { id: 'gal-jahe', label: 'Jahe Merah', url: 'assets/images/jahe_merah_segar_1796308316619.jpg' },
  { id: 'gal-beras', label: 'Beras Pandan', url: 'assets/images/beras_pandan_wangi_1796308318076.jpg' },
];

export const ROUTINE_SUPPLIES = [
  { id: 'rt-1', productId: 'LST-000001', title: 'Tomat Ceri Organik · Kebun Harmoni', scheduleHint: 'Rutin tiap Senin & Kamis · 25 kg', suggestedQty: 25 },
  { id: 'rt-2', productId: 'LST-000005', title: 'Selada Romaine Hidroponik · Tani Lestari', scheduleHint: 'Rutin tiap Selasa & Jumat · 15 ikat', suggestedQty: 15 },
  { id: 'rt-3', productId: 'LST-000003', title: 'Kentang Granola Grade A · Kebun Harmoni', scheduleHint: 'Rutin tiap Minggu · 40 kg', suggestedQty: 40 },
  { id: 'rt-4', productId: 'LST-000007', title: 'Beras Pandan Wangi Cianjur · Lumbung Padi', scheduleHint: 'Rutin tiap 2 Minggu · 2 karung', suggestedQty: 2 },
];

export const PAYMENT_METHOD_LABELS = {
  transfer: 'Transfer Bank',
  cod: 'COD / Bayar di Tempat',
  tempo: 'Tempo B2B 14 Hari',
};

export const ORDER_STATUS_INFO = {
  baru: { label: 'Menunggu Konfirmasi', tagClass: 'tag-warning' },
  menunggu: { label: 'Menunggu Konfirmasi', tagClass: 'tag-warning' },
  dikonfirmasi: { label: 'Dikonfirmasi', tagClass: 'tag-outline' },
  dikemas: { label: 'Sedang Dikemas', tagClass: 'tag-outline' },
  dikirim: { label: 'Dalam Pengiriman', tagClass: 'tag-primary' },
  selesai: { label: 'Selesai', tagClass: 'tag-primary' },
  dibatalkan: { label: 'Dibatalkan', tagClass: 'tag-error' },
  komplain: { label: 'Komplain Aktif', tagClass: 'tag-error' },
};

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeImageSrc(url) {
  const raw = String(url ?? '').trim();
  if (!raw) return 'assets/images/tomat_ceri_organik_1796308317467.jpg';
  if (
    raw.startsWith('assets/') ||
    raw.startsWith('/assets/') ||
    raw.startsWith('/uploads/') ||
    raw.startsWith('/api/auth/verification-docs/') ||
    raw.startsWith('https://') ||
    raw.startsWith('http://')
  ) {
    return raw;
  }
  return 'assets/images/tomat_ceri_organik_1796308317467.jpg';
}

export function sanitizeHttpUri(url) {
  const raw = String(url ?? '').trim();
  if (raw.startsWith('https://') || raw.startsWith('http://')) {
    return raw;
  }
  return '';
}

export function buildWhatsAppUrl(phone, message = '') {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (!digits) return '';
  const intl = digits.startsWith('0') ? `62${digits.slice(1)}` : digits.startsWith('62') ? digits : `62${digits}`;
  const query = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${intl}${query}`;
}

export function formatRupiah(amount) {
  const num = Math.abs(Math.round(Number(amount) || 0));
  return 'Rp ' + num.toLocaleString('id-ID');
}

export function formatShortDate(isoDate) {
  if (!isoDate) return '-';
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return String(isoDate);
  return parsed.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(isoStr) {
  if (!isoStr) return '-';
  const parsed = new Date(isoStr);
  if (Number.isNaN(parsed.getTime())) return String(isoStr);
  return parsed.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getOffsetDateIso(daysOffset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function calculateOrderWeightKg(items) {
  return Math.round(
    (items || []).reduce((acc, item) => {
      const qty = Number(item.qty || 0);
      const unit = String(item.unit || 'kg').toLowerCase();
      return acc + qty * (UNIT_WEIGHT_KG[unit] || 1);
    }, 0) * 100
  ) / 100;
}

export function calculateShippingFee(subtotal, distanceKm, method, totalWeightKg = 0) {
  if (method === 'pickup') return 0;
  if (subtotal >= FREE_SHIPPING_THRESHOLD) return 0;
  const base = distanceKm <= 20 ? 15000 : distanceKm <= 40 ? 25000 : 35000;
  const surcharge = totalWeightKg > 25 ? Math.min(35000, Math.ceil((totalWeightKg - 25) / 25) * 5000) : 0;
  return base + surcharge;
}

export function getPaymentStatusInfo(order) {
  const method = order.paymentMethod || 'transfer';
  const paymentStatus =
    order.paymentStatus ||
    (order.status === 'selesai' ? 'lunas' : method === 'tempo' ? 'tempo' : 'belum_bayar');

  if (paymentStatus === 'lunas') {
    return {
      method,
      methodLabel: PAYMENT_METHOD_LABELS[method] || 'Transfer Bank',
      paymentStatus,
      statusLabel: 'Lunas',
      tagClass: 'tag-primary',
      isOverdue: false,
    };
  }
  if (paymentStatus === 'tempo') {
    const due = order.tempoDueDate || '';
    const isOverdue = Boolean(due && due < getOffsetDateIso(0) && order.status !== 'dibatalkan');
    return {
      method,
      methodLabel: PAYMENT_METHOD_LABELS[method] || 'Tempo B2B 14 Hari',
      paymentStatus,
      statusLabel: isOverdue ? 'Tempo Jatuh Tempo' : due ? `Tempo s.d ${formatShortDate(due)}` : 'Tempo 14 Hari',
      tagClass: isOverdue ? 'tag-error' : 'tag-outline',
      isOverdue,
    };
  }
  return {
    method,
    methodLabel: PAYMENT_METHOD_LABELS[method] || 'Transfer Bank',
    paymentStatus,
    statusLabel: 'Belum Dibayar',
    tagClass: 'tag-warning',
    isOverdue: false,
  };
}

export function getVerificationBadgeInfo(status) {
  if (status === 'verified') return { label: 'Terverifikasi Admin', tagClass: 'tag-primary' };
  if (status === 'rejected') return { label: 'Verifikasi Ditolak', tagClass: 'tag-error' };
  return { label: 'Menunggu Verifikasi Admin', tagClass: 'tag-warning' };
}

export function iconSvg(name, size = 18) {
  const paths = {
    leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>',
    dashboard: '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
    box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
    clipboard: '<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
    cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
    wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
    message: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
    store: '<path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/>',
    cart: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
    heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
    close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    thermometer: '<path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
    ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    wind: '<path d="M12.8 19.6A2 2 0 1 0 14 16H2"/><path d="M17.5 8a2.5 2.5 0 1 1 2 4H2"/><path d="M9.8 4.4A2 2 0 1 1 11 8H2"/>',
    pin: '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
    external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  };
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
}

export function getGradeTagClass(grade) {
  if (grade === 'Grade A') return 'tag-primary';
  if (grade === 'Grade B') return 'tag-warning';
  return 'tag-error';
}
