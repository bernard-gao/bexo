(function() {
  'use strict';

  const overlay = document.querySelector('.search-pop-overlay');
  const input = document.querySelector('.search-input');
  const results = document.getElementById('search-result');
  if (!overlay || !input || !results || !window.Vexo) return;
  const { searchPath } = window.Vexo.config;
  let data;
  let pending;
  let opener;
  let previousOverflow;

  function status(text) {
    const message = document.createElement('p');
    message.id = 'no-result';
    message.textContent = text;
    results.replaceChildren(message);
  }
  function render() {
    if (!data) return;
    const query = input.value.trim().toLowerCase();
    if (!query) { status('Enter keywords to search.'); return; }
    const words = query.split(/\s+/);
    const matches = data.map(item => {
      const text = (item.title + ' ' + item.content).toLowerCase();
      return { ...item, score: words.filter(word => text.includes(word)).length };
    }).filter(item => item.score).sort((a, b) => b.score - a.score);
    const list = document.createElement('ul');
    list.className = 'search-result-list';
    matches.forEach(item => {
      const link = document.createElement('a');
      const url = new URL(item.url, location.href);
      if (!['http:', 'https:'].includes(url.protocol)) return;
      link.href = url.href;
      link.className = 'search-result-title';
      link.textContent = item.title;
      const text = document.createElement('p');
      text.className = 'search-result';
      const position = Math.max(0, item.content.toLowerCase().indexOf(words[0]) - 20);
      text.textContent = item.content.slice(position, position + 100) + '…';
      const row = document.createElement('li');
      row.className = 'search-result-element';
      row.append(link, text);
      list.append(row);
    });
    if (!list.childElementCount) status('No results.');
    else results.replaceChildren(list);
  }
  async function fetchData() {
    if (pending) return pending;
    status('Loading search index…');
    pending = fetch(searchPath, { signal: AbortSignal.timeout(10000) }).then(async response => {
      if (!response.ok) throw new Error('Search index unavailable (' + response.status + ')');
      if (/\.xml(?:\?|$)/i.test(searchPath)) {
        const xml = new DOMParser().parseFromString(await response.text(), 'text/xml');
        if (xml.querySelector('parsererror')) throw new Error('Invalid search XML');
        return [...xml.querySelectorAll('entry')].map(entry => ({
          title: entry.querySelector('title')?.textContent || '',
          content: entry.querySelector('content')?.textContent || '',
          url: entry.querySelector('url')?.textContent || ''
        }));
      }
      return response.json();
    }).then(items => {
      if (!Array.isArray(items)) throw new Error('Invalid search index');
      data = items.filter(item => item.title && item.url).map(item => {
        const document = new DOMParser().parseFromString(item.content || '', 'text/html');
        return { title: String(item.title), content: document.body.textContent, url: item.url };
      });
      render();
    }).catch(error => status(error.message + '. Please retry.')).finally(() => { pending = null; });
    return pending;
  }
  function close() {
    if (!overlay.classList.contains('search-active')) return;
    document.body.style.overflow = previousOverflow;
    overlay.classList.remove('search-active');
    overlay.inert = true;
    opener?.focus();
  }
  document.querySelectorAll('.popup-trigger').forEach(trigger => trigger.addEventListener('click', () => {
    opener = trigger;
    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    overlay.inert = false;
    overlay.classList.add('search-active');
    input.focus();
    if (!data) fetchData();
    else render();
  }));
  input.addEventListener('input', render);
  overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
  overlay.querySelector('.popup-btn-close').addEventListener('click', close);
  overlay.addEventListener('keydown', event => {
    if (event.key === 'Escape') { close(); return; }
    if (event.key !== 'Tab') return;
    const focusable = [input, overlay.querySelector('.popup-btn-close'), ...results.querySelectorAll('a')];
    const index = focusable.indexOf(document.activeElement);
    if (event.shiftKey && index === 0) { event.preventDefault(); focusable.at(-1).focus(); }
    else if (!event.shiftKey && index === focusable.length - 1) { event.preventDefault(); input.focus(); }
  });
})();
