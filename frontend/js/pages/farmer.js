import {
  deleteLocalGardenNote,
  mutateState,
  openDrawer,
  openModal,
  refreshLiveWeather,
  showToast,
  store,
  toggleLocalWeatherChecklist,
} from '../state.js';
import {
  buildWhatsAppUrl,
  escapeHtml,
  formatDateTime,
  formatRupiah,
  formatShortDate,
  getGradeTagClass,
  getPaymentStatusInfo,
  getVerificationBadgeInfo,
  iconSvg,
  ORDER_STATUS_INFO,
  safeImageSrc,
  sanitizeHttpUri,
} from '../utils.js';
import { apiRequest } from '../api.js';
import { printOrderInvoice } from '../invoice.js';

let stockSearch = '';
let stockCategory = 'Semua';
let financePeriod = 'all'; // 'all' | '7d' | '30d'

export function renderFarmerPage() {
  switch (store.farmerPage) {
    case 'stock':
      return renderFarmerStock();
    case 'orders':
      return renderFarmerOrders();
    case 'weather':
      return renderFarmerWeather();
    case 'assistant':
      return renderFarmerAssistant();
    case 'finance':
      return renderFarmerFinance();
    case 'dashboard':
    default:
      return renderFarmerDashboard();
  }
}

const FRESHNESS_SORT_RANK = {
  kritis: 0,
  perhatian: 1,
  segar: 2,
  preorder: 3,
};

function sortFarmerProductsByFreshnessPriority(products, freshnessMap = {}) {
  return [...products].sort((a, b) => {
    const fa = freshnessMap[a.id];
    const fb = freshnessMap[b.id];

    const rankA = fa ? FRESHNESS_SORT_RANK[fa.status] ?? 9 : 9;
    const rankB = fb ? FRESHNESS_SORT_RANK[fb.status] ?? 9 : 9;
    if (rankA !== rankB) return rankA - rankB;

    const remA = fa?.remainingDays ?? 999;
    const remB = fb?.remainingDays ?? 999;
    if (remA !== remB) return remA - remB;

    const ageA = fa?.ageDays ?? 0;
    const ageB = fb?.ageDays ?? 0;
    if (ageA !== ageB) return ageB - ageA;

    const effA = fa?.effectiveShelfDays || 1;
    const effB = fb?.effectiveShelfDays || 1;
    const ratioDiff = remA / effA - remB / effB;
    if (Math.abs(ratioDiff) > 0.001) return ratioDiff;

    const dateCmp = String(a.harvestDate || '').localeCompare(String(b.harvestDate || ''));
    if (dateCmp !== 0) return dateCmp;

    return String(a.name || '').localeCompare(String(b.name || ''), 'id');
  });
}

function formatCompactRupiah(amount) {
  const num = Number(amount || 0);
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1000000) {
    const val = (abs / 1000000).toFixed(abs >= 10000000 ? 1 : 2).replace(/\.0+$/, '').replace(/(\.\d)0$/, '$1');
    return `${sign}Rp ${val} jt`;
  }
  if (abs >= 1000) {
    return `${sign}Rp ${Math.round(abs / 1000)} rb`;
  }
  return `${sign}Rp ${Math.round(abs)}`;
}

