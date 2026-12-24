import { mutateState, openDrawer, openModal, store } from '../state.js';
import { escapeHtml, formatDateTime, formatRupiah, formatShortDate, getGradeTagClass, getVerificationBadgeInfo, iconSvg, ORDER_STATUS_INFO, safeImageSrc } from '../utils.js';

let disputeFilter = 'aktif';
let disputeSearch = '';
let productAuditFilter = 'semua';
let partnerFilter = 'semua';
let auditSubTab = 'logs';

function renderAdminPlatformCharts(partnerRecords = [], orders = []) {
  const buckets = [
    {
      label: 'Diproses',
      color: '#25855A',
      list: orders.filter((o) => ['baru', 'menunggu', 'dikonfirmasi', 'dikemas', 'dikirim'].includes(o.status)),
    },
    {
      label: 'Selesai',
      color: '#174A31',
      list: orders.filter((o) => o.status === 'selesai'),
    },
    {
      label: 'Komplain',
      color: '#C96F1A',
      list: orders.filter((o) => o.status === 'komplain'),
    },
    {
      label: 'Batal',
      color: '#B63E2E',
      list: orders.filter((o) => o.status === 'dibatalkan'),
    },
  ].map((b) => ({
    ...b,
    count: b.list.length,
    gmv: b.list.reduce((s, o) => s + Number(o.total || 0), 0),
  }));

  const maxGmv = Math.max(...buckets.map((b) => b.gmv), 1);
  const svgW = 420;
  const svgH = 160;
  const padL = 16;
  const padR = 16;
  const padT = 22;
  const padB = 34;
  const chartH = svgH - padT - padB;
  const colW = (svgW - padL - padR) / buckets.length;

  const gmvBarsSvg = buckets
    .map((b, idx) => {
      const cx = padL + idx * colW + colW / 2;
      const barH = b.gmv > 0 ? Math.max(8, (b.gmv / maxGmv) * chartH) : 4;
      const compactVal =
        b.gmv >= 1000000
          ? `Rp ${(b.gmv / 1000000).toFixed(1).replace(/\.0$/, '')} jt`
          : b.gmv >= 1000
          ? `Rp ${Math.round(b.gmv / 1000)} rb`
          : 'Rp 0';
      return `
        <g>
          <rect x="${(cx - 22).toFixed(1)}" y="${(padT + chartH - barH).toFixed(1)}" width="44" height="${barH.toFixed(1)}" rx="8" fill="${b.color}" opacity="${b.gmv > 0 ? '0.92' : '0.18'}">
            <title>${escapeHtml(b.label)}: ${b.count} pesanan (${formatRupiah(b.gmv)})</title>
          </rect>
          <text x="${cx.toFixed(1)}" y="${(padT + chartH - barH - 6).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#132219">${escapeHtml(compactVal)}</text>
          <text x="${cx.toFixed(1)}" y="${svgH - 16}" text-anchor="middle" font-size="11" font-weight="600" fill="#44554A">${escapeHtml(b.label)}</text>
          <text x="${cx.toFixed(1)}" y="${svgH - 3}" text-anchor="middle" font-size="10" fill="#56685C">(${b.count})</text>
        </g>
      `;
    })
    .join('');

  const totalPartners = partnerRecords.length;
  const verBuckets = [
    { label: 'Terverifikasi', color: '#185136', count: partnerRecords.filter((p) => p.verificationStatus === 'verified').length },
    { label: 'Menunggu Verifikasi', color: '#C96F1A', count: partnerRecords.filter((p) => p.verificationStatus === 'pending').length },
    { label: 'Ditolak', color: '#B63E2E', count: partnerRecords.filter((p) => p.verificationStatus === 'rejected').length },
  ];
  const farmerCount = partnerRecords.filter((p) => p.roleType === 'petani').length;
  const buyerCount = partnerRecords.filter((p) => p.roleType === 'buyer').length;

  const r = 52;
  const circ = 2 * Math.PI * r;
  let offset = 0;
  const donutSvg =
    totalPartners === 0
      ? `<circle cx="72" cy="72" r="${r}" fill="none" stroke="rgba(24,81,54,0.12)" stroke-width="18" />`
      : verBuckets
          .filter((b) => b.count > 0)
          .map((b) => {
            const frac = b.count / totalPartners;
            const segLen = Math.max(4, frac * circ - 2);
            const s = `
              <circle cx="72" cy="72" r="${r}" fill="none" stroke="${b.color}" stroke-width="18" stroke-linecap="round"
                stroke-dasharray="${segLen.toFixed(2)} ${(circ - segLen).toFixed(2)}"
                stroke-dashoffset="${(-offset).toFixed(2)}"
                transform="rotate(-90 72 72)">
                <title>${escapeHtml(b.label)}: ${b.count} akun (${Math.round(frac * 100)}%)</title>
              </circle>
            `;
            offset += frac * circ;
            return s;
          })
          .join('');

  return `
    <div class="farmer-charts-grid">
      <section class="card chart-card">
        <div class="chart-card-head">
          <div>
            <h2>Diagram GMV &amp; Status Pesanan Platform</h2>
            <p class="chart-subtitle">Perbandingan nilai transaksi dan jumlah pesanan berdasarkan status</p>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-go-admin="disputes">Sengketa</button>
        </div>
        <div class="chart-svg-wrap">
          <svg viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="Diagram nilai GMV berdasarkan status pesanan platform" class="chart-svg">
            <line x1="${padL}" y1="${padT + chartH}" x2="${svgW - padR}" y2="${padT + chartH}" stroke="rgba(24,81,54,0.20)" />
            ${gmvBarsSvg}
          </svg>
        </div>
      </section>

      <section class="card chart-card">
        <div class="chart-card-head">
          <div>
            <h2>Status Verifikasi &amp; Komposisi Mitra</h2>
            <p class="chart-subtitle">Sebaran persetujuan mitra kebun petani dan pembeli B2B</p>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-go-admin="partners">Verifikasi</button>
        </div>
        <div class="donut-layout">
          <div class="donut-visual">
            <svg viewBox="0 0 144 144" width="138" height="138" role="img" aria-label="Diagram donat status verifikasi mitra">
              <circle cx="72" cy="72" r="${r}" fill="none" stroke="rgba(24,81,54,0.08)" stroke-width="18" />
              ${donutSvg}
              <text x="72" y="69" text-anchor="middle" font-size="22" font-weight="700" fill="#132219" class="tabular-nums">${totalPartners}</text>
              <text x="72" y="86" text-anchor="middle" font-size="10.5" font-weight="600" fill="#44554A">Mitra</text>
            </svg>
          </div>
          <div class="donut-legend">
            ${verBuckets
              .map((b) => {
                const pct = totalPartners > 0 ? Math.round((b.count / totalPartners) * 100) : 0;
                return `
                  <div class="donut-legend-row">
                    <span class="donut-legend-label">
                      <span class="chart-stat-dot" style="background:${b.color};"></span>
                      <span>${escapeHtml(b.label)}</span>
                    </span>
                    <strong class="tabular-nums">${b.count} <span class="donut-pct">(${pct}%)</span></strong>
                  </div>
                `;
              })
              .join('')}
            <div class="donut-total-foot">
              <span>Komposisi Peran</span>
              <strong class="tabular-nums">${farmerCount} Petani · ${buyerCount} Buyer</strong>
            </div>
          </div>
        </div>
      </section>
    </div>
  `;
}

