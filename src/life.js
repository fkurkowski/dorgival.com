// Idle behaviour: breathing, blinking, looking around or at the viewer, ear flicks, weight shifts, lying down, dozing off and getting up.
import * as THREE from 'three';
import { placeBody } from './legs.js';

const LID_OPEN = -0.42;
const LID_CLOSED = 0.2;
// The lower lid is the same shell turned upside down; it rises a little to meet the upper one.
const LOWER_OPEN = Math.PI + 0.5;
const LOWER_CLOSED = Math.PI + 0.17;
const MAX_YAW = 0.5;
const MAX_PITCH = 0.2;

const SHUT_EYE_SINK = 0.004;
const CHIN_DOWN = 0.44;
const CHIN_LEVEL = 0.4;
const LIE_SECONDS = 2.6;
const RISE_SECONDS = 1.9;

const between = (min, max) => min + Math.random() * (max - min);
const clamp = THREE.MathUtils.clamp;

// Fires at random intervals; progress() runs 0 to 1 while an event plays and is 0 otherwise.
function occasional(minGap, maxGap, duration) {
  let next = between(minGap * 0.3, maxGap * 0.6);
  let started = -Infinity;
  return (time) => {
    if (time > next) {
      started = time;
      next = time + duration + between(minGap, maxGap);
    }
    const progress = (time - started) / duration;
    return progress < 1 ? progress : 0;
  };
}

function spring(stiffness, damping) {
  let value = 0;
  let velocity = 0;
  return (target, dt) => {
    velocity += ((target - value) * stiffness - velocity * damping) * dt;
    value += velocity * dt;
    return value;
  };
}

// Stands, lies down, falls asleep, wakes. call() is the viewer tapping him.
function routine(fixedPose) {
  let state = fixedPose === 'lie' || fixedPose === 'sleep' ? fixedPose : 'stand';
  let until = between(28, 50);
  let amount = state === 'stand' ? 0 : 1;
  let rising = false;
  let drowsy = state === 'sleep' ? 1 : 0;
  const go = (next, time, min, max) => { state = next; until = time + between(min, max); };
  return {
    advance(time, dt) {
      if (!fixedPose && time > until) {
        if (state === 'stand') go('lie', time, 16, 28);
        else if (state === 'lie') go('sleep', time, 45, 80);
        else if (state === 'sleep') go('wake', time, 3, 6);
        else go('stand', time, 35, 60);
      }
      const goal = state === 'stand' ? 0 : 1;
      if (amount !== goal) {
        rising = goal === 0;
        const step = dt / (rising ? RISE_SECONDS : LIE_SECONDS);
        amount = rising ? Math.max(0, amount - step) : Math.min(1, amount + step);
      }
      drowsy = THREE.MathUtils.damp(drowsy, state === 'sleep' ? 1 : 0, state === 'sleep' ? 0.35 : 3, dt);
      return { amount, rising, drowsy };
    },
    send(next, time) { go(next, time, 60, 90); },
    call(time) {
      if (fixedPose) return;
      if (state === 'sleep') go('wake', time, 4, 7);
      else if (state === 'lie' || state === 'wake') go('stand', time, 30, 50);
      else until = Math.max(until, time + 15);
    },
  };
}

