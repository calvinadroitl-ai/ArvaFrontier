import { uploadRegistrationVerificationPhoto } from '../api.js';
import { authenticateSession, showToast, store } from '../state.js';
import { escapeHtml, iconSvg, safeImageSrc } from '../utils.js';

let authTab = 'login'; // 'login' | 'register' | 'admin'
let loginRole = 'petani';
let regRole = 'petani';
let regDraftPhotos = {
  ktp: '',
  farm: '',
  supporting: '',
};
let regDraftPreviews = {
  ktp: '',
  farm: '',
  supporting: '',
};

export function renderAuthPage() {
  const accounts = (store.demoAccounts || []).filter((a) => a.role === loginRole);
  return `
    <div class="auth-shell">
      <section class="auth-hero">
        <div class="brand-lockup" style="color:var(--color-sidebar-text);">
          <span class="brand-mark" style="width:44px;height:44px;"><img src="assets/images/temutani-logo.svg" alt="Logo ArvaFrontier" width="44" height="44" /></span>
          <span>ArvaFrontier</span>
        </div>

        <div style="display:flex;flex-direction:column;gap:14px;max-width:520px;">
          <span class="auth-hero-kicker">Pasar Agribisnis B2B Terverifikasi</span>
          <h1>Pasar Hasil Panen B2B Langsung dari Kebun Mitra ke Dapur Bisnis Anda</h1>
          <p style="margin:0;color:var(--color-sidebar-muted);font-size:15px;line-height:1.65;">
            Belanja hasil panen segar langsung dari kebun mitra terverifikasi dengan pasokan terjamin, jadwal kirim teratur, dan fasilitas Tempo 14 Hari untuk kebutuhan dapur bisnis Anda.
          </p>
        </div>

        <div class="auth-hero-grid">
          <div class="auth-hero-stat">
            <div style="font-size:18px;font-weight:700;color:var(--color-sidebar-text);">Panen Segar</div>
            <div style="font-size:12px;color:var(--color-sidebar-muted);">Seleksi Mutu &amp; Stok Akurat</div>
          </div>
          <div class="auth-hero-stat">
            <div style="font-size:18px;font-weight:700;color:var(--color-sidebar-text);">Terverifikasi</div>
            <div style="font-size:12px;color:var(--color-sidebar-muted);">Mitra Kebun &amp; Bisnis Resmi</div>
          </div>
          <div class="auth-hero-stat">
            <div style="font-size:18px;font-weight:700;color:var(--color-sidebar-text);">Tempo 14 Hari</div>
            <div style="font-size:12px;color:var(--color-sidebar-muted);">Pembayaran Fleksibel B2B</div>
          </div>
        </div>
      </section>

      <section class="auth-panel">
        <div class="auth-box ${authTab === 'register' && regRole === 'petani' ? 'auth-box-wide' : ''}">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;margin-bottom:18px;gap:12px;">
            <div>
              <h2 style="margin:0;font-size:20px;">Akses Platform ArvaFrontier</h2>
              <p style="margin:4px 0 0;font-size:13px;color:var(--color-on-surface-variant);">
                Masuk atau daftarkan kebun dan usaha bisnis Anda
              </p>
            </div>
            <div class="segmented">
              <button type="button" data-auth-tab="login" class="${authTab === 'login' ? 'active' : ''}">Masuk</button>
              <button type="button" data-auth-tab="register" class="${authTab === 'register' ? 'active' : ''}">Daftar</button>
              <button type="button" data-auth-tab="admin" class="${authTab === 'admin' ? 'active' : ''}">Masuk Admin</button>
            </div>
          </div>

          ${store.apiError ? `<div class="banner-error" style="margin-bottom:16px;"><span>${escapeHtml(store.apiError)}</span></div>` : ''}

          ${
            authTab === 'login'
              ? renderLoginTab(accounts)
              : authTab === 'register'
              ? renderRegisterTab()
              : renderAdminTab()
          }
        </div>
      </section>
    </div>
  `;
}

