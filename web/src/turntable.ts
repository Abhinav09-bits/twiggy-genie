import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { makeDish } from './food3d.ts';

export interface Turntable { show(index: number): void; dispose(): void }

/** A lazy Susan of dishes. It draws only while something is moving, so an idle page costs nothing. */
export function mountTurntable(canvas: HTMLCanvasElement, dishes: string[], opts: { still: boolean; onReady(): void }): Turntable {
  const small = matchMedia('(max-width: 900px)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2));
  renderer.setClearColor(0, 0);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04);
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.62;
  room.dispose(); pmrem.dispose();
  const sun = new THREE.DirectionalLight('#fff1dc', 2.4);
  sun.position.set(-5, 9, 5);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5; sun.shadow.normalBias = 0.03; sun.shadow.bias = -0.0003;
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 24 });
  scene.add(sun);

  const table = new THREE.Group();
  table.position.set(0, 0, -1.1);
  scene.add(table);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(4.35, 4.28, 0.2, 128), new THREE.MeshPhysicalMaterial({ color: '#dcebdf', roughness: 0.4, clearcoat: 0.3 }));
  disc.position.y = -0.1; disc.receiveShadow = true;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.07 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, -0.42, 0); floor.receiveShadow = true;
  disc.castShadow = true;
  table.add(disc); scene.add(floor);

  const RADIUS = 2.75, STEP = (Math.PI * 2) / dishes.length;
  const stands = dishes.map((name) => { const g = makeDish(name); table.add(g); return g; });

  const camera = new THREE.PerspectiveCamera(25, 1, 0.1, 60);
  const aim = { x: 0, y: 0 }, now = { x: 0, y: 0 };
  let turn = opts.still ? 0 : -1.7, goal = 0, last = 0, frame = 0, w = 0, h = 0, gone = false;

  const draw = () => {
    stands.forEach((g, i) => {
      const a = i * STEP - turn * STEP, front = (Math.cos(a) + 1) / 2;
      g.position.set(Math.sin(a) * RADIUS, 0, Math.cos(a) * RADIUS);
      g.scale.setScalar(0.66 + 0.6 * front ** 4);
      g.rotation.y = now.x * 0.35 * front;
    });
    const portrait = w <= 900;
    // Where the headline and text end, so the table can shrink to stay clear of them.
    const words = Math.min(88, Math.max(19, w * 0.055)) + 505;
    const back = portrait ? Math.max(15.5, 9.6 / Math.max(0.4, w / h)) : Math.max(17.6, Math.min(34, h / (0.4434 * (Math.max(90, w * 0.755 - words) / 4.4))));
    camera.position.set(now.x * 0.9, back * 0.56 - now.y * 0.5, back * 0.83);
    camera.lookAt(0, 0.35, -0.2);
    camera.setViewOffset(w, h, portrait ? 0 : -w * 0.255, portrait ? -h * 0.24 : 0, w, h);
    renderer.render(scene, camera);
  };
  const tick = (ms: number) => {
    frame = 0;
    const dt = last ? Math.min(0.05, (ms - last) / 1000) : 0.016;
    last = ms;
    turn += (goal - turn) * (1 - Math.exp(-3.6 * dt));
    now.x += (aim.x - now.x) * (1 - Math.exp(-5 * dt)); now.y += (aim.y - now.y) * (1 - Math.exp(-5 * dt));
    const resting = Math.abs(goal - turn) + Math.abs(aim.x - now.x) + Math.abs(aim.y - now.y) < 0.002;
    draw();
    if (resting) last = 0; else wake();
  };
  const wake = () => { if (!frame && !gone) frame = requestAnimationFrame(tick); };
  const resize = () => {
    w = canvas.clientWidth; h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    draw();
  };
  const move = (e: PointerEvent) => { if (e.pointerType !== 'touch') { aim.x = (e.clientX / innerWidth) * 2 - 1; aim.y = (e.clientY / innerHeight) * 2 - 1; wake(); } };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  if (!opts.still) addEventListener('pointermove', move, { passive: true });
  resize(); wake();
  opts.onReady();

  return {
    show(index) {
      // Turn whichever way is shorter.
      const n = dishes.length, near = Math.round(goal);
      const delta = ((((index - near) % n) + n + n / 2) % n) - n / 2;
      goal = near + delta;
      if (opts.still) { turn = goal; draw(); } else wake();
    },
    dispose() {
      gone = true;
      cancelAnimationFrame(frame);
      ro.disconnect();
      removeEventListener('pointermove', move);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        for (const x of [m.material ?? []].flat() as THREE.MeshStandardMaterial[]) { x.map?.dispose(); x.dispose(); }
      });
      environment.dispose();
      renderer.dispose();
    },
  };
}
