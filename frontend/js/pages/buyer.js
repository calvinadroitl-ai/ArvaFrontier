import { printOrderInvoice } from '../invoice.js';
import {
  addLocalCartItem,
  clearLocalCart,
  clearUnavailableLocalCartItems,
  mutateState,
  openModal,
  removeLocalCartItem,
  showToast,
  store,
  updateLocalCartQty,
} from '../state.js';
import {
  buildWhatsAppUrl,
  calculateOrderWeightKg,
  calculateShippingFee,
  escapeHtml,
  formatDateTime,
  formatRupiah,
  formatShortDate,
  FREE_SHIPPING_THRESHOLD,
  getGradeTagClass,
  getOffsetDateIso,
  getPaymentStatusInfo,
  getVerificationBadgeInfo,
  iconSvg,
  ORDER_STATUS_INFO,
  ROUTINE_SUPPLIES,
  safeImageSrc,
} from '../utils.js';

export function renderBuyerPage() {
  switch (store.buyerPage) {
    case 'product-detail':
      return renderProductDetail();
    case 'cart':
      return renderCart();
    case 'orders':
      return renderBuyerOrders();
    case 'favorites':
      return renderFavorites();
    case 'account':
      return renderBuyerAccountPage();
    case 'catalog':
    default:
      return renderCatalog();
  }
}

function renderCatalog() {
  const { products, partnerFarmers, favoriteFarmerIds, buyerProfile } = store.appState;
  const { search, category, grade = 'Semua', priceRange = 'Semua', sort } = store.buyerCatalogFilters;

  const q = search.trim().toLowerCase();
  let filtered = products.filter((p) => {
    const matchCat = category === 'Semua' || p.category === category;
    const matchGrade = grade === 'Semua' || p.grade === grade;
    let matchPrice = true;
    if (priceRange === 'under_15') matchPrice = p.price <= 15000;
    else if (priceRange === '15_30') matchPrice = p.price > 15000 && p.price <= 30000;
    else if (priceRange === 'above_30') matchPrice = p.price > 30000;
    const matchQ =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.farmerName.toLowerCase().includes(q) ||
      p.location.toLowerCase().includes(q);
    return matchCat && matchGrade && matchPrice && matchQ;
  });

  if (sort === 'price_asc') filtered.sort((a, b) => a.price - b.price);
  else if (sort === 'distance') filtered.sort((a, b) => a.distanceKm - b.distanceKm);
  else filtered.sort((a, b) => b.farmerRating - a.farmerRating);

  const categories = ['Semua', 'Sayur', 'Buah', 'Rempah', 'Beras & Biji'];
  const verBadge = getVerificationBadgeInfo(buyerProfile?.verificationStatus);
  const ts = buyerProfile?.tempoSummary;
  const hasActiveFilter = Boolean(q || category !== 'Semua' || grade !== 'Semua' || priceRange !== 'Semua' || sort !== 'rating');

  return `
    <div class="page-header">
      <div>
        <h1>Katalog Hasil Panen Segar</h1>
        <p class="page-subtitle">Belanja langsung dari petani mitra terverifikasi dengan stok aman dan pengiriman terjadwal</p>
      </div>
      <button type="button" class="btn btn-primary" data-go-buyer="cart">
        ${iconSvg('cart', 16)} Keranjang (${store.appState.cart.length})
      </button>
    </div>

    <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 18px;border-color:${buyerProfile?.verificationStatus !== 'verified' || ts?.isOverdue ? 'var(--color-warning)' : 'var(--color-outline)'};background:${buyerProfile?.verificationStatus !== 'verified' ? 'var(--color-warning-container)' : 'var(--color-surface)'};">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <span class="status-tag ${verBadge.tagClass}">${escapeHtml(verBadge.label)}</span>
        <span style="font-size:13px;">
          ${
            buyerProfile?.verificationStatus === 'verified'
              ? ts?.tempoEnabled
                ? ts.isOverdue
                  ? `<strong style="color:var(--color-error);">Tempo B2B dibekukan sementara (${ts.overdueCount} tagihan jatuh tempo).</strong>`
                  : `Sisa Plafon Tempo 14 Hari: <strong class="tabular-nums">${formatRupiah(ts.remainingLimit)}</strong> dari ${formatRupiah(ts.tempoLimit)}`
                : 'Akun usaha aktif (Pembayaran Transfer / COD · Hubungi Admin untuk pengaktifan Tempo B2B).'
              : escapeHtml(buyerProfile?.verificationNote || 'Akun usaha sedang ditinjau Admin platform.')
          }
        </span>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" data-go-buyer-account>Status Akun &amp; Tempo</button>
    </div>

    <div class="filter-bar">
      <div class="segmented" role="tablist">
        ${categories
          .map(
            (cat) =>
              `<button type="button" data-cat-filter="${escapeHtml(cat)}" class="${category === cat ? 'active' : ''}">${escapeHtml(cat)}</button>`
          )
          .join('')}
      </div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;flex:1;justify-content:flex-end;">
        <input id="catalog-search" class="input" type="search" placeholder="Cari komoditas, kebun, daerah..." value="${escapeHtml(search)}" style="flex:1;min-width:180px;max-width:240px;" />
        <select id="catalog-grade" class="select" style="width:auto;min-width:130px;">
          <option value="Semua" ${grade === 'Semua' ? 'selected' : ''}>Semua Grade</option>
          <option value="Grade A" ${grade === 'Grade A' ? 'selected' : ''}>Grade A</option>
          <option value="Grade B" ${grade === 'Grade B' ? 'selected' : ''}>Grade B</option>
          <option value="Grade C" ${grade === 'Grade C' ? 'selected' : ''}>Grade C</option>
        </select>
        <select id="catalog-price" class="select" style="width:auto;min-width:155px;">
          <option value="Semua" ${priceRange === 'Semua' ? 'selected' : ''}>Semua Harga</option>
          <option value="under_15" ${priceRange === 'under_15' ? 'selected' : ''}>≤ Rp 15.000</option>
          <option value="15_30" ${priceRange === '15_30' ? 'selected' : ''}>Rp 15rb – 30rb</option>
          <option value="above_30" ${priceRange === 'above_30' ? 'selected' : ''}>&gt; Rp 30.000</option>
        </select>
        <select id="catalog-sort" class="select" style="width:auto;min-width:155px;">
          <option value="rating" ${sort === 'rating' ? 'selected' : ''}>Rating Tertinggi</option>
          <option value="distance" ${sort === 'distance' ? 'selected' : ''}>Jarak Terdekat</option>
          <option value="price_asc" ${sort === 'price_asc' ? 'selected' : ''}>Harga Terendah</option>
        </select>
        ${
          hasActiveFilter
            ? `<button type="button" id="btn-reset-catalog" class="btn btn-secondary btn-sm">Reset</button>`
            : ''
        }
      </div>
    </div>

    ${
      filtered.length === 0
        ? `<div class="card" style="text-align:center;padding:40px;">
            <p style="margin:0 0 12px;color:var(--color-on-surface-variant);">Tidak ada komoditas yang cocok dengan filter Anda.</p>
            <button type="button" id="btn-reset-catalog-empty" class="btn btn-secondary">Reset Filter</button>
          </div>`
        : `<div class="product-grid">
            ${filtered.map(renderProductCard).join('')}
          </div>`
    }

    <section style="display:flex;flex-direction:column;gap:14px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h2 style="margin:0;font-size:18px;">Kebun Mitra Terpercaya</h2>
        <button type="button" class="btn btn-ghost btn-sm" data-go-buyer="favorites">Lihat Semua Favorit</button>
      </div>
      <div class="grid-3">
        ${partnerFarmers
          .slice(0, 3)
          .map((f) => {
            const isFav = favoriteFarmerIds.includes(f.id);
            return `
              <div class="card" style="display:flex;flex-direction:column;gap:10px;">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
                  <div style="display:flex;align-items:center;gap:10px;">
                    <span class="avatar-circle">${escapeHtml(f.initials)}</span>
                    <div>
                      <div style="font-weight:700;">${escapeHtml(f.name)}</div>
                      <div style="font-size:12px;color:var(--color-on-surface-variant);">${escapeHtml(f.location)} · ${f.distanceKm} km</div>
                    </div>
                  </div>
                  <button type="button" class="btn btn-sm ${isFav ? 'btn-subtle' : 'btn-secondary'}" data-toggle-fav="${escapeHtml(f.id)}">
                    ${iconSvg('heart', 14)} ${isFav ? 'Favorit' : 'Simpan'}
                  </button>
                </div>
                <div class="meta-line tabular-nums">
                  <span>★ ${f.rating.toFixed(1)} (${f.reviewCount})</span>
                  <span>·</span>
                  <span>Tepat waktu ${f.onTimeRate}%</span>
                </div>
                <div style="font-size:13px;color:var(--color-on-surface-variant);">${escapeHtml(f.mainCommodities)}</div>
                ${
                  (() => {
                    const waHref = buildWhatsAppUrl(f.phone, `Halo ${f.name}, saya tertarik dengan pasokan komoditas kebun Anda di ArvaFrontier.`);
                    return waHref
                      ? `<a href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm" style="align-self:flex-start;">
                           ${iconSvg('message', 14)} WhatsApp Kebun
                         </a>`
                      : '';
                  })()
                }
              </div>
            `;
          })
          .join('')}
      </div>
    </section>
  `;
}

