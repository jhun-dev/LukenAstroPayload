/**
 * Elementor front-end behaviours, re-implemented without jQuery / WordPress.
 * Works on the original Elementor markup carried over from WordPress:
 *  - entrance animations (data-settings._animation / animation, delays, durations)
 *  - Motion Effects: scrolling translateX/translateY/scale/opacity/rotate
 *  - Accordion / Toggle widgets (classic), Essential Addons advanced accordion
 *  - Animated Headline (rotating + highlighted), EA Fancy Text
 *  - EA Team Member Carousel / image carousels (simple Swiper replacement)
 *  - EA Advanced Menu (mobile toggle + sub-menus)
 */
type Settings = Record<string, any>;
const settingsOf = (el: Element): Settings => {
  try { return JSON.parse((el as HTMLElement).dataset.settings || '{}'); } catch { return {}; }
};
const device = () => (innerWidth <= 767 ? 'mobile' : innerWidth <= 1024 ? 'tablet' : 'desktop');
// Elementor responsive settings: mobile falls back to tablet, tablet falls back to desktop (the base key)
const pick = (s: Settings, key: string) => {
  const d = device();
  const empty = (v: any) => v === undefined || v === '' || (v && typeof v === 'object' && 'size' in v && v.size === '');
  if (d === 'mobile' && !empty(s[`${key}_mobile`])) return s[`${key}_mobile`];
  if (d !== 'desktop' && !empty(s[`${key}_tablet`])) return s[`${key}_tablet`];
  return s[key];
};
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Entrance animations ---------- */
function initEntranceAnimations() {
  const els = [...document.querySelectorAll<HTMLElement>('[data-settings]')].filter(el => {
    const s = settingsOf(el);
    return (s._animation && s._animation !== 'none') || (s.animation && s.animation !== 'none');
  });
  if (!els.length) return;
  const run = (el: HTMLElement) => {
    const s = settingsOf(el);
    const name = pick(s, el.dataset.element_type === 'widget' ? '_animation' : 'animation') || s._animation || s.animation;
    const delay = Number(s._animation_delay ?? s.animation_delay ?? 0);
    const go = () => {
      el.classList.remove('lk-invisible');
      if (!name || name === 'none' || reduceMotion) return;
      el.classList.add('animated', name);
    };
    delay ? setTimeout(go, delay) : go();
  };
  const io = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); run(e.target as HTMLElement); }
  }, { rootMargin: '0px 0px -10% 0px' });
  els.forEach(el => io.observe(el));
}

/* ---------- Motion effects (scrolling) — same maths as Elementor Pro's motion-fx ---------- */
function initMotionFx() {
  const items = [...document.querySelectorAll<HTMLElement>('[data-settings*="motion_fx_motion_fx_scrolling"]')]
    .map(el => ({ el, s: settingsOf(el), target: (el.querySelector(':scope > .lk-w-container') as HTMLElement) || el }))
    .filter(({ s }) => s.motion_fx_motion_fx_scrolling === 'yes');
  if (!items.length || reduceMotion) return;
  items.forEach(({ target }) => { target.classList.add('lk-motion-effects-element'); target.style.setProperty('--e-transform-transition-duration', '100ms'); });
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const update = () => {
    const vh = innerHeight;
    for (const { el, s, target } of items) {
      if (Array.isArray(s.motion_fx_devices) && !s.motion_fx_devices.includes(device())) { target.style.transform = ''; continue; }
      const r = el.getBoundingClientRect();
      const passed = Math.min(100, Math.max(0, ((vh - r.top) / (vh + r.height)) * 100));
      const parts: string[] = [];
      const ranged = (key: string) => {
        const rng = s[`motion_fx_${key}_affectedRange`]?.sizes ?? { start: 0, end: 100 };
        const start = Number(rng.start ?? 0), end = Number(rng.end ?? 100);
        return clamp((passed - start) / Math.max(1, end - start)) * 100;
      };
      for (const axis of ['translateX', 'translateY'] as const) {
        if (s[`motion_fx_${axis}_effect`] !== 'yes') continue;
        let p = ranged(axis);
        if (s[`motion_fx_${axis}_direction`] === 'negative') p = 100 - p;
        const v = -(p - 50) * Number(s[`motion_fx_${axis}_speed`]?.size ?? 4);
        target.style.setProperty(`--${axis}`, `${v.toFixed(2)}px`);
        parts.push(`${axis}(var(--${axis}))`);
      }
      if (s.motion_fx_rotateZ_effect === 'yes') {
        let p = ranged('rotateZ'); if (s.motion_fx_rotateZ_direction === 'negative') p = 100 - p;
        target.style.setProperty('--rotateZ', `${(-(p - 50) * Number(s.motion_fx_rotateZ_speed?.size ?? 1) * 0.36).toFixed(2)}deg`);
        parts.push('rotateZ(var(--rotateZ))');
      }
      if (s.motion_fx_scale_effect === 'yes') {
        const rng = s.motion_fx_scale_range?.sizes ?? { start: 20, end: 80 };
        const speed = Number(s.motion_fx_scale_speed?.size ?? 4) / 10;
        const start = Number(rng.start), end = Number(rng.end);
        const k = clamp((passed - start) / Math.max(1, end - start));
        const dir = s.motion_fx_scale_direction || 'out-in';
        const inside = passed >= start && passed <= end;
        const scale = dir === 'out-in' ? 1 + speed * k
          : dir === 'in-out' ? 1 + speed * (1 - k)
          : dir === 'in-out-in' ? (inside ? 1 : 1 + speed * (passed < start ? 1 - passed / start : (passed - end) / (100 - end)))
          : (inside ? 1 + speed : 1 + speed * (passed < start ? passed / start : (100 - passed) / (100 - end))); // out-in-out
        target.style.setProperty('--scale', String(+scale.toFixed(5)));
        parts.push('scale(var(--scale))');
      }
      if (s.motion_fx_opacity_effect === 'yes') {
        const rng = s.motion_fx_opacity_range?.sizes ?? { start: 20, end: 80 };
        const level = Number(s.motion_fx_opacity_level?.size ?? 10) / 10;
        const k = clamp((passed - Number(rng.start)) / Math.max(1, Number(rng.end) - Number(rng.start)));
        const dir = s.motion_fx_opacity_direction || 'out-in';
        target.style.setProperty('--opacity', String(dir === 'in-out' ? 1 - level * k : 1 - level + level * k));
        target.style.opacity = 'var(--opacity)';
      }
      target.style.transform = parts.join(' ');
    }
  };
  let raf = 0;
  addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); }, { passive: true });
  addEventListener('resize', update);
  update();
}