function renderLoginTab(accounts) {
  const defaultPlaceholderEmail = loginRole === 'petani' ? 'petani@kebunharmoni.id' : 'buyer@dapurpagi.id';
  return `
    <form id="form-login-account" style="display:flex;flex-direction:column;gap:14px;">
      <div class="field">
        <label>Peran Akun</label>
        <div class="role-switch">
          <button type="button" data-login-role="petani" class="${loginRole === 'petani' ? 'active' : ''}">Petani / Kebun</button>
          <button type="button" data-login-role="buyer" class="${loginRole === 'buyer' ? 'active' : ''}">Pembeli Bisnis</button>
        </div>
      </div>

      <div class="field">
        <label for="login-email">Email Akun</label>
        <input id="login-email" name="email" class="input" type="email" placeholder="${escapeHtml(defaultPlaceholderEmail)}" list="login-email-hints" autocomplete="username" required />
        <datalist id="login-email-hints">
          ${accounts.map((a) => `<option value="${escapeHtml(a.email)}">${escapeHtml(a.businessName)} (${escapeHtml(a.verificationStatus)})</option>`).join('')}
        </datalist>
      </div>

      <div class="field">
        <label for="login-password">Kata Sandi</label>
        <input id="login-password" name="password" class="input" type="password" placeholder="Masukkan kata sandi akun" autocomplete="current-password" required />
      </div>

      ${
        loginRole === 'petani'
          ? `<div class="field">
              <label for="login-location">Lokasi Kebun / Kecamatan (Opsional untuk Cuaca Live)</label>
              <input id="login-location" name="location" class="input" type="text" placeholder="Kosongkan untuk memakai alamat kebun tersimpan" />
            </div>`
          : ''
      }

      <button type="submit" class="btn btn-primary" style="width:100%;">
        ${iconSvg('lock', 16)} Masuk ke Akun ${loginRole === 'petani' ? 'Petani' : 'Pembeli'}
      </button>
    </form>
  `;
}

function renderVerificationUploadField(slotKey, label, hint, required = true) {
  const currentUrl = regDraftPhotos[slotKey] || '';
  const previewUrl = regDraftPreviews[slotKey] || currentUrl;
  const hasPhoto = Boolean(currentUrl);
  return `
    <div class="verif-upload-row" data-verif-slot="${escapeHtml(slotKey)}">
      <div class="verif-upload-thumb" id="verif-thumb-${escapeHtml(slotKey)}">
        ${
          hasPhoto
            ? `<img src="${safeImageSrc(previewUrl)}" alt="${escapeHtml(label)}" />`
            : `<span class="verif-upload-placeholder">${iconSvg('upload', 18)}</span>`
        }
      </div>
      <div style="flex:1;min-width:0;">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <strong style="font-size:13px;">${escapeHtml(label)}</strong>
          <span class="status-tag ${hasPhoto ? 'tag-primary' : required ? 'tag-warning' : 'tag-neutral'}" id="verif-status-${escapeHtml(slotKey)}">
            ${hasPhoto ? 'Terunggah' : required ? 'Wajib' : 'Opsional'}
          </span>
        </div>
        <div style="font-size:12px;color:var(--color-on-surface-variant);margin-top:2px;">${escapeHtml(hint)}</div>
      </div>
      <label class="btn btn-secondary btn-sm" style="cursor:pointer;flex-shrink:0;">
        ${iconSvg('upload', 14)} <span id="verif-btn-label-${escapeHtml(slotKey)}">${hasPhoto ? 'Ganti' : 'Unggah'}</span>
        <input type="file" data-verif-file="${escapeHtml(slotKey)}" accept="image/jpeg,image/png,image/webp" hidden />
      </label>
      <input type="hidden" id="verif-url-${escapeHtml(slotKey)}" name="${escapeHtml(slotKey)}_photo_url" value="${escapeHtml(currentUrl)}" />
    </div>
  `;
}

