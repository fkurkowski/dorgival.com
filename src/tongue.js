// His tongue: a curved wet slab resting on the lower lip, built in the sculpt's own coordinates.
import * as THREE from 'three';
import PATH from './tongue.json';

const HALF_WIDTH = 0.088;
const HALF_THICKNESS = 0.0125;
const RINGS = 72;
const SIDES = 72;

// The top of the tongue spans u 0..1 across and v 0..1 from root to tip.
function tongueTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  const base = ctx.createLinearGradient(0, 0, 0, 1024);
  for (const [stop, color] of [[0, '#4a1c20'], [0.35, '#94504f'], [0.65, '#a8625f'], [1, '#b56f6a']]) base.addColorStop(stop, color);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 1024, 1024);
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 26000; i++) {
    const r = 0.8 + random() * 2.4;
    ctx.fillStyle = random() < 0.5 ? `rgba(255, 205, 200, ${random() * 0.2})` : `rgba(110, 30, 40, ${random() * 0.2})`;
    ctx.beginPath();
    ctx.arc(random() * 1024, random() * 1024, r, 0, 7);
    ctx.fill();
  }
  const blot = (x, y, r, color) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(0.55, color);
    g.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  };
  // The two dark spots he really has.
  blot(560, 660, 62, 'rgba(74, 34, 36, 0.8)');
  blot(556, 790, 46, 'rgba(96, 48, 48, 0.7)');
  const groove = ctx.createLinearGradient(470, 0, 554, 0);
  groove.addColorStop(0, 'rgba(110, 36, 44, 0)');
  groove.addColorStop(0.5, 'rgba(110, 36, 44, 0.42)');
  groove.addColorStop(1, 'rgba(110, 36, 44, 0)');
  ctx.fillStyle = groove;
  ctx.fillRect(470, 0, 84, 900);
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.anisotropy = 8;
  return texture;
}

export function buildTongue(headOrigin) {
  const curve = new THREE.CatmullRomCurve3(PATH.map((p) => new THREE.Vector3(...p).sub(headOrigin)));
  const positions = [];
  const uvs = [];
  const index = [];
  const tangent = new THREE.Vector3();
  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS;
    const centre = curve.getPointAt(t);
    curve.getTangentAt(t, tangent);
    const up = new THREE.Vector3(0, tangent.z, -tangent.y);
    // The tip closes in a half circle, the root stays full width inside the mouth.
    const tip = Math.sqrt(Math.max(0, 1 - THREE.MathUtils.clamp((t - 0.7) / 0.3, 0, 1) ** 2.4));
    const width = HALF_WIDTH * (0.86 + 0.14 * Math.sin(t * Math.PI)) * tip;
    const thickness = HALF_THICKNESS * Math.min(1, 0.25 + tip) * Math.min(1, tip * 3);
    for (let j = 0; j <= SIDES; j++) {
      const a = (j / SIDES) * Math.PI * 2;
      const across = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.8;
      const x = across * width;
      let lift = Math.sin(a) * thickness + 0.013 * across * across * tip;
      if (Math.sin(a) > 0) lift -= 0.0065 * Math.exp(-((x / 0.011) ** 2)) * tip;
      // Slight waviness keeps the edges from looking machined.
      lift += 0.0022 * Math.sin(t * 17 + across * 3) * across * across;
      positions.push(centre.x + x, centre.y + up.y * lift, centre.z + up.z * lift);
      uvs.push(0.5 + across * 0.5, t);
      if (i < RINGS && j < SIDES) {
        const k = i * (SIDES + 1) + j;
        index.push(k, k + SIDES + 1, k + 1, k + 1, k + SIDES + 1, k + SIDES + 2);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const map = tongueTexture();
  const bumpMap = map.clone();
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshPhysicalMaterial({ map, bumpMap, bumpScale: 1.6, roughness: 0.62, clearcoat: 0.55, clearcoatRoughness: 0.3, envMapIntensity: 0.7, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  // Turning about the root moves the tip most.
  const pivot = new THREE.Group();
  const root = curve.getPointAt(0);
  pivot.position.copy(root);
  mesh.position.copy(root).negate();
  pivot.add(mesh);
  return pivot;
}