/* ---------- Accordions ---------- */
function slide(el: HTMLElement, open: boolean) {
  if (reduceMotion) { el.style.display = open ? 'block' : 'none'; return; }
  el.style.overflow = 'hidden';
  if (open) {
    el.style.display = 'block';
    const h = el.scrollHeight;
    el.animate([{ height: '0px' }, { height: `${h}px` }], { duration: 300, easing: 'ease' }).onfinish = () => { el.style.overflow = ''; };
  } else {
    const h = el.scrollHeight;
    el.animate([{ height: `${h}px` }, { height: '0px' }], { duration: 300, easing: 'ease' }).onfinish = () => { el.style.display = 'none'; el.style.overflow = ''; };
  }
}
function initAccordions() {
  // Elementor classic accordion & toggle
  document.querySelectorAll<HTMLElement>('.lk-accordion, .lk-toggle').forEach(acc => {
    const isToggle = acc.classList.contains('lk-toggle');
    const titles = [...acc.querySelectorAll<HTMLElement>('.lk-tab-title')];
    const contentOf = (t: HTMLElement) => acc.querySelector<HTMLElement>(`#${t.getAttribute('aria-controls')}`) || (t.nextElementSibling as HTMLElement);
    titles.forEach(t => { const c = contentOf(t); if (c) c.style.display = t.classList.contains('lk-active') ? 'block' : 'none'; });
    const widget = acc.closest('[data-settings]');
    const s = widget ? settingsOf(widget) : {};
    if (!isToggle && !titles.some(t => t.classList.contains('lk-active')) && titles[0] && s.default_active !== 'none') {
      titles[0].classList.add('lk-active'); titles[0].setAttribute('aria-expanded', 'true');
      const c = contentOf(titles[0]); if (c) { c.classList.add('lk-active'); c.style.display = 'block'; }
    }
    titles.forEach(t => t.addEventListener('click', () => {
      const open = !t.classList.contains('lk-active');
      if (!isToggle) titles.forEach(o => { if (o !== t && o.classList.contains('lk-active')) { o.classList.remove('lk-active'); o.setAttribute('aria-expanded', 'false'); const c = contentOf(o); c?.classList.remove('lk-active'); if (c) slide(c, false); } });
      t.classList.toggle('lk-active', open); t.setAttribute('aria-expanded', String(open));
      const c = contentOf(t); c?.classList.toggle('lk-active', open); if (c) slide(c, open);
    }));
  });
  // Essential Addons advanced accordion
  document.querySelectorAll<HTMLElement>('.lk-ea-adv-accordion').forEach(acc => {
    const toggle = acc.dataset.accordionType === 'toggle';
    const heads = [...acc.querySelectorAll<HTMLElement>('.lk-ea-accordion-header')];
    heads.forEach(h => {
      const c = h.nextElementSibling as HTMLElement;
      if (c) c.style.display = h.classList.contains('lk-active-default') || h.classList.contains('active') ? 'block' : 'none';
      if (h.classList.contains('lk-active-default')) h.classList.add('active');
      h.addEventListener('click', () => {
        const open = !h.classList.contains('active');
        if (!toggle) heads.forEach(o => { if (o !== h && o.classList.contains('active')) { o.classList.remove('active'); slide(o.nextElementSibling as HTMLElement, false); } });
        h.classList.toggle('active', open); slide(c, open);
      });
    });
  });
}

