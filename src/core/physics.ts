import * as THREE from 'three';
import type { InputController } from './input';

export interface ColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Optional minimum height of obstacle (below this height character can walk under) */
  minY?: number;
  /** Optional top height of obstacle so flying carpet can pass above roof */
  maxY?: number;
  /** Optional step/ledge top height if player can stand/jump onto it */
  topY?: number;
}

export interface CircleCollider {
  x: number;
  z: number;
  radius: number;
  minY?: number;
  maxY?: number;
}

export interface PhysicsWorld {
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  colliders: ColliderBox[];
  circles?: CircleCollider[];
  getGroundY?: (x: number, z: number) => number;
  customClamp?: (pos: THREE.Vector3, radius: number) => void;
}

export interface SpeedTierConfig {
  walkSpeed?: number;
  jogSpeed?: number;
  sprintSpeed?: number;
  swimming?: boolean;
}

export interface CharacterBody {
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  coyoteTimer: number;
  radius: number;
  speed: number;
  turnRate: number;
  turnInputDelta: number;
  pivotTimer: number;
  pivotDir: number;
  stopTimer: number;
  landTimer: number;
  landImpact: number;
  stamina: number;
  staminaExhausted: boolean;
  staminaRestDelay: number;
  justPivoted: boolean;
  justLanded: boolean;
  justJumped: boolean;
  moveRefYaw: number;
  backwardLockActive: boolean;
}

const MAX_STEP_UP = 0.68;
const MAX_STEP_DOWN = 0.55;

export function createCharacterBody(radius = 0.48): CharacterBody {
  return {
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: true,
    coyoteTimer: 0,
    radius,
    speed: 0,
    turnRate: 0,
    turnInputDelta: 0,
    pivotTimer: 0,
    pivotDir: 1,
    stopTimer: 0,
    landTimer: 0,
    landImpact: 0,
    stamina: 1,
    staminaExhausted: false,
    staminaRestDelay: 0,
    justPivoted: false,
    justLanded: false,
    justJumped: false,
    moveRefYaw: 0,
    backwardLockActive: false
  };
}

/**
 * Resolves horizontal collisions against steep platform walls (step-height guard),
 * AABB building colliders, circular pillar/fountain/NPC colliders, custom cave vault bounds,
 * and world outer perimeters. Runs 2 passes to prevent corner squeeze-throughs.
 */
export function resolveHorizontalCollisions(
  pos: THREE.Vector3,
  radius: number,
  world: PhysicsWorld,
  checkStepUp = false,
  prevX?: number,
  prevZ?: number,
  currentY?: number
): void {
  // 1. Steep platform/terrace wall guard when grounded or stepping along cliffs
  if (checkStepUp && world.getGroundY && prevX !== undefined && prevZ !== undefined && currentY !== undefined) {
    const maxReachableY = currentY + MAX_STEP_UP;
    const candidateY = world.getGroundY(pos.x, pos.z);
    if (candidateY > maxReachableY) {
      const slideX = world.getGroundY(pos.x, prevZ) <= maxReachableY;
      const slideZ = world.getGroundY(prevX, pos.z) <= maxReachableY;
      if (slideX && !slideZ) {
        pos.z = prevZ;
      } else if (slideZ && !slideX) {
        pos.x = prevX;
      } else if (!slideX && !slideZ) {
        pos.x = prevX;
        pos.z = prevZ;
      } else {
        // Both axes individually okay, only diagonal hits cliff: keep whichever progressed further
        if (Math.abs(pos.x - prevX) >= Math.abs(pos.z - prevZ)) {
          pos.z = prevZ;
        } else {
          pos.x = prevX;
        }
      }
    }
  }

  // 2. Two-pass Circle vs AABB + Circle vs Circle resolution
  for (let pass = 0; pass < 2; pass++) {
    pos.x = THREE.MathUtils.clamp(pos.x, world.bounds.minX, world.bounds.maxX);
    pos.z = THREE.MathUtils.clamp(pos.z, world.bounds.minZ, world.bounds.maxZ);

    for (const box of world.colliders) {
      if (box.topY !== undefined) continue;
      if (box.maxY !== undefined && pos.y >= box.maxY) continue;
      if (box.minY !== undefined && pos.y + 1.6 <= box.minY) continue;

      const closestX = THREE.MathUtils.clamp(pos.x, box.minX, box.maxX);
      const closestZ = THREE.MathUtils.clamp(pos.z, box.minZ, box.maxZ);
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          pos.x += (dx / dist) * push;
          pos.z += (dz / dist) * push;
        } else {
          const penL = Math.abs(pos.x - box.minX);
          const penR = Math.abs(box.maxX - pos.x);
          const penT = Math.abs(pos.z - box.minZ);
          const penB = Math.abs(box.maxZ - pos.z);
          const m = Math.min(penL, penR, penT, penB);
          if (m === penL) pos.x = box.minX - radius;
          else if (m === penR) pos.x = box.maxX + radius;
          else if (m === penT) pos.z = box.minZ - radius;
          else pos.z = box.maxZ + radius;
        }
      }
    }

    if (world.circles) {
      for (const c of world.circles) {
        if (c.radius <= 0) continue;
        if (c.minY !== undefined && pos.y + 1.6 <= c.minY) continue;
        if (c.maxY !== undefined && pos.y >= c.maxY) continue;
        const dx = pos.x - c.x;
        const dz = pos.z - c.z;
        const minD = c.radius + radius;
        const dSq = dx * dx + dz * dz;
        if (dSq < minD * minD) {
          if (dSq > 1e-6) {
            const d = Math.sqrt(dSq);
            const push = minD - d;
            pos.x += (dx / d) * push;
            pos.z += (dz / d) * push;
          } else {
            pos.z = c.z + minD;
          }
        }
      }
    }

    world.customClamp?.(pos, radius);
    pos.x = THREE.MathUtils.clamp(pos.x, world.bounds.minX, world.bounds.maxX);
    pos.z = THREE.MathUtils.clamp(pos.z, world.bounds.minZ, world.bounds.maxZ);
  }
}