export function bringToLife({ bones, eyes, tongue, breath }, camera, { pose } = {}) {
  const home = Object.fromEntries(Object.entries(bones).map(([name, bone]) => [name, bone.position.clone()]));
  const tongueRest = tongue.position.z;
  const blink = occasional(2.2, 6.5, 0.24);
  const flickRight = occasional(4, 13, 0.55);
  const flickLeft = occasional(6, 16, 0.5);
  const wag = occasional(9, 22, 2.2);
  const yawSpring = spring(16, 7.2);
  const pitchSpring = spring(16, 7.2);
  const tiltSpring = spring(12, 6);
  const swaySpring = spring(5, 4.2);

  const attention = { until: 0, watching: true, yaw: 0, pitch: 0, tilt: 0 };
  let sway = 0;
  let swayUntil = 4;
  const target = new THREE.Vector3();
  const gaze = new THREE.Vector3();

  const day = routine(pose);
  let now = 0;
  let lying = 0;
  let phase = 0;

  const update = (time, dt) => {
    now = time;
    const { amount, rising, drowsy } = day.advance(time, dt);
    // Asleep he breathes slower and deeper.
    phase += dt * (1.75 - 0.75 * drowsy);
    breath.value = (Math.sin(phase) + 0.25 * Math.sin(phase * 2 + 0.6)) * (1 + 0.7 * drowsy);

    if (time > attention.until) {
      attention.watching = Math.random() < 0.65;
      attention.until = time + (attention.watching ? between(4, 9) : between(1.6, 3.6));
      attention.yaw = between(-MAX_YAW, MAX_YAW);
      attention.pitch = between(-0.08, 0.16);
      attention.tilt = Math.random() < 0.3 ? between(-0.17, 0.17) : between(-0.03, 0.03);
    }
    if (time > swayUntil) {
      swayUntil = time + between(4, 10);
      sway = between(-1, 1);
    }

    target.copy(camera.position);
    bones.body.worldToLocal(target).sub(home.neck);
    const viewerYaw = Math.atan2(target.x, target.z);
    const viewerPitch = -Math.atan2(target.y - 0.2, Math.hypot(target.x, target.z));
    // Beyond what his neck can manage he gives up and faces forward again.
    const reachable = Math.abs(viewerYaw) < 1.9;
    const follow = attention.watching && reachable && drowsy < 0.5;
    const lively = 1 - 0.85 * Math.max(drowsy, amount * 0.45);
    const yaw = yawSpring((follow ? clamp(viewerYaw * 0.75, -MAX_YAW, MAX_YAW) : attention.yaw) * lively, dt);
    const pitch = pitchSpring(follow ? clamp(viewerPitch * 0.8, -MAX_PITCH, MAX_PITCH) : attention.pitch, dt);
    const tilt = tiltSpring(attention.tilt * lively, dt);

    const shift = swaySpring(sway, dt);
    lying = placeBody(bones, amount, rising, shift);
    // Awake on the floor he keeps his head up; asleep the chin goes down between the paws.
    const rest = lying * drowsy;
    const alert = lying * (1 - drowsy);
    bones.neck.rotation.set(pitch * 0.35 * lively + rest * CHIN_DOWN + alert * 0.12, yaw * 0.4, tilt * 0.3);
    // The tongue rides on his breath and slips back in as he dozes off.
    tongue.rotation.set(-breath.value * 0.022 - 0.03 * drowsy, Math.sin(time * 0.41) * 0.02, 0);
    tongue.position.z = tongueRest + breath.value * 0.0025 - 0.02 * drowsy;
    bones.head.rotation.set(pitch * 0.65 * lively + breath.value * 0.006 - rest * CHIN_LEVEL - alert * 0.1, yaw * 0.6, tilt * 0.7);

    const right = flickRight(time);
    const left = flickLeft(time);
    const flick = (p) => Math.sin(p * Math.PI * 5) * (1 - p);
    bones.earR.rotation.set(flick(right) * 0.1, 0, flick(right) * 0.24);
    bones.earL.rotation.set(flick(left) * 0.1, 0, flick(left) * -0.2);

    const w = wag(time);
    bones.tail.rotation.y = Math.sin(w * Math.PI * 12) * Math.sin(w * Math.PI) * 0.3;

    const closing = Math.max(Math.sin(blink(time) * Math.PI), THREE.MathUtils.smoothstep(drowsy, 0.15, 0.8) * 0.97);
    for (const { socket, ball, lid, lower } of eyes) {
      gaze.copy(camera.position);
      socket.worldToLocal(gaze);
      const lookX = follow ? clamp(Math.atan2(gaze.x, gaze.z), -0.35, 0.35) : attention.yaw * 0.25;
      const lookY = follow ? clamp(-Math.atan2(gaze.y, Math.hypot(gaze.x, gaze.z)), -0.18, 0.18) : 0;
      ball.rotation.set(
        THREE.MathUtils.damp(ball.rotation.x, lookY, 14, dt),
        THREE.MathUtils.damp(ball.rotation.y, lookX, 14, dt),
        0,
      );
      lid.rotation.x = THREE.MathUtils.lerp(LID_OPEN, LID_CLOSED, closing);
      lower.rotation.x = THREE.MathUtils.lerp(LOWER_OPEN, LOWER_CLOSED, closing);
      // A shut eye sinks a little, so the lid lies flush with the fur around it.
      ball.position.z = lid.position.z = lower.position.z = -SHUT_EYE_SINK * closing;
    }
  };

  return { update, call: () => day.call(now), send: (next) => day.send(next, now), get lying() { return lying; } };
}