/* ---------- Animated Headline (Elementor Pro) + Fancy Text (Essential Addons, typed.js) ---------- */
const HIGHLIGHT_PATHS: Record<string, string[]> = {
  circle: ['M325,18C228.7-8.3,118.5,8.3,78,21C22.4,38.4,4.6,54.6,5.6,77.6c1.4,32.4,52.2,54,142.6,63.7 c66.2,7.1,212.2,7.5,273.5-8.3c64.4-16.6,104.3-57.6,33.8-98.2C386.7-4.9,179.4-1.4,126.3,20.7'],
  underline_zigzag: ['M9.3,127.3c49.3-3,150.7-7.6,199.7-7.4c121.9,0.4,189.9,0.4,282.3,7.2C380.1,129.6,181.2,130.6,70,139 c82.6-2.9,254.2-1,335.9,1.3c-56,1.4-137.2-0.3-197.1,9'],
  x: ['M497.4,23.9C301.6,40,155.9,80.6,4,144.4', 'M14.1,27.6c204.5,20.3,393.8,74,467.3,111.7'],
  strikethrough: ['M3,75h493.5'],
  curly: ['M3,146.1c17.1-8.8,33.5-17.8,51.4-17.8c15.6,0,17.1,18.1,30.2,18.1c22.9,0,36-18.6,53.9-18.6 c17.1,0,21.3,18.5,37.5,18.5c21.3,0,31.8-18.6,49-18.6c22.1,0,18.8,18.8,36.8,18.8c18.8,0,37.5-18.6,49-18.6c20.4,0,17.1,19,36.8,19 c22.9,0,36.8-20.6,54.7-18.6c17.7,1.4,7.1,19.5,33.5,18.8c17.1,0,47.2-6.5,61.1-15.6'],
  diagonal: ['M13.5,15.5c131,13.7,289.3,55.5,475,125.5'],
  double: ['M8.4,143.1c14.2-8,97.6-8.8,200.6-9.2c122.3-0.4,287.5,7.2,287.5,7.2', 'M8,19.4c72.3-5.3,162-7.8,216-7.8c54,0,136.2,0,267,7.8'],
  double_underline: ['M5,125.4c30.5-3.8,137.9-7.6,177.3-7.6c117.2,0,252.2,4.7,312.7,7.6', 'M26.9,143.8c55.1-6.1,126-6.3,162.2-6.1c46.5,0.2,203.9,3.2,268.9,6.4'],
  underline: ['M7.7,145.6C109,125,299.9,116.2,401,121.3c42.1,2.2,87.6,11.8,87.3,25.7'],
};
function initAnimatedHeadlines() {
  document.querySelectorAll<HTMLElement>('.lk-w-animated-headline').forEach(w => {
    const s = settingsOf(w);
    const headline = w.querySelector<HTMLElement>('.lk-headline');
    const wrapper = headline?.querySelector<HTMLElement>('.lk-headline-dynamic-wrapper');
    if (!headline || !wrapper) return;
    if (s.headline_style === 'highlight') {
      const paths = HIGHLIGHT_PATHS[s.marker || 'circle'] ?? HIGHLIGHT_PATHS.circle;
      if (!wrapper.querySelector('svg')) wrapper.insertAdjacentHTML('beforeend', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 150" preserveAspectRatio="none" aria-hidden="true">${paths.map(d => `<path d="${d}"></path>`).join('')}</svg>`);
      const duration = Number(s.highlight_animation_duration ?? 1200), delay = Number(s.highlight_iteration_delay ?? 8000);
      const cycle = () => {
        headline.classList.remove('lk-hide-highlight');
        headline.classList.add('lk-animated');
        if (s.loop !== 'yes' || reduceMotion) return;
        setTimeout(() => {
          headline.classList.add('lk-hide-highlight');
          setTimeout(() => { headline.classList.remove('lk-animated'); requestAnimationFrame(() => requestAnimationFrame(cycle)); }, 1000);
        }, duration + delay);
      };
      const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); cycle(); } });
      io.observe(headline);
      return;
    }
    // Rotating headline
    const words: string[] = (s.rotating_text || '').split('\n').map((x: string) => x.trim()).filter(Boolean);
    if (words.length < 2 || reduceMotion) return;
    const type = s.animation_type || 'typing';
    const hold = Number(s.rotate_iteration_delay ?? 2500);
    wrapper.innerHTML = words.map((t, i) => `<span class="lk-headline-dynamic-text ${i ? 'lk-headline-text-inactive' : 'lk-headline-text-active'}">${t.replace(/ /g, '&nbsp;')}</span>`).join('');
    const spans = [...wrapper.querySelectorAll<HTMLElement>('.lk-headline-dynamic-text')];
    let i = 0;
    const show = (n: number) => spans.forEach((sp, k) => { sp.classList.toggle('lk-headline-text-active', k === n); sp.classList.toggle('lk-headline-text-inactive', k !== n); });
    const next = () => {
      i = (i + 1) % spans.length;
      if (type === 'typing') {
        wrapper.classList.add('lk-headline-typing-selected');
        setTimeout(() => {
          wrapper.classList.remove('lk-headline-typing-selected'); show(i);
          let k = 0; const txt = words[i];
          const tick = () => { spans[i].textContent = txt.slice(0, ++k); if (k < txt.length) setTimeout(tick, 90); else setTimeout(next, hold); };
          tick();
        }, 500);
      } else { show(i); setTimeout(next, hold); }
    };
    setTimeout(next, hold);
  });

  // Essential Addons Fancy Text (typed.js behaviour)
  if (document.querySelector('.lk-ea-fancy-text-container') && !document.getElementById('lk-typed-css')) {
    document.head.insertAdjacentHTML('beforeend', '<style id="lk-typed-css">.lk-typed-cursor{opacity:1}.lk-typed-cursor.lk-typed-cursor--blink{animation:typedjsBlink .7s infinite}@keyframes typedjsBlink{50%{opacity:0}}</style>');
  }
  document.querySelectorAll<HTMLElement>('.lk-ea-fancy-text-container').forEach(box => {
    const el = box.querySelector<HTMLElement>('.lk-ea-fancy-text-strings');
    if (!el) return;
    const strs = (box.dataset.fancyText || '').split('|');
    const speed = Number(box.dataset.fancyTextSpeed || 50), back = Number(box.dataset.fancyTextDelay || 2500);
    const loop = box.dataset.fancyTextLoop === 'yes';
    const transition = box.dataset.fancyTextTransitionType || 'typing';
    el.style.display = 'inline-block';
    if (transition !== 'typing' || reduceMotion) { el.textContent = strs.filter(Boolean)[0] ?? ''; return; }
    let cursor: HTMLElement | null = null;
    if (box.dataset.fancyTextCursor === 'yes') { cursor = document.createElement('span'); cursor.className = 'lk-typed-cursor'; cursor.textContent = '|'; el.after(cursor); }
    const blink = (on: boolean) => cursor?.classList.toggle('lk-typed-cursor--blink', on);
    let i = 0;
    const type = (k = 0) => {
      blink(false);
      const txt = strs[i];
      el.textContent = txt.slice(0, k);
      if (k < txt.length) setTimeout(() => type(k + 1), speed + Math.round(Math.random() * speed / 2));
      else { blink(true); if (loop || i < strs.length - 1) setTimeout(() => erase(txt.length), back); }
    };
    const erase = (k: number) => {
      blink(false);
      el.textContent = strs[i].slice(0, k);
      if (k > 0) setTimeout(() => erase(k - 1), speed);
      else { i = (i + 1) % strs.length; setTimeout(() => type(), 500); }
    };
    el.textContent = '';
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); type(); } });
    io.observe(box);
  });
}