/**
 * Simulates Zelda-style character movement with Walk/Jog/Sprint tiers, stamina management,
 * 180-degree pivot skid-turns, curve turning angular velocity, deceleration stops,
 * gravity + jump (with coyote time), landing impact detection, and zero-clipping collision sliding.
 */
export function stepCharacterPhysics(
  player: THREE.Object3D,
  body: CharacterBody,
  input: InputController,
  world: PhysicsWorld,
  dt: number,
  speedConfig: number | SpeedTierConfig = {}
): number {
  const walkSpeed = typeof speedConfig === 'number' ? speedConfig * 0.46 : (speedConfig.walkSpeed ?? 2.4);
  const jogSpeed = typeof speedConfig === 'number' ? speedConfig : (speedConfig.jogSpeed ?? 5.4);
  const sprintSpeed = typeof speedConfig === 'number' ? speedConfig * 1.6 : (speedConfig.sprintSpeed ?? 8.8);
  const swimming = typeof speedConfig !== 'number' && Boolean(speedConfig.swimming);

  const prevYaw = player.rotation.y;
  const prevGrounded = body.grounded;
  const prevVy = body.vy;
  const prevSpeed = body.speed;
  const prevX = player.position.x;
  const prevZ = player.position.z;

  // Reset per-frame trigger flags & advance state timers
  body.justPivoted = false;
  body.justLanded = false;
  body.justJumped = false;
  body.pivotTimer = Math.max(0, body.pivotTimer - dt);
  body.stopTimer = Math.max(0, body.stopTimer - dt);
  body.landTimer = Math.max(0, body.landTimer - dt);

  const { mode, move, mag } = input.getDesiredSpeedMode();

  const sprinting = !swimming && mode === 'sprint' && !body.staminaExhausted;
  if (sprinting || (swimming && mag > 0.05)) {
    body.stamina = Math.max(0, body.stamina - dt * (swimming ? 0.065 : 0.16));
    body.staminaRestDelay = 2.8;
    if (body.stamina === 0) body.staminaExhausted = true;
  } else if (!swimming) {
    body.staminaRestDelay = Math.max(0, body.staminaRestDelay - dt);
    if (body.staminaRestDelay === 0) body.stamina = Math.min(1, body.stamina + dt * 0.085);
    if (body.stamina >= 0.28) body.staminaExhausted = false;
  }
  const effectiveMode = swimming ? (mag > 0.05 ? 'jog' : 'idle') : mode === 'sprint' && !sprinting ? 'jog' : mode;

  let targetSpeed = 0;
  if (effectiveMode === 'walk') {
    targetSpeed = walkSpeed * Math.max(0.55, Math.min(1, mag * 1.4));
  } else if (effectiveMode === 'jog') {
    targetSpeed = jogSpeed;
  } else if (effectiveMode === 'sprint') {
    targetSpeed = sprintSpeed;
  }
  if (swimming) targetSpeed *= Math.max(0.55, mag) * (body.staminaExhausted ? 0.65 : 1);

  let targetVx = 0;
  let targetVz = 0;
  let desiredDiff = 0;

  if (mag > 0.05) {
    body.backwardLockActive = false;
    body.moveRefYaw = input.yaw;
    const sinY = Math.sin(body.moveRefYaw);
    const cosY = Math.cos(body.moveRefYaw);
    const rawWx = move.x * cosY + move.z * sinY;
    const rawWz = -move.x * sinY + move.z * cosY;
    const wLen = Math.hypot(rawWx, rawWz) || 1;
    const dirX = rawWx / wLen;
    const dirZ = rawWz / wLen;

    targetVx = dirX * targetSpeed;
    targetVz = dirZ * targetSpeed;

    const targetRot = Math.atan2(dirX, dirZ);
    desiredDiff = Math.atan2(Math.sin(targetRot - player.rotation.y), Math.cos(targetRot - player.rotation.y));

    if (body.grounded && prevSpeed > 3.2 && Math.abs(desiredDiff) > 2.15 && body.pivotTimer <= 0) {
      body.pivotTimer = 0.28;
      body.pivotDir = desiredDiff >= 0 ? 1 : -1;
      body.stopTimer = 0;
      body.justPivoted = true;
    }

    const turnGain = body.pivotTimer > 0 ? 9.5 : prevSpeed > 6.2 ? 5.6 : prevSpeed > 3.0 ? 6.4 : 7.2;
    const maxTurnStep = (body.pivotTimer > 0 ? 11.0 : 6.8) * dt;
    const rawTurnStep = desiredDiff * Math.min(1, dt * turnGain);
    const clampedTurnStep = THREE.MathUtils.clamp(rawTurnStep, -maxTurnStep, maxTurnStep);
    player.rotation.y += clampedTurnStep;
    player.rotation.y = Math.atan2(Math.sin(player.rotation.y), Math.cos(player.rotation.y));
  } else {
    body.backwardLockActive = false;
    body.moveRefYaw = input.yaw;
    if (prevSpeed > 3.6 && body.grounded && body.stopTimer <= 0 && body.pivotTimer <= 0) {
      body.stopTimer = 0.22;
    }
  }

  body.turnInputDelta += ((mag > 0.05 ? desiredDiff : 0) - body.turnInputDelta) * Math.min(1, dt * 14);

  const deltaYaw = Math.atan2(Math.sin(player.rotation.y - prevYaw), Math.cos(player.rotation.y - prevYaw));
  const rawTurnRate = deltaYaw / Math.max(dt, 0.001);
  body.turnRate += (rawTurnRate - body.turnRate) * Math.min(1, dt * 14);

  if (!swimming && body.pivotTimer > 0) {
    const brake = Math.exp(-9.5 * dt);
    body.vx *= brake;
    body.vz *= brake;
  } else {
    const accel = swimming ? (mag > 0.05 ? 5.8 : 3.8) : mag > 0.05 ? (effectiveMode === 'sprint' ? 22.0 : 25.0) : 14.5;
    const blend = Math.min(1, accel * dt);
    body.vx += (targetVx - body.vx) * blend;
    body.vz += (targetVz - body.vz) * blend;
  }

  player.position.x += body.vx * dt;
  player.position.z += body.vz * dt;

  resolveHorizontalCollisions(player.position, body.radius, world, true, prevX, prevZ, player.position.y);

  if (swimming) {
    // Water physics supplies the float height after this horizontal step.
    input.consumeJump();
    body.vy = 0;
    body.grounded = false;
    body.coyoteTimer = 0;
  } else {
    // Compute walkable floor height including any elevated ledge topY.
    let floorY = world.getGroundY ? world.getGroundY(player.position.x, player.position.z) : 0;
    const r = body.radius;
    for (const box of world.colliders) {
      if (box.topY !== undefined && player.position.y >= box.topY - 0.18) {
        if (
          player.position.x >= box.minX - r * 0.5 &&
          player.position.x <= box.maxX + r * 0.5 &&
          player.position.z >= box.minZ - r * 0.5 &&
          player.position.z <= box.maxZ + r * 0.5
        ) {
          floorY = Math.max(floorY, box.topY);
        }
      }
    }

    // Gravity & jump with landing impact capture.
    if (body.grounded) {
      body.coyoteTimer = 0.1;
    } else {
      body.coyoteTimer = Math.max(0, body.coyoteTimer - dt);
    }

    if (input.consumeJump() && body.coyoteTimer > 0) {
      body.vy = 7.4;
      body.grounded = false;
      body.coyoteTimer = 0;
      body.justJumped = true;
      body.landTimer = 0;
    }

    body.vy -= 22.0 * dt;
    player.position.y += body.vy * dt;

    // Keep the player attached on stair descents within one step height.
    const onDownStep = prevGrounded && !body.justJumped && body.vy <= 0 &&
      player.position.y > floorY && player.position.y - floorY <= MAX_STEP_DOWN;
    if (onDownStep || player.position.y <= floorY) {
      player.position.y = floorY;
      if (!prevGrounded && prevVy < -3.0) {
        body.landTimer = 0.24;
        body.landImpact = Math.min(1, Math.abs(prevVy) / 11.5);
        body.justLanded = true;
      }
      body.vy = 0;
      body.grounded = true;
    } else {
      body.grounded = false;
    }
  }

  // Compute effective horizontal speed (zero out component blocked flat against wall)
  const actualDx = player.position.x - prevX;
  const actualDz = player.position.z - prevZ;
  const actualMoveSpeed = dt > 1e-5 ? Math.hypot(actualDx, actualDz) / dt : 0;
  body.speed = Math.min(Math.hypot(body.vx, body.vz), actualMoveSpeed + 0.35);
  return body.speed;
}
