// The page: one dog, one light, one camera to move around him.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadDog } from './dog.js';
import { bringToLife } from './life.js';
import { backdrop, contactShade, studioEnvironment } from './studio.js';

const FLOOR_OFFSET = 0.79;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.VSMShadowMap;
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
scene.background = backdrop();
scene.environment = studioEnvironment(renderer);
scene.environmentIntensity = 0.6;

const key = new THREE.DirectionalLight('#fff1df', 2.5);
key.position.set(-2.4, 3.6, 2.8);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.radius = 14;
key.shadow.blurSamples = 20;
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.02;
Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2.2, bottom: -2, near: 1, far: 9 });
const rim = new THREE.DirectionalLight('#cfe0ff', 0.9);
rim.position.set(3, 2.2, -3);
scene.add(key, rim);
// The floor only draws shadow, so anything pressed below it has to be cut away.
renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.0005)];

// Only the shadow is drawn, so floor and backdrop are one seamless surface.
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(14, 64).rotateX(-Math.PI / 2),
  new THREE.ShadowMaterial({ color: '#1d150e', opacity: 0.42 }),
);
floor.receiveShadow = true;
scene.add(floor);

const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 40);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.8, 0.1);
controls.enableDamping = true;
controls.enablePan = false;
controls.minDistance = 1.5;
controls.maxDistance = 11;
controls.maxPolarAngle = Math.PI / 2 - 0.03;

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
const query = new URLSearchParams(location.search);
const start = query.get('az');
const azimuth = THREE.MathUtils.degToRad(start === null ? 18 : Number(start));
const distance = Number(query.get('d')) || Math.max(5.4, 4.5 / camera.aspect);
if (query.has('ty')) controls.target.set(0, Number(query.get('ty')), Number(query.get('tz') ?? 0.1));
camera.position.set(Math.sin(azimuth) * distance, Number(query.get('y')) || 1.35, controls.target.z + Math.cos(azimuth) * distance);

// Pixel-heavy phones get smaller textures and fewer fur layers.
const small = Math.min(screen.width, screen.height) < 700;
const dog = await loadDog({ small, layers: Number(query.get('layers')) || (small ? 8 : 14) });
dog.group.position.y = FLOOR_OFFSET;
const contact = await contactShade();
scene.add(dog.group, contact);

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const live = bringToLife(dog, camera, { pose: query.get('pose') });

// A tap on him, as opposed to a drag around him, gets his attention.
const pointer = new THREE.Vector2();
const pick = new THREE.Raycaster();
const reach = new THREE.Sphere(new THREE.Vector3(), 0.95);
const pressed = { x: 0, y: 0 };
addEventListener('pointerdown', (event) => Object.assign(pressed, { x: event.clientX, y: event.clientY }));
addEventListener('pointerup', (event) => {
  if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 8) return;
  pointer.set((event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2);
  pick.setFromCamera(pointer, camera);
  dog.bones.body.getWorldPosition(reach.center);
  if (pick.ray.intersectsSphere(reach)) live.call();
});

live.update(0, 0);
if (import.meta.env.DEV) window.dorgi = { live, dog, camera, THREE };
// Slower devices drop every other fur layer until frames keep up.
let slow = 0;
function keepSmooth(dt) {
  slow = slow * 0.97 + (dt > 1 / 28 ? 0.03 : 0);
  if (slow < 0.6 || !dog.thinFur()) return;
  slow = 0;
}
let elapsed = 0;
let last = performance.now();
renderer.setAnimationLoop((now) => {
  // A tab returning from the background must not advance the springs by one huge step.
  const dt = Math.min((now - last) / 1000, 1 / 20);
  last = now;
  elapsed += dt;
  controls.update();
  if (!still) live.update(elapsed, dt);
  contact.material.uniforms.lying.value = live.lying;
  renderer.render(scene, camera);
  keepSmooth(dt);
  if (!document.body.dataset.ready) document.body.dataset.ready = '1';
});