/* ---------- Carousels (Swiper replacement) ---------- */
function initCarousels() {
  document.querySelectorAll<HTMLElement>('.lk-swiper, .lk-swiper-container').forEach(sw => {
    const wrap = sw.querySelector<HTMLElement>('.lk-swiper-wrapper');
    if (!wrap || sw.dataset.ldInit) return;
    sw.dataset.ldInit = '1';
    wrap.querySelectorAll('.lk-swiper-slide-duplicate').forEach(d => d.remove());
    const slides = [...wrap.querySelectorAll<HTMLElement>(':scope > .lk-swiper-slide')];
    const widget = sw.closest('[data-settings]');
    const s = widget ? settingsOf(widget) : {};
    const optsAttr = sw.closest('[data-items]') as HTMLElement | null;
    const perView = () => Number(optsAttr?.dataset[`items${device() === 'desktop' ? '' : device() === 'tablet' ? 'Tablet' : 'Mobile'}`] ?? pick(s, 'items')?.size ?? pick(s, 'slides_to_show') ?? (device() === 'mobile' ? 1 : 3));
    const gap = Number(optsAttr?.dataset.margin ?? s.margin?.size ?? s.image_spacing_custom?.size ?? 20);
    Object.assign(wrap.style, { display: 'flex', gap: `${gap}px`, overflowX: 'auto', scrollSnapType: 'x mandatory', scrollbarWidth: 'none', transform: 'none' });
    const layout = () => { const n = perView(); slides.forEach(sl => { sl.style.flex = `0 0 calc((100% - ${(n - 1) * gap}px) / ${n})`; sl.style.width = 'auto'; sl.style.scrollSnapAlign = 'start'; }); };
    // Pagination dots (Swiper renders one bullet per "page" of slides)
    const pagSel = optsAttr?.dataset.pagination;
    const pag = (pagSel && document.querySelector<HTMLElement>(pagSel)) || sw.parentElement?.querySelector<HTMLElement>('.lk-swiper-pagination');
    const dotsOn = !optsAttr || optsAttr.dataset.dots === undefined || optsAttr.dataset.dots === '1';
    const renderDots = () => {
      if (!pag || !dotsOn) return;
      const pages = Math.max(1, Math.ceil(slides.length / perView()));
      const cur = Math.min(pages - 1, Math.round(wrap.scrollLeft / Math.max(1, wrap.clientWidth)));
      pag.classList.add('lk-swiper-pagination-clickable', 'lk-swiper-pagination-bullets', 'lk-swiper-pagination-horizontal');
      pag.classList.toggle('lk-swiper-pagination-lock', pages === 1);
      pag.innerHTML = Array.from({ length: pages }, (_, i) => `<span class="lk-swiper-pagination-bullet${i === cur ? ' lk-swiper-pagination-bullet-active' : ''}" tabindex="0" role="button" aria-label="Go to slide ${i + 1}"></span>`).join('');
      pag.querySelectorAll<HTMLElement>('.lk-swiper-pagination-bullet').forEach((b, i) => b.addEventListener('click', () => wrap.scrollTo({ left: i * wrap.clientWidth, behavior: 'smooth' })));
    };
    layout(); renderDots();
    addEventListener('resize', () => { layout(); renderDots(); });
    wrap.addEventListener('scroll', () => { clearTimeout((wrap as any)._t); (wrap as any)._t = setTimeout(renderDots, 120); }, { passive: true });
    const step = (dir: number) => {
      const w = slides[0]?.getBoundingClientRect().width + gap;
      const max = wrap.scrollWidth - wrap.clientWidth - 2;
      if (dir > 0 && wrap.scrollLeft >= max) wrap.scrollTo({ left: 0, behavior: 'smooth' });
      else if (dir < 0 && wrap.scrollLeft <= 0) wrap.scrollTo({ left: max, behavior: 'smooth' });
      else wrap.scrollBy({ left: dir * w, behavior: 'smooth' });
    };
    const scope = sw.closest('.lk-w-container') || sw.parentElement!;
    scope.querySelectorAll('.lk-swiper-button-next').forEach(b => b.addEventListener('click', () => step(1)));
    scope.querySelectorAll('.lk-swiper-button-prev').forEach(b => b.addEventListener('click', () => step(-1)));
    const autoplay = optsAttr?.dataset.autoplay ?? s.autoplay ?? (s.autoplay_speed ? 'yes' : undefined);
    const speed = Number(optsAttr?.dataset.autoplaySpeed ?? s.autoplay_speed ?? 3000);
    if (autoplay && autoplay !== 'no' && autoplay !== '0' && !reduceMotion && slides.length > perView()) {
      let paused = false;
      sw.addEventListener('mouseenter', () => (paused = true));
      sw.addEventListener('mouseleave', () => (paused = false));
      setInterval(() => { if (!paused) step(1); }, Math.max(1500, speed));
    }
  });
}

/* ---------- Elementor Pro gallery (what the e-gallery library does for the grid layout) ---------- */
function initGalleries() {
  document.querySelectorAll<HTMLElement>('.lk-w-gallery').forEach(w => {
    const s = settingsOf(w);
    const g = w.querySelector<HTMLElement>('.lk-gallery__container');
    if (!g) return;
    const items = [...g.querySelectorAll<HTMLElement>('.lk-e-gallery-item')];
    const ratio = String(s.aspect_ratio || '3:2').split(':').map(Number);
    const aspect = (ratio[1] / ratio[0]) * 100;
    g.classList.add('lk-gallery-container', `lk-gallery-${s.gallery_layout || 'grid'}`, 'lk-gallery--ltr');
    if (s.lazyload === 'yes') g.classList.add('lk-gallery--lazyload');
    const layout = () => {
      const cols = Number(pick(s, 'columns') ?? s.columns ?? 4);
      const gap = Number((pick(s, 'gap') ?? s.gap)?.size ?? 10);
      const rows = Math.ceil(items.length / cols);
      g.style.cssText = `--hgap: ${gap}px; --vgap: ${gap}px; --animation-duration: 350ms; --columns: ${cols}; --rows: ${rows}; --aspect-ratio: ${aspect}%; --container-aspect-ratio: ${(aspect * rows) / cols}%;`;
    };
    layout();
    addEventListener('resize', layout);
    const load = (img: HTMLElement) => {
      if (!img.dataset.thumbnail || img.classList.contains('lk-gallery-image-loaded')) return;
      img.style.backgroundImage = `url("${img.dataset.thumbnail}")`;
      img.classList.add('lk-gallery-image-loaded');
    };
    const io = new IntersectionObserver(entries => entries.forEach(e => { if (e.isIntersecting) { load(e.target as HTMLElement); io.unobserve(e.target); } }), { rootMargin: '200px' });
    g.querySelectorAll<HTMLElement>('.lk-gallery-image').forEach(img => (s.lazyload === 'yes' ? io.observe(img) : load(img)));
  });
}