function renderProductCard(p) {
  const outOfStock = p.stock <= 0;
  return `
    <article class="product-card">
      <div class="product-media">
        <img src="${safeImageSrc(p.photo)}" alt="${escapeHtml(p.name)}" referrerpolicy="no-referrer" />
      </div>
      <div class="product-body">
        <div class="meta-line" style="flex-wrap:wrap;gap:6px;">
          <span>${escapeHtml(p.category)}</span>
          <span class="status-tag ${getGradeTagClass(p.grade)}" style="font-size:11px;padding:2px 7px;display:inline-flex;align-items:center;gap:4px;">
            ${iconSvg('lock', 10)} ${escapeHtml(p.grade)}
          </span>
          <span>${p.status === 'preorder' ? 'Pre-Order' : 'Siap Kirim'}</span>
        </div>
        <h3 style="margin:0;font-size:16px;font-weight:700;">${escapeHtml(p.name)}</h3>
        <div class="meta-line">
          <span>${escapeHtml(p.farmerName)}</span>
          <span>·</span>
          <span class="tabular-nums">${p.distanceKm} km</span>
          <span>·</span>
          <span class="tabular-nums">★ ${p.farmerRating.toFixed(1)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:auto;padding-top:6px;">
          <div>
            <span style="font-size:18px;font-weight:700;color:var(--color-primary);" class="tabular-nums">${formatRupiah(p.price)}</span>
            <span style="font-size:12px;color:var(--color-on-surface-variant);"> / ${escapeHtml(p.unit)}</span>
          </div>
          <span class="status-tag ${outOfStock ? 'tag-error' : p.stock <= 15 ? 'tag-warning' : 'tag-primary'} tabular-nums">
            ${outOfStock ? 'Stok Habis' : `Stok ${p.stock} ${escapeHtml(p.unit)}`}
          </span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px;">
          <button type="button" class="btn btn-secondary btn-sm" data-open-product="${escapeHtml(p.id)}">Detail</button>
          <button type="button" class="btn btn-primary btn-sm" data-quick-add="${escapeHtml(p.id)}" ${outOfStock ? 'disabled' : ''}>
            ${outOfStock ? 'Habis' : '+ Keranjang'}
          </button>
        </div>
      </div>
    </article>
  `;
}