function renderCashflowChart(transactions = []) {
  const totalIncome = transactions.filter((t) => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
  const totalExpense = transactions.filter((t) => t.type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
  const netBalance = totalIncome - totalExpense;
  const ratioIncome = totalIncome + totalExpense > 0 ? Math.round((totalIncome / (totalIncome + totalExpense)) * 100) : 0;

  if (transactions.length === 0) {
    return `
      <section class="card chart-card">
        <div class="chart-card-head">
          <div>
            <h2>Diagram Arus Kas Kebun</h2>
            <p class="chart-subtitle">Perbandingan pemasukan dan pengeluaran kebun</p>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-go-farmer="finance">Keuangan</button>
        </div>
        <div class="chart-empty">Belum ada transaksi tercatat. Pesanan selesai atau catatan kas akan otomatis muncul di diagram ini.</div>
      </section>
    `;
  }

  const byDate = new Map();
  transactions.forEach((t) => {
    const key = String(t.date || '').slice(0, 10) || 'Lainnya';
    if (!byDate.has(key)) byDate.set(key, { date: key, income: 0, expense: 0 });
    const entry = byDate.get(key);
    if (t.type === 'income') entry.income += Number(t.amount || 0);
    else entry.expense += Number(t.amount || 0);
  });

  const series = Array.from(byDate.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-6);
  const maxVal = Math.max(...series.map((d) => Math.max(d.income, d.expense)), 1);

  const svgW = 420;
  const svgH = 166;
  const padL = 10;
  const padR = 10;
  const padT = 16;
  const padB = 30;
  const chartH = svgH - padT - padB;
  const groupW = (svgW - padL - padR) / Math.max(series.length, 1);
  const barW = Math.min(20, Math.max(10, groupW * 0.28));

  const barsSvg = series
    .map((d, idx) => {
      const cx = padL + idx * groupW + groupW / 2;
      const incH = d.income > 0 ? Math.max(6, (d.income / maxVal) * chartH) : 0;
      const expH = d.expense > 0 ? Math.max(6, (d.expense / maxVal) * chartH) : 0;
      const label = d.date.length >= 10 ? `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}` : d.date;
      return `
        <g>
          ${
            incH > 0
              ? `<rect x="${(cx - barW - 2).toFixed(1)}" y="${(padT + chartH - incH).toFixed(1)}" width="${barW.toFixed(1)}" height="${incH.toFixed(1)}" rx="5" fill="url(#chart-grad-green)">
                  <title>${escapeHtml(label)} · Pemasukan: ${formatRupiah(d.income)}</title>
                 </rect>`
              : `<rect x="${(cx - barW - 2).toFixed(1)}" y="${(padT + chartH - 3).toFixed(1)}" width="${barW.toFixed(1)}" height="3" rx="1.5" fill="rgba(27,77,53,0.16)" />`
          }
          ${
            expH > 0
              ? `<rect x="${(cx + 2).toFixed(1)}" y="${(padT + chartH - expH).toFixed(1)}" width="${barW.toFixed(1)}" height="${expH.toFixed(1)}" rx="5" fill="url(#chart-grad-amber)">
                  <title>${escapeHtml(label)} · Pengeluaran: ${formatRupiah(d.expense)}</title>
                 </rect>`
              : `<rect x="${(cx + 2).toFixed(1)}" y="${(padT + chartH - 3).toFixed(1)}" width="${barW.toFixed(1)}" height="3" rx="1.5" fill="rgba(180,93,20,0.16)" />`
          }
          <text x="${cx.toFixed(1)}" y="${svgH - 10}" text-anchor="middle" font-size="11" font-weight="600" fill="#46594D">${escapeHtml(label)}</text>
        </g>
      `;
    })
    .join('');

  return `
    <section class="card chart-card">
      <div class="chart-card-head">
        <div>
          <h2>Diagram Arus Kas Kebun</h2>
          <p class="chart-subtitle">Pemasukan vs pengeluaran (${series.length} hari transaksi terakhir)</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-go-farmer="finance">Buku Kas</button>
      </div>

      <div class="chart-summary-strip">
        <div class="chart-stat-pill">
          <span class="chart-stat-dot" style="background:#1B6B44;"></span>
          <div>
            <span class="chart-stat-label">Pemasukan (${ratioIncome}%)</span>
            <strong class="tabular-nums" style="color:var(--color-primary);">${formatCompactRupiah(totalIncome)}</strong>
          </div>
        </div>
        <div class="chart-stat-pill">
          <span class="chart-stat-dot" style="background:#C2621A;"></span>
          <div>
            <span class="chart-stat-label">Pengeluaran</span>
            <strong class="tabular-nums" style="color:var(--color-accent);">${formatCompactRupiah(totalExpense)}</strong>
          </div>
        </div>
        <div class="chart-stat-pill">
          <span class="chart-stat-dot" style="background:${netBalance >= 0 ? '#1B4D35' : '#A93829'};"></span>
          <div>
            <span class="chart-stat-label">Saldo Bersih</span>
            <strong class="tabular-nums" style="color:${netBalance >= 0 ? 'var(--color-primary)' : 'var(--color-error)'};">${formatCompactRupiah(netBalance)}</strong>
          </div>
        </div>
      </div>

      <div class="chart-svg-wrap">
        <svg viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="Diagram batang pemasukan dan pengeluaran kebun" class="chart-svg">
          <defs>
            <linearGradient id="chart-grad-green" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#2E8B5A" />
              <stop offset="100%" stop-color="#1B4D35" />
            </linearGradient>
            <linearGradient id="chart-grad-amber" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#E08734" />
              <stop offset="100%" stop-color="#B05510" />
            </linearGradient>
          </defs>
          <line x1="${padL}" y1="${padT}" x2="${svgW - padR}" y2="${padT}" stroke="rgba(27,77,53,0.10)" stroke-dasharray="3 3" />
          <line x1="${padL}" y1="${(padT + chartH / 2).toFixed(1)}" x2="${svgW - padR}" y2="${(padT + chartH / 2).toFixed(1)}" stroke="rgba(27,77,53,0.10)" stroke-dasharray="3 3" />
          <line x1="${padL}" y1="${padT + chartH}" x2="${svgW - padR}" y2="${padT + chartH}" stroke="rgba(27,77,53,0.22)" />
          ${barsSvg}
        </svg>
      </div>
    </section>
  `;
}

function renderOrderStatusDonut(myOrders = []) {
  const total = myOrders.length;
  const totalValue = myOrders.filter((o) => o.status !== 'dibatalkan').reduce((s, o) => s + Number(o.total || 0), 0);

  const buckets = [
    {
      label: 'Perlu Diproses',
      color: '#C96F1A',
      count: myOrders.filter((o) => ['baru', 'menunggu', 'dikonfirmasi'].includes(o.status)).length,
    },
    {
      label: 'Dikemas & Dikirim',
      color: '#25855A',
      count: myOrders.filter((o) => ['dikemas', 'dikirim'].includes(o.status)).length,
    },
    {
      label: 'Selesai',
      color: '#174A31',
      count: myOrders.filter((o) => o.status === 'selesai').length,
    },
    {
      label: 'Komplain / Batal',
      color: '#B63E2E',
      count: myOrders.filter((o) => ['komplain', 'dibatalkan'].includes(o.status)).length,
    },
  ];

  const r = 54;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  const segmentsSvg =
    total === 0
      ? `<circle cx="76" cy="76" r="${r}" fill="none" stroke="rgba(27,77,53,0.12)" stroke-width="18" />`
      : buckets
          .filter((b) => b.count > 0)
          .map((b) => {
            const frac = b.count / total;
            const segLen = Math.max(4, frac * circ - 2);
            const svg = `
              <circle
                cx="76" cy="76" r="${r}"
                fill="none"
                stroke="${b.color}"
                stroke-width="18"
                stroke-linecap="round"
                stroke-dasharray="${segLen.toFixed(2)} ${(circ - segLen).toFixed(2)}"
                stroke-dashoffset="${(-offset).toFixed(2)}"
                transform="rotate(-90 76 76)"
              >
                <title>${escapeHtml(b.label)}: ${b.count} pesanan (${Math.round(frac * 100)}%)</title>
              </circle>
            `;
            offset += frac * circ;
            return svg;
          })
          .join('');

  return `
    <section class="card chart-card">
      <div class="chart-card-head">
        <div>
          <h2>Distribusi Status Pesanan</h2>
          <p class="chart-subtitle">Ringkasan seluruh alur pesanan B2B kebun Anda</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-go-farmer="orders">Kelola</button>
      </div>

      <div class="donut-layout">
        <div class="donut-visual">
          <svg viewBox="0 0 152 152" width="146" height="146" role="img" aria-label="Diagram donat distribusi status pesanan">
            <circle cx="76" cy="76" r="${r}" fill="none" stroke="rgba(27,77,53,0.08)" stroke-width="18" />
            ${segmentsSvg}
            <text x="76" y="72" text-anchor="middle" font-size="24" font-weight="700" fill="#132219" class="tabular-nums">${total}</text>
            <text x="76" y="90" text-anchor="middle" font-size="11" font-weight="600" fill="#46594D">Pesanan</text>
          </svg>
        </div>

        <div class="donut-legend">
          ${buckets
            .map((b) => {
              const pct = total > 0 ? Math.round((b.count / total) * 100) : 0;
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
            <span>Nilai Pesanan Aktif &amp; Selesai</span>
            <strong class="tabular-nums" style="color:var(--color-primary);">${formatRupiah(totalValue)}</strong>
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderStockFreshnessDiagram(myProducts = [], freshnessMap = {}) {
  if (myProducts.length === 0) {
    return `
      <section class="card chart-card">
        <div class="chart-card-head">
          <div>
            <h2>Diagram Stok &amp; Kesegaran Panen</h2>
            <p class="chart-subtitle">Pantau stok tersedia, terpesan, dan sisa kesegaran tiap komoditas</p>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-go-farmer="stock">Panen &amp; Stok</button>
        </div>
        <div class="chart-empty">Belum ada komoditas terdaftar. Klik "Tambah Panen" untuk mulai memantau stok di sini.</div>
      </section>
    `;
  }

  const counts = { segar: 0, perhatian: 0, kritis: 0, preorder: 0 };
  myProducts.forEach((p) => {
    const st = freshnessMap[p.id]?.status || (p.status === 'preorder' ? 'preorder' : 'segar');
    if (counts[st] !== undefined) counts[st] += 1;
    else counts.segar += 1;
  });

  const totalP = myProducts.length;
  const topList = myProducts.slice(0, 5);
  const maxPhysical = Math.max(...topList.map((p) => Math.max(Number(p.physicalStock || p.stock || 0), 1)), 1);

  const statusColorMap = {
    segar: '#1E6F47',
    perhatian: '#C96F1A',
    kritis: '#B63E2E',
    preorder: '#3B7A8C',
  };

  const statusLabelMap = {
    segar: 'Segar',
    perhatian: 'Perhatian',
    kritis: 'Kritis',
    preorder: 'Pre-Order',
  };

  return `
    <section class="card chart-card">
      <div class="chart-card-head">
        <div>
          <h2>Diagram Stok &amp; Kesegaran Panen</h2>
          <p class="chart-subtitle">Stok tersedia vs terpesan dan prioritas kesegaran komoditas</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-go-farmer="stock">Kelola Stok</button>
      </div>

      <div class="freshness-meter-wrap">
        <div class="freshness-meter-bar" role="img" aria-label="Komposisi kesegaran: ${counts.segar} segar, ${counts.perhatian} perhatian, ${counts.kritis} kritis, ${counts.preorder} pre-order">
          ${['segar', 'preorder', 'perhatian', 'kritis']
            .filter((k) => counts[k] > 0)
            .map(
              (k) => `<span style="width:${((counts[k] / totalP) * 100).toFixed(1)}%;background:${statusColorMap[k]};" title="${statusLabelMap[k]}: ${counts[k]} komoditas"></span>`
            )
            .join('')}
        </div>
        <div class="freshness-meter-legend">
          <span><i style="background:#1E6F47;"></i>Segar (${counts.segar})</span>
          <span><i style="background:#3B7A8C;"></i>Pre-Order (${counts.preorder})</span>
          <span><i style="background:#C96F1A;"></i>Perhatian (${counts.perhatian})</span>
          <span><i style="background:#B63E2E;"></i>Kritis (${counts.kritis})</span>
        </div>
      </div>

      <div class="stock-bars-list">
        ${topList
          .map((p) => {
            const avail = Math.max(0, Number(p.stock || 0));
            const reserved = Math.max(0, Number(p.reservedStock || 0));
            const physical = Math.max(avail + reserved, Number(p.physicalStock || 0));
            const availPct = Math.min(100, (avail / maxPhysical) * 100);
            const resPct = Math.min(100 - availPct, (reserved / maxPhysical) * 100);
            const fInfo = freshnessMap[p.id];
            const fStatus = fInfo?.status || (p.status === 'preorder' ? 'preorder' : 'segar');
            const barColor = statusColorMap[fStatus] || '#1E6F47';
            const remLabel =
              fStatus === 'preorder'
                ? 'Pre-Order'
                : typeof fInfo?.remainingDays === 'number'
                ? `Sisa ${Math.max(0, fInfo.remainingDays)} hr`
                : statusLabelMap[fStatus];

            return `
              <div class="stock-bar-item">
                <div class="stock-bar-head">
                  <span class="truncate" style="font-weight:600;">${escapeHtml(p.name)}</span>
                  <span class="tabular-nums" style="font-size:12px;color:var(--color-on-surface-variant);white-space:nowrap;">
                    <strong style="color:var(--color-on-surface);">${avail}</strong>${reserved > 0 ? ` + ${reserved} dipesan` : ''} ${escapeHtml(p.unit)} · <span style="color:${barColor};font-weight:700;">${escapeHtml(remLabel)}</span>
                  </span>
                </div>
                <div class="stock-bar-track">
                  <span class="stock-bar-avail" style="width:${Math.max(avail > 0 ? 4 : 0, availPct).toFixed(1)}%;background:${barColor};" title="Tersedia: ${avail} ${escapeHtml(p.unit)}"></span>
                  ${
                    reserved > 0
                      ? `<span class="stock-bar-reserved" style="width:${Math.max(3, resPct).toFixed(1)}%;" title="Terpesan (reserved): ${reserved} ${escapeHtml(p.unit)}"></span>`
                      : ''
                  }
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    </section>
  `;
}

function renderWeatherTrendChart(weatherForecast = []) {
  const days = (weatherForecast || []).slice(0, 5);
  if (days.length === 0) {
    return `
      <section class="card chart-card">
        <div class="chart-card-head">
          <div>
            <h2>Grafik Prakiraan Cuaca 5 Hari</h2>
            <p class="chart-subtitle">Peluang hujan (%) dan tren suhu untuk jadwal petik</p>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-go-farmer="weather">Cuaca &amp; Lahan</button>
        </div>
        <div class="chart-empty">Data prakiraan cuaca belum tersedia. Klik tombol "Cuaca Live" untuk menyegarkan.</div>
      </section>
    `;
  }

  const svgW = 420;
  const svgH = 172;
  const padL = 22;
  const padR = 22;
  const padT = 28;
  const padB = 42;
  const chartH = svgH - padT - padB;
  const colW = (svgW - padL - padR) / days.length;

  const temps = days.map((d) => Number(d.tempC ?? 24));
  const minT = Math.min(...temps) - 2;
  const maxT = Math.max(...temps) + 2;
  const spanT = Math.max(maxT - minT, 4);

  const peakRainDay = days.reduce((best, d) => (Number(d.rainChance || 0) > Number(best.rainChance || 0) ? d : best), days[0]);

  const points = days.map((d, i) => {
    const cx = padL + i * colW + colW / 2;
    const rain = Math.max(0, Math.min(100, Number(d.rainChance || 0)));
    const barH = Math.max(6, (rain / 100) * (chartH * 0.82));
    const temp = Number(d.tempC ?? 24);
    const ty = padT + (1 - (temp - minT) / spanT) * (chartH * 0.68);
    return { cx, rain, barH, temp, ty, day: String(d.day || '').slice(0, 3), fullDay: d.day, cond: d.condition };
  });

  const linePath = points.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.cx.toFixed(1)} ${pt.ty.toFixed(1)}`).join(' ');

  return `
    <section class="card chart-card">
      <div class="chart-card-head">
        <div>
          <h2>Grafik Prakiraan Cuaca 5 Hari</h2>
          <p class="chart-subtitle">Peluang hujan (batang) &amp; suhu harian (garis) untuk rencana petik</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-go-farmer="weather">Detail Cuaca</button>
      </div>

      <div class="chart-summary-strip" style="margin-bottom:4px;">
        <div class="chart-stat-pill">
          <span class="chart-stat-dot" style="background:#2B7A9E;"></span>
          <div>
            <span class="chart-stat-label">Puncak Hujan</span>
            <strong class="tabular-nums">${escapeHtml(peakRainDay.day)} (${peakRainDay.rainChance}%)</strong>
          </div>
        </div>
        <div class="chart-stat-pill">
          <span class="chart-stat-dot" style="background:#C96F1A;"></span>
          <div>
            <span class="chart-stat-label">Rentang Suhu</span>
            <strong class="tabular-nums">${Math.min(...temps)}°C - ${Math.max(...temps)}°C</strong>
          </div>
        </div>
      </div>

      <div class="chart-svg-wrap">
        <svg viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="Grafik peluang hujan dan suhu 5 hari ke depan" class="chart-svg">
          <defs>
            <linearGradient id="chart-grad-rain" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="rgba(43, 122, 158, 0.78)" />
              <stop offset="100%" stop-color="rgba(43, 122, 158, 0.18)" />
            </linearGradient>
          </defs>
          <line x1="${padL}" y1="${padT + chartH}" x2="${svgW - padR}" y2="${padT + chartH}" stroke="rgba(27,77,53,0.18)" />
          ${points
            .map(
              (pt) => `
              <rect x="${(pt.cx - 14).toFixed(1)}" y="${(padT + chartH - pt.barH).toFixed(1)}" width="28" height="${pt.barH.toFixed(1)}" rx="7" fill="url(#chart-grad-rain)">
                <title>${escapeHtml(pt.fullDay)}: ${escapeHtml(pt.cond || '')} · Hujan ${pt.rain}% · Suhu ${pt.temp}°C</title>
              </rect>
              <text x="${pt.cx.toFixed(1)}" y="${svgH - 22}" text-anchor="middle" font-size="11" font-weight="700" fill="#132219">${escapeHtml(pt.day)}</text>
              <text x="${pt.cx.toFixed(1)}" y="${svgH - 7}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#2B6B8A">${pt.rain}%</text>
            `
            )
            .join('')}
          <path d="${linePath}" fill="none" stroke="#C96F1A" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
          ${points
            .map(
              (pt) => `
              <circle cx="${pt.cx.toFixed(1)}" cy="${pt.ty.toFixed(1)}" r="4.5" fill="#FFFFFF" stroke="#C96F1A" stroke-width="2.4" />
              <text x="${pt.cx.toFixed(1)}" y="${(pt.ty - 9).toFixed(1)}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#9A4A0A">${pt.temp}°</text>
            `
            )
            .join('')}
        </svg>
      </div>
    </section>
  `;
}

function renderFarmerDashboard() {
  const { farmerProfile, products, orders, transactions, fieldBlocks, weatherForecast, weatherMeta, freshnessMap = {}, weatherAdvisories = [] } = store.appState;
  const myProducts = sortFarmerProductsByFreshnessPriority(
    products.filter((p) => p.farmerId === farmerProfile.id),
    freshnessMap
  );
  const myOrders = orders.filter((o) => o.farmerId === farmerProfile.id);
  const newOrders = myOrders.filter((o) => ['baru', 'menunggu', 'dikonfirmasi'].includes(o.status));
  const lowStock = myProducts.filter((p) => p.stock <= 15);
  const totalIncome = transactions.filter((t) => t.type === 'income').reduce((acc, t) => acc + t.amount, 0);
  const highRiskBlock = fieldBlocks.find((b) => b.risk === 'high') || fieldBlocks[0];
  const todayWeather = weatherForecast[0];
  const criticalItems = myProducts.filter((p) => freshnessMap[p.id]?.status === 'kritis');
  const attentionItems = myProducts.filter((p) => freshnessMap[p.id]?.status === 'perhatian');
  const topAdvisory = weatherAdvisories[0];
  const badComplaints = Number(farmerProfile.badComplaintCount || 0);
  const isOpenMeteoLive = weatherMeta?.source === 'open_meteo';
  const verBadge = getVerificationBadgeInfo(farmerProfile.verificationStatus);

  return `
    <div class="page-header">
      <div>
        <h1>Ringkasan Kebun: ${escapeHtml(farmerProfile.farmName)}</h1>
        <p class="page-subtitle">${escapeHtml(weatherMeta?.resolvedAddress || farmerProfile.location)} · Pemilik: ${escapeHtml(farmerProfile.name)}</p>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button type="button" class="btn btn-secondary btn-refresh-weather" ${store.weatherLoading ? 'disabled' : ''}>
          ${iconSvg('refresh', 15)} ${store.weatherLoading ? 'Memuat...' : 'Cuaca Live'}
        </button>
        <button type="button" class="btn btn-secondary" id="btn-edit-farm-profile">Edit Profil Kebun</button>
        <button type="button" class="btn btn-primary" id="btn-dash-add-stock">${iconSvg('plus', 16)} Tambah Panen</button>
      </div>
    </div>

    ${
      farmerProfile.verificationStatus !== 'verified'
        ? `<div class="${farmerProfile.verificationStatus === 'rejected' ? 'banner-error' : 'banner-warning'}" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
            <div>
              <strong>Status Mitra: ${escapeHtml(verBadge.label)}</strong>
              <p style="margin:4px 0 0;font-size:13px;">
                ${
                  farmerProfile.verificationStatus === 'rejected'
                    ? escapeHtml(farmerProfile.verificationNote || 'Verifikasi ditolak Admin. Perbaiki profil kebun dan hubungi Admin.')
                    : escapeHtml(farmerProfile.verificationNote || 'Kebun baru masih dalam peninjauan Admin. Anda dapat mengisi stok lebih awal, namun produk ditahan tampil di katalog pembeli sampai diverifikasi.')
                }
              </p>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="status-tag ${verBadge.tagClass}">${escapeHtml(verBadge.label)}</span>
              <button type="button" class="btn ${farmerProfile.verificationStatus === 'rejected' ? 'btn-primary' : 'btn-secondary'} btn-sm" id="btn-resubmit-verification">
                ${farmerProfile.verificationStatus === 'rejected' ? 'Perbaiki & Ajukan Ulang' : 'Perbarui Berkas Verifikasi'}
              </button>
            </div>
          </div>`
        : ''
    }

    <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;border-color:${badComplaints >= 2 ? 'var(--color-warning)' : 'var(--color-outline)'};background:${badComplaints >= 2 ? 'var(--color-warning-container)' : 'var(--color-surface)'};">
      <div style="display:flex;align-items:center;gap:12px;">
        <span class="status-tag ${badComplaints >= 2 ? 'tag-warning' : 'tag-primary'}">
          ${iconSvg('shield', 14)} Reputasi: ${badComplaints}/3 Komplain Buruk
        </span>
        <span style="font-size:13px;color:var(--color-on-surface-variant);">
          ${
            badComplaints >= 2
              ? 'Peringatan Reputasi: 1 komplain buruk lagi akan memblokir akun & memasukkan kebun ke blacklist otomatis.'
              : 'Sistem anti-penipuan aktif: akun otomatis diblokir / blacklist jika mencapai 3 komplain buruk.'
          }
        </span>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" data-go-farmer="orders">Cek Komplain Pesanan</button>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-label">Pesanan Perlu Diproses</span>
        <strong class="kpi-value tabular-nums">${newOrders.length}</strong>
        <span style="font-size:12px;color:var(--color-on-surface-variant);">Dari ${myOrders.length} total pesanan</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Total Pemasukan Tercatat</span>
        <strong class="kpi-value tabular-nums" style="color:var(--color-primary);">${formatRupiah(totalIncome)}</strong>
        <span style="font-size:12px;color:var(--color-on-surface-variant);">Buku kas kebun</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Komoditas Stok Menipis</span>
        <strong class="kpi-value tabular-nums" style="color:var(--color-warning);">${lowStock.length}</strong>
        <span style="font-size:12px;color:var(--color-on-surface-variant);">Perlu penjadwalan panen</span>
      </div>
      <div class="kpi-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <span class="kpi-label">Cuaca Kebun Hari Ini</span>
          <span class="status-tag ${isOpenMeteoLive ? 'tag-primary' : 'tag-neutral'}" style="font-size:10px;padding:1px 6px;">
            ${isOpenMeteoLive ? 'Cuaca Live' : 'Prakiraan'}
          </span>
        </div>
        <strong class="kpi-value tabular-nums">${todayWeather ? `${todayWeather.tempC}°C` : '23°C'}</strong>
        <span style="font-size:12px;color:var(--color-on-surface-variant);">
          ${todayWeather ? `${escapeHtml(todayWeather.condition)} · Hujan ${todayWeather.rainChance}%` : ''}
          ${weatherMeta?.windSpeedKmh ? ` · Angin ${weatherMeta.windSpeedKmh} km/j` : ''}
        </span>
      </div>
    </div>

    <div class="farmer-charts-grid">
      ${renderCashflowChart(transactions)}
      ${renderOrderStatusDonut(myOrders)}
      ${renderStockFreshnessDiagram(myProducts, freshnessMap)}
      ${renderWeatherTrendChart(weatherForecast)}
    </div>

    <div class="grid-2" style="align-items:start;">
      <section class="card" style="display:flex;flex-direction:column;gap:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h2 style="margin:0;font-size:18px;">Pesanan Masuk Terbaru</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-go-farmer="orders">Lihat Semua</button>
        </div>
        ${
          newOrders.length === 0
            ? `<p style="margin:0;color:var(--color-on-surface-variant);">Semua pesanan baru sudah ditangani.</p>`
            : newOrders
                .slice(0, 4)
                .map((ord) => {
                  const st = ORDER_STATUS_INFO[ord.status] || ORDER_STATUS_INFO.baru;
                  return `
                    <div class="card-subtle" style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
                      <div>
                        <div style="display:flex;align-items:center;gap:8px;">
                          <span class="font-mono" style="font-weight:700;">${escapeHtml(ord.id)}</span>
                          <span class="status-tag ${st.tagClass}">${escapeHtml(st.label)}</span>
                        </div>
                        <div style="font-size:13px;color:var(--color-on-surface-variant);margin-top:2px;">
                          ${escapeHtml(ord.buyerName)} · <span class="tabular-nums">${formatRupiah(ord.total)}</span>
                        </div>
                      </div>
                      <button type="button" class="btn btn-primary btn-sm" data-open-order-drawer="${escapeHtml(ord.id)}">Proses</button>
                    </div>
                  `;
                })
                .join('')
        }
      </section>

      <section style="display:flex;flex-direction:column;gap:16px;">
        ${
          highRiskBlock
            ? `<div class="card" style="display:flex;flex-direction:column;gap:10px;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <h2 style="margin:0;font-size:18px;">Peringatan Blok Lahan</h2>
                  <span class="status-tag tag-warning">${escapeHtml(highRiskBlock.riskLabel)}</span>
                </div>
                <strong>${escapeHtml(highRiskBlock.name)}</strong>
                <p style="margin:0;font-size:13px;color:var(--color-on-surface-variant);">${escapeHtml(highRiskBlock.advisory)}</p>
                <button type="button" class="btn btn-secondary btn-sm" data-go-farmer="weather" style="align-self:flex-start;">Buka Cuaca & Lahan</button>
              </div>`
            : ''
        }

        <div class="card" style="display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <h2 style="margin:0;font-size:18px;">Kesegaran Panen & Asisten Kebun</h2>
            <span class="status-tag ${criticalItems.length > 0 ? 'tag-error' : attentionItems.length > 0 ? 'tag-warning' : 'tag-primary'}">
              ${criticalItems.length > 0 ? `${criticalItems.length} Kritis` : attentionItems.length > 0 ? `${attentionItems.length} Perhatian` : 'Segar Terkendali'}
            </span>
          </div>
          <p style="margin:0;font-size:13px;color:var(--color-on-surface-variant);">
            ${
              criticalItems.length > 0
                ? escapeHtml(`${criticalItems.map((p) => p.name).join(', ')} tersisa ≤ 1 hari masa segar.`)
                : topAdvisory
                ? escapeHtml(`${topAdvisory.title}: ${topAdvisory.summary}`)
                : 'Semua stok panen dalam kondisi kesegaran aman.'
            }
          </p>
          <button type="button" class="btn btn-primary btn-sm" data-go-farmer="assistant" style="align-self:flex-start;">Buka Asisten Kebun</button>
        </div>

        <div class="card" style="display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <h2 style="margin:0;font-size:18px;">Ketersediaan Stok Kebun</h2>
            <button type="button" class="btn btn-ghost btn-sm" data-go-farmer="stock">Kelola Stok</button>
          </div>
          ${myProducts
            .slice(0, 4)
            .map(
              (p) => `
                <div style="display:flex;justify-content:space-between;align-items:center;font-size:14px;">
                  <span>${escapeHtml(p.name)}</span>
                  <strong class="tabular-nums">${p.stock} ${escapeHtml(p.unit)}</strong>
                </div>
              `
            )
            .join('')}
        </div>
      </section>
    </div>
  `;
}

function renderFarmerStock() {
  const { products, farmerProfile, freshnessMap = {}, gradeMap = {} } = store.appState;
  const myProducts = sortFarmerProductsByFreshnessPriority(
    products.filter((p) => p.farmerId === farmerProfile.id),
    freshnessMap
  );
  const criticalItems = myProducts.filter((p) => freshnessMap[p.id]?.status === 'kritis');
  const attentionItems = myProducts.filter((p) => freshnessMap[p.id]?.status === 'perhatian');
  const q = stockSearch.trim().toLowerCase();
  const filtered = myProducts.filter((p) => {
    const matchCat = stockCategory === 'Semua' || p.category === stockCategory;
    const matchQ = !q || p.name.toLowerCase().includes(q) || p.grade.toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  return `
    <div class="page-header">
      <div>
        <h1>Panen & Stok Komoditas</h1>
        <p class="page-subtitle">Diurutkan otomatis: panen terlama & mendekati batas kesegaran tampil paling atas</p>
      </div>
      <button type="button" id="btn-open-add-stock" class="btn btn-primary">${iconSvg('plus', 16)} Tambah Hasil Panen</button>
    </div>

    ${
      farmerProfile.verificationStatus !== 'verified'
        ? `<div class="banner-warning"><span>Penahanan tayang aktif: produk Anda belum tampil di katalog pembeli sebelum kebun diverifikasi oleh Admin.</span></div>`
        : ''
    }

    ${
      criticalItems.length > 0 || attentionItems.length > 0
        ? `<div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;border-color:${criticalItems.length > 0 ? 'var(--color-error)' : 'var(--color-warning)'};">
            <div>
              <strong>${
                criticalItems.length > 0
                  ? `${criticalItems.length} komoditas mendekati batas kesegaran (≤ 1 hari)`
                  : `${attentionItems.length} komoditas perlu diprioritaskan penjualannya`
              }</strong>
              <p style="margin:4px 0 0;font-size:13px;color:var(--color-on-surface-variant);">
                ${escapeHtml(
                  (criticalItems.length > 0 ? criticalItems : attentionItems)
                    .map((p) => p.name)
                    .join(', ')
                )}. Perbarui stok atau cek panduan simpan di Asisten Kebun.
              </p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              ${
                criticalItems[0]
                  ? `<button type="button" class="btn btn-secondary btn-sm" data-edit-stock="${escapeHtml(criticalItems[0].id)}">Edit Stok</button>`
                  : ''
              }
              <button type="button" class="btn btn-primary btn-sm" data-go-farmer="assistant">${iconSvg('book', 15)} Asisten Kebun</button>
            </div>
          </div>`
        : ''
    }

    <div class="filter-bar">
      <div class="segmented">
        ${['Semua', 'Sayur', 'Buah', 'Rempah', 'Beras & Biji']
          .map((cat) => `<button type="button" data-stock-cat="${escapeHtml(cat)}" class="${stockCategory === cat ? 'active' : ''}">${escapeHtml(cat)}</button>`)
          .join('')}
      </div>
      <input id="stock-search-input" class="input" type="search" placeholder="Cari komoditas atau grade..." value="${escapeHtml(stockSearch)}" style="max-width:280px;" />
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Komoditas</th>
            <th>Kategori & Grade</th>
            <th>Harga / Unit</th>
            <th>Tersedia</th>
            <th>Terpesan</th>
            <th>Status</th>
            <th>Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${
            filtered.length === 0
              ? `<tr><td colspan="7" style="text-align:center;padding:32px;color:var(--color-on-surface-variant);">Belum ada komoditas yang cocok.</td></tr>`
              : filtered
                  .map((p) => {
                    const isDeleting = store.confirmDeleteId === `stock-${p.id}`;
                    const fresh = freshnessMap[p.id];
                    const gradeInfo = gradeMap[p.id];
                    return `
                      <tr>
                        <td>
                          <div style="display:flex;align-items:center;gap:10px;">
                            <img src="${safeImageSrc(p.photo)}" alt="${escapeHtml(p.name)}" style="width:44px;height:44px;border-radius:8px;object-fit:cover;" />
                            <div>
                              <div style="font-weight:600;">${escapeHtml(p.name)}</div>
                              <div style="font-size:12px;color:var(--color-on-surface-variant);" class="tabular-nums">Panen ${formatShortDate(p.harvestDate)}</div>
                              ${fresh ? `<span class="status-tag ${escapeHtml(fresh.tagClass)}" style="margin-top:4px;">${escapeHtml(fresh.statusLabel)}</span>` : ''}
                              ${p.moderationStatus === 'taken_down' ? `<div style="margin-top:4px;"><span class="status-tag tag-error">Ditakedown Admin</span>${p.moderationReason ? `<div style="font-size:11px;color:var(--color-error);margin-top:2px;">${escapeHtml(p.moderationReason)}</div>` : ''}</div>` : ''}
                            </div>
                          </div>
                        </td>
                        <td>
                          <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start;">
                            <span>${escapeHtml(p.category)}</span>
                            <span class="status-tag ${getGradeTagClass(p.grade)}" style="display:inline-flex;align-items:center;gap:4px;" title="Dihitung otomatis oleh sistem">
                              ${iconSvg('lock', 11)} ${escapeHtml(p.grade)}${gradeInfo ? ` (${gradeInfo.score})` : ''}
                            </span>
                          </div>
                        </td>
                        <td class="tabular-nums">
                          <div>${formatRupiah(p.price)} / ${escapeHtml(p.unit)}</div>
                        </td>
                        <td class="tabular-nums"><strong>${p.stock} ${escapeHtml(p.unit)}</strong></td>
                        <td class="tabular-nums" style="color:var(--color-on-surface-variant);">${p.reservedStock || 0} ${escapeHtml(p.unit)}</td>
                        <td>
                          <span class="status-tag ${p.moderationStatus === 'taken_down' ? 'tag-error' : p.stock <= 0 ? 'tag-error' : p.stock <= 15 ? 'tag-warning' : 'tag-primary'}">
                            ${p.moderationStatus === 'taken_down' ? 'Ditakedown' : p.stock <= 0 ? 'Stok Habis' : p.stock <= 15 ? 'Menipis' : p.status === 'preorder' ? 'Pre-Order' : 'Ready'}
                          </span>
                        </td>
                        <td>
                          <div style="display:flex;gap:6px;flex-wrap:wrap;">
                            <button type="button" class="btn btn-subtle btn-sm" data-restock-10="${escapeHtml(p.id)}">+10</button>
                            <button type="button" class="btn btn-secondary btn-sm" data-edit-stock="${escapeHtml(p.id)}">Edit</button>
                            ${
                              isDeleting
                                ? `<button type="button" class="btn btn-danger btn-sm" data-confirm-del-stock="${escapeHtml(p.id)}">Ya, Hapus</button>
                                   <button type="button" class="btn btn-ghost btn-sm" data-cancel-del>Batal</button>`
                                : `<button type="button" class="btn btn-danger btn-sm" data-ask-del="stock-${escapeHtml(p.id)}">Hapus</button>`
                            }
                          </div>
                        </td>
                      </tr>
                    `;
                  })
                  .join('')
          }
        </tbody>
      </table>
    </div>
  `;
}

function renderFarmerOrders() {
  const { orders, farmerProfile } = store.appState;
  const { search, status } = store.farmerOrderFilters;
  const myOrders = orders.filter((o) => o.farmerId === farmerProfile.id);

  const q = search.trim().toLowerCase();
  const filtered = myOrders.filter((o) => {
    const matchStatus =
      status === 'semua' ||
      (status === 'masalah' ? ['komplain', 'dibatalkan'].includes(o.status) : o.status === status);
    const matchQ =
      !q ||
      o.id.toLowerCase().includes(q) ||
      o.buyerName.toLowerCase().includes(q) ||
      o.items.some((i) => i.productName.toLowerCase().includes(q));
    return matchStatus && matchQ;
  });

  const tabs = [
    { key: 'semua', label: 'Semua' },
    { key: 'baru', label: 'Baru' },
    { key: 'dikonfirmasi', label: 'Dikonfirmasi' },
    { key: 'dikemas', label: 'Dikemas' },
    { key: 'dikirim', label: 'Dikirim' },
    { key: 'selesai', label: 'Selesai' },
    { key: 'masalah', label: 'Komplain / Batal' },
  ];

  return `
    <div class="page-header">
      <div>
        <h1>Pesanan Masuk B2B</h1>
        <p class="page-subtitle">Proses pengiriman, pelunasan Transfer/COD/Tempo, dan resolusi komplain</p>
      </div>
      <input id="farmer-order-search" class="input" type="search" placeholder="Cari ID pesanan, pembeli, atau produk..." value="${escapeHtml(search)}" style="max-width:300px;" />
    </div>

    <div class="segmented">
      ${tabs
        .map((t) => `<button type="button" data-farmer-order-tab="${t.key}" class="${status === t.key ? 'active' : ''}">${t.label}</button>`)
        .join('')}
    </div>

    <div style="display:flex;flex-direction:column;gap:14px;">
      ${
        filtered.length === 0
          ? `<div class="card" style="text-align:center;padding:40px;"><p style="margin:0;color:var(--color-on-surface-variant);">Tidak ada pesanan sesuai filter.</p></div>`
          : filtered
              .map((ord) => {
                const st = ORDER_STATUS_INFO[ord.status] || ORDER_STATUS_INFO.baru;
                const pay = getPaymentStatusInfo(ord);
                return `
                  <article class="card" style="display:flex;flex-direction:column;gap:12px;">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;">
                      <div>
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                          <span class="font-mono" style="font-weight:700;">${escapeHtml(ord.id)}</span>
                          <span class="status-tag ${st.tagClass}">${escapeHtml(st.label)}</span>
                          <span class="status-tag ${pay.tagClass}">${escapeHtml(pay.methodLabel)} · ${escapeHtml(pay.statusLabel)}</span>
                        </div>
                        <div class="meta-line" style="margin-top:4px;">
                          <strong>${escapeHtml(ord.buyerName)}</strong>
                          <span>·</span>
                          <span>${escapeHtml(ord.buyerType)}</span>
                          <span>·</span>
                          <span class="tabular-nums">${formatShortDate(ord.deliveryDate)} (${escapeHtml(ord.timeSlot)})</span>
                        </div>
                      </div>
                      <div style="text-align:right;">
                        <strong style="font-size:18px;" class="tabular-nums">${formatRupiah(ord.total)}</strong>
                        <div style="font-size:12px;color:var(--color-on-surface-variant);" class="tabular-nums">${ord.items.length} item · ±${ord.estimatedWeightKg || 0} kg</div>
                      </div>
                    </div>

                    <div style="font-size:13px;color:var(--color-on-surface-variant);">
                      ${ord.items.map((i) => `${i.qty} ${escapeHtml(i.unit)} ${escapeHtml(i.productName)}`).join(' · ')}
                    </div>

                    ${
                      ord.paymentProofUrl || ord.deliveryProofUrl || ord.complaint
                        ? `<div style="display:flex;flex-direction:column;gap:8px;">
                            ${
                              ord.paymentProofUrl
                                ? `<div class="card-subtle" style="display:flex;align-items:center;gap:10px;font-size:12px;">
                                    <img src="${safeImageSrc(ord.paymentProofUrl)}" alt="Bukti transfer" style="width:44px;height:44px;border-radius:6px;object-fit:cover;" />
                                    <div>
                                      <strong>Bukti Pembayaran Pembeli</strong>${ord.paymentProofUploadedAt ? ` · ${formatDateTime(ord.paymentProofUploadedAt)}` : ''}<br/>
                                      <span>${escapeHtml(ord.paymentProofNote || 'Terlampir')}</span>
                                    </div>
                                  </div>`
                                : ''
                            }
                            ${
                              ord.deliveryProofUrl
                                ? `<div class="card-subtle" style="display:flex;align-items:center;gap:10px;font-size:12px;">
                                    <img src="${safeImageSrc(ord.deliveryProofUrl)}" alt="Bukti serah terima" style="width:44px;height:44px;border-radius:6px;object-fit:cover;" />
                                    <div>
                                      <strong>Serah Terima: ${escapeHtml(ord.receivedByName || '-')}</strong><br/>
                                      <span>${escapeHtml(ord.deliveryProofNote || 'Barang diterima sesuai pesanan')}</span>
                                    </div>
                                  </div>`
                                : ''
                            }
                            ${
                              ord.complaint
                                ? `<div class="banner-error" style="flex-direction:column;align-items:flex-start;gap:4px;font-size:12px;">
                                    <strong>Komplain: ${escapeHtml(ord.complaint.category)} · ${escapeHtml(ord.complaint.itemName)} (${ord.complaint.affectedQty} ${escapeHtml(ord.complaint.unit)})</strong>
                                    <span>${escapeHtml(ord.complaint.description)}</span>
                                    ${ord.complaint.adminDecision ? `<span style="color:var(--color-primary);font-weight:600;">Putusan Admin (${escapeHtml(ord.complaint.adminDecision)}): ${escapeHtml(ord.complaint.adminNote || '-')}</span>` : ''}
                                  </div>`
                                : ''
                            }
                          </div>`
                        : ''
                    }

                    <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;">
                      ${
                        (() => {
                          const waBuyer = buildWhatsAppUrl(
                            ord.buyerPhone,
                            `Halo ${ord.buyerName}, kami dari ${ord.farmerName} ingin mengonfirmasi pesanan ${ord.id}.`
                          );
                          return waBuyer
                            ? `<a href="${escapeHtml(waBuyer)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">
                                 ${iconSvg('message', 14)} WhatsApp Pembeli
                               </a>`
                            : '';
                        })()
                      }
                      ${
                        pay.paymentStatus !== 'lunas' && ord.status !== 'dibatalkan'
                          ? `<button type="button" class="btn btn-subtle btn-sm" data-mark-paid="${escapeHtml(ord.id)}">Tandai Lunas</button>`
                          : ''
                      }
                      ${
                        ['dikirim'].includes(ord.status)
                          ? `<button type="button" class="btn btn-primary btn-sm" data-open-handover="${escapeHtml(ord.id)}">Selesaikan &amp; Serah Terima</button>`
                          : ''
                      }
                      ${
                        ord.status === 'komplain'
                          ? `<button type="button" class="btn btn-danger btn-sm" data-open-resolve-complaint="${escapeHtml(ord.id)}">Selesaikan Komplain</button>`
                          : ''
                      }
                      <button type="button" class="btn btn-secondary btn-sm" data-farmer-print-invoice="${escapeHtml(ord.id)}">Cetak Invoice</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-open-order-drawer="${escapeHtml(ord.id)}">Detail &amp; Proses</button>
                    </div>
                  </article>
                `;
              })
              .join('')
      }
    </div>
  `;
}

function renderFarmerWeather() {
  const { weatherForecast, weatherMeta, fieldBlocks, weatherChecklist, gardenNotes, farmerProfile } = store.appState;
  const selectedDay = weatherForecast[store.selectedWeatherDayIdx] || weatherForecast[0];
  const isOpenMeteoLive = weatherMeta?.source === 'open_meteo';
  const alerts = weatherMeta?.alerts || [];

  return `
    <div class="page-header">
      <div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <h1>Cuaca & Pemantauan Blok Lahan</h1>
          <span class="status-tag ${isOpenMeteoLive ? 'tag-primary' : 'tag-warning'}">
            ${isOpenMeteoLive ? 'Cuaca Live' : 'Prakiraan Cadangan'}
          </span>
        </div>
        <p class="page-subtitle">
          ${iconSvg('pin', 14)} ${escapeHtml(weatherMeta?.resolvedAddress || farmerProfile.location)}
          ${weatherMeta?.lat ? ` · <span class="font-mono">${Number(weatherMeta.lat).toFixed(4)}, ${Number(weatherMeta.lng).toFixed(4)}</span>` : ''}
        </p>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button type="button" class="btn btn-secondary btn-refresh-weather" ${store.weatherLoading ? 'disabled' : ''}>
          ${iconSvg('refresh', 16)} ${store.weatherLoading ? 'Menyegarkan...' : 'Perbarui Cuaca Live'}
        </button>
        <button type="button" id="btn-open-weather-note" class="btn btn-primary">${iconSvg('plus', 16)} Catat Observasi Kebun</button>
      </div>
    </div>

    ${
      weatherMeta?.errorNote
        ? `<div class="banner-warning"><span>${escapeHtml(weatherMeta.errorNote)}</span></div>`
        : ''
    }

    ${
      alerts.length > 0
        ? `<div style="display:flex;flex-direction:column;gap:10px;">
            ${alerts
              .map((al) => {
                const safeUri = sanitizeHttpUri(al.authorityUri);
                return `
                  <div class="card" style="border-color:var(--color-error);background:var(--color-error-container);display:flex;flex-direction:column;gap:6px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                      <strong style="color:var(--color-on-error-container);">${escapeHtml(al.title)}</strong>
                      <span class="status-tag tag-error">${escapeHtml(al.severity)}</span>
                    </div>
                    ${al.description ? `<p style="margin:0;font-size:13px;color:var(--color-on-error-container);">${escapeHtml(al.description)}</p>` : ''}
                  </div>
                `;
              })
              .join('')}
          </div>`
        : ''
    }

    <div style="display:grid;grid-template-columns:repeat(5, minmax(0, 1fr));gap:12px;">
      ${weatherForecast
        .map(
          (w, idx) => `
            <button type="button" data-weather-day="${idx}" class="card" style="text-align:left;display:flex;flex-direction:column;gap:6px;${idx === store.selectedWeatherDayIdx ? 'border-color:var(--color-primary);background:var(--color-primary-container);' : ''}">
              <div style="font-weight:700;">${escapeHtml(w.day)}</div>
              <div style="font-size:12px;color:var(--color-on-surface-variant);" class="tabular-nums">${escapeHtml(w.dateLabel)}</div>
              <div style="font-size:22px;font-weight:700;" class="tabular-nums">${w.tempC}°C</div>
              <div style="font-size:12px;">Hujan ${w.rainChance}% · RH ${w.humidity}%</div>
            </button>
          `
        )
        .join('')}
    </div>

    ${
      selectedDay
        ? `<div class="card-subtle" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
            <div>
              <strong>Fokus ${escapeHtml(selectedDay.day)} (${escapeHtml(selectedDay.dateLabel)}):</strong> ${escapeHtml(selectedDay.condition)}
            </div>
            <div class="meta-line tabular-nums">
              <span>Suhu ${selectedDay.tempC}°C</span>
              <span>·</span>
              <span>Peluang Hujan ${selectedDay.rainChance}%</span>
              <span>·</span>
              <span>Kelembapan ${selectedDay.humidity}%</span>
              ${
                selectedDay.windSpeedKmh !== undefined || weatherMeta?.windSpeedKmh !== undefined
                  ? `<span>·</span><span>${iconSvg('wind', 14)} Angin ${selectedDay.windSpeedKmh ?? weatherMeta?.windSpeedKmh ?? 0} km/j (${escapeHtml(selectedDay.windDirection || weatherMeta?.windDirection || 'Tenggara')})</span>`
                  : ''
              }
            </div>
          </div>`
        : ''
    }

    <div class="grid-3">
      ${fieldBlocks
        .map(
          (b) => `
            <div class="card" style="display:flex;flex-direction:column;gap:10px;">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                <strong>${escapeHtml(b.name)}</strong>
                <span class="status-tag ${b.risk === 'high' ? 'tag-error' : b.risk === 'medium' ? 'tag-warning' : 'tag-primary'}">${escapeHtml(b.riskLabel)}</span>
              </div>
              <div style="font-size:13px;color:var(--color-on-surface-variant);">${escapeHtml(b.crops)}</div>
              <div class="meta-line tabular-nums">
                <span>Tanah ${escapeHtml(b.soilHumidity)}</span>
                <span>·</span>
                <span>${escapeHtml(b.phOrTemp)}</span>
              </div>
              <p style="margin:0;font-size:13px;">${escapeHtml(b.advisory)}</p>
            </div>
          `
        )
        .join('')}
    </div>

    <div class="grid-2" style="align-items:start;">
      <section class="card" style="display:flex;flex-direction:column;gap:12px;">
        <h2 style="margin:0;font-size:18px;">Checklist Mitigasi Cuaca</h2>
        ${weatherChecklist
          .map(
            (c) => `
              <label style="display:flex;align-items:flex-start;gap:10px;cursor:pointer;font-size:14px;">
                <input type="checkbox" data-toggle-checklist="${escapeHtml(c.id)}" ${c.checked ? 'checked' : ''} style="margin-top:3px;width:18px;height:18px;" />
                <span style="${c.checked ? 'text-decoration:line-through;color:var(--color-on-surface-variant);' : ''}">${escapeHtml(c.label)}</span>
              </label>
            `
          )
          .join('')}
      </section>

      <section class="card" style="display:flex;flex-direction:column;gap:12px;">
        <h2 style="margin:0;font-size:18px;">Catatan Lapangan Kebun</h2>
        ${
          gardenNotes.length === 0
            ? `<p style="margin:0;color:var(--color-on-surface-variant);">Belum ada catatan kebun tersimpan.</p>`
            : gardenNotes
                .map(
                  (n) => `
                    <div class="card-subtle" style="display:flex;flex-direction:column;gap:6px;">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                        <strong>${escapeHtml(n.title)}</strong>
                        <button type="button" class="btn btn-danger btn-sm" data-del-garden-note="${escapeHtml(n.id)}">Hapus</button>
                      </div>
                      <div style="font-size:12px;color:var(--color-on-surface-variant);" class="tabular-nums">${formatShortDate(n.date)}</div>
                      <p style="margin:0;font-size:13px;">${escapeHtml(n.note)}</p>
                    </div>
                  `
                )
                .join('')
        }
      </section>
    </div>
  `;
}

function renderFarmerAssistant() {
  const {
    farmerProfile,
    products,
    weatherForecast = [],
    freshnessMap = {},
    weatherAdvisories = [],
    storageGuides = [],
  } = store.appState;

  const myProducts = products.filter((p) => p.farmerId === farmerProfile.id);
  const todayWeather = weatherForecast[0];

  const rank = { kritis: 0, perhatian: 1, segar: 2, preorder: 3 };
  const evaluated = myProducts
    .map((p) => ({
      product: p,
      evalInfo: freshnessMap[p.id] || {
        status: 'segar',
        statusLabel: 'Segar',
        tagClass: 'tag-primary',
        groupLabel: p.category,
        effectiveShelfDays: 7,
        storageStandard: p.shelfLife || 'Ruang Sejuk',
        weatherFactorNote: 'Cuaca terpantau normal',
        adviceText: 'Simpan sesuai standar komoditas.',
      },
    }))
    .sort((a, b) => (rank[a.evalInfo.status] ?? 9) - (rank[b.evalInfo.status] ?? 9));

  const criticalCount = evaluated.filter((e) => e.evalInfo.status === 'kritis').length;
  const attentionCount = evaluated.filter((e) => ['kritis', 'perhatian'].includes(e.evalInfo.status)).length;
  const freshCount = evaluated.filter((e) => e.evalInfo.status === 'segar').length;
  const preorderCount = evaluated.filter((e) => e.evalInfo.status === 'preorder').length;

  const filtered = evaluated.filter(({ evalInfo }) => {
    if (store.assistantFilter === 'attention') return ['kritis', 'perhatian'].includes(evalInfo.status);
    if (store.assistantFilter === 'segar') return evalInfo.status === 'segar';
    if (store.assistantFilter === 'preorder') return evalInfo.status === 'preorder';
    return true;
  });

  const tabs = [
    { key: 'all', label: `Semua (${evaluated.length})` },
    { key: 'attention', label: `Perlu Perhatian (${attentionCount})` },
    { key: 'segar', label: `Segar Optimal (${freshCount})` },
    { key: 'preorder', label: `Pre-Order (${preorderCount})` },
  ];

  return `
    <div class="page-header">
      <div>
        <h1>Asisten Kebun & Umur Sayur</h1>
        <p class="page-subtitle">Estimasi sisa kesegaran hasil panen, cuaca live (${escapeHtml(store.appState.weatherMeta?.resolvedAddress || farmerProfile.location)}), dan standar simpan komoditas</p>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button type="button" class="btn btn-secondary btn-refresh-weather" ${store.weatherLoading ? 'disabled' : ''}>
          ${iconSvg('refresh', 16)} ${store.weatherLoading ? 'Menyegarkan...' : 'Segarkan Cuaca Live'}
        </button>
        <button type="button" class="btn btn-secondary" data-go-farmer="weather">${iconSvg('cloud', 16)} Buka Cuaca & Lahan</button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-label">Perlu Perhatian</span>
        <strong class="kpi-value tabular-nums" style="color:${criticalCount > 0 ? 'var(--color-error)' : 'var(--color-warning)'};">${attentionCount}</strong>
        <span style="font-size:12px;color:var(--color-on-surface-variant);">${criticalCount > 0 ? `${criticalCount} kritis sisa ≤ 1 hari` : 'Tidak ada komoditas kritis'}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Segar Optimal</span>
        <strong class="kpi-value tabular-nums" style="color:var(--color-primary);">${freshCount}</strong>
        <span style="font-size:12px;color:var(--color-on-surface-variant);">Masa segar aman &gt; 3 hari</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Jadwal Pre-Order</span>
        <strong class="kpi-value tabular-nums">${preorderCount}</strong>
        <span style="font-size:12px;color:var(--color-on-surface-variant);">Siap panen terjadwal</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Cuaca Kebun Hari Ini</span>
        <strong class="kpi-value tabular-nums">${todayWeather ? `${todayWeather.tempC}°C` : '22°C'}</strong>
        <span style="font-size:12px;color:var(--color-on-surface-variant);">${todayWeather ? `${escapeHtml(todayWeather.condition)} · RH ${todayWeather.humidity}%` : ''}</span>
      </div>
    </div>

    ${
      criticalCount > 0
        ? `<div class="card" style="border-color:var(--color-error);display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
            <div>
              <strong style="color:var(--color-error);">${criticalCount} Komoditas Mendekati Batas Kesegaran</strong>
              <p style="margin:4px 0 0;font-size:13px;color:var(--color-on-surface-variant);">Utamakan pengiriman pesanan masuk atau perbarui jumlah stok dan tanggal petik melalui Edit Stok.</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-assistant-filter="attention">Lihat Prioritas</button>
          </div>`
        : ''
    }

    <div class="grid-2" style="align-items:start;">
      <section class="card" style="display:flex;flex-direction:column;gap:14px;">
        <div>
          <h2 style="margin:0;font-size:18px;">Estimasi Umur Kesegaran Komoditas</h2>
          <p style="margin:4px 0 0;font-size:13px;color:var(--color-on-surface-variant);">Mode penyimpanan bawaan disesuaikan otomatis dengan cuaca lembap/hujan.</p>
        </div>

        <div class="segmented">
          ${tabs
            .map((t) => `<button type="button" data-assistant-filter="${t.key}" class="${store.assistantFilter === t.key ? 'active' : ''}">${escapeHtml(t.label)}</button>`)
            .join('')}
        </div>

        ${
          filtered.length === 0
            ? `<p style="margin:0;color:var(--color-on-surface-variant);padding:16px 0;">Tidak ada komoditas pada filter ini.</p>`
            : filtered
                .map(
                  ({ product, evalInfo }) => `
                    <article class="card-subtle" style="display:flex;flex-direction:column;gap:10px;">
                      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
                        <div style="display:flex;gap:10px;align-items:center;">
                          <img src="${safeImageSrc(product.photo)}" alt="${escapeHtml(product.name)}" style="width:48px;height:48px;border-radius:8px;object-fit:cover;" />
                          <div>
                            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                              <strong>${escapeHtml(product.name)}</strong>
                              <span class="status-tag ${escapeHtml(evalInfo.tagClass)}">${escapeHtml(evalInfo.statusLabel)}</span>
                            </div>
                            <div style="font-size:12px;color:var(--color-on-surface-variant);margin-top:2px;" class="tabular-nums">
                              ${escapeHtml(evalInfo.groupLabel)} · Stok ${product.stock} ${escapeHtml(product.unit)} · ${product.status === 'preorder' ? 'Jadwal Panen' : 'Petik'} ${formatShortDate(product.harvestDate)}
                            </div>
                          </div>
                        </div>
                        <button type="button" class="btn btn-secondary btn-sm" data-edit-stock="${escapeHtml(product.id)}">Edit Stok</button>
                      </div>

                      <div class="grid-2" style="gap:8px;font-size:12px;">
                        <div style="padding:8px 10px;border-radius:8px;background:var(--color-surface);border:1px solid var(--color-outline);">
                          <strong>Standar Simpan:</strong> ${escapeHtml(evalInfo.storageStandard)} (maks. ${evalInfo.effectiveShelfDays} hari)
                        </div>
                        <div style="padding:8px 10px;border-radius:8px;background:var(--color-surface);border:1px solid var(--color-outline);">
                          <strong>Cuaca:</strong> ${escapeHtml(evalInfo.weatherFactorNote)}
                        </div>
                      </div>

                      <p style="margin:0;font-size:13px;"><strong>Saran Kebun:</strong> ${escapeHtml(evalInfo.adviceText)}</p>
                    </article>
                  `
                )
                .join('')
        }
      </section>

      <section style="display:flex;flex-direction:column;gap:16px;">
        <div class="card" style="display:flex;flex-direction:column;gap:12px;">
          <div>
            <h2 style="margin:0;font-size:18px;">Rekomendasi Cuaca & Lahan</h2>
            <p style="margin:4px 0 0;font-size:13px;color:var(--color-on-surface-variant);">Langkah panen & perawatan dari prakiraan 5 hari kebun.</p>
          </div>

          ${weatherAdvisories
            .map(
              (adv) => `
                <div class="card-subtle" style="display:flex;flex-direction:column;gap:8px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                    <span class="status-tag ${escapeHtml(adv.tagClass)}">${escapeHtml(adv.priorityLabel)}</span>
                    ${
                      adv.relatedCommodities?.length
                        ? `<span style="font-size:11px;color:var(--color-on-surface-variant);">${escapeHtml(adv.relatedCommodities.join(' · '))}</span>`
                        : ''
                    }
                  </div>
                  <strong>${escapeHtml(adv.title)}</strong>
                  <p style="margin:0;font-size:13px;color:var(--color-on-surface-variant);">${escapeHtml(adv.summary)}</p>
                  <ul style="margin:0;padding-left:18px;font-size:13px;display:flex;flex-direction:column;gap:4px;">
                    ${(adv.actionItems || []).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
                  </ul>
                </div>
              `
            )
            .join('')}
        </div>

        <div class="card" style="display:flex;flex-direction:column;gap:10px;">
          <h2 style="margin:0;font-size:18px;">Panduan Simpan Bawaan</h2>
          ${storageGuides
            .map(
              (g) => `
                <div class="card-subtle" style="display:flex;flex-direction:column;gap:4px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                    <strong>${escapeHtml(g.groupLabel)}</strong>
                    <span style="font-size:12px;color:var(--color-primary);font-weight:600;" class="tabular-nums">Standar ${g.baseShelfDays} hari</span>
                  </div>
                  <div style="font-size:12px;color:var(--color-on-surface-variant);" class="tabular-nums">Suhu ${escapeHtml(g.idealTemp)} · Kelembapan ${escapeHtml(g.idealHumidity)}</div>
                  <p style="margin:2px 0 0;font-size:13px;">${escapeHtml(g.packagingGuide)}</p>
                </div>
              `
            )
            .join('')}
        </div>
      </section>
    </div>
  `;
}

function filterTransactionsByPeriod(transactions = [], period = 'all') {
  if (period === 'all') return transactions;
  const days = period === '7d' ? 7 : 30;
  const cutoff = new Date();
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setDate(cutoff.getDate() - days);
  return transactions.filter((t) => {
    const dt = new Date(`${String(t.date || '').slice(0, 10)}T00:00:00`);
    return !Number.isNaN(dt.getTime()) && dt >= cutoff;
  });
}

function renderFarmerFinance() {
  const { transactions } = store.appState;
  const inPeriod = filterTransactionsByPeriod(transactions, financePeriod);
  const totalIncome = inPeriod.filter((t) => t.type === 'income').reduce((a, b) => a + b.amount, 0);
  const totalExpense = inPeriod.filter((t) => t.type === 'expense').reduce((a, b) => a + b.amount, 0);
  const net = totalIncome - totalExpense;
  const periodLabel = financePeriod === '7d' ? '7 Hari Terakhir' : financePeriod === '30d' ? '30 Hari Terakhir' : 'Semua Periode';

  const filtered = inPeriod.filter((t) => store.financeFilter === 'all' || t.type === store.financeFilter);

  return `
    <div class="page-header">
      <div>
        <h1>Keuangan &amp; Buku Kas Kebun</h1>
        <p class="page-subtitle">Gabungan pemasukan pesanan otomatis dan catatan kas manual petani (${periodLabel})</p>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button type="button" id="btn-export-csv" class="btn btn-secondary">${iconSvg('download', 16)} Export CSV</button>
        <button type="button" id="btn-open-add-tx" class="btn btn-primary">${iconSvg('plus', 16)} Catat Transaksi</button>
      </div>
    </div>

    <div class="kpi-grid" style="grid-template-columns:repeat(3, minmax(0, 1fr));">
      <div class="kpi-card">
        <span class="kpi-label">Total Pemasukan (${periodLabel})</span>
        <strong class="kpi-value tabular-nums" style="color:var(--color-primary);">${formatRupiah(totalIncome)}</strong>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Total Pengeluaran (${periodLabel})</span>
        <strong class="kpi-value tabular-nums" style="color:var(--color-error);">${formatRupiah(totalExpense)}</strong>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Laba Bersih (${periodLabel})</span>
        <strong class="kpi-value tabular-nums">${net < 0 ? '-' : ''}${formatRupiah(net)}</strong>
      </div>
    </div>

    ${renderCashflowChart(inPeriod)}

    <div class="filter-bar">
      <div class="segmented">
        <button type="button" data-fin-filter="all" class="${store.financeFilter === 'all' ? 'active' : ''}">Semua</button>
        <button type="button" data-fin-filter="income" class="${store.financeFilter === 'income' ? 'active' : ''}">Pemasukan</button>
        <button type="button" data-fin-filter="expense" class="${store.financeFilter === 'expense' ? 'active' : ''}">Pengeluaran</button>
      </div>
      <div class="segmented">
        <button type="button" data-fin-period="all" class="${financePeriod === 'all' ? 'active' : ''}">Semua Periode</button>
        <button type="button" data-fin-period="7d" class="${financePeriod === '7d' ? 'active' : ''}">7 Hari</button>
        <button type="button" data-fin-period="30d" class="${financePeriod === '30d' ? 'active' : ''}">30 Hari</button>
      </div>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Tanggal</th>
            <th>Kategori</th>
            <th>Keterangan</th>
            <th>Tipe</th>
            <th>Nominal</th>
            <th>Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${
            filtered.length === 0
              ? `<tr><td colspan="6" style="text-align:center;padding:32px;color:var(--color-on-surface-variant);">Belum ada catatan transaksi.</td></tr>`
              : filtered
                  .map((tx) => {
                    const isDeleting = store.confirmDeleteId === `tx-${tx.id}`;
                    return `
                      <tr>
                        <td class="tabular-nums">${formatShortDate(tx.date)}</td>
                        <td><strong>${escapeHtml(tx.category)}</strong></td>
                        <td>
                          ${escapeHtml(tx.note)}
                          ${tx.linkedRef ? `<span class="font-mono" style="font-size:12px;color:var(--color-primary);">(${escapeHtml(tx.linkedRef)})</span>` : ''}
                        </td>
                        <td>
                          <span class="status-tag ${tx.type === 'income' ? 'tag-primary' : 'tag-error'}">
                            ${tx.type === 'income' ? 'Pemasukan' : 'Pengeluaran'}
                          </span>
                        </td>
                        <td class="tabular-nums"><strong>${tx.type === 'income' ? '+' : '-'}${formatRupiah(tx.amount)}</strong></td>
                        <td>
                          ${
                            tx.isAutoFromOrder
                              ? `<span style="font-size:12px;color:var(--color-on-surface-variant);">Otomatis Pesanan</span>`
                              : `<div style="display:flex;gap:6px;">
                                  <button type="button" class="btn btn-secondary btn-sm" data-edit-tx="${escapeHtml(tx.id)}">Edit</button>
                                  ${
                                    isDeleting
                                      ? `<button type="button" class="btn btn-danger btn-sm" data-confirm-del-tx="${escapeHtml(tx.id)}">Ya, Hapus</button>
                                         <button type="button" class="btn btn-ghost btn-sm" data-cancel-del>Batal</button>`
                                      : `<button type="button" class="btn btn-danger btn-sm" data-ask-del="tx-${escapeHtml(tx.id)}">Hapus</button>`
                                  }
                                </div>`
                          }
                        </td>
                      </tr>
                    `;
                  })
                  .join('')
          }
        </tbody>
      </table>
    </div>
  `;
}

export function bindFarmerEvents(rerender) {
  document.querySelectorAll('[data-go-farmer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.farmerPage = btn.dataset.goFarmer;
      rerender();
    });
  });

  const editProfileBtn = document.getElementById('btn-edit-farm-profile');
  if (editProfileBtn) editProfileBtn.addEventListener('click', () => openModal('farmer-profile'));

  const resubmitBtn = document.getElementById('btn-resubmit-verification');
  if (resubmitBtn) resubmitBtn.addEventListener('click', () => openModal('farmer-resubmit-verification'));

  document.querySelectorAll('.btn-refresh-weather').forEach((btn) => {
    btn.addEventListener('click', () => {
      refreshLiveWeather('', true);
    });
  });

  const addStockDash = document.getElementById('btn-dash-add-stock');
  if (addStockDash) addStockDash.addEventListener('click', () => openModal('stock-form'));

  const addStockBtn = document.getElementById('btn-open-add-stock');
  if (addStockBtn) addStockBtn.addEventListener('click', () => openModal('stock-form'));

  document.querySelectorAll('[data-stock-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stockCategory = btn.dataset.stockCat;
      rerender();
    });
  });

  const stockSearchEl = document.getElementById('stock-search-input');
  if (stockSearchEl) {
    stockSearchEl.addEventListener('input', (e) => {
      const pos = e.target.selectionStart || e.target.value.length;
      stockSearch = e.target.value;
      rerender();
      const el = document.getElementById('stock-search-input');
      if (el) {
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  }

  document.querySelectorAll('[data-restock-10]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await mutateState(`/api/products/${btn.dataset.restock10}/stock`, {
        method: 'PATCH',
        body: JSON.stringify({ delta: 10 }),
      }, 'Stok bertambah +10 unit.');
    });
  });

  document.querySelectorAll('[data-edit-stock]').forEach((btn) => {
    btn.addEventListener('click', () => openModal('stock-form', btn.dataset.editStock));
  });

  document.querySelectorAll('[data-ask-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.confirmDeleteId = btn.dataset.askDel;
      rerender();
    });
  });

  document.querySelectorAll('[data-cancel-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.confirmDeleteId = null;
      rerender();
    });
  });

  document.querySelectorAll('[data-confirm-del-stock]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      store.confirmDeleteId = null;
      await mutateState(`/api/products/${btn.dataset.confirmDelStock}`, { method: 'DELETE' }, 'Produk dinonaktifkan dari katalog.');
    });
  });

  const ordSearchEl = document.getElementById('farmer-order-search');
  if (ordSearchEl) {
    ordSearchEl.addEventListener('input', (e) => {
      const pos = e.target.selectionStart || e.target.value.length;
      store.farmerOrderFilters.search = e.target.value;
      rerender();
      const el = document.getElementById('farmer-order-search');
      if (el) {
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  }

  document.querySelectorAll('[data-farmer-print-invoice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ord = (store.appState?.orders || []).find((o) => o.id === btn.dataset.farmerPrintInvoice);
      const ok = printOrderInvoice(ord);
      if (!ok) showToast('Izinkan jendela popup browser untuk mencetak invoice.', 'error');
    });
  });

  document.querySelectorAll('[data-farmer-order-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.farmerOrderFilters.status = btn.dataset.farmerOrderTab;
      rerender();
    });
  });

  document.querySelectorAll('[data-open-order-drawer]').forEach((btn) => {
    btn.addEventListener('click', () => openDrawer('order-detail', btn.dataset.openOrderDrawer));
  });

  document.querySelectorAll('[data-open-resolve-complaint]').forEach((btn) => {
    btn.addEventListener('click', () => openModal('resolve-complaint', btn.dataset.openResolveComplaint));
  });

  document.querySelectorAll('[data-open-handover]').forEach((btn) => {
    btn.addEventListener('click', () => openModal('complete-handover', btn.dataset.openHandover));
  });

  document.querySelectorAll('[data-mark-paid]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await mutateState(`/api/orders/${btn.dataset.markPaid}/mark-paid`, { method: 'POST' }, 'Pesanan ditandai lunas.');
    });
  });

  document.querySelectorAll('[data-weather-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.selectedWeatherDayIdx = Number(btn.dataset.weatherDay) || 0;
      rerender();
    });
  });

  document.querySelectorAll('[data-assistant-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.assistantFilter = btn.dataset.assistantFilter || 'all';
      rerender();
    });
  });

  document.querySelectorAll('[data-toggle-checklist]').forEach((cb) => {
    cb.addEventListener('change', () => {
      toggleLocalWeatherChecklist(cb.dataset.toggleChecklist);
    });
  });

  const openWeatherModalBtn = document.getElementById('btn-open-weather-note');
  if (openWeatherModalBtn) openWeatherModalBtn.addEventListener('click', () => openModal('weather-note'));

  document.querySelectorAll('[data-del-garden-note]').forEach((btn) => {
    btn.addEventListener('click', () => {
      deleteLocalGardenNote(btn.dataset.delGardenNote);
    });
  });

  document.querySelectorAll('[data-fin-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.financeFilter = btn.dataset.finFilter;
      rerender();
    });
  });

  document.querySelectorAll('[data-fin-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      financePeriod = btn.dataset.finPeriod || 'all';
      rerender();
    });
  });

  const exportCsvBtn = document.getElementById('btn-export-csv');
  if (exportCsvBtn) {
    exportCsvBtn.addEventListener('click', async () => {
      try {
        const res = await apiRequest('/api/transactions/export-csv');
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'buku-kas-kebun.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast('Buku kas berhasil diunduh.');
      } catch (err) {
        showToast(err.message || 'Gagal mengekspor CSV.', 'error');
      }
    });
  }

  const openTxBtn = document.getElementById('btn-open-add-tx');
  if (openTxBtn) openTxBtn.addEventListener('click', () => openModal('finance-form'));

  document.querySelectorAll('[data-edit-tx]').forEach((btn) => {
    btn.addEventListener('click', () => openModal('finance-form', btn.dataset.editTx));
  });

  document.querySelectorAll('[data-confirm-del-tx]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      store.confirmDeleteId = null;
      await mutateState(`/api/transactions/${btn.dataset.confirmDelTx}`, { method: 'DELETE' }, 'Transaksi keuangan dihapus.');
    });
  });
}