function renderRegisterTab() {
  const isFarmer = regRole === 'petani';
  return `
    <form id="form-register-account" style="display:flex;flex-direction:column;gap:14px;">
      <div class="field">
        <label>Daftar Sebagai</label>
        <div class="role-switch">
          <button type="button" data-reg-role="petani" class="${isFarmer ? 'active' : ''}">Petani / Kebun</button>
          <button type="button" data-reg-role="buyer" class="${!isFarmer ? 'active' : ''}">Pembeli Bisnis</button>
        </div>
      </div>

      <div class="card-subtle" style="font-size:12px;color:var(--color-on-surface-variant);line-height:1.5;">
        ${
          isFarmer
            ? '<strong style="color:var(--color-on-surface);">Verifikasi Ketat Mitra Kebun:</strong> Lengkapi identitas KTP, profil lahan, rekening pencairan, serta foto bukti kebun &amp; KTP. Seluruh data akan diperiksa Admin sebelum katalog dapat tayang ke pembeli.'
            : 'Pembeli baru langsung dapat memesan Transfer/COD. Fasilitas Tempo 14 Hari aktif setelah disetujui Admin.'
        }
      </div>

      <div id="reg-inline-error" class="banner-error" style="display:none;font-size:13px;"></div>

      ${
        isFarmer
          ? `
        <div class="form-section-title">1. Identitas Penanggung Jawab &amp; Akun</div>
        <div class="grid-2" style="gap:10px;">
          <div class="field">
            <label for="reg-name">Nama Lengkap Sesuai KTP *</label>
            <input id="reg-name" name="name" class="input" placeholder="Contoh: Budi Santoso" required />
          </div>
          <div class="field">
            <label for="reg-nik">NIK KTP (16 Digit) *</label>
            <input id="reg-nik" name="nik" class="input font-mono" inputmode="numeric" maxlength="16" pattern="[0-9]{16}" placeholder="3204xxxxxxxxxxxx" required />
          </div>
        </div>
        <div class="grid-2" style="gap:10px;">
          <div class="field">
            <label for="reg-phone">Nomor Telepon / WhatsApp Aktif *</label>
            <input id="reg-phone" name="phone" class="input" placeholder="0812-3456-7890" required />
          </div>
          <div class="field">
            <label for="reg-email">Email Akun *</label>
            <input id="reg-email" name="email" type="email" class="input" placeholder="petani@kebunanda.id" required />
          </div>
        </div>
        <div class="field">
          <label for="reg-password">Kata Sandi (minimal 6 karakter) *</label>
          <input id="reg-password" name="password" type="password" class="input" minlength="6" placeholder="Buat kata sandi yang aman" required />
        </div>

        <div class="form-section-title">2. Profil &amp; Legalitas Lahan Kebun</div>
        <div class="grid-2" style="gap:10px;">
          <div class="field">
            <label for="reg-business">Nama Kebun / Kelompok Tani *</label>
            <input id="reg-business" name="business_name" class="input" placeholder="Contoh: Kebun Makmur Lembang" required />
          </div>
          <div class="field">
            <label for="reg-farm-category">Jenis / Kategori Pertanian *</label>
            <select id="reg-farm-category" name="farm_category" class="select" required>
              <option value="Pertanian Organik">Pertanian Organik</option>
              <option value="Hidroponik">Hidroponik / Greenhouse</option>
              <option value="Hortikultura">Hortikultura (Sayur &amp; Buah)</option>
              <option value="Rempah Nusantara">Rempah &amp; Rimpang</option>
              <option value="Padi &amp; Beras">Padi, Beras &amp; Biji-bijian</option>
              <option value="Perkebunan Buah">Perkebunan Buah</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label for="reg-location">Alamat Lengkap Kebun (Desa, Kecamatan, Kota) *</label>
          <input id="reg-location" name="location" class="input" minlength="8" placeholder="Contoh: Kp. Cikole RT 02/05, Lembang, Bandung Barat" required />
        </div>
        <div class="grid-2" style="gap:10px;">
          <div class="field">
            <label for="reg-distance">Estimasi Jarak ke Pusat Kota (km) *</label>
            <input id="reg-distance" name="distance_km" type="number" min="1" max="500" class="input tabular-nums" placeholder="Contoh: 18" required />
          </div>
          <div class="field">
            <label for="reg-land-area">Luas Lahan / Area Tanam *</label>
            <input id="reg-land-area" name="land_area" class="input" placeholder="Contoh: 1,5 Hektar atau 2.000 m²" required />
          </div>
        </div>
        <div class="grid-2" style="gap:10px;">
          <div class="field">
            <label for="reg-land-ownership">Status Kepemilikan Lahan *</label>
            <select id="reg-land-ownership" name="land_ownership" class="select" required>
              <option value="">-- Pilih Status Lahan --</option>
              <option value="Milik Sendiri">Milik Sendiri (SHM / Girik)</option>
              <option value="Sewa / Kontrak Lahan">Sewa / Kontrak Lahan</option>
              <option value="Bagi Hasil / Penggarap">Bagi Hasil / Penggarap</option>
              <option value="Kelompok Tani / Gapoktan">Kelompok Tani / Gapoktan</option>
              <option value="Badan Usaha / Koperasi Tani">Badan Usaha / Koperasi Tani</option>
            </select>
          </div>
          <div class="field">
            <label for="reg-weekly-capacity">Kapasitas Panen / Minggu *</label>
            <input id="reg-weekly-capacity" name="weekly_capacity" class="input" placeholder="Contoh: 350 kg / minggu" required />
          </div>
        </div>
        <div class="field">
          <label for="reg-commodities">Komoditas Utama yang Dijual *</label>
          <input id="reg-commodities" name="main_commodities" class="input" placeholder="Contoh: Tomat Ceri, Kentang Granola, Bayam Organik" required />
        </div>
        <div class="grid-2" style="gap:10px;">
          <div class="field">
            <label for="reg-hours">Jam Operasional / Muat Kebun *</label>
            <input id="reg-hours" name="receiving_hours" class="input" value="06:00 - 16:00 WIB" required />
          </div>
          <div class="field">
            <label for="reg-regnum">No. NIB / Kelompok Tani / NPWP (Opsional)</label>
            <input id="reg-regnum" name="registration_number" class="input font-mono" placeholder="Contoh: NIB-3204-xxxx" />
          </div>
        </div>

        <div class="form-section-title">3. Rekening Pencairan Dana Penjualan</div>
        <div class="grid-2" style="gap:10px;">
          <div class="field">
            <label for="reg-bank-name">Nama Bank *</label>
            <select id="reg-bank-name" name="bank_name" class="select" required>
              <option value="">-- Pilih Bank --</option>
              <option value="BRI">BRI</option>
              <option value="BCA">BCA</option>
              <option value="Bank Mandiri">Bank Mandiri</option>
              <option value="BNI">BNI</option>
              <option value="BSI">BSI</option>
              <option value="Bank BJB">Bank BJB</option>
              <option value="CIMB Niaga">CIMB Niaga</option>
            </select>
          </div>
          <div class="field">
            <label for="reg-bank-number">Nomor Rekening *</label>
            <input id="reg-bank-number" name="bank_account_number" class="input font-mono" inputmode="numeric" placeholder="Nomor rekening aktif" required />
          </div>
        </div>
        <div class="field">
          <label for="reg-bank-holder">Nama Pemilik Rekening (Sesuai Buku Tabungan) *</label>
          <input id="reg-bank-holder" name="bank_account_holder" class="input" placeholder="Contoh: Budi Santoso" required />
        </div>

        <div class="form-section-title">4. Dokumen Bukti Foto Verifikasi (JPG / PNG / WEBP, maks. 3 MB)</div>
        ${renderVerificationUploadField('ktp', 'Foto KTP Penanggung Jawab', 'Pastikan NIK dan nama terlihat jelas agar Admin dapat mencocokkan identitas.', true)}
        ${renderVerificationUploadField('farm', 'Foto Lahan / Kebun / Greenhouse Asli', 'Foto kondisi lahan aktif, bedengan, atau greenhouse kebun Anda.', true)}
        ${renderVerificationUploadField('supporting', 'Foto Pendukung (Selfie di Kebun / Sertifikat / Surat Kelompok Tani)', 'Opsional, mempercepat proses persetujuan Admin.', false)}

        <label style="display:flex;align-items:flex-start;gap:10px;font-size:12.5px;line-height:1.5;cursor:pointer;padding:10px 12px;border-radius:var(--radius-md);background:var(--color-surface-subtle);border:1px solid var(--color-outline);">
          <input type="checkbox" id="reg-agreement" name="agreement_accepted" required style="margin-top:2px;width:16px;height:16px;flex-shrink:0;" />
          <span>Saya menyatakan seluruh data identitas, lahan kebun, rekening, dan foto bukti yang diunggah adalah benar dan bersedia diverifikasi oleh Admin ArvaFrontier.</span>
        </label>
      `
          : `
        <div class="field">
          <label for="reg-name">Nama Penanggung Jawab</label>
          <input id="reg-name" name="name" class="input" placeholder="Contoh: Rina Kusuma" required />
        </div>
        <div class="field">
          <label for="reg-business">Nama Usaha / Restoran / Hotel</label>
          <input id="reg-business" name="business_name" class="input" placeholder="Contoh: Restoran Dapur Pagi" required />
        </div>
        <div class="field">
          <label for="reg-btype">Jenis Usaha</label>
          <select id="reg-btype" name="business_type" class="select">
            <option value="Restoran / Horeca">Restoran / Horeca</option>
            <option value="Hotel">Hotel</option>
            <option value="Supermarket">Supermarket</option>
            <option value="Toko Pangan">Toko Pangan</option>
          </select>
        </div>
        <div class="grid-2" style="gap:10px;">
          <div class="field">
            <label for="reg-location">Kota / Alamat</label>
            <input id="reg-location" name="location" class="input" placeholder="Jl. Riau No. 45, Bandung" required />
          </div>
          <div class="field">
            <label for="reg-phone">Nomor Telepon / WhatsApp</label>
            <input id="reg-phone" name="phone" class="input" placeholder="0812-xxxx-xxxx" required />
          </div>
        </div>
        <div class="grid-2" style="gap:10px;">
          <div class="field">
            <label for="reg-email">Email</label>
            <input id="reg-email" name="email" type="email" class="input" placeholder="nama@usaha.id" required />
          </div>
          <div class="field">
            <label for="reg-password">Kata Sandi (min. 6 karakter)</label>
            <input id="reg-password" name="password" type="password" class="input" minlength="6" placeholder="Buat kata sandi" required />
          </div>
        </div>
      `
      }

      <button type="submit" class="btn btn-primary" style="width:100%;">
        ${isFarmer ? 'Ajukan Pendaftaran &amp; Verifikasi Kebun' : 'Buat Akun &amp; Masuk'}
      </button>
    </form>
  `;
}