function renderProductDetail() {
  const p = store.appState.products.find((item) => item.id === store.selectedProductId) || store.appState.products[0];
  if (!p) {
    return `<div class="card"><p>Produk tidak ditemukan.</p><button type="button" class="btn btn-secondary" data-go-buyer="catalog">Kembali ke Katalog</button></div>`;
  }
  const outOfStock = p.stock <= 0;
  const gradeInfo = store.appState.gradeMap?.[p.id];

  const waHref = buildWhatsAppUrl(
    p.farmerPhone,
    `Halo ${p.farmerName}, saya ingin bertanya tentang ${p.name} (${formatRupiah(p.price)}/${p.unit}) di ArvaFrontier.`
  );

  return `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
      <button type="button" class="btn btn-secondary btn-sm" data-go-buyer="catalog">← Kembali ke Katalog</button>
      ${
        waHref
          ? `<a href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-subtle btn-sm">
               ${iconSvg('message', 15)} WhatsApp Petani
             </a>`
          : ''
      }
    </div>

    <div class="grid-2" style="align-items:start;">
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div class="card" style="padding:12px;">
          <div class="product-media" style="border-radius:10px;">
            <img src="${safeImageSrc(p.photo)}" alt="${escapeHtml(p.name)}" referrerpolicy="no-referrer" />
          </div>
        </div>
      </div>

      <div class="card" style="display:flex;flex-direction:column;gap:16px;">
        <div class="meta-line" style="flex-wrap:wrap;gap:8px;">
          <span>${escapeHtml(p.category)}</span>
          <span class="status-tag ${getGradeTagClass(p.grade)}" style="display:inline-flex;align-items:center;gap:4px;">
            ${iconSvg('lock', 11)} ${escapeHtml(p.grade)}
          </span>
          <span>${p.status === 'preorder' ? 'Pre-Order Terjadwal' : 'Ready Stock'}</span>
        </div>
        <h1 style="margin:0;font-size:24px;">${escapeHtml(p.name)}</h1>

        <div style="display:flex;align-items:baseline;gap:8px;">
          <span style="font-size:26px;font-weight:700;color:var(--color-primary);" class="tabular-nums">${formatRupiah(p.price)}</span>
          <span style="color:var(--color-on-surface-variant);">per ${escapeHtml(p.unit)} · Min. order ${p.moq} ${escapeHtml(p.unit)}</span>
        </div>

        <p style="margin:0;color:var(--color-on-surface-variant);line-height:1.6;">${escapeHtml(p.description)}</p>

        <div class="card-subtle" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;font-size:13px;">
          <div>
            <div style="color:var(--color-on-surface-variant);">Kebun Pemasok</div>
            <div style="font-weight:600;">${escapeHtml(p.farmerName)} (${p.distanceKm} km)</div>
          </div>
          <div>
            <div style="color:var(--color-on-surface-variant);">Stok Tersedia</div>
            <div style="font-weight:600;" class="tabular-nums">${p.stock} ${escapeHtml(p.unit)}</div>
          </div>
          <div>
            <div style="color:var(--color-on-surface-variant);">Tanggal Panen</div>
            <div style="font-weight:600;" class="tabular-nums">${formatShortDate(p.harvestDate)}</div>
          </div>
          <div>
            <div style="color:var(--color-on-surface-variant);">Daya Simpan</div>
            <div style="font-weight:600;">${escapeHtml(p.shelfLife)}</div>
          </div>
        </div>

        <div class="card-subtle" style="display:flex;flex-direction:column;gap:8px;font-size:13px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="display:inline-flex;align-items:center;gap:6px;font-weight:700;">
              ${iconSvg('lock', 14)} Grade Terverifikasi Sistem
            </span>
            ${gradeInfo ? `<span class="tabular-nums" style="font-weight:600;color:var(--color-primary);">Skor ${gradeInfo.score}/100</span>` : ''}
          </div>
          <p style="margin:0;color:var(--color-on-surface-variant);">
            ${escapeHtml(gradeInfo?.summary || 'Grade ditentukan otomatis dari usia panen terakhir, cuaca kebun, blok lahan, dan riwayat komplain.')}
          </p>
          ${
            gradeInfo?.factors?.length
              ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                  ${gradeInfo.factors
                    .map(
                      (f) => `
                        <div style="padding:6px 8px;border-radius:6px;background:var(--color-surface);border:1px solid var(--color-outline);font-size:12px;">
                          <div style="display:flex;justify-content:space-between;font-weight:600;">
                            <span>${escapeHtml(f.label)}</span>
                            <span class="tabular-nums">${f.points}/${f.maxPoints}</span>
                          </div>
                        </div>
                      `
                    )
                    .join('')}
                </div>`
              : ''
          }
        </div>

        ${
          outOfStock
            ? `<div class="banner-error"><span>Stok komoditas ini sedang habis. Hubungi petani untuk jadwal panen berikutnya.</span></div>`
            : `<div style="display:flex;flex-direction:column;gap:12px;">
                <div class="field">
                  <label for="detail-qty">Jumlah Pesanan (${escapeHtml(p.unit)})</label>
                  <input id="detail-qty" type="number" class="input tabular-nums" min="${p.moq}" max="${p.stock}" value="${Math.min(p.stock, p.moq)}" />
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                  <button type="button" id="btn-detail-add-cart" data-id="${escapeHtml(p.id)}" class="btn btn-secondary">
                    ${iconSvg('cart', 16)} Masuk Keranjang
                  </button>
                  <button type="button" id="btn-detail-quick-order" data-id="${escapeHtml(p.id)}" class="btn btn-primary">
                    Order Cepat
                  </button>
                </div>
              </div>`
        }
      </div>
    </div>

    <div class="grid-2" style="align-items:start;">
      <section class="card" style="display:flex;flex-direction:column;gap:12px;">
        <h2 style="margin:0;font-size:18px;">Perbandingan Pemasok Kategori ${escapeHtml(p.category)}</h2>
        ${
          (() => {
            const peers = store.appState.products.filter((x) => x.category === p.category && x.id !== p.id);
            if (peers.length === 0) {
              return `<p style="margin:0;color:var(--color-on-surface-variant);">Belum ada pemasok lain pada kategori ini.</p>`;
            }
            return `
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Produk &amp; Kebun</th>
                      <th>Grade</th>
                      <th>Harga</th>
                      <th>Stok</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    ${peers
                      .map(
                        (peer) => `
                          <tr>
                            <td>
                              <div style="font-weight:600;">${escapeHtml(peer.name)}</div>
                              <div style="font-size:12px;color:var(--color-on-surface-variant);">${escapeHtml(peer.farmerName)} · ${peer.distanceKm} km</div>
                            </td>
                            <td><span class="status-tag ${getGradeTagClass(peer.grade)}">${escapeHtml(peer.grade)}</span></td>
                            <td class="tabular-nums"><strong>${formatRupiah(peer.price)}</strong> / ${escapeHtml(peer.unit)}</td>
                            <td class="tabular-nums">${peer.stock} ${escapeHtml(peer.unit)}</td>
                            <td><button type="button" class="btn btn-secondary btn-sm" data-open-product="${escapeHtml(peer.id)}">Lihat</button></td>
                          </tr>
                        `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            `;
          })()
        }
      </section>

      <section class="card" style="display:flex;flex-direction:column;gap:12px;">
        <h2 style="margin:0;font-size:18px;">Ulasan Pembeli (${p.reviews.length})</h2>
        ${
          p.reviews.length === 0
            ? `<p style="margin:0;color:var(--color-on-surface-variant);">Belum ada ulasan pembeli untuk komoditas ini.</p>`
            : p.reviews
                .map(
                  (r) => `
                    <div class="card-subtle" style="display:flex;flex-direction:column;gap:4px;">
                      <div style="display:flex;justify-content:space-between;font-size:13px;">
                        <strong>${escapeHtml(r.buyerName)} · ${escapeHtml(r.buyerType)}</strong>
                        <span class="tabular-nums">★ ${r.rating}/5 · ${formatShortDate(r.date)}</span>
                      </div>
                      <p style="margin:0;font-size:14px;">${escapeHtml(r.comment)}</p>
                    </div>
                  `
                )
                .join('')
        }
      </section>
    </div>
  `;
}

function renderCart() {
  const { cart, products, buyerProfile } = store.appState;

  if (cart.length === 0) {
    return `
      <div class="page-header">
        <div>
          <h1>Keranjang Pengadaan</h1>
          <p class="page-subtitle">Atur pengiriman terpisah per kebun petani sebelum checkout</p>
        </div>
      </div>
      <div class="card" style="text-align:center;padding:48px 24px;">
        <h2 style="margin:0 0 8px;">Keranjang Anda masih kosong</h2>
        <p style="margin:0 0 18px;color:var(--color-on-surface-variant);">Tambahkan komoditas segar dari katalog untuk memulai pesanan B2B.</p>
        <button type="button" class="btn btn-primary" data-go-buyer="catalog">Jelajahi Katalog Panen</button>
      </div>
    `;
  }

  const unavailableItems = cart.filter((ci) => ci.isAvailable === false || !products.find((p) => p.id === ci.productId));

  // Group available cart items by farmerId
  const groups = {};
  for (const ci of cart) {
    if (ci.isAvailable === false) continue;
    const prod = products.find((p) => p.id === ci.productId);
    if (!prod) continue;
    if (!groups[prod.farmerId]) {
      groups[prod.farmerId] = {
        farmerId: prod.farmerId,
        farmerName: prod.farmerName,
        location: prod.location,
        distanceKm: prod.distanceKm,
        items: [],
      };
    }
    groups[prod.farmerId].items.push({ ...ci, product: prod });
  }

  const groupList = Object.values(groups);
  const defaultAddress = buyerProfile.addresses[buyerProfile.selectedAddressIndex] || buyerProfile.addresses[0] || '';
  const ts = buyerProfile.tempoSummary || {};

  let grandSubtotal = 0;
  let grandShipping = 0;
  let grandWeightKg = 0;
  groupList.forEach((g) => {
    const sub = g.items.reduce((acc, it) => acc + it.qty * it.product.price, 0);
    const weightKg = calculateOrderWeightKg(g.items.map((it) => ({ qty: it.qty, unit: it.product.unit })));
    const fee = calculateShippingFee(sub, g.distanceKm, 'delivery', weightKg);
    g.weightKg = weightKg;
    grandSubtotal += sub;
    grandShipping += fee;
    grandWeightKg += weightKg;
  });

  const grandTotal = grandSubtotal + grandShipping;
  const tempoBlocked = !ts.tempoEnabled || ts.isOverdue || grandTotal > Number(ts.remainingLimit || 0);

  return `
    <div class="page-header">
      <div>
        <h1>Keranjang Pengadaan</h1>
        <p class="page-subtitle">Ongkir dihitung dari jarak &amp; estimasi berat (±${Math.round(grandWeightKg * 10) / 10} kg) · Gratis ongkir ≥ ${formatRupiah(FREE_SHIPPING_THRESHOLD)} per kebun</p>
      </div>
      <button type="button" class="btn btn-secondary" data-go-buyer="catalog">+ Tambah Komoditas</button>
    </div>

    ${
      unavailableItems.length > 0
        ? `<div class="banner-error" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
            <div>
              <strong>${unavailableItems.length} item di keranjang tidak lagi tersedia</strong> (stok habis, produk ditakedown, atau kebun diblokir).
            </div>
            <button type="button" id="btn-clean-unavailable-cart" class="btn btn-danger btn-sm">Bersihkan Item Tidak Tersedia</button>
          </div>`
        : ''
    }

    ${
      groupList.length === 0
        ? `<div class="card" style="text-align:center;padding:36px;">
            <p style="margin:0 0 12px;color:var(--color-on-surface-variant);">Tidak ada item aktif yang siap di-checkout.</p>
            <button type="button" class="btn btn-primary" data-go-buyer="catalog">Pilih Komoditas Lain</button>
          </div>`
        : `<form id="form-checkout-cart" class="grid-2" style="align-items:start;">
            <div style="display:flex;flex-direction:column;gap:16px;">
              ${groupList
                .map((g) => {
                  const sub = g.items.reduce((acc, it) => acc + it.qty * it.product.price, 0);
                  const remainingFree = Math.max(0, FREE_SHIPPING_THRESHOLD - sub);
                  const feeEstimate = calculateShippingFee(sub, g.distanceKm, 'delivery', g.weightKg);
                  return `
                    <div class="card" data-farmer-group="${escapeHtml(g.farmerId)}" style="display:flex;flex-direction:column;gap:14px;">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
                        <div>
                          <div style="font-weight:700;font-size:16px;">${escapeHtml(g.farmerName)}</div>
                          <div style="font-size:12px;color:var(--color-on-surface-variant);" class="tabular-nums">${escapeHtml(g.location)} · ${g.distanceKm} km · Est. berat ${g.weightKg} kg</div>
                        </div>
                        <span class="status-tag ${remainingFree === 0 ? 'tag-primary' : 'tag-neutral'} tabular-nums">
                          ${remainingFree === 0 ? 'Gratis Ongkir Tercapai' : `Tambah ${formatRupiah(remainingFree)} untuk gratis ongkir`}
                        </span>
                      </div>

                      ${g.items
                        .map(
                          (it) => `
                            <div class="card-subtle" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
                              <div style="display:flex;align-items:center;gap:12px;min-width:200px;">
                                <img src="${safeImageSrc(it.product.photo)}" alt="${escapeHtml(it.product.name)}" style="width:56px;height:56px;border-radius:8px;object-fit:cover;" />
                                <div>
                                  <div style="font-weight:600;">${escapeHtml(it.product.name)}</div>
                                  <div style="font-size:12px;color:var(--color-on-surface-variant);" class="tabular-nums">
                                    ${formatRupiah(it.product.price)} / ${escapeHtml(it.product.unit)} · Min ${it.product.moq} · Sisa stok ${it.product.stock}
                                  </div>
                                </div>
                              </div>

                              <div style="display:flex;align-items:center;gap:8px;">
                                <button type="button" class="btn btn-secondary btn-sm" data-cart-dec="${escapeHtml(it.productId)}" data-qty="${it.qty}" data-moq="${it.product.moq}">−</button>
                                <span class="tabular-nums" style="min-width:54px;text-align:center;font-weight:600;">${it.qty} ${escapeHtml(it.product.unit)}</span>
                                <button type="button" class="btn btn-secondary btn-sm" data-cart-inc="${escapeHtml(it.productId)}" data-qty="${it.qty}" data-max="${it.product.stock}">+</button>
                                <button type="button" class="btn btn-danger btn-sm" data-cart-del="${escapeHtml(it.productId)}">Hapus</button>
                              </div>
                            </div>
                          `
                        )
                        .join('')}

                      <div class="grid-2" style="gap:10px;">
                        <div class="field">
                          <label>Metode Pengambilan</label>
                          <select name="fulfillment_${escapeHtml(g.farmerId)}" class="select cart-plan-select" data-sub="${sub}" data-dist="${g.distanceKm}" data-weight="${g.weightKg}">
                            <option value="delivery">Diantar Kurir Kebun (${feeEstimate === 0 ? 'Gratis' : formatRupiah(feeEstimate)})</option>
                            <option value="pickup">Ambil Sendiri di Kebun (Rp 0)</option>
                          </select>
                        </div>
                        <div class="field">
                          <label>Tanggal Kirim / Ambil</label>
                          <input type="date" name="date_${escapeHtml(g.farmerId)}" class="input" value="${escapeHtml(g.items[0]?.deliveryDate || getOffsetDateIso(1))}" required />
                        </div>
                        <div class="field">
                          <label>Slot Waktu</label>
                          <select name="slot_${escapeHtml(g.farmerId)}" class="select">
                            <option value="06:00 - 09:00">06:00 - 09:00 WIB</option>
                            <option value="09:00 - 12:00">09:00 - 12:00 WIB</option>
                            <option value="13:00 - 16:00">13:00 - 16:00 WIB</option>
                          </select>
                        </div>
                        <div class="field">
                          <label>Catatan Kebun</label>
                          <input type="text" name="notes_${escapeHtml(g.farmerId)}" class="input" value="${escapeHtml(g.items[0]?.notes || '')}" placeholder="Contoh: Pintu dapur belakang" />
                        </div>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>

            <div class="card" style="display:flex;flex-direction:column;gap:16px;position:sticky;top:84px;">
              <h2 style="margin:0;font-size:18px;">Ringkasan Checkout B2B</h2>

              <div class="field">
                <label for="checkout-address">Alamat Tujuan Pengiriman</label>
                <select id="checkout-address" name="address" class="select">
                  ${buyerProfile.addresses
                    .map((addr) => `<option value="${escapeHtml(addr)}" ${addr === defaultAddress ? 'selected' : ''}>${escapeHtml(addr)}</option>`)
                    .join('')}
                </select>
              </div>

              <div class="field">
                <label for="checkout-payment">Metode Pembayaran</label>
                <select id="checkout-payment" name="payment_method" class="select">
                  <option value="transfer">Transfer Bank (Rekening Kebun)</option>
                  <option value="cod">COD / Bayar di Tempat saat Barang Tiba</option>
                  <option value="tempo" ${tempoBlocked ? 'disabled' : ''}>
                    Tempo B2B 14 Hari (${!ts.tempoEnabled ? 'Belum Aktif' : ts.isOverdue ? 'Terblokir Jatuh Tempo' : `Sisa ${formatRupiah(ts.remainingLimit)}`})
                  </option>
                </select>
              </div>

              ${
                ts.tempoEnabled
                  ? `<div class="card-subtle" style="font-size:12px;">
                      <strong>Plafon Tempo 14 Hari:</strong> Terpakai ${formatRupiah(ts.usedAmount)} dari ${formatRupiah(ts.tempoLimit)} (Sisa ${formatRupiah(ts.remainingLimit)}).
                      ${ts.isOverdue ? `<div style="color:var(--color-error);margin-top:4px;">Ada ${ts.overdueCount} tagihan Tempo melewati jatuh tempo. Lunasi terlebih dahulu untuk memakai Tempo lagi.</div>` : ''}
                    </div>`
                  : ''
              }

              <hr class="divider" style="margin:4px 0;" />

              <div style="display:flex;flex-direction:column;gap:8px;font-size:14px;">
                <div style="display:flex;justify-content:space-between;">
                  <span style="color:var(--color-on-surface-variant);">Subtotal Produk (${groupList.length} kebun)</span>
                  <strong class="tabular-nums">${formatRupiah(grandSubtotal)}</strong>
                </div>
                <div style="display:flex;justify-content:space-between;">
                  <span style="color:var(--color-on-surface-variant);">Estimasi Ongkos Kirim</span>
                  <strong id="checkout-shipping-label" class="tabular-nums">${grandShipping === 0 ? 'Gratis' : formatRupiah(grandShipping)}</strong>
                </div>
                <div style="display:flex;justify-content:space-between;font-size:17px;padding-top:8px;border-top:1px solid var(--color-outline);">
                  <strong>Total Pembayaran</strong>
                  <strong id="checkout-total-label" style="color:var(--color-primary);" class="tabular-nums">${formatRupiah(grandTotal)}</strong>
                </div>
              </div>

              <button type="submit" class="btn btn-primary" style="width:100%;">Buat Pesanan Sekarang</button>
            </div>
          </form>`
    }
  `;
}

