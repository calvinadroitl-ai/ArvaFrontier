import { apiRequest, uploadPhotoFile, uploadRegistrationVerificationPhoto } from '../api.js';
import { printOrderInvoice } from '../invoice.js';
import {
  addLocalGardenNote,
  closeDrawer,
  closeModal,
  markAllNotificationsReadLocal,
  mutateState,
  openModal,
  showToast,
  store,
} from '../state.js';
import {
  buildWhatsAppUrl,
  calculateOrderWeightKg,
  calculateShippingFee,
  escapeHtml,
  formatDateTime,
  formatRupiah,
  formatShortDate,
  getGradeTagClass,
  getOffsetDateIso,
  getPaymentStatusInfo,
  getVerificationBadgeInfo,
  iconSvg,
  ORDER_STATUS_INFO,
  safeImageSrc,
  SAMPLE_GALLERY_PHOTOS,
} from '../utils.js';

let modalDraftPhoto = '';
let escapeKeyBound = false;
let lastRenderedModalKey = '';
let lastRenderedDrawerKey = '';

function ensureEscapeKeyHandler() {
  if (escapeKeyBound) return;
  escapeKeyBound = true;
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (store.modal) {
      modalDraftPhoto = '';
      closeModal();
    } else if (store.drawerOpen) {
      closeDrawer();
    }
  });
}

function renderPhotoPicker(initialPhoto) {
  const active = modalDraftPhoto || initialPhoto || SAMPLE_GALLERY_PHOTOS[0].url;
  return `
    <div class="field">
      <label>Foto Komoditas / Bukti</label>
      <div style="display:flex;align-items:center;gap:12px;">
        <img id="modal-photo-preview" src="${safeImageSrc(active)}" alt="Preview foto" style="width:68px;height:68px;border-radius:8px;object-fit:cover;border:1px solid var(--color-outline);" />
        <div style="display:flex;flex-direction:column;gap:6px;">
          <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
            ${iconSvg('upload', 14)} Unggah Foto
            <input type="file" id="modal-photo-file" accept="image/*" hidden />
          </label>
          <span style="font-size:12px;color:var(--color-on-surface-variant);">Atau pilih foto contoh di bawah:</span>
        </div>
      </div>
      <div class="gallery-thumbs" style="margin-top:6px;">
        ${SAMPLE_GALLERY_PHOTOS.map(
          (g) => `
            <button type="button" class="gallery-thumb-btn ${active === g.url ? 'active' : ''}" data-pick-sample-photo="${escapeHtml(g.url)}" title="${escapeHtml(g.label)}">
              <img src="${safeImageSrc(g.url)}" alt="${escapeHtml(g.label)}" />
            </button>
          `
        ).join('')}
      </div>
      <input type="hidden" id="modal-photo-input" name="photo" value="${escapeHtml(active)}" />
    </div>
  `;
}

export function renderModalsAndDrawers() {
  ensureEscapeKeyHandler();
  const modalRoot = document.getElementById('modal-root');
  const drawerRoot = document.getElementById('drawer-root');
  if (!modalRoot || !drawerRoot) return;

  const modalKey = store.modal ? `${store.modal.type}:${String(store.modal.data ?? '')}` : '';
  const drawerKey = store.drawerOpen ? `${store.drawerOpen.type}:${String(store.drawerOpen.data ?? '')}` : '';
  const modalJustOpened = Boolean(modalKey && modalKey !== lastRenderedModalKey);
  const drawerJustOpened = Boolean(drawerKey && drawerKey !== lastRenderedDrawerKey);
  lastRenderedModalKey = modalKey;
  lastRenderedDrawerKey = drawerKey;

  modalRoot.innerHTML = store.modal ? renderActiveModal(store.modal) : '';
  drawerRoot.innerHTML = store.drawerOpen ? renderActiveDrawer(store.drawerOpen) : '';

  if (modalJustOpened) {
    modalRoot.querySelector('.backdrop')?.classList.add('is-opening');
    modalRoot.querySelector('.modal-card')?.classList.add('is-opening');
  }
  if (drawerJustOpened) {
    drawerRoot.querySelector('.drawer-backdrop')?.classList.add('is-opening');
    drawerRoot.querySelector('.drawer-panel')?.classList.add('is-opening');
  }

  bindModalAndDrawerEvents();
}

function renderActiveModal(modal) {
  switch (modal.type) {
    case 'farmer-profile':
      return wrapModal('Edit Profil Kebun', renderFarmerProfileForm());
    case 'stock-form':
      return wrapModal(modal.data ? 'Edit Komoditas Panen' : 'Tambah Hasil Panen', renderStockForm(modal.data));
    case 'order-reject':
      return wrapModal(`Tolak / Batalkan ${escapeHtml(modal.data)}`, renderOrderRejectForm(modal.data));
    case 'resolve-complaint':
      return wrapModal(`Resolusi Komplain ${escapeHtml(modal.data)}`, renderResolveComplaintForm(modal.data));
    case 'finance-form':
      return wrapModal(modal.data ? 'Edit Catatan Keuangan' : 'Catat Pemasukan / Pengeluaran', renderFinanceForm(modal.data));
    case 'weather-note':
      return wrapModal('Catat Observasi Cuaca & Kebun', renderWeatherNoteForm());
    case 'quick-order':
      return wrapModal('Order Cepat Langsung', renderQuickOrderForm(modal.data));
    case 'buyer-review':
      return wrapModal(`Beri Ulasan Pesanan ${escapeHtml(modal.data)}`, renderBuyerReviewForm(modal.data));
    case 'buyer-complaint':
      return wrapModal(`Ajukan Komplain ${escapeHtml(modal.data)}`, renderBuyerComplaintForm(modal.data));
    case 'buyer-reorder':
      return wrapModal(`Pesan Ulang ${escapeHtml(modal.data)}`, renderBuyerReorderForm(modal.data));
    case 'payment-proof':
      return wrapModal(`Bukti Transfer ${escapeHtml(modal.data)}`, renderPaymentProofForm(modal.data));
    case 'complete-handover':
      return wrapModal(`Serah Terima ${escapeHtml(modal.data)}`, renderCompleteHandoverForm(modal.data));
    case 'admin-ban':
      return wrapModal('Blokir Kebun Petani', renderAdminBanForm(modal.data));
    case 'admin-dispute':
      return wrapModal(`Mediasi Sengketa ${escapeHtml(modal.data)}`, renderAdminDisputeForm(modal.data));
    case 'admin-takedown':
      return wrapModal('Takedown Produk dari Katalog', renderAdminTakedownForm(modal.data));
    case 'admin-verify':
      return wrapModal('Tinjau Data & Verifikasi Mitra', renderAdminVerifyForm(modal.data), 'modal-card-wide');
    case 'admin-tempo':
      return wrapModal('Atur Fasilitas Tempo 14 Hari', renderAdminTempoForm(modal.data));
    case 'change-password':
      return wrapModal('Ganti Kata Sandi Akun', renderChangePasswordForm());
    case 'farmer-resubmit-verification':
      return wrapModal('Perbaiki & Ajukan Ulang Verifikasi Kebun', renderFarmerResubmitForm(), 'modal-card-wide');
    default:
      return '';
  }
}

function wrapModal(title, bodyHtml, extraCardClass = '') {
  return `
    <div class="backdrop" id="modal-backdrop">
      <div class="modal-card ${extraCardClass}" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h2>${title}</h2>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-close-modal" aria-label="Tutup">${iconSvg('close', 18)}</button>
        </div>
        ${bodyHtml}
      </div>
    </div>
  `;
}

function renderFarmerProfileForm() {
  const fp = store.appState.farmerProfile;
  return `
    <form id="form-modal-farmer-profile" style="display:flex;flex-direction:column;gap:12px;">
      <div class="field"><label>Nama Kebun</label><input name="farm_name" class="input" value="${escapeHtml(fp.farmName)}" required /></div>
      <div class="field"><label>Nama Pemilik</label><input name="name" class="input" value="${escapeHtml(fp.name)}" required /></div>
      <div class="field">
        <label>Lokasi Kebun (Untuk Prakiraan Cuaca)</label>
        <input name="location" class="input" value="${escapeHtml(fp.location)}" required />
        <span style="font-size:12px;color:var(--color-on-surface-variant);">Prakiraan cuaca & saran panen akan disegarkan mengikuti lokasi ini.</span>
      </div>
      <div class="field"><label>Komoditas Utama</label><input name="main_commodities" class="input" value="${escapeHtml(fp.mainCommodities)}" /></div>
      <div class="field"><label>Nomor Telepon</label><input name="phone" class="input" value="${escapeHtml(fp.phone)}" /></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-primary">Simpan Perubahan</button>
      </div>
    </form>
  `;
}

