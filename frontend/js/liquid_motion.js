// Liquid Glass motion engine: fluid pill glides, tactile water ripples, and staggered reveals.

const pillPrevState = new Map();
const pillTimers = new WeakMap();
let lastAnimatedViewKey = '';
let globalListenersBound = false;

function prefersReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function getControlGroupId(container, index, viewKey) {
  const buttons = Array.from(container.querySelectorAll('button'));
  const firstBtn = buttons[0];
  if (firstBtn) {
    const dataKeys = Object.keys(firstBtn.dataset || {}).sort().join(',');
    if (dataKeys) return `${viewKey}::${dataKeys}::${buttons.length}`;
  }
  return `${viewKey}::group-${index}::${buttons.length}`;
}

function getButtonKey(btn, fallbackIdx) {
  const ds = btn.dataset || {};
  const vals = Object.values(ds);
  if (vals.length > 0) return vals.join('|');
  return `${fallbackIdx}:${(btn.textContent || '').trim()}`;
}

function positionSinglePillGroup(container, index, viewKey, allowAnimate = true) {
  const activeBtn = container.querySelector('button.active');
  if (!activeBtn || activeBtn.offsetWidth === 0) return;

  let indicator = container.querySelector(':scope > .pill-liquid-indicator');
  if (!indicator) {
    indicator = document.createElement('div');
    indicator.className = 'pill-liquid-indicator';
    indicator.setAttribute('aria-hidden', 'true');
    container.prepend(indicator);
  }

  const groupId = getControlGroupId(container, index, viewKey);
  const activeKey = getButtonKey(activeBtn, index);
  const targetLeft = activeBtn.offsetLeft;
  const targetTop = activeBtn.offsetTop;
  const targetWidth = activeBtn.offsetWidth;
  const targetHeight = activeBtn.offsetHeight;

  const prev = pillPrevState.get(groupId);
  const shouldAnimate =
    allowAnimate &&
    !prefersReducedMotion() &&
    prev &&
    prev.key !== activeKey &&
    (Math.abs(prev.left - targetLeft) > 1 || Math.abs(prev.top - targetTop) > 1 || Math.abs(prev.width - targetWidth) > 1);

  const existingTimer = pillTimers.get(indicator);
  if (existingTimer) {
    window.clearTimeout(existingTimer);
    pillTimers.delete(indicator);
  }

  if (shouldAnimate) {
    const dx = Math.abs(targetLeft - prev.left);
    const dy = Math.abs(targetTop - prev.top);
    const horizontal = dx >= dy;
    const stretch = Math.min(1.06, 1.02 + (horizontal ? dx : dy) / 700);

    indicator.classList.remove('is-flowing');
    indicator.style.transition = 'none';
    indicator.style.transform = `translate3d(${prev.left}px, ${prev.top}px, 0)`;
    indicator.style.width = `${prev.width}px`;
    indicator.style.height = `${prev.height}px`;
    indicator.style.opacity = '1';
    indicator.style.setProperty('--pill-sx', horizontal ? stretch.toFixed(3) : '0.98');
    indicator.style.setProperty('--pill-sy', horizontal ? '0.97' : stretch.toFixed(3));

    void indicator.offsetHeight;

    indicator.style.transition = '';
    indicator.classList.add('is-flowing');
    indicator.style.transform = `translate3d(${targetLeft}px, ${targetTop}px, 0)`;
    indicator.style.width = `${targetWidth}px`;
    indicator.style.height = `${targetHeight}px`;

    const timer = window.setTimeout(() => {
      indicator.classList.remove('is-flowing');
    }, 450);
    pillTimers.set(indicator, timer);
  } else {
    indicator.classList.remove('is-flowing');
    indicator.style.transition = 'none';
    indicator.style.transform = `translate3d(${targetLeft}px, ${targetTop}px, 0)`;
    indicator.style.width = `${targetWidth}px`;
    indicator.style.height = `${targetHeight}px`;
    indicator.style.opacity = '1';
    void indicator.offsetHeight;
    indicator.style.transition = '';
  }

  pillPrevState.set(groupId, {
    key: activeKey,
    left: targetLeft,
    top: targetTop,
    width: targetWidth,
    height: targetHeight,
  });
}