function renderAdminTab() {
  const bootstrapRequired = Boolean(store.adminBootstrap?.bootstrapRequired);

  if (bootstrapRequired) {
    return `
      <form id="form-admin-claim" style="display:flex;flex-direction:column;gap:14px;">
        <div class="banner-warning" style="align-items:flex-start;flex-direction:column;gap:6px;">
          <strong>Aktivasi Admin Pertama Kali</strong>
          <span style="font-size:13px;">
            Belum ada akun Admin terdaftar. Daftarkan akun Admin pengawas pertama Anda sekarang.
          </span>
        </div>
        <div class="field">
          <label for="claim-name">Nama Pengawas Admin</label>
          <input id="claim-name" name="name" class="input" value="Admin Pengawas Platform" required />
        </div>
        <div class="field">
          <label for="claim-email">Email Admin</label>
          <input id="claim-email" name="email" type="email" class="input" placeholder="admin@domainanda.id" required />
        </div>
        <div class="field">
          <label for="claim-password">Kata Sandi Admin (minimal 6 karakter)</label>
          <input id="claim-password" name="password" type="password" class="input" minlength="6" placeholder="Buat kata sandi Admin" required />
        </div>
        <button type="submit" class="btn btn-primary" style="width:100%;">
          ${iconSvg('shield', 16)} Aktifkan Akun Admin Pertama &amp; Masuk
        </button>
      </form>
    `;
  }

  return `
    <form id="form-admin-login" style="display:flex;flex-direction:column;gap:14px;">
      <div class="card-subtle" style="font-size:13px;color:var(--color-on-surface-variant);display:flex;gap:10px;align-items:flex-start;">
        ${iconSvg('shield', 18)}
        <div>
          <strong style="color:var(--color-on-surface);">Portal Pengawas &amp; Moderasi Platform</strong><br />
          Masuk menggunakan akun Admin resmi untuk mengelola verifikasi mitra, moderasi kebun, dan penyelesaian sengketa.
        </div>
      </div>
      <div class="field">
        <label for="admin-email">Email Admin</label>
        <input id="admin-email" name="email" type="email" class="input" placeholder="Masukkan email Admin" autocomplete="username" required />
      </div>
      <div class="field">
        <label for="admin-password">Kata Sandi Admin</label>
        <input id="admin-password" name="password" type="password" class="input" placeholder="Masukkan kata sandi Admin" autocomplete="current-password" required />
      </div>
      <button type="submit" class="btn btn-primary" style="width:100%;">
        ${iconSvg('lock', 16)} Masuk ke Dashboard Admin
      </button>
    </form>
  `;
}

