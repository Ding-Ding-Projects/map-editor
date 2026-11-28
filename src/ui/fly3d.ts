// The 3D fly view: a free camera over the world, drawn with WebGL 2. Controls follow Amulet Map Editor:
// W A S D move, Space and Shift go up and down, dragging looks around, scrolling changes the speed.
import { FACE_BYTES, unpackMesh } from '../core/mesh.js';
import { instances, shapedCorners, INSTANCE_BYTES, CORNER_FLOATS, type Atlas } from './atlas.js';

/** Chunks drawn around the camera in every direction. */
const RADIUS = 6;
const PARALLEL = 4;
const PITCH_LIMIT = Math.PI / 2 - 0.01;

export interface Camera { x: number; y: number; z: number; yaw: number; pitch: number; speed: number }
type Box = { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number };

/** Unit vector the camera faces. Yaw 0 looks towards +z (south), a positive pitch looks up. */
export function forward(yaw: number, pitch: number): [number, number, number] {
  return [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
}

/** Where the camera is after `seconds` of holding the keys. Forward and sideways stay level, as in Amulet. */
export function moved(c: Camera, keys: ReadonlySet<string>, seconds: number): Camera {
  const axis = (plus: string, minus: string) => (keys.has(plus) ? 1 : 0) - (keys.has(minus) ? 1 : 0);
  const ahead = axis('KeyW', 'KeyS'), side = axis('KeyD', 'KeyA'), up = (keys.has('Space') ? 1 : 0) - (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1 : 0);
  const len = Math.hypot(ahead, side) || 1, step = c.speed * seconds;
  const sin = Math.sin(c.yaw), cos = Math.cos(c.yaw);
  return { ...c, x: c.x + ((-sin * ahead - cos * side) / len) * step, y: c.y + up * step, z: c.z + ((cos * ahead - sin * side) / len) * step };
}

/** The camera turned by a drag of dx, dy pixels, or by arrow keys. */
export function turned(c: Camera, dx: number, dy: number): Camera {
  return { ...c, yaw: c.yaw + dx * 0.005, pitch: Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, c.pitch - dy * 0.005)) };
}

/** Column-major matrix taking world positions (relative to the camera) to the screen. */
export function viewProjection(yaw: number, pitch: number, aspect: number, fov = 70, near = 0.1, far = 1000): Float32Array {
  const f = forward(yaw, pitch);
  const r = [-Math.cos(yaw), 0, -Math.sin(yaw)];
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const t = 1 / Math.tan((fov * Math.PI) / 360), a = (far + near) / (near - far), b = (2 * far * near) / (near - far);
  return new Float32Array([
    (r[0] * t) / aspect, u[0] * t, -f[0] * a, f[0],
    (r[1] * t) / aspect, u[1] * t, -f[1] * a, f[1],
    (r[2] * t) / aspect, u[2] * t, -f[2] * a, f[2],
    0, 0, b, 0,
  ]);
}