let buyerOrderSearch = '';

function renderBuyerOrderAnalytics(myOrders = [], buyerProfile = {}) {
  const validOrders = myOrders.filter((o) => o.status !== 'dibatalkan');
  const totalSpend = validOrders.reduce((s, o) => s + Number(o.total || 0), 0);

  const byFarmer = new Map();
  validOrders.forEach((o) => {
    const key = o.farmerName || 'Mitra Kebun';
    const cur = byFarmer.get(key) || { name: key, total: 0, count: 0 };
    cur.total += Number(o.total || 0);
    cur.count += 1;
    byFarmer.set(key, cur);
  });
  const topSuppliers = Array.from(byFarmer.values())
    .sort((a, b) => b.total - a.total)
    .slice(0, 4);
  const maxSup = Math.max(...topSuppliers.map((s) => s.total), 1);

  const ts = buyerProfile.tempoSummary || {};
  const tempoLimit = Number(ts.tempoLimit || 0);
  const usedTempo = Number(ts.usedTempo || 0);
  const remainingTempo = Math.max(0, Number(ts.remainingLimit ?? (tempoLimit - usedTempo)));
  const usedPct = tempoLimit > 0 ? Math.min(100, Math.round((usedTempo / tempoLimit) * 100)) : 0;

  return `
    <div class="farmer-charts-grid">
      <section class="card chart-card">
        <div class="chart-card-head">
          <div>
            <h2>Ringkasan Belanja per Kebun Mitra</h2>
            <p class="chart-subtitle">Total transaksi aktif &amp; selesai: <strong class="tabular-nums" style="color:var(--color-primary);">${formatRupiah(totalSpend)}</strong> (${validOrders.length} pesanan)</p>
          </div>
        </div>
        ${
          topSuppliers.length === 0
            ? `<div class="chart-empty">Belum ada riwayat belanja. Pesanan Anda akan otomatis diringkas di grafik ini.</div>`
            : `<div class="stock-bars-list">
                ${topSuppliers
                  .map(
                    (sup) => `
                    <div class="stock-bar-item">
                      <div class="stock-bar-head">
                        <span class="truncate" style="font-weight:600;">${escapeHtml(sup.name)}</span>
                        <span class="tabular-nums" style="font-size:12px;color:var(--color-on-surface-variant);white-space:nowrap;">
                          <strong style="color:var(--color-primary);">${formatRupiah(sup.total)}</strong> · ${sup.count} order
                        </span>
                      </div>
                      <div class="stock-bar-track">
                        <span class="stock-bar-avail" style="width:${Math.max(8, (sup.total / maxSup) * 100).toFixed(1)}%;background:#185136;"></span>
                      </div>
                    </div>
                  `
                  )
                  .join('')}
              </div>`
        }
      </section>

      <section class="card chart-card">
        <div class="chart-card-head">
          <div>
            <h2>Status Plafon Tempo 14 Hari</h2>
            <p class="chart-subtitle">Pemakaian kredit B2B dan sisa limit yang tersedia</p>
          </div>
          <span class="status-tag ${!ts.tempoEnabled ? 'tag-neutral' : ts.isOverdue ? 'tag-error' : 'tag-primary'}">
            ${!ts.tempoEnabled ? 'Belum Aktif' : ts.isOverdue ? `Jatuh Tempo (${ts.overdueCount})` : 'Aktif'}
          </span>
        </div>
        ${
          !ts.tempoEnabled
            ? `<div class="chart-empty">Fasilitas Tempo 14 Hari belum diaktifkan. Hubungi Admin setelah verifikasi usaha untuk pengajuan limit kredit B2B.</div>`
            : `<div style="display:flex;flex-direction:column;gap:12px;">
                <div class="chart-summary-strip">
                  <div class="chart-stat-pill">
                    <span class="chart-stat-dot" style="background:${usedPct >= 85 || ts.isOverdue ? '#B63E2E' : '#C96F1A'};"></span>
                    <div>
                      <span class="chart-stat-label">Tagihan Berjalan (${usedPct}%)</span>
                      <strong class="tabular-nums">${formatRupiah(usedTempo)}</strong>
                    </div>
                  </div>
                  <div class="chart-stat-pill">
                    <span class="chart-stat-dot" style="background:#185136;"></span>
                    <div>
                      <span class="chart-stat-label">Sisa Plafon</span>
                      <strong class="tabular-nums" style="color:var(--color-primary);">${formatRupiah(remainingTempo)}</strong>
                    </div>
                  </div>
                </div>
                <div class="stock-bar-item">
                  <div class="stock-bar-head">
                    <span style="font-size:12px;color:var(--color-on-surface-variant);">Total Plafon Disetujui</span>
                    <strong class="tabular-nums" style="font-size:13px;">${formatRupiah(tempoLimit)}</strong>
                  </div>
                  <div class="stock-bar-track" style="height:12px;">
                    <span class="stock-bar-avail" style="width:${Math.max(usedTempo > 0 ? 4 : 0, usedPct)}%;background:${ts.isOverdue || usedPct >= 85 ? '#B63E2E' : '#C96F1A'};" title="Terpakai ${usedPct}%"></span>
                  </div>
                </div>
              </div>`
        }
      </section>
    </div>
  `;
}