/* ---------- Header: hide on scroll down, show on scroll up (custom script from the WordPress site) ---------- */
function initHideHeader() {
  const header = document.getElementById('hide-header');
  if (!header) return;
  const logo = document.querySelector<HTMLElement>('.lk-header_logo.lk-logo img');
  const top = document.getElementById('top-header');
  let prev = scrollY;
  const css = (el: HTMLElement | null, o: Record<string, string>) => el && Object.assign(el.style, o);
  header.classList.add('lk-sticky');
  addEventListener('scroll', () => {
    const cur = scrollY;
    const topVisible = !!top && top.offsetParent !== null; // read layout before any style writes
    if (cur > 0) header.classList.add('lk-sticky--active', 'lk-sticky--effects');
    css(header, { width: '100%', marginTop: '0px', marginBottom: '0px' });
    if (prev > cur) {
      css(header, { top: '0' });
      if (cur === 0 && topVisible) {
        css(header, { position: 'relative', transition: 'all .4s ease', padding: '20px 0' });
        css(logo, { transform: 'scale(1)' });
      } else {
        css(header, { position: 'fixed', transition: 'none', padding: '0' });
        css(logo, { transform: 'scale(.8)' });
      }
    } else if (cur === 0) {
      css(header, { position: 'relative', top: '0', transition: 'all .4s ease', padding: '20px 0' });
      css(logo, { transform: 'scale(1)' });
    } else {
      css(header, { position: 'fixed', top: '-200px', transition: 'all .4s ease' });
    }
    prev = cur;
  }, { passive: true });
}

/* ---------- Nav menu: keyboard/touch support for drop-downs (hover is CSS) ---------- */
function initNavMenus() {
  document.querySelectorAll<HTMLElement>('.lk-nav-menu--main .lk-wp-menu-item-has-children > a').forEach(a => {
    a.setAttribute('aria-haspopup', 'true');
    a.addEventListener('click', e => {
      const li = a.parentElement!;
      const isTouch = matchMedia('(hover: none)').matches;
      if (a.getAttribute('href') === '#' || (isTouch && !li.classList.contains('lk-open'))) {
        e.preventDefault();
        li.parentElement?.querySelectorAll(':scope > li.lk-open').forEach(x => x !== li && x.classList.remove('lk-open'));
        li.classList.toggle('lk-open');
      }
    });
  });
  document.addEventListener('click', e => {
    if (!(e.target as Element).closest('.lk-nav-menu')) document.querySelectorAll('.lk-nav-menu li.lk-open').forEach(li => li.classList.remove('lk-open'));
  });
}

/* ---------- Search: full-screen skin ---------- */
function initSearch() {
  document.querySelectorAll<HTMLElement>('.lk-search-form--skin-full_screen').forEach(w => {
    const form = w.querySelector<HTMLFormElement>('.lk-search-form');
    const toggle = w.querySelector<HTMLElement>('.lk-search-form__toggle');
    const box = w.querySelector<HTMLElement>('.lk-search-form__container');
    const input = w.querySelector<HTMLInputElement>('input[type="search"]');
    if (!form || !toggle || !box) return;
    const open = () => { box.classList.add('lk-search-form--full-screen', 'lk-lightbox'); document.body.style.overflow = 'hidden'; setTimeout(() => input?.focus(), 50); };
    const close = () => { box.classList.remove('lk-search-form--full-screen', 'lk-lightbox'); document.body.style.overflow = ''; };
    toggle.addEventListener('click', open);
    toggle.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    w.querySelector('.lk-dialog-close-button')?.addEventListener('click', close);
    box.addEventListener('click', e => { if (e.target === box) close(); });
    addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  });
}

