import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** Every dish in the catalogue, modelled in code. Used live on the first page and, rendered to pictures, everywhere else. */
type V3 = [number, number, number];
let rand = Math.random;
function seed(text: string) {
  let s = 7;
  for (const c of text) s = (s * 31 + c.charCodeAt(0)) % 2147483647;
  rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
const between = (a: number, b: number) => a + rand() * (b - a);

const mat = (color: string, roughness = 0.6, extra: THREE.MeshPhysicalMaterialParameters = {}) => new THREE.MeshPhysicalMaterial({ color, roughness, side: THREE.DoubleSide, ...extra });
const glossy = (color: string) => mat(color, 0.28, { clearcoat: 0.7, clearcoatRoughness: 0.25 });
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0]) => {
  const o = new THREE.Mesh(g, m);
  o.position.set(...at); o.rotation.set(...turn);
  o.castShadow = o.receiveShadow = true;
  return o;
};
const lathe = (pts: [number, number][], seg = 72) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
/** Push the surface in and out a little so food does not look machined. */
function rough(g: THREE.BufferGeometry, amount: number, scale = 3): THREE.BufferGeometry {
  const p = g.attributes.position!, o = rand() * 9;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + amount * (Math.sin(x * scale + o) * Math.cos(z * scale * 1.3 + o) + 0.6 * Math.sin((y + x) * scale * 2.1 + o));
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

const CERAMIC = '#fdfdfb';
const plate = (r = 1.5, color = CERAMIC) => mesh(lathe([[0, 0], [r * 0.6, 0], [r * 0.7, 0.03], [r * 0.97, 0.15], [r, 0.18], [r * 0.985, 0.2], [r * 0.7, 0.08], [r * 0.6, 0.05], [0, 0.05]]), glossy(color));
function bowl(r = 1, h = 0.72, color = CERAMIC, inside = color): THREE.Group {
  const g = new THREE.Group();
  const wall: [number, number][] = [], back: [number, number][] = [];
  for (let i = 0; i <= 16; i++) { const t = i / 16, x = r * (0.42 + 0.58 * Math.sin((t * Math.PI) / 2) ** 0.8); wall.push([x, 0.05 + t * (h - 0.05)]); back.unshift([x - 0.06, 0.1 + t * (h - 0.1)]); }
  g.add(mesh(lathe([[0, 0], [r * 0.4, 0], [r * 0.42, 0.05], ...wall]), glossy(color)), mesh(lathe([[r, h], [r - 0.03, h + 0.025], ...back, [0, 0.1]]), glossy(inside)));
  return g;
}
const steelBowl = (r = 0.5, h = 0.36) => {
  const g = bowl(r, h);
  g.traverse((o) => { if (o instanceof THREE.Mesh) o.material = mat('#d5dadb', 0.22, { metalness: 0.85 }); });
  return g;
};
const pool = (r: number, y: number, color: string, dome = 0.07) => mesh(rough(lathe([[0, dome], [r * 0.5, dome * 0.8], [r * 0.85, dome * 0.35], [r, 0]], 64), 0.012, 5), glossy(color), [0, y, 0]);

function swirl(r: number, y: number, color = '#fff6e6', turns = 1.6) {
  const pts = Array.from({ length: 50 }, (_, i) => { const t = i / 49, a = t * turns * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * r * (0.12 + t * 0.88), y, Math.sin(a) * r * (0.12 + t * 0.88)); });
  return mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.028, 8), glossy(color));
}
/** Points spread evenly over a shallow mound. */
function onMound(n: number, r: number, h: number, base: number): V3[] {
  return Array.from({ length: n }, (_, i) => { const d = r * Math.sqrt((i + 0.5) / n), a = i * 2.39996 + between(-0.25, 0.25); return [Math.cos(a) * d, base + h * (1 - (d / r) ** 2), Math.sin(a) * d]; });
}
function grains(r: number, h: number, base: number, colors: string[], n = 1100, size = 1): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(lathe([[0, h * 0.94], [r * 0.5, h * 0.7], [r * 0.85, h * 0.24], [r * 0.98, 0]]), mat(colors[0]!, 0.9), [0, base, 0]));
  const inst = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.024 * size, 0.115 * size, 3, 6), mat('#ffffff', 0.62), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
  onMound(n, r * 0.97, h, base).forEach(([x, y, z], i) => {
    q.setFromEuler(new THREE.Euler(Math.PI / 2 + between(-0.45, 0.45), between(0, 6.3), 0, 'YXZ'));
    inst.setMatrixAt(i, m.compose(new THREE.Vector3(x, y + between(-0.01, 0.05), z), q, new THREE.Vector3(1, between(0.8, 1.2), 1)));
    inst.setColorAt(i, c.set(colors[Math.floor(rand() ** 1.5 * colors.length)]!));
  });
  inst.castShadow = inst.receiveShadow = true;
  g.add(inst);
  return g;
}

