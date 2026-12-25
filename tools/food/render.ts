/** Renders each modelled dish to a transparent picture. See render.py. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DISHES, makeDish } from '../../web/src/food3d.ts';

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setSize(960, 800);
renderer.setClearColor(0, 0);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.62;
const sun = new THREE.DirectionalLight('#fff1dc', 2.5);
sun.position.set(-3.5, 6.5, 3);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 6; sun.shadow.normalBias = 0.02; sun.shadow.bias = -0.0003;
Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 14 });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.ShadowMaterial({ opacity: 0.12 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
scene.add(sun, floor);
const camera = new THREE.PerspectiveCamera(22.5, 960 / 800, 0.1, 40);
camera.position.set(0, 6.1, 7.2); camera.lookAt(0, 0.42, 0);

(window as any).names = Object.keys(DISHES);
(window as any).render = (name: string) => {
  const dish = makeDish(name);
  scene.add(dish); renderer.render(scene, camera); scene.remove(dish);
  return renderer.domElement.toDataURL('image/png');
};
