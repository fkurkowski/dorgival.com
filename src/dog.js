// Loads Dorgival and assembles skin, fur, eyes and eyelids on one skeleton.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import eyeSpecs from './eyes.json';
import joints from './joints.json';
import { buildTongue } from './tongue.js';
import nailSpecs from './nails.json';

const FUR_LENGTH = 0.015;
const HAIRS_PER_UV = 1150;

const BREATH_GLSL = `
  vec3 ribOffset = (position - vec3(0., .02, -.08)) / vec3(.8, .45, .5);
  transformed += normal * exp(-dot(ribOffset, ribOffset)) * breath * .014;`;

async function loadTexture(url, { srgb = false, anisotropy = 8 } = {}) {
  const texture = await new THREE.TextureLoader().loadAsync(url);
  texture.flipY = false;
  texture.anisotropy = anisotropy;
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function patch(material, uniforms, edit) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    edit(shader);
  };
  return material;
}

function skinMaterial(maps, breath) {
  const material = new THREE.MeshPhysicalMaterial({
    map: maps.coat,
    normalMap: maps.detail,
    aoMap: maps.ao, aoMapIntensity: 0.6,
    // Bare skin (nose, lips, tongue) is wet; everything under fur is matte.
    roughness: 1,
    // The baked detail is y-up while the texture is not flipped, so green points the other way.
    normalScale: new THREE.Vector2(0.9, -0.9),
  });
  return patch(material, { breath, furMap: { value: maps.fur } }, (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float breath;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>${BREATH_GLSL}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D furMap;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.34, .92, smoothstep(.05, .5, texture2D(furMap, vMapUv).r));');
  });
}

