// DOM-free travel data. Geographic regions are derived from city coordinates.
export const labels = { unmarked: '未记录', wishlist: '想去', visited: '去过', lived: '居住' };
const priority = { unmarked: 0, wishlist: 1, visited: 2, lived: 3 };
const cityRegions = new Map([['北京', 'CN-BJ'], ['上海', 'CN-SH'], ['天津', 'CN-TJ'], ['重庆', 'CN-CQ'], ['香港', 'CN-HK'], ['澳门', 'CN-MO'], ['澳門', 'CN-MO']]);
export const isVisited = status => status === 'visited' || status === 'lived';
export const shortRegion = name => name.replace(/特别行政区$|壮族自治区$|回族自治区$|维吾尔自治区$|自治区$|省$|市$/u, '');
export const highest = values => values.reduce((best, value) => (priority[value] || 0) > priority[best] ? value : best, 'unmarked');

export function safeLink(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  if (/^https?:\/\//i.test(value)) {
    try { return new URL(value).href; } catch { return null; }
  }
  return /^\/(?!\/)/.test(value) && !/[\\\u0000-\u0020]/.test(value) ? value : null;
}

export function validatePlaces(data) {
  if (!data || data.version !== 1) throw new Error('足迹配置 version 必须为 1。');
  for (const type of ['countries', 'cities']) {
    if (!Array.isArray(data[type])) throw new Error(type + ' 必须是数组。');
    const ids = new Set();
    for (const item of data[type]) {
      if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id)) throw new Error(type + ' 存在无效或重复的 id。');
      ids.add(item.id);
      if (item.status != null && !Object.hasOwn(priority, item.status)) throw new Error(item.id + ' 的 status 无效。');
      if (item.days != null && item.days !== '30+' && (!Number.isInteger(item.days) || item.days < 1)) throw new Error(item.id + ' 的 days 应为正整数、30+ 或 null。');
      for (const key of ['name', 'note', 'url']) {
        if (item[key] != null && typeof item[key] !== 'string') throw new Error(item.id + ' 的 ' + key + ' 必须是文本。');
      }
      if (type === 'cities') {
        if (!item.name || typeof item.country !== 'string' || !item.country || !item.status) throw new Error(item.id + ' 缺少 name、country 或 status。');
        if (!Number.isFinite(item.lat) || Math.abs(item.lat) > 90 || !Number.isFinite(item.lng) || Math.abs(item.lng) > 180) throw new Error(item.id + ' 经纬度无效。');
        if (item.visits != null && (!Array.isArray(item.visits) || item.visits.some(v => !v || typeof v.date !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?$/.test(v.date) || (v.note != null && typeof v.note !== 'string')))) throw new Error(item.id + ' 的 visits 应使用 YYYY-MM 或 YYYY-MM-DD 日期。');
      }
    }
  }
  return data;
}

export function aggregateDays(cities) {
  const visited = cities.filter(p => isVisited(p.status));
  const known = visited.filter(p => p.days != null);
  const total = known.reduce((sum, p) => sum + (p.days === '30+' ? 31 : p.days), 0);
  return { days: known.length ? (total > 30 ? '30+' : total) : null, partialDays: known.length < visited.length };
}

export function daysLabel(place) {
  if (place.days == null) return '—';
  if (place.days === '30+' || place.days > 30) return '30+ 天';
  return (place.partialDays ? '≥ ' : '') + place.days + ' 天';
}

export function dayIntensity(days) {
  if (days == null) return null;
  const value = days === '30+' ? 31 : days;
  return Math.max(0, Math.min(1, (Math.log1p(Math.min(value, 30)) - Math.log(2)) / (Math.log(31) - Math.log(2))));
}

export function placeColor(place) {
  if (!place || place.status === 'unmarked') return [208, 211, 216];
  if (place.status === 'lived') return [217, 92, 80];
  if (place.status === 'wishlist') return [223, 175, 66];
  const t = dayIntensity(place.days);
  if (t == null) return [143, 160, 203];
  const light = [148, 190, 224], dark = [118, 97, 177];
  return light.map((channel, i) => Math.round(channel + (dark[i] - channel) * t));
}