export function renderAdminPage() {
  const page = store.adminPage || 'overview';
  if (page === 'farmers') return renderAdminFarmers();
  if (page === 'disputes') return renderAdminDisputes();
  if (page === 'products') return renderAdminProducts();
  if (page === 'partners') return renderAdminPartners();
  if (page === 'audit') return renderAdminAudit();
  return renderAdminOverview();
}

function renderAdminOverview() {
  const {
    partnerRecords = [],
    orders = [],
    products = [],
    freshnessMap = {},
    adminAuditLogs = [],
    notificationDeliveries = [],
  } = store.appState;

  const pendingPartners = partnerRecords.filter((p) => p.verificationStatus === 'pending');
  const blockedFarmers = partnerRecords.filter((p) => p.roleType === 'petani' && p.accountStatus === 'diblokir');
  const activeDisputes = orders.filter((o) => o.status === 'komplain');
  const criticalProducts = products.filter((p) => freshnessMap[p.id]?.status === 'kritis');
  const takenDownProducts = products.filter((p) => p.moderationStatus === 'taken_down');
  const totalGmv = orders
    .filter((o) => o.status !== 'dibatalkan')
    .reduce((acc, o) => acc + Number(o.total || 0), 0);

  return `
    <div class="page-header">
      <div>
        <h1>Ringkasan Pengawasan Platform</h1>
        <p class="page-subtitle">Pantau reputasi kebun, mediasi sengketa, audit mutu panen, verifikasi mitra, &amp; catatan keamanan</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-secondary btn-sm" data-go-admin="partners">
          Verifikasi Mitra (${pendingPartners.length})
        </button>
        <button type="button" class="btn btn-primary btn-sm" data-go-admin="disputes">
          Mediasi Sengketa (${activeDisputes.length})
        </button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-label">Mitra Terdaftar</span>
        <span class="kpi-value tabular-nums">${partnerRecords.length} Akun</span>
        <span style="font-size:12px;color:var(--color-warning);">${pendingPartners.length} menunggu verifikasi</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Total Transaksi Platform</span>
        <span class="kpi-value tabular-nums">${formatRupiah(totalGmv)}</span>
        <span style="font-size:12px;color:var(--color-on-surface-variant);">${orders.length} pesanan tercatat</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Sengketa &amp; Kebun Diblokir</span>
        <span class="kpi-value tabular-nums">${activeDisputes.length} / ${blockedFarmers.length}</span>
        <span style="font-size:12px;color:var(--color-error);">Komplain aktif / kebun diblokir</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Audit Mutu &amp; Log Admin</span>
        <span class="kpi-value tabular-nums">${criticalProducts.length} / ${adminAuditLogs.length}</span>
        <span style="font-size:12px;color:var(--color-on-surface-variant);">Produk kritis / ${takenDownProducts.length} takedown</span>
      </div>
    </div>

    ${renderAdminPlatformCharts(partnerRecords, orders)}

    <div class="grid-2">
      <section class="card" style="display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h2 style="margin:0;font-size:16px;">Antrean Verifikasi Mitra Baru</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-go-admin="partners">Kelola Semua</button>
        </div>
        ${
          pendingPartners.length === 0
            ? `<p style="margin:0;font-size:14px;color:var(--color-on-surface-variant);">Semua mitra yang mendaftar sudah diverifikasi.</p>`
            : pendingPartners
                .slice(0, 4)
                .map(
                  (p) => `
                    <div class="card-subtle" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                      <div style="min-width:0;flex:1;">
                        <div style="font-weight:700;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                          <span>${escapeHtml(p.name)}</span>
                          <span class="status-tag tag-warning">${p.roleType === 'petani' ? 'Kebun Petani' : 'Buyer B2B'}</span>
                          ${
                            p.roleType === 'petani'
                              ? `<span class="status-tag ${p.hasCompleteVerificationData ? 'tag-primary' : 'tag-error'}">${p.hasCompleteVerificationData ? 'Berkas Lengkap' : 'Berkas Kurang'}</span>`
                              : ''
                          }
                        </div>
                        <div style="font-size:12px;color:var(--color-on-surface-variant);margin-top:3px;">
                          PJ: ${escapeHtml(p.ownerName || '-')} · ${escapeHtml(p.email)} · ${escapeHtml(p.location)}
                        </div>
                        ${
                          p.roleType === 'petani' && p.mainCommodities
                            ? `<div style="font-size:11.5px;color:var(--color-on-surface-variant);margin-top:2px;">Komoditas: ${escapeHtml(p.mainCommodities)}</div>`
                            : ''
                        }
                      </div>
                      <div style="display:flex;gap:6px;">
                        <button type="button" class="btn btn-primary btn-sm" data-open-admin-verify="${escapeHtml(p.companyId)}">Tinjau Data</button>
                      </div>
                    </div>
                  `
                )
                .join('')
        }
      </section>

      <section class="card" style="display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h2 style="margin:0;font-size:16px;">Aktivitas Audit Admin Terbaru</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-go-admin="audit">Lihat Log Lengkap</button>
        </div>
        ${
          adminAuditLogs.length === 0
            ? `<p style="margin:0;font-size:14px;color:var(--color-on-surface-variant);">Belum ada aksi sensitif Admin yang tercatat.</p>`
            : adminAuditLogs
                .slice(0, 4)
                .map(
                  (log) => `
                    <div class="card-subtle" style="display:flex;flex-direction:column;gap:4px;">
                      <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
                        <span class="status-tag tag-neutral font-mono">${escapeHtml(log.actionType)}</span>
                        <span style="font-size:12px;color:var(--color-on-surface-variant);">${formatDateTime(log.createdAt)}</span>
                      </div>
                      <div style="font-size:13px;font-weight:600;">${escapeHtml(log.summary)}</div>
                      <div style="font-size:12px;color:var(--color-on-surface-variant);">Oleh: ${escapeHtml(log.adminEmail)} · Target: ${escapeHtml(log.targetId)}</div>
                    </div>
                  `
                )
                .join('')
        }
        <div style="font-size:12px;color:var(--color-on-surface-variant);">
          Notifikasi terkirim: <strong>${notificationDeliveries.length}</strong> pesan (WhatsApp &amp; Email).
        </div>
      </section>
    </div>
  `;
}

