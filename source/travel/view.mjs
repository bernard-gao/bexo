// Camera-linked information, independent from DOM and WebGL availability.
import { contains, comparePlaces, matchesFilter } from './model.mjs';
import { basis, vector } from './globe.mjs';
const vectors = new WeakMap();

export function countryInView(country, frame) {
  const { camera, width, height } = frame;
  if (contains(country, camera.lng, camera.lat)) return true;
  if (!vectors.has(country)) vectors.set(country, (country.viewSamples || []).map(p => vector(p.lat, p.lng, 1.004)));
  const b = basis(camera.lat, camera.lng), focal = height / (2 * Math.tan(21 * Math.PI / 180));
  const dot = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
  return vectors.get(country).some(p => {
    const front = dot(p, b.front);
    if (front * camera.distance <= 1.008) return false;
    const depth = camera.distance - front;
    const x = width / 2 + dot(p, b.right) * focal / depth;
    const y = height / 2 - dot(p, b.up) * focal / depth;
    return x >= 0 && x <= width && y >= 0 && y <= height;
  });
}
export function visibleCountries(model, frame, filter = 'all') {
  return [...model.countries.values()].filter(p => matchesFilter(p, filter) && (!frame || countryInView(p, frame))).sort(comparePlaces);
}
export function centeredCountry(model, frame) {
  if (!frame) return null;
  return [...model.countries.values()].find(p => contains(p, frame.camera.lng, frame.camera.lat)) || null;
}

export function visibleAreas(model, frame, mode = 'world', filter = 'all') {
  if (mode !== 'china') return visibleCountries(model, frame, filter);
  const provinces = [...model.regions.values()].filter(p => matchesFilter(p, filter) && (!frame || countryInView(p, frame))).sort(comparePlaces);
  const countries = visibleCountries(model, frame, filter).filter(p => p.id !== 'CN');
  return [...provinces, ...countries];
}

export function areaAtPoint(model, lat, lng, mode = 'world') {
  if (mode === 'china') {
    const province = [...model.regions.values()].find(p => contains(p, lng, lat));
    if (province) return province;
  }
  const country = [...model.countries.values()].find(p => contains(p, lng, lat)) || null;
  return mode === 'china' && country?.id === 'CN' ? null : country;
}

export function centeredArea(model, frame, mode = 'world') {
  return frame ? areaAtPoint(model, frame.camera.lat, frame.camera.lng, mode) : null;
}
