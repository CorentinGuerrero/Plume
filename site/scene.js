// The threads of the page: a feather, then the graph of the notes, then a
// padlock. The same threads are used throughout, moved by the shader.
// Build: npx esbuild@0.28.2 site/scene.js --bundle --minify --format=esm --outfile=docs/scene.js
// (needs three@0.188.0)
import {
  BufferAttribute, Color, DataTexture, FloatType, GLSL3, Group,
  InstancedBufferGeometry, Mesh, NearestFilter, PerspectiveCamera,
  RGBAFormat, Scene, ShaderMaterial, Vector2, WebGLRenderer, DoubleSide,
} from "three";

const small = matchMedia("(max-width: 860px)");
const still = matchMedia("(prefers-reduced-motion: reduce)");
const K = 20, N = small.matches ? 2600 : 4096;

let seed = 7;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const span = (a, b) => a + (b - a) * rnd();
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const { sin, cos, PI, sqrt, abs, sign } = Math;

// One row per thread, one texel per point: x, y, z and its tone.
function shape(thread) {
  const data = new Float32Array((K + 1) * N * 4);
  for (let n = 0; n < N; n++) {
    const at = thread(n);
    for (let i = 0; i <= K; i++) data.set(at(i / K, i), (n * (K + 1) + i) * 4);
  }
  const t = new DataTexture(data, K + 1, N, RGBAFormat, FloatType);
  t.minFilter = t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
}
const quill = (u) => [0.34 * u * u - 0.12, -1.75 + 3.4 * u, 0.16 * sin(u * PI)];
function feather() {
  const clumps = Array.from({ length: 80 }, () => [rnd(), rnd()]);
  return shape((n) => {
    if (n < N * 0.05) {
      const a = span(0, 2 * PI), r = sqrt(rnd());
      return (t) => {
        const [x, y, z] = quill(t), w = 0.03 * (1 - t * 0.88) * r;
        return [x + cos(a) * w, y, z + 0.02 + sin(a) * w, 0.98];
      };
    }
    const side = n % 2 ? 1 : -1, v = rnd() ** 0.95, u = 0.15 + 0.85 * v;
    const [slant, cut] = clumps[Math.floor(v * 34) + (side > 0 ? 40 : 0)];
    const down = 1 - smooth(0.02, 0.17, v);
    const wide = (side > 0 ? 0.74 : 0.52) * smooth(-0.08, 0.3, v) * sqrt(1 - v ** 3.2) + 0.03;
    const long = wide * (0.9 + 0.1 * cut) * mix(1, span(0.5, 1.15), down) * 1.22;
    const lean = mix(1.02, 0.36, v) + (slant - 0.5) * 0.13 + down * span(-0.5, 0.7);
    const [x0, y0, z0] = quill(u), curl = down * span(-2.2, 2.2), lift = span(-0.012, 0.012);
    const light = 0.5 + 0.22 * slant + 0.28 * rnd(), points = [];
    let x = x0, y = y0;
    for (let i = 0; i <= K; i++) {
      const t = i / K, out = abs(x - x0);
      points.push([x, y, z0 + lift - out * out * 0.5 * (side > 0 ? 1 : 1.5) + down * t * span(-0.05, 0.05),
        clamp(light * mix(0.62, 1.05, t) + (side > 0 ? 0.06 : -0.1))]);
      const a = lean * (1 - 0.42 * t) + curl * t;
      x += (side * sin(a) * long) / K;
      y += (cos(a) * long) / K;
    }
    return (_, i) => points[i];
  });
}
function graph() {
  const nodes = [];
  for (let tries = 0; nodes.length < 24 && tries < 4000; tries++) {
    const p = [span(-1.75, 1.75), span(-1.45, 1.45), span(-0.9, 0.9)];
    if ((p[0] / 1.8) ** 2 + (p[1] / 1.5) ** 2 + (p[2] / 1) ** 2 > 1) continue;
    if (nodes.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 0.56))
      nodes.push([...p, nodes.length % 6 === 0 ? 0.23 : span(0.07, 0.14)]);
  }
  const near = (i) => nodes.map((q, j) => [Math.hypot(...[0, 1, 2].map((k) => q[k] - nodes[i][k])), j])
    .filter(([, j]) => j !== i).sort((a, b) => a[0] - b[0]);
  const edges = new Map();
  nodes.forEach((_, i) => near(i).slice(0, i % 6 === 0 ? 5 : 2).forEach(([, j]) => edges.set([i, j].sort().join(), [i, j])));
  const links = [...edges.values()], bag = nodes.flatMap((q, i) => Array(Math.ceil(q[3] * 40)).fill(i));
  return shape((n) => {
    if (n < N * 0.36) {
      const [a, b] = links[n % links.length].map((i) => nodes[i]);
      const dx = span(-1, 1) * 0.035, dy = span(-1, 1) * 0.035 - 0.07, dz = span(-1, 1) * 0.035;
      return (t) => { const s = sin(PI * t); return [mix(a[0], b[0], t) + s * dx, mix(a[1], b[1], t) + s * dy, mix(a[2], b[2], t) + s * dz, 0.42]; };
    }
    // A note is a small ball of thread.
    const [x, y, z, r0] = nodes[bag[n % bag.length]], r = r0 * span(0.93, 1.03);
    const a = span(0, 2 * PI), b = Math.acos(span(-1, 1)), from = span(0, 2 * PI), tone = span(0.72, 1);
    const p = [cos(a) * cos(b), sin(a) * cos(b), -sin(b)], q = [-sin(a), cos(a), 0];
    return (t) => { const g = from + t * 2 * PI * 0.94; return [0, 1, 2].map((k) => [x, y, z][k] + r * (cos(g) * p[k] + sin(g) * q[k])).concat(tone); };
  });
}
function padlock() {
  return shape((n) => {
    if (n < N * 0.045) {
      // The keyhole, in the darkest tone.
      const h = rnd() < 0.55, x = h ? span(-0.13, 0.13) : span(-0.055, 0.055), half = sqrt(Math.max(0, 0.017 - x * x));
      return (t) => [x, h ? -0.42 + mix(-half, half, t) : mix(-0.82, -0.42, t), 0.36, 0];
    }
    if (n < N * 0.36) {
      const g = span(0, 2 * PI), r = 0.135 * span(0.93, 1.02), tone = span(0.6, 1), R = 0.52;
      return (t) => {
        const l = t * 2.75; let x, y, nx, ny;
        if (l < 0.55) [x, y, nx, ny] = [-R, l, -1, 0];
        else if (l > 2.2) [x, y, nx, ny] = [R, 2.75 - l, 1, 0];
        else { const a = PI - ((l - 0.55) / 1.65) * PI; [nx, ny] = [cos(a), sin(a)]; [x, y] = [R * nx, 0.55 + R * ny]; }
        const c = cos(g + t * 5) * r, s = sin(g + t * 5) * r;
        return [x + nx * c, y + ny * c, s, tone];
      };
    }
    const h = rnd(), edge = Math.min(h, 1 - h), inset = 0.1 * (1 - sqrt(1 - (1 - clamp(edge / 0.075)) ** 2));
    const y = mix(-1.32, 0.14, h), from = span(0, 2 * PI), arc = span(1.2, 2.4), tone = span(0.55, 1), out = span(-0.012, 0.012);
    return (t) => {
      const a = from + arc * t, c = cos(a), s = sin(a), e = 0.34;
      return [sign(c) * abs(c) ** e * (0.95 - inset + out), y + 0.008 * sin(a * 3 + from), sign(s) * abs(s) ** e * (0.33 - inset + out), tone];
    };
  });
}

