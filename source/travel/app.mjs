import { buildModel, comparePlaces, contains, labels, listPlaces, mapPlaces, placeSummary } from './model.mjs';
import { createGlobe } from './globe.mjs';

const root = document.getElementById('travel-globe');
if (root) start(root);

async function start(root) {
  const $ = selector => root.querySelector(selector);
  const $$ = selector => [...root.querySelectorAll(selector)];
  const message = $('[data-map-message]');
  let model, globe, atlas, selected = null;
  const state = { view: 'world', filter: 'all' };
  const pins = [];
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const statusDot = status => { const dot = element('i'); dot.dataset.status = status; dot.setAttribute('aria-hidden', 'true'); return dot; };
  function fallback(text) {
    globe?.destroy(); globe = null;
    message.textContent = text; message.hidden = false;
    $('.travel-canvas').hidden = true; $('.travel-markers').hidden = true;
    $$('.travel-map-controls button').forEach(button => { button.disabled = true; });
    $('.travel-map-help').textContent = '可通过足迹目录继续浏览';
  }
  async function fetchAsset(url, type = 'json') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, { signal: controller.signal, credentials: 'same-origin' });
      if (!response.ok) throw new Error('HTTP ' + response.status + ': ' + url);
      return await response[type]();
    } finally { clearTimeout(timer); }
  }
  function countSummary() {
    const counts = $('[data-counts]');
    for (const [key, label] of [['countries', '国家/地区'], ['regions', '国内省份'], ['cities', '城市']]) {
      const item = element('span'); item.append(element('strong', '', model.stats[key]), document.createTextNode(label)); counts.append(item);
    }
  }
  function drawList() {
    const rows = listPlaces(model, state.view, state.filter);
    const list = $('[data-place-list]');
    const focused = list.contains(document.activeElement) ? { id: document.activeElement.dataset.place, kind: document.activeElement.dataset.kind } : null;
    list.replaceChildren();
    $('[data-result-count]').textContent = rows.length ? rows.length + ' 个地点' : '暂无足迹';
    if (!rows.length) {
      list.append(element('p', 'travel-empty', state.filter !== 'all' ? '暂无这类足迹' : '期待下一次出发。'));
      return;
    }
    for (const place of rows) {
      const button = element('button', 'travel-place'); button.type = 'button';
      button.dataset.place = place.id; button.dataset.kind = place.kind;
      button.setAttribute('aria-pressed', String(place.id === selected?.id && place.kind === selected?.kind));
      const summary = placeSummary(place);
      const name = element('span', 'travel-place-name', place.name);
      const label = element('span', 'travel-place-label'); label.append(statusDot(place.status), name);
      const meta = element('small', 'travel-place-meta', summary); meta.dataset.status = place.status;
      button.setAttribute('aria-label', place.name + '，' + summary);
      button.append(label, meta);
      button.addEventListener('click', () => select(place)); list.append(button);
      if (focused?.id === place.id && focused.kind === place.kind) button.focus({ preventScroll: true });
    }
  }
  function cityButton(city) {
    const button = element('button', '', city.name); button.type = 'button';
    button.prepend(statusDot(city.status));
    button.addEventListener('click', () => select(city)); return button;
  }
  function drawDetail() {
    const container = $('[data-detail]');
    const restoreFocus = container.contains(document.activeElement);
    container.replaceChildren();
    if (!selected) {
      container.append(element('p', '', '选择一个地点查看足迹'));
      return;
    }
    const meta = element('div', 'travel-detail-meta');
    meta.append(statusDot(selected.status), document.createTextNode(labels[selected.status]));
    container.append(meta, element('h4', '', selected.name));
    if (selected.kind === 'city') {
      const parent = model.regions.get(selected.region)?.name || model.countries.get(selected.country)?.name || '';
      container.append(element('p', '', parent + ' / ' + Math.abs(selected.lat).toFixed(2) + '°' + (selected.lat >= 0 ? 'N' : 'S') + '  ' + Math.abs(selected.lng).toFixed(2) + '°' + (selected.lng >= 0 ? 'E' : 'W')));
    }
    if (selected.note) container.append(element('p', '', selected.note));
    else if (selected.status === 'unmarked') container.append(element('p', '', '暂无记录'));
    if (selected.cities?.length) {
      const children = element('div', 'travel-city-links');
      selected.cities.forEach(city => children.append(cityButton(city))); container.append(children);
    }
    for (const visit of selected.visits || []) {
      const entry = element('div', 'travel-visit'), time = element('time', '', visit.date); time.dateTime = visit.date;
      entry.append(time); if (visit.note) entry.append(element('p', '', visit.note)); container.append(entry);
    }
    if (selected.url) {
      const link = element('a', '', '阅读旅行记录'); link.href = selected.url; link.target = '_blank'; link.rel = 'noopener noreferrer'; container.append(link);
    }
    container.scrollTop = 0;
    if (restoreFocus) { container.tabIndex = -1; container.focus({ preventScroll: true }); }
  }
  function syncSelection() {
    const countryId = selected?.kind === 'country' ? selected.id : selected?.kind === 'region' ? 'CN' : selected?.country;
    const regionId = selected?.kind === 'region' ? selected.id : selected?.region;
    globe?.setSelection(model.countries.get(countryId)?.index ?? -1, model.regions.get(regionId)?.index ?? -1);
    pins.forEach(({ button, place }) => button.setAttribute('aria-pressed', String(markerSelected(place))));
  }
  function select(place, fly = true) {
    if (place.kind === 'region' && state.view === 'world') changeView('china');
    if (place.kind === 'country' && place.id === 'CN' && state.view === 'world') {
      changeView('china'); fly = false;
    }
    selected = place;
    globe?.stop(); syncSelection();
    if (fly && Number.isFinite(place.lat) && Number.isFinite(place.lng)) globe?.flyTo(place.lat, place.lng, place.kind === 'city' || place.kind === 'region');
    drawList(); drawDetail();
    $('[data-map-caption]').textContent = place.name + ' / ' + labels[place.status];
  }
  function changeView(view) {
    state.view = view; selected = null;
    $$('[data-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.view === view)));
    $('[data-scope]').textContent = view === 'china' ? '国内省份' : '省份与国家';
    $('[data-map-caption]').textContent = view === 'china' ? '把熟悉的地方，看得再近一点' : '从一个地方，到另一个地方';
    globe?.setView(view); syncSelection(); drawList(); drawDetail();
  }
  function colorTable(shapes, places) {
    const palette = { unmarked: [145, 169, 185], wishlist: [145, 169, 185], visited: [50, 130, 156], lived: [181, 139, 72] };
    const table = new Uint8Array(1024);
    shapes.forEach((shape, i) => {
      const color = palette[places.get(shape.id)?.status || 'unmarked'];
      const variation = (i % 4) * 3;
      table.set([...color.map(c => c + variation), 255], i * 4);
    });
    return table;
  }
  function makePins() {
    const target = $('.travel-markers');
    const places = [...model.cities, ...[...model.countries.values()].filter(p => p.id !== 'CN' && p.status !== 'unmarked')];
    for (const place of places) {
      const button = element('button', 'travel-pin'); button.type = 'button'; button.dataset.status = place.status; button.dataset.kind = place.kind;
      if (place.kind === 'city') button.dataset.city = place.id;
      else button.dataset.country = place.id;
      button.setAttribute('aria-label', place.name + '，' + labels[place.status]); button.setAttribute('aria-pressed', 'false');
      button.append(element('span', '', place.name)); button.addEventListener('click', () => select(place));
      button.hidden = true; target.append(button); pins.push({ place, button });
    }
  }
  function markerSelected(place) {
    return Boolean(selected && ((place.kind === selected.kind && place.id === selected.id)
      || (place.kind === 'country' && selected.kind === 'city' && selected.country === place.id)));
  }
  function positionPins({ width, height }) {
    const occupied = [];
    const allowed = new Set(mapPlaces(model, state.view, state.filter).map(p => p.kind + ':' + p.id));
    const ordered = [...pins].sort((a, b) => Number(markerSelected(b.place)) - Number(markerSelected(a.place)) || comparePlaces(a.place, b.place));
    for (const { place, button } of ordered) {
      const point = allowed.has(place.kind + ':' + place.id) ? globe?.project(place.lat, place.lng) : null;
      const visible = point && point.x > 14 && point.x < width - 20 && point.y > 54 && point.y < height - 30;
      button.hidden = !visible;
      if (!visible) continue;
      button.style.left = point.x + 'px'; button.style.top = point.y + 'px';
      const label = occupied.length < 5 && !occupied.some(p => Math.abs(p.x - point.x) < 86 && Math.abs(p.y - point.y) < 30);
      button.dataset.label = String(label); if (label) occupied.push(point);
    }
  }
  try {
    const options = JSON.parse(document.getElementById('bexo-travel-config').textContent);
    state.view = options.initialView;
    const [dataResult, atlasResult] = await Promise.allSettled([fetchAsset(options.dataUrl), fetchAsset(options.atlasUrl)]);
    if (dataResult.status === 'rejected') throw dataResult.reason;
    const atlasAvailable = atlasResult.status === 'fulfilled' && atlasResult.value.version === 1 && Array.isArray(atlasResult.value.countries) && Array.isArray(atlasResult.value.regions);
    atlas = atlasAvailable ? atlasResult.value : { countries: [], regions: [] };
    model = buildModel(dataResult.value, atlas, atlasAvailable);
    countSummary(); drawList(); drawDetail();
    $$('[data-view]').forEach(button => button.addEventListener('click', () => changeView(button.dataset.view)));
    $$('[data-filter]').forEach(button => button.addEventListener('click', () => {
      state.filter = button.dataset.filter;
      $$('[data-filter]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      drawList(); globe?.setSelection(model.countries.get(selected?.country || selected?.id)?.index ?? -1, model.regions.get(selected?.region || selected?.id)?.index ?? -1);
    }));
    $$('[data-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.view === state.view)));
    $('[data-scope]').textContent = state.view === 'china' ? '国内省份' : '省份与国家';
    if (!atlasAvailable) { fallback('地图暂时无法显示，足迹记录仍可查看。'); return; }
    makePins();
    try {
      const binary = await fetchAsset(options.dotsUrl, 'arrayBuffer');
      globe = createGlobe($('.travel-canvas'), atlas, binary, {
        ...options,
        onFrame: positionPins,
        onRotate(rotating) {
          const button = $('[data-action="rotate"]');
          button.setAttribute('aria-pressed', String(rotating)); button.setAttribute('aria-label', rotating ? '暂停自动旋转' : '开启自动旋转');
          $('[data-rotate-icon]').textContent = rotating ? 'Ⅱ' : '▷';
          button.disabled = matchMedia('(prefers-reduced-motion: reduce)').matches;
          if (button.disabled) button.setAttribute('aria-label', '系统已设置减少动态效果，自动旋转已停用');
        },
        onPick({ lat, lng }) {
          const places = state.view === 'china' ? model.regions : model.countries;
          const place = [...places.values()].find(p => contains(p, lng, lat));
          if (place) select(place);
        },
        onError: fallback
      });
      globe.setColors(colorTable(atlas.countries, model.countries), colorTable(atlas.regions, model.regions));
      message.hidden = true;
      const actions = { rotate: () => globe?.toggleRotate(), 'zoom-in': () => globe?.zoom(.83), 'zoom-out': () => globe?.zoom(1.2), reset: () => { selected = null; syncSelection(); globe?.reset(); drawList(); drawDetail(); $('[data-map-caption]').textContent = state.view === 'china' ? '把熟悉的地方，看得再近一点' : '从一个地方，到另一个地方'; } };
      $$('[data-action]').forEach(button => button.addEventListener('click', actions[button.dataset.action]));
    } catch (error) {
      console.warn('Bexo travel: map unavailable.', error);
      fallback('地图暂时无法显示，足迹记录仍可查看。');
    }
  } catch (error) {
    console.warn('Bexo travel: records unavailable.', error);
    fallback('足迹暂时无法加载，请稍后刷新。');
    $('[data-place-list]').append(element('p', 'travel-empty', '足迹暂时无法加载'));
    $$('[data-view], [data-filter]').forEach(button => { button.disabled = true; });
  }
}
