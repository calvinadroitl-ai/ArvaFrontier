import { renderModalsAndDrawers } from './components/modals.js';
import {
  applyPageLiquidEntrance,
  initLiquidInteractions,
  resetLiquidViewMemory,
  syncLiquidControlPills,
} from './liquid_motion.js';
import { bindAdminEvents, renderAdminPage } from './pages/admin.js';
import { bindAuthEvents, renderAuthPage } from './pages/auth.js';
import { bindBuyerEvents, renderBuyerPage } from './pages/buyer.js';
import { bindFarmerEvents, renderFarmerPage } from './pages/farmer.js';
import { bootstrapAuthScreen, logoutSession, openDrawer, openModal, refreshState, store, subscribe } from './state.js';
import { escapeHtml, getVerificationBadgeInfo, iconSvg } from './utils.js';

const FARMER_NAV = [
  { key: 'dashboard', label: 'Ringkasan', icon: 'dashboard' },
  { key: 'stock', label: 'Panen & Stok', icon: 'box' },
  { key: 'orders', label: 'Pesanan Masuk', icon: 'clipboard' },
  { key: 'weather', label: 'Cuaca & Lahan', icon: 'cloud' },
  { key: 'assistant', label: 'Asisten Kebun', icon: 'book' },
  { key: 'finance', label: 'Keuangan', icon: 'wallet' },
];

const BUYER_NAV = [
  { key: 'catalog', label: 'Katalog Panen', icon: 'store' },
  { key: 'cart', label: 'Keranjang', icon: 'cart' },
  { key: 'orders', label: 'Pesanan Saya', icon: 'clipboard' },
  { key: 'favorites', label: 'Favorit', icon: 'heart' },
  { key: 'account', label: 'Akun & Alamat', icon: 'users' },
];

const ADMIN_NAV = [
  { key: 'overview', label: 'Ringkasan Platform', icon: 'dashboard' },
  { key: 'farmers', label: 'Moderasi Kebun', icon: 'ban' },
  { key: 'disputes', label: 'Mediasi Sengketa', icon: 'shield' },
  { key: 'products', label: 'Audit Grade & Produk', icon: 'box' },
  { key: 'partners', label: 'Verifikasi & Tempo B2B', icon: 'users' },
  { key: 'audit', label: 'Audit Log & Notifikasi', icon: 'history' },
];

let prevDesktopNavState = null;
let prevMobileNavState = null;
let liquidFlowTimer = null;
let mobileFlowTimer = null;