function renderBuyerOrders() {
  const { orders, buyerProfile } = store.appState;
  const myOrders = orders.filter((o) => o.buyerId === buyerProfile.id);

  const tab = store.buyerOrderTab;
  const q = buyerOrderSearch.trim().toLowerCase();
  const filtered = myOrders.filter((o) => {
    const matchTab =
      tab === 'aktif'
        ? ['baru', 'menunggu', 'dikonfirmasi', 'dikemas', 'dikirim'].includes(o.status)
        : tab === 'selesai'
        ? o.status === 'selesai'
        : ['dibatalkan', 'komplain'].includes(o.status);
    const matchQ =
      !q ||
      o.id.toLowerCase().includes(q) ||
      (o.farmerName || '').toLowerCase().includes(q) ||
      (o.items || []).some((it) => String(it.productName || it.name || '').toLowerCase().includes(q));
    return matchTab && matchQ;
  });

  return `
    <div class="page-header">
      <div>
        <h1>Pesanan Saya</h1>
        <p class="page-subtitle">Pantau status pengiriman, pelunasan, invoice B2B, ulasan, dan resolusi komplain</p>
      </div>
    </div>

    ${renderBuyerOrderAnalytics(myOrders, buyerProfile)}

    <div class="filter-bar">
      <div class="segmented">
        <button type="button" data-buyer-order-tab="aktif" class="${tab === 'aktif' ? 'active' : ''}">Aktif</button>
        <button type="button" data-buyer-order-tab="selesai" class="${tab === 'selesai' ? 'active' : ''}">Selesai</button>
        <button type="button" data-buyer-order-tab="masalah" class="${tab === 'masalah' ? 'active' : ''}">Batal / Komplain</button>
      </div>
      <input id="buyer-order-search" type="search" class="input" placeholder="Cari ID order, kebun, komoditas..." value="${escapeHtml(buyerOrderSearch)}" style="max-width:300px;" />
    </div>

    ${
      filtered.length === 0
        ? `<div class="card" style="text-align:center;padding:40px;">
            <p style="margin:0;color:var(--color-on-surface-variant);">Belum ada pesanan pada tab ini.</p>
          </div>`
        : `<div style="display:flex;flex-direction:column;gap:14px;">
            ${filtered.map(renderBuyerOrderCard).join('')}
          </div>`
    }
  `;
}