const vertexShader = /* glsl */ `
uniform sampler2D uA, uB; uniform float uM, uT, uWidth, uAirA, uAirB; uniform vec2 uGust;
out float vTone; out vec3 vTan; out float vDepth;
float hash(float n){ return fract(sin(n*12.9898)*43758.5453); }
vec4 at(int i, out float air){
  int id = gl_InstanceID; float d = hash(float(id)), t = float(i)/float(${K});
  float m = smoothstep(0., 1., clamp(uM*1.75 - d*.75, 0., 1.));
  vec4 p = mix(texelFetch(uA, ivec2(i,id), 0), texelFetch(uB, ivec2(i,id), 0), m);
  float s = sin(3.14159*m);
  p.xyz += s*.5*vec3(sin(p.y*2.6+uT*.5+d*5.), sin(p.z*3.+uT*.4+d*7.), cos(p.x*2.6+uT*.45+d*5.));
  air = mix(uAirA, uAirB, m);
  float up = clamp((p.y+1.75)/3.4, 0., 1.);
  p.z += air*(up*up*.16*sin(uT*.9 - up*2.4) + abs(p.x-.3*up*up)*.16*sin(uT*1.7 - p.y*2.6));
  p.x += air*(up*up*(.07*sin(uT*.7) + uGust.x*.42) + t*t*.022*sin(uT*3.1 + p.y*9. + d*2.));
  p.y += air*(t*uGust.y*.1 + t*t*.014*sin(uT*2.3 + p.y*7.));
  return p;
}
void main(){
  int i = int(position.x); float air, skip;
  vec4 p = at(i, air), q = at(i == ${K} ? i-1 : i+1, skip);
  vec4 a = modelViewMatrix*vec4(p.xyz,1.), b = modelViewMatrix*vec4(q.xyz,1.);
  vec3 dir = normalize((i == ${K} ? a.xyz-b.xyz : b.xyz-a.xyz) + 1e-6);
  vec2 n = normalize(vec2(-dir.y, dir.x) + 1e-6);
  float t = position.x/float(${K});
  a.xy += n*position.y*uWidth*(1. - .62*t*air);
  vTone = p.w; vTan = dir; vDepth = -a.z;
  gl_Position = projectionMatrix*a;
}`;
const fragmentShader = /* glsl */ `
precision highp float;
uniform vec3 uLight, uMid, uDeep, uGround; uniform float uFog;
in float vTone; in vec3 vTan; in float vDepth; out vec4 color;
void main(){
  vec3 T = normalize(vTan), L = normalize(vec3(-.55,.75,.6)), H = normalize(L+vec3(0.,0.,1.));
  float lit = sqrt(max(0., 1.-pow(dot(T,L),2.))), shine = pow(sqrt(max(0., 1.-pow(dot(T,H),2.))), 60.);
  float v = clamp(vTone*(.62+.42*lit), 0., 1.);
  vec3 c = v < .45 ? mix(uDeep, uMid, v/.45) : mix(uMid, uLight, (v-.45)/.55);
  c += shine*.16*step(.1, vTone);
  c = mix(c, uGround, uFog*smoothstep(6., 9.4, vDepth));
  color = vec4(c, 1.);
}`;

