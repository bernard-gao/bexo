// Shared, DOM-free model. The map is a view of these records, not their source of truth.
export const labels = { unmarked: '未标记', wishlist: '想去', visited: '去过', lived: '生活过' };
const priority = { unmarked: 0, wishlist: 1, visited: 2, lived: 3 };
export const isVisited = status => status === 'visited' || status === 'lived';
export const shortRegion = name => name.replace(/特别行政区$|壮族自治区$|回族自治区$|维吾尔自治区$|自治区$|省$|市$/u, '');
export const highest = values => values.reduce((best, value) => (priority[value] || 0) > priority[best] ? value : best, 'unmarked');

export function safeLink(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  // Only explicit HTTPS/HTTP or a same-site path; never javascript:, data: or protocol-relative URLs.
  if (/^https?:\/\//i.test(value)) {
    try { return new URL(value).href; } catch { return null; }
  }
  return /^\/(?!\/)/.test(value) && !/[\\\u0000-\u0020]/.test(value) ? value : null;
}

export function validatePlaces(data) {
  if (!data || data.version !== 1) throw new Error('足迹配置 version 必须为 1。');
  for (const type of ['countries', 'regions', 'cities']) {
    if (!Array.isArray(data[type])) throw new Error(type + ' 必须是数组。');
    const ids = new Set();
    for (const item of data[type]) {
      if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id)) throw new Error(type + ' 存在无效或重复的 id。');
      ids.add(item.id);
      if (item.status != null && !Object.hasOwn(priority, item.status)) throw new Error(item.id + ' 的 status 无效。');
      for (const key of ['name', 'note', 'url']) {
        if (item[key] != null && typeof item[key] !== 'string') throw new Error(item.id + ' 的 ' + key + ' 必须是文本。');
      }
      if (type === 'regions' && !/^CN-/.test(item.id)) throw new Error('省级区域使用 CN-ZJ 等 id。');
      if (type === 'cities') {
        if (!item.name || !item.country || !item.status) throw new Error(item.id + ' 缺少 name、country 或 status。');
        if (!Number.isFinite(item.lat) || Math.abs(item.lat) > 90 || !Number.isFinite(item.lng) || Math.abs(item.lng) > 180) throw new Error(item.id + ' 经纬度无效。');
        if (item.country === 'CN' && !/^CN-/.test(item.region || '')) throw new Error(item.id + ' 需要 region（如 CN-ZJ）。');
        if (item.country !== 'CN' && item.region) throw new Error(item.id + ' 的 region 仅用于中国省级区域。');
        if (item.visits != null && (!Array.isArray(item.visits) || item.visits.some(v => !v || typeof v.date !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?$/.test(v.date) || (v.note != null && typeof v.note !== 'string')))) throw new Error(item.id + ' 的 visits 应使用 YYYY-MM 或 YYYY-MM-DD 日期。');
      }
    }
  }
  return data;
}

export function buildModel(raw, atlas, strict = true) {
  const data = validatePlaces(raw);
  const countries = new Map(atlas.countries.map((p, index) => [p.id, { ...p, index, kind: 'country', cities: [], status: 'unmarked' }]));
  const regions = new Map(atlas.regions.map((p, index) => [p.id, { ...p, name: shortRegion(p.name), index, kind: 'region', cities: [], status: 'unmarked' }]));
  const ensure = (map, id, kind) => {
    if (!map.has(id)) {
      if (strict) throw new Error('地图中没有地点 ' + id + '，请检查配置代码。');
      map.set(id, { id, name: id, kind, index: -1, status: 'unmarked', cities: [] });
    }
    return map.get(id);
  };
  for (const [type, map, kind] of [['countries', countries, 'country'], ['regions', regions, 'region']]) {
    for (const p of data[type]) {
      const target = ensure(map, p.id, kind);
      Object.assign(target, { name: p.name || target.name, note: p.note || '', url: safeLink(p.url), explicitStatus: p.status || 'unmarked' });
    }
  }
  const cities = data.cities.map(p => ({ ...p, kind: 'city', url: safeLink(p.url) }));
  for (const city of cities) {
    ensure(countries, city.country, 'country').cities.push(city);
    if (city.region) ensure(regions, city.region, 'region').cities.push(city);
  }
  for (const region of regions.values()) region.status = highest([region.explicitStatus, ...region.cities.map(p => p.status)]);
  for (const country of countries.values()) {
    country.status = highest([country.explicitStatus, ...country.cities.map(p => p.status), ...(country.id === 'CN' ? [...regions.values()].map(p => p.status) : [])]);
  }
  return {
    countries, regions, cities,
    stats: {
      countries: [...countries.values()].filter(p => isVisited(p.status)).length,
      regions: [...regions.values()].filter(p => isVisited(p.status)).length,
      cities: cities.filter(p => isVisited(p.status)).length
    }
  };
}

export function listPlaces(model, view, filter = 'all') {
  const groups = [...model.regions.values(), ...(view === 'china' ? [] : [...model.countries.values()].filter(p => p.id !== 'CN'))];
  return groups.filter(p => p.status !== 'unmarked' && (filter === 'all' || p.status === filter))
    .sort(comparePlaces);
}

export function placePriority(place) {
  const domestic = place.kind === 'region' || place.id === 'CN' || place.country === 'CN';
  if (place.status === 'lived') return 0;
  if (place.status === 'visited') return domestic ? 2 : 1;
  if (place.status === 'wishlist') return domestic ? 4 : 3;
  return 5;
}

export const comparePlaces = (a, b) => placePriority(a) - placePriority(b) || a.name.localeCompare(b.name, 'zh-Hans');

export function mapPlaces(model, view, filter = 'all') {
  const places = view === 'china'
    ? [...model.cities.filter(p => p.country === 'CN'), ...[...model.countries.values()].filter(p => p.id !== 'CN')]
    : model.cities.filter(p => p.country !== 'CN');
  return places.filter(p => p.status !== 'unmarked' && (filter === 'all' || p.status === filter)).sort(comparePlaces);
}

export function placeSummary(place) {
  if (place.status !== 'visited') return labels[place.status];
  const count = (place.cities || []).filter(city => isVisited(city.status)).length;
  return count ? '去过 ' + count + ' 座城市' : '去过';
}

export function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > lat) !== (b[1] > lat) && lng < (b[0] - a[0]) * (lat - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
export function contains(place, lng, lat) {
  return (place.polygons || []).some(p => pointInRing(lng, lat, p[0]) && !p.slice(1).some(hole => pointInRing(lng, lat, hole)));
}