function syncLiquidNavIndicators(role, activeKey) {
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Desktop vertical liquid droplet indicator
  const navList = document.querySelector('.nav-list');
  const indicator = navList?.querySelector('.nav-liquid-indicator');
  const activeBtn = navList?.querySelector('.nav-item.active');

  if (navList && indicator && activeBtn) {
    const targetTop = activeBtn.offsetTop;
    const targetHeight = activeBtn.offsetHeight;
    const shouldAnimate =
      !reducedMotion &&
      prevDesktopNavState &&
      prevDesktopNavState.role === role &&
      prevDesktopNavState.key !== activeKey;

    if (liquidFlowTimer) {
      window.clearTimeout(liquidFlowTimer);
      liquidFlowTimer = null;
    }

    if (shouldAnimate) {
      const startTop = prevDesktopNavState.top;
      const startHeight = prevDesktopNavState.height;
      const distance = Math.abs(targetTop - startTop);
      const stretchScale = Math.min(1.065, 1.02 + distance / 750);
      const goingDown = targetTop > startTop;

      indicator.classList.remove('is-flowing', 'is-settling');
      indicator.style.transition = 'none';
      indicator.style.transform = `translate3d(0, ${startTop}px, 0) scaleX(1) scaleY(1)`;
      indicator.style.height = `${startHeight}px`;
      indicator.style.opacity = '1';
      indicator.style.setProperty('--liquid-stretch', stretchScale.toFixed(3));
      indicator.style.setProperty('--liquid-origin', goingDown ? '50% 15%' : '50% 85%');

      // Force synchronous layout before launching the fluid glide
      void indicator.offsetHeight;

      indicator.style.transition = '';
      indicator.classList.add('is-flowing');
      indicator.style.transform = `translate3d(0, ${targetTop}px, 0)`;
      indicator.style.height = `${targetHeight}px`;

      activeBtn.classList.add('nav-liquid-ripple');

      liquidFlowTimer = window.setTimeout(() => {
        indicator.classList.remove('is-flowing');
        indicator.classList.add('is-settling');
        activeBtn.classList.remove('nav-liquid-ripple');
      }, 480);
    } else {
      indicator.classList.remove('is-flowing', 'is-settling');
      indicator.style.transition = 'none';
      indicator.style.transform = `translate3d(0, ${targetTop}px, 0)`;
      indicator.style.height = `${targetHeight}px`;
      indicator.style.opacity = '1';
      void indicator.offsetHeight;
      indicator.style.transition = '';
    }

    prevDesktopNavState = { role, key: activeKey, top: targetTop, height: targetHeight };
  }

  // Mobile horizontal liquid droplet dock indicator
  const mobileNav = document.querySelector('.mobile-bottom-nav');
  const mobileInd = mobileNav?.querySelector('.mobile-liquid-indicator');
  const activeMobBtn = mobileNav?.querySelector('.mobile-nav-btn.active');

  if (mobileNav && mobileInd && activeMobBtn && activeMobBtn.offsetWidth > 0) {
    const targetLeft = activeMobBtn.offsetLeft;
    const targetWidth = activeMobBtn.offsetWidth;
    const shouldAnimateMob =
      !reducedMotion &&
      prevMobileNavState &&
      prevMobileNavState.role === role &&
      prevMobileNavState.key !== activeKey;

    if (mobileFlowTimer) {
      window.clearTimeout(mobileFlowTimer);
      mobileFlowTimer = null;
    }

    if (shouldAnimateMob) {
      mobileInd.classList.remove('is-flowing');
      mobileInd.style.transition = 'none';
      mobileInd.style.transform = `translate3d(${prevMobileNavState.left}px, 0, 0)`;
      mobileInd.style.width = `${prevMobileNavState.width}px`;
      mobileInd.style.opacity = '1';
      void mobileInd.offsetWidth;

      mobileInd.style.transition = '';
      mobileInd.classList.add('is-flowing');
      mobileInd.style.transform = `translate3d(${targetLeft}px, 0, 0)`;
      mobileInd.style.width = `${targetWidth}px`;

      mobileFlowTimer = window.setTimeout(() => {
        mobileInd.classList.remove('is-flowing');
      }, 460);
    } else {
      mobileInd.classList.remove('is-flowing');
      mobileInd.style.transition = 'none';
      mobileInd.style.transform = `translate3d(${targetLeft}px, 0, 0)`;
      mobileInd.style.width = `${targetWidth}px`;
      mobileInd.style.opacity = '1';
      void mobileInd.offsetHeight;
      mobileInd.style.transition = '';
    }

    prevMobileNavState = { role, key: activeKey, left: targetLeft, width: targetWidth };
  }
}