/* ---------- Popups (Elementor Pro) ---------- */
function initPopups() {
  const cfg = (window as any).ldConfig?.popups ?? {};
  const open = (id: string) => {
    const modal = document.getElementById(`lk-popup-modal-${id}`);
    if (!modal) return;
    const s = cfg[id] ?? {};
    const content = modal.querySelector<HTMLElement>('.lk-dialog-widget-content')!;
    modal.classList.add('lk-shown');
    modal.style.display = 'flex';
    modal.querySelectorAll<HTMLElement>('[data-elementor-type="popup"]').forEach(t => { t.style.display = 'block'; });
    if (s.prevent_scroll === 'yes') document.body.classList.add('lk-dialog-prevent-scroll');
    const anim = s.entrance_animation;
    if (anim && anim !== 'none' && !reduceMotion) {
      content.classList.remove('reverse');
      content.classList.add('animated', anim);
      const d = s.entrance_animation_duration?.size;
      if (d) content.style.animationDuration = `${d}s`;
    }
    modal.querySelectorAll<HTMLElement>('.lk-invisible').forEach(el => el.classList.remove('lk-invisible'));
    modal.dispatchEvent(new CustomEvent('ld:popup-open'));
  };
  const close = (id: string) => {
    const modal = document.getElementById(`lk-popup-modal-${id}`);
    if (!modal) return;
    const s = cfg[id] ?? {};
    const content = modal.querySelector<HTMLElement>('.lk-dialog-widget-content')!;
    const done = () => { modal.classList.remove('lk-shown'); modal.style.display = 'none'; content.classList.remove('animated', 'reverse', s.exit_animation, s.entrance_animation); document.body.classList.remove('lk-dialog-prevent-scroll'); };
    const anim = s.exit_animation;
    if (anim && anim !== 'none' && !reduceMotion) {
      content.classList.remove(s.entrance_animation);
      content.classList.add('animated', anim, 'reverse');
      content.addEventListener('animationend', done, { once: true });
      setTimeout(done, 1500);
    } else done();
  };
  Object.entries(cfg).forEach(([id, s]: [string, any]) => {
    const modal = document.getElementById(`lk-popup-modal-${id}`);
    if (!modal) return;
    modal.querySelector('.lk-dialog-close-button')?.addEventListener('click', e => { e.preventDefault(); close(id); });
    modal.addEventListener('click', e => { if (e.target === modal && s.prevent_close_on_background_click !== 'yes') close(id); });
    addEventListener('keydown', e => { if (e.key === 'Escape' && modal.classList.contains('lk-shown')) close(id); });
    if (s.open_selector) document.addEventListener('click', e => {
      const t = (e.target as Element).closest(s.open_selector);
      if (t) { e.preventDefault(); open(id); }
    });
    const trig = s.triggers;
    if (trig && trig.scrolling === 'yes') {
      const key = `ld-popup-${id}`;
      const once = s.timing?.times === 'yes';
      const store = s.timing?.times_period === 'session' ? sessionStorage : localStorage;
      const limit = Number(s.timing?.times_times ?? 1);
      const shown = () => Number(store.getItem(key) || 0);
      const onScroll = () => {
        const pct = (scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight)) * 100;
        if (pct >= Number(trig.scrolling_offset ?? 50)) {
          removeEventListener('scroll', onScroll);
          if (once && shown() >= limit) return;
          store.setItem(key, String(shown() + 1));
          open(id);
        }
      };
      if (!(once && shown() >= limit)) addEventListener('scroll', onScroll, { passive: true });
    }
  });
  // Close buttons inside popup content (Elementor "close popup" actions) and #elementor-action links
  document.addEventListener('click', e => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[href*="elementor-action"]');
    if (!a) return;
    const href = decodeURIComponent(a.getAttribute('href') || '');
    const m = href.match(/action=([\w:]+)(?:&settings=([\w=+/]+))?/);
    if (!m) return;
    e.preventDefault();
    let settings: any = {};
    try { settings = m[2] ? JSON.parse(atob(m[2])) : {}; } catch { /* ignore */ }
    if (m[1] === 'popup:open' && settings.id) open(String(settings.id));
    if (m[1] === 'popup:close') { const modal = a.closest('.lk-popup-modal'); if (modal) close(modal.id.replace('lk-popup-modal-', '')); }
  });
}

/* ---------- Multi-step forms (Elementor Pro "Step" fields) ----------
   Rebuilds the same DOM Elementor Pro's form-steps script creates: each Step field becomes an
   .e-form__step wrapper holding the fields after it, with Back/Next buttons and a progress bar. */
function initFormSteps() {
  document.querySelectorAll<HTMLFormElement>('form.lk-form').forEach(form => {
    const wrapper = form.querySelector<HTMLElement>('.lk-form-fields-wrapper');
    const markers = wrapper ? [...wrapper.querySelectorAll<HTMLElement>(':scope > .lk-field-type-step')] : [];
    if (!wrapper || !markers.length || form.querySelector('.lk-form__step')) return;
    const widget = form.closest<HTMLElement>('.lk-w-form');
    let settings: any = {};
    try { settings = JSON.parse(widget?.dataset.settings || '{}'); } catch {}
    const submit = wrapper.querySelector<HTMLElement>(':scope > .lk-field-type-submit');

    // move every field after a marker into that marker
    const steps: HTMLElement[] = [];
    let cur: HTMLElement | null = null;
    for (const el of [...wrapper.children] as HTMLElement[]) {
      if (el.classList.contains('lk-field-type-step')) {
        cur = el;
        el.classList.remove('lk-field-group');
        el.classList.add('lk-form__step');
        steps.push(el);
      } else if (cur && el !== submit) cur.appendChild(el);
    }
    const button = (dir: 'next' | 'previous', label: string) => {
      const w = document.createElement('div');
      w.className = `lk-field-group lk-form__buttons__wrapper lk-field-type-${dir}`;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `lk-button lk-size-sm lk-form__buttons__wrapper__button lk-form__buttons__wrapper__button-${dir}`;
      b.dataset.direction = dir;
      b.textContent = label;
      w.appendChild(b);
      return w;
    };
    steps.forEach((step, i) => {
      const data = step.querySelector<HTMLElement>('.lk-field-step')?.dataset ?? {};
      const box = document.createElement('div');
      box.className = 'lk-form__buttons lk-column lk-col-100';
      if (i > 0) box.appendChild(button('previous', data.previousbutton || settings.step_previous_label || 'Previous'));
      if (i < steps.length - 1) box.appendChild(button('next', data.nextbutton || settings.step_next_label || 'Next'));
      else if (submit) {
        submit.classList.remove('lk-column', 'lk-col-100', 'lk-form__buttons');
        submit.classList.add('lk-form__buttons__wrapper');
        submit.querySelector('button')?.classList.add('lk-form__buttons__wrapper__button');
        box.appendChild(submit);
      }
      step.appendChild(box);
      if (i > 0) step.classList.add('lk-hidden');
    });

    // progress indicator (this site only uses the progress-bar type)
    let meter: HTMLElement | null = null;
    const type = settings.step_type || 'number_text';
    if (type === 'progress_bar') {
      const ind = document.createElement('div');
      ind.className = 'lk-form__indicators lk-form__indicators--type-progress_bar';
      ind.innerHTML = '<div class="lk-form__indicators__indicator__progress"><div class="lk-form__indicators__indicator__progress__meter"></div></div>';
      form.insertBefore(ind, wrapper);
      meter = ind.querySelector('.lk-form__indicators__indicator__progress__meter');
    }

    let current = 0;
    const show = (n: number) => {
      current = n;
      steps.forEach((s, i) => s.classList.toggle('lk-hidden', i !== n));
      const pct = Math.floor(((n + 1) / steps.length) * 100) + '%';
      widget?.style.setProperty('--e-form-steps-indicator-progress-meter-width', pct);
      if (meter) meter.textContent = pct;
    };
    show(0);
    form.addEventListener('click', e => {
      const b = (e.target as Element).closest<HTMLButtonElement>('.lk-form__buttons__wrapper__button[data-direction]');
      if (!b || !form.contains(b)) return;
      if (b.dataset.direction === 'previous') return show(Math.max(0, current - 1));
      // validate the fields of the current step before moving on
      for (const f of steps[current].querySelectorAll<HTMLInputElement>('input, select, textarea')) {
        if (!f.checkValidity()) { f.reportValidity(); return; }
      }
      show(Math.min(steps.length - 1, current + 1));
    });
    form.addEventListener('ld-form-success', () => show(0));
  });
}