function renderBuyerOrderCard(ord) {
  const st = ORDER_STATUS_INFO[ord.status] || ORDER_STATUS_INFO.baru;
  const pay = getPaymentStatusInfo(ord);
  const farmerBlocked = store.appState?.farmerModeration?.[ord.farmerId]?.status === 'diblokir';

  return `
    <article class="card" style="display:flex;flex-direction:column;gap:14px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:10px;">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="font-mono" style="font-weight:700;">${escapeHtml(ord.id)}</span>
            <span class="status-tag ${st.tagClass}">${escapeHtml(st.label)}</span>
            <span class="status-tag ${pay.tagClass}">${escapeHtml(pay.methodLabel)} · ${escapeHtml(pay.statusLabel)}</span>
            ${farmerBlocked ? `<span class="status-tag tag-error">${iconSvg('ban', 12)} Pemasok Diblokir (Blacklist)</span>` : ''}
          </div>
          <div class="meta-line" style="margin-top:4px;">
            <span>${escapeHtml(ord.farmerName)}</span>
            <span>·</span>
            <span>${ord.fulfillmentMethod === 'pickup' ? 'Ambil Sendiri' : 'Pengiriman'}</span>
            <span>·</span>
            <span class="tabular-nums">${formatShortDate(ord.deliveryDate)} (${escapeHtml(ord.timeSlot)})</span>
            <span>·</span>
            <span class="tabular-nums">±${ord.estimatedWeightKg || 0} kg</span>
          </div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:18px;font-weight:700;" class="tabular-nums">${formatRupiah(ord.total)}</div>
          <div style="font-size:12px;color:var(--color-on-surface-variant);" class="tabular-nums">
            Subtotal ${formatRupiah(ord.subtotal)} · Ongkir ${ord.shippingFee === 0 ? 'Gratis' : formatRupiah(ord.shippingFee)}
          </div>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:8px;">
        ${ord.items
          .map(
            (it) => `
              <div style="display:flex;justify-content:space-between;align-items:center;font-size:14px;">
                <div style="display:flex;align-items:center;gap:10px;">
                  <img src="${safeImageSrc(it.photo)}" alt="${escapeHtml(it.productName)}" style="width:40px;height:40px;border-radius:6px;object-fit:cover;" />
                  <span>${escapeHtml(it.productName)} <span style="color:var(--color-on-surface-variant);">(${escapeHtml(it.grade)})</span></span>
                </div>
                <span class="tabular-nums">${it.qty} ${escapeHtml(it.unit)} × ${formatRupiah(it.unitPrice)}</span>
              </div>
            `
          )
          .join('')}
      </div>

      ${ord.trackingNote ? `<div class="card-subtle" style="font-size:13px;"><strong>Info Pengiriman:</strong> ${escapeHtml(ord.trackingNote)}</div>` : ''}
      ${
        ord.paymentProofUrl
          ? `<div class="card-subtle" style="display:flex;align-items:center;gap:10px;font-size:12px;">
              <img src="${safeImageSrc(ord.paymentProofUrl)}" alt="Bukti transfer" style="width:44px;height:44px;border-radius:6px;object-fit:cover;" />
              <div>
                <strong>Bukti Transfer Terunggah</strong>${ord.paymentProofUploadedAt ? ` · ${formatDateTime(ord.paymentProofUploadedAt)}` : ''}<br/>
                <span>${escapeHtml(ord.paymentProofNote || 'Menunggu konfirmasi pelunasan dari petani')}</span>
              </div>
            </div>`
          : ''
      }
      ${
        ord.deliveryProofUrl
          ? `<div class="card-subtle" style="display:flex;align-items:center;gap:10px;font-size:12px;">
              <img src="${safeImageSrc(ord.deliveryProofUrl)}" alt="Bukti serah terima" style="width:44px;height:44px;border-radius:6px;object-fit:cover;" />
              <div>
                <strong>Bukti Serah Terima: Diterima oleh ${escapeHtml(ord.receivedByName || '-')}</strong><br/>
                <span>${escapeHtml(ord.deliveryProofNote || 'Pesanan telah diserahkan')}</span>
              </div>
            </div>`
          : ''
      }
      ${ord.rejectionReason ? `<div class="banner-error"><span><strong>Alasan Pembatalan:</strong> ${escapeHtml(ord.rejectionReason)}</span></div>` : ''}
      ${
        ord.complaint
          ? `<div class="card-subtle" style="font-size:13px;">
              <strong>Komplain (${escapeHtml(ord.complaint.category)}):</strong> ${escapeHtml(ord.complaint.description)}
              ${ord.complaint.farmerResponseNote ? `<div style="margin-top:6px;color:var(--color-primary);"><strong>Resolusi Petani:</strong> ${escapeHtml(ord.complaint.farmerResponseNote)}</div>` : ''}
              ${ord.complaint.adminDecision ? `<div style="margin-top:6px;color:var(--color-primary);"><strong>Putusan Admin (${escapeHtml(ord.complaint.adminDecision)}):</strong> ${escapeHtml(ord.complaint.adminNote || '-')}</div>` : ''}
            </div>`
          : ''
      }

      <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;">
        <button type="button" class="btn btn-secondary btn-sm" data-buyer-print-invoice="${escapeHtml(ord.id)}">Cetak Invoice</button>
        ${
          ord.paymentMethod === 'transfer' && pay.paymentStatus !== 'lunas' && ord.status !== 'dibatalkan'
            ? `<button type="button" class="btn btn-subtle btn-sm" data-open-payment-proof="${escapeHtml(ord.id)}">${ord.paymentProofUrl ? 'Perbarui Bukti Transfer' : 'Unggah Bukti Transfer'}</button>`
            : ''
        }
        ${
          (() => {
            const waOrder = buildWhatsAppUrl(
              ord.farmerPhone,
              `Halo ${ord.farmerName}, saya ingin koordinasi mengenai pesanan ${ord.id} di ArvaFrontier.`
            );
            return waOrder
              ? `<a href="${escapeHtml(waOrder)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">
                   ${iconSvg('message', 14)} WhatsApp Petani
                 </a>`
              : '';
          })()
        }
        ${
          ord.status === 'selesai' && !ord.review
            ? `<button type="button" class="btn btn-subtle btn-sm" data-open-review="${escapeHtml(ord.id)}">★ Beri Ulasan</button>`
            : ''
        }
        ${
          ['dikirim', 'selesai'].includes(ord.status) && !ord.complaint
            ? `<button type="button" class="btn btn-danger btn-sm" data-open-complaint="${escapeHtml(ord.id)}">Ajukan Komplain</button>`
            : ''
        }
        ${
          !farmerBlocked
            ? `<button type="button" class="btn btn-primary btn-sm" data-open-reorder="${escapeHtml(ord.id)}">Pesan Ulang</button>`
            : ''
        }
      </div>
    </article>
  `;
}

function renderFavorites() {
  const { partnerFarmers, favoriteFarmerIds, products } = store.appState;
  const favFarmers = partnerFarmers.filter((f) => favoriteFarmerIds.includes(f.id));

  return `
    <div class="page-header">
      <div>
        <h1>Pemasok Favorit & Pesanan Rutin</h1>
        <p class="page-subtitle">Akses cepat petani langganan dan jadwal pengadaan berulang dapur usaha</p>
      </div>
    </div>

    <section style="display:flex;flex-direction:column;gap:12px;">
      <h2 style="margin:0;font-size:18px;">Kebun Favorit (${favFarmers.length})</h2>
      ${
        favFarmers.length === 0
          ? `<div class="card"><p style="margin:0;color:var(--color-on-surface-variant);">Belum ada pemasok favorit. Simpan petani dari halaman Katalog.</p></div>`
          : `<div class="grid-3">
              ${favFarmers
                .map(
                  (f) => `
                    <div class="card" style="display:flex;flex-direction:column;gap:10px;">
                      <div style="display:flex;justify-content:space-between;align-items:center;">
                        <strong>${escapeHtml(f.name)}</strong>
                        <button type="button" class="btn btn-sm btn-subtle" data-toggle-fav="${escapeHtml(f.id)}">Hapus Favorit</button>
                      </div>
                      <div class="meta-line tabular-nums">
                        <span>${escapeHtml(f.location)}</span>
                        <span>·</span>
                        <span>★ ${f.rating.toFixed(1)} (${f.reviewCount})</span>
                      </div>
                      <div style="font-size:13px;color:var(--color-on-surface-variant);">${escapeHtml(f.mainCommodities)}</div>
                      ${
                        (() => {
                          const waFav = buildWhatsAppUrl(
                            f.phone,
                            `Halo ${f.name}, saya ingin konsultasi pasokan B2B melalui ArvaFrontier.`
                          );
                          return waFav
                            ? `<a href="${escapeHtml(waFav)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">
                                 ${iconSvg('message', 14)} WhatsApp Pemasok
                               </a>`
                            : '';
                        })()
                      }
                    </div>
                  `
                )
                .join('')}
            </div>`
      }
    </section>

    <section style="display:flex;flex-direction:column;gap:12px;">
      <h2 style="margin:0;font-size:18px;">Rekomendasi Pengadaan Rutin</h2>
      <div class="grid-2">
        ${ROUTINE_SUPPLIES.map((r) => {
          const prod = products.find((p) => p.id === r.productId);
          return `
            <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
              <div>
                <div style="font-weight:700;">${escapeHtml(r.title)}</div>
                <div style="font-size:13px;color:var(--color-on-surface-variant);">${escapeHtml(r.scheduleHint)}</div>
              </div>
              <button type="button" class="btn btn-primary btn-sm" data-routine-add="${escapeHtml(r.productId)}" data-qty="${r.suggestedQty}" ${!prod || prod.stock <= 0 ? 'disabled' : ''}>
                + Keranjang
              </button>
            </div>
          `;
        }).join('')}
      </div>
    </section>
  `;
}