export function syncLiquidControlPills(viewKey, allowAnimate = true) {
  const containers = document.querySelectorAll('.segmented, .role-switch');
  containers.forEach((el, idx) => {
    positionSinglePillGroup(el, idx, viewKey, allowAnimate);
  });
}

export function applyPageLiquidEntrance(viewKey, rootContainer) {
  if (prefersReducedMotion()) {
    lastAnimatedViewKey = viewKey;
    return;
  }
  if (viewKey === lastAnimatedViewKey) return;
  lastAnimatedViewKey = viewKey;

  if (!rootContainer) return;
  rootContainer.classList.remove('page-liquid-enter');
  void rootContainer.offsetHeight;
  rootContainer.classList.add('page-liquid-enter');

  const staggerTargets = rootContainer.querySelectorAll(
    '.kpi-grid > .kpi-card, .farmer-charts-grid > .chart-card, .product-grid > .product-card, .grid-2 > .card, .grid-3 > .card'
  );
  staggerTargets.forEach((el, i) => {
    el.style.setProperty('--stagger-delay', `${Math.min(i, 9) * 42}ms`);
    el.classList.add('liquid-stagger-in');
  });

  const chartsGrid = rootContainer.querySelector('.farmer-charts-grid');
  if (chartsGrid) {
    chartsGrid.classList.add('charts-liquid-reveal');
  }
}

export function resetLiquidViewMemory() {
  lastAnimatedViewKey = '';
  pillPrevState.clear();
}

function spawnTouchRipple(target, clientX, clientY) {
  if (prefersReducedMotion()) return;
  if (!target || target.disabled) return;
  const rect = target.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  const size = Math.max(rect.width, rect.height) * 1.45;
  const x = clientX - rect.left - size / 2;
  const y = clientY - rect.top - size / 2;

  const wave = document.createElement('span');
  wave.className = 'liquid-touch-wave';
  wave.setAttribute('aria-hidden', 'true');
  wave.style.width = `${size}px`;
  wave.style.height = `${size}px`;
  wave.style.left = `${x}px`;
  wave.style.top = `${y}px`;

  target.classList.add('liquid-ripple-host');
  target.appendChild(wave);

  window.setTimeout(() => {
    wave.remove();
  }, 560);
}

export function initLiquidInteractions() {
  if (globalListenersBound) return;
  globalListenersBound = true;

  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const target = e.target?.closest?.('.btn, .nav-item, .mobile-nav-btn');
      if (target) {
        spawnTouchRipple(target, e.clientX, e.clientY);
      }
    },
    { passive: true }
  );

  let resizeRaf = 0;
  window.addEventListener(
    'resize',
    () => {
      if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
      resizeRaf = window.requestAnimationFrame(() => {
        syncLiquidControlPills(lastAnimatedViewKey || 'resize', false);
        const navList = document.querySelector('.nav-list');
        const indicator = navList?.querySelector('.nav-liquid-indicator');
        const activeBtn = navList?.querySelector('.nav-item.active');
        if (indicator && activeBtn) {
          indicator.style.transition = 'none';
          indicator.style.transform = `translate3d(0, ${activeBtn.offsetTop}px, 0)`;
          indicator.style.height = `${activeBtn.offsetHeight}px`;
          void indicator.offsetHeight;
          indicator.style.transition = '';
        }
        const mobileNav = document.querySelector('.mobile-bottom-nav');
        const mobileInd = mobileNav?.querySelector('.mobile-liquid-indicator');
        const activeMobBtn = mobileNav?.querySelector('.mobile-nav-btn.active');
        if (mobileInd && activeMobBtn && activeMobBtn.offsetWidth > 0) {
          mobileInd.style.transition = 'none';
          mobileInd.style.transform = `translate3d(${activeMobBtn.offsetLeft}px, 0, 0)`;
          mobileInd.style.width = `${activeMobBtn.offsetWidth}px`;
          void mobileInd.offsetHeight;
          mobileInd.style.transition = '';
        }
      });
    },
    { passive: true }
  );
}
