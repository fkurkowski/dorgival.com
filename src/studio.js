// The room he stands in: a daylight studio for reflections, a seamless backdrop and contact shading on the floor.
import * as THREE from 'three';

const BACKDROP_CENTRE = '#a3988b';
const BACKDROP_EDGE = '#6f665c';
const GROUND_SIZE = 4;

function panel(color, strength, width, height, position) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.DoubleSide }),
  );
  mesh.position.set(...position);
  mesh.lookAt(0, 0, 0);
  return mesh;
}

export function studioEnvironment(renderer) {
  const room = new THREE.Scene();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(20, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 p; void main() { p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec3 p; void main() {
        float h = normalize(p).y;
        vec3 c = mix(vec3(.34, .29, .24), vec3(.62, .60, .57), smoothstep(-.5, .15, h));
        gl_FragColor = vec4(mix(c, vec3(.78, .82, .88), smoothstep(.15, 1., h)), 1.);
      }`,
    }),
  );
  room.add(
    dome,
    panel('#fff3e2', 9, 7, 7, [-8, 9, 9]),
    panel('#dfeaff', 3.5, 5, 9, [11, 6, -7]),
    panel('#fff8ee', 2.5, 8, 3, [2, 13, 1]),
  );
  return new THREE.PMREMGenerator(renderer).fromScene(room, 0.02).texture;
}

export function backdrop() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 512 });
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(256, 250, 30, 256, 256, 370);
  gradient.addColorStop(0, BACKDROP_CENTRE);
  gradient.addColorStop(1, BACKDROP_EDGE);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 512, 512);
  // One level of noise hides the banding a slow gradient shows on 8-bit screens.
  const image = context.getImageData(0, 0, 512, 512);
  for (let i = 0; i < image.data.length; i += 4) {
    const grain = Math.random() * 3 - 1.5;
    for (let k = 0; k < 3; k++) image.data[i + k] += grain;
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Baked occlusion where he meets the floor; the light's own shadow is drawn separately.
export async function contactShade() {
  const map = await new THREE.TextureLoader().loadAsync('/ground.webp');
  map.flipY = false;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, lying: { value: 0 } },
      transparent: true,
      depthWrite: false,
      vertexShader: 'varying vec2 at; void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D map; uniform float lying; varying vec2 at; void main() {
        vec2 uv = vec2(at.x, -at.y) / ${GROUND_SIZE.toFixed(1)} + .5;
        float open = texture2D(map, vec2(uv.x, 1. - uv.y)).r;
        // The baked map only knows him standing; lying down he covers one soft oval.
        float oval = length(at / vec2(.78, 1.25) - vec2(0., .08));
        open = mix(open, .25 + .75 * smoothstep(.45, 1.1, oval), lying);
        float edge = smoothstep(2., 1.3, length(at));
        gl_FragColor = vec4(.07, .045, .03, (1. - open) * .85 * edge);
      }`,
    }),
  );
  mesh.position.y = 0.002;
  return mesh;
}