const cube = (s: number, color: string, at: V3) => mesh(rough(new RoundedBoxGeometry(s, s * 0.72, s * 0.9, 3, s * 0.14), 0.02, 6), mat(color, 0.5, { clearcoat: 0.25 }), at, [between(-0.35, 0.35), between(0, 3), between(-0.35, 0.35)]);
const nugget = (s: number, color: string, at: V3) => mesh(rough(new THREE.IcosahedronGeometry(s, 4), 0.09, 6), mat(color, 0.42, { clearcoat: 0.45 }), at, [between(0, 3), between(0, 3), 0]);
const ball = (r: number, m: THREE.Material, at: V3) => mesh(new THREE.SphereGeometry(r, 40, 28), m, at);
function leaf(at: V3, s = 1, color = '#3f9142') {
  const g = new THREE.Group(), shape = new THREE.SphereGeometry(0.085 * s, 14, 10), m = mat(color, 0.55);
  for (const a of [-0.85, 0, 0.85]) { const o = mesh(shape, m, [Math.sin(a) * 0.09 * s, 0, Math.cos(a) * 0.09 * s], [0, a, 0]); o.scale.set(0.72, 0.16, 1.15); g.add(o); }
  g.position.set(...at); g.rotation.set(between(-0.3, 0.3), between(0, 6.3), between(-0.3, 0.3));
  return g;
}
const ring = (r: number, at: V3, color = '#b5487c') => mesh(new THREE.TorusGeometry(r, 0.026, 8, 40), mat(color, 0.4), at, [Math.PI / 2 + between(-0.25, 0.25), between(-0.2, 0.2), 0]);
function lemon(at: V3, turn = 0) {
  const g = new THREE.Group();
  const wedge = mesh(new THREE.SphereGeometry(0.24, 28, 16, 0, Math.PI), mat('#f3cf2b', 0.5));
  g.add(wedge, mesh(new THREE.CircleGeometry(0.225, 28), mat('#fbf0a8', 0.45), [0, 0, 0.002], [0, Math.PI, 0]));
  g.position.set(...at); g.rotation.set(-0.7, turn, 0.2); g.scale.set(1, 0.85, 0.85);
  return g;
}
function chilli(at: V3, turn: number, color = '#3c8d35') {
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.32, 0, 0), new THREE.Vector3(0, 0.03, 0.07), new THREE.Vector3(0.36, 0, -0.03)]);
  const g = new THREE.TubeGeometry(curve, 30, 0.055, 10), p = g.attributes.position!;
  for (let i = 0; i <= 30; i++) { const c = curve.getPointAt(i / 30), k = 1 - 0.85 * (i / 30) ** 2; for (let j = 0; j <= 10; j++) { const n = i * 11 + j; p.setXYZ(n, c.x + (p.getX(n) - c.x) * k, c.y + (p.getY(n) - c.y) * k, c.z + (p.getZ(n) - c.z) * k); } }
  g.computeVertexNormals();
  return mesh(g, glossy(color), at, [0, turn, 0]);
}
function eggHalf(at: V3, turn: V3) {
  const g = new THREE.Group();
  const white = mesh(new THREE.SphereGeometry(0.27, 32, 18, 0, 6.3, Math.PI / 2, Math.PI / 2), mat('#fffdf6', 0.35)); white.scale.set(0.85, 0.8, 1.12);
  const face = mesh(new THREE.CircleGeometry(0.27, 36), mat('#fffdf6', 0.4), [0, 0.001, 0], [-Math.PI / 2, 0, 0]); face.scale.set(0.85, 1.12, 1);
  const yolk = ball(0.13, mat('#f4a21c', 0.5), [0, 0, 0.02]); yolk.scale.y = 0.45;
  g.add(white, face, yolk); g.position.set(...at); g.rotation.set(...turn);
  return g;
}
function prawn(at: V3, turn: V3, s = 1) {
  const curve = new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => { const a = -0.4 + (i / 8) * 4; return new THREE.Vector3(Math.cos(a) * 0.23, 0, Math.sin(a) * 0.23); }));
  const g = new THREE.TubeGeometry(curve, 60, 0.12, 14), p = g.attributes.position!;
  for (let i = 0; i <= 60; i++) { const t = i / 60, c = curve.getPointAt(t), k = (1.05 - 0.72 * t) * (1 + 0.07 * Math.sin(t * 44)); for (let j = 0; j <= 14; j++) { const n = i * 15 + j; p.setXYZ(n, c.x + (p.getX(n) - c.x) * k, (p.getY(n) - c.y) * k, c.z + (p.getZ(n) - c.z) * k); } }
  g.computeVertexNormals();
  const o = new THREE.Group();
  o.add(mesh(g, glossy('#f58a5c')));
  const end = curve.getPointAt(1);
  for (const a of [-0.5, 0.5]) { const f = mesh(new THREE.SphereGeometry(0.1, 12, 8), glossy('#e85f38'), [end.x + 0.05, 0, end.z - 0.06], [0, a - 0.7, 0]); f.scale.set(0.5, 0.18, 1.2); o.add(f); }
  o.position.set(...at); o.rotation.set(...turn); o.scale.setScalar(s);
  return o;
}
function drumstick(at: V3, turn: V3, color: string, s = 1) {
  const g = new THREE.Group();
  g.add(mesh(rough(lathe([[0, -0.38], [0.2, -0.33], [0.29, -0.15], [0.26, 0.06], [0.14, 0.3], [0.09, 0.42], [0, 0.43]], 40), 0.03, 7), mat(color, 0.4, { clearcoat: 0.5 })));
  g.add(mesh(new THREE.CapsuleGeometry(0.05, 0.3, 4, 12), mat('#f7eddb', 0.5), [0, 0.52, 0]), ball(0.075, mat('#f7eddb', 0.5), [-0.045, 0.7, 0]), ball(0.075, mat('#f7eddb', 0.5), [0.045, 0.7, 0]));
  g.position.set(...at); g.rotation.set(...turn); g.scale.setScalar(s);
  return g;
}
/** Toasted patches for flatbreads and crepes, painted on a small canvas. */
function toasted(base: string, spot: string, n = 60) {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = base; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < n; i++) { const x = rand() * 512, y = rand() * 512, r = between(8, 46), f = g.createRadialGradient(x, y, 0, x, y, r); f.addColorStop(0, spot); f.addColorStop(1, `${spot}00`); g.globalAlpha = between(0.25, 0.8); g.fillStyle = f; g.fillRect(x - r, y - r, r * 2, r * 2); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.62, side: THREE.DoubleSide });
}
const flatbread = (r: number, at: V3, m: THREE.Material, tilt = 0.03) => {
  const g = new THREE.CylinderGeometry(r, r * 0.98, 0.07, 64, 2);
  const p = g.attributes.position!, o = rand() * 6;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x), k = 1 + 0.025 * Math.sin(a * 5 + o); p.setXYZ(i, x * k, p.getY(i) + 0.03 * Math.sin(x * 3 + o) * Math.cos(z * 3), z * k); }
  g.computeVertexNormals();
  return mesh(g, m, at, [between(-tilt, tilt), between(0, 6), between(-tilt, tilt)]);
};
function rolled(length: number, r: number, m: THREE.Material, at: V3, turn: V3) {
  const g = new THREE.CylinderGeometry(r, r * 0.9, length, 40, 24, true, 0, Math.PI * 2);
  const p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = 1 + 0.03 * Math.sin(y * 6) + 0.1 * Math.max(0, Math.abs(y) / (length / 2) - 0.8); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k * 0.82); }
  g.computeVertexNormals();
  return mesh(g, m, at, turn);
}
const bun = (at: V3, s = 1, top = '#d98f3e') => { const o = mesh(rough(lathe([[0, 0.42], [0.25, 0.4], [0.48, 0.28], [0.56, 0.1], [0.5, 0], [0, 0]], 48), 0.012, 4), mat(top, 0.38, { clearcoat: 0.35 }), at); o.scale.setScalar(s); return o; };
const puri = (at: V3, s = 1) => { const o = mesh(rough(new THREE.SphereGeometry(0.27, 28, 20), 0.03, 8), mat('#dda047', 0.45, { clearcoat: 0.2 }), at, [between(0, 3), between(0, 3), 0]); o.scale.setScalar(s); return o; };
const dip = (color: string, at: V3, r = 0.36) => { const g = bowl(r, r * 0.62); g.add(pool(r * 0.86, r * 0.46, color, 0.03)); g.position.set(...at); return g; };
const bananaLeaf = () => {
  const g = new THREE.Group();
  const blade = mesh(new THREE.CylinderGeometry(1, 1, 0.035, 72), mat('#4f9d4b', 0.45, { clearcoat: 0.3 }), [0, 0.02, 0]); blade.scale.set(1.78, 1, 1.12);
  g.add(blade, mesh(new THREE.CapsuleGeometry(0.025, 3.3, 4, 8), mat('#a5cf7f', 0.5), [0, 0.035, 0], [0, 0, Math.PI / 2]));
  return g;
};