export function start(canvas) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  const scene = new Scene(), camera = new PerspectiveCamera(32, 1, 0.1, 40), body = new Group();
  camera.position.z = 7.6;
  const plume = feather(), shapes = [plume, graph(), padlock(), plume];
  const geometry = new InstancedBufferGeometry(), corners = [], index = [];
  for (let i = 0; i <= K; i++) corners.push(i, -1, 0, i, 1, 0);
  for (let i = 0; i < K; i++) { const o = i * 2; index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(corners), 3));
  geometry.setIndex(index);
  geometry.instanceCount = N;
  // Each state: ground, light, middle and deep tones, air, haze, thread width.
  const looks = [
    ["#c63d4a", "#fff6ec", "#ffb7a8", "#8d1f35", 1, 0, 0.0072],
    ["#1d1b28", "#fff1e6", "#ff7f78", "#5a2a3d", 0, 0.75, 0.0058],
    ["#5c1530", "#ffe9dc", "#f58a80", "#2c0616", 0, 0, 0.0078],
    ["#c63d4a", "#fff6ec", "#ffb7a8", "#8d1f35", 1, 0, 0.0072],
  ].map(([g, l, m, d, air, fog, width]) => ({ g: new Color(g), l: new Color(l), m: new Color(m), d: new Color(d), air, fog, width }));
  const uniforms = {
    uA: { value: shapes[0] }, uB: { value: shapes[1] }, uM: { value: 0 }, uT: { value: 0 },
    uWidth: { value: 0.007 }, uAirA: { value: 1 }, uAirB: { value: 0 }, uGust: { value: new Vector2() },
    uLight: { value: new Color() }, uMid: { value: new Color() }, uDeep: { value: new Color() }, uGround: { value: new Color() }, uFog: { value: 0 },
  };
  const mesh = new Mesh(geometry, new ShaderMaterial({ glslVersion: GLSL3, uniforms, vertexShader, fragmentShader, side: DoubleSide }));
  mesh.frustumCulled = false;
  body.add(mesh);
  scene.add(body);

  // Where each shape stands: x, y, scale, then its resting angles.
  const places = () => small.matches
    ? [[0.12, 1.06, 0.6, 0.1, -0.35, -0.5], [0, 0.98, 0.56, 0, 0, 0], [0, 1.02, 0.6, 0.12, -0.45, 0], [0.1, 0.95, 0.6, 0.1, 0.35, 0.5]]
    : [[1.55, 0.02, 1.12, 0.08, -0.38, -0.5], [1.38, 0, 1, 0, 0, 0], [1.6, 0.12, 0.98, 0.12, -0.5, 0.05], [1.5, 0, 1.1, 0.08, 0.38, 0.42]];
  // On a phone the shape leaves with the text it illustrates.
  const homes = ["haut", "liens", "prive", "installer"].map((id) => document.getElementById(id));
  let away = [0, 0, 0, 0];
  let state = 0, target = 0, spots, last = 0, hidden = false;
  const gust = new Vector2(), aim = new Vector2(), pointer = new Vector2();
  function resize() {
    const w = innerWidth, h = canvas.clientHeight || innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Narrower windows see the shape from further away.
    camera.position.z = small.matches ? 7.6 : 7.6 * Math.max(1, 1.5 / camera.aspect);
    camera.updateProjectionMatrix();
    spots = places();
    read();
  }
  const steps = [...document.querySelectorAll("[data-morph]")], solid = [...document.querySelectorAll("[data-solid]")];
  function read() {
    // Lower on a phone, where the shapes stand above their text.
    const h = innerHeight, from = small.matches ? 0.62 : 0.92;
    target = steps.reduce((s, el) => s + clamp((h * from - el.getBoundingClientRect().top) / (h * from * 0.92)), 0);
    away = homes.map((el) => (small.matches ? Math.max(0, -el.getBoundingClientRect().top / h) : 0));
    hidden = solid.some((el) => { const r = el.getBoundingClientRect(); return r.top <= 0 && r.bottom >= h; });
    if (still.matches) { state = Math.round(target); draw(0); }
  }
  const ground = new Color();
  function draw(time) {
    const i = Math.min(2, Math.floor(state)), m = state - i, a = looks[i], b = looks[i + 1];
    ground.copy(a.g).lerp(b.g, m);
    document.documentElement.style.setProperty("--ground", "#" + ground.getHexString());
    if (hidden) return;
    uniforms.uA.value = shapes[i]; uniforms.uB.value = shapes[i + 1];
    uniforms.uM.value = m; uniforms.uT.value = time;
    uniforms.uAirA.value = a.air; uniforms.uAirB.value = b.air;
    uniforms.uWidth.value = mix(a.width, b.width, m) * (small.matches ? 1.5 : 1);
    uniforms.uFog.value = mix(a.fog, b.fog, m);
    uniforms.uLight.value.copy(a.l).lerp(b.l, m); uniforms.uMid.value.copy(a.m).lerp(b.m, m);
    uniforms.uDeep.value.copy(a.d).lerp(b.d, m); uniforms.uGround.value.copy(ground);
    uniforms.uGust.value.copy(gust);
    const e = smooth(0, 1, m), p = spots[i].map((x, k) => mix(x, spots[i + 1][k], e));
    const turn = 1 - Math.min(1, abs(state - 1));
    const tall = 2 * camera.position.z * Math.tan((camera.fov * PI) / 360);
    body.position.set(p[0], p[1] + 0.05 * sin(time * 0.6) + mix(away[i], away[i + 1], e) * tall, 0);
    body.scale.setScalar(p[2]);
    body.rotation.set(p[3] - pointer.y * 0.12, p[4] + pointer.x * 0.2 + 0.1 * sin(time * 0.35) + turn * 0.5 * sin(time * 0.16), p[5] + e * (1 - e) * 2);
    renderer.render(scene, camera);
  }
  // Shaders write display colours directly.
  renderer.outputColorSpace = "srgb-linear";
  for (const look of looks) for (const k of ["g", "l", "m", "d"]) look[k].convertLinearToSRGB();
  ground.getHexString = function () { return [this.r, this.g, this.b].map((x) => Math.round(clamp(x) * 255).toString(16).padStart(2, "0")).join(""); };
  function loop(now) {
    if (still.matches) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    state += (target - state) * (1 - Math.exp(-dt * 5));
    if (abs(target - state) < 0.0005) state = target;
    aim.multiplyScalar(Math.exp(-dt * 2.2));
    gust.lerp(aim, 1 - Math.exp(-dt * 6));
    draw(now / 1000);
    requestAnimationFrame(loop);
  }
  let px, py;
  addEventListener("pointermove", (e) => {
    if (px !== undefined) aim.set(clamp(aim.x + (e.clientX - px) / 260, -1, 1), clamp(aim.y - (e.clientY - py) / 260, -1, 1));
    px = e.clientX; py = e.clientY;
    pointer.set((px / innerWidth) * 2 - 1, 1 - (py / innerHeight) * 2);
  }, { passive: true });
  addEventListener("scroll", read, { passive: true });
  addEventListener("resize", resize);
  still.addEventListener("change", () => { read(); requestAnimationFrame(loop); });
  resize();
  state = target;
  draw(0);
  requestAnimationFrame(loop);
}
start(document.querySelector("#fils"));
document.documentElement.classList.add("vivant");
