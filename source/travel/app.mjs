import { buildModel, cityList, contains, daysLabel, isVisited, labels, placeColor } from './model.mjs';
import { areaAtPoint, centeredArea, visibleAreas } from './view.mjs';
import { createGlobe, defaultCenter } from './globe.mjs';

const root = document.getElementById('travel-globe');
if (root) start(root);

async function start(root) {
  const $ = selector => root.querySelector(selector);
  const $$ = selector => [...root.querySelectorAll(selector)];
  const state = { view: 'world', filter: 'all' };
  let model, globe, focusArea = null, selectedCity = null, pendingCity = null, lastFrame = null;
  let areaRows = [], areaKey = '', refreshAt = 0;
  const message = $('[data-map-message]');
  // Scope native selection/callout suppression to the interactive map, not the reading panel.
  for (const event of ['contextmenu', 'selectstart']) $('.travel-map').addEventListener(event, e => e.preventDefault());
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const dot = place => {
    const node = element('i'); node.dataset.status = place.status; node.setAttribute('aria-hidden', 'true');
    node.style.backgroundColor = 'rgb(' + placeColor(place).join(',') + ')';
    return node;
  };
  function row(place, meta, action, selected) {
    const button = element('button', 'travel-place'); button.type = 'button';
    button.dataset.place = place.id; button.dataset.kind = place.kind;
    button.setAttribute('aria-pressed', String(Boolean(selected)));
    button.setAttribute('aria-label', place.name + '，' + labels[place.status] + '，' + meta);
    const label = element('span', 'travel-place-label'); label.append(dot(place), element('span', 'travel-place-name', place.name));
    const details = element('small', 'travel-place-meta', meta); details.dataset.status = place.status;
    button.append(label, details); button.addEventListener('click', action);
    return button;
  }
  function preserveFocus(container, render) {
    const active = container.contains(document.activeElement) ? document.activeElement.dataset.place : null;
    container.replaceChildren(); render();
    if (active) [...container.querySelectorAll('[data-place]')].find(p => p.dataset.place === active)?.focus({ preventScroll: true });
  }
  function areaMeta(country) {
    const count = country.cities.filter(p => isVisited(p.status)).length;
    return count + ' 城 · ' + (country.status === 'visited' ? daysLabel(country) : labels[country.status]);
  }
  const keyOf = area => area ? area.kind + ':' + area.id : '';
  function updateScope(hasMap = true) {
    $('[data-country-heading]').textContent = state.view === 'china' ? '省份与国家' : hasMap ? '当前视野' : '国家';
    $('.travel-country-block').setAttribute('aria-label', state.view === 'china' ? '当前视野的省份与其他国家' : '当前视野的国家');
    $('.travel-city-block').setAttribute('aria-label', state.view === 'china' ? '准星所在省份或国家的城市' : '准星所在国家的城市');
  }
  function drawAreas() {
    const container = $('[data-country-list]');
    const provinces = areaRows.filter(p => p.kind === 'region').length;
    $('[data-country-count]').textContent = state.view === 'china' ? provinces + ' 省 · ' + (areaRows.length - provinces) + ' 国' : areaRows.length + ' 个国家/地区';
    preserveFocus(container, () => {
      if (!areaRows.length) container.append(element('p', 'travel-empty', state.filter === 'wishlist' ? '当前视野内暂无想去的地区' : '当前视野内暂无到访记录'));
      let countryGroup = false;
      areaRows.forEach(area => {
        if (state.view === 'china' && area.kind === 'country' && !countryGroup) {
          container.append(element('p', 'travel-section-label', '其他国家')); countryGroup = true;
        }
        container.append(row(area, areaMeta(area), () => chooseArea(area), keyOf(area) === keyOf(focusArea)));
      });
    });
  }
  function drawCities() {
    const container = $('[data-city-list]');
    const cities = cityList(focusArea, state.filter);
    $('[data-city-title]').textContent = focusArea ? focusArea.name + '的城市' : '城市';
    $('[data-city-count]').textContent = focusArea ? cities.length + ' 个地点' : '';
    preserveFocus(container, () => {
      if (!cities.length) container.append(element('p', 'travel-empty', focusArea ? '暂无城市记录' : state.view === 'china' ? '将准星移到省份或国家上' : '将准星移到国家上'));
      cities.forEach(city => container.append(row(city, city.status === 'visited' ? daysLabel(city) : labels[city.status], () => chooseCity(city), city.id === selectedCity?.id)));
    });
    drawDetail();
  }
  function drawDetail() {
    const container = $('[data-detail]');
    const restoreFocus = container.contains(document.activeElement);
    container.replaceChildren(); container.hidden = !selectedCity;
    if (!selectedCity) return;
    const city = selectedCity, meta = element('div', 'travel-detail-meta');
    meta.append(dot(city), document.createTextNode(labels[city.status] + (city.status === 'visited' ? ' · ' + daysLabel(city) : '')));
    container.append(meta, element('h4', '', city.name));
    if (city.region) container.append(element('p', 'travel-detail-region', model.regions.get(city.region).name));
    if (city.note) container.append(element('p', '', city.note));
    for (const visit of city.visits || []) {
      const entry = element('div', 'travel-visit'), time = element('time', '', visit.date); time.dateTime = visit.date;
      entry.append(time); if (visit.note) entry.append(element('p', '', visit.note)); container.append(entry);
    }
    if (city.url) {
      const link = element('a', '', '阅读旅行记录'); link.href = city.url; link.target = '_blank'; link.rel = 'noopener noreferrer'; container.append(link);
    }
    container.scrollTop = 0;
    if (restoreFocus) { container.tabIndex = -1; container.focus({ preventScroll: true }); }
  }
  function syncSelection() {
    $$('[data-country-list] [data-place]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.place === focusArea?.id && button.dataset.kind === focusArea?.kind)));
    $('[data-map-caption]').textContent = focusArea ? focusArea.name : '拖动探索世界';
  }
  function chooseArea(country) {
    selectedCity = null; pendingCity = null; drawDetail();
    if (globe && country.focus) {
      globe.stop(); globe.flyTo(country.focus.lat, country.focus.lng, country.kind === 'region');
    } else {
      focusArea = country; drawCities(); syncSelection();
    }
  }
  function chooseCity(city) {
    selectedCity = city; drawCities(); syncSelection();
    if (globe) {
      const target = focusArea && !contains(focusArea, city.lng, city.lat) ? focusArea.focus : { lat: city.lat, lng: city.lng };
      pendingCity = { city, target, area: keyOf(focusArea) };
      globe.stop(); globe.flyTo(target.lat, target.lng, true);
    }
  }
  function updateFrame(frame, force = false) {
    lastFrame = { ...frame, camera: { ...frame.camera } };
    const area = centeredArea(model, frame, state.view), changed = keyOf(area) !== keyOf(focusArea);
    const arrivingCity = pendingCity?.area === keyOf(area) ? pendingCity.city : null;
    if (changed) { focusArea = area; selectedCity = arrivingCity; drawCities(); syncSelection(); }
    else if (arrivingCity && arrivingCity.id !== selectedCity?.id) { selectedCity = arrivingCity; drawCities(); }
    if (pendingCity && Math.abs(frame.camera.lat - pendingCity.target.lat) < .02 && Math.abs(((frame.camera.lng - pendingCity.target.lng + 540) % 360) - 180) < .02) pendingCity = null;
    const time = performance.now();
    if (force || changed || time - refreshAt >= 120) {
      refreshAt = time;
      areaRows = visibleAreas(model, frame, state.view, state.filter);
      const key = state.view + '|' + areaRows.map(keyOf).join('|');
      if (force || key !== areaKey) { areaKey = key; drawAreas(); }
      else if (changed) syncSelection();
    }
  }
  function changeView(view) {
    state.view = view; selectedCity = null; pendingCity = null; drawDetail(); updateScope(Boolean(globe));
    $$('[data-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.view === view)));
    if (globe) {
      globe.setView(view);
      if (lastFrame) updateFrame(lastFrame, true);
    } else {
      areaRows = visibleAreas(model, null, view, state.filter);
      const home = areaAtPoint(model, defaultCenter.lat, defaultCenter.lng, view);
      focusArea = home && home.status !== 'unmarked' ? home : areaRows[0] || null;
      drawAreas(); drawCities(); syncSelection();
    }
  }
  function changeFilter(button) {
    state.filter = button.dataset.filter;
    $$('[data-filter]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    if (globe && lastFrame) updateFrame(lastFrame, true);
    else { areaRows = visibleAreas(model, null, state.view, state.filter); drawAreas(); }
    selectedCity = null; pendingCity = null; drawCities();
  }
  function fallback(text) {
    globe?.destroy(); globe = null; lastFrame = null;
    message.textContent = text; message.hidden = false;
    $('.travel-canvas').hidden = true; $('.travel-reticle').hidden = true;
    $$('.travel-map-controls button').forEach(button => { button.disabled = true; });
    $('.travel-map-help').textContent = '可通过看板继续浏览';
    updateScope(false);
    if (model) {
      areaRows = visibleAreas(model, null, state.view, state.filter);
      const home = areaAtPoint(model, defaultCenter.lat, defaultCenter.lng, state.view);
      focusArea = home && home.status !== 'unmarked' ? home : areaRows[0] || null;
      drawAreas(); drawCities();
    }
  }
  function colorTable(shapes, places) {
    const table = new Uint8Array(1024);
    shapes.forEach((shape, i) => table.set([...placeColor(places.get(shape.id)), 255], i * 4));
    return table;
  }
  async function fetchAsset(url, type = 'json') {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, { signal: controller.signal, credentials: 'same-origin' });
      if (!response.ok) throw new Error('HTTP ' + response.status + ': ' + url);
      return await response[type]();
    } finally { clearTimeout(timer); }
  }
  try {
    const options = JSON.parse(document.getElementById('bexo-travel-config').textContent);
    state.view = options.initialView;
    const [dataResult, atlasResult] = await Promise.allSettled([fetchAsset(options.dataUrl), fetchAsset(options.atlasUrl)]);
    if (dataResult.status === 'rejected') throw dataResult.reason;
    const atlasAvailable = atlasResult.status === 'fulfilled' && atlasResult.value.version === 1 && Array.isArray(atlasResult.value.countries) && Array.isArray(atlasResult.value.regions);
    const atlas = atlasAvailable ? atlasResult.value : { countries: [], regions: [] };
    model = buildModel(dataResult.value, atlas, atlasAvailable);
    updateScope();
    const counts = $('[data-counts]');
    for (const [key, label] of [['countries', '国家/地区'], ['regions', '国内省份'], ['cities', '城市']]) {
      const item = element('span'); item.append(element('strong', '', model.stats[key]), document.createTextNode(label)); counts.append(item);
    }
    areaRows = visibleAreas(model, null, state.view, state.filter); drawAreas(); drawCities();
    $$('[data-view]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.view === state.view));
      button.addEventListener('click', () => changeView(button.dataset.view));
    });
    $$('[data-filter]').forEach(button => button.addEventListener('click', () => changeFilter(button)));
    if (!atlasAvailable) { fallback('地图暂时无法显示，足迹记录仍可查看。'); return; }
    try {
      const binary = await fetchAsset(options.dotsUrl, 'arrayBuffer');
      globe = createGlobe($('.travel-canvas'), atlas, binary, {
        ...options, onFrame: updateFrame,
        onRotate(rotating) {
          const button = $('[data-action="rotate"]');
          button.setAttribute('aria-pressed', String(rotating)); button.setAttribute('aria-label', rotating ? '暂停自动旋转' : '开启自动旋转');
          $('[data-rotate-icon]').textContent = rotating ? 'Ⅱ' : '▷';
          button.disabled = matchMedia('(prefers-reduced-motion: reduce)').matches;
          if (button.disabled) button.setAttribute('aria-label', '系统已设置减少动态效果，自动旋转已停用');
        },
        onPick({ lat, lng }) {
          const area = areaAtPoint(model, lat, lng, state.view);
          if (area) chooseArea(area);
        }, onError: fallback
      });
      globe.setColors(colorTable(atlas.countries, model.countries), colorTable(atlas.regions, model.regions));
      for (const event of ['pointerdown', 'keydown', 'wheel']) $('.travel-canvas').addEventListener(event, () => { pendingCity = null; });
      message.hidden = true;
      const actions = {
        rotate: () => { pendingCity = null; globe?.toggleRotate(); }, 'zoom-in': () => { pendingCity = null; globe?.zoom(.83); }, 'zoom-out': () => { pendingCity = null; globe?.zoom(1.2); },
        reset: () => { selectedCity = null; pendingCity = null; drawDetail(); globe?.reset(); }
      };
      $$('[data-action]').forEach(button => button.addEventListener('click', actions[button.dataset.action]));
    } catch (error) { console.warn('Bexo travel: map unavailable.', error); fallback('地图暂时无法显示，足迹记录仍可查看。'); }
  } catch (error) {
    console.warn('Bexo travel: records unavailable.', error);
    fallback('足迹暂时无法加载，请稍后刷新。');
    $('[data-country-list]').replaceChildren(element('p', 'travel-empty', '足迹暂时无法加载'));
    $$('[data-view], [data-filter]').forEach(button => { button.disabled = true; });
  }
}