function furMaterial(maps, breath, height) {
  const material = new THREE.MeshStandardMaterial({ map: maps.coat, roughness: 0.85, aoMap: maps.ao, aoMapIntensity: 0.6, transparent: true, depthWrite: false });
  // Identical source per layer keeps one compiled program; only the height uniform differs.
  material.customProgramCacheKey = () => 'fur';
  return patch(material, { breath, furMap: { value: maps.fur }, height: { value: height } }, (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float breath, height;\nuniform sampler2D furMap;\nvarying float furLength;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>${BREATH_GLSL}
        vec2 furHere = texture2D(furMap, uv).rg;
        furLength = furHere.r;
        // Green limits the lean where a crease would swallow combed hairs.
        vec3 comb = mix(vec3(0., -.5, -1.), vec3(0., -1., -.1), smoothstep(-.1, -.4, position.y));
        comb = comb - normal * dot(comb, normal);
        transformed += (normal * .5 + comb * furHere.g * (.35 + height * 1.1)) * height * furLength * ${FUR_LENGTH};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float height;
        varying float furLength;
        float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        if (furLength < .06) discard;
        // Warping the lookup breaks up the rows a square grid would show.
        vec2 grid = vMapUv * ${HAIRS_PER_UV.toFixed(1)};
        grid += .55 * vec2(sin(grid.y * .73 + 2.1 * sin(grid.x * .19)), sin(grid.x * .81 + 1.7 * sin(grid.y * .23)));
        vec2 cell = floor(grid);
        float tall = .45 + .55 * hash(cell);
        vec2 centre = .5 + .55 * (vec2(hash(cell + 7.1), hash(cell + 3.7)) - .5);
        float reach = .62 * sqrt(max(0., 1. - height / tall));
        float d = length(fract(grid) - centre);
        float soft = fwidth(grid.x) + fwidth(grid.y) + .001;
        // Hairs narrower than a pixel fade to their average coverage instead of shimmering.
        float hair = 1. - smoothstep(reach - .5 * min(soft, .5), reach + .5 * min(soft, .5), d);
        diffuseColor.a = mix(hair, min(1., 3.1 * reach * reach), smoothstep(.35, 1., soft));
        if (diffuseColor.a < .04) discard;
        diffuseColor.rgb *= mix(.7, 1.04, height) * (.88 + .24 * hash(cell + 1.3));`);
  });
}

function eyeball(radius) {
  const geometry = new THREE.SphereGeometry(radius, 96, 96).rotateX(Math.PI / 2);
  const material = new THREE.MeshPhysicalMaterial({ roughness: 0.8, specularIntensity: 0.15, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.26 });
  patch(material, {}, (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 gaze;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ngaze = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 gaze;')
      .replace('#include <map_fragment>', `
        vec3 g = normalize(gaze);
        float a = degrees(acos(clamp(g.z, -1., 1.)));
        float spoke = atan(g.y, g.x);
        float fibre = .8 + .2 * sin(spoke * 47. + sin(spoke * 13.) * 2.);
        vec3 iris = mix(vec3(.040, .016, .008), vec3(.015, .0065, .004), smoothstep(18., 40., a)) * fibre;
        vec3 c = mix(vec3(.0015), iris, smoothstep(12., 22., a));
        c = mix(c, vec3(.004, .003, .003), smoothstep(34., 46., a));
        diffuseColor.rgb = mix(c, vec3(.13, .075, .06), smoothstep(43., 51., a));
        // The heavy upper lid shades the top of the eye.
        diffuseColor.rgb *= mix(1., .25, smoothstep(.0, .48, g.y));`);
  });
  return new THREE.Mesh(geometry, material);
}

// Short fur running down to a dark lash line, drawn once per lid; v is 0 at the lash line and 1 at the pole.
function lidTexture(skin, rim) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = skin;
  ctx.fillRect(0, 0, 512, 512);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 9000; i++) {
    const [x, y, length] = [random() * 512, random() * 512, 12 + random() * 22];
    ctx.strokeStyle = random() < 0.5 ? `rgba(255, 240, 222, ${random() * 0.22})` : `rgba(30, 16, 10, ${random() * 0.26})`;
    ctx.lineWidth = 0.6 + random();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (random() - 0.5) * 5, y + length);
    ctx.stroke();
  }
  const shade = ctx.createLinearGradient(0, 512, 0, 0);
  const dark = new THREE.Color(rim);
  const rgba = (alpha) => `rgba(${dark.clone().convertLinearToSRGB().toArray().map((c) => Math.round(c * 255)).join(',')},${alpha})`;
  for (const [stop, alpha] of [[0, 1], [0.07, 1], [0.15, 0.35], [0.3, 0], [0.5, 0], [0.8, 0.75], [1, 0.9]]) shade.addColorStop(stop, rgba(alpha));
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 512, 512);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// A hemisphere whose rim is the lash line; turning it about x opens and closes the eye.
function eyelid(radius, skin, rim) {
  const geometry = new THREE.SphereGeometry(radius * 1.023, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2);
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: lidTexture(skin, rim), roughness: 1, envMapIntensity: 0.7, side: THREE.DoubleSide }));
}

function addNails(bones) {
  const geometry = new THREE.SphereGeometry(1, 20, 14);
  const material = new THREE.MeshPhysicalMaterial({ color: '#a58c7a', roughness: 0.35, clearcoat: 0.4, clearcoatRoughness: 0.3 });
  for (const { foot, at, dir, size } of nailSpecs) {
    const nail = new THREE.Mesh(geometry, material);
    const [ax, ay, az] = joints[`${foot}Paw`][1];
    nail.position.set(at[0] - ax, at[1] - ay, at[2] - az);
    nail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(dir[0], -0.55, dir[2]).normalize());
    nail.scale.set(0.0115, 0.0125, 0.027).multiplyScalar(size);
    nail.castShadow = true;
    bones[`${foot}Paw`].add(nail);
  }
}

export async function loadDog({ small, layers }) {
  const size = small ? '-2k' : '';
  const [gltf, coat, detail, fur, ao] = await Promise.all([
    new GLTFLoader().loadAsync('/dorgi.glb'),
    loadTexture(`/coat${size}.webp`, { srgb: true }),
    loadTexture(`/detail${size}.webp`),
    loadTexture('/fur.png'),
    loadTexture('/ao.webp'),
  ]);
  const maps = { coat, detail, fur, ao };
  const breath = { value: 0 };
  const group = gltf.scene;

  let skin;
  group.traverse((node) => { if (node.isSkinnedMesh) skin = node; });
  skin.material = skinMaterial(maps, breath);
  skin.castShadow = skin.receiveShadow = true;
  skin.frustumCulled = false;

  const shells = [];
  for (let i = 1; i <= layers; i++) {
    const shell = new THREE.SkinnedMesh(skin.geometry, furMaterial(maps, breath, i / (layers + 1)));
    shell.bind(skin.skeleton, skin.bindMatrix);
    shell.receiveShadow = true;
    shell.frustumCulled = false;
    shell.renderOrder = i;
    skin.parent.add(shell);
    shells.push(shell);
  }

  const bones = Object.fromEntries(skin.skeleton.bones.map((bone) => [bone.name, bone]));
  const headOrigin = new THREE.Vector3(...joints.head[1]);
  const eyes = Object.entries(eyeSpecs).map(([side, { center, dir, radius }]) => {
    const socket = new THREE.Group();
    socket.position.fromArray(center).sub(headOrigin);
    socket.lookAt(socket.position.clone().add(new THREE.Vector3(...dir)));
    const ball = eyeball(radius);
    // His left eye sits in the brown patch, his right one in white fur.
    const lid = eyelid(radius, side === 'L' ? '#4a3222' : '#b39c8a', '#120b0a');
    const lower = eyelid(radius, side === 'L' ? '#35251b' : '#7d675b', '#1c1110');
    socket.add(ball, lid, lower);
    bones.head.add(socket);
    return { socket, ball, lid, lower };
  });

  addNails(bones);
  const tongue = buildTongue(headOrigin);
  bones.head.add(tongue);

  // Hides alternate layers; returns false once there is nothing left worth hiding.
  function thinFur() {
    const visible = shells.filter((shell) => shell.visible);
    if (visible.length < 6) return false;
    visible.forEach((shell, i) => { shell.visible = i % 2 === 0; });
    return true;
  }

  return { group, bones, eyes, tongue, breath, thinFur };
}
