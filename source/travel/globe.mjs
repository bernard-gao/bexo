// Original, dependency-free WebGL2 renderer. Geography is compiled offline.
const radians = Math.PI / 180;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = v => { const n = Math.hypot(...v); return v.map(x => x / n); };
export const defaultCenter = Object.freeze({ lat: 30.2741, lng: 120.1551 });
const atmosphere = Object.freeze({ spread: 0.11, haze: 0.17, rim: 0.16, decay: 38 });
export function atmosphereOpacity(distanceOutside) {
  const edge = Math.max(0, distanceOutside);
  return atmosphere.haze * Math.exp(-((edge / atmosphere.spread) ** 2)) + atmosphere.rim * Math.exp(-edge * atmosphere.decay);
}
export function vector(lat, lng, radius = 1) {
  const p = lat * radians, l = lng * radians;
  return [radius * Math.cos(p) * Math.sin(l), radius * Math.sin(p), radius * Math.cos(p) * Math.cos(l)];
}
export function basis(lat, lng) {
  const front = vector(lat, lng);
  const right = [Math.cos(lng * radians), 0, -Math.sin(lng * radians)];
  const up = [-Math.sin(lat * radians) * Math.sin(lng * radians), Math.cos(lat * radians), -Math.sin(lat * radians) * Math.cos(lng * radians)];
  return { front, right, up };
}
export function screenPoint(lat, lng, camera, width, height) {
  const p = vector(lat, lng, 1.012), b = basis(camera.lat, camera.lng);
  const depth = camera.distance - dot(p, b.front);
  if (dot(p, b.front) * camera.distance <= 1.018) return null;
  const focal = height / (2 * Math.tan(21 * radians));
  return { x: width / 2 + dot(p, b.right) * focal / depth, y: height / 2 - dot(p, b.up) * focal / depth };
}
export function surfacePoint(x, y, camera, width, height) {
  const b = basis(camera.lat, camera.lng), tangent = Math.tan(21 * radians);
  const sx = (x / width * 2 - 1) * width / height * tangent;
  const sy = (1 - y / height * 2) * tangent;
  const ray = normalize(b.front.map((n, i) => -n + b.right[i] * sx + b.up[i] * sy));
  const origin = b.front.map(n => n * camera.distance);
  const q = dot(origin, ray), disc = q * q - camera.distance ** 2 + 1;
  if (disc < 0) return null;
  const t = -q - Math.sqrt(disc);
  const hit = origin.map((n, i) => n + ray[i] * t);
  return { lat: Math.asin(clamp(hit[1], -1, 1)) / radians, lng: Math.atan2(hit[0], hit[2]) / radians };
}