function computeClientAutoGradePreview({ name = '', category = 'Sayur', status = 'ready', harvestDate = '', farmerRating = 4.8 }) {
  const todayWeather = store.appState?.weatherForecast?.[0] || null;
  const fieldBlocks = store.appState?.fieldBlocks || [];
  const badComplaints = Number(store.appState?.farmerProfile?.badComplaintCount || 0);

  const hay = `${name} ${category}`.toLowerCase();
  let baseShelfDays = 6;
  if (['daun', 'bayam', 'selada', 'kangkung', 'sawi'].some((k) => hay.includes(k))) baseShelfDays = 4;
  else if (['umbi', 'kentang', 'wortel', 'ubi'].some((k) => hay.includes(k))) baseShelfDays = 25;
  else if (category === 'Rempah' || hay.includes('jahe') || hay.includes('kunyit')) baseShelfDays = 28;
  else if (category === 'Beras & Biji' || hay.includes('beras')) baseShelfDays = 150;
  else if (category === 'Buah' || ['tomat', 'sayur buah', 'cabai'].some((k) => hay.includes(k))) baseShelfDays = 7;

  const todayStr = getOffsetDateIso(0);
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const parts = String(harvestDate || todayStr).split('-').map(Number);
  let daysSinceHarvest = 0;
  if (parts.length === 3 && !parts.some((n) => Number.isNaN(n))) {
    daysSinceHarvest = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(parts[0], parts[1] - 1, parts[2])) / 86400000);
  }

  const rainChance = Number(todayWeather?.rainChance ?? 25);
  const humidity = Number(todayWeather?.humidity ?? 72);
  const isPreorder = status === 'preorder' || daysSinceHarvest < 0;
  const isHumidOrRainy = rainChance >= 70 || humidity >= 85;
  const penalty = !isPreorder && isHumidOrRainy && baseShelfDays <= 10 ? 1 : 0;
  const effectiveShelfDays = Math.max(1, baseShelfDays - penalty);
  const ageDays = isPreorder ? 0 : Math.max(0, daysSinceHarvest);
  const remainingDays = isPreorder ? baseShelfDays : Math.max(0, effectiveShelfDays - ageDays);
  const freshnessStatus = isPreorder ? 'preorder' : remainingDays <= 1 ? 'kritis' : remainingDays <= 3 ? 'perhatian' : 'segar';
  const freshnessRatio = effectiveShelfDays > 0 ? remainingDays / effectiveShelfDays : 0;

  let agePoints = 8;
  let ageDetail = `Sudah ${ageDays} hari dari panen (sisa ±${remainingDays} hari)`;
  const ageLabel = isPreorder
    ? 'Panen segar terjadwal (Pre-Order)'
    : ageDays === 0
    ? 'Dipetik hari ini (0 hari)'
    : `${ageDays} hari sejak panen terakhir`;

  if (isPreorder) {
    agePoints = 45;
    ageDetail = `Siap dipetik langsung saat panen (daya simpan standar ${effectiveShelfDays} hari)`;
  } else if (ageDays === 0 || freshnessRatio >= 0.7) {
    agePoints = 45;
    ageDetail =
      ageDays === 0
        ? `Baru dipetik hari ini (sisa kesegaran ±${remainingDays} hari)`
        : `Usia ${ageDays} hari, masih sangat segar (±${remainingDays} dari ${effectiveShelfDays} hari)`;
  } else if (freshnessRatio >= 0.45) {
    agePoints = 34;
    ageDetail = `Usia ${ageDays} hari dari panen terakhir, kesegaran cukup baik (±${remainingDays} hari)`;
  } else if (freshnessRatio >= 0.25) {
    agePoints = 20;
    ageDetail = `Usia ${ageDays} hari, mendekati batas kesegaran (sisa ±${remainingDays} hari)`;
  }

  const isThunder = todayWeather?.icon === 'thunderstorm' || rainChance >= 85;
  const weatherPoints = isThunder ? 10 : isHumidOrRainy ? 16 : 25;
  const weatherDetail = isThunder
    ? `Hujan lebat/petir (${rainChance}%) & lembap ${humidity}% menekan mutu petik`
    : isHumidOrRainy
    ? `Kelembapan ${humidity}% / hujan ${rainChance}% mempercepat penurunan kesegaran`
    : `Cuaca kebun kondusif (hujan ${rainChance}%, kelembapan ${humidity}%)`;

  const tokens = name.toLowerCase().split(/\s+/).filter((t) => t.length >= 4);
  const matchingBlock = fieldBlocks.find((b) => tokens.some((tok) => String(b.crops || '').toLowerCase().includes(tok)));
  const hasHighRisk = fieldBlocks.some((b) => b.risk === 'high');
  let blockPoints = 15;
  let blockDetail = 'Blok lahan & kondisi pascapanen terpantau aman';
  if (matchingBlock?.risk === 'high') {
    blockPoints = 5;
    blockDetail = `Lahan ${matchingBlock.name} berisiko tinggi (${matchingBlock.riskLabel})`;
  } else if (matchingBlock?.risk === 'medium' || hasHighRisk) {
    blockPoints = 10;
    blockDetail = matchingBlock ? `Lahan ${matchingBlock.name} perlu pantauan rutin` : 'Sebagian blok kebun memiliki risiko cuaca sedang/tinggi';
  }

  const rating = Number(farmerRating || 4.8);
  let repPoints = 15;
  let repDetail = `Reputasi kebun bersih (rating ${rating.toFixed(1)} · 0 komplain aktif)`;
  if (badComplaints >= 2) {
    repPoints = 2;
    repDetail = `Dalam peringatan mutu (${badComplaints}/3 komplain buruk)`;
  } else if (badComplaints === 1 || rating < 4.5) {
    repPoints = 9;
    repDetail = `Terdapat ${badComplaints} komplain tercatat (rating ${rating.toFixed(1)})`;
  }

  const score = Math.min(100, agePoints + weatherPoints + blockPoints + repPoints);
  let grade = 'Grade C';
  let summary = 'Mutu Ekonomis: diprioritaskan untuk penjualan cepat atau kebutuhan olahan dapur.';
  if (freshnessStatus === 'kritis') {
    grade = 'Grade C';
    summary = 'Otomatis diturunkan ke Grade C karena sisa umur kesegaran ≤ 1 hari dari panen terakhir.';
  } else if (score >= 80 && badComplaints < 2 && (isPreorder || freshnessRatio >= 0.6)) {
    grade = 'Grade A';
    summary = 'Mutu Prima: hasil panen segar dengan dukungan cuaca, lahan, dan rekam jejak kebun optimal.';
  } else if (score >= 55) {
    grade = 'Grade B';
    summary = 'Mutu Baik: layak distribusi B2B dengan penyesuaian usia panen atau faktor cuaca/lahan.';
  }

  return {
    grade,
    score,
    ageLabel,
    summary,
    factors: [
      { label: 'Usia dari Panen Terakhir', points: agePoints, maxPoints: 45, detail: ageDetail },
      { label: 'Pengaruh Cuaca Kebun', points: weatherPoints, maxPoints: 25, detail: weatherDetail },
      { label: 'Kondisi Blok Lahan', points: blockPoints, maxPoints: 15, detail: blockDetail },
      { label: 'Reputasi & Riwayat Komplain', points: repPoints, maxPoints: 15, detail: repDetail },
    ],
  };
}

function renderAutoGradePreviewHtml(gradeEval) {
  return `
    <div class="card-subtle" style="display:flex;flex-direction:column;gap:10px;border-color:var(--color-outline);">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:6px;font-size:13px;font-weight:700;">
          ${iconSvg('lock', 14)}
          <span>Penentuan Grade Otomatis (Dikunci Sistem)</span>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <span class="status-tag ${getGradeTagClass(gradeEval.grade)}">${escapeHtml(gradeEval.grade)}</span>
          <span class="tabular-nums" style="font-size:12px;font-weight:700;">Skor ${gradeEval.score}/100</span>
        </div>
      </div>
      <div style="font-size:12px;color:var(--color-on-surface-variant);">
        <strong style="color:var(--color-on-surface);">${escapeHtml(gradeEval.ageLabel)}</strong> · ${escapeHtml(gradeEval.summary)}
      </div>
      <div class="grid-2" style="gap:8px;">
        ${gradeEval.factors
          .map(
            (f) => `
              <div style="padding:8px 10px;border-radius:8px;background:var(--color-surface);border:1px solid var(--color-outline);font-size:12px;">
                <div style="display:flex;justify-content:space-between;font-weight:600;margin-bottom:2px;">
                  <span>${escapeHtml(f.label)}</span>
                  <span class="tabular-nums" style="color:var(--color-primary);">${f.points}/${f.maxPoints}</span>
                </div>
                <div style="color:var(--color-on-surface-variant);line-height:1.35;">${escapeHtml(f.detail)}</div>
              </div>
            `
          )
          .join('')}
      </div>
    </div>
  `;
}