function renderBuyerAccountPage() {
  const { buyerProfile } = store.appState;
  return `
    <div class="page-header">
      <div>
        <h1>Akun Usaha &amp; Alamat Pengiriman</h1>
        <p class="page-subtitle">Pantau status verifikasi, plafon Tempo 14 Hari, dan kelola alamat pengiriman bisnis</p>
      </div>
    </div>
    ${renderBuyerAccountPanel(buyerProfile)}
  `;
}

function renderBuyerAccountPanel(bp) {
  const addrItems = bp.addressItems || bp.addresses.map((a, idx) => ({ id: idx + 1, text: a, isDefault: idx === bp.selectedAddressIndex }));
  const verBadge = getVerificationBadgeInfo(bp.verificationStatus);
  const ts = bp.tempoSummary || {};
  return `
    <div class="card" style="display:flex;flex-direction:column;gap:12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
        <div>
          <h2 style="margin:0;font-size:18px;">Transparansi Akun &amp; Plafon Tempo 14 Hari</h2>
          <p style="margin:4px 0 0;font-size:13px;color:var(--color-on-surface-variant);">
            ${escapeHtml(bp.verificationNote || 'Status akun & kontrak pembayaran B2B Anda dikelola oleh Admin platform.')}
          </p>
        </div>
        <span class="status-tag ${verBadge.tagClass}">${escapeHtml(verBadge.label)}</span>
      </div>
      <div class="kpi-grid" style="grid-template-columns:repeat(3, minmax(0, 1fr));">
        <div class="card-subtle">
          <span style="font-size:12px;color:var(--color-on-surface-variant);">Status Tempo B2B</span>
          <div style="font-weight:700;margin-top:4px;">${ts.tempoEnabled ? (ts.isOverdue ? 'Terblokir (Jatuh Tempo)' : 'Aktif 14 Hari') : 'Belum Diaktifkan'}</div>
        </div>
        <div class="card-subtle">
          <span style="font-size:12px;color:var(--color-on-surface-variant);">Tagihan Berjalan / Plafon</span>
          <div style="font-weight:700;margin-top:4px;" class="tabular-nums">${formatRupiah(ts.usedAmount || 0)} / ${formatRupiah(ts.tempoLimit || 0)}</div>
        </div>
        <div class="card-subtle">
          <span style="font-size:12px;color:var(--color-on-surface-variant);">Sisa Limit Tersedia</span>
          <div style="font-weight:700;margin-top:4px;color:var(--color-primary);" class="tabular-nums">${formatRupiah(ts.remainingLimit || 0)}</div>
        </div>
      </div>
      ${
        ts.unpaidOrders?.length
          ? `<div style="display:flex;flex-direction:column;gap:6px;">
              <strong style="font-size:13px;">Tagihan Tempo Berjalan:</strong>
              ${ts.unpaidOrders
                .map(
                  (u) => `
                    <div class="card-subtle" style="display:flex;justify-content:space-between;align-items:center;font-size:13px;">
                      <span><strong class="font-mono">${escapeHtml(u.orderId)}</strong> · ${escapeHtml(u.farmerName)} (Jatuh tempo ${formatShortDate(u.dueDate)})</span>
                      <span class="status-tag ${u.isOverdue ? 'tag-error' : 'tag-outline'} tabular-nums">${formatRupiah(u.amount)} ${u.isOverdue ? '· TERLAMBAT' : ''}</span>
                    </div>
                  `
                )
                .join('')}
            </div>`
          : ''
      }
    </div>

    <div class="grid-2" style="align-items:start;">
      <form id="form-buyer-profile" class="card" style="display:flex;flex-direction:column;gap:14px;">
        <h2 style="margin:0;font-size:18px;">Profil Usaha Pembeli</h2>
        <div class="field">
          <label for="bp-name">Nama Usaha / Restoran / Hotel</label>
          <input id="bp-name" name="business_name" class="input" value="${escapeHtml(bp.businessName)}" required />
        </div>
        <div class="grid-2" style="gap:10px;">
          <div class="field">
            <label for="bp-type">Jenis Usaha</label>
            <input id="bp-type" name="business_type" class="input" value="${escapeHtml(bp.businessType)}" required />
          </div>
          <div class="field">
            <label for="bp-city">Kota</label>
            <input id="bp-city" name="city" class="input" value="${escapeHtml(bp.city)}" required />
          </div>
        </div>
        <div class="grid-2" style="gap:10px;">
          <div class="field">
            <label for="bp-hours">Jam Penerimaan Barang</label>
            <input id="bp-hours" name="receiving_hours" class="input" value="${escapeHtml(bp.receivingHours)}" required />
          </div>
          <div class="field">
            <label for="bp-phone">Telepon</label>
            <input id="bp-phone" name="phone" class="input" value="${escapeHtml(bp.phone)}" required />
          </div>
        </div>
        <button type="submit" class="btn btn-primary">Simpan Profil Usaha</button>
      </form>

      <div class="card" style="display:flex;flex-direction:column;gap:14px;">
        <h2 style="margin:0;font-size:18px;">Daftar Alamat Pengiriman</h2>
        <div style="display:flex;flex-direction:column;gap:10px;">
          ${addrItems
            .map(
              (a) => `
                <div class="card-subtle" style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
                  <div style="font-size:13px;">
                    ${a.isDefault ? '<strong style="color:var(--color-primary);">[Utama] </strong>' : ''}
                    ${escapeHtml(a.text)}
                  </div>
                  <div style="display:flex;gap:6px;">
                    ${!a.isDefault ? `<button type="button" class="btn btn-secondary btn-sm" data-set-addr="${a.id}">Jadikan Utama</button>` : ''}
                    ${addrItems.length > 1 ? `<button type="button" class="btn btn-danger btn-sm" data-del-addr="${a.id}">Hapus</button>` : ''}
                  </div>
                </div>
              `
            )
            .join('')}
        </div>
        <form id="form-add-buyer-address" style="display:flex;gap:8px;">
          <input name="address" class="input" placeholder="Tambah alamat cabang / gudang baru..." required style="flex:1;" />
          <button type="submit" class="btn btn-primary">Tambah</button>
        </form>
      </div>
    </div>
  `;
}