const cameraUniforms = `
uniform vec3 uFront, uRight, uUp;
uniform float uDistance, uAspect, uTan;
vec4 project(vec3 p) {
  float w = uDistance - dot(p, uFront);
  float n = 0.03, f = 9.0;
  return vec4(dot(p, uRight) / (uAspect * uTan), dot(p, uUp) / uTan,
    (f + n) / (f - n) * w - 2.0 * f * n / (f - n), w);
}`;
const fullVertex = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) * 4 - 1), float((gl_VertexID >> 1) * 4 - 1));
  uv = p; gl_Position = vec4(p, 0.0, 1.0);
}`;
const oceanFragment = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
${cameraUniforms}
void main() {
  vec3 origin = uFront * uDistance;
  vec3 ray = normalize(-uFront + uRight * uv.x * uAspect * uTan + uUp * uv.y * uTan);
  float b = dot(origin, ray);
  float discriminant = b * b - dot(origin, origin) + 1.0;
  if (discriminant < 0.0) {
    float edge = sqrt(max(0.0, dot(origin, origin) - b * b)) - 1.0;
    float haze = exp(-pow(edge / ${atmosphere.spread.toFixed(3)}, 2.0)) * ${atmosphere.haze.toFixed(3)};
    float rim = exp(-edge * ${atmosphere.decay.toFixed(1)}) * ${atmosphere.rim.toFixed(3)};
    float alpha = haze + rim;
    if (alpha < 0.003) discard;
    vec3 glow = (vec3(0.52, 0.74, 0.94) * haze + vec3(0.96, 0.99, 1.0) * rim) / alpha;
    color = vec4(glow * alpha, alpha);
    gl_FragDepth = 0.999;
    return;
  }
  float t = -b - sqrt(discriminant);
  vec3 p = origin + ray * t;
  float facing = max(0.0, dot(normalize(p), -ray));
  float light = dot(normalize(p), normalize(uFront + uUp * 0.5 - uRight * 0.4));
  vec3 ocean = mix(vec3(0.91, 0.93, 0.95), vec3(0.96, 0.97, 0.98), 0.55 + light * 0.25);
  ocean = mix(ocean, vec3(0.88, 0.91, 0.94), pow(1.0 - facing, 4.0) * 0.18);
  ocean = mix(ocean, vec3(0.96, 0.985, 1.0), pow(1.0 - facing, 5.0) * 0.60);
  color = vec4(ocean, 1.0);
  vec4 clip = project(p);
  gl_FragDepth = clip.z / clip.w * 0.5 + 0.5;
}`;
const dotVertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
layout(location=1) in float aCountry;
layout(location=2) in float aRegion;
${cameraUniforms}
uniform sampler2D uCountryColors, uRegionColors;
uniform float uMode, uChina, uWorldCount, uFocal, uMaxPointSize;
out vec3 vColor;
void main() {
  bool detailed = float(gl_VertexID) >= uWorldCount;
  if (uMode > 0.5 && !detailed && abs(aCountry - uChina) < 0.5) {
    gl_Position = vec4(3.0, 3.0, 3.0, 1.0); gl_PointSize = 1.0; return;
  }
  vec4 col = texelFetch(uCountryColors, ivec2(int(aCountry), 0), 0);
  if (uMode > 0.5 && aRegion < 254.0) col = texelFetch(uRegionColors, ivec2(int(aRegion), 0), 0);
  vColor = col.rgb;
  gl_Position = project(aPosition * 1.004);
  gl_PointSize = clamp((detailed ? 0.0039 : 0.0088) * uFocal / gl_Position.w, 1.1, uMaxPointSize);
}`;
const dotFragment = `#version 300 es
precision highp float;
in vec3 vColor;
out vec4 color;
void main() {
  float radius = length(gl_PointCoord * 2.0 - 1.0);
  float alpha = 1.0 - smoothstep(0.76, 1.0, radius);
  if (alpha < 0.01) discard;
  color = vec4(vColor * alpha, alpha);
}`;
const lineVertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
${cameraUniforms}
void main() { gl_Position = project(aPosition * 1.0015); }`;
const lineFragment = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 color;
void main() { color = vec4(uColor.rgb * uColor.a, uColor.a); }`;

function program(gl, vertexSource, fragmentSource) {
  const shaders = [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].map((type, i) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, i ? fragmentSource : vertexSource);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  });
  const handle = gl.createProgram();
  shaders.forEach(shader => gl.attachShader(handle, shader));
  gl.linkProgram(handle);
  shaders.forEach(shader => gl.deleteShader(shader));
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(handle));
  const uniforms = {};
  for (let i = 0; i < gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(handle, i);
    uniforms[name] = gl.getUniformLocation(handle, name);
  }
  return { handle, uniforms };
}

export function createGlobe(canvas, atlas, binary, options = {}) {
  // All transparent fragments and the drawing buffer use premultiplied alpha.
  // Mixing straight RGB with a premultiplied compositor can turn faint haze white on WebKit.
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl) throw new Error('WebGL2 不可用');
  if ('drawingBufferColorSpace' in gl) {
    try { gl.drawingBufferColorSpace = 'srgb'; } catch { /* Keep older browsers' default color space. */ }
  }
  const count = atlas.worldCount + atlas.chinaCount;
  if (atlas.version !== 1 || binary.byteLength !== count * 6) throw new Error('地图数据版本或长度不正确');
  const sphere = program(gl, fullVertex, oceanFragment);
  const dots = program(gl, dotVertex, dotFragment);
  const lines = program(gl, lineVertex, lineFragment);
  const buffers = [], arrays = [], textures = [];
  function vertexArray(data, sizes) {
    const vao = gl.createVertexArray(), buffer = gl.createBuffer();
    arrays.push(vao); buffers.push(buffer);
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    let offset = 0;
    const stride = sizes.reduce((a, b) => a + b) * 4;
    sizes.forEach((size, index) => { gl.enableVertexAttribArray(index); gl.vertexAttribPointer(index, size, gl.FLOAT, false, stride, offset); offset += size * 4; });
    gl.bindVertexArray(null);
    return { vao, count: data.length / (stride / 4) };
  }
  const decoded = new Float32Array(count * 5), reader = new DataView(binary);
  for (let i = 0; i < count; i++) {
    const lat = reader.getInt16(i * 6, true) / 100, lng = reader.getInt16(i * 6 + 2, true) / 100;
    decoded.set([...vector(lat, lng), reader.getUint8(i * 6 + 4), reader.getUint8(i * 6 + 5)], i * 5);
  }
  const pointMesh = vertexArray(decoded, [3, 1, 1]);
  const empty = gl.createVertexArray(); arrays.push(empty);
  function lineMesh(shapes) {
    const vertices = [];
    for (const shape of shapes) for (const polygon of shape.polygons) for (const ring of polygon) {
      for (let i = 1; i < ring.length; i++) vertices.push(...vector(ring[i - 1][1], ring[i - 1][0]), ...vector(ring[i][1], ring[i][0]));
    }
    return vertexArray(vertices, [3]);
  }
  const borderMesh = lineMesh(atlas.regions);
  const chinaBoundaryMesh = lineMesh(atlas.chinaBoundary?.length ? [{ polygons: atlas.chinaBoundary }] : []);
  const grid = [];
  for (let lng = -180; lng < 180; lng += 30) {
    for (let lat = -85; lat < 85; lat += 2) grid.push(...vector(lat, lng), ...vector(lat + 2, lng));
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    for (let lng = -180; lng < 180; lng += 2) grid.push(...vector(lat, lng), ...vector(lat, lng + 2));
  }
  const gridMesh = vertexArray(grid, [3]);
  function texture() {
    const tex = gl.createTexture(); textures.push(tex); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(1024));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }
  const countryTexture = texture(), regionTexture = texture();
  const chinaIndex = atlas.countries.findIndex(c => c.id === 'CN');
  const maxPoint = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const camera = { ...defaultCenter, distance: 3.2 };
  let width = 1, height = 1, mode = options.initialView || 'world';
  let autoRotate = options.autoRotate !== false && !reduced.matches && mode === 'world';
  let home = true, visible = true, lost = false, disposed = false, raf = 0, last = 0, dirty = true, tween = null;
  let inertia = { lat: 0, lng: 0 };
  const abort = new AbortController();
  const on = (target, event, fn, settings = {}) => target.addEventListener(event, fn, { ...settings, signal: abort.signal });
  function homeDistance() {
    const aspect = width / height, tangent = Math.tan(21 * radians);
    return mode === 'china' ? Math.max(2.1, 1 + .50 / (tangent * aspect * .87)) : Math.max(3.12, Math.sqrt(1 + (1 / (tangent * Math.min(1, aspect) * .84)) ** 2));
  }
  function requestDraw() {
    dirty = true;
    if (!raf && !disposed && !lost && visible && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function setAutoRotate(value) {
    autoRotate = Boolean(value) && !reduced.matches;
    options.onRotate?.(autoRotate);
    requestDraw();
  }
  function interact() { tween = null; home = false; setAutoRotate(false); }
  function cameraUniformsFor(p) {
    gl.useProgram(p.handle);
    const b = basis(camera.lat, camera.lng), u = p.uniforms;
    gl.uniform3fv(u.uFront, b.front); gl.uniform3fv(u.uRight, b.right); gl.uniform3fv(u.uUp, b.up);
    gl.uniform1f(u.uDistance, camera.distance); gl.uniform1f(u.uAspect, width / height); gl.uniform1f(u.uTan, Math.tan(21 * radians));
  }
  function draw() {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    cameraUniformsFor(sphere); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
    cameraUniformsFor(lines); gl.bindVertexArray(gridMesh.vao); gl.uniform4f(lines.uniforms.uColor, .72, .78, .84, .10); gl.drawArrays(gl.LINES, 0, gridMesh.count);
    cameraUniformsFor(dots); const u = dots.uniforms;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, countryTexture); gl.uniform1i(u.uCountryColors, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, regionTexture); gl.uniform1i(u.uRegionColors, 1);
    gl.uniform1f(u.uMode, mode === 'china' ? 1 : 0); gl.uniform1f(u.uChina, chinaIndex); gl.uniform1f(u.uWorldCount, atlas.worldCount);
    gl.uniform1f(u.uFocal, canvas.height / (2 * Math.tan(21 * radians))); gl.uniform1f(u.uMaxPointSize, maxPoint);
    gl.bindVertexArray(pointMesh.vao); gl.drawArrays(gl.POINTS, 0, mode === 'china' ? count : atlas.worldCount);
    if (mode === 'china') {
      cameraUniformsFor(lines); gl.bindVertexArray(borderMesh.vao); gl.uniform4f(lines.uniforms.uColor, .62, .69, .76, .30); gl.drawArrays(gl.LINES, 0, borderMesh.count);
    }
    if (chinaBoundaryMesh.count) {
      cameraUniformsFor(lines); gl.bindVertexArray(chinaBoundaryMesh.vao); gl.uniform4f(lines.uniforms.uColor, .30, .48, .60, .65); gl.drawArrays(gl.LINES, 0, chinaBoundaryMesh.count);
    }
    gl.bindVertexArray(null);
    options.onFrame?.({ camera, width, height });
  }
  function frame(time) {
    raf = 0;
    if (disposed || lost || !visible || document.hidden) { last = 0; return; }
    const dt = last ? Math.min(.05, (time - last) / 1000) : .016;
    last = time;
    if (autoRotate && !tween) { camera.lng += dt * 1.5; dirty = true; }
    if (tween) {
      const progress = Math.min(1, (time - tween.start) / 900), k = 1 - (1 - progress) ** 3;
      for (const key of ['lat', 'lng', 'distance']) camera[key] = tween.from[key] + (tween.to[key] - tween.from[key]) * k;
      if (progress === 1) tween = null;
      dirty = true;
    }
    const moving = Math.abs(inertia.lat) + Math.abs(inertia.lng) > .005;
    if (moving && !pointers.size && !tween && !reduced.matches) {
      camera.lat = clamp(camera.lat + inertia.lat * dt * 60, -82, 82); camera.lng += inertia.lng * dt * 60;
      const decay = Math.pow(.86, dt * 60); inertia.lat *= decay; inertia.lng *= decay; dirty = true;
    }
    camera.lng = ((camera.lng + 180) % 360 + 360) % 360 - 180;
    if (dirty) { dirty = false; draw(); }
    if (!raf && (autoRotate || tween || (moving && !pointers.size && !reduced.matches))) raf = requestAnimationFrame(frame);
  }
  function fly(lat, lng, distance, animate = true) {
    inertia.lat = inertia.lng = 0;
    const deltaLng = ((lng - camera.lng + 540) % 360) - 180;
    const to = { lat: clamp(lat, -82, 82), lng: camera.lng + deltaLng, distance: clamp(distance, 1.25, 5.5) };
    if (animate && !reduced.matches && visible && !document.hidden) tween = { start: performance.now(), from: { ...camera }, to };
    else {
      tween = null; Object.assign(camera, to);
      options.onFrame?.({ camera, width, height });
    }
    requestDraw();
  }
  function reset(animate = true) { home = true; fly(defaultCenter.lat, defaultCenter.lng, homeDistance(), animate); }
  function zoom(factor) { interact(); camera.distance = clamp(1 + (camera.distance - 1) * factor, 1.25, 5.5); requestDraw(); }
  const pointers = new Map();
  let press = null, pinch = 0;
  on(canvas, 'pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    interact(); inertia.lat = inertia.lng = 0;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    press = { x: event.clientX, y: event.clientY, moved: pointers.size > 1 };
    canvas.setPointerCapture(event.pointerId);
  });
  on(canvas, 'pointermove', event => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const current = { x: event.clientX, y: event.clientY };
    pointers.set(event.pointerId, current);
    if (press && Math.hypot(current.x - press.x, current.y - press.y) > 5) press.moved = true;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()], distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch && distance > 0) camera.distance = clamp(1 + (camera.distance - 1) * pinch / distance, 1.25, 5.5);
      pinch = distance; if (press) press.moved = true;
    }
    const k = (camera.distance - 1) * 80 / height / pointers.size;
    const dx = (current.x - previous.x) * k, dy = (current.y - previous.y) * k;
    camera.lng -= dx; camera.lat = clamp(camera.lat + dy, -82, 82);
    inertia.lng = -dx * .4; inertia.lat = dy * .4; requestDraw();
  });
  function release(event) {
    const tap = pointers.size === 1 && press && !press.moved && event.type === 'pointerup';
    pointers.delete(event.pointerId); pinch = 0;
    if (!pointers.size) press = null;
    if (tap) {
      const r = canvas.getBoundingClientRect(), hit = surfacePoint(event.clientX - r.left, event.clientY - r.top, camera, width, height);
      if (hit) options.onPick?.(hit);
    }
    requestDraw();
  }
  on(canvas, 'pointerup', release); on(canvas, 'pointercancel', release); on(canvas, 'lostpointercapture', release);
  on(canvas, 'wheel', event => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault(); zoom(Math.exp(clamp(event.deltaY, -150, 150) * .003));
  }, { passive: false });
  on(canvas, 'keydown', event => {
    if (['+', '=', '-', '_'].includes(event.key)) { event.preventDefault(); zoom(event.key === '-' || event.key === '_' ? 1.18 : .85); return; }
    const movement = { ArrowLeft: [0, -7], ArrowRight: [0, 7], ArrowUp: [7, 0], ArrowDown: [-7, 0] }[event.key];
    if (movement) { event.preventDefault(); interact(); camera.lat = clamp(camera.lat + movement[0], -82, 82); camera.lng += movement[1]; requestDraw(); }
  });
  on(document, 'visibilitychange', () => { last = 0; requestDraw(); });
  on(reduced, 'change', () => { if (reduced.matches) { inertia.lat = inertia.lng = 0; tween = null; setAutoRotate(false); } });
  on(canvas, 'webglcontextlost', event => { event.preventDefault(); lost = true; cancelAnimationFrame(raf); raf = 0; options.onError?.('图形上下文已丢失，请刷新页面恢复地球。足迹目录仍可使用。'); });
  const observer = new IntersectionObserver(entries => { visible = entries[0].isIntersecting; last = 0; if (visible) requestDraw(); else { cancelAnimationFrame(raf); raf = 0; } });
  observer.observe(canvas);
  const resize = new ResizeObserver(() => {
    const r = canvas.getBoundingClientRect(); width = Math.max(1, r.width); height = Math.max(1, r.height);
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
    if (home) reset(false);
    requestDraw();
  });
  resize.observe(canvas);
  options.onRotate?.(autoRotate);
  const api = {
    setColors(countries, regions) {
      [countries, regions].forEach((rgba, i) => {
        gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, i ? regionTexture : countryTexture);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      }); requestDraw();
    },
    setView(value) { mode = value; setAutoRotate(false); reset(); },
    flyTo(lat, lng, close = false) { interact(); fly(lat, lng, close ? Math.max(1.4, homeDistance() * .64) : Math.max(2.1, homeDistance() * .84)); },
    project(lat, lng) { return screenPoint(lat, lng, camera, width, height); },
    reset() { setAutoRotate(false); reset(); },
    zoom,
    toggleRotate() { setAutoRotate(!autoRotate); },
    stop() { setAutoRotate(false); },
    destroy() { disposed = true; cancelAnimationFrame(raf); abort.abort(); observer.disconnect(); resize.disconnect(); buffers.forEach(b => gl.deleteBuffer(b)); arrays.forEach(a => gl.deleteVertexArray(a)); textures.forEach(t => gl.deleteTexture(t)); [sphere, dots, lines].forEach(p => gl.deleteProgram(p.handle)); }
  };
  return api;
}