/* ---------- Forms: Elementor / Mailchimp forms submitted to the new endpoint ---------- */
function initForms() {
  const endpoint: string = (window as any).ldConfig?.formEndpoint || '';
  document.querySelectorAll<HTMLFormElement>('form[data-ld-form]').forEach(form => {
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      const data = new FormData(form);
      if (data.get('ld_hp')) return;
      const btn = form.querySelector<HTMLButtonElement>('[type="submit"]');
      form.classList.add('lk-form-waiting');
      if (btn) btn.disabled = true;
      form.querySelectorAll('.lk-message, .lk-form-message').forEach(m => m.remove());
      const msg = document.createElement('div');
      try {
        const res = endpoint
          ? await fetch(endpoint, { method: 'POST', body: data, headers: { Accept: 'application/json' } })
          : await fetch('/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(data as any).toString() });
        if (!res.ok) throw new Error(String(res.status));
        msg.className = 'lk-message lk-message-success lk-form-message';
        msg.setAttribute('role', 'alert');
        msg.textContent = form.classList.contains('lk-mc4wp-form') ? 'Thank you, your sign-up request was successful!' : 'Your submission was successful.';
        form.reset();
        form.dispatchEvent(new Event('ld-form-success'));
        (window as any).gtag?.('event', 'generate_lead', { form_name: form.getAttribute('name') });
        (window as any).fbq?.('track', 'Lead');
      } catch {
        msg.className = 'lk-message lk-message-danger lk-form-message';
        msg.setAttribute('role', 'alert');
        msg.textContent = 'Your submission failed because of an error. Please call 936-446-7629 or email info@lukendigital.com.';
      } finally {
        form.classList.remove('lk-form-waiting');
        if (btn) btn.disabled = false;
        form.appendChild(msg);
      }
    });
  });
}

/* ---------- Share buttons ---------- */
function initShare() {
  const nets: Record<string, string> = {
    facebook: 'https://www.facebook.com/sharer.php?u={url}',
    linkedin: 'https://www.linkedin.com/shareArticle?mini=true&url={url}&title={text}',
    twitter: 'https://twitter.com/intent/tweet?text={text}%20{url}',
    x: 'https://x.com/intent/tweet?text={text}%20{url}',
    pinterest: 'https://www.pinterest.com/pin/create/button/?url={url}',
    whatsapp: 'https://api.whatsapp.com/send?text={text}%20{url}',
    reddit: 'https://reddit.com/submit?url={url}&title={text}',
    telegram: 'https://telegram.me/share/url?url={url}&text={text}',
    email: 'mailto:?subject={text}&body={url}',
  };
  document.querySelectorAll<HTMLElement>('.lk-share-btn').forEach(btn => {
    const net = [...btn.classList].find(c => c.startsWith('lk-share-btn_'))?.replace('lk-share-btn_', '');
    if (!net || !nets[net]) return;
    const go = () => {
      const href = nets[net].replace('{url}', encodeURIComponent(location.href)).replace('{text}', encodeURIComponent(document.title));
      if (net === 'email') location.href = href; else open(href, '', 'width=600,height=500');
    };
    btn.addEventListener('click', go);
    btn.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  });
}

/* ---------- Lazy background images (Elementor adds .e-lazyloaded when a section nears the viewport) ---------- */
function initLazyBackgrounds() {
  const els = document.querySelectorAll<HTMLElement>('.lk-con.lk-parent');
  if (!els.length) return;
  const io = new IntersectionObserver(entries => {
    const hits = entries.filter(e => e.isIntersecting);
    if (!hits.length) return;
    requestAnimationFrame(() => hits.forEach(e => { e.target.classList.add('lk-lazyloaded'); io.unobserve(e.target); }));
  }, { rootMargin: '300px 0px' });
  els.forEach(el => io.observe(el));
}

