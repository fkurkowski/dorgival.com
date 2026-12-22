// Lowers him from standing to flat on the floor. Paws are placed on the ground first and each leg is then turned to reach its paw.
import * as THREE from 'three';
import joints from './joints.json';

const DROP = 0.47;
const hipZ = (end) => (joints[`${end}R`][1][2] + joints[`${end}L`][1][2]) / 2;
const FRONT_Z = hipZ('fore');
const REAR_Z = hipZ('hind');

const ease = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.min(1, Math.max(0, t));

const legs = ['foreR', 'foreL', 'hindR', 'hindL'].map((name) => {
  const hip = new THREE.Vector3(...joints[name][1]);
  const ankle = new THREE.Vector3(...joints[`${name}Paw`][1]);
  const fore = name.startsWith('fore');
  const side = Math.sign(hip.x);
  const reach = ankle.clone().sub(hip);
  return {
    name, hip, ankle, fore, side, reach,
    length: reach.length(),
    // Where the paw slides to: front paws forward beside his cheeks, hind paws out to the side.
    slide: new THREE.Vector3(side * (fore ? 0.34 : 0.8), 0, fore ? 1 : 0.62).normalize(),
    turn: side * (fore ? 0.12 : 0.55),
  };
});

const bodyMatrix = new THREE.Matrix4();
const unbody = new THREE.Quaternion();
const swing = new THREE.Quaternion();
const half = new THREE.Quaternion();
const hipNow = new THREE.Vector3();
const paw = new THREE.Vector3();
const toPaw = new THREE.Vector3();
const from = new THREE.Vector3();

// amount: 0 standing, 1 lying. Going down his front leads and the rear follows; getting up the front leads again.
export function placeBody(bones, amount, rising, sway) {
  const lead = ease(clamp01(amount * 1.6));
  const follow = ease(clamp01(amount * 1.6 - 0.6));
  const front = rising ? follow : lead;
  const rear = rising ? lead : follow;
  const frontDrop = front * DROP;
  const rearDrop = rear * DROP;
  const slope = (rearDrop - frontDrop) / (FRONT_Z - REAR_Z);
  const { body } = bones;
  const calm = 1 - Math.max(front, rear);
  // The body bone hangs from a root on the floor, so its rest height is part of the offset.
  body.position.set(sway * 0.022 * calm, -joints.ground[1][1] - frontDrop - slope * FRONT_Z - Math.abs(sway) * 0.004 * calm, 0);
  body.rotation.set(-Math.atan(slope), 0, -sway * 0.018 * calm);
  body.updateMatrix();
  bodyMatrix.copy(body.matrix);
  bodyMatrix.elements[13] += joints.ground[1][1];
  unbody.copy(body.quaternion).invert();

  for (const leg of legs) {
    const folded = leg.fore ? front : rear;
    hipNow.copy(leg.hip).applyMatrix4(bodyMatrix);
    const height = hipNow.y - leg.ankle.y;
    const span = Math.sqrt(Math.max(0, leg.length ** 2 - height ** 2));
    paw.copy(leg.ankle);
    toPaw.copy(leg.slide).multiplyScalar(span).add(hipNow);
    const settle = ease(clamp01(folded * 1.15));
    paw.x += (toPaw.x - paw.x) * settle;
    paw.z += (toPaw.z - paw.z) * settle;

    from.copy(leg.reach).normalize();
    toPaw.copy(paw).sub(hipNow).normalize();
    swing.setFromUnitVectors(from, toPaw).premultiply(unbody);
    bones[leg.name].quaternion.copy(swing);
    bones[`${leg.name}Half`].quaternion.copy(half.identity().slerp(swing, 0.5));

    const foot = bones[`${leg.name}Paw`];
    foot.position.set(paw.x, paw.y - joints.ground[1][1], paw.z);
    foot.rotation.set(0, leg.turn * settle, 0);
  }
  return Math.min(front, rear);
}