function renderAdminFarmers() {
  const { partnerRecords = [] } = store.appState;
  const farmers = partnerRecords.filter((p) => p.roleType === 'petani');

  return `
    <div class="page-header">
      <div>
        <h1>Moderasi &amp; Blacklist Kebun Petani</h1>
        <p class="page-subtitle">Pantau skor komplain (batas 3/3), blokir kebun bermasalah, pulihkan akun, atau reset poin komplain secara teraudit</p>
      </div>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Kebun &amp; Pemilik</th>
            <th>Verifikasi</th>
            <th>Komplain Buruk</th>
            <th>Status Akun</th>
            <th>Katalog / Pesanan</th>
            <th>Aksi Admin</th>
          </tr>
        </thead>
        <tbody>
          ${farmers
            .map((f) => {
              const ver = getVerificationBadgeInfo(f.verificationStatus);
              const accTag =
                f.accountStatus === 'diblokir'
                  ? 'tag-error'
                  : f.accountStatus === 'peringatan'
                  ? 'tag-warning'
                  : 'tag-primary';
              return `
                <tr>
                  <td>
                    <div style="font-weight:700;">${escapeHtml(f.name)}</div>
                    <div style="font-size:12px;color:var(--color-on-surface-variant);">${escapeHtml(f.ownerName)} · ${escapeHtml(f.location)}</div>
                    ${f.banReason ? `<div style="font-size:12px;color:var(--color-error);margin-top:4px;">${escapeHtml(f.banReason)}</div>` : ''}
                  </td>
                  <td><span class="status-tag ${ver.tagClass}">${escapeHtml(ver.label)}</span></td>
                  <td class="tabular-nums"><strong>${f.badComplaintCount} / 3</strong></td>
                  <td><span class="status-tag ${accTag}">${escapeHtml(f.accountStatus.toUpperCase())}</span></td>
                  <td class="tabular-nums">${f.listingCount} produk · ${f.orderCount} order</td>
                  <td>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      ${
                        f.accountStatus === 'diblokir'
                          ? `<button type="button" class="btn btn-primary btn-sm" data-admin-unban="${escapeHtml(f.companyId)}">Buka Blokir</button>`
                          : `<button type="button" class="btn btn-danger btn-sm" data-open-admin-ban="${escapeHtml(f.companyId)}">Blokir Kebun</button>`
                      }
                      ${
                        f.badComplaintCount > 0
                          ? `<button type="button" class="btn btn-secondary btn-sm" data-admin-reset-comp="${escapeHtml(f.companyId)}">Reset Komplain</button>`
                          : ''
                      }
                    </div>
                  </td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderAdminDisputes() {
  const { orders = [] } = store.appState;
  const disputed = orders.filter((o) => Boolean(o.complaint));
  const q = disputeSearch.trim().toLowerCase();
  const filtered = disputed.filter((o) => {
    const matchTab = disputeFilter === 'aktif' ? o.status === 'komplain' : true;
    const matchQ =
      !q ||
      o.id.toLowerCase().includes(q) ||
      (o.buyerName || '').toLowerCase().includes(q) ||
      (o.farmerName || '').toLowerCase().includes(q) ||
      (o.complaint?.itemName || '').toLowerCase().includes(q) ||
      (o.complaint?.category || '').toLowerCase().includes(q);
    return matchTab && matchQ;
  });

  return `
    <div class="page-header">
      <div>
        <h1>Mediasi Sengketa Komplain &amp; Refund</h1>
        <p class="page-subtitle">Putuskan pengembalian dana, wajib kirim ulang, atau penolakan komplain sekaligus penyesuaian stok fisik</p>
      </div>
    </div>

    <div class="filter-bar">
      <div class="segmented">
        <button type="button" data-dispute-filter="aktif" class="${disputeFilter === 'aktif' ? 'active' : ''}">Komplain Aktif (${disputed.filter((o) => o.status === 'komplain').length})</button>
        <button type="button" data-dispute-filter="semua" class="${disputeFilter === 'semua' ? 'active' : ''}">Semua Sengketa (${disputed.length})</button>
      </div>
      <input id="admin-dispute-search" type="search" class="input" placeholder="Cari ID order, pembeli, kebun..." value="${escapeHtml(disputeSearch)}" style="max-width:300px;" />
    </div>

    ${
      filtered.length === 0
        ? `<div class="card" style="text-align:center;padding:36px;color:var(--color-on-surface-variant);">Tidak ada sengketa komplain pada filter ini.</div>`
        : `<div style="display:flex;flex-direction:column;gap:14px;">
            ${filtered
              .map((o) => {
                const c = o.complaint;
                const st = ORDER_STATUS_INFO[o.status] || { label: o.status, tagClass: 'tag-neutral' };
                return `
                  <article class="card" style="display:flex;flex-direction:column;gap:12px;">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:10px;">
                      <div>
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                          <span class="font-mono" style="font-weight:700;">${escapeHtml(o.id)}</span>
                          <span class="status-tag ${st.tagClass}">${escapeHtml(st.label)}</span>
                          ${c.adminDecision ? `<span class="status-tag tag-primary">Putusan: ${escapeHtml(c.adminDecision)}</span>` : ''}
                        </div>
                        <div style="font-size:13px;color:var(--color-on-surface-variant);margin-top:4px;">
                          Pembeli: <strong>${escapeHtml(o.buyerName)}</strong> ↔ Kebun: <strong>${escapeHtml(o.farmerName)}</strong> · Total ${formatRupiah(o.total)}
                        </div>
                      </div>
                      <div style="display:flex;gap:8px;">
                        <button type="button" class="btn btn-secondary btn-sm" data-admin-order-detail="${escapeHtml(o.id)}">Detail Order</button>
                        <button type="button" class="btn btn-primary btn-sm" data-open-admin-dispute="${escapeHtml(o.id)}">Putus Sengketa</button>
                      </div>
                    </div>

                    <div class="card-subtle" style="display:grid;grid-template-columns:1fr auto;gap:12px;align-items:center;">
                      <div style="display:flex;flex-direction:column;gap:4px;">
                        <div><strong>${escapeHtml(c.category)}</strong>: ${escapeHtml(c.itemName)} (${c.affectedQty} ${escapeHtml(c.unit)})</div>
                        <div style="font-size:13px;">"${escapeHtml(c.description)}"</div>
                        <div style="font-size:12px;color:var(--color-on-surface-variant);">
                          Permintaan Buyer: <strong>${c.resolution === 'refund' ? 'Refund Dana' : 'Kirim Pengganti'}</strong> ·
                          Tanggapan Petani: ${escapeHtml(c.farmerResponseNote || c.farmerResolutionStatus || 'Belum ditanggapi')}
                        </div>
                        ${c.adminNote ? `<div style="font-size:12px;color:var(--color-primary);">Catatan Admin: ${escapeHtml(c.adminNote)} ${c.stockAdjustmentType && c.stockAdjustmentType !== 'none' ? `(Stok: ${c.stockAdjustmentType} ${c.stockAdjustmentQty})` : ''}</div>` : ''}
                      </div>
                      ${c.photo ? `<img src="${safeImageSrc(c.photo)}" alt="Bukti komplain" style="width:72px;height:72px;border-radius:8px;object-fit:cover;" />` : ''}
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>`
    }
  `;
}

function renderAdminProducts() {
  const { products = [], freshnessMap = {}, gradeMap = {} } = store.appState;
  const filtered = products.filter((p) => {
    const f = freshnessMap[p.id];
    if (productAuditFilter === 'kritis') return f?.status === 'kritis' || p.grade === 'Grade C';
    if (productAuditFilter === 'takedown') return p.moderationStatus === 'taken_down';
    return true;
  });

  return `
    <div class="page-header">
      <div>
        <h1>Audit Auto-Grade, Stok Kritis &amp; Takedown</h1>
        <p class="page-subtitle">Periksa hasil perhitungan grade otomatis sistem dan turunkan produk jika tidak layak edar</p>
      </div>
      <div class="segmented">
        <button type="button" data-prod-audit-filter="semua" class="${productAuditFilter === 'semua' ? 'active' : ''}">Semua (${products.length})</button>
        <button type="button" data-prod-audit-filter="kritis" class="${productAuditFilter === 'kritis' ? 'active' : ''}">Kritis / Grade C</button>
        <button type="button" data-prod-audit-filter="takedown" class="${productAuditFilter === 'takedown' ? 'active' : ''}">Ditakedown</button>
      </div>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Komoditas &amp; Kebun</th>
            <th>Auto-Grade</th>
            <th>Kesegaran</th>
            <th>Stok / Harga</th>
            <th>Status Tayang</th>
            <th>Aksi Admin</th>
          </tr>
        </thead>
        <tbody>
          ${filtered
            .map((p) => {
              const g = gradeMap[p.id] || { grade: p.grade, score: 0, summary: '' };
              const f = freshnessMap[p.id] || { statusLabel: '-', tagClass: 'tag-neutral' };
              const isDown = p.moderationStatus === 'taken_down';
              return `
                <tr>
                  <td>
                    <div style="display:flex;align-items:center;gap:10px;">
                      <img src="${safeImageSrc(p.photo)}" alt="${escapeHtml(p.name)}" style="width:44px;height:44px;border-radius:8px;object-fit:cover;" />
                      <div>
                        <div style="font-weight:700;">${escapeHtml(p.name)}</div>
                        <div style="font-size:12px;color:var(--color-on-surface-variant);">${escapeHtml(p.farmerName)} · Panen ${formatShortDate(p.harvestDate)}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span class="status-tag ${getGradeTagClass(g.grade)}">${escapeHtml(g.grade)} (${g.score}/100)</span>
                  </td>
                  <td><span class="status-tag ${f.tagClass}">${escapeHtml(f.statusLabel)}</span></td>
                  <td class="tabular-nums">
                    <div><strong>${p.stock} ${escapeHtml(p.unit)}</strong></div>
                    <div style="font-size:12px;color:var(--color-on-surface-variant);">${formatRupiah(p.price)}</div>
                  </td>
                  <td>
                    <span class="status-tag ${isDown ? 'tag-error' : 'tag-primary'}">
                      ${isDown ? 'Ditakedown' : 'Aktif'}
                    </span>
                    ${p.moderationReason ? `<div style="font-size:11px;color:var(--color-error);margin-top:4px;">${escapeHtml(p.moderationReason)}</div>` : ''}
                  </td>
                  <td>
                    ${
                      isDown
                        ? `<button type="button" class="btn btn-primary btn-sm" data-admin-restore-prod="${escapeHtml(p.id)}">Pulihkan Tayang</button>`
                        : `<button type="button" class="btn btn-danger btn-sm" data-open-admin-takedown="${escapeHtml(p.id)}">Takedown</button>`
                    }
                  </td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderAdminPartners() {
  const { partnerRecords = [] } = store.appState;
  const filtered = partnerRecords.filter((p) => {
    if (partnerFilter === 'pending') return p.verificationStatus === 'pending';
    if (partnerFilter === 'petani') return p.roleType === 'petani';
    if (partnerFilter === 'buyer') return p.roleType === 'buyer';
    return true;
  });

  return `
    <div class="page-header">
      <div>
        <h1>Verifikasi Mitra &amp; Pengaturan Tempo B2B</h1>
        <p class="page-subtitle">Verifikasi mitra baru agar katalog kebun dapat tayang, serta kelola izin &amp; plafon Tempo 14 Hari pembeli</p>
      </div>
      <div class="segmented">
        <button type="button" data-partner-filter="semua" class="${partnerFilter === 'semua' ? 'active' : ''}">Semua</button>
        <button type="button" data-partner-filter="pending" class="${partnerFilter === 'pending' ? 'active' : ''}">Pending (${partnerRecords.filter((p) => p.verificationStatus === 'pending').length})</button>
        <button type="button" data-partner-filter="petani" class="${partnerFilter === 'petani' ? 'active' : ''}">Petani</button>
        <button type="button" data-partner-filter="buyer" class="${partnerFilter === 'buyer' ? 'active' : ''}">Buyer &amp; Tempo</button>
      </div>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Mitra &amp; Data Pendaftaran</th>
            <th>Tipe &amp; Kelengkapan</th>
            <th>Status Verifikasi</th>
            <th>Fasilitas Tempo 14 Hari</th>
            <th>Aksi Admin</th>
          </tr>
        </thead>
        <tbody>
          ${filtered
            .map((p) => {
              const ver = getVerificationBadgeInfo(p.verificationStatus);
              const vdata = p.verificationData && typeof p.verificationData === 'object' ? p.verificationData : {};
              return `
                <tr>
                  <td>
                    <div style="font-weight:700;">${escapeHtml(p.name)} <span style="font-weight:500;font-size:12px;color:var(--color-on-surface-variant);">(${escapeHtml(p.category || '-')})</span></div>
                    <div style="font-size:12px;color:var(--color-on-surface-variant);">PJ: <strong>${escapeHtml(p.ownerName || '-')}</strong> · ${escapeHtml(p.email)} · ${escapeHtml(p.phone)}</div>
                    <div style="font-size:12px;color:var(--color-on-surface-variant);">${escapeHtml(p.location)}</div>
                    ${
                      p.roleType === 'petani'
                        ? `<div style="font-size:11.5px;color:var(--color-on-surface-variant);margin-top:3px;">
                            ${vdata.nik ? `NIK: <span class="font-mono">${escapeHtml(vdata.nik)}</span> · ` : ''}
                            ${vdata.landArea ? `Lahan: ${escapeHtml(vdata.landArea)} · ` : ''}
                            ${p.mainCommodities ? `Komoditas: ${escapeHtml(p.mainCommodities)}` : ''}
                          </div>`
                        : ''
                    }
                    ${p.verificationNote ? `<div style="font-size:11px;color:var(--color-primary);margin-top:3px;">${escapeHtml(p.verificationNote)}</div>` : ''}
                  </td>
                  <td>
                    <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start;">
                      <span class="status-tag tag-neutral">${p.roleType === 'petani' ? 'Kebun Petani' : 'Buyer B2B'}</span>
                      ${
                        p.roleType === 'petani'
                          ? `<span class="status-tag ${p.hasCompleteVerificationData ? 'tag-primary' : 'tag-warning'}">
                              ${p.hasCompleteVerificationData ? 'Berkas Lengkap' : 'Data Dasar'}
                            </span>`
                          : ''
                      }
                    </div>
                  </td>
                  <td><span class="status-tag ${ver.tagClass}">${escapeHtml(ver.label)}</span></td>
                  <td class="tabular-nums">
                    ${
                      p.roleType === 'buyer'
                        ? p.tempoEnabled
                          ? `<div><span class="status-tag tag-primary">Aktif</span></div>
                             <div style="font-size:12px;margin-top:4px;">Terpakai ${formatRupiah(p.usedTempo)} / ${formatRupiah(p.tempoLimit)}</div>`
                          : `<span class="status-tag tag-neutral">Nonaktif</span>`
                        : `<span style="font-size:12px;color:var(--color-on-surface-variant);">Khusus Buyer</span>`
                    }
                  </td>
                  <td>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <button type="button" class="btn ${p.verificationStatus === 'pending' ? 'btn-primary' : 'btn-secondary'} btn-sm" data-open-admin-verify="${escapeHtml(p.companyId)}">
                        ${p.verificationStatus === 'pending' ? 'Tinjau & Verifikasi' : 'Lihat Data / Ubah'}
                      </button>
                      ${
                        p.roleType === 'buyer'
                          ? `<button type="button" class="btn btn-subtle btn-sm" data-open-admin-tempo="${escapeHtml(p.companyId)}">Atur Tempo</button>`
                          : ''
                      }
                    </div>
                  </td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderAdminAudit() {
  const { adminAuditLogs = [], notificationDeliveries = [] } = store.appState;

  return `
    <div class="page-header">
      <div>
        <h1>Riwayat Aktivitas &amp; Notifikasi</h1>
        <p class="page-subtitle">Catatan seluruh tindakan pengawasan Admin serta status pengiriman notifikasi WhatsApp &amp; Email</p>
      </div>
      <div class="segmented">
        <button type="button" data-audit-subtab="logs" class="${auditSubTab === 'logs' ? 'active' : ''}">Audit Log (${adminAuditLogs.length})</button>
        <button type="button" data-audit-subtab="deliveries" class="${auditSubTab === 'deliveries' ? 'active' : ''}">Notifikasi Keluar (${notificationDeliveries.length})</button>
      </div>
    </div>

    ${
      auditSubTab === 'logs'
        ? `<div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Admin</th>
                  <th>Aksi</th>
                  <th>Target</th>
                  <th>Ringkasan &amp; Perubahan</th>
                  <th>IP</th>
                </tr>
              </thead>
              <tbody>
                ${
                  adminAuditLogs.length === 0
                    ? `<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--color-on-surface-variant);">Belum ada catatan audit.</td></tr>`
                    : adminAuditLogs
                        .map(
                          (l) => `
                            <tr>
                              <td class="tabular-nums" style="white-space:nowrap;">${formatDateTime(l.createdAt)}</td>
                              <td>${escapeHtml(l.adminEmail)}</td>
                              <td><span class="status-tag tag-neutral font-mono">${escapeHtml(l.actionType)}</span></td>
                              <td class="font-mono" style="font-size:12px;">${escapeHtml(l.targetType)}:${escapeHtml(l.targetId)}</td>
                              <td>
                                <div style="font-weight:600;">${escapeHtml(l.summary)}</div>
                                <div class="font-mono" style="font-size:11px;color:var(--color-on-surface-variant);margin-top:4px;">
                                  ${escapeHtml(JSON.stringify(l.beforeValue))} → ${escapeHtml(JSON.stringify(l.afterValue))}
                                </div>
                              </td>
                              <td class="font-mono" style="font-size:12px;">${escapeHtml(l.ipAddress || '-')}</td>
                            </tr>
                          `
                        )
                        .join('')
                }
              </tbody>
            </table>
          </div>`
        : `<div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Kanal</th>
                  <th>Event</th>
                  <th>Penerima</th>
                  <th>Subjek &amp; Ringkasan</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                ${
                  notificationDeliveries.length === 0
                    ? `<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--color-on-surface-variant);">Belum ada log pengiriman notifikasi keluar.</td></tr>`
                    : notificationDeliveries
                        .map((d) => {
                          const stTag =
                            d.status === 'sent'
                              ? 'tag-primary'
                              : d.status === 'failed'
                              ? 'tag-error'
                              : 'tag-warning';
                          return `
                            <tr>
                              <td class="tabular-nums" style="white-space:nowrap;">${formatDateTime(d.createdAt)}</td>
                              <td><span class="status-tag tag-neutral">${escapeHtml(d.channel.toUpperCase())}</span></td>
                              <td class="font-mono" style="font-size:12px;">${escapeHtml(d.eventType)}</td>
                              <td style="font-size:12px;">${escapeHtml(d.recipient)}</td>
                              <td>
                                <div style="font-weight:600;">${escapeHtml(d.subject)}</div>
                                <div style="font-size:12px;color:var(--color-on-surface-variant);">${escapeHtml(d.payloadSummary)}</div>
                                ${d.errorDetail ? `<div style="font-size:11px;color:var(--color-on-warning-container);">${escapeHtml(d.errorDetail)}</div>` : ''}
                              </td>
                              <td><span class="status-tag ${stTag}">${escapeHtml(d.status)}</span></td>
                            </tr>
                          `;
                        })
                        .join('')
                }
              </tbody>
            </table>
          </div>`
    }
  `;
}

export function bindAdminEvents(rerender) {
  document.querySelectorAll('[data-go-admin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.adminPage = btn.dataset.goAdmin;
      rerender();
    });
  });

  document.querySelectorAll('[data-dispute-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      disputeFilter = btn.dataset.disputeFilter;
      rerender();
    });
  });

  const disputeSearchEl = document.getElementById('admin-dispute-search');
  if (disputeSearchEl) {
    disputeSearchEl.addEventListener('input', (e) => {
      const pos = e.target.selectionStart || e.target.value.length;
      disputeSearch = e.target.value;
      rerender();
      const el = document.getElementById('admin-dispute-search');
      if (el) {
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  }

  document.querySelectorAll('[data-prod-audit-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      productAuditFilter = btn.dataset.prodAuditFilter;
      rerender();
    });
  });

  document.querySelectorAll('[data-partner-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      partnerFilter = btn.dataset.partnerFilter;
      rerender();
    });
  });

  document.querySelectorAll('[data-audit-subtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      auditSubTab = btn.dataset.auditSubtab;
      rerender();
    });
  });

  document.querySelectorAll('[data-open-admin-ban]').forEach((btn) => {
    btn.addEventListener('click', () => openModal('admin-ban', btn.dataset.openAdminBan));
  });

  document.querySelectorAll('[data-admin-unban]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await mutateState(
        `/api/admin/farmers/${btn.dataset.adminUnban}/unban`,
        { method: 'POST', body: JSON.stringify({ note: 'Blokir dibuka oleh Admin.' }) },
        'Akun kebun berhasil dipulihkan.'
      );
    });
  });

  document.querySelectorAll('[data-admin-reset-comp]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await mutateState(
        `/api/admin/farmers/${btn.dataset.adminResetComp}/reset-complaints`,
        { method: 'POST', body: JSON.stringify({ note: 'Poin komplain di-reset oleh Admin.' }) },
        'Poin komplain kebun di-reset ke 0/3.'
      );
    });
  });

  document.querySelectorAll('[data-admin-order-detail]').forEach((btn) => {
    btn.addEventListener('click', () => openDrawer('order-detail', btn.dataset.adminOrderDetail));
  });

  document.querySelectorAll('[data-open-admin-dispute]').forEach((btn) => {
    btn.addEventListener('click', () => openModal('admin-dispute', btn.dataset.openAdminDispute));
  });

  document.querySelectorAll('[data-open-admin-takedown]').forEach((btn) => {
    btn.addEventListener('click', () => openModal('admin-takedown', btn.dataset.openAdminTakedown));
  });

  document.querySelectorAll('[data-admin-restore-prod]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await mutateState(
        `/api/admin/products/${btn.dataset.adminRestoreProd}/moderation`,
        { method: 'POST', body: JSON.stringify({ action: 'restore', reason: '' }) },
        'Produk dipulihkan ke katalog pembeli.'
      );
    });
  });

  document.querySelectorAll('[data-admin-verify-quick]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await mutateState(
        `/api/admin/partners/${btn.dataset.adminVerifyQuick}/verify`,
        {
          method: 'POST',
          body: JSON.stringify({ status: btn.dataset.status || 'verified', note: 'Disetujui Admin.' }),
        },
        'Status verifikasi mitra diperbarui.'
      );
    });
  });

  document.querySelectorAll('[data-open-admin-verify]').forEach((btn) => {
    btn.addEventListener('click', () => openModal('admin-verify', btn.dataset.openAdminVerify));
  });

  document.querySelectorAll('[data-open-admin-tempo]').forEach((btn) => {
    btn.addEventListener('click', () => openModal('admin-tempo', btn.dataset.openAdminTempo));
  });
}