/* ---------- Third-party scripts: loaded on first interaction, in their original order ---------- */
function initDeferredThirdParty() {
  let started = false;
  const events = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'scroll', 'wheel'];
  const start = () => {
    if (started) return;
    started = true;
    events.forEach(ev => removeEventListener(ev, onEvent));
    let chain: Promise<unknown> = Promise.resolve();
    const pending: Promise<unknown>[] = [];
    document.querySelectorAll<HTMLLinkElement>('link[rel="ld-deferred-style"]').forEach(l => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = l.dataset.href!; document.head.appendChild(css);
    });
    document.querySelectorAll<HTMLScriptElement>('script[type="text/ld-deferred"]').forEach(ph => {
      const s = document.createElement('script');
      [...ph.attributes].forEach(a => { if (a.name.startsWith('data-') && a.name !== 'data-src') s.setAttribute(a.name, a.value); });
      if (ph.dataset.src) {
        s.src = ph.dataset.src;
        s.async = false; // keep original execution order
        pending.push(new Promise(res => { s.onload = s.onerror = res; }));
        ph.replaceWith(s);
      } else {
        // Inline snippets run after the external scripts before them have loaded.
        // "window.onload = function(){...}" (Calendly) is run directly, since the page has already loaded.
        const code = (ph.textContent || '').replace(/window\.onload\s*=\s*function\s*\(\)\s*\{([\s\S]*)\}\s*;?\s*$/, '(function(){$1})();');
        const before = [...pending];
        chain = chain.then(() => Promise.all(before)).then(() => { s.textContent = code; ph.replaceWith(s); });
      }
    });
  };
  // Only real visitor input counts. Chrome sends synthetic pointer moves (no movement) and scroll events at the
  // very top while a page loads; those used to load the analytics during speed tests (PageSpeed desktop).
  const onEvent = (e: Event) => {
    if (!e.isTrusted) return;
    if (e.type === 'pointermove' && !(e as PointerEvent).movementX && !(e as PointerEvent).movementY) return;
    if (e.type === 'scroll' && scrollY < 1 && scrollX < 1) return;
    start();
  };
  events.forEach(ev => addEventListener(ev, onEvent, { passive: true }));
  // Keyboard/screen-reader users and visitors who come back to the tab also count as interaction
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && started === false && performance.now() > 15000) start(); });
}

/* ---------- Below-the-fold embeds (Trustindex reviews): load when scrolled near ---------- */
function initLazyEmbeds() {
  const els = document.querySelectorAll<HTMLScriptElement>('script[type="text/ld-lazy"]');
  if (!els.length) return;
  const io = new IntersectionObserver(entries => entries.forEach(e => {
    if (!e.isIntersecting) return;
    io.unobserve(e.target);
    const ph = (e.target as any).__ph as HTMLScriptElement;
    const s = document.createElement('script'); s.src = ph.dataset.src!; s.async = true; s.defer = true;
    ph.replaceWith(s);
  }), { rootMargin: '600px 0px' });
  els.forEach(ph => { const host = ph.parentElement!; (host as any).__ph = ph; io.observe(host); });
}

/* ---------- Essential Addons Advanced Menu (mobile/side menus) + current-page highlighting ---------- */
function initEaelMenus() {
  const here = location.pathname.replace(/\/?$/, '/');
  const same = (href: string | null) => {
    if (!href || href === '#') return false;
    try { return new URL(href, location.origin).pathname.replace(/\/?$/, '/') === here && new URL(href, location.origin).origin === location.origin; } catch { return false; }
  };
  document.querySelectorAll<HTMLElement>('.lk-ea-advanced-menu-container').forEach(cont => {
    const icon = cont.dataset.indicatorClass || '';
    const ul = cont.querySelector<HTMLElement>('ul.lk-ea-advanced-menu');
    if (!ul) return;
    ul.querySelectorAll<HTMLAnchorElement>('a').forEach(a => {
      if (same(a.getAttribute('href'))) { a.classList.add('lk-ea-item-active'); a.closest('li')?.classList.add('lk-wp-current-menu-item'); }
    });
    if (!ul.classList.contains('lk-ea-advanced-menu-vertical')) return;
    ul.querySelectorAll<HTMLElement>('ul.lk-wp-sub-menu').forEach(sub => {
      let depth = 0, p: HTMLElement | null = sub;
      while ((p = p.parentElement?.closest('ul.lk-wp-sub-menu') ?? null)) depth++;
      sub.querySelectorAll<HTMLAnchorElement>(':scope > li > a').forEach(a => { a.style.paddingLeft = `${40 + depth * 20}px`; });
      sub.style.display = 'none';
    });
    ul.querySelectorAll<HTMLElement>('li.lk-wp-menu-item-has-children').forEach(li => {
      const a = li.querySelector<HTMLElement>(':scope > a');
      const sub = li.querySelector<HTMLElement>(':scope > ul');
      if (!a || !sub || li.querySelector(':scope > .lk-ea-advanced-menu-indicator')) return;
      const ind = document.createElement('span');
      ind.className = 'lk-ea-advanced-menu-indicator';
      ind.innerHTML = icon;
      ind.setAttribute('role', 'button');
      ind.setAttribute('aria-label', `Toggle ${a.textContent?.trim()} sub-menu`);
      li.insertBefore(ind, sub);
      const place = () => { const lh = parseFloat(getComputedStyle(a).lineHeight); ind.style.top = `${Math.round((lh || a.offsetHeight) / 2)}px`; };
      place();
      li.closest('.lk-popup-modal')?.addEventListener('ld:popup-open', place);
      const toggle = (e: Event) => {
        e.preventDefault();
        const open = !ind.classList.contains('lk-ea-advanced-menu-indicator-open');
        ind.classList.toggle('lk-ea-advanced-menu-indicator-open', open);
        slide(sub, open);
      };
      ind.addEventListener('click', toggle);
      if (a.getAttribute('href') === '#') a.addEventListener('click', toggle);
    });
  });
  // Elementor nav menus inside popups (the header's own menu is marked when the page is built)
  document.querySelectorAll<HTMLAnchorElement>('.lk-popup-modal .lk-nav-menu a').forEach(a => {
    if (same(a.getAttribute('href'))) a.classList.add(a.classList.contains('lk-sub-item') ? 'lk-sub-item' : 'lk-item', 'lk-item-active');
  });
}

function init() {
  // Needed for the first paint / layout: run now
  initEntranceAnimations();
  initHideHeader();
  initAccordions();
  initGalleries();
  initCarousels();
  initMotionFx();
  initLazyBackgrounds();
  initDeferredThirdParty();
  initLazyEmbeds();
  // Everything that only matters once the visitor interacts: run when the browser is idle
  const idle = (fn: () => void) => ('requestIdleCallback' in window ? (window as any).requestIdleCallback(fn, { timeout: 2500 }) : setTimeout(fn, 200));
  idle(() => { initAnimatedHeadlines(); initEaelMenus(); });
  idle(() => { initFormSteps(); initNavMenus(); initSearch(); initPopups(); });
  idle(() => { initForms(); initShare(); });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