export function buildModel(raw, atlas, strict = true) {
  const data = validatePlaces(raw);
  const countries = new Map(atlas.countries.map((p, index) => [p.id, { ...p, index, kind: 'country', cities: [], status: 'unmarked' }]));
  const regions = new Map(atlas.regions.map((p, index) => [p.id, { ...p, name: shortRegion(p.name), index, kind: 'region', cities: [], status: 'unmarked' }]));
  function country(id) {
    if (!countries.has(id)) {
      if (strict) throw new Error('地图中没有国家/地区 ' + id + '，请检查配置。');
      countries.set(id, { id, name: id, kind: 'country', index: -1, status: 'unmarked', cities: [], polygons: [] });
    }
    return countries.get(id);
  }
  for (const p of data.countries) {
    Object.assign(country(p.id), { name: p.name || country(p.id).name, note: p.note || '', url: safeLink(p.url), explicitStatus: p.status || 'unmarked', explicitDays: p.days ?? null });
  }
  const cities = data.cities.map(p => {
    const cityRegion = cityRegions.get(p.name.replace(/市$/u, ''));
    const region = p.country === 'CN' ? (regions.get(cityRegion) || [...regions.values()].find(r => contains(r, p.lng, p.lat))) : null;
    if (p.country === 'CN' && !region && strict) throw new Error('无法根据坐标推导 ' + p.name + ' 的省份，请检查经纬度。');
    return { ...p, region: region?.id, days: p.days ?? null, kind: 'city', url: safeLink(p.url) };
  });
  for (const city of cities) {
    country(city.country).cities.push(city);
    if (city.region) regions.get(city.region).cities.push(city);
  }
  for (const region of regions.values()) {
    region.status = highest(region.cities.map(p => p.status));
    Object.assign(region, aggregateDays(region.cities));
    region.focus = countryFocus(region);
    region.viewSamples = visibilitySamples(region);
  }
  for (const p of countries.values()) {
    p.status = highest([p.explicitStatus, ...p.cities.map(c => c.status)]);
    Object.assign(p, p.explicitDays != null ? { days: p.explicitDays, partialDays: false } : aggregateDays(p.cities));
    p.focus = countryFocus(p);
    p.viewSamples = visibilitySamples(p);
  }
  return { countries, regions, cities, stats: {
    countries: [...countries.values()].filter(p => isVisited(p.status)).length,
    regions: [...regions.values()].filter(p => isVisited(p.status)).length,
    cities: cities.filter(p => isVisited(p.status)).length
  } };
}

function visibilitySamples(place) {
  const vertices = (place.polygons || []).flatMap(polygon => polygon.flatMap(ring => ring));
  const stride = Math.max(1, Math.ceil(vertices.length / 512));
  return [place.focus, ...place.cities.map(c => ({ lat: c.lat, lng: c.lng })), ...vertices.filter((_, i) => i % stride === 0).map(([lng, lat]) => ({ lng, lat }))].filter(Boolean);
}

export function placePriority(place) {
  const domestic = place.kind === 'region' || place.id === 'CN' || place.country === 'CN';
  if (place.status === 'lived') return 0;
  if (place.status === 'visited') return domestic ? 2 : 1;
  if (place.status === 'wishlist') return domestic ? 4 : 3;
  return 5;
}
export const comparePlaces = (a, b) => placePriority(a) - placePriority(b) || a.name.localeCompare(b.name, 'zh-Hans');
export const matchesFilter = (place, filter) => filter === 'all' ? isVisited(place.status) : place.status === filter;
export function cityList(country, filter = 'all') {
  return (country?.cities || []).filter(p => matchesFilter(p, filter)).sort(comparePlaces);
}

export function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > lat) !== (b[1] > lat) && lng < (b[0] - a[0]) * (lat - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
const polygonBounds = new WeakMap();
export function contains(place, lng, lat) {
  return (place.polygons || []).some(p => {
    if (!polygonBounds.has(p)) {
      const xs = p[0].map(v => v[0]), ys = p[0].map(v => v[1]);
      polygonBounds.set(p, [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
    }
    const [x0, y0, x1, y1] = polygonBounds.get(p);
    return lng >= x0 && lng <= x1 && lat >= y0 && lat <= y1 && pointInRing(lng, lat, p[0]) && !p.slice(1).some(hole => pointInRing(lng, lat, hole));
  });
}

export function countryFocus(place) {
  if (Number.isFinite(place.lat) && Number.isFinite(place.lng) && contains(place, place.lng, place.lat)) return { lat: place.lat, lng: place.lng };
  const city = place.cities?.find(p => contains(place, p.lng, p.lat));
  if (city) return { lat: city.lat, lng: city.lng };
  const polygons = [...(place.polygons || [])].sort((a, b) => a[0].length > b[0].length ? -1 : 1);
  for (const polygon of polygons) {
    const xs = polygon[0].map(p => p[0]), ys = polygon[0].map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const candidates = [];
    for (let y = 1; y < 10; y++) for (let x = 1; x < 10; x++) candidates.push({ lng: x0 + (x1 - x0) * x / 10, lat: y0 + (y1 - y0) * y / 10 });
    candidates.sort((a, b) => (a.lng - (x0 + x1) / 2) ** 2 + (a.lat - (y0 + y1) / 2) ** 2 - (b.lng - (x0 + x1) / 2) ** 2 - (b.lat - (y0 + y1) / 2) ** 2);
    const point = candidates.find(p => contains({ polygons: [polygon] }, p.lng, p.lat));
    if (point) return point;
  }
  return place.cities?.length ? { lat: place.cities[0].lat, lng: place.cities[0].lng } : null;
}
