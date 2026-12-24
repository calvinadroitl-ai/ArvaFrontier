import {
  escapeHtml,
  formatDateTime,
  formatRupiah,
  formatShortDate,
  getPaymentStatusInfo,
  ORDER_STATUS_INFO,
} from './utils.js';

export function printOrderInvoice(ord) {
  if (!ord) return false;
  const st = ORDER_STATUS_INFO[ord.status] || { label: ord.status };
  const pay = getPaymentStatusInfo(ord);
  const logoUrl = `${window.location.origin}/assets/images/temutani-logo.svg`;
  const printedAt = formatDateTime(new Date().toISOString());

  const rowsHtml = (ord.items || [])
    .map((item, idx) => {
      const lineTotal = Number(item.qty || 0) * Number(item.price || 0);
      return `
        <tr>
          <td class="num">${idx + 1}</td>
          <td><strong>${escapeHtml(item.productName || item.name || '-')}</strong></td>
          <td class="num">${Number(item.qty || 0)} ${escapeHtml(item.unit || 'kg')}</td>
          <td class="num">${formatRupiah(item.price || 0)}</td>
          <td class="num"><strong>${formatRupiah(lineTotal)}</strong></td>
        </tr>
      `;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Invoice ${escapeHtml(ord.id)} | ArvaFrontier</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px;
      font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: #132219;
      background: #F4F7F4;
      font-size: 13.5px;
      line-height: 1.5;
    }
    .toolbar {
      max-width: 820px;
      margin: 0 auto 16px;
      display: flex;
      justify-content: flex-end;
      gap: 10px;
    }
    .toolbar button {
      padding: 10px 18px;
      border-radius: 10px;
      font-weight: 600;
      font-size: 13.5px;
      cursor: pointer;
      border: 1px solid #C8D4CC;
      background: #FFFFFF;
      color: #132219;
    }
    .toolbar button.primary {
      background: #185136;
      border-color: #185136;
      color: #FFFFFF;
    }
    .sheet {
      max-width: 820px;
      margin: 0 auto;
      background: #FFFFFF;
      border: 1px solid #DCE4DE;
      border-radius: 16px;
      padding: 34px 36px;
      box-shadow: 0 12px 32px rgba(18, 56, 37, 0.08);
    }
    .head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 20px;
      padding-bottom: 20px;
      border-bottom: 2px solid #185136;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .brand img { width: 44px; height: 44px; object-fit: contain; }
    .brand h1 { margin: 0; font-size: 22px; color: #185136; }
    .brand p { margin: 2px 0 0; font-size: 12px; color: #4A5B50; }
    .inv-meta { text-align: right; }
    .inv-code { font-family: ui-monospace, monospace; font-size: 18px; font-weight: 700; color: #132219; }
    .badge {
      display: inline-block;
      margin-top: 6px;
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 700;
      background: #E6F2EB;
      color: #185136;
    }
    .parties {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 18px;
      margin: 22px 0;
    }
    .party-box {
      padding: 14px 16px;
      border: 1px solid #E2E8E3;
      border-radius: 12px;
      background: #FAFBF9;
    }
    .party-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #185136;
      margin-bottom: 6px;
    }
    .meta-strip {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
      margin-bottom: 22px;
      padding: 12px 16px;
      border-radius: 10px;
      background: #F1F6F2;
      font-size: 12.5px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 20px;
    }
    th {
      text-align: left;
      padding: 10px 12px;
      background: #185136;
      color: #FFFFFF;
      font-size: 12px;
      font-weight: 600;
    }
    th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }
    td {
      padding: 11px 12px;
      border-bottom: 1px solid #E6ECE7;
    }
    .totals {
      margin-left: auto;
      width: 320px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .totals-row {
      display: flex;
      justify-content: space-between;
      font-size: 13.5px;
      font-variant-numeric: tabular-nums;
    }
    .totals-grand {
      margin-top: 6px;
      padding-top: 10px;
      border-top: 2px solid #185136;
      font-size: 17px;
      font-weight: 700;
      color: #185136;
    }
    .footer-note {
      margin-top: 28px;
      padding-top: 14px;
      border-top: 1px solid #E2E8E3;
      display: flex;
      justify-content: space-between;
      gap: 16px;
      font-size: 11.5px;
      color: #54645A;
    }
    @media print {
      body { background: #FFFFFF; padding: 0; }
      .toolbar { display: none !important; }
      .sheet { border: 0; box-shadow: none; padding: 12px; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button type="button" onclick="window.close()">Tutup</button>
    <button type="button" class="primary" onclick="window.print()">Cetak / Simpan PDF</button>
  </div>
  <div class="sheet">
    <div class="head">
      <div class="brand">
        <img src="${escapeHtml(logoUrl)}" alt="ArvaFrontier" />
        <div>
          <h1>ArvaFrontier</h1>
          <p>Pasar B2B Hasil Panen Segar</p>
        </div>
      </div>
      <div class="inv-meta">
        <div style="font-size:11px;font-weight:700;color:#4A5B50;letter-spacing:0.05em;">INVOICE &amp; NOTA PESANAN</div>
        <div class="inv-code">INV-${escapeHtml(ord.id)}</div>
        <div class="badge">${escapeHtml(st.label)} · ${escapeHtml(pay.statusLabel)}</div>
      </div>
    </div>

    <div class="parties">
      <div class="party-box">
        <div class="party-title">Pemasok (Mitra Kebun)</div>
        <div><strong>${escapeHtml(ord.farmerName || '-')}</strong></div>
        <div>Telp/WA: ${escapeHtml(ord.farmerPhone || '-')}</div>
      </div>
      <div class="party-box">
        <div class="party-title">Pembeli (Mitra Bisnis B2B)</div>
        <div><strong>${escapeHtml(ord.buyerName || '-')}</strong> (${escapeHtml(ord.buyerType || 'Buyer B2B')})</div>
        <div>Telp/WA: ${escapeHtml(ord.buyerPhone || '-')}</div>
        <div>Alamat: ${escapeHtml(ord.address || '-')}</div>
      </div>
    </div>

    <div class="meta-strip">
      <div><strong>Jadwal Kirim:</strong><br/>${formatShortDate(ord.deliveryDate)} (${escapeHtml(ord.timeSlot || '-')})</div>
      <div><strong>Metode &amp; Pembayaran:</strong><br/>${ord.fulfillmentMethod === 'pickup' ? 'Ambil Sendiri' : 'Pengiriman'} · ${escapeHtml(pay.methodLabel)}</div>
      <div>
        <strong>${ord.tempoDueDate ? 'Jatuh Tempo 14 Hari:' : 'Estimasi Berat:'}</strong><br/>
        ${ord.tempoDueDate ? formatShortDate(ord.tempoDueDate) : `±${Number(ord.estimatedWeightKg || 0)} kg`}
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th class="num" style="width:44px;">No</th>
          <th>Komoditas</th>
          <th class="num">Jumlah</th>
          <th class="num">Harga Satuan</th>
          <th class="num">Subtotal</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="totals">
      <div class="totals-row"><span>Subtotal Komoditas</span><span>${formatRupiah(ord.subtotal || 0)}</span></div>
      <div class="totals-row"><span>Ongkos Kirim</span><span>${Number(ord.shippingFee || 0) === 0 ? 'Gratis' : formatRupiah(ord.shippingFee)}</span></div>
      <div class="totals-row totals-grand"><span>Total Tagihan</span><span>${formatRupiah(ord.total || 0)}</span></div>
    </div>

    ${
      ord.receivedByName
        ? `<div style="margin-top:18px;padding:12px 14px;border-radius:10px;background:#E6F2EB;font-size:12.5px;">
            <strong>Konfirmasi Serah Terima:</strong> Diterima oleh <strong>${escapeHtml(ord.receivedByName)}</strong>${ord.deliveryProofNote ? ` (${escapeHtml(ord.deliveryProofNote)})` : ''}.
          </div>`
        : ''
    }

    ${
      ord.notes
        ? `<div style="margin-top:12px;font-size:12.5px;color:#4A5B50;"><strong>Catatan Pesanan:</strong> ${escapeHtml(ord.notes)}</div>`
        : ''
    }

    <div class="footer-note">
      <span>Dicetak dari ArvaFrontier pada ${escapeHtml(printedAt)}</span>
      <span>Dokumen nota transaksi B2B resmi</span>
    </div>
  </div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=900,height=780');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}