export function bindAuthEvents(rerender) {
  document.querySelectorAll('[data-auth-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      authTab = btn.dataset.authTab;
      rerender();
    });
  });

  document.querySelectorAll('[data-login-role]').forEach((btn) => {
    btn.addEventListener('click', () => {
      loginRole = btn.dataset.loginRole;
      rerender();
    });
  });

  document.querySelectorAll('[data-reg-role]').forEach((btn) => {
    btn.addEventListener('click', () => {
      regRole = btn.dataset.regRole;
      rerender();
    });
  });

  const loginForm = document.getElementById('form-login-account');
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(loginForm);
      const locVal = String(fd.get('location') || '').trim();
      await authenticateSession(
        '/api/auth/login',
        {
          role: loginRole,
          email: String(fd.get('email') || '').trim(),
          password: String(fd.get('password') || ''),
          location: locVal || null,
        },
        `Berhasil masuk sebagai ${loginRole === 'petani' ? 'Petani Mitra' : 'Pembeli Bisnis'}.`
      );
      if (loginRole === 'petani') store.farmerPage = 'dashboard';
      else store.buyerPage = 'catalog';
      rerender();
    });
  }

  document.querySelectorAll('[data-verif-file]').forEach((input) => {
    input.addEventListener('change', async () => {
      const slot = input.dataset.verifFile;
      const file = input.files && input.files[0];
      if (!slot || !file) return;

      const statusEl = document.getElementById(`verif-status-${slot}`);
      const btnLabelEl = document.getElementById(`verif-btn-label-${slot}`);
      const thumbEl = document.getElementById(`verif-thumb-${slot}`);
      const hiddenEl = document.getElementById(`verif-url-${slot}`);

      if (statusEl) {
        statusEl.className = 'status-tag tag-neutral';
        statusEl.textContent = 'Mengunggah...';
      }
      if (btnLabelEl) btnLabelEl.textContent = 'Proses...';

      try {
        const uploaded = await uploadRegistrationVerificationPhoto(file);
        regDraftPhotos[slot] = uploaded.url;
        regDraftPreviews[slot] = uploaded.previewUrl;
        if (hiddenEl) hiddenEl.value = uploaded.url;
        if (thumbEl) {
          thumbEl.innerHTML = `<img src="${safeImageSrc(uploaded.previewUrl)}" alt="Bukti ${escapeHtml(slot)}" />`;
        }
        if (statusEl) {
          statusEl.className = 'status-tag tag-primary';
          statusEl.textContent = 'Terunggah';
        }
        if (btnLabelEl) btnLabelEl.textContent = 'Ganti';
        showToast('Foto verifikasi berhasil diunggah.');
      } catch (err) {
        const prevUrl = regDraftPhotos[slot] || '';
        if (statusEl) {
          statusEl.className = `status-tag ${prevUrl ? 'tag-primary' : slot === 'supporting' ? 'tag-neutral' : 'tag-warning'}`;
          statusEl.textContent = prevUrl ? 'Terunggah' : slot === 'supporting' ? 'Opsional' : 'Wajib';
        }
        if (btnLabelEl) btnLabelEl.textContent = prevUrl ? 'Ganti' : 'Unggah';
        showToast(err.message || 'Gagal mengunggah foto verifikasi.', 'error');
      } finally {
        input.value = '';
      }
    });
  });

  const regForm = document.getElementById('form-register-account');
  if (regForm) {
    regForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(regForm);
      const inlineError = document.getElementById('reg-inline-error');
      const showRegError = (msg) => {
        if (inlineError) {
          inlineError.textContent = msg;
          inlineError.style.display = 'flex';
          inlineError.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        showToast(msg, 'error');
      };
      if (inlineError) inlineError.style.display = 'none';

      const payload = {
        role: regRole,
        name: String(fd.get('name') || '').trim(),
        business_name: String(fd.get('business_name') || '').trim(),
        business_type: String(fd.get('business_type') || 'Restoran / Horeca').trim(),
        location: String(fd.get('location') || '').trim(),
        phone: String(fd.get('phone') || '').trim(),
        email: String(fd.get('email') || '').trim(),
        password: String(fd.get('password') || ''),
      };

      if (regRole === 'petani') {
        const nikDigits = String(fd.get('nik') || '').replace(/\D/g, '');
        if (nikDigits.length !== 16) {
          showRegError('NIK KTP penanggung jawab wajib 16 digit angka.');
          return;
        }
        if (!regDraftPhotos.ktp) {
          showRegError('Foto KTP penanggung jawab wajib diunggah sebelum mendaftar.');
          return;
        }
        if (!regDraftPhotos.farm) {
          showRegError('Foto lahan / kebun asli wajib diunggah sebelum mendaftar.');
          return;
        }
        if (!fd.get('agreement_accepted')) {
          showRegError('Centang pernyataan kebenaran data verifikasi terlebih dahulu.');
          return;
        }

        payload.nik = nikDigits;
        payload.farm_category = String(fd.get('farm_category') || 'Pertanian Organik').trim();
        payload.distance_km = Number(fd.get('distance_km') || 0);
        payload.land_area = String(fd.get('land_area') || '').trim();
        payload.land_ownership = String(fd.get('land_ownership') || '').trim();
        payload.main_commodities = String(fd.get('main_commodities') || '').trim();
        payload.weekly_capacity = String(fd.get('weekly_capacity') || '').trim();
        payload.receiving_hours = String(fd.get('receiving_hours') || '06:00 - 16:00 WIB').trim();
        payload.registration_number = String(fd.get('registration_number') || '').trim();
        payload.bank_name = String(fd.get('bank_name') || '').trim();
        payload.bank_account_number = String(fd.get('bank_account_number') || '').replace(/\D/g, '');
        payload.bank_account_holder = String(fd.get('bank_account_holder') || '').trim();
        payload.ktp_photo_url = regDraftPhotos.ktp;
        payload.farm_photo_url = regDraftPhotos.farm;
        payload.supporting_doc_url = regDraftPhotos.supporting || '';
        payload.agreement_accepted = true;
      }

      try {
        await authenticateSession(
          '/api/auth/register',
          payload,
          regRole === 'petani'
            ? 'Pendaftaran & berkas verifikasi kebun terkirim. Menunggu tinjauan Admin.'
            : 'Akun baru berhasil didaftarkan. Selamat datang di ArvaFrontier.'
        );
        regDraftPhotos = { ktp: '', farm: '', supporting: '' };
        regDraftPreviews = { ktp: '', farm: '', supporting: '' };
        if (regRole === 'petani') store.farmerPage = 'dashboard';
        else store.buyerPage = 'catalog';
        rerender();
      } catch (err) {
        if (inlineError) {
          inlineError.textContent = err.message || 'Gagal mendaftarkan akun.';
          inlineError.style.display = 'flex';
        }
      }
    });
  }

  const claimForm = document.getElementById('form-admin-claim');
  if (claimForm) {
    claimForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(claimForm);
      await authenticateSession(
        '/api/auth/admin/claim',
        {
          name: String(fd.get('name') || ''),
          email: String(fd.get('email') || ''),
          password: String(fd.get('password') || ''),
        },
        'Akun Admin pertama berhasil diaktifkan.'
      );
      store.adminPage = 'overview';
      rerender();
    });
  }

  const adminLoginForm = document.getElementById('form-admin-login');
  if (adminLoginForm) {
    adminLoginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(adminLoginForm);
      await authenticateSession(
        '/api/auth/admin/login',
        {
          email: String(fd.get('email') || ''),
          password: String(fd.get('password') || ''),
        },
        'Masuk ke Dashboard Admin Pengawas.'
      );
      store.adminPage = 'overview';
      rerender();
    });
  }
}