const VERTEX = `#version 300 es
layout(location=0) in vec2 corner;
layout(location=1) in vec2 cell;
layout(location=2) in vec2 height;
layout(location=3) in float dir;
layout(location=4) in vec3 color;
layout(location=5) in vec2 tile;
uniform float columns;
out vec2 uv;
uniform mat4 matrix;
uniform vec3 offset;
out vec3 shade;
out float depth;
void main() {
  int d = int(dir + 0.5);
  float u = corner.x, v = corner.y;
  vec3 p = d == 0 ? vec3(1.0, u, v) : d == 1 ? vec3(0.0, v, u) : d == 2 ? vec3(v, 1.0, u)
         : d == 3 ? vec3(u, 0.0, v) : d == 4 ? vec3(u, v, 1.0) : vec3(v, u, 0.0);
  float light = d == 2 ? 1.0 : d == 3 ? 0.5 : d < 2 ? 0.66 : 0.82;
  vec3 world = vec3(cell.x, height.x + height.y * 256.0 - 64.0, cell.y) + p + offset;
  gl_Position = matrix * vec4(world, 1.0);
  // Sides are drawn upright; the small inset keeps neighbouring pictures from bleeding in.
  vec2 local = d < 2 ? vec2(p.z, 1.0 - p.y) : d < 4 ? p.xz : vec2(p.x, 1.0 - p.y);
  float n = tile.x + tile.y * 256.0;
  uv = (vec2(mod(n, columns), floor(n / columns)) + clamp(local, 0.002, 0.998)) / columns;
  shade = color * light;
  depth = length(world);
}`;
const FRAGMENT = `#version 300 es
precision mediump float;
in vec3 shade;
in float depth;
uniform vec3 sky;
uniform sampler2D pictures;
in vec2 uv;
out vec4 result;
void main() {
  vec4 t = texture(pictures, uv);
  if (t.a < 0.1) discard;
  result = vec4(mix(shade * t.rgb, sky, smoothstep(60.0, 110.0, depth)), 1.0);
}`;
// Shaped blocks send every corner ready made.
const SHAPED_VERTEX = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec2 place;
layout(location=2) in vec3 color;
uniform mat4 matrix;
uniform vec3 offset;
out vec2 uv;
out vec3 shade;
out float depth;
void main() {
  vec3 world = position + offset;
  gl_Position = matrix * vec4(world, 1.0);
  uv = place; shade = color; depth = length(world);
}`;
const LINE_VERTEX = `#version 300 es
layout(location=0) in vec3 position;
uniform mat4 matrix;
uniform vec3 offset;
void main() { gl_Position = matrix * vec4(position + offset, 1.0); }`;
const LINE_FRAGMENT = `#version 300 es
precision mediump float;
uniform vec3 line;
out vec4 result;
void main() { result = vec4(line, 1.0); }`;

export interface FlyOptions {
  canvas: HTMLCanvasElement;
  camera: Camera;
  /** The faces of a chunk, as /api/mesh sends them. */
  load: (dim: string, cx: number, cz: number) => Promise<ArrayBuffer>;
  dimension: () => string;
  selection: () => Box;
  colours: () => { sky: [number, number, number]; line: [number, number, number] };
  moved: (c: Camera) => void;
  /** Block pictures; without them every block is drawn in its flat colour. */
  atlas: () => Atlas;
  broke: (error: unknown) => void;
}

interface Mesh { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; faces: number; shaped: WebGLVertexArrayObject; shapedBuffer: WebGLBuffer; corners: number; version: number; cx: number; cz: number; dim: string }

/** Start the view. Returns undefined where WebGL 2 is not available. */
export function startFly(o: FlyOptions) {
  const gl = o.canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true });
  if (!gl) return undefined;
  const program = (vs: string, fs: string) => {
    const p = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!; gl.shaderSource(s, source); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'program');
    return p;
  };
  const blocks = program(VERTEX, FRAGMENT), shapedBlocks = program(SHAPED_VERTEX, FRAGMENT), lines = program(LINE_VERTEX, LINE_FRAGMENT);
  const uniform = (p: WebGLProgram, n: string) => gl.getUniformLocation(p, n);
  const corners = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), gl.STATIC_DRAW);
  const lineVao = gl.createVertexArray()!, lineBuffer = gl.createBuffer()!;
  gl.bindVertexArray(lineVao); gl.bindBuffer(gl.ARRAY_BUFFER, lineBuffer);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  let camera = { ...o.camera };
  const meshes = new Map<string, Mesh>();
  const picture = gl.createTexture()!;
  let atlas: Atlas | undefined;
  /** Put a new set of pictures on the graphics card. */
  const takeAtlas = () => {
    const next = o.atlas();
    if (next === atlas) return;
    atlas = next;
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, next.image);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  };
  takeAtlas();
  const loading = new Set<string>(), failed = new Set<string>();
  const keys = new Set<string>();
  let version = 0, running = false, done = false, dirty = true, last = 0, lastLook: { x: number; y: number } | undefined;
  const wake = () => { dirty = true; if (!running && !done) { running = true; last = performance.now(); requestAnimationFrame(frame); } };

  const drop = (key: string) => { const m = meshes.get(key); if (m) { gl.deleteVertexArray(m.vao); gl.deleteBuffer(m.buffer); gl.deleteVertexArray(m.shaped); gl.deleteBuffer(m.shapedBuffer); meshes.delete(key); } };

  function upload(key: string, data: Uint8Array, shapedData: Float32Array, cx: number, cz: number, dim: string, v: number) {
    drop(key);
    const vao = gl!.createVertexArray()!, buffer = gl!.createBuffer()!;
    gl!.bindVertexArray(vao);
    gl!.bindBuffer(gl!.ARRAY_BUFFER, corners); gl!.enableVertexAttribArray(0); gl!.vertexAttribPointer(0, 2, gl!.FLOAT, false, 0, 0);
    gl!.bindBuffer(gl!.ARRAY_BUFFER, buffer); gl!.bufferData(gl!.ARRAY_BUFFER, data, gl!.STATIC_DRAW);
    for (const [at, size, from, normal] of [[1, 2, 0, false], [2, 2, 2, false], [3, 1, 4, false], [4, 3, 5, true], [5, 2, 8, false]] as const) {
      gl!.enableVertexAttribArray(at); gl!.vertexAttribPointer(at, size, gl!.UNSIGNED_BYTE, normal, INSTANCE_BYTES, from); gl!.vertexAttribDivisor(at, 1);
    }
    const shaped = gl!.createVertexArray()!, shapedBuffer = gl!.createBuffer()!;
    gl!.bindVertexArray(shaped);
    gl!.bindBuffer(gl!.ARRAY_BUFFER, shapedBuffer); gl!.bufferData(gl!.ARRAY_BUFFER, shapedData, gl!.STATIC_DRAW);
    for (const [at, size, from] of [[0, 3, 0], [1, 2, 3], [2, 3, 5]]) { gl!.enableVertexAttribArray(at); gl!.vertexAttribPointer(at, size, gl!.FLOAT, false, CORNER_FLOATS * 4, from * 4); }
    gl!.bindVertexArray(null);
    meshes.set(key, { vao, buffer, faces: data.length / INSTANCE_BYTES, shaped, shapedBuffer, corners: shapedData.length / CORNER_FLOATS, version: v, cx, cz, dim });
  }

  /** Ask for the missing chunks around the camera, nearest first, and forget the far ones. */
  function stream() {
    if (done) return;
    const dim = o.dimension(), cx = Math.floor(camera.x / 16), cz = Math.floor(camera.z / 16);
    for (const [key, m] of meshes) if (m.dim !== dim || Math.max(Math.abs(m.cx - cx), Math.abs(m.cz - cz)) > RADIUS + 2) drop(key);
    const wanted: Array<[number, number]> = [];
    for (let dx = -RADIUS; dx <= RADIUS; dx++) for (let dz = -RADIUS; dz <= RADIUS; dz++) wanted.push([cx + dx, cz + dz]);
    wanted.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cz) - Math.hypot(b[0] - cx, b[1] - cz));
    for (const [x, z] of wanted) {
      if (loading.size >= PARALLEL) return;
      const key = `${dim}:${x}:${z}`;
      if (loading.has(key) || failed.has(key) || meshes.get(key)?.version === version) continue;
      const asked = version;
      loading.add(key);
      o.load(dim, x, z).then(
        (data) => {
          if (done) return;
          const mesh = unpackMesh(new Uint8Array(data));
          if (mesh.faces.length % FACE_BYTES) throw new Error('Unreadable chunk');
          upload(key, instances(mesh, atlas!), shapedCorners(mesh, atlas!), x, z, dim, asked); wake();
        },
        (error) => { if (!done) { const first = !failed.size; failed.add(key); if (first) o.broke(error); } },
      ).finally(() => { loading.delete(key); stream(); });
    }
  }

  function draw() {
    const width = o.canvas.clientWidth, height = o.canvas.clientHeight;
    if (width < 1 || height < 1) return;
    if (o.canvas.width !== width || o.canvas.height !== height) { o.canvas.width = width; o.canvas.height = height; }
    const { sky, line } = o.colours();
    gl!.viewport(0, 0, width, height);
    gl!.clearColor(sky[0], sky[1], sky[2], 1);
    gl!.clear(gl!.COLOR_BUFFER_BIT | gl!.DEPTH_BUFFER_BIT);
    gl!.enable(gl!.DEPTH_TEST);
    const matrix = viewProjection(camera.yaw, camera.pitch, width / height);
    const dim = o.dimension();
    gl!.useProgram(blocks);
    gl!.uniformMatrix4fv(uniform(blocks, 'matrix'), false, matrix);
    gl!.uniform3f(uniform(blocks, 'sky'), sky[0], sky[1], sky[2]);
    gl!.uniform1f(uniform(blocks, 'columns'), atlas!.columns);
    gl!.activeTexture(gl!.TEXTURE0); gl!.bindTexture(gl!.TEXTURE_2D, picture);
    for (const m of meshes.values()) {
      if (m.dim !== dim || !m.faces) continue;
      gl!.uniform3f(uniform(blocks, 'offset'), m.cx * 16 - camera.x, -camera.y, m.cz * 16 - camera.z);
      gl!.bindVertexArray(m.vao);
      gl!.drawArraysInstanced(gl!.TRIANGLES, 0, 6, m.faces);
    }
    gl!.useProgram(shapedBlocks);
    gl!.uniformMatrix4fv(uniform(shapedBlocks, 'matrix'), false, matrix);
    gl!.uniform3f(uniform(shapedBlocks, 'sky'), sky[0], sky[1], sky[2]);
    for (const m of meshes.values()) {
      if (m.dim !== dim || !m.corners) continue;
      gl!.uniform3f(uniform(shapedBlocks, 'offset'), m.cx * 16 - camera.x, -camera.y, m.cz * 16 - camera.z);
      gl!.bindVertexArray(m.shaped);
      gl!.drawArrays(gl!.TRIANGLES, 0, m.corners);
    }
    // The selection box, drawn over the terrain so it can always be found.
    const s = o.selection();
    const lo = [Math.min(s.x1, s.x2), Math.min(s.y1, s.y2), Math.min(s.z1, s.z2)], hi = [Math.max(s.x1, s.x2) + 1, Math.max(s.y1, s.y2) + 1, Math.max(s.z1, s.z2) + 1];
    const at = (i: number) => [i & 1 ? hi[0] - lo[0] : 0, i & 2 ? hi[1] - lo[1] : 0, i & 4 ? hi[2] - lo[2] : 0];
    const edges = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7].flatMap(at);
    gl!.useProgram(lines);
    gl!.uniformMatrix4fv(uniform(lines, 'matrix'), false, matrix);
    gl!.uniform3f(uniform(lines, 'offset'), lo[0] - camera.x, lo[1] - camera.y, lo[2] - camera.z);
    gl!.uniform3f(uniform(lines, 'line'), line[0], line[1], line[2]);
    gl!.disable(gl!.DEPTH_TEST);
    gl!.bindVertexArray(lineVao);
    gl!.bindBuffer(gl!.ARRAY_BUFFER, lineBuffer); gl!.bufferData(gl!.ARRAY_BUFFER, new Float32Array(edges), gl!.DYNAMIC_DRAW);
    gl!.drawArrays(gl!.LINES, 0, 24);
    gl!.bindVertexArray(null);
  }

  // Frames run only while something is moving or has changed.
  function frame(now: number) {
    if (done) return;
    const seconds = Math.min(0.1, (now - last) / 1000); last = now;
    if (keys.size && o.canvas.isConnected) { camera = moved(camera, keys, seconds); o.moved(camera); stream(); dirty = true; }
    if (dirty) { dirty = false; draw(); }
    if (keys.size || dirty) requestAnimationFrame(frame); else running = false;
  }

  const MOVE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight']);
  const LOOK: Record<string, [number, number]> = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };
  o.canvas.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const look = LOOK[e.code];
    if (look) { camera = turned(camera, look[0], look[1]); o.moved(camera); wake(); }
    else if (MOVE.has(e.code)) { keys.add(e.code); wake(); }
    else return;
    // The map's one-letter tool keys must not fire while flying.
    e.preventDefault(); e.stopPropagation();
  });
  o.canvas.addEventListener('keyup', (e) => { keys.delete(e.code); });
  o.canvas.addEventListener('blur', () => { keys.clear(); lastLook = undefined; });
  o.canvas.addEventListener('pointerdown', (e) => { o.canvas.focus(); o.canvas.setPointerCapture(e.pointerId); lastLook = { x: e.clientX, y: e.clientY }; });
  o.canvas.addEventListener('pointermove', (e) => {
    if (!lastLook) return;
    camera = turned(camera, e.clientX - lastLook.x, e.clientY - lastLook.y); lastLook = { x: e.clientX, y: e.clientY };
    o.moved(camera); wake();
  });
  for (const end of ['pointerup', 'pointercancel'] as const) o.canvas.addEventListener(end, () => { lastLook = undefined; });
  o.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  o.canvas.addEventListener('wheel', (e) => { e.preventDefault(); camera = { ...camera, speed: Math.max(2, Math.min(200, camera.speed * (e.deltaY < 0 ? 1.25 : 0.8))) }; o.moved(camera); }, { passive: false });
  const resize = new ResizeObserver(() => { wake(); stream(); });
  resize.observe(o.canvas);

  return {
    /** The world changed: every chunk is loaded again, and stays on screen until its replacement arrives. */
    reload() { takeAtlas(); version++; failed.clear(); stream(); wake(); },
    /** Draw again, for a new selection, theme or dimension. */
    redraw() { stream(); wake(); },
    camera: () => camera,
    dispose() { done = true; resize.disconnect(); for (const key of [...meshes.keys()]) drop(key); },
  };
}