function renderStockForm(listingId) {
  const existing = listingId ? store.appState.products.find((p) => p.id === listingId) : null;
  const initialGradeEval = computeClientAutoGradePreview({
    name: existing?.name || '',
    category: existing?.category || 'Sayur',
    status: existing?.status || 'ready',
    harvestDate: existing?.harvestDate || getOffsetDateIso(0),
    farmerRating: existing?.farmerRating || 4.8,
  });
  return `
    <form id="form-modal-stock" data-edit-id="${escapeHtml(listingId || '')}" style="display:flex;flex-direction:column;gap:12px;">
      <div class="field"><label>Nama Komoditas</label><input name="name" class="input" value="${escapeHtml(existing?.name || '')}" placeholder="Contoh: Tomat Ceri Organik" required /></div>
      <div class="grid-2" style="gap:10px;">
        <div class="field">
          <label>Kategori</label>
          <select name="category" class="select">
            ${['Sayur', 'Buah', 'Rempah', 'Beras & Biji'].map((c) => `<option value="${c}" ${existing?.category === c ? 'selected' : ''}>${c}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Status Panen</label>
          <select name="status" class="select">
            <option value="ready" ${existing?.status === 'ready' ? 'selected' : ''}>Ready Stock</option>
            <option value="preorder" ${existing?.status === 'preorder' ? 'selected' : ''}>Pre-Order</option>
          </select>
        </div>
      </div>
      <div id="stock-auto-grade-preview">
        ${renderAutoGradePreviewHtml(initialGradeEval)}
      </div>
      <div class="grid-3" style="gap:10px;">
        <div class="field"><label>Stok Tersedia</label><input name="stock" type="number" min="0" step="1" class="input tabular-nums" value="${existing ? existing.stock : 50}" required /></div>
        <div class="field">
          <label>Satuan</label>
          <select name="unit" class="select">
            ${['kg', 'ikat', 'karung', 'peti'].map((u) => `<option value="${u}" ${existing?.unit === u ? 'selected' : ''}>${u}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>Min. Order</label><input name="moq" type="number" min="1" step="1" class="input tabular-nums" value="${existing ? existing.moq : 5}" required /></div>
      </div>
      <div class="grid-3" style="gap:10px;">
        <div class="field"><label>Harga / Satuan (Rp)</label><input name="price" type="number" min="500" step="500" class="input tabular-nums" value="${existing ? existing.price : 20000}" required /></div>
        <div class="field"><label>Tanggal Panen</label><input name="harvest_date" type="date" class="input" value="${escapeHtml(existing?.harvestDate || getOffsetDateIso(0))}" required /></div>
        <div class="field"><label>Daya Simpan</label><input name="shelf_life" class="input" value="${escapeHtml(existing?.shelfLife || '5-7 hari penyimpanan sejuk')}" /></div>
      </div>
      ${renderPhotoPicker(existing?.photo)}
      <div class="field"><label>Deskripsi Produk</label><textarea name="description" class="textarea">${escapeHtml(existing?.description || '')}</textarea></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-primary">${existing ? 'Simpan Perubahan' : 'Tambahkan ke Katalog'}</button>
      </div>
    </form>
  `;
}

function renderOrderRejectForm(orderId) {
  return `
    <form id="form-modal-reject" data-order-id="${escapeHtml(orderId)}" style="display:flex;flex-direction:column;gap:12px;">
      <p style="margin:0;font-size:14px;color:var(--color-on-surface-variant);">
        Pembatalan pesanan akan otomatis mengembalikan stok ke katalog kebun.
      </p>
      <div class="field">
        <label>Alasan Penolakan / Pembatalan</label>
        <textarea name="rejection_reason" class="textarea" placeholder="Contoh: Cuaca hujan lebat menunda panen blok B..." required></textarea>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Kembali</button>
        <button type="submit" class="btn btn-danger">Batalkan Pesanan</button>
      </div>
    </form>
  `;
}

function renderResolveComplaintForm(orderId) {
  const ord = store.appState.orders.find((o) => o.id === orderId);
  return `
    <form id="form-modal-resolve" data-order-id="${escapeHtml(orderId)}" style="display:flex;flex-direction:column;gap:12px;">
      ${
        ord?.complaint
          ? `<div class="card-subtle" style="font-size:13px;">
              <strong>Keluhan Pembeli:</strong> ${escapeHtml(ord.complaint.itemName)} (${ord.complaint.affectedQty} ${escapeHtml(ord.complaint.unit)})<br/>
              <span>${escapeHtml(ord.complaint.description)}</span>
            </div>`
          : ''
      }
      <div class="field">
        <label>Tindakan Penyelesaian</label>
        <select name="resolution_status" class="select">
          <option value="replacement_sent">Kirim Barang Pengganti</option>
          <option value="refund_approved">Setujui Pengembalian Dana (Refund)</option>
          <option value="resolved">Selesaikan dengan Kesepakatan</option>
        </select>
      </div>
      <div class="field">
        <label>Penyesuaian Stok Kebun</label>
        <select name="stock_adjustment" class="select">
          <option value="none">Tidak Ada Perubahan Stok</option>
          <option value="restore">Kembalikan ke Stok Kebun (+${ord?.complaint?.affectedQty || 0} ${escapeHtml(ord?.complaint?.unit || 'unit')})</option>
          <option value="deduct_replacement">Potong Stok untuk Barang Pengganti (−${ord?.complaint?.affectedQty || 0} ${escapeHtml(ord?.complaint?.unit || 'unit')})</option>
        </select>
      </div>
      <div class="field">
        <label>Nominal Refund (opsional jika refund, Rp)</label>
        <input name="refund_amount" type="number" min="0" step="1000" class="input tabular-nums" value="0" />
      </div>
      <div class="field">
        <label>Catatan Tanggapan Petani</label>
        <textarea name="response_note" class="textarea" placeholder="Jelaskan solusi yang disepakati dengan pembeli..." required></textarea>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-primary">Selesaikan Komplain</button>
      </div>
    </form>
  `;
}

function renderFinanceForm(txId) {
  const existing = txId ? store.appState.transactions.find((t) => t.id === txId) : null;
  return `
    <form id="form-modal-finance" data-edit-id="${escapeHtml(txId || '')}" style="display:flex;flex-direction:column;gap:12px;">
      <div class="grid-2" style="gap:10px;">
        <div class="field">
          <label>Tipe Transaksi</label>
          <select name="type" class="select">
            <option value="income" ${existing?.type === 'income' ? 'selected' : ''}>Pemasukan</option>
            <option value="expense" ${!existing || existing?.type === 'expense' ? 'selected' : ''}>Pengeluaran</option>
          </select>
        </div>
        <div class="field"><label>Tanggal</label><input name="date" type="date" class="input" value="${escapeHtml(existing?.date || getOffsetDateIso(0))}" required /></div>
      </div>
      <div class="field"><label>Kategori</label><input name="category" class="input" value="${escapeHtml(existing?.category || 'Pupuk & Pestisida')}" placeholder="Contoh: Penjualan Langsung / Pupuk" required /></div>
      <div class="field"><label>Nominal (Rp)</label><input name="amount" type="number" min="1000" step="1000" class="input tabular-nums" value="${existing ? existing.amount : 150000}" required /></div>
      <div class="field"><label>Keterangan</label><textarea name="note" class="textarea" required>${escapeHtml(existing?.note || '')}</textarea></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-primary">${existing ? 'Perbarui Catatan' : 'Simpan Catatan'}</button>
      </div>
    </form>
  `;
}

function renderWeatherNoteForm() {
  return `
    <form id="form-modal-weather-note" style="display:flex;flex-direction:column;gap:12px;">
      <div class="field"><label>Judul Observasi</label><input name="title" class="input" placeholder="Contoh: Pengaturan irigasi Blok A" required /></div>
      <div class="field"><label>Catatan Kondisi Lahan</label><textarea name="note" class="textarea" placeholder="Tulis kondisi kelembapan, hama, atau langkah mitigasi..." required></textarea></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-primary">Simpan Catatan</button>
      </div>
    </form>
  `;
}

function renderQuickOrderForm(data) {
  const prod = store.appState.products.find((p) => p.id === data?.productId);
  const bp = store.appState.buyerProfile;
  if (!prod) return '<p>Produk tidak ditemukan.</p>';
  const qty = Number(data?.qty || prod.moq);
  const sub = qty * prod.price;
  const weightKg = calculateOrderWeightKg([{ qty, unit: prod.unit }]);
  const fee = calculateShippingFee(sub, prod.distanceKm, 'delivery', weightKg);
  const ts = bp?.tempoSummary || {};
  const tempoBlocked = !ts.tempoEnabled || ts.isOverdue || sub + fee > Number(ts.remainingLimit || 0);
  return `
    <form id="form-modal-quick-order" data-listing-id="${escapeHtml(prod.id)}" data-qty="${qty}" style="display:flex;flex-direction:column;gap:12px;">
      <div class="card-subtle">
        <strong>${escapeHtml(prod.name)}</strong> (${qty} ${escapeHtml(prod.unit)} · ±${weightKg} kg) · ${escapeHtml(prod.farmerName)}<br/>
        <span class="tabular-nums">Subtotal ${formatRupiah(sub)} · Est. Ongkir ${fee === 0 ? 'Gratis' : formatRupiah(fee)}</span>
      </div>
      <div class="grid-2" style="gap:10px;">
        <div class="field">
          <label>Metode</label>
          <select name="fulfillment_method" class="select">
            <option value="delivery">Diantar Kurir Kebun</option>
            <option value="pickup">Ambil Sendiri (Rp 0)</option>
          </select>
        </div>
        <div class="field">
          <label>Pembayaran</label>
          <select name="payment_method" class="select">
            <option value="transfer">Transfer Bank</option>
            <option value="cod">COD / Bayar di Tempat</option>
            <option value="tempo" ${tempoBlocked ? 'disabled' : ''}>
              Tempo B2B 14 Hari (${!ts.tempoEnabled ? 'Belum Aktif' : ts.isOverdue ? 'Jatuh Tempo' : `Sisa ${formatRupiah(ts.remainingLimit)}`})
            </option>
          </select>
        </div>
      </div>
      <div class="grid-2" style="gap:10px;">
        <div class="field"><label>Tanggal Kirim</label><input name="delivery_date" type="date" class="input" value="${getOffsetDateIso(1)}" required /></div>
        <div class="field">
          <label>Slot Waktu</label>
          <select name="time_slot" class="select">
            <option value="06:00 - 09:00">06:00 - 09:00 WIB</option>
            <option value="09:00 - 12:00">09:00 - 12:00 WIB</option>
          </select>
        </div>
      </div>
      <div class="field"><label>Alamat Pengiriman</label><input name="address" class="input" value="${escapeHtml(bp.addresses[bp.selectedAddressIndex] || bp.addresses[0] || '')}" required /></div>
      <div class="field"><label>Catatan</label><input name="notes" class="input" placeholder="Opsional" /></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-primary">Kirim Pesanan</button>
      </div>
    </form>
  `;
}

function renderBuyerReviewForm(orderId) {
  return `
    <form id="form-modal-review" data-order-id="${escapeHtml(orderId)}" style="display:flex;flex-direction:column;gap:12px;">
      <div class="field">
        <label>Penilaian Kualitas (1-5 Bintang)</label>
        <select name="rating" class="select">
          <option value="5">★★★★★ 5 - Sangat Segar & Tepat Waktu</option>
          <option value="4">★★★★ 4 - Baik</option>
          <option value="3">★★★ 3 - Cukup</option>
          <option value="2">★★ 2 - Kurang Memuaskan</option>
          <option value="1">★ 1 - Bermasalah</option>
        </select>
      </div>
      <div class="field"><label>Ulasan Anda</label><textarea name="comment" class="textarea" placeholder="Ceritakan kesegaran hasil panen & ketepatan jadwal..." required></textarea></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-primary">Kirim Ulasan</button>
      </div>
    </form>
  `;
}

function renderBuyerComplaintForm(orderId) {
  const ord = store.appState.orders.find((o) => o.id === orderId);
  const firstItem = ord?.items?.[0];
  return `
    <form id="form-modal-complaint" data-order-id="${escapeHtml(orderId)}" style="display:flex;flex-direction:column;gap:12px;">
      <div class="grid-2" style="gap:10px;">
        <div class="field"><label>Item Terdampak</label><input name="item_name" class="input" value="${escapeHtml(firstItem?.productName || '')}" required /></div>
        <div class="field"><label>Jumlah Terdampak (${escapeHtml(firstItem?.unit || 'kg')})</label><input name="affected_qty" type="number" min="1" step="1" class="input tabular-nums" value="1" required /></div>
      </div>
      <input type="hidden" name="unit" value="${escapeHtml(firstItem?.unit || 'kg')}" />
      <div class="banner-warning" style="font-size:12px;padding:10px 12px;">
        <span>Catatan moderasi: Jika kebun menerima <strong>3 komplain buruk</strong> (termasuk indikasi penipuan), sistem otomatis memblokir &amp; memasukkan pemasok ke blacklist.</span>
      </div>
      <div class="grid-2" style="gap:10px;">
        <div class="field">
          <label>Kategori Masalah</label>
          <select name="category" class="select">
            <option value="Kualitas Menurun / Layu">Kualitas Menurun / Layu</option>
            <option value="Berat / Jumlah Kurang">Berat / Jumlah Kurang</option>
            <option value="Kemasan Rusak">Kemasan Rusak</option>
            <option value="Indikasi Penipuan / Barang Fiktif">Indikasi Penipuan / Barang Fiktif</option>
          </select>
        </div>
        <div class="field">
          <label>Permintaan Solusi</label>
          <select name="resolution" class="select">
            <option value="replace">Kirim Pengganti</option>
            <option value="refund">Pengembalian Dana</option>
          </select>
        </div>
      </div>
      ${renderPhotoPicker(firstItem?.photo)}
      <div class="field"><label>Penjelasan Detail</label><textarea name="description" class="textarea" placeholder="Jelaskan kendala barang yang diterima..." required></textarea></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-danger">Kirim Komplain</button>
      </div>
    </form>
  `;
}

function renderBuyerReorderForm(orderId) {
  const ord = store.appState.orders.find((o) => o.id === orderId);
  if (!ord) return '<p>Pesanan tidak ditemukan.</p>';
  const ts = store.appState.buyerProfile?.tempoSummary || {};
  const tempoBlocked = !ts.tempoEnabled || ts.isOverdue || ord.total > Number(ts.remainingLimit || 0);
  return `
    <form id="form-modal-reorder" data-order-id="${escapeHtml(orderId)}" style="display:flex;flex-direction:column;gap:12px;">
      <div class="card-subtle">
        <strong>${escapeHtml(ord.farmerName)}</strong><br/>
        <span style="font-size:13px;">${ord.items.map((i) => `${i.qty} ${escapeHtml(i.unit)} ${escapeHtml(i.productName)}`).join(', ')}</span>
      </div>
      <div class="grid-2" style="gap:10px;">
        <div class="field"><label>Tanggal Kirim Baru</label><input name="delivery_date" type="date" class="input" value="${getOffsetDateIso(1)}" required /></div>
        <div class="field">
          <label>Metode Pembayaran</label>
          <select name="payment_method" class="select">
            <option value="transfer" ${ord.paymentMethod === 'transfer' ? 'selected' : ''}>Transfer Bank</option>
            <option value="cod" ${ord.paymentMethod === 'cod' ? 'selected' : ''}>COD</option>
            <option value="tempo" ${ord.paymentMethod === 'tempo' && !tempoBlocked ? 'selected' : ''} ${tempoBlocked ? 'disabled' : ''}>
              Tempo 14 Hari (${!ts.tempoEnabled ? 'Belum Aktif' : ts.isOverdue ? 'Jatuh Tempo' : `Sisa ${formatRupiah(ts.remainingLimit)}`})
            </option>
          </select>
        </div>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-primary">Konfirmasi Pesan Ulang</button>
      </div>
    </form>
  `;
}

function renderPaymentProofForm(orderId) {
  const ord = store.appState.orders.find((o) => o.id === orderId);
  return `
    <form id="form-modal-payment-proof" data-order-id="${escapeHtml(orderId)}" style="display:flex;flex-direction:column;gap:12px;">
      <div class="card-subtle" style="font-size:13px;">
        Tagihan <strong>${escapeHtml(orderId)}</strong>: <strong class="tabular-nums">${formatRupiah(ord?.total || 0)}</strong><br/>
        Unggah foto struk/tangkapan layar transfer bank untuk verifikasi petani.
      </div>
      ${renderPhotoPicker(ord?.paymentProofUrl)}
      <div class="field">
        <label>Catatan Pengirim / Nomor Referensi</label>
        <input name="note" class="input" value="${escapeHtml(ord?.paymentProofNote || '')}" placeholder="Contoh: Transfer BCA a.n. Dapur Pagi Ref #8821" required />
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-primary">Kirim Bukti Transfer</button>
      </div>
    </form>
  `;
}

function renderCompleteHandoverForm(orderId) {
  const ord = store.appState.orders.find((o) => o.id === orderId);
  return `
    <form id="form-modal-complete-handover" data-order-id="${escapeHtml(orderId)}" style="display:flex;flex-direction:column;gap:12px;">
      <div class="card-subtle" style="font-size:13px;">
        Konfirmasi serah terima <strong>${escapeHtml(orderId)}</strong> kepada <strong>${escapeHtml(ord?.buyerName || 'Pembeli')}</strong> sebelum menandai pesanan selesai.
      </div>
      <div class="field">
        <label>Nama Penerima di Lokasi Pembeli</label>
        <input name="received_by_name" class="input" value="${escapeHtml(ord?.receivedByName || '')}" placeholder="Contoh: Kepala Gudang / Chef Penerima" required />
      </div>
      ${renderPhotoPicker(ord?.deliveryProofUrl)}
      <div class="field">
        <label>Catatan Kondisi Barang Saat Diterima</label>
        <textarea name="delivery_proof_note" class="textarea" placeholder="Contoh: Barang ditimbang lengkap, diterima dalam kondisi segar...">${escapeHtml(ord?.deliveryProofNote || '')}</textarea>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-primary">Konfirmasi Serah Terima &amp; Selesai</button>
      </div>
    </form>
  `;
}

function renderAdminBanForm(companyId) {
  const partner = (store.appState.partnerRecords || []).find((p) => p.companyId === companyId);
  return `
    <form id="form-modal-admin-ban" data-company-id="${escapeHtml(companyId)}" style="display:flex;flex-direction:column;gap:12px;">
      <div class="banner-error" style="font-size:13px;">
        Kebun <strong>${escapeHtml(partner?.name || companyId)}</strong> akan dinonaktifkan dari katalog pembeli dan keranjang belanja aktif.
      </div>
      <div class="field">
        <label>Alasan Pemblokiran Kebun</label>
        <textarea name="reason" class="textarea" placeholder="Contoh: Indikasi ketidakcocokan stok berulang atau pelanggaran mutu..." required></textarea>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-danger">Blokir &amp; Blacklist Kebun</button>
      </div>
    </form>
  `;
}

function renderAdminDisputeForm(orderId) {
  const ord = store.appState.orders.find((o) => o.id === orderId);
  const c = ord?.complaint;
  return `
    <form id="form-modal-admin-dispute" data-order-id="${escapeHtml(orderId)}" style="display:flex;flex-direction:column;gap:12px;">
      <div class="card-subtle" style="font-size:13px;">
        <strong>${escapeHtml(ord?.buyerName || '-')}</strong> vs <strong>${escapeHtml(ord?.farmerName || '-')}</strong><br/>
        Keluhan: ${escapeHtml(c?.itemName || '-')} (${c?.affectedQty || 0} ${escapeHtml(c?.unit || 'kg')}): ${escapeHtml(c?.description || '')}
      </div>
      <div class="field">
        <label>Keputusan Mediasi Admin</label>
        <select name="decision" class="select">
          <option value="refund_buyer">Setujui Refund ke Pembeli</option>
          <option value="force_replace">Wajibkan Petani Kirim Pengganti</option>
          <option value="dismiss_complaint">Tolak Komplain &amp; Pulihkan Poin Kebun</option>
        </select>
      </div>
      <div class="grid-2" style="gap:10px;">
        <div class="field">
          <label>Nominal Refund (Rp)</label>
          <input name="refund_amount" type="number" min="0" step="1000" class="input tabular-nums" value="${Math.round(Number(ord?.total || 0))}" />
        </div>
        <div class="field">
          <label>Penyesuaian Stok Fisik</label>
          <select name="stock_adjustment" class="select">
            <option value="none">Tidak Ubah Stok</option>
            <option value="restore">Kembalikan ke Stok Kebun</option>
            <option value="deduct_replacement">Potong Stok Pengganti</option>
          </select>
        </div>
      </div>
      <div class="field">
        <label>Catatan Putusan Resmi Admin</label>
        <textarea name="note" class="textarea" placeholder="Dasar keputusan mediasi untuk tercatat pada Audit Log..." required></textarea>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-primary">Tetapkan Putusan</button>
      </div>
    </form>
  `;
}

function renderAdminTakedownForm(listingId) {
  const prod = store.appState.products.find((p) => p.id === listingId);
  return `
    <form id="form-modal-admin-takedown" data-listing-id="${escapeHtml(listingId)}" style="display:flex;flex-direction:column;gap:12px;">
      <div class="card-subtle" style="font-size:13px;">
        Produk <strong>${escapeHtml(prod?.name || listingId)}</strong> (${escapeHtml(prod?.farmerName || '')}) akan diturunkan sementara dari katalog pembeli.
      </div>
      <div class="field">
        <label>Alasan Takedown</label>
        <textarea name="reason" class="textarea" placeholder="Contoh: Grade kritis / informasi panen perlu pembaruan..." required></textarea>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-danger">Takedown Produk</button>
      </div>
    </form>
  `;
}

function renderVerifPhotoCard(title, url, required = true) {
  const cleanUrl = String(url || '').trim();
  const safeUrl = cleanUrl ? safeImageSrc(cleanUrl) : '';
  return `
    <div class="verif-photo-card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
        <strong style="font-size:12.5px;">${escapeHtml(title)}</strong>
        <span class="status-tag ${safeUrl ? 'tag-primary' : required ? 'tag-error' : 'tag-neutral'}">
          ${safeUrl ? 'Ada' : required ? 'Kosong' : 'Opsional'}
        </span>
      </div>
      ${
        safeUrl
          ? `
            <img src="${safeUrl}" alt="${escapeHtml(title)}" />
            <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm" style="width:100%;justify-content:center;">
              Lihat Ukuran Penuh
            </a>
          `
          : `<div style="height:110px;display:flex;align-items:center;justify-content:center;font-size:12px;color:var(--color-on-surface-variant);border:1px dashed var(--color-outline);border-radius:6px;text-align:center;padding:8px;">
              ${required ? 'Belum diunggah oleh pendaftar' : 'Tidak dilampirkan'}
            </div>`
      }
    </div>
  `;
}

function renderAdminVerifyForm(companyId) {
  const partner = (store.appState.partnerRecords || []).find((p) => p.companyId === companyId);
  if (!partner) {
    return `<div class="banner-error">Data mitra tidak ditemukan.</div>`;
  }

  const isFarmer = partner.roleType === 'petani';
  const vdata = partner.verificationData && typeof partner.verificationData === 'object' ? partner.verificationData : {};
  const verBadge = getVerificationBadgeInfo(partner.verificationStatus);
  const waHref = buildWhatsAppUrl(
    partner.phone,
    `Halo ${partner.ownerName}, saya Admin ArvaFrontier ingin mengonfirmasi data pendaftaran mitra ${partner.name}.`
  );

  const ownerNorm = String(partner.ownerName || '').trim().toLowerCase();
  const bankHolderNorm = String(vdata.bankAccountHolder || '').trim().toLowerCase();
  const holderMatchesOwner = Boolean(ownerNorm && bankHolderNorm && ownerNorm === bankHolderNorm);

  return `
    <form id="form-modal-admin-verify" data-company-id="${escapeHtml(companyId)}" style="display:flex;flex-direction:column;gap:14px;">
      <div class="card-subtle" style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:16px;">${escapeHtml(partner.name)}</strong>
            <span class="status-tag tag-neutral">${isFarmer ? 'Kebun Petani' : 'Buyer B2B'}</span>
            <span class="status-tag ${verBadge.tagClass}">${escapeHtml(verBadge.label)}</span>
          </div>
          <div style="font-size:12.5px;color:var(--color-on-surface-variant);margin-top:4px;">
            ID Mitra: <span class="font-mono">${escapeHtml(partner.companyId)}</span> · Terdaftar: ${formatShortDate(partner.registeredAt)}
          </div>
        </div>
        ${
          isFarmer
            ? `<span class="status-tag ${partner.hasCompleteVerificationData ? 'tag-primary' : 'tag-warning'}">
                ${partner.hasCompleteVerificationData ? 'Berkas Verifikasi Lengkap' : 'Data Verifikasi Belum Lengkap'}
              </span>`
            : ''
        }
      </div>

      <div class="verif-review-section">
        <h3>1. Identitas Penanggung Jawab &amp; Kontak</h3>
        <div class="verif-dl-grid">
          <div class="verif-dl-item">
            <span class="verif-dl-label">Nama Penanggung Jawab</span>
            <span class="verif-dl-value">${escapeHtml(partner.ownerName || '-')}</span>
          </div>
          ${
            isFarmer
              ? `<div class="verif-dl-item">
                  <span class="verif-dl-label">NIK KTP (16 Digit)</span>
                  <span class="verif-dl-value font-mono">${escapeHtml(vdata.nik || 'Belum diisi')}</span>
                </div>`
              : `<div class="verif-dl-item">
                  <span class="verif-dl-label">Jenis Usaha</span>
                  <span class="verif-dl-value">${escapeHtml(partner.category || '-')}</span>
                </div>`
          }
          <div class="verif-dl-item">
            <span class="verif-dl-label">Email Akun</span>
            <span class="verif-dl-value font-mono" style="font-size:13px;">${escapeHtml(partner.email || '-')}</span>
          </div>
          <div class="verif-dl-item">
            <span class="verif-dl-label">Telepon / WhatsApp</span>
            <span class="verif-dl-value" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="font-mono" style="font-size:13px;">${escapeHtml(partner.phone || '-')}</span>
              ${
                waHref
                  ? `<a href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-subtle btn-sm" style="padding:3px 8px;font-size:11.5px;">Chat WA</a>`
                  : ''
              }
            </span>
          </div>
        </div>
      </div>

      ${
        isFarmer
          ? `
        <div class="verif-review-section">
          <h3>2. Profil &amp; Legalitas Lahan Kebun</h3>
          <div class="verif-dl-grid">
            <div class="verif-dl-item">
              <span class="verif-dl-label">Kategori Pertanian</span>
              <span class="verif-dl-value">${escapeHtml(vdata.farmCategory || partner.category || '-')}</span>
            </div>
            <div class="verif-dl-item">
              <span class="verif-dl-label">Kota &amp; Estimasi Jarak</span>
              <span class="verif-dl-value">${escapeHtml(partner.city || '-')} · ${Number(partner.distanceKm || 0)} km ke pusat kota</span>
            </div>
            <div class="verif-dl-item" style="grid-column:1 / -1;">
              <span class="verif-dl-label">Alamat Lengkap Kebun</span>
              <span class="verif-dl-value">${escapeHtml(partner.location || '-')}</span>
            </div>
            <div class="verif-dl-item">
              <span class="verif-dl-label">Luas Lahan / Area Tanam</span>
              <span class="verif-dl-value">${escapeHtml(vdata.landArea || 'Belum diisi')}</span>
            </div>
            <div class="verif-dl-item">
              <span class="verif-dl-label">Status Kepemilikan Lahan</span>
              <span class="verif-dl-value">${escapeHtml(vdata.landOwnership || 'Belum diisi')}</span>
            </div>
            <div class="verif-dl-item">
              <span class="verif-dl-label">Komoditas Utama</span>
              <span class="verif-dl-value">${escapeHtml(partner.mainCommodities || '-')}</span>
            </div>
            <div class="verif-dl-item">
              <span class="verif-dl-label">Kapasitas Panen / Minggu</span>
              <span class="verif-dl-value">${escapeHtml(vdata.weeklyCapacity || 'Belum diisi')}</span>
            </div>
            <div class="verif-dl-item">
              <span class="verif-dl-label">Jam Operasional Kebun</span>
              <span class="verif-dl-value">${escapeHtml(partner.receivingHours || '-')}</span>
            </div>
            <div class="verif-dl-item">
              <span class="verif-dl-label">No. NIB / Kelompok Tani / NPWP</span>
              <span class="verif-dl-value font-mono" style="font-size:13px;">${escapeHtml(vdata.registrationNumber || 'Tidak dilampirkan')}</span>
            </div>
          </div>
        </div>

        <div class="verif-review-section">
          <h3>3. Rekening Pencairan Dana</h3>
          <div class="verif-dl-grid">
            <div class="verif-dl-item">
              <span class="verif-dl-label">Nama Bank</span>
              <span class="verif-dl-value">${escapeHtml(vdata.bankName || 'Belum diisi')}</span>
            </div>
            <div class="verif-dl-item">
              <span class="verif-dl-label">Nomor Rekening</span>
              <span class="verif-dl-value font-mono">${escapeHtml(vdata.bankAccountNumber || 'Belum diisi')}</span>
            </div>
            <div class="verif-dl-item" style="grid-column:1 / -1;">
              <span class="verif-dl-label">Nama Pemilik Rekening</span>
              <span class="verif-dl-value" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <span>${escapeHtml(vdata.bankAccountHolder || 'Belum diisi')}</span>
                ${
                  bankHolderNorm
                    ? `<span class="status-tag ${holderMatchesOwner ? 'tag-primary' : 'tag-warning'}">
                        ${holderMatchesOwner ? 'Sesuai Nama Penanggung Jawab' : 'Berbeda dgn Nama Penanggung Jawab'}
                      </span>`
                    : ''
                }
              </span>
            </div>
          </div>
        </div>

        <div class="verif-review-section">
          <h3>4. Dokumen &amp; Foto Bukti Verifikasi</h3>
          <div class="verif-photo-grid">
            ${renderVerifPhotoCard('Foto KTP Penanggung Jawab', vdata.ktpPhotoUrl, true)}
            ${renderVerifPhotoCard('Foto Lahan / Kebun Asli', vdata.farmPhotoUrl, true)}
            ${renderVerifPhotoCard('Dokumen / Foto Pendukung', vdata.supportingDocUrl, false)}
          </div>
          <div style="font-size:12px;color:var(--color-on-surface-variant);">
            Pernyataan Kebenaran Data:
            <strong>${vdata.agreementAccepted ? 'Disetujui pendaftar' : 'Belum tercatat'}</strong>
            ${vdata.submittedAt ? ` · Dikirim ${escapeHtml(formatDateTime(vdata.submittedAt))}` : ''}
          </div>
        </div>
      `
          : `
        <div class="verif-review-section">
          <h3>2. Informasi Usaha Pembeli B2B</h3>
          <div class="verif-dl-grid">
            <div class="verif-dl-item" style="grid-column:1 / -1;">
              <span class="verif-dl-label">Alamat Usaha / Pengiriman</span>
              <span class="verif-dl-value">${escapeHtml(partner.location || '-')}</span>
            </div>
            <div class="verif-dl-item">
              <span class="verif-dl-label">Kota</span>
              <span class="verif-dl-value">${escapeHtml(partner.city || '-')}</span>
            </div>
            <div class="verif-dl-item">
              <span class="verif-dl-label">Jam Penerimaan Barang</span>
              <span class="verif-dl-value">${escapeHtml(partner.receivingHours || '-')}</span>
            </div>
          </div>
        </div>
      `
      }

      <div class="verif-review-section">
        <h3>Keputusan Verifikasi Admin</h3>
        <div class="field">
          <label>Status Verifikasi</label>
          <select name="status" class="select">
            <option value="verified" ${partner.verificationStatus === 'verified' ? 'selected' : ''}>Terverifikasi (Izinkan Tayang Penuh)</option>
            <option value="pending" ${partner.verificationStatus === 'pending' ? 'selected' : ''}>Menunggu Tinjauan (Tahan Tayang)</option>
            <option value="rejected" ${partner.verificationStatus === 'rejected' ? 'selected' : ''}>Ditolak Verifikasi</option>
          </select>
        </div>
        <div class="field">
          <label>Catatan Verifikasi untuk Mitra</label>
          <textarea name="note" class="textarea" placeholder="Contoh: KTP, foto lahan kebun, dan rekening pencairan sudah sesuai.">${escapeHtml(partner.verificationNote || '')}</textarea>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
          <button type="submit" class="btn btn-primary">Simpan Keputusan Verifikasi</button>
        </div>
      </div>
    </form>
  `;
}

function renderAdminTempoForm(companyId) {
  const partner = (store.appState.partnerRecords || []).find((p) => p.companyId === companyId);
  return `
    <form id="form-modal-admin-tempo" data-company-id="${escapeHtml(companyId)}" style="display:flex;flex-direction:column;gap:12px;">
      <div class="card-subtle" style="font-size:13px;">
        <strong>${escapeHtml(partner?.name || companyId)}</strong><br/>
        Tagihan Tempo Berjalan Saat Ini: <strong class="tabular-nums">${formatRupiah(partner?.usedTempo || 0)}</strong>
      </div>
      <label style="display:flex;align-items:center;gap:10px;font-size:14px;font-weight:600;cursor:pointer;">
        <input type="checkbox" name="tempo_enabled" ${partner?.tempoEnabled ? 'checked' : ''} style="width:18px;height:18px;" />
        Aktifkan Fasilitas Tempo B2B 14 Hari
      </label>
      <div class="field">
        <label>Plafon Limit Tempo Maksimal (Rp)</label>
        <input name="tempo_limit" type="number" min="0" step="500000" class="input tabular-nums" value="${Math.round(Number(partner?.tempoLimit || 15000000))}" required />
      </div>
      <div class="field">
        <label>Catatan Audit Pengaturan Plafon</label>
        <input name="note" class="input" placeholder="Contoh: Kontrak suplai restoran bulanan disetujui" />
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-primary">Simpan Plafon Tempo</button>
      </div>
    </form>
  `;
}

function renderChangePasswordForm() {
  return `
    <form id="form-modal-change-password" style="display:flex;flex-direction:column;gap:12px;">
      <div class="field">
        <label for="cp-current">Kata Sandi Saat Ini</label>
        <input id="cp-current" name="current_password" type="password" class="input" autocomplete="current-password" required />
      </div>
      <div class="field">
        <label for="cp-new">Kata Sandi Baru (minimal 6 karakter)</label>
        <input id="cp-new" name="new_password" type="password" class="input" minlength="6" autocomplete="new-password" required />
      </div>
      <div class="field">
        <label for="cp-confirm">Konfirmasi Kata Sandi Baru</label>
        <input id="cp-confirm" name="confirm_password" type="password" class="input" minlength="6" autocomplete="new-password" required />
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-primary">Simpan Kata Sandi Baru</button>
      </div>
    </form>
  `;
}

function renderFarmerResubmitForm() {
  const fp = store.appState?.farmerProfile || {};
  const vdata = fp.verificationData && typeof fp.verificationData === 'object' ? fp.verificationData : {};
  const ktpUrl = String(vdata.ktpPhotoUrl || '').trim();
  const farmUrl = String(vdata.farmPhotoUrl || '').trim();
  const suppUrl = String(vdata.supportingDocUrl || '').trim();
  const stripQuery = (u) => String(u || '').split('?')[0];

  const renderSlot = (key, label, previewUrl, required = true) => `
    <div class="verif-upload-row">
      <div class="verif-upload-thumb" id="resub-thumb-${key}">
        ${previewUrl ? `<img src="${safeImageSrc(previewUrl)}" alt="${escapeHtml(label)}" />` : `<span class="verif-upload-placeholder">${iconSvg('upload', 18)}</span>`}
      </div>
      <div style="flex:1;min-width:0;">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <strong style="font-size:13px;">${escapeHtml(label)}</strong>
          <span class="status-tag ${previewUrl ? 'tag-primary' : required ? 'tag-warning' : 'tag-neutral'}" id="resub-status-${key}">
            ${previewUrl ? 'Tersedia' : required ? 'Wajib' : 'Opsional'}
          </span>
        </div>
      </div>
      <label class="btn btn-secondary btn-sm" style="cursor:pointer;flex-shrink:0;">
        ${iconSvg('upload', 14)} <span id="resub-btn-${key}">${previewUrl ? 'Ganti' : 'Unggah'}</span>
        <input type="file" data-resub-file="${key}" accept="image/jpeg,image/png,image/webp" hidden />
      </label>
      <input type="hidden" id="resub-url-${key}" name="${key}_photo_url" value="${escapeHtml(stripQuery(previewUrl))}" />
    </div>
  `;

  return `
    <form id="form-modal-farmer-resubmit" style="display:flex;flex-direction:column;gap:12px;">
      ${
        fp.verificationNote
          ? `<div class="${fp.verificationStatus === 'rejected' ? 'banner-error' : 'banner-warning'}" style="font-size:13px;">
              <span><strong>Catatan Admin:</strong> ${escapeHtml(fp.verificationNote)}</span>
             </div>`
          : ''
      }
      <div class="grid-2" style="gap:10px;">
        <div class="field">
          <label>Nama Lengkap Sesuai KTP *</label>
          <input name="name" class="input" value="${escapeHtml(fp.name || '')}" required />
        </div>
        <div class="field">
          <label>NIK KTP (16 Digit) *</label>
          <input name="nik" class="input font-mono" maxlength="16" pattern="[0-9]{16}" value="${escapeHtml(vdata.nik || '')}" required />
        </div>
      </div>
      <div class="grid-2" style="gap:10px;">
        <div class="field">
          <label>Nama Kebun / Kelompok Tani *</label>
          <input name="business_name" class="input" value="${escapeHtml(fp.farmName || '')}" required />
        </div>
        <div class="field">
          <label>Kategori Pertanian *</label>
          <input name="farm_category" class="input" value="${escapeHtml(vdata.farmCategory || fp.category || 'Pertanian Organik')}" required />
        </div>
      </div>
      <div class="grid-2" style="gap:10px;">
        <div class="field">
          <label>Nomor Telepon / WhatsApp *</label>
          <input name="phone" class="input" value="${escapeHtml(fp.phone || '')}" required />
        </div>
        <div class="field">
          <label>Estimasi Jarak ke Pusat Kota (km) *</label>
          <input name="distance_km" type="number" min="1" max="500" class="input tabular-nums" value="${Number(fp.distanceKm || 18)}" required />
        </div>
      </div>
      <div class="field">
        <label>Alamat Lengkap Kebun *</label>
        <input name="location" class="input" minlength="8" value="${escapeHtml(fp.location || '')}" required />
      </div>
      <div class="grid-2" style="gap:10px;">
        <div class="field">
          <label>Luas Lahan / Area Tanam *</label>
          <input name="land_area" class="input" value="${escapeHtml(vdata.landArea || '')}" placeholder="Contoh: 1,5 Hektar" required />
        </div>
        <div class="field">
          <label>Status Kepemilikan Lahan *</label>
          <input name="land_ownership" class="input" value="${escapeHtml(vdata.landOwnership || 'Milik Sendiri')}" required />
        </div>
      </div>
      <div class="grid-2" style="gap:10px;">
        <div class="field">
          <label>Komoditas Utama *</label>
          <input name="main_commodities" class="input" value="${escapeHtml(fp.mainCommodities || '')}" required />
        </div>
        <div class="field">
          <label>Kapasitas Panen / Minggu *</label>
          <input name="weekly_capacity" class="input" value="${escapeHtml(vdata.weeklyCapacity || '')}" placeholder="Contoh: 300 kg / minggu" required />
        </div>
      </div>
      <div class="grid-2" style="gap:10px;">
        <div class="field">
          <label>Jam Operasional Kebun *</label>
          <input name="receiving_hours" class="input" value="${escapeHtml(fp.receivingHours || '06:00 - 16:00 WIB')}" required />
        </div>
        <div class="field">
          <label>No. NIB / Kelompok Tani (Opsional)</label>
          <input name="registration_number" class="input font-mono" value="${escapeHtml(vdata.registrationNumber || '')}" />
        </div>
      </div>
      <div class="grid-3" style="gap:10px;">
        <div class="field">
          <label>Nama Bank *</label>
          <input name="bank_name" class="input" value="${escapeHtml(vdata.bankName || '')}" required />
        </div>
        <div class="field">
          <label>Nomor Rekening *</label>
          <input name="bank_account_number" class="input font-mono" value="${escapeHtml(vdata.bankAccountNumber || '')}" required />
        </div>
        <div class="field">
          <label>Pemilik Rekening *</label>
          <input name="bank_account_holder" class="input" value="${escapeHtml(vdata.bankAccountHolder || fp.name || '')}" required />
        </div>
      </div>

      ${renderSlot('ktp', 'Foto KTP Penanggung Jawab', ktpUrl, true)}
      ${renderSlot('farm', 'Foto Lahan / Kebun Asli', farmUrl, true)}
      ${renderSlot('supporting', 'Foto / Dokumen Pendukung', suppUrl, false)}

      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px;">
        <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
        <button type="submit" class="btn btn-primary">Kirim Ulang Verifikasi</button>
      </div>
    </form>
  `;
}

function renderActiveDrawer(type) {
  if (type === 'notifications') {
    const role = store.appState.currentRole;
    const list = store.appState.notifications.filter((n) => n.targetRole === role);
    return `
      <div class="drawer-backdrop" id="drawer-backdrop">
        <div class="drawer-panel">
          <div class="modal-header">
            <h2>Notifikasi (${list.filter((n) => !n.read).length})</h2>
            <div style="display:flex;gap:8px;">
              <button type="button" id="btn-read-all-notifs" class="btn btn-secondary btn-sm">Tandai Dibaca</button>
              <button type="button" class="btn btn-ghost btn-sm" id="btn-close-drawer">${iconSvg('close', 18)}</button>
            </div>
          </div>
          ${
            list.length === 0
              ? `<p style="color:var(--color-on-surface-variant);">Belum ada notifikasi.</p>`
              : list
                  .map(
                    (n) => `
                      <div class="card-subtle" style="display:flex;flex-direction:column;gap:4px;${!n.read ? 'border-color:var(--color-primary);' : ''}">
                        <div style="display:flex;justify-content:space-between;align-items:center;">
                          <strong>${escapeHtml(n.title)}</strong>
                          <span style="font-size:11px;color:var(--color-on-surface-variant);">${escapeHtml(n.createdAt)}</span>
                        </div>
                        <p style="margin:0;font-size:13px;color:var(--color-on-surface-variant);">${escapeHtml(n.body)}</p>
                        ${
                          n.id === 'notif-freshness-alert'
                            ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-drawer-open-assistant" style="align-self:flex-start;margin-top:4px;">Buka Asisten Kebun</button>`
                            : ''
                        }
                      </div>
                    `
                  )
                  .join('')
          }
        </div>
      </div>
    `;
  }

  if (type === 'order-detail') {
    const ord = store.appState.orders.find((o) => o.id === store.selectedOrderId);
    if (!ord) return '';
    const st = ORDER_STATUS_INFO[ord.status] || ORDER_STATUS_INFO.baru;
    const pay = getPaymentStatusInfo(ord);
    const isFarmer = store.appState.currentRole === 'petani';

    return `
      <div class="drawer-backdrop" id="drawer-backdrop">
        <div class="drawer-panel">
          <div class="modal-header">
            <div>
              <h2 class="font-mono">${escapeHtml(ord.id)}</h2>
              <span class="status-tag ${st.tagClass}">${escapeHtml(st.label)}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="btn btn-secondary btn-sm" data-print-invoice="${escapeHtml(ord.id)}">Cetak Invoice</button>
              <button type="button" class="btn btn-ghost btn-sm" id="btn-close-drawer" aria-label="Tutup">${iconSvg('close', 18)}</button>
            </div>
          </div>

          <div class="card-subtle" style="font-size:13px;display:flex;flex-direction:column;gap:4px;">
            <strong>${escapeHtml(ord.buyerName)} (${escapeHtml(ord.buyerType)})</strong>
            <span>Kebun: ${escapeHtml(ord.farmerName)}</span>
            <span>Jadwal: ${formatShortDate(ord.deliveryDate)} · ${escapeHtml(ord.timeSlot)} · ±${ord.estimatedWeightKg || 0} kg</span>
            <span>Alamat: ${escapeHtml(ord.address)}</span>
            <span>Pembayaran: ${escapeHtml(pay.methodLabel)} · <strong>${escapeHtml(pay.statusLabel)}</strong></span>
            ${ord.notes ? `<span>Catatan: ${escapeHtml(ord.notes)}</span>` : ''}
            ${
              (() => {
                const targetPhone = isFarmer ? ord.buyerPhone : ord.farmerPhone;
                const targetLabel = isFarmer ? 'Hubungi Pembeli via WhatsApp' : 'Hubungi Petani via WhatsApp';
                const waUrl = buildWhatsAppUrl(targetPhone, `Halo, terkait pesanan ${ord.id} di ArvaFrontier.`);
                return waUrl
                  ? `<a href="${escapeHtml(waUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm" style="align-self:flex-start;margin-top:6px;">
                       ${iconSvg('message', 14)} ${targetLabel}
                     </a>`
                  : '';
              })()
            }
          </div>

          ${
            ord.paymentProofUrl
              ? `<div class="card-subtle" style="display:flex;align-items:center;gap:10px;font-size:12px;">
                  <img src="${safeImageSrc(ord.paymentProofUrl)}" alt="Bukti transfer" style="width:48px;height:48px;border-radius:6px;object-fit:cover;" />
                  <div>
                    <strong>Bukti Transfer</strong>${ord.paymentProofUploadedAt ? ` · ${formatDateTime(ord.paymentProofUploadedAt)}` : ''}<br/>
                    <span>${escapeHtml(ord.paymentProofNote || '-')}</span>
                  </div>
                </div>`
              : ''
          }
          ${
            ord.deliveryProofUrl
              ? `<div class="card-subtle" style="display:flex;align-items:center;gap:10px;font-size:12px;">
                  <img src="${safeImageSrc(ord.deliveryProofUrl)}" alt="Bukti serah terima" style="width:48px;height:48px;border-radius:6px;object-fit:cover;" />
                  <div>
                    <strong>Serah Terima: ${escapeHtml(ord.receivedByName || '-')}</strong><br/>
                    <span>${escapeHtml(ord.deliveryProofNote || '-')}</span>
                  </div>
                </div>`
              : ''
          }

          <div style="display:flex;flex-direction:column;gap:8px;">
            <strong>Daftar Item</strong>
            ${ord.items
              .map(
                (i) => `
                  <div style="display:flex;justify-content:space-between;font-size:14px;">
                    <span>${escapeHtml(i.productName)} (${i.qty} ${escapeHtml(i.unit)})</span>
                    <strong class="tabular-nums">${formatRupiah(i.qty * i.unitPrice)}</strong>
                  </div>
                `
              )
              .join('')}
            <div style="border-top:1px solid var(--color-outline);padding-top:8px;display:flex;justify-content:space-between;font-weight:700;">
              <span>Total Tagihan</span>
              <span class="tabular-nums">${formatRupiah(ord.total)}</span>
            </div>
          </div>

          ${
            isFarmer
              ? `<div style="display:flex;flex-direction:column;gap:8px;margin-top:auto;">
                  ${
                    pay.paymentStatus !== 'lunas' && ord.status !== 'dibatalkan'
                      ? `<button type="button" class="btn btn-subtle" data-drawer-mark-paid="${escapeHtml(ord.id)}">Tandai Pembayaran Lunas</button>`
                      : ''
                  }
                  ${
                    ['baru', 'menunggu'].includes(ord.status)
                      ? `<button type="button" class="btn btn-primary" data-drawer-status="${escapeHtml(ord.id)}" data-next="dikonfirmasi">Terima Pesanan</button>
                         <button type="button" class="btn btn-danger" data-drawer-reject="${escapeHtml(ord.id)}">Tolak Pesanan</button>`
                      : ''
                  }
                  ${
                    ord.status === 'dikonfirmasi'
                      ? `<button type="button" class="btn btn-primary" data-drawer-status="${escapeHtml(ord.id)}" data-next="dikemas">Mulai Kemas</button>
                         <button type="button" class="btn btn-danger" data-drawer-reject="${escapeHtml(ord.id)}">Batalkan Pesanan</button>`
                      : ''
                  }
                  ${
                    ord.status === 'dikemas'
                      ? `<button type="button" class="btn btn-primary" data-drawer-status="${escapeHtml(ord.id)}" data-next="dikirim">Kirim Pesanan</button>`
                      : ''
                  }
                  ${
                    ord.status === 'dikirim'
                      ? `<button type="button" class="btn btn-primary" data-drawer-handover="${escapeHtml(ord.id)}">Selesaikan &amp; Bukti Serah Terima</button>`
                      : ''
                  }
                  ${
                    ord.status === 'komplain'
                      ? `<button type="button" class="btn btn-danger" data-drawer-resolve="${escapeHtml(ord.id)}">Selesaikan Komplain</button>`
                      : ''
                  }
                </div>`
              : `<div style="display:flex;flex-direction:column;gap:8px;margin-top:auto;">
                  ${
                    ord.status === 'komplain' && store.appState.currentRole === 'admin'
                      ? `<button type="button" class="btn btn-primary" data-drawer-admin-dispute="${escapeHtml(ord.id)}">Putus Sengketa Admin</button>`
                      : ''
                  }
                </div>`
          }
        </div>
      </div>
    `;
  }
  return '';
}

function bindModalAndDrawerEvents() {
  const backdrop = document.getElementById('modal-backdrop');
  if (backdrop) {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        modalDraftPhoto = '';
        closeModal();
      }
    });
  }

  document.querySelectorAll('#btn-close-modal, [data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      modalDraftPhoto = '';
      closeModal();
    });
  });

  const drawerBackdrop = document.getElementById('drawer-backdrop');
  if (drawerBackdrop) {
    drawerBackdrop.addEventListener('click', (e) => {
      if (e.target === drawerBackdrop) closeDrawer();
    });
  }
  const closeDrawerBtn = document.getElementById('btn-close-drawer');
  if (closeDrawerBtn) closeDrawerBtn.addEventListener('click', closeDrawer);

  // Sample photo gallery picker inside modal
  document.querySelectorAll('[data-pick-sample-photo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const url = btn.dataset.pickSamplePhoto;
      modalDraftPhoto = url;
      const preview = document.getElementById('modal-photo-preview');
      const hidden = document.getElementById('modal-photo-input');
      if (preview) preview.src = safeImageSrc(url);
      if (hidden) hidden.value = url;
      document.querySelectorAll('[data-pick-sample-photo]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  const fileInput = document.getElementById('modal-photo-file');
  if (fileInput) {
    fileInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const url = await uploadPhotoFile(file);
        modalDraftPhoto = url;
        const preview = document.getElementById('modal-photo-preview');
        const hidden = document.getElementById('modal-photo-input');
        if (preview) preview.src = safeImageSrc(url);
        if (hidden) hidden.value = url;
        showToast('Foto berhasil diunggah.');
      } catch (err) {
        showToast(err.message || 'Gagal mengunggah foto.', 'error');
      }
    });
  }

  const readAllBtn = document.getElementById('btn-read-all-notifs');
  if (readAllBtn) {
    readAllBtn.addEventListener('click', () => {
      markAllNotificationsReadLocal();
    });
  }

  const openAssistantFromDrawer = document.getElementById('btn-drawer-open-assistant');
  if (openAssistantFromDrawer) {
    openAssistantFromDrawer.addEventListener('click', () => {
      store.farmerPage = 'assistant';
      closeDrawer();
    });
  }

  document.querySelectorAll('[data-print-invoice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ord = (store.appState?.orders || []).find((o) => o.id === btn.dataset.printInvoice);
      const ok = printOrderInvoice(ord);
      if (!ok) showToast('Izinkan jendela popup browser untuk mencetak invoice.', 'error');
    });
  });

  document.querySelectorAll('[data-drawer-mark-paid]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await mutateState(`/api/orders/${btn.dataset.drawerMarkPaid}/mark-paid`, { method: 'POST' }, 'Pesanan ditandai lunas.');
    });
  });

  document.querySelectorAll('[data-drawer-status]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await mutateState(`/api/orders/${btn.dataset.drawerStatus}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: btn.dataset.next }),
      }, `Status pesanan diperbarui menjadi ${btn.dataset.next}.`);
    });
  });

  document.querySelectorAll('[data-drawer-reject]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeDrawer();
      openModal('order-reject', btn.dataset.drawerReject);
    });
  });

  document.querySelectorAll('[data-drawer-resolve]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeDrawer();
      openModal('resolve-complaint', btn.dataset.drawerResolve);
    });
  });

  document.querySelectorAll('[data-drawer-handover]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeDrawer();
      openModal('complete-handover', btn.dataset.drawerHandover);
    });
  });

  document.querySelectorAll('[data-drawer-admin-dispute]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeDrawer();
      openModal('admin-dispute', btn.dataset.drawerAdminDispute);
    });
  });

  // Form submissions inside modals
  const fpForm = document.getElementById('form-modal-farmer-profile');
  if (fpForm) {
    fpForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(fpForm);
      await mutateState('/api/profile/farmer', {
        method: 'PUT',
        body: JSON.stringify(Object.fromEntries(fd.entries())),
      }, 'Profil kebun diperbarui.');
      closeModal();
    });
  }

  const stockForm = document.getElementById('form-modal-stock');
  if (stockForm) {
    const refreshAutoGradeBox = () => {
      const box = document.getElementById('stock-auto-grade-preview');
      if (!box) return;
      const fd = new FormData(stockForm);
      const editId = stockForm.dataset.editId;
      const existing = editId ? store.appState.products.find((p) => p.id === editId) : null;
      const gradeEval = computeClientAutoGradePreview({
        name: String(fd.get('name') || ''),
        category: String(fd.get('category') || 'Sayur'),
        status: String(fd.get('status') || 'ready'),
        harvestDate: String(fd.get('harvest_date') || getOffsetDateIso(0)),
        farmerRating: existing?.farmerRating || 4.8,
      });
      box.innerHTML = renderAutoGradePreviewHtml(gradeEval);
    };

    ['name', 'category', 'status', 'harvest_date'].forEach((fieldName) => {
      const el = stockForm.querySelector(`[name="${fieldName}"]`);
      if (el) {
        el.addEventListener('input', refreshAutoGradeBox);
        el.addEventListener('change', refreshAutoGradeBox);
      }
    });

    stockForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(stockForm);
      const editId = stockForm.dataset.editId;
      const body = {
        name: String(fd.get('name') || ''),
        category: String(fd.get('category') || 'Sayur'),
        stock: Number(fd.get('stock') || 0),
        unit: String(fd.get('unit') || 'kg'),
        moq: Number(fd.get('moq') || 1),
        price: Number(fd.get('price') || 10000),
        status: String(fd.get('status') || 'ready'),
        harvest_date: String(fd.get('harvest_date') || getOffsetDateIso(0)),
        shelf_life: String(fd.get('shelf_life') || ''),
        photo: String(fd.get('photo') || ''),
        description: String(fd.get('description') || ''),
        auto_deduct_stock: true,
      };
      if (editId) {
        await mutateState(`/api/products/${editId}`, { method: 'PUT', body: JSON.stringify(body) }, 'Komoditas & grade otomatis diperbarui.');
      } else {
        await mutateState('/api/products', { method: 'POST', body: JSON.stringify(body) }, 'Komoditas panen ditambahkan dengan grade otomatis.');
      }
      modalDraftPhoto = '';
      closeModal();
    });
  }

  const rejectForm = document.getElementById('form-modal-reject');
  if (rejectForm) {
    rejectForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(rejectForm);
      await mutateState(`/api/orders/${rejectForm.dataset.orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'dibatalkan', rejection_reason: String(fd.get('rejection_reason') || '') }),
      }, 'Pesanan dibatalkan.');
      closeModal();
    });
  }

  const resolveForm = document.getElementById('form-modal-resolve');
  if (resolveForm) {
    resolveForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(resolveForm);
      await mutateState(`/api/orders/${resolveForm.dataset.orderId}/complaint/resolve`, {
        method: 'POST',
        body: JSON.stringify({
          resolution_status: String(fd.get('resolution_status') || 'resolved'),
          stock_adjustment: String(fd.get('stock_adjustment') || 'none'),
          response_note: String(fd.get('response_note') || ''),
          refund_amount: Number(fd.get('refund_amount') || 0),
        }),
      }, 'Komplain diselesaikan.');
      closeModal();
    });
  }

  const finForm = document.getElementById('form-modal-finance');
  if (finForm) {
    finForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(finForm);
      const editId = finForm.dataset.editId;
      const body = {
        type: String(fd.get('type') || 'expense'),
        date: String(fd.get('date') || getOffsetDateIso(0)),
        category: String(fd.get('category') || 'Operasional'),
        amount: Number(fd.get('amount') || 0),
        note: String(fd.get('note') || ''),
      };
      if (editId) {
        await mutateState(`/api/transactions/${editId}`, { method: 'PUT', body: JSON.stringify(body) }, 'Catatan keuangan diperbarui.');
      } else {
        await mutateState('/api/transactions', { method: 'POST', body: JSON.stringify(body) }, 'Transaksi keuangan dicatat.');
      }
      closeModal();
    });
  }

  const weatherForm = document.getElementById('form-modal-weather-note');
  if (weatherForm) {
    weatherForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(weatherForm);
      addLocalGardenNote({
        title: String(fd.get('title') || ''),
        note: String(fd.get('note') || ''),
      });
      closeModal();
    });
  }

  const quickOrdForm = document.getElementById('form-modal-quick-order');
  if (quickOrdForm) {
    quickOrdForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(quickOrdForm);
      await mutateState('/api/orders/quick', {
        method: 'POST',
        body: JSON.stringify({
          listing_id: quickOrdForm.dataset.listingId,
          qty: Number(quickOrdForm.dataset.qty || 1),
          fulfillment_method: String(fd.get('fulfillment_method') || 'delivery'),
          payment_method: String(fd.get('payment_method') || 'transfer'),
          delivery_date: String(fd.get('delivery_date') || getOffsetDateIso(1)),
          time_slot: String(fd.get('time_slot') || '06:00 - 09:00'),
          address: String(fd.get('address') || ''),
          notes: String(fd.get('notes') || ''),
        }),
      }, 'Pesanan cepat berhasil dikirim.');
      closeModal();
      store.buyerPage = 'orders';
    });
  }

  const reviewForm = document.getElementById('form-modal-review');
  if (reviewForm) {
    reviewForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(reviewForm);
      await mutateState(`/api/orders/${reviewForm.dataset.orderId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          rating: Number(fd.get('rating') || 5),
          tags: ['Segar', 'Tepat Waktu'],
          comment: String(fd.get('comment') || ''),
          verified_items: true,
          verified_freshness: true,
        }),
      }, 'Terima kasih atas ulasan Anda.');
      closeModal();
    });
  }

  const complaintForm = document.getElementById('form-modal-complaint');
  if (complaintForm) {
    complaintForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(complaintForm);
      await mutateState(`/api/orders/${complaintForm.dataset.orderId}/complaint`, {
        method: 'POST',
        body: JSON.stringify({
          item_name: String(fd.get('item_name') || ''),
          affected_qty: Number(fd.get('affected_qty') || 1),
          unit: String(fd.get('unit') || 'kg'),
          category: String(fd.get('category') || 'Kualitas Menurun'),
          resolution: String(fd.get('resolution') || 'replace'),
          photo: String(fd.get('photo') || ''),
          description: String(fd.get('description') || ''),
        }),
      }, 'Komplain dikirim ke petani.');
      modalDraftPhoto = '';
      closeModal();
    });
  }

  const reorderForm = document.getElementById('form-modal-reorder');
  if (reorderForm) {
    reorderForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(reorderForm);
      await mutateState(`/api/orders/${reorderForm.dataset.orderId}/reorder`, {
        method: 'POST',
        body: JSON.stringify({
          delivery_date: String(fd.get('delivery_date') || getOffsetDateIso(1)),
          payment_method: String(fd.get('payment_method') || 'transfer'),
        }),
      }, 'Pesanan ulang berhasil dibuat.');
      closeModal();
    });
  }

  const payProofForm = document.getElementById('form-modal-payment-proof');
  if (payProofForm) {
    payProofForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(payProofForm);
      await mutateState(`/api/orders/${payProofForm.dataset.orderId}/payment-proof`, {
        method: 'POST',
        body: JSON.stringify({
          proof_url: String(fd.get('photo') || ''),
          note: String(fd.get('note') || ''),
        }),
      }, 'Bukti transfer berhasil dikirim.');
      modalDraftPhoto = '';
      closeModal();
    });
  }

  const handoverForm = document.getElementById('form-modal-complete-handover');
  if (handoverForm) {
    handoverForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(handoverForm);
      await mutateState(`/api/orders/${handoverForm.dataset.orderId}/complete-handover`, {
        method: 'POST',
        body: JSON.stringify({
          received_by_name: String(fd.get('received_by_name') || ''),
          delivery_proof_url: String(fd.get('photo') || ''),
          delivery_proof_note: String(fd.get('delivery_proof_note') || ''),
        }),
      }, 'Serah terima dikonfirmasi & pesanan selesai.');
      modalDraftPhoto = '';
      closeModal();
    });
  }

  const adminBanForm = document.getElementById('form-modal-admin-ban');
  if (adminBanForm) {
    adminBanForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(adminBanForm);
      await mutateState(`/api/admin/farmers/${adminBanForm.dataset.companyId}/ban`, {
        method: 'POST',
        body: JSON.stringify({ reason: String(fd.get('reason') || '') }),
      }, 'Kebun diblokir dan dicatat di Audit Log.');
      closeModal();
    });
  }

  const adminDisputeForm = document.getElementById('form-modal-admin-dispute');
  if (adminDisputeForm) {
    adminDisputeForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(adminDisputeForm);
      await mutateState(`/api/admin/orders/${adminDisputeForm.dataset.orderId}/resolve-dispute`, {
        method: 'POST',
        body: JSON.stringify({
          decision: String(fd.get('decision') || 'refund_buyer'),
          refund_amount: Number(fd.get('refund_amount') || 0),
          stock_adjustment: String(fd.get('stock_adjustment') || 'none'),
          note: String(fd.get('note') || ''),
        }),
      }, 'Putusan sengketa Admin ditetapkan.');
      closeModal();
    });
  }

  const adminTakedownForm = document.getElementById('form-modal-admin-takedown');
  if (adminTakedownForm) {
    adminTakedownForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(adminTakedownForm);
      await mutateState(`/api/admin/products/${adminTakedownForm.dataset.listingId}/moderation`, {
        method: 'POST',
        body: JSON.stringify({ action: 'takedown', reason: String(fd.get('reason') || '') }),
      }, 'Produk diturunkan dari katalog.');
      closeModal();
    });
  }

  const adminVerifyForm = document.getElementById('form-modal-admin-verify');
  if (adminVerifyForm) {
    adminVerifyForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(adminVerifyForm);
      await mutateState(`/api/admin/partners/${adminVerifyForm.dataset.companyId}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          status: String(fd.get('status') || 'verified'),
          note: String(fd.get('note') || ''),
        }),
      }, 'Status verifikasi mitra diperbarui.');
      closeModal();
    });
  }

  const adminTempoForm = document.getElementById('form-modal-admin-tempo');
  if (adminTempoForm) {
    adminTempoForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(adminTempoForm);
      await mutateState(`/api/admin/buyers/${adminTempoForm.dataset.companyId}/tempo`, {
        method: 'PUT',
        body: JSON.stringify({
          tempo_enabled: Boolean(adminTempoForm.querySelector('[name="tempo_enabled"]')?.checked),
          tempo_limit: Number(fd.get('tempo_limit') || 0),
          note: String(fd.get('note') || ''),
        }),
      }, 'Plafon Tempo 14 Hari diperbarui.');
      closeModal();
    });
  }

  const changePwForm = document.getElementById('form-modal-change-password');
  if (changePwForm) {
    changePwForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(changePwForm);
      const currentPassword = String(fd.get('current_password') || '');
      const newPassword = String(fd.get('new_password') || '');
      const confirmPassword = String(fd.get('confirm_password') || '');
      if (newPassword !== confirmPassword) {
        showToast('Konfirmasi kata sandi baru tidak cocok.', 'error');
        return;
      }
      try {
        await apiRequest('/api/auth/change-password', {
          method: 'POST',
          body: JSON.stringify({
            current_password: currentPassword,
            new_password: newPassword,
          }),
        });
        showToast('Kata sandi berhasil diperbarui.');
        closeModal();
      } catch (err) {
        showToast(err.message || 'Gagal mengganti kata sandi.', 'error');
      }
    });
  }

  document.querySelectorAll('[data-resub-file]').forEach((input) => {
    input.addEventListener('change', async () => {
      const key = input.dataset.resubFile;
      const file = input.files && input.files[0];
      if (!key || !file) return;
      const statusEl = document.getElementById(`resub-status-${key}`);
      const thumbEl = document.getElementById(`resub-thumb-${key}`);
      const hiddenEl = document.getElementById(`resub-url-${key}`);
      const btnEl = document.getElementById(`resub-btn-${key}`);
      if (statusEl) statusEl.textContent = 'Mengunggah...';
      try {
        const uploaded = await uploadRegistrationVerificationPhoto(file);
        if (hiddenEl) hiddenEl.value = uploaded.url;
        if (thumbEl) thumbEl.innerHTML = `<img src="${safeImageSrc(uploaded.previewUrl)}" alt="Foto ${escapeHtml(key)}" />`;
        if (statusEl) {
          statusEl.className = 'status-tag tag-primary';
          statusEl.textContent = 'Terunggah';
        }
        if (btnEl) btnEl.textContent = 'Ganti';
        showToast('Foto verifikasi berhasil diperbarui.');
      } catch (err) {
        showToast(err.message || 'Gagal mengunggah foto.', 'error');
      } finally {
        input.value = '';
      }
    });
  });

  const resubmitForm = document.getElementById('form-modal-farmer-resubmit');
  if (resubmitForm) {
    resubmitForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(resubmitForm);
      const ktpUrl = String(fd.get('ktp_photo_url') || '').trim();
      const farmUrl = String(fd.get('farm_photo_url') || '').trim();
      if (!ktpUrl || !farmUrl) {
        showToast('Foto KTP dan Foto Lahan / Kebun wajib tersedia.', 'error');
        return;
      }
      await mutateState('/api/profile/farmer/resubmit-verification', {
        method: 'PUT',
        body: JSON.stringify({
          name: String(fd.get('name') || '').trim(),
          business_name: String(fd.get('business_name') || '').trim(),
          farm_category: String(fd.get('farm_category') || 'Pertanian Organik').trim(),
          phone: String(fd.get('phone') || '').trim(),
          distance_km: Number(fd.get('distance_km') || 18),
          location: String(fd.get('location') || '').trim(),
          nik: String(fd.get('nik') || '').replace(/\D/g, ''),
          land_area: String(fd.get('land_area') || '').trim(),
          land_ownership: String(fd.get('land_ownership') || '').trim(),
          main_commodities: String(fd.get('main_commodities') || '').trim(),
          weekly_capacity: String(fd.get('weekly_capacity') || '').trim(),
          receiving_hours: String(fd.get('receiving_hours') || '06:00 - 16:00 WIB').trim(),
          registration_number: String(fd.get('registration_number') || '').trim(),
          bank_name: String(fd.get('bank_name') || '').trim(),
          bank_account_number: String(fd.get('bank_account_number') || '').replace(/\D/g, ''),
          bank_account_holder: String(fd.get('bank_account_holder') || '').trim(),
          ktp_photo_url: ktpUrl,
          farm_photo_url: farmUrl,
          supporting_doc_url: String(fd.get('supporting_photo_url') || '').trim(),
          agreement_accepted: true,
        }),
      }, 'Berkas verifikasi berhasil diajukan ulang untuk ditinjau Admin.');
      closeModal();
    });
  }
}