function noodles(r: number, h: number, base: number, color: string, n = 46) {
  const g = new THREE.Group(), m = mat(color, 0.4, { clearcoat: 0.35 });
  g.add(mesh(lathe([[0, h * 0.8], [r * 0.6, h * 0.55], [r * 0.95, 0]]), mat(color, 0.9), [0, base, 0]));
  for (let i = 0; i < n; i++) {
    let a = rand() * 6.3, d = between(0.1, 0.8) * r;
    const pts: THREE.Vector3[] = [], dir = rand() > 0.5 ? 1 : -1;
    for (let j = 0; j < 8; j++) { pts.push(new THREE.Vector3(Math.cos(a) * d, base + h * (1 - (d / r) ** 2) + between(0, 0.09), Math.sin(a) * d)); a += dir * between(0.3, 0.7); d = Math.min(r * 0.92, Math.max(0.08, d + between(-0.24, 0.24))); }
    g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.034, 7), m));
  }
  return g;
}

type Build = (g: THREE.Group) => void;
const curry = (sauce: string, add: Build, dish = CERAMIC, inside = CERAMIC): Build => (g) => { const b = bowl(1.35, 0.86, dish, inside); b.add(pool(1.2, 0.6, sauce)); g.add(b); add(g); };
const scatter = (n: number, r: number, y: number, make: (at: V3) => THREE.Object3D): Build => (g) => { for (const at of onMound(n, r, 0.08, y)) g.add(make(at)); };
const biryani = (add: Build): Build => (g) => { const b = bowl(1.4, 0.8, '#b8703a', '#d99a62'); g.add(b); g.add(grains(1.26, 0.5, 0.62, ['#fff6df', '#fbe8b8', '#f2a93b', '#e98a2b'], 1300)); add(g); for (let i = 0; i < 4; i++) g.add(leaf([between(-0.6, 0.6), 1.17, between(-0.2, 0.7)], 1.15)); g.add(ring(0.17, [-0.75, 0.98, 0.42]), ring(0.13, [0.72, 1.0, 0.45])); };
const riceBowl = (colors: string[], add: Build): Build => (g) => { g.add(bowl(1.35, 0.84)); g.add(grains(1.2, 0.42, 0.66, colors)); add(g); };
const veggies = (y: number, r: number, colors: string[], n: number): Build => scatter(n, r, y, (at) => mesh(new RoundedBoxGeometry(0.13, 0.09, 0.13, 2, 0.03), mat(colors[Math.floor(rand() * colors.length)]!, 0.45), [at[0], at[1] + 0.03, at[2]], [rand(), rand() * 3, rand()]));
const many = (...steps: Build[]): Build => (g) => steps.forEach((s) => s(g));
const herbs = (n: number, r: number, y: number): Build => (g) => { for (let i = 0; i < n; i++) { const a = rand() * 6.3, d = Math.sqrt(rand()) * r; g.add(leaf([Math.cos(a) * d, y, Math.sin(a) * d], between(0.8, 1.15))); } };