export function bindBuyerEvents(rerender) {
  document.querySelectorAll('[data-go-buyer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.buyerPage = btn.dataset.goBuyer;
      rerender();
    });
  });

  document.querySelectorAll('[data-go-buyer-account]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.buyerPage = 'account';
      rerender();
    });
  });

  document.querySelectorAll('[data-cat-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.buyerCatalogFilters.category = btn.dataset.catFilter;
      rerender();
    });
  });

  const searchInput = document.getElementById('catalog-search');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      store.buyerCatalogFilters.search = e.target.value;
      rerender();
    });
  }

  const gradeSelect = document.getElementById('catalog-grade');
  if (gradeSelect) {
    gradeSelect.addEventListener('change', (e) => {
      store.buyerCatalogFilters.grade = e.target.value;
      rerender();
    });
  }

  const priceSelect = document.getElementById('catalog-price');
  if (priceSelect) {
    priceSelect.addEventListener('change', (e) => {
      store.buyerCatalogFilters.priceRange = e.target.value;
      rerender();
    });
  }

  const sortSelect = document.getElementById('catalog-sort');
  if (sortSelect) {
    sortSelect.addEventListener('change', (e) => {
      store.buyerCatalogFilters.sort = e.target.value;
      rerender();
    });
  }

  ['btn-reset-catalog', 'btn-reset-catalog-empty'].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) {
      btn.addEventListener('click', () => {
        store.buyerCatalogFilters = { search: '', category: 'Semua', grade: 'Semua', priceRange: 'Semua', sort: 'rating' };
        rerender();
      });
    }
  });

  document.querySelectorAll('[data-open-product]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.selectedProductId = btn.dataset.openProduct;
      store.buyerPage = 'product-detail';
      rerender();
    });
  });

  document.querySelectorAll('[data-quick-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.quickAdd;
      const prod = store.appState.products.find((p) => p.id === id);
      if (!prod) return;
      const ok = addLocalCartItem({ productId: id, qty: Math.min(prod.stock, prod.moq) });
      if (ok) showToast(`${prod.name} ditambahkan ke keranjang.`);
    });
  });

  document.querySelectorAll('[data-toggle-fav]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await mutateState(`/api/favorites/${btn.dataset.toggleFav}/toggle`, { method: 'POST' }, 'Daftar pemasok favorit diperbarui.');
    });
  });

  document.querySelectorAll('[data-routine-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ok = addLocalCartItem({
        productId: btn.dataset.routineAdd,
        qty: Number(btn.dataset.qty) || 10,
        deliveryDate: getOffsetDateIso(1),
      });
      if (ok) showToast('Pesanan rutin ditambahkan ke keranjang.');
    });
  });

  const detailAddBtn = document.getElementById('btn-detail-add-cart');
  if (detailAddBtn) {
    detailAddBtn.addEventListener('click', () => {
      const qty = Number(document.getElementById('detail-qty')?.value || 1);
      const ok = addLocalCartItem({ productId: detailAddBtn.dataset.id, qty });
      if (ok) showToast('Komoditas ditambahkan ke keranjang.');
    });
  }

  const detailQuickBtn = document.getElementById('btn-detail-quick-order');
  if (detailQuickBtn) {
    detailQuickBtn.addEventListener('click', () => {
      const qty = Number(document.getElementById('detail-qty')?.value || 1);
      openModal('quick-order', { productId: detailQuickBtn.dataset.id, qty });
    });
  }

  // Cart qty controls (dikelola lokal di browser)
  document.querySelectorAll('[data-cart-inc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = Math.min(Number(btn.dataset.max), Number(btn.dataset.qty) + 1);
      updateLocalCartQty(btn.dataset.cartInc, next);
    });
  });
  document.querySelectorAll('[data-cart-dec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const moq = Number(btn.dataset.moq) || 1;
      const next = Math.max(moq, Number(btn.dataset.qty) - 1);
      updateLocalCartQty(btn.dataset.cartDec, next);
    });
  });
  document.querySelectorAll('[data-cart-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      removeLocalCartItem(btn.dataset.cartDel);
    });
  });

  const cleanCartBtn = document.getElementById('btn-clean-unavailable-cart');
  if (cleanCartBtn) {
    cleanCartBtn.addEventListener('click', () => {
      clearUnavailableLocalCartItems();
    });
  }

  // Live shipping recalculation in Cart (including estimated weight)
  document.querySelectorAll('.cart-plan-select').forEach((sel) => {
    sel.addEventListener('change', () => {
      let totalSub = 0;
      let totalShip = 0;
      document.querySelectorAll('.cart-plan-select').forEach((s) => {
        const sub = Number(s.dataset.sub) || 0;
        const dist = Number(s.dataset.dist) || 18;
        const weight = Number(s.dataset.weight) || 0;
        totalSub += sub;
        totalShip += calculateShippingFee(sub, dist, s.value, weight);
      });
      const shipEl = document.getElementById('checkout-shipping-label');
      const totalEl = document.getElementById('checkout-total-label');
      if (shipEl) shipEl.textContent = totalShip === 0 ? 'Gratis' : formatRupiah(totalShip);
      if (totalEl) totalEl.textContent = formatRupiah(totalSub + totalShip);
    });
  });

  const checkoutForm = document.getElementById('form-checkout-cart');
  if (checkoutForm) {
    checkoutForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(checkoutForm);
      const plans = {};
      document.querySelectorAll('[data-farmer-group]').forEach((el) => {
        const fid = el.dataset.farmerGroup;
        plans[fid] = {
          fulfillment_method: String(fd.get(`fulfillment_${fid}`) || 'delivery'),
          delivery_date: String(fd.get(`date_${fid}`) || getOffsetDateIso(1)),
          time_slot: String(fd.get(`slot_${fid}`) || '06:00 - 09:00'),
          notes: String(fd.get(`notes_${fid}`) || ''),
        };
      });
      const checkoutItems = (store.appState.cart || [])
        .filter((ci) => ci.isAvailable !== false)
        .map((ci) => ({
          listing_id: ci.productId,
          qty: Number(ci.qty),
          delivery_date: ci.deliveryDate || getOffsetDateIso(1),
          time_slot: ci.timeSlot || '06:00 - 09:00',
          notes: ci.notes || '',
        }));
      if (checkoutItems.length === 0) {
        showToast('Tidak ada item tersedia untuk di-checkout.', 'error');
        return;
      }
      await mutateState('/api/orders/checkout', {
        method: 'POST',
        body: JSON.stringify({
          items: checkoutItems,
          address: String(fd.get('address') || ''),
          payment_method: String(fd.get('payment_method') || 'transfer'),
          per_farmer_plans: plans,
        }),
      }, 'Pesanan berhasil dikirim ke petani.');
      clearLocalCart();
      store.buyerPage = 'orders';
      store.buyerOrderTab = 'aktif';
      rerender();
    });
  }

  document.querySelectorAll('[data-buyer-order-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.buyerOrderTab = btn.dataset.buyerOrderTab;
      rerender();
    });
  });

  const buyerOrderSearchEl = document.getElementById('buyer-order-search');
  if (buyerOrderSearchEl) {
    buyerOrderSearchEl.addEventListener('input', (e) => {
      const pos = e.target.selectionStart || e.target.value.length;
      buyerOrderSearch = e.target.value;
      rerender();
      const el = document.getElementById('buyer-order-search');
      if (el) {
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  }

  document.querySelectorAll('[data-buyer-print-invoice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ord = (store.appState?.orders || []).find((o) => o.id === btn.dataset.buyerPrintInvoice);
      const ok = printOrderInvoice(ord);
      if (!ok) showToast('Izinkan jendela popup browser untuk mencetak invoice.', 'error');
    });
  });

  document.querySelectorAll('[data-open-payment-proof]').forEach((btn) => {
    btn.addEventListener('click', () => openModal('payment-proof', btn.dataset.openPaymentProof));
  });
  document.querySelectorAll('[data-open-review]').forEach((btn) => {
    btn.addEventListener('click', () => openModal('buyer-review', btn.dataset.openReview));
  });
  document.querySelectorAll('[data-open-complaint]').forEach((btn) => {
    btn.addEventListener('click', () => openModal('buyer-complaint', btn.dataset.openComplaint));
  });
  document.querySelectorAll('[data-open-reorder]').forEach((btn) => {
    btn.addEventListener('click', () => openModal('buyer-reorder', btn.dataset.openReorder));
  });

  const bpForm = document.getElementById('form-buyer-profile');
  if (bpForm) {
    bpForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(bpForm);
      await mutateState('/api/profile/buyer', {
        method: 'PUT',
        body: JSON.stringify({
          business_name: String(fd.get('business_name') || ''),
          business_type: String(fd.get('business_type') || ''),
          city: String(fd.get('city') || ''),
          receiving_hours: String(fd.get('receiving_hours') || ''),
          phone: String(fd.get('phone') || ''),
        }),
      }, 'Profil usaha pembeli diperbarui.');
    });
  }

  const addrForm = document.getElementById('form-add-buyer-address');
  if (addrForm) {
    addrForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(addrForm);
      await mutateState('/api/profile/buyer/addresses', {
        method: 'POST',
        body: JSON.stringify({ address: String(fd.get('address') || ''), make_default: false }),
      }, 'Alamat baru ditambahkan.');
    });
  }

  document.querySelectorAll('[data-set-addr]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await mutateState(`/api/profile/buyer/addresses/${btn.dataset.setAddr}/default`, { method: 'PUT' }, 'Alamat utama diperbarui.');
    });
  });

  document.querySelectorAll('[data-del-addr]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await mutateState(`/api/profile/buyer/addresses/${btn.dataset.delAddr}`, { method: 'DELETE' }, 'Alamat dihapus.');
    });
  });
}
