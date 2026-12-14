(function() {
  'use strict';

  const configElement = document.getElementById('vexo-config');
  const config = configElement ? JSON.parse(configElement.textContent) : {};
  const scripts = new Map();
  function loadScript(src, attributes = {}, parent = document.head) {
    if (!src) return Promise.reject(new Error('Missing script URL'));
    if (scripts.has(src)) return scripts.get(src);
    const promise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      for (const [name, value] of Object.entries(attributes)) script.setAttribute(name, value);
      const timeout = setTimeout(() => {
        script.remove();
        reject(new Error('Script request timed out: ' + src));
      }, 10000);
      script.onload = () => { clearTimeout(timeout); resolve(); };
      script.onerror = () => { clearTimeout(timeout); reject(new Error('Script unavailable: ' + src)); };
      parent.append(script);
    });
    scripts.set(src, promise);
    return promise;
  }

  function pattern(element, seed) {
    if (!element || !config.assets.geopattern) return;
    loadScript(config.assets.geopattern).then(() => {
      if (window.GeoPattern) {
        const color = getComputedStyle(document.documentElement).getPropertyValue('--color-primary').trim();
        element.style.backgroundImage = window.GeoPattern.generate(seed, { color }).toDataUrl();
      }
    }).catch(error => console.warn('Vexo: using the CSS banner fallback.', error.message));
  }
  window.Vexo = { config, loadScript, pattern };

  const header = document.querySelector('.header');
  const menu = document.querySelector('.menu');
  const menuMask = document.querySelector('.menu-mask');
  const banner = document.getElementById('article-banner') || document.getElementById('about-banner');
  const topButton = document.querySelector('.scroll-top');
  let menuOpen = false;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const behavior = () => reducedMotion.matches ? 'auto' : 'smooth';

  if (banner) {
    if (banner.dataset.banner) banner.style.backgroundImage = 'url(' + JSON.stringify(banner.dataset.banner) + ')';
    else if (banner.id === 'article-banner') pattern(banner, banner.dataset.seed);
  }

  function syncHeader() {
    if (header) {
      header.classList.toggle('fixed-header', !banner || scrollY > header.offsetHeight || menuOpen);
      document.documentElement.style.setProperty('--header-height', header.offsetHeight + 8 + 'px');
    }
    if (topButton) {
      const visible = scrollY > 100;
      topButton.classList.toggle('opacity', visible);
      topButton.disabled = !visible;
    }
  }
  function toggleMenu(open) {
    menuOpen = open;
    menuMask.classList.toggle('open', open);
    menuMask.inert = !open;
    menu.setAttribute('aria-expanded', String(open));
    syncHeader();
  }
  if (menu && menuMask) {
    menu.addEventListener('click', () => toggleMenu(!menuOpen));
    menuMask.addEventListener('click', event => { if (event.target.closest('a')) toggleMenu(false); });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && menuOpen) { toggleMenu(false); menu.focus(); }
    });
  }
  let scheduled = false;
  window.addEventListener('scroll', () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { syncHeader(); syncToc(); scheduled = false; });
  }, { passive: true });
  window.addEventListener('resize', () => {
    if (menuOpen && getComputedStyle(menu).display === 'none') toggleMenu(false);
    syncHeader();
    syncToc();
  });
  syncHeader();
  if (topButton) topButton.addEventListener('click', () => window.scrollTo({ top: 0, behavior: behavior() }));

  // Repair empty/duplicate renderer IDs in JavaScript, then reconcile the existing
  // server-rendered TOC by heading order. Do not use headings as CSS selectors.
  const headings = [...document.querySelectorAll('.markdown-content h1, .markdown-content h2, .markdown-content h3, .markdown-content h4, .markdown-content h5, .markdown-content h6')];
  const reserved = new Set([...document.querySelectorAll('[id]')].map(element => element.id));
  const seen = new Set();
  const tocLinks = [...document.querySelectorAll('.toc-nav a')];
  headings.forEach((heading, index) => {
    if (!heading.id || /^-\d+$/.test(heading.id) || seen.has(heading.id)) {
      const text = heading.textContent.trim().replace(/[<>]/g, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || String(index + 1);
      const base = 'heading-' + text;
      let id = base;
      let suffix = 1;
      while (reserved.has(id)) id = base + '-' + suffix++;
      heading.id = id;
      reserved.add(id);
    }
    seen.add(heading.id);
    const href = '#' + encodeURIComponent(heading.id);
    const anchor = heading.querySelector('.headerlink');
    if (anchor) { anchor.setAttribute('href', href); anchor.setAttribute('aria-label', 'Link to ' + heading.textContent.trim()); }
    if (tocLinks[index]) tocLinks[index].setAttribute('href', href);
  });

  const tocNav = document.querySelector('.toc-nav');
  const tocSidebar = document.querySelector('.catalog-container');
  const tocEntries = headings.map((heading, index) => ({ heading, link: tocLinks[index] }))
    .filter(entry => entry.link);
  let currentTocLink = null;
  let tocClickY = null;
  function setCurrentTocLink(link) {
    if (link === currentTocLink) return;
    if (currentTocLink) currentTocLink.removeAttribute('aria-current');
    currentTocLink = link;
    currentTocLink.setAttribute('aria-current', 'location');
  }
  function syncToc() {
    if (!tocNav || !tocSidebar || !tocEntries.length || getComputedStyle(tocSidebar).display === 'none') return;
    // Keep a clicked item selected (even near the page bottom), without moving
    // the directory. Resume scroll tracking only when the article moves again.
    if (tocClickY !== null) {
      if (Math.abs(scrollY - tocClickY) < 1) return;
      tocClickY = null;
    }
    const readingLine = (header ? header.offsetHeight : 0) + 8;
    let current = tocEntries[0];
    for (const entry of tocEntries) {
      if (entry.heading.getBoundingClientRect().top > readingLine + 1) break;
      current = entry;
    }
    const root = document.scrollingElement || document.documentElement;
    // The last section may be too short to reach the reading line.
    if (root.scrollHeight > innerHeight && scrollY + innerHeight >= root.scrollHeight - 2) {
      current = tocEntries[tocEntries.length - 1];
    }
    setCurrentTocLink(current.link);
    // Only move the directory's own scroll area, never the article or focus.
    const linkRect = currentTocLink.getBoundingClientRect();
    const navRect = tocNav.getBoundingClientRect();
    if (linkRect.top < navRect.top) tocNav.scrollTop -= Math.ceil(navRect.top - linkRect.top) + 1;
    else if (linkRect.bottom > navRect.bottom) tocNav.scrollTop += Math.ceil(linkRect.bottom - navRect.bottom) + 1;
  }
  syncToc();
  if (document.fonts) document.fonts.ready.then(syncToc);

  function hashTarget(hash) {
    if (!hash || hash[0] !== '#' || hash.length < 2) return null;
    try { return document.getElementById(decodeURIComponent(hash.slice(1))); }
    catch { return null; }
  }
  function scrollToHash(hash, smooth = true) {
    const target = hashTarget(hash);
    if (!target) return false;
    target.scrollIntoView({ behavior: smooth ? behavior() : 'auto', block: 'start' });
    return true;
  }
  document.addEventListener('click', event => {
    const anchor = event.target.closest('.toc-nav a, .taxonomy-cloud a, .headerlink');
    if (!anchor || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    const hash = anchor.getAttribute('href');
    const isTocLink = tocLinks.includes(anchor);
    if (scrollToHash(hash, !isTocLink)) {
      event.preventDefault();
      if (isTocLink) {
        setCurrentTocLink(anchor);
        tocClickY = scrollY;
      } else {
        tocClickY = null;
      }
      if (location.hash !== hash) history.pushState(null, '', hash);
    }
  });
  function restoreHash() {
    tocClickY = null;
    scrollToHash(location.hash, false);
    syncToc();
  }
  window.addEventListener('hashchange', restoreHash);
  window.addEventListener('popstate', restoreHash);
  window.addEventListener('load', () => {
    if (tocClickY === null) scrollToHash(location.hash, false);
    syncToc();
  }, { once: true });
  if (location.hash) scrollToHash(location.hash, false);

  const arrow = document.querySelector('.arrow-down button');
  if (arrow) arrow.addEventListener('click', () => document.querySelector('.post-article')?.scrollIntoView({ behavior: behavior(), block: 'start' }));
  const reward = document.querySelector('.reward-btn');
  if (reward) reward.addEventListener('click', () => {
    const code = document.querySelector('.money-code');
    code.hidden = !code.hidden;
    reward.setAttribute('aria-expanded', String(!code.hidden));
  });

  function fallbackImage(image) {
    if (image.dataset.imageError || !config.assets.error_image) return;
    image.dataset.imageError = 'true';
    image.src = config.assets.error_image;
    image.style.cursor = 'default';
  }
  document.querySelectorAll('.markdown-content img').forEach(image => {
    image.addEventListener('error', () => fallbackImage(image));
    if (image.complete && !image.naturalWidth) fallbackImage(image);
    image.addEventListener('click', () => {
      if (image.dataset.imageError || image.closest('a') || !image.naturalWidth) return;
      const dialog = document.createElement('dialog');
      dialog.className = 'image-view-wrap';
      dialog.setAttribute('aria-label', image.alt || 'Image preview');
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = '×';
      close.className = 'image-view-close';
      close.setAttribute('aria-label', 'Close image preview');
      const preview = document.createElement('img');
      preview.src = image.currentSrc || image.src;
      preview.alt = image.alt;
      preview.style.width = Math.min(image.naturalWidth * 2, innerWidth * 0.95) + 'px';
      dialog.append(close, preview);
      document.body.append(dialog);
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      const cleanup = () => { document.body.style.overflow = previousOverflow; dialog.remove(); };
      dialog.addEventListener('close', cleanup, { once: true });
      dialog.addEventListener('click', () => dialog.close());
      dialog.showModal();
    });
  });
})();