const dosa = (filling: string): Build => (g) => {
  g.add(bananaLeaf());
  const crepe = toasted('#e9ac55', '#a8561d', 90);
  g.add(rolled(2.7, 0.36, crepe, [-0.05, 0.36, 0.28], [0, 0.12, Math.PI / 2]));
  for (const x of [-1.32, 1.24]) g.add(nugget(0.2, filling, [x, 0.33, 0.28 - x * 0.12]));
  g.add(dip('#fbf8ef', [-0.72, 0.03, -0.5]), dip('#d9542b', [0.05, 0.03, -0.55]), dip('#c98a2e', [0.82, 0.03, -0.6]));
};
const paneerCubes = (n: number, y: number, r = 0.85, color = '#fff3d9') => scatter(n, r, y, (at) => cube(0.36, color, at));
const meat = (n: number, y: number, color: string, s = 0.25, r = 0.8) => scatter(n, r, y, (at) => nugget(s, color, at));

export const DISHES: Record<string, Build> = {
  'Masala Dosa': dosa('#e7b83c'),
  'Mysore Masala Dosa': dosa('#c8452a'),
  'Idli Sambar': (g) => { g.add(plate(1.6)); for (const [x, z] of [[-0.68, 0.42], [0.02, 0.72], [-0.6, -0.42]] as const) g.add(mesh(rough(lathe([[0, 0.3], [0.25, 0.28], [0.45, 0.17], [0.52, 0.07], [0.44, 0], [0, 0]], 48), 0.012, 6), mat('#fffefa', 0.75), [x, 0.07, z])); const b = steelBowl(0.62, 0.5); b.add(pool(0.54, 0.38, '#cf7426', 0.03)); b.position.set(0.68, 0.06, -0.28); g.add(b, leaf([0.6, 0.5, -0.3], 0.9), leaf([-0.62, 0.4, 0.42], 0.7)); },
  'Medu Vada': (g) => { g.add(plate(1.6)); const m = mat('#c17a2c', 0.55, { clearcoat: 0.15 }); for (const [x, y, z, t] of [[-0.62, 0.25, 0.3, 0], [0.32, 0.25, 0.72, 0.05], [-0.12, 0.5, 0.3, 0.25]] as const) g.add(mesh(rough(new THREE.TorusGeometry(0.33, 0.19, 24, 48), 0.03, 9), m, [x, y, z], [Math.PI / 2 + t, 0, 0])); g.add(dip('#fbf8ef', [0.72, 0.07, -0.38], 0.46), dip('#cf7426', [-0.42, 0.07, -0.72], 0.4), leaf([0.7, 0.33, -0.36], 0.8)); },
  'Rava Upma': riceBowl(['#fbefcf', '#f5e2b4', '#efd595'], many(veggies(0.72, 0.95, ['#4d9b41', '#ee8b2d', '#c0392b'], 16), (g) => { for (let i = 0; i < 5; i++) { const c = mesh(new THREE.TorusGeometry(0.1, 0.055, 12, 24, 3.6), mat('#ecca8a', 0.5), [between(-0.6, 0.6), 1.05, between(-0.3, 0.6)], [1.4, 0, rand() * 6]); g.add(c); } }, herbs(3, 0.5, 1.12))),
  'Hyderabadi Chicken Biryani': biryani((g) => { g.add(drumstick([-0.42, 1.2, 0.12], [1.2, 0, -0.75], '#b9551f', 0.95), drumstick([0.45, 1.18, -0.12], [1.15, 0, 0.95], '#c4622a', 0.9)); }),
  'Mutton Biryani': biryani(meat(6, 1.02, '#7a3a1f', 0.26, 0.72)),
  'Egg Biryani': biryani((g) => { g.add(eggHalf([-0.5, 1.2, 0.2], [0.35, 0.3, 0.2]), eggHalf([0.38, 1.18, 0.42], [0.4, -0.3, -0.15]), eggHalf([0.15, 1.24, -0.4], [0.1, 0.8, 0])); }),
  'Paneer Biryani': biryani(paneerCubes(8, 1.02, 0.78, '#fbd9a0')),
  'Veg Dum Biryani': biryani(veggies(1.0, 0.95, ['#4d9b41', '#ee7d2d', '#4d9b41', '#f2d9a0'], 26)),
  'Butter Chicken': curry('#e8742c', many(meat(7, 0.64, '#d9622a'), (g) => { g.add(swirl(0.8, 0.78)); }, herbs(3, 0.4, 0.84))),
  'Paneer Butter Masala': curry('#ee7a2b', many(paneerCubes(7, 0.68), (g) => { g.add(swirl(0.95, 0.7)); }, herbs(3, 0.6, 0.86))),
  'Kadai Paneer': curry('#c4491f', many(paneerCubes(7, 0.68), veggies(0.68, 1, ['#3f9142', '#d63a2a', '#f0a02c'], 18), herbs(2, 0.5, 0.88)), '#40352f', '#5a4a40'),
  'Dal Makhani': curry('#6b3320', many((g) => { g.add(swirl(0.75, 0.68)); const m = mat('#4a2114', 0.5); for (const at of onMound(40, 1.05, 0.06, 0.62)) { const o = ball(0.055, m, at); o.scale.set(1.3, 0.8, 1); g.add(o); } g.add(cube(0.26, '#ffe37a', [0.02, 0.76, 0.02])); }, herbs(2, 0.7, 0.72)), '#b8703a', '#d99a62'),
  'Rogan Josh': curry('#a3281a', many(meat(7, 0.64, '#6e2a18', 0.28), herbs(4, 0.8, 0.86))),
  'Chettinad Chicken': curry('#8a4a1c', many((g) => { g.add(drumstick([-0.25, 0.82, 0.1], [1.25, 0, -0.7], '#7d3d17'), drumstick([0.42, 0.8, -0.12], [1.2, 0, 1], '#86441b', 0.9)); }, herbs(4, 0.9, 0.74), (g) => { g.add(chilli([0.1, 0.78, 0.72], 0.3, '#b3201c')); })),
  'Prawn Curry': curry('#ef9330', many((g) => { for (const [x, z, a] of [[-0.5, 0.2, 0.3], [0.38, 0.42, 2.2], [0.12, -0.42, 4.2], [-0.35, -0.55, 1], [0.72, -0.22, 3.2]] as const) g.add(prawn([x, 0.76, z], [between(-0.3, 0.1), a, 0.1], 1.12)); }, herbs(4, 0.8, 0.82))),
  'Crab Masala': curry('#c9501d', many((g) => {
    const shell = glossy('#e4572e');
    const body = ball(0.46, shell, [0, 0.86, 0]); body.scale.set(1.25, 0.5, 0.85); g.add(body);
    for (const s of [-1, 1]) {
      const claw = mesh(rough(new THREE.SphereGeometry(0.22, 24, 16), 0.03), shell, [s * 0.72, 0.95, 0.5], [0, s * 0.5, 0]); claw.scale.set(0.8, 0.6, 1.3); g.add(claw);
      for (let i = 0; i < 3; i++) g.add(mesh(new THREE.CapsuleGeometry(0.055, 0.42, 4, 10), shell, [s * (0.72 + i * 0.04), 0.84, 0.18 - i * 0.26], [0.2 - i * 0.25, 0, s * 1.25]));
      g.add(ball(0.05, mat('#20130e', 0.2), [s * 0.16, 1.04, 0.34]));
    }
  }, herbs(4, 0.95, 0.74))),
  'Chilli Paneer': curry('#8f2f16', many(paneerCubes(8, 0.68, 0.9, '#f3b56a'), veggies(0.68, 1, ['#3f9142', '#cf2f24'], 16), (g) => { g.add(chilli([0.5, 0.92, 0.5], 0.7)); }), '#2f3b45', '#44525e'),
  'Kung Pao Chicken': curry('#7d3012', many(meat(8, 0.66, '#b65a22', 0.22), (g) => { const m = mat('#eac07a', 0.5); for (const at of onMound(12, 0.95, 0.1, 0.78)) { const o = ball(0.075, m, at); o.scale.x = 1.35; g.add(o); } g.add(chilli([-0.4, 0.94, 0.5], 0.4, '#c0221c'), chilli([0.45, 0.94, -0.1], 1.9, '#c0221c')); }), '#2f3b45', '#44525e'),
  'Veg Manchurian': curry('#6a2b12', many(scatter(8, 0.85, 0.72, (at) => mesh(rough(new THREE.SphereGeometry(0.27, 26, 18), 0.05, 9), glossy('#8a3f1a'), at)), veggies(0.84, 0.9, ['#5aa84c'], 14)), '#2f3b45', '#44525e'),
  'Egg Fried Rice': riceBowl(['#fbf0d2', '#f3dfae', '#e6c582'], many(veggies(0.72, 1, ['#4d9b41', '#ee8b2d', '#f6d04d', '#f6d04d'], 30), (g) => { const w = mesh(rough(new THREE.SphereGeometry(0.46, 40, 18), 0.07, 5), mat('#fffdf5', 0.35), [0.02, 1.08, 0.12]); w.scale.y = 0.16; const y = ball(0.17, glossy('#f7a51e'), [0.05, 1.14, 0.14]); y.scale.y = 0.6; g.add(w, y); })),
  'Schezwan Fried Rice': riceBowl(['#e98b4b', '#d9632c', '#f2b27a'], many(veggies(0.74, 1, ['#4d9b41', '#c22a1f', '#ee8b2d'], 30), (g) => { g.add(chilli([0.1, 1.12, 0.3], 0.5, '#c0221c')); }, herbs(3, 0.6, 1.08))),
  'Jeera Rice': riceBowl(['#fffdf4', '#fbf3dd', '#fffdf4'], many((g) => { const m = mat('#7a4c22', 0.7); for (const at of onMound(46, 1.05, 0.42, 0.7)) { const o = mesh(new THREE.CapsuleGeometry(0.014, 0.08, 3, 6), m, at, [1.5, rand() * 6, 0]); g.add(o); } }, herbs(4, 0.5, 1.1))),
  'Lemon Rice': riceBowl(['#f9dc58', '#f4cb35', '#fbe889'], many((g) => { const m = mat('#c98644', 0.5); for (const at of onMound(16, 0.95, 0.42, 0.72)) { const o = ball(0.065, m, at); o.scale.x = 1.35; g.add(o); } g.add(lemon([0.42, 1.12, 0.42], 0.3), chilli([-0.42, 1.06, 0.36], 0.5, '#c0221c')); }, herbs(4, 0.7, 1.02))),
  'Millet Khichdi': curry('#eebf4d', many((g) => { g.add(grains(1.18, 0.16, 0.6, ['#f3cd68', '#eebb47', '#f8dd92'], 1000, 0.72)); }, veggies(0.72, 0.9, ['#4d9b41', '#ee8b2d'], 14), (g) => { const y = pool(0.26, 0.78, '#ffd861', 0.03); g.add(y); }, herbs(2, 0.5, 0.82))),
  'Veg Hakka Noodles': (g) => { g.add(bowl(1.35, 0.84, '#a81f2d', '#f6efe4'), noodles(1.2, 0.42, 0.62, '#efc273')); veggies(0.78, 0.95, ['#4d9b41', '#ee7d2d', '#c22a1f', '#4d9b41'], 26)(g); const w = mat('#2b1a12', 0.4); g.add(mesh(new THREE.CylinderGeometry(0.035, 0.02, 2.5, 12), w, [0.72, 1.12, -0.35], [0.1, 0.5, 1.35]), mesh(new THREE.CylinderGeometry(0.035, 0.02, 2.5, 12), w, [0.72, 1.14, -0.52], [0.1, 0.62, 1.35])); },
  'Aloo Paratha': (g) => { g.add(plate(1.65)); const m = toasted('#e8bd77', '#9a5a22', 70); for (let i = 0; i < 3; i++) g.add(flatbread(1.12, [-0.12 + i * 0.03, 0.12 + i * 0.09, 0.1], m)); g.add(cube(0.32, '#ffe27a', [-0.14, 0.42, 0.12]), dip('#fbf8ef', [1.02, 0.12, -0.72], 0.4)); g.add(leaf([0.3, 0.38, 0.5], 1)); },
  'Chole Bhature': (g) => { g.add(plate(1.7)); const m = toasted('#e9b45e', '#b87328', 40); for (const [x, y, z, s] of [[-0.55, 0.4, 0.32, 1], [-0.28, 0.62, -0.42, 0.92]] as const) { const o = mesh(rough(new THREE.SphereGeometry(0.72, 48, 30), 0.03, 4), m, [x, y, z]); o.scale.set(s, 0.48 * s, s); g.add(o); } const b = bowl(0.68, 0.48); b.add(pool(0.6, 0.34, '#8a451c', 0.04)); const c = mat('#d59a4b', 0.5); for (const at of onMound(20, 0.48, 0.06, 0.4)) b.add(ball(0.075, c, at)); b.position.set(0.85, 0.08, 0.18); g.add(b, leaf([0.85, 0.6, 0.18]), ring(0.16, [0.6, 0.16, 1.05])); },
  'Pav Bhaji': (g) => { g.add(plate(1.7)); const b = bowl(0.86, 0.46); b.add(pool(0.78, 0.33, '#c8431c', 0.1)); b.position.set(-0.52, 0.06, 0.12); g.add(b, cube(0.26, '#ffe27a', [-0.52, 0.56, 0.12]), bun([0.82, 0.12, 0.42], 1), bun([0.72, 0.12, -0.58], 1), lemon([0.12, 0.28, 1.12], -0.2), leaf([-0.85, 0.5, 0.3]), leaf([-0.25, 0.5, -0.15])); },
  'Vada Pav': (g) => { g.add(plate(1.5)); const lower = bun([0, 0.08, 0.05], 1.5); lower.scale.y = 0.55; g.add(lower); const v = mesh(rough(new THREE.SphereGeometry(0.62, 40, 28), 0.035, 9), mat('#d8932f', 0.55), [0, 0.66, 0.05]); v.scale.y = 0.62; g.add(v, bun([0, 0.88, 0.02], 1.46), dip('#4f9a3e', [1.02, 0.1, -0.55], 0.34), chilli([-0.88, 0.2, 0.75], 0.5), chilli([-0.72, 0.2, 0.92], 0.7)); const green = mesh(new THREE.TorusGeometry(0.6, 0.07, 10, 48), glossy('#57a043'), [0, 0.88, 0.04], [Math.PI / 2, 0, 0]); g.add(green); },
  Dabeli: (g) => { g.add(plate(1.5)); const lower = bun([0, 0.08, 0.05], 1.45); lower.scale.y = 0.55; g.add(lower); const f = mesh(rough(new THREE.CylinderGeometry(0.72, 0.7, 0.34, 40, 3), 0.05, 8), mat('#a8421f', 0.5), [0, 0.52, 0.05]); g.add(f); const p = mat('#c21f3a', 0.25), n = mat('#e0b06a', 0.5); for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.3; g.add(ball(0.065, i % 2 ? p : n, [Math.cos(a) * 0.72, between(0.46, 0.64), 0.05 + Math.sin(a) * 0.72])); } g.add(bun([0, 0.7, 0.03], 1.42), dip('#6a2a17', [1.02, 0.1, -0.55], 0.32)); },
  'Pani Puri': (g) => { g.add(plate(1.6)); for (const [x, y, z] of [[-0.75, 0.32, 0.1], [-0.3, 0.32, 0.55], [-0.28, 0.32, -0.32], [0.2, 0.32, 0.9], [-0.42, 0.7, 0.12], [-0.72, 0.32, 0.68]] as const) g.add(puri([x, y, z], 1.08)); const b = steelBowl(0.62, 0.6); b.add(pool(0.54, 0.46, '#5b9b32', 0.02)); b.position.set(0.72, 0.08, -0.12); g.add(b, leaf([0.72, 0.6, -0.1]), leaf([0.52, 0.59, 0.1], 0.8)); },
  'Bhel Puri': (g) => { g.add(bowl(1.35, 0.7, '#e08a1e', '#fff6e6'), grains(1.2, 0.5, 0.55, ['#fdf1d2', '#f6dfa6', '#e9b860'], 620, 1.7)); veggies(0.68, 1, ['#d8402c', '#4d9b41', '#b5487c', '#7a3516'], 34)(g); const sev = mat('#f3b52f', 0.5); for (let i = 0; i < 60; i++) { const at = onMound(60, 0.75, 0.42, 0.66)[i]!; g.add(mesh(new THREE.TorusGeometry(0.075, 0.013, 6, 14, 3), sev, [at[0], at[1] + 0.08, at[2]], [rand() * 6, rand() * 6, 0])); } herbs(5, 0.7, 1.12)(g); },
  'Sprouts Chaat': (g) => { g.add(bowl(1.35, 0.76)); const m = [mat('#a9b94c', 0.45), mat('#8aa63c', 0.45), mat('#c9a86a', 0.5)]; g.add(pool(1.18, 0.56, '#93a645', 0.38)); for (const at of onMound(170, 1.15, 0.42, 0.62)) { const o = ball(0.088, m[Math.floor(rand() * 3)]!, at); o.scale.x = 1.25; o.rotation.y = rand() * 6; g.add(o); } veggies(0.86, 0.9, ['#d8402c', '#b5487c', '#f7ecd6'], 24)(g); g.add(lemon([0.62, 0.98, 0.5], 0.3)); herbs(4, 0.6, 1.1)(g); },
  'Chicken Kathi Roll': (g) => { g.add(plate(1.65)); const m = toasted('#e9bd78', '#9a5a22', 80); for (const [z, y] of [[0.42, 0.42], [-0.42, 0.42]] as const) { g.add(rolled(2.1, 0.36, m, [0, y, z], [0, 0.25, Math.PI / 2])); for (let i = 0; i < 7; i++) g.add(nugget(between(0.08, 0.13), ['#b9551f', '#4d9b41', '#b5487c', '#b9551f'][i % 4]!, [1.06 + between(-0.05, 0.06), y + between(-0.16, 0.18), z - 0.27 + between(-0.2, 0.2)])); } g.add(dip('#4f9a3e', [-0.98, 0.1, 1.0], 0.3)); },
  'Quinoa Salad': (g) => { g.add(bowl(1.35, 0.78, '#7fae5a', '#f7f8ef')); const m = [mat('#6fae48', 0.5, { side: THREE.DoubleSide }), mat('#4e9440', 0.5, { side: THREE.DoubleSide })]; for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.3; const l = mesh(rough(new THREE.SphereGeometry(0.42, 20, 12), 0.12, 7), m[i % 2]!, [Math.cos(a) * 0.95, 0.72, Math.sin(a) * 0.95], [Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7]); l.scale.set(1, 0.14, 0.8); g.add(l); } g.add(grains(0.86, 0.34, 0.74, ['#f5e8c8', '#e9d29c', '#b98a55'], 900, 0.6)); for (let i = 0; i < 7; i++) { const a = i * 0.9; g.add(ball(0.13, glossy('#dc3b2b'), [Math.cos(a) * 0.78, 0.92, Math.sin(a) * 0.78])); } herbs(3, 0.4, 1.1)(g); },
  'Paneer Tikka Salad': (g) => { DISHES['Quinoa Salad']!(g); const keep = g.children.filter((o) => !(o instanceof THREE.Group && o.children.some((c) => c instanceof THREE.InstancedMesh))); g.clear(); g.add(...keep); g.add(pool(0.95, 0.68, '#5f9d44', 0.1)); for (const at of onMound(8, 0.68, 0.2, 0.84)) g.add(cube(0.38, '#ee9a3c', at)); g.add(ring(0.2, [0.35, 1.12, 0.5]), ring(0.16, [-0.45, 1.08, 0.35])); },
  'Grilled Chicken Bowl': (g) => { g.add(bowl(1.35, 0.78, '#2f3b45', '#44525e'), grains(1.18, 0.2, 0.62, ['#fffaf0', '#f5e8c8'], 900)); for (let i = 0; i < 5; i++) { const s = mesh(rough(new RoundedBoxGeometry(0.26, 0.2, 0.9, 3, 0.08), 0.02, 5), mat('#d08a45', 0.45, { clearcoat: 0.3 }), [-0.62 + i * 0.28, 0.96, 0.02], [0.05, 0.18, 0.28]); g.add(s); for (const z of [-0.2, 0.05, 0.3]) g.add(mesh(new RoundedBoxGeometry(0.2, 0.02, 0.05, 1, 0.01), mat('#5c2f12', 0.6), [-0.65 + i * 0.28, 1.07, z], [0.05, 0.18, 0.28])); } for (let i = 0; i < 5; i++) g.add(nugget(0.2, '#4b9139', [0.88 - Math.abs(i - 2) * 0.12, 0.84, -0.6 + i * 0.3])); for (let i = 0; i < 4; i++) g.add(ball(0.12, glossy('#dc3b2b'), [-0.5 + i * 0.27, 0.86, 0.85 - Math.abs(i - 1.5) * 0.08])); },
  'Fish Fry': (g) => { g.add(plate(1.7)); const m = toasted('#cf7a2d', '#7e3511', 80); for (const [x, z, a, y] of [[-0.3, 0.25, 0.3, 0.24], [0.12, -0.32, 0.18, 0.34]] as const) { const f = new THREE.Group(); const b = mesh(rough(new THREE.SphereGeometry(0.62, 44, 26), 0.035, 7), m); b.scale.set(1.45, 0.3, 0.68); const t = mesh(new THREE.ConeGeometry(0.36, 0.6, 24), m, [-1.0, 0, 0], [0, 0, -Math.PI / 2]); t.scale.z = 1; t.scale.x = 0.3; f.add(b, t); for (const k of [-0.25, 0.1, 0.45]) f.add(mesh(new RoundedBoxGeometry(0.05, 0.04, 0.5, 1, 0.02), mat('#6b2c0d', 0.6), [k, 0.18, 0], [0, 0.3, 0])); f.position.set(x, y, z); f.rotation.y = a; g.add(f); } g.add(lemon([0.98, 0.32, 0.72], 0.4), ring(0.2, [0.55, 0.2, 1.05]), ring(0.15, [0.25, 0.22, 1.1]), leaf([-0.3, 0.46, 0.25], 1.1), dip('#4f9a3e', [1.05, 0.12, -0.55], 0.32)); },
  'Gulab Jamun': (g) => { const b = bowl(1.3, 0.7); b.add(pool(1.14, 0.42, '#d98a35', 0.02)); g.add(b); const m = glossy('#7c3315'); for (const [x, y, z] of [[-0.42, 0.6, 0.35], [0.42, 0.6, 0.35], [0, 0.6, -0.42], [0, 1.02, 0.1]] as const) g.add(ball(0.42, m, [x, y, z])); const p = mat('#7fae3f', 0.7); for (let i = 0; i < 12; i++) g.add(mesh(new THREE.TetrahedronGeometry(0.05), p, [between(-0.18, 0.18), 1.44, between(-0.05, 0.28)], [rand() * 3, rand() * 3, 0])); },
  Rasmalai: (g) => { const b = bowl(1.35, 0.62); b.add(pool(1.2, 0.42, '#fbe39a', 0.02)); g.add(b); for (const [x, z] of [[-0.48, 0.3], [0.46, 0.34], [0, -0.46]] as const) g.add(mesh(rough(lathe([[0, 0.24], [0.3, 0.22], [0.44, 0.12], [0.44, 0.02], [0, 0]], 44), 0.02, 6), mat('#fff3c4', 0.5), [x, 0.42, z])); const p = mat('#7fae3f', 0.7), s = mat('#e2711d', 0.6); for (let i = 0; i < 26; i++) { const a = rand() * 6.3, d = Math.sqrt(rand()) * 0.95; g.add(mesh(i % 3 ? new THREE.TetrahedronGeometry(0.045) : new THREE.CapsuleGeometry(0.009, 0.12, 2, 5), i % 3 ? p : s, [Math.cos(a) * d, 0.68 - (d > 0.8 ? 0.2 : 0), Math.sin(a) * d], [1.5, rand() * 6, rand()])); } },
  'Fruit Custard': (g) => { const b = bowl(1.2, 0.9, '#f2b8c6', '#fff'); b.add(pool(1.06, 0.68, '#fbe08c', 0.08)); g.add(b); for (const at of onMound(20, 0.85, 0.12, 0.76)) { const k = Math.floor(rand() * 4); g.add(k === 0 ? ball(0.14, glossy('#6b2a63'), at) : k === 1 ? cube(0.24, '#fff4dc', at) : k === 2 ? cube(0.24, '#f7a52b', at) : ball(0.12, glossy('#cf2440'), at)); } g.add(leaf([0.05, 1.05, 0.1], 1.3)); },
  'Chocolate Brownie': (g) => { g.add(plate(1.5)); const m = mat('#4a2414', 0.65); g.add(mesh(rough(new RoundedBoxGeometry(1.15, 0.5, 1.05, 4, 0.06), 0.015, 9), m, [-0.15, 0.34, 0.1], [0, 0.3, 0]), mesh(rough(new RoundedBoxGeometry(1.05, 0.46, 0.95, 4, 0.06), 0.015, 9), m, [-0.1, 0.8, 0.06], [0, 0.55, 0])); g.add(mesh(rough(new THREE.SphereGeometry(0.42, 36, 26), 0.03, 8), mat('#fff6e3', 0.6), [-0.08, 1.3, 0.06])); const s = pool(0.36, 1.56, '#36180c', 0.12); s.position.x = -0.08; s.position.z = 0.06; g.add(s, ball(0.12, glossy('#c81e35'), [-0.08, 1.78, 0.06])); for (let i = 0; i < 5; i++) g.add(ball(0.04, mat('#4a2414', 0.7), [between(0.7, 1.1), 0.14, between(-0.4, 0.8)])); },
  'Peanut Chikki': (g) => { g.add(plate(1.5)); const m = glossy('#b8671f'), n = mat('#efcf95', 0.5); for (const [x, y, z, a] of [[-0.35, 0.18, 0.3, 0.2], [0.42, 0.2, -0.12, -0.35], [0.02, 0.42, 0.12, 0.6]] as const) { const t = new THREE.Group(); t.add(mesh(new RoundedBoxGeometry(1.0, 0.2, 0.82, 3, 0.05), m)); for (let i = 0; i < 24; i++) { const o = ball(0.075, n, [between(-0.42, 0.42), 0.08, between(-0.34, 0.34)]); o.scale.set(1.35, 0.75, 1); o.rotation.y = rand() * 6; t.add(o); } t.position.set(x, y, z); t.rotation.y = a; g.add(t); } },
  'Veg Thali': (g) => { g.add(mesh(lathe([[0, 0], [1.72, 0], [1.78, 0.04], [1.8, 0.2], [1.75, 0.2], [1.72, 0.06], [0, 0.05]]), mat('#cfd5d6', 0.25, { metalness: 0.85 }))); const fills: [string, number][] = [['#c8431c', -2.5], ['#eebf4d', -1.85], ['#fbf8ef', -1.2], ['#5f8f35', -0.55]]; for (const [c, a] of fills) { const b = steelBowl(0.42, 0.32); b.add(pool(0.36, 0.23, c, 0.04)); b.position.set(Math.cos(a) * 1.18, 0.06, Math.sin(a) * 1.18); g.add(b); } const r = grains(0.58, 0.36, 0.06, ['#fffdf4', '#fbf3dd'], 420); r.position.set(0.62, 0, 0.62); g.add(r); const m = toasted('#e8bd77', '#9a5a22', 60); for (let i = 0; i < 2; i++) g.add(flatbread(0.66, [-0.62, 0.1 + i * 0.08, 0.6], m)); g.add(ball(0.17, glossy('#7c3315'), [0.02, 0.2, 0.05]), leaf([0.62, 0.45, 0.62])); },
};

export function makeDish(name: string): THREE.Group {
  seed(name);
  const g = new THREE.Group();
  (DISHES[name] ?? DISHES['Veg Thali']!)(g);
  return g;
}