function renderApp() {
  const root = document.getElementById('app-root');
  if (!root) return;

  if (store.loading && !store.appState && !store.demoAccounts.length && !store.apiError) {
    root.innerHTML = `<div style="min-height:100dvh;display:flex;align-items:center;justify-content:center;color:var(--color-on-surface-variant);">Memuat ArvaFrontier...</div>`;
    return;
  }

  if (!store.appState && store.apiError && !store.session.isAuthenticated) {
    root.innerHTML = `
      <div style="min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:24px;">
        <div class="card" style="max-width:520px;display:flex;flex-direction:column;gap:14px;">
          <h1 style="margin:0;font-size:20px;">Layanan Sedang Tidak Tersedia</h1>
          <div class="banner-error"><span>${escapeHtml(store.apiError)}</span></div>
          <p style="margin:0;font-size:14px;color:var(--color-on-surface-variant);">
            Gagal terhubung ke layanan ArvaFrontier. Silakan coba muat ulang beberapa saat lagi.
          </p>
          <button type="button" id="btn-retry-boot" class="btn btn-primary">Coba Muat Ulang</button>
        </div>
      </div>
    `;
    document.getElementById('btn-retry-boot')?.addEventListener('click', () => {
      bootstrapAuthScreen();
    });
    return;
  }

  if (!store.session.isAuthenticated || !store.appState) {
    prevDesktopNavState = null;
    prevMobileNavState = null;
    root.innerHTML = renderAuthPage();
    bindAuthEvents(renderApp);
    syncLiquidControlPills('auth', true);
    const authBox = root.querySelector('.auth-box');
    const activeAuthBtn = root.querySelector('[data-auth-tab].active');
    const authViewKey = `auth:${activeAuthBtn?.dataset?.authTab || 'login'}`;
    applyPageLiquidEntrance(authViewKey, authBox);
    return;
  }

  const role = store.appState.currentRole;
  const farmerProfile = store.appState.farmerProfile || {};
  const isFarmerBlocked = role === 'petani' && farmerProfile.accountStatus === 'diblokir';
  const badCount = Number(farmerProfile.badComplaintCount || 0);

  if (isFarmerBlocked) {
    root.innerHTML = `
      <div style="min-height:100dvh;display:flex;flex-direction:column;">
        <div style="flex:1;display:flex;align-items:center;justify-content:center;padding:24px;">
          <div class="card" style="max-width:560px;width:100%;display:flex;flex-direction:column;gap:16px;border-color:var(--color-error);">
            <div style="display:flex;align-items:center;gap:12px;">
              <span style="width:44px;height:44px;border-radius:12px;background:var(--color-error-container);color:var(--color-on-error-container);display:inline-flex;align-items:center;justify-content:center;">
                ${iconSvg('ban', 22)}
              </span>
              <div>
                <h1 style="margin:0;font-size:20px;color:var(--color-on-error-container);">Akun Kebun Diblokir (Blacklist)</h1>
                <p style="margin:2px 0 0;font-size:13px;color:var(--color-on-surface-variant);">
                  ${escapeHtml(farmerProfile.farmName)} · ${badCount}/3 komplain buruk tercatat
                </p>
              </div>
            </div>
            <div class="banner-error">
              <span>${escapeHtml(farmerProfile.banReason || 'Melebihi batas komplain buruk atau dinonaktifkan oleh Admin. Seluruh produk dan penjualan dihentikan sementara.')}</span>
            </div>
            <p style="margin:0;font-size:13px;color:var(--color-on-surface-variant);">
              Pemulihan status akun hanya dapat dilakukan oleh Admin pengawas platform setelah peninjauan sengketa selesai.
            </p>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <button type="button" id="btn-logout-account" class="btn btn-primary">Keluar Akun</button>
            </div>
          </div>
        </div>
      </div>
    `;
    bindShellEvents();
    return;
  }

  const navItems = role === 'petani' ? FARMER_NAV : role === 'admin' ? ADMIN_NAV : BUYER_NAV;
  const activeKey = role === 'petani' ? store.farmerPage : role === 'admin' ? store.adminPage : store.buyerPage;
  const unreadNotifs = (store.appState.notifications || []).filter((n) => n.targetRole === role && !n.read).length;

  const profileName =
    role === 'petani'
      ? store.appState.farmerProfile.farmName
      : role === 'admin'
      ? store.appState.adminProfile.name
      : store.appState.buyerProfile.businessName;
  const profileSub =
    role === 'petani'
      ? store.appState.farmerProfile.location
      : role === 'admin'
      ? store.appState.adminProfile.email
      : store.appState.buyerProfile.businessType;
  const initials =
    role === 'petani'
      ? store.appState.farmerProfile.initials
      : role === 'admin'
      ? store.appState.adminProfile.initials
      : store.appState.buyerProfile.initials;

  const badgeCount = (key) => {
    if (role === 'buyer' && key === 'cart') return (store.appState.cart || []).length;
    if (role === 'petani' && key === 'orders') {
      return (store.appState.orders || []).filter((o) => ['baru', 'menunggu'].includes(o.status)).length;
    }
    if (role === 'petani' && key === 'assistant') {
      const fMap = store.appState.freshnessMap || {};
      return Object.values(fMap).filter((ev) => ev.status === 'kritis' || ev.status === 'perhatian').length;
    }
    if (role === 'admin') {
      if (key === 'farmers') {
        return Object.values(store.appState.farmerModeration || {}).filter((f) => f.status !== 'aktif').length;
      }
      if (key === 'disputes') {
        return (store.appState.orders || []).filter((o) => o.status === 'komplain').length;
      }
      if (key === 'partners') {
        return (store.appState.partnerRecords || []).filter((p) => p.verificationStatus === 'pending').length;
      }
    }
    return 0;
  };

  const roleHeaderLabel =
    role === 'petani'
      ? 'Portal Kebun Petani'
      : role === 'admin'
      ? 'Panel Pengawas & Moderasi Admin'
      : 'Belanja B2B Pembeli';

  let topbarBadge = '';
  if (role === 'petani') {
    const verInfo = getVerificationBadgeInfo(farmerProfile.verificationStatus);
    topbarBadge = `
      <span class="status-tag ${badCount >= 2 ? 'tag-warning' : 'tag-primary'}">
        ${iconSvg('shield', 13)} Reputasi: ${badCount}/3 Komplain
      </span>
      <span class="status-tag ${verInfo.tagClass}">${escapeHtml(verInfo.label)}</span>
    `;
  } else if (role === 'buyer') {
    const bp = store.appState.buyerProfile || {};
    const ts = bp.tempoSummary || {};
    const tempoTag = ts.tempoEnabled
      ? ts.isOverdue
        ? `<span class="status-tag tag-error">Tempo Jatuh Tempo (${ts.overdueCount})</span>`
        : `<span class="status-tag tag-outline">Tempo Sisa Rp ${Math.round(ts.remainingLimit || 0).toLocaleString('id-ID')}</span>`
      : `<span class="status-tag tag-neutral">Tempo Nonaktif</span>`;
    const verInfo = getVerificationBadgeInfo(bp.verificationStatus);
    topbarBadge = `<span class="status-tag ${verInfo.tagClass}">${escapeHtml(verInfo.label)}</span> ${tempoTag}`;
  } else if (role === 'admin') {
    topbarBadge = `<span class="status-tag tag-primary">${iconSvg('shield', 13)} Sesi Admin Terkunci</span>`;
  }

  root.innerHTML = `
    <a href="#main-content" class="skip-link">Lewati ke konten utama</a>
    <div class="app-layout">
      <aside class="sidebar">
        <div class="brand-lockup">
          <span class="brand-mark"><img src="assets/images/temutani-logo.svg" alt="Logo ArvaFrontier" width="38" height="38" /></span>
          <span>ArvaFrontier</span>
        </div>

        <div class="sidebar-role-pill">
          Mode Aktif: <strong>${role === 'petani' ? 'Petani Mitra' : role === 'admin' ? 'Admin Pengawas' : 'Pembeli Bisnis'}</strong>
        </div>

        <nav class="nav-list" aria-label="Navigasi Utama">
          <div class="nav-liquid-indicator" aria-hidden="true"></div>
          ${navItems
            .map((item) => {
              const cnt = badgeCount(item.key);
              const isActive =
                activeKey === item.key || (role === 'buyer' && activeKey === 'product-detail' && item.key === 'catalog');
              return `
                <button type="button" class="nav-item ${isActive ? 'active' : ''}" data-nav-key="${item.key}">
                  <span class="nav-item-label">${iconSvg(item.icon, 18)} <span class="truncate">${escapeHtml(item.label)}</span></span>
                  ${cnt > 0 ? `<span class="nav-count tabular-nums">${cnt}</span>` : ''}
                </button>
              `;
            })
            .join('')}
        </nav>

        <div class="sidebar-profile">
          <div style="display:flex;align-items:center;gap:10px;">
            <span class="avatar-circle">${escapeHtml(initials)}</span>
            <div style="min-width:0;">
              <div class="truncate sidebar-profile-name">${escapeHtml(profileName)}</div>
              <div class="truncate sidebar-profile-sub">${escapeHtml(profileSub)}</div>
            </div>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <button type="button" data-open-change-password class="btn btn-secondary btn-sm" style="width:100%;">
              ${iconSvg('lock', 15)} Ganti Kata Sandi
            </button>
            <button type="button" id="btn-logout-account" data-logout-account class="btn btn-secondary btn-sm" style="width:100%;">
              ${iconSvg('logout', 15)} Keluar Akun
            </button>
          </div>
        </div>
      </aside>

      <div class="main-area">
        <header class="topbar">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-width:0;">
            <span class="topbar-brand-mobile">
              <span class="brand-mark"><img src="assets/images/temutani-logo.svg" alt="Logo ArvaFrontier" width="30" height="30" /></span>
              <span>ArvaFrontier</span>
            </span>
            <span class="topbar-role-title" style="font-weight:700;">${roleHeaderLabel}</span>
            ${topbarBadge}
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            ${
              role === 'petani'
                ? `<button type="button" class="btn btn-secondary btn-sm mobile-only-btn" data-nav-key="weather">
                     ${iconSvg('cloud', 15)} Cuaca
                   </button>
                   <button type="button" class="btn btn-secondary btn-sm" data-nav-key="assistant">
                     ${iconSvg('book', 16)} Asisten ${badgeCount('assistant') > 0 ? `(${badgeCount('assistant')})` : ''}
                   </button>`
                : ''
            }
            <button type="button" id="btn-open-notifs" class="btn btn-secondary btn-sm">
              ${iconSvg('bell', 16)} Notifikasi ${unreadNotifs > 0 ? `(${unreadNotifs})` : ''}
            </button>
            <button type="button" data-logout-account class="btn btn-ghost btn-sm mobile-only-btn" aria-label="Keluar Akun">
              ${iconSvg('logout', 16)} Keluar
            </button>
          </div>
        </header>

        <main id="main-content" class="page-content">
          ${role === 'petani' ? renderFarmerPage() : role === 'admin' ? renderAdminPage() : renderBuyerPage()}
        </main>
      </div>

      <nav class="mobile-bottom-nav" aria-label="Navigasi Mobile">
        <div class="mobile-liquid-indicator" aria-hidden="true"></div>
        ${(role === 'petani'
          ? navItems.filter((item) => item.key !== 'weather' && item.key !== 'assistant')
          : navItems
        )
          .slice(0, 5)
          .map((item) => {
            const isActive = activeKey === item.key;
            return `
              <button type="button" class="mobile-nav-btn ${isActive ? 'active' : ''}" data-nav-key="${item.key}">
                ${iconSvg(item.icon, 18)}
                <span class="truncate" style="max-width:64px;">${escapeHtml(item.label.split(' ')[0])}</span>
              </button>
            `;
          })
          .join('')}
      </nav>
    </div>
  `;

  const viewKey = `${role}:${activeKey}`;
  syncLiquidNavIndicators(role, activeKey);
  syncLiquidControlPills(viewKey, true);
  applyPageLiquidEntrance(viewKey, document.getElementById('main-content'));
  bindShellEvents();
  if (role === 'petani') bindFarmerEvents(renderApp);
  else if (role === 'admin') bindAdminEvents(renderApp);
  else bindBuyerEvents(renderApp);
  renderModalsAndDrawers();
}

function bindShellEvents() {
  document.querySelectorAll('[data-nav-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.navKey;
      const role = store.appState?.currentRole;
      if (role === 'petani') store.farmerPage = key;
      else if (role === 'admin') store.adminPage = key;
      else store.buyerPage = key;
      renderApp();
    });
  });

  const notifBtn = document.getElementById('btn-open-notifs');
  if (notifBtn) notifBtn.addEventListener('click', () => openDrawer('notifications'));

  document.querySelectorAll('[data-open-change-password]').forEach((btn) => {
    btn.addEventListener('click', () => openModal('change-password'));
  });

  document.querySelectorAll('#btn-logout-account, [data-logout-account]').forEach((btn) => {
    btn.addEventListener('click', () => {
      resetLiquidViewMemory();
      logoutSession();
    });
  });
}

initLiquidInteractions();
subscribe(renderApp);
renderApp();
bootstrapAuthScreen();
