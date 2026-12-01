import { COMBAT_SKILLS, COMBAT_SKILL_SLOTS, type CombatAttack, type CombatSkillSlot } from '../core/combatSkills';
import { createMagicWave, createMeleeWave, disposeCombatWave, updateCombatWave } from './CombatWaves';
import * as THREE from 'three';
import type { AladdinMotion } from '../core/aladdinMotion';
import { animateCharacter, type AnimState } from '../core/animator';
import { createAladdinMesh } from '../core/builders';
import { loadModelOrFallback, loadPropMeshRaw, type RigData } from '../core/modelLoader';
import { resolveHorizontalCollisions, type CharacterBody, type PhysicsWorld } from '../core/physics';
import type { CombatMode } from '../core/types';
import type { ProceduralAudio } from '../core/audio';
import type { SkyAndAtmosphere } from './SkyAndAtmosphere';

export type EnemyArchetype = 'bandit' | 'sentinel' | 'shadow_boss' | 'bandit_leader' | 'colossus_boss';
export type CombatFeedbackStage = 'none' | 'approach' | 'telegraph' | 'dodged' | 'hit' | 'escaped';

export interface BanditHudGuidance {
  title: string;
  description: string;
  badge: string;
  stage: CombatFeedbackStage;
}

export interface CombatCallbacks {
  getWorldGroundY: (x: number, z: number) => number;
  canEnemyWalkAt: (x: number, z: number) => boolean;
  physicsWorld: PhysicsWorld;
  audio: ProceduralAudio;
  skyAtmo: SkyAndAtmosphere;
  showSubtitle: (text: string, durationMs?: number) => void;
  grantReward: (gold: number, exp: number) => void;
  onPlayerHurtUI: () => void;
  onPlayerDefeated: (cause: 'combat' | 'drowning') => void;
  onEnemyDefeated: (archetype: EnemyArchetype) => void;
}

interface EnemyEntity {
  id: string;
  name: string;
  archetype: EnemyArchetype;
  group: THREE.Group;
  home: THREE.Vector3;
  hp: number;
  maxHp: number;
  damage: number;
  aggroRadius: number;
  leashRadius: number;
  attackRange: number;
  attackCooldown: number;
  windupDuration: number;
  windupTimer: number;
  attackAnimTimer: number;
  hurtFlashTimer: number;
  dead: boolean;
  respawnTimer: number;
  taunted: boolean;
  enabled: () => boolean;
  hpBarSprite: THREE.Sprite;
  hpCanvas: HTMLCanvasElement;
  hpCtx: CanvasRenderingContext2D;
  hpTex: THREE.CanvasTexture;
  telegraphRing: THREE.Mesh;
  vx: number;
  vz: number;
}

interface ActiveSlashVfx {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  expandRate: number;
  spinSpeed: number;
  baseScale?: number;
}

interface Projectile<T extends THREE.Object3D> {
  mesh: T;
  vel: THREE.Vector3;
  age: number;
  life: number;
  damage: number;
  radius: number;
}

type ActiveProjectile =
  | (Projectile<THREE.Mesh> & { fromPlayer: false; homing?: boolean; owner?: EnemyEntity })
  | (Projectile<THREE.Group> & { fromPlayer: true; attack: CombatAttack; hitEnemies: Set<EnemyEntity> });

interface MeleeSkillEffect {
  wave: THREE.Group;
  age: number;
  life: number;
  expanding: boolean;
}

interface EnemyBoltOptions {
  color?: number;
  speed?: number;
  damage?: number;
  radius?: number;
  orbScale?: number;
  life?: number;
  homing?: boolean;
}

interface BossSpawnSpec {
  id: string;
  name: string;
  archetype: EnemyArchetype;
  x: number;
  z: number;
  hp: number;
  damage: number;
  model: string;
  height: number;
  tint: number;
  emissive: number;
  weaponScale: number;
  aggroRadius: number;
  leashRadius: number;
  attackRange: number;
  windupDuration: number;
  attackCooldown: number;
  hpBarY: number;
  hpBarScale: [number, number];
}

const MODE_ORDER: CombatMode[] = ['scimitar', 'unarmed', 'magic'];

/** Boss roster shared by HUD, rewards and respawn rules. */
function isBossArchetype(archetype: EnemyArchetype): boolean {
  return archetype === 'shadow_boss' || archetype === 'bandit_leader' || archetype === 'colossus_boss';
}

function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) {
      for (const mat of material) mat.dispose();
    } else if (material) {
      material.dispose();
    }
  });
}

const COLOSSUS_MAX_SHIELD = 220;
const COLOSSUS_SHOCKWAVE_RADIUS = 7.2;
const COLOSSUS_SHOCKWAVE_CHARGE = 2.5;
const COLOSSUS_PHASE2_SCALE = 1.14;
const COLOSSUS_HP_BAR_Y = 4.15;
const COLOSSUS_HP_BAR_W = 2.3;
const COLOSSUS_HP_BAR_H = 0.55;


export function createScimitarMesh(): THREE.Group {
  const sword = new THREE.Group();
  const darkGripMat = new THREE.MeshStandardMaterial({
    color: 0x3b2316,
    metalness: 0.15,
    roughness: 0.72
  });
  const bronzeMat = new THREE.MeshStandardMaterial({
    color: 0xdca842,
    metalness: 0.84,
    roughness: 0.28
  });
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0xeaf4ff,
    metalness: 0.9,
    roughness: 0.16,
    emissive: 0x163854,
    emissiveIntensity: 0.2
  });

  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), bronzeMat);
  pommel.position.y = -0.04;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.02, 0.145, 10), darkGripMat);
  grip.position.y = 0.035;
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.024, 0.036), bronzeMat);
  guard.position.y = 0.115;

  const lowerBlade = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.30, 0.011), bladeMat);
  lowerBlade.position.set(0, 0.27, 0.008);
  lowerBlade.rotation.x = 0.06;
  const midBlade = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.24, 0.010), bladeMat);
  midBlade.position.set(0, 0.51, 0.048);
  midBlade.rotation.x = 0.28;
  const upperBlade = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.20, 0.009), bladeMat);
  upperBlade.position.set(0, 0.69, 0.125);
  upperBlade.rotation.x = 0.54;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.13, 4), bladeMat);
  tip.position.set(0, 0.81, 0.205);
  tip.rotation.x = 0.72;

  sword.add(pommel, grip, guard, lowerBlade, midBlade, upperBlade, tip);
  return sword;
}

function tintModelGroup(group: THREE.Group, bodyHex: number, emissiveHex: number, emissivePower: number): void {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData.keepOnSwap) return;
    if (mesh.material) {
      const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (src && 'color' in src) {
        const cloned = src.clone() as THREE.MeshStandardMaterial;
        cloned.color.lerp(new THREE.Color(bodyHex), 0.58);
        if ('emissive' in cloned) {
          cloned.emissive.setHex(emissiveHex);
          cloned.emissiveIntensity = emissivePower;
        }
        mesh.material = cloned;
      }
    }
  });
}

function createHpBillboard(label: string): {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.5, 0.37, 1);
  sprite.position.set(0, 2.15, 0);
  drawHpBillboard(ctx, tex, label, 1, 1, false);
  return { sprite, canvas, ctx, tex };
}

function drawHpBillboard(
  ctx: CanvasRenderingContext2D,
  tex: THREE.CanvasTexture,
  label: string,
  hp: number,
  maxHp: number,
  windup: boolean
): void {
  ctx.clearRect(0, 0, 256, 64);
  ctx.fillStyle = 'rgba(8, 12, 28, 0.84)';
  ctx.strokeStyle = windup ? '#ff5959' : 'rgba(255, 212, 128, 0.72)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(12, 6, 232, 48, 12);
  ctx.fill();
  ctx.stroke();

  ctx.font = 'bold 20px "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = windup ? '#ff9d9d' : '#fff3d2';
  ctx.fillText(windup ? `${label} ⚠` : label, 128, 28);

  const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.beginPath();
  ctx.roundRect(28, 36, 200, 10, 5);
  ctx.fill();
  ctx.fillStyle = ratio > 0.45 ? '#e84a5f' : ratio > 0.2 ? '#ff8b3d' : '#ff2e4c';
  if (ratio > 0) {
    ctx.beginPath();
    ctx.roundRect(28, 36, 200 * ratio, 10, 5);
    ctx.fill();
  }
  tex.needsUpdate = true;
}

export class CombatSystem {
  public playerHp = 100;
  public readonly playerMaxHp = 100;
  public mode: CombatMode = 'scimitar';
  public comboStep = 0;
  public attackTimer = 0;
  public attackDuration = 0.36;
  public hurtTimer = 0;

  private invulnTimer = 0;
  private outOfCombatTimer = 0;
  private comboWindowTimer = 0;
  private attackHitApplied = false;
  private attackVfxTriggered = false;
  private currentSwingState: AnimState | null = null;
  private currentAttack: CombatAttack = 'normal';
  private readonly skillCooldowns: Record<CombatMode, Record<CombatSkillSlot, number>> = {
    scimitar: { quick: 0, heavy: 0 },
    unarmed: { quick: 0, heavy: 0 },
    magic: { quick: 0, heavy: 0 }
  };
  private skillEffects: MeleeSkillEffect[] = [];
  private projectilePrevious = new THREE.Vector3();
  private enemies: EnemyEntity[] = [];
  private vfxList: ActiveSlashVfx[] = [];
  private projectiles: ActiveProjectile[] = [];
  private scimitarMesh: THREE.Group;
  private magicFocus: THREE.Group;
  private scimitarAttached = false;
  private shadowBossActiveFn: () => boolean = () => true;
  private firstBanditDone = false;
  private banditApproachShown = false;
  private firstTelegraphShown = false;
  private firstDodgeShown = false;
  private firstHitShown = false;
  private inDangerLastFrame = false;
  private inActiveFight = false;
  private justDefeatedPlayer = false;
  private nearestBanditDist = 999;
  private activeFeedbackStage: CombatFeedbackStage = 'none';
  private feedbackTimer = 0;

  // --- Boss encounters (one instance at a time, owned by OpenWorld) ---
  private banditLeader: EnemyEntity | null = null;
  private colossusBoss: EnemyEntity | null = null;
  private colossusPhase: 0 | 1 | 2 = 0;
  private colossusShieldHp = 0;
  private colossusShield: THREE.Group | null = null;
  private colossusShieldFeedbackTimer = 0;
  private colossusShockwaveCharge = 0;
  private colossusShockwaveRing: THREE.Group | null = null;
  private colossusStaggerHits = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly aladdin: THREE.Group,
    private readonly body: CharacterBody,
    private readonly cb: CombatCallbacks
  ) {
    this.scimitarMesh = createScimitarMesh();
    this.magicFocus = new THREE.Group();
    const focus = new THREE.Mesh(
      new THREE.SphereGeometry(0.062, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xdbffff, transparent: true, opacity: 0.88 })
    );
    const orbit = new THREE.Mesh(
      new THREE.TorusGeometry(0.10, 0.010, 5, 22),
      new THREE.MeshBasicMaterial({ color: 0x65ebf7, transparent: true, opacity: 0.82 })
    );
    orbit.rotation.set(0.6, 0.4, 0);
    this.magicFocus.add(focus, orbit);
    this.attachHandGear();
    this.syncHandGearVisibility();
    void loadPropMeshRaw('scimitar').then((loaded) => {
      if (!loaded) return;
      this.scimitarMesh.clear();
      for (const ch of [...loaded.children]) {
        this.scimitarMesh.add(ch);
      }
      this.scimitarMesh.userData.isTripoScimitar = true;
      if (this.scimitarAttached && this.aladdin.userData.heroMotion) this.alignScimitarGrip(true);
    });
  }

  private attachHandGear(): void {
    const rig = this.aladdin.userData.rig as RigData | undefined;
    const rHand = rig?.bones['R_Hand'];
    if (rHand) {
      if (this.aladdin.userData.heroMotion) this.alignScimitarGrip(Boolean(this.scimitarMesh.userData.isTripoScimitar));
      else {
        this.scimitarMesh.position.set(0.012, 0.055, 0.022);
        this.scimitarMesh.rotation.set(Math.PI * 0.34, 0, -0.18);
      }
      rHand.add(this.scimitarMesh);
      this.magicFocus.position.set(0, 0.08, 0.02);
      rHand.add(this.magicFocus);
      this.scimitarAttached = true;
    } else if (!this.scimitarAttached) {
      this.scimitarMesh.position.set(0.32, 0.95, 0.25);
      this.scimitarMesh.rotation.set(Math.PI * 0.35, 0, 0);
      this.aladdin.add(this.scimitarMesh);
      this.magicFocus.position.set(0.32, 1.0, 0.22);
      this.aladdin.add(this.magicFocus);
    }
  }

  private alignScimitarGrip(isTripo: boolean): void {
    const blade = this.scimitarMesh;
    const scale = 0.58;
    blade.scale.setScalar(scale);
    blade.rotation.set(Math.PI * 0.43, 0, -0.12);
    // Position the handle midpoint in the palm, after scaling and rotating the model.
    const handle = new THREE.Vector3(0, isTripo ? 0.087 : 0.035, 0).multiplyScalar(scale);
    blade.position.set(0.024, 0.065, 0.008).sub(handle.applyQuaternion(blade.quaternion));
  }

  public syncHandGearVisibility(): void {
    if (!this.scimitarAttached && (this.aladdin.userData.rig as RigData | undefined)?.bones['R_Hand']) {
      this.scimitarMesh.parent?.remove(this.scimitarMesh);
      this.magicFocus.parent?.remove(this.magicFocus);
      this.attachHandGear();
    }
    const outOfWater = !this.aladdin.userData.swimming;
    const showAttackGear = outOfWater && (this.attackTimer > 0 || this.comboWindowTimer > 0);
    this.scimitarMesh.visible = this.mode === 'scimitar' && showAttackGear;
    this.magicFocus.visible = outOfWater && this.mode === 'magic' && this.attackTimer > 0 && !this.attackVfxTriggered;
    const motion = this.aladdin.userData.heroMotion as AladdinMotion | undefined;
    motion?.setGripping(this.scimitarAttached && this.scimitarMesh.visible);
  }

  public setShadowBossEnabledCheck(fn: () => boolean): void {
    this.shadowBossActiveFn = fn;
  }

  public setFirstBanditDone(done: boolean): void {
    this.firstBanditDone = done;
    if (done) {
      this.banditApproachShown = true;
      this.firstTelegraphShown = true;
      this.firstDodgeShown = true;
      this.firstHitShown = true;
    }
  }

  public getBanditHudGuidance(): BanditHudGuidance | null {
    if (this.activeFeedbackStage === 'escaped' && this.feedbackTimer > 0) {
      return {
        stage: 'escaped',
        badge: '✦ 脱离危险',
        title: '✧ 已脱离沙盗警戒',
        description: '离开敌方警戒范围即可安全喘息，体力将缓慢恢复。'
      };
    }
    if (this.firstBanditDone) return null;
    if (!this.inActiveFight && this.nearestBanditDist > 14.5 && this.feedbackTimer <= 0) return null;

    if (this.activeFeedbackStage === 'telegraph' && this.feedbackTimer > 0) {
      return {
        stage: 'telegraph',
        badge: '⚠ 红圈预警',
        title: '⚔ 沙盗遭遇 · 侧移避刀',
        description: '红圈亮起！快向侧面移动避开斩击，落刀后再按攻击反击！'
      };
    }
    if (this.activeFeedbackStage === 'dodged' && this.feedbackTimer > 0) {
      return {
        stage: 'dodged',
        badge: '✦ 侧移成功',
        title: '⚔ 沙盗遭遇 · 趁隙反击',
        description: '躲开落刀了！趁沙盗收招破绽点击右下角攻击键反击！'
      };
    }
    if (this.activeFeedbackStage === 'hit' && this.feedbackTimer > 0) {
      return {
        stage: 'hit',
        badge: '✦ 攻击命中',
        title: '⚔ 沙盗遭遇 · 乘胜连击',
        description: '攻击命中！可继续连招压制，红圈再亮时记得侧移躲避。'
      };
    }
    return {
      stage: 'approach',
      badge: '⚔ 首战引导',
      title: '⚔ 绿洲遭遇 · 沙盗巡逻',
      description: '红圈亮起时侧移躲刀，落刀后反击（可随时跑开脱离战斗）。'
    };
  }

  public getCombatDebugState() {
    return {
      inActiveFight: this.inActiveFight,
      feedbackStage: this.activeFeedbackStage,
      feedbackTimer: Number(this.feedbackTimer.toFixed(2)),
      firstBanditDone: this.firstBanditDone,
      banditApproachShown: this.banditApproachShown,
      firstTelegraphShown: this.firstTelegraphShown,
      firstDodgeShown: this.firstDodgeShown,
      firstHitShown: this.firstHitShown,
      nearestBanditDist: Number(this.nearestBanditDist.toFixed(2)),
      scimitarSource: this.scimitarMesh.userData.isTripoScimitar ? 'tripo_glb' : 'procedural_fallback',
      banditLeaderAlive: this.getBanditLeaderAlive(),
      banditLeader: this.banditLeader && !this.banditLeader.dead
        ? {
            hp: this.banditLeader.hp,
            maxHp: this.banditLeader.maxHp,
            x: Number(this.banditLeader.group.position.x.toFixed(2)),
            z: Number(this.banditLeader.group.position.z.toFixed(2))
          }
        : null,
      colossusPhase: this.getColossusPhase(),
      colossusShieldHp: this.colossusShieldHp,
      colossusShockwaveCharge: Number(this.colossusShockwaveCharge.toFixed(2)),
      colossus: this.colossusBoss && !this.colossusBoss.dead
        ? {
            phase: this.colossusPhase,
            hp: this.colossusBoss.hp,
            maxHp: this.colossusBoss.maxHp,
            shieldHp: this.colossusShieldHp,
            shieldMaxHp: COLOSSUS_MAX_SHIELD,
            x: Number(this.colossusBoss.group.position.x.toFixed(2)),
            z: Number(this.colossusBoss.group.position.z.toFixed(2))
          }
        : null
    };
  }

  public cycleMode(explicitIdx?: number): CombatMode {
    const nextIdx =
      typeof explicitIdx === 'number'
        ? Math.max(0, Math.min(MODE_ORDER.length - 1, explicitIdx))
        : (MODE_ORDER.indexOf(this.mode) + 1) % MODE_ORDER.length;
    this.mode = MODE_ORDER[nextIdx];
    this.comboStep = 0;
    this.comboWindowTimer = 0;
    this.attackTimer = 0;
    this.attackHitApplied = false;
    this.attackVfxTriggered = false;
    this.currentSwingState = null;
    this.syncHandGearVisibility();
    this.cb.audio.playChime(1.6 + nextIdx * 0.4);
    return this.mode;
  }

  public spawnInitialEnemies(): void {
    const specs: Array<{
      id: string;
      name: string;
      archetype: EnemyArchetype;
      x: number;
      z: number;
      hp: number;
      damage: number;
      model: string;
      height: number;
      tint: number;
      emissive: number;
      isBoss?: boolean;
    }> = [
      { id: 'bandit_1', name: '沙盗掠夺者', archetype: 'bandit', x: 36, z: 9, hp: 85, damage: 11, model: 'npc_guard', height: 1.78, tint: 0x992638, emissive: 0x3b0810 },
      { id: 'bandit_2', name: '沙盗精锐', archetype: 'bandit', x: 45, z: 11, hp: 90, damage: 12, model: 'npc_guard', height: 1.80, tint: 0xa83226, emissive: 0x3d0d08 },
      { id: 'bandit_3', name: '绿洲伏击盗', archetype: 'bandit', x: 40, z: 4, hp: 85, damage: 11, model: 'npc_guard', height: 1.76, tint: 0x8c2440, emissive: 0x350814 },
      { id: 'sentinel_1', name: '黑曜石守卫', archetype: 'sentinel', x: 41, z: -7, hp: 135, damage: 15, model: 'npc_guard', height: 1.96, tint: 0x26294a, emissive: 0x16386b },
      { id: 'sentinel_2', name: '黑曜石重卫', archetype: 'sentinel', x: 41, z: -25, hp: 135, damage: 15, model: 'npc_guard', height: 1.96, tint: 0x26294a, emissive: 0x16386b },
      { id: 'shadow_boss', name: '魔导师暗影', archetype: 'shadow_boss', x: 0, z: -61, hp: 240, damage: 18, model: 'magician', height: 2.02, tint: 0x3b124d, emissive: 0x5c148c, isBoss: true }
    ];

    for (const sp of specs) {
      const gy = this.cb.getWorldGroundY(sp.x, sp.z);
      const holder = createAladdinMesh(false);
      holder.position.set(sp.x, gy, sp.z);
      tintModelGroup(holder, sp.tint, sp.emissive, 0.35);

      const weapon = createScimitarMesh();
      weapon.scale.setScalar(sp.archetype === 'sentinel' ? 1.35 : 1.05);
      weapon.position.set(0.34, 1.05, 0.25);
      weapon.rotation.x = Math.PI * 0.35;
      weapon.userData.keepOnSwap = true;
      holder.add(weapon);

      const bb = createHpBillboard(sp.name);
      bb.sprite.userData.keepOnSwap = true;
      bb.sprite.visible = false;
      holder.add(bb.sprite);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.1, 1.55, 28),
        new THREE.MeshBasicMaterial({ color: 0xff3b52, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.08;
      ring.visible = false;
      ring.userData.keepOnSwap = true;
      holder.add(ring);

      this.scene.add(holder);

      const entity: EnemyEntity = {
        id: sp.id,
        name: sp.name,
        archetype: sp.archetype,
        group: holder,
        home: new THREE.Vector3(sp.x, gy, sp.z),
        hp: sp.hp,
        maxHp: sp.hp,
        damage: sp.damage,
        aggroRadius: sp.isBoss ? 11.5 : 9.2,
        leashRadius: sp.isBoss ? 18 : 16,
        attackRange: sp.isBoss ? 8.5 : 2.35,
        attackCooldown: 1.0,
        windupDuration: sp.isBoss ? 0.65 : 0.56,
        windupTimer: 0,
        attackAnimTimer: 0,
        hurtFlashTimer: 0,
        dead: false,
        respawnTimer: 0,
        taunted: false,
        enabled: sp.isBoss ? () => this.shadowBossActiveFn() : () => true,
        hpBarSprite: bb.sprite,
        hpCanvas: bb.canvas,
        hpCtx: bb.ctx,
        hpTex: bb.tex,
        telegraphRing: ring,
        vx: 0,
        vz: 0
      };
      this.enemies.push(entity);

      void loadModelOrFallback(sp.model, sp.height, () => createAladdinMesh(false)).then((loaded) => {
        const kept = holder.children.filter((ch) => ch.userData.keepOnSwap);
        holder.clear();
        for (const k of kept) holder.add(k);
        for (const ch of [...loaded.children]) holder.add(ch);
        holder.userData.isCustomGlb = loaded.userData.isCustomGlb;
        holder.userData.innerModel = loaded.userData.innerModel;
        holder.userData.isRigged = loaded.userData.isRigged;
        holder.userData.rig = loaded.userData.rig;
        holder.userData.npcMotion = loaded.userData.npcMotion;
        holder.userData.originalSkin = loaded.userData.originalSkin;
        tintModelGroup(holder, sp.tint, sp.emissive, sp.isBoss ? 0.45 : 0.25);
        const rig = holder.userData.rig as RigData | undefined;
        const rHand = rig?.bones['R_Hand'];
        if (rHand) {
          weapon.position.set(0.02, 0.04, 0.02);
          weapon.rotation.set(Math.PI * 0.48, 0, -0.15);
          rHand.add(weapon);
        }
      });
    }
  }

  // ---------------------------------------------------------------------
  // Boss encounters: 沙盗头目 (bandit_leader) / 魔导师暗影巨像 (colossus_boss)
  // ---------------------------------------------------------------------

  /** Summons 沙盗头目 · 赤巾哈桑 at the given spot (replaces any current leader). */
  public spawnBanditLeader(x: number, z: number): void {
    this.clearBanditLeader();
    const gy = this.cb.getWorldGroundY(x, z);
    const entity = this.spawnBossEntity({
      id: 'bandit_leader',
      name: '沙盗头目 · 赤巾哈桑',
      archetype: 'bandit_leader',
      x,
      z,
      hp: 260,
      damage: 22,
      model: 'npc_guard',
      height: 2.25,
      tint: 0xc0392b,
      emissive: 0x5a1208,
      weaponScale: 1.5,
      aggroRadius: 12,
      leashRadius: 24,
      attackRange: 2.9,
      windupDuration: 0.74,
      attackCooldown: 1.6,
      hpBarY: 2.55,
      hpBarScale: [1.85, 0.46]
    });
    this.banditLeader = entity;
    this.cb.skyAtmo.spawnDust(x, gy + 0.5, z, 18, false);
    this.cb.audio.playTelegraphAlert();
  }

  /** Spawns a batch of regular bandits (e.g. the two shadow minions from a wrong lamp). */
  public spawnExtraBandits(spots: Array<{ x: number; z: number }>): void {
    for (const spot of spots) {
      this.spawnBossEntity({
        id: `bandit_extra_${Math.random().toString(36).slice(2, 8)}`,
        name: '暗影小怪',
        archetype: 'bandit',
        x: spot.x,
        z: spot.z,
        hp: 90,
        damage: 12,
        model: 'npc_guard',
        height: 1.8,
        tint: 0x6b3fa0,
        emissive: 0x3a1260,
        weaponScale: 1,
        aggroRadius: 14,
        leashRadius: 26,
        attackRange: 2.4,
        windupDuration: 0.6,
        attackCooldown: 1.4,
        hpBarY: 2.1,
        hpBarScale: [1.2, 0.32]
      });
    }
  }

  /** Removes the current 沙盗头目 immediately (save migration / checkpoint rewind). */
  public clearBanditLeader(): void {
    const entity = this.banditLeader;
    this.banditLeader = null;
    if (!entity) return;
    this.removeEnemyEntity(entity);
  }

  public getBanditLeaderAlive(): boolean {
    const entity = this.banditLeader;
    return Boolean(entity && !entity.dead && entity.enabled());
  }

  /** Summons the two-phase 魔导师暗影巨像 (P1 紫焰护盾 → P2 石化咆哮). */
  public spawnColossusBoss(x: number, z: number): void {
    this.clearColossusBoss();
    const gy = this.cb.getWorldGroundY(x, z);
    const entity = this.spawnBossEntity({
      id: 'colossus_boss',
      name: '魔导师 · 紫焰护盾',
      archetype: 'colossus_boss',
      x,
      z,
      hp: 900,
      damage: 24,
      model: 'magician_colossus',
      height: 3.6,
      tint: 0x3a1258,
      emissive: 0x8b2bf0,
      weaponScale: 2.2,
      aggroRadius: 19,
      leashRadius: 34,
      attackRange: 3.4,
      windupDuration: 0.9,
      attackCooldown: 1.6,
      hpBarY: COLOSSUS_HP_BAR_Y,
      hpBarScale: [COLOSSUS_HP_BAR_W, COLOSSUS_HP_BAR_H]
    });
    this.colossusBoss = entity;
    this.colossusPhase = 1;
    this.colossusShieldHp = COLOSSUS_MAX_SHIELD;
    this.colossusShieldFeedbackTimer = 0;
    this.colossusStaggerHits = 0;
    this.colossusShockwaveCharge = 0;
    this.colossusShield = this.createColossusShieldVisual();
    entity.group.add(this.colossusShield);
    this.cb.skyAtmo.spawnDust(x, gy + 0.9, z, 26, true);
    this.cb.audio.playMagicCast(true);
  }

  /** Removes the colossus and every transient VFX it owns. */
  public clearColossusBoss(): void {
    this.resetColossusArmedState();
    if (this.colossusShield) {
      this.colossusShield.parent?.remove(this.colossusShield);
      disposeObject3D(this.colossusShield);
      this.colossusShield = null;
    }
    const entity = this.colossusBoss;
    this.colossusBoss = null;
    this.colossusPhase = 0;
    this.colossusShieldHp = 0;
    this.colossusShieldFeedbackTimer = 0;
    if (!entity) return;
    this.clearEnemyProjectilesFor(entity);
    this.removeEnemyEntity(entity);
  }

  public getColossusPhase(): 0 | 1 | 2 {
    const entity = this.colossusBoss;
    if (!entity || entity.dead || !entity.enabled()) return 0;
    return this.colossusPhase;
  }

  /**
   * Arcane charge chips the P1 shield. Returns true once the shield is down
   * (also true when there is nothing to shield against anymore).
   */
  public damageColossusShield(amount: number): boolean {
    const entity = this.colossusBoss;
    if (!entity || entity.dead || this.colossusPhase !== 1) return true;
    if (!this.colossusShield || this.colossusShieldHp <= 0) return true;
    const dmg = Math.max(0, amount);
    if (dmg <= 0) return false;
    this.colossusShieldHp = Math.max(0, this.colossusShieldHp - dmg);
    if (this.colossusShieldHp <= 0) {
      this.breakColossusShield(true);
      return true;
    }
    if (this.colossusShieldFeedbackTimer <= 0) {
      this.colossusShieldFeedbackTimer = 0.22;
      this.cb.audio.playEnemyHit(false);
      this.cb.skyAtmo.spawnDust(entity.group.position.x, entity.group.position.y + 2.0, entity.group.position.z, 8, true);
    }
    return false;
  }

  private spawnBossEntity(spec: BossSpawnSpec): EnemyEntity {
    const gy = this.cb.getWorldGroundY(spec.x, spec.z);
    const holder = createAladdinMesh(false);
    holder.position.set(spec.x, gy, spec.z);
    tintModelGroup(holder, spec.tint, spec.emissive, 0.42);

    const weapon = createScimitarMesh();
    weapon.scale.setScalar(spec.weaponScale);
    weapon.position.set(0.34 * spec.weaponScale, 1.05 * spec.weaponScale, 0.25 * spec.weaponScale);
    weapon.rotation.x = Math.PI * 0.35;
    weapon.userData.keepOnSwap = true;
    holder.add(weapon);

    const bb = createHpBillboard(spec.name);
    bb.sprite.userData.keepOnSwap = true;
    bb.sprite.visible = false;
    bb.sprite.position.y = spec.hpBarY;
    bb.sprite.scale.set(spec.hpBarScale[0], spec.hpBarScale[1], 1);
    holder.add(bb.sprite);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.55, 28),
      new THREE.MeshBasicMaterial({ color: 0xff3b52, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.08;
    ring.visible = false;
    ring.userData.keepOnSwap = true;
    holder.add(ring);

    this.scene.add(holder);

    const entity: EnemyEntity = {
      id: spec.id,
      name: spec.name,
      archetype: spec.archetype,
      group: holder,
      home: new THREE.Vector3(spec.x, gy, spec.z),
      hp: spec.hp,
      maxHp: spec.hp,
      damage: spec.damage,
      aggroRadius: spec.aggroRadius,
      leashRadius: spec.leashRadius,
      attackRange: spec.attackRange,
      attackCooldown: spec.attackCooldown,
      windupDuration: spec.windupDuration,
      windupTimer: 0,
      attackAnimTimer: 0,
      hurtFlashTimer: 0,
      dead: false,
      respawnTimer: 0,
      taunted: false,
      enabled: () => true,
      hpBarSprite: bb.sprite,
      hpCanvas: bb.canvas,
      hpCtx: bb.ctx,
      hpTex: bb.tex,
      telegraphRing: ring,
      vx: 0,
      vz: 0
    };
    this.enemies.push(entity);

    void loadModelOrFallback(spec.model, spec.height, () => {
      const fallback = createAladdinMesh(false);
      fallback.scale.setScalar(spec.height / 1.7);
      return fallback;
    }).then((loaded) => {
      if (!this.enemies.includes(entity)) return;
      const kept = holder.children.filter((ch) => ch.userData.keepOnSwap);
      holder.clear();
      for (const k of kept) holder.add(k);
      for (const ch of [...loaded.children]) holder.add(ch);
      holder.userData.isCustomGlb = loaded.userData.isCustomGlb;
      holder.userData.innerModel = loaded.userData.innerModel;
      holder.userData.isRigged = loaded.userData.isRigged;
      holder.userData.rig = loaded.userData.rig;
      holder.userData.npcMotion = loaded.userData.npcMotion;
      holder.userData.originalSkin = loaded.userData.originalSkin;
      tintModelGroup(holder, spec.tint, spec.emissive, spec.archetype === 'colossus_boss' ? 0.55 : 0.4);
      const rig = holder.userData.rig as RigData | undefined;
      const rHand = rig?.bones['R_Hand'];
      if (rHand) {
        weapon.position.set(0.02, 0.04, 0.02);
        weapon.rotation.set(Math.PI * 0.48, 0, -0.15);
        rHand.add(weapon);
      }
    });

    return entity;
  }

  private removeEnemyEntity(entity: EnemyEntity): void {
    this.scene.remove(entity.group);
    entity.hpTex.dispose();
    (entity.hpBarSprite.material as THREE.SpriteMaterial).dispose();
    entity.telegraphRing.geometry.dispose();
    (entity.telegraphRing.material as THREE.Material).dispose();
    const idx = this.enemies.indexOf(entity);
    if (idx >= 0) this.enemies.splice(idx, 1);
  }

  private getBossHudName(entity: EnemyEntity): string {
    if (entity.archetype === 'colossus_boss') {
      return this.colossusPhase === 2 ? '暗影巨像 · 石化咆哮' : '魔导师 · 紫焰护盾';
    }
    return entity.name;
  }

  private createColossusShieldVisual(): THREE.Group {
    const shield = new THREE.Group();
    shield.userData.keepOnSwap = true;
    shield.position.y = 2.0;

    const ringMatA = new THREE.MeshBasicMaterial({
      color: 0xb45cff,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const ringA = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.07, 8, 48), ringMatA);
    ringA.rotation.x = Math.PI / 2;

    const ringMatB = ringMatA.clone();
    ringMatB.opacity = 0.4;
    const ringB = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.05, 8, 40), ringMatB);
    ringB.rotation.set(Math.PI / 2, 0, Math.PI / 3);

    const shardMat = new THREE.MeshBasicMaterial({
      color: 0xd98bff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const orbit = new THREE.Group();
    orbit.name = 'shield_orbit';
    for (let i = 0; i < 6; i++) {
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), shardMat);
      const angle = (i / 6) * Math.PI * 2;
      shard.position.set(Math.cos(angle) * 2.05, Math.sin(angle * 2) * 0.72, Math.sin(angle) * 2.05);
      orbit.add(shard);
    }

    shield.add(ringA, ringB, orbit);
    return shield;
  }

  private breakColossusShield(announce: boolean): void {
    const entity = this.colossusBoss;
    const hadShield = this.colossusShield !== null;
    this.colossusShieldHp = 0;
    if (this.colossusShield) {
      this.colossusShield.parent?.remove(this.colossusShield);
      disposeObject3D(this.colossusShield);
      this.colossusShield = null;
    }
    if (!entity || !hadShield) return;
    const burstPos = new THREE.Vector3(entity.group.position.x, entity.group.position.y + 2.0, entity.group.position.z);
    this.spawnHitBurstVfx(burstPos, true);
    this.cb.skyAtmo.spawnDust(burstPos.x, burstPos.y, burstPos.z, 30, true);
    this.cb.audio.playTelegraphAlert();
    if (announce) {
      this.cb.showSubtitle('✦ 紫焰护盾碎裂！暗影巨像的身体暴露在秘术之下！', 2600);
    }
    // FIX: breaking the shield is the P1 -> P2 trigger. Previously P2 was only
    // entered when body HP dropped below 50%, but the shield also absorbed body
    // damage, so the fight could deadlock in P1 forever.
    if (this.colossusPhase === 1) this.enterColossusPhase2();
  }

  private enterColossusPhase2(): void {
    const entity = this.colossusBoss;
    if (!entity || entity.dead || this.colossusPhase === 2) return;
    this.colossusPhase = 2;
    this.resetColossusArmedState();
    if (this.colossusShield) {
      // Detach directly: breakColossusShield() now calls back into this method.
      this.colossusShield.parent?.remove(this.colossusShield);
      disposeObject3D(this.colossusShield);
      this.colossusShield = null;
      this.colossusShieldHp = 0;
    }

    entity.name = '暗影巨像 · 石化咆哮';
    drawHpBillboard(entity.hpCtx, entity.hpTex, entity.name, entity.hp, entity.maxHp, false);
    entity.group.scale.setScalar(COLOSSUS_PHASE2_SCALE);
    entity.hpBarSprite.scale.set(
      COLOSSUS_HP_BAR_W / COLOSSUS_PHASE2_SCALE,
      COLOSSUS_HP_BAR_H / COLOSSUS_PHASE2_SCALE,
      1
    );
    entity.hpBarSprite.position.y = COLOSSUS_HP_BAR_Y / COLOSSUS_PHASE2_SCALE;
    tintModelGroup(entity.group, 0x4a1a12, 0xff4a1e, 0.5);
    entity.attackCooldown = 0.8;
    entity.attackAnimTimer = 0.6;

    this.cb.audio.playVoice('villain_sentinel_roar');
    this.cb.audio.playMagicCast(true);
    this.cb.skyAtmo.spawnDust(entity.group.position.x, entity.group.position.y + 0.8, entity.group.position.z, 34, true);
    this.cb.showSubtitle('⚠ 暗影巨像石化咆哮！红圈冲击波即将爆发，立刻远离巨像脚下！', 3200);
  }

  private updateColossusBoss(entity: EnemyEntity, dt: number, elapsed: number, dToPlayer: number): void {
    if (this.colossusPhase === 1) {
      if (entity.attackCooldown <= 0 && dToPlayer < 26) {
        entity.attackCooldown = 3.2;
        entity.attackAnimTimer = 0.45;
        this.fireEnemyMagicBolt(entity, {
          color: 0xb44cff,
          speed: 11.5,
          damage: entity.damage,
          radius: 1.2,
          orbScale: 0.34,
          life: 3.4,
          homing: true
        });
        this.cb.audio.playMagicCast(false);
      }
      return;
    }

    if (this.colossusShockwaveCharge > 0) {
      this.updateColossusShockwaveCharge(entity, dt, elapsed);
    } else if (entity.attackCooldown <= 0 && dToPlayer <= 16) {
      this.beginColossusShockwave(entity);
    }

    if (dToPlayer > 4.4) {
      const dirX = (this.aladdin.position.x - entity.group.position.x) / Math.max(0.01, dToPlayer);
      const dirZ = (this.aladdin.position.z - entity.group.position.z) / Math.max(0.01, dToPlayer);
      entity.vx += (dirX * 1.9 - entity.vx) * Math.min(1, dt * 2.4);
      entity.vz += (dirZ * 1.9 - entity.vz) * Math.min(1, dt * 2.4);
    }
  }

  private beginColossusShockwave(entity: EnemyEntity): void {
    this.colossusShockwaveCharge = COLOSSUS_SHOCKWAVE_CHARGE;
    this.colossusStaggerHits = 0;
    entity.attackCooldown = 4.0;
    entity.attackAnimTimer = 0.6;
    entity.telegraphRing.visible = false;

    const group = new THREE.Group();
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(1, 64),
      new THREE.MeshBasicMaterial({
        color: 0xff2338,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    const rim = new THREE.Mesh(
      new THREE.RingGeometry(0.94, 1, 64),
      new THREE.MeshBasicMaterial({
        color: 0xff4050,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    group.add(disc, rim);
    group.rotation.x = -Math.PI / 2;
    group.position.set(entity.group.position.x, entity.group.position.y + 0.06, entity.group.position.z);
    group.scale.setScalar(COLOSSUS_SHOCKWAVE_RADIUS);
    this.scene.add(group);
    this.colossusShockwaveRing = group;
    this.cb.audio.playTelegraphAlert();
  }

  private updateColossusShockwaveCharge(
    entity: EnemyEntity,
    dt: number,
    elapsed: number
  ): void {
    this.colossusShockwaveCharge = Math.max(0, this.colossusShockwaveCharge - dt);
    const ring = this.colossusShockwaveRing;
    if (ring) {
      ring.position.set(entity.group.position.x, entity.group.position.y + 0.06, entity.group.position.z);
      const pulse = 1 + Math.sin(elapsed * 16) * 0.03;
      ring.scale.setScalar(COLOSSUS_SHOCKWAVE_RADIUS * pulse);
      const disc = ring.children[0] as THREE.Mesh;
      const rim = ring.children[1] as THREE.Mesh;
      const progress = 1 - this.colossusShockwaveCharge / COLOSSUS_SHOCKWAVE_CHARGE;
      (disc.material as THREE.MeshBasicMaterial).opacity = 0.12 + progress * 0.24;
      (rim.material as THREE.MeshBasicMaterial).opacity = 0.5 + 0.45 * Math.abs(Math.sin(elapsed * 12));
    }
    if (this.colossusShockwaveCharge <= 0) this.detonateColossusShockwave(entity);
  }

  private detonateColossusShockwave(entity: EnemyEntity): void {
    this.disposeColossusShockwave();
    const dist = Math.hypot(
      this.aladdin.position.x - entity.group.position.x,
      this.aladdin.position.z - entity.group.position.z
    );
    entity.attackAnimTimer = 0.55;
    this.cb.audio.playPunchImpact(true);
    this.cb.audio.playSwordSlash(3);
    this.cb.skyAtmo.spawnDust(
      entity.group.position.x,
      entity.group.position.y + 0.15,
      entity.group.position.z,
      36,
      false
    );
    this.spawnGroundShockVfx(entity.group.position, COLOSSUS_SHOCKWAVE_RADIUS);
    if (dist <= COLOSSUS_SHOCKWAVE_RADIUS + 0.35) {
      this.damagePlayer(entity.damage + 10);
    }
  }

  private interruptColossusShockwave(entity: EnemyEntity): void {
    if (this.colossusShockwaveCharge <= 0) return;
    this.disposeColossusShockwave();
    this.colossusShockwaveCharge = 0;
    this.colossusStaggerHits = 0;
    entity.attackCooldown = Math.max(entity.attackCooldown, 2.4);
    this.cb.skyAtmo.spawnDust(entity.group.position.x, entity.group.position.y + 1.4, entity.group.position.z, 14, false);
    this.cb.showSubtitle('✦ 巨像冲击波被打断！趁硬直继续连斩！', 1800);
  }

  private disposeColossusShockwave(): void {
    if (!this.colossusShockwaveRing) return;
    this.scene.remove(this.colossusShockwaveRing);
    disposeObject3D(this.colossusShockwaveRing);
    this.colossusShockwaveRing = null;
  }

  private resetColossusArmedState(): void {
    this.disposeColossusShockwave();
    this.colossusShockwaveCharge = 0;
    this.colossusStaggerHits = 0;
  }

  private onColossusDefeated(entity: EnemyEntity): void {
    this.resetColossusArmedState();
    if (this.colossusShield) {
      this.colossusShield.parent?.remove(this.colossusShield);
      disposeObject3D(this.colossusShield);
      this.colossusShield = null;
    }
    this.colossusPhase = 0;
    this.colossusShieldHp = 0;
    this.colossusShieldFeedbackTimer = 0;
    this.clearEnemyProjectilesFor(entity);
  }

  private clearEnemyProjectilesFor(owner: EnemyEntity): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      if (pr.fromPlayer || pr.owner !== owner) continue;
      this.scene.remove(pr.mesh);
      pr.mesh.geometry.dispose();
      (pr.mesh.material as THREE.Material).dispose();
      this.projectiles.splice(i, 1);
    }
  }

  private spawnGroundShockVfx(pos: THREE.Vector3, radius: number): void {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.82, 1, 64),
      new THREE.MeshBasicMaterial({
        color: 0xff3b2f,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    mesh.position.set(pos.x, pos.y + 0.06, pos.z);
    mesh.rotation.x = -Math.PI / 2;
    this.scene.add(mesh);
    this.vfxList.push({
      mesh,
      age: 0,
      life: 0.55,
      expandRate: 2.4,
      spinSpeed: 0.6,
      baseScale: radius * 0.7
    });
  }

  public healFull(): void {
    this.playerHp = this.playerMaxHp;
  }

  public getSkillCooldowns(): Record<CombatSkillSlot, number> {
    return { ...this.skillCooldowns[this.mode] };
  }

  public triggerAttack(attack: CombatAttack = 'normal'): boolean {
    const skill = attack === 'normal' ? undefined : COMBAT_SKILLS[this.mode][attack];
    if (this.attackTimer > (this.currentAttack === 'normal' && attack === 'normal' ? 0.08 : 0)) return false;
    if (attack !== 'normal' && this.skillCooldowns[this.mode][attack] > 0) return false;

    const rangeMax = this.mode === 'magic' ? (skill?.reach ?? 16) : 8.5;
    let target: EnemyEntity | null = null;
    let bestD = rangeMax;
    for (const e of this.enemies) {
      if (e.dead || !e.enabled()) continue;
      const d = this.aladdin.position.distanceTo(e.group.position);
      if (d < bestD) {
        bestD = d;
        target = e;
      }
    }
    if (target) {
      const tx = target.group.position.x - this.aladdin.position.x;
      const tz = target.group.position.z - this.aladdin.position.z;
      this.aladdin.rotation.y = Math.atan2(tx, tz);
    }

    const combo = this.comboWindowTimer > 0 && this.currentAttack === 'normal' ? (this.comboStep % 3) + 1 : 1;
    this.currentAttack = attack;
    this.comboStep = attack === 'quick' ? 2 : attack === 'heavy' ? 3 : combo;
    if (attack !== 'normal') this.skillCooldowns[this.mode][attack] = COMBAT_SKILLS[this.mode][attack].cooldown;
    const animatedFirstSlash = this.mode === 'scimitar' && attack === 'normal' && this.comboStep !== 2 && this.aladdin.userData.heroMotion;
    this.attackDuration = skill?.duration ?? (animatedFirstSlash ? 0.46 : this.mode === 'magic' ? 0.32 : this.mode === 'unarmed' ? 0.34 : 0.36);
    this.attackTimer = this.attackDuration;
    this.comboWindowTimer = 0.85;
    this.attackHitApplied = false;
    this.attackVfxTriggered = false;

    // Slight forward combat lunge
    const fwdX = Math.sin(this.aladdin.rotation.y);
    const fwdZ = Math.cos(this.aladdin.rotation.y);
    const lunge = this.mode === 'magic' ? 0 : attack === 'heavy' ? 2 : attack === 'quick' ? 4.5 : 2.8;
    this.body.vx += fwdX * lunge;
    this.body.vz += fwdZ * lunge;

    if (this.mode === 'scimitar') {
      this.currentSwingState =
        attack === 'heavy' ? 'attack_sword_3' : this.comboStep === 2 ? 'attack_sword_2' : 'attack_sword_1';
    } else if (this.mode === 'unarmed') {
      this.currentSwingState =
        attack === 'heavy' ? 'attack_unarmed_3' : this.comboStep === 2 ? 'attack_unarmed_2' : 'attack_unarmed_1';
    } else {
      this.currentSwingState = 'attack_magic';
    }

    this.syncHandGearVisibility();
    return true;
  }

  private fireMagicProjectile(attack: CombatAttack): void {
    const yaw = this.aladdin.rotation.y;
    const dir = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const wave = createMagicWave(attack);
    // Spawn at the front of the cast; the wave carries both its direction and damage after a stance switch.
    wave.position.copy(this.aladdin.position).addScaledVector(dir, 0.72);
    wave.position.y += 1.12;
    wave.rotation.y = yaw;
    this.scene.add(wave);
    const spec = attack === 'normal' ? undefined : COMBAT_SKILLS.magic[attack];
    const speed = attack === 'normal' ? 20 : attack === 'quick' ? 17 : 13.5;
    this.projectiles.push({
      mesh: wave,
      vel: dir.multiplyScalar(speed),
      age: 0,
      life: (spec?.reach ?? 15) / speed,
      fromPlayer: true,
      damage: spec?.damage ?? 23,
      radius: attack === 'normal' ? 0.82 : attack === 'quick' ? 1.85 : 3.25,
      attack,
      hitEnemies: new Set()
    });
  }

  private spawnMeleeWave(slot: CombatAttack, mode: Exclude<CombatMode, 'magic'>): void {
    const wave = createMeleeWave(mode, slot);
    wave.position.copy(this.aladdin.position);
    wave.position.y += mode === 'unarmed' && slot === 'heavy' ? 0.09 : 0.98;
    wave.rotation.y = this.aladdin.rotation.y;
    this.scene.add(wave);
    this.skillEffects.push({ wave, age: 0, life: slot === 'heavy' ? 0.49 : slot === 'quick' ? 0.31 : 0.16, expanding: slot === 'heavy' });
  }

  private fireEnemyMagicBolt(enemy: EnemyEntity, options?: EnemyBoltOptions): void {
    const dir = new THREE.Vector3().subVectors(this.aladdin.position, enemy.group.position);
    dir.y = 0;
    if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
    dir.normalize();
    const speed = options?.speed ?? 13.5;
    const bolt = new THREE.Mesh(
      new THREE.OctahedronGeometry(options?.orbScale ?? 0.24, 0),
      new THREE.MeshBasicMaterial({ color: options?.color ?? 0xd452ff })
    );
    bolt.position.copy(enemy.group.position).add(new THREE.Vector3(dir.x * 0.7, 1.25, dir.z * 0.7));
    this.scene.add(bolt);
    this.projectiles.push({
      mesh: bolt,
      vel: dir.multiplyScalar(speed),
      age: 0,
      life: options?.life ?? 1.4,
      fromPlayer: false,
      damage: options?.damage ?? enemy.damage,
      radius: options?.radius ?? 1.0,
      homing: options?.homing,
      owner: enemy
    });
  }

  private applyPlayerMeleeHit(): void {
    const isSpin = this.currentAttack === 'heavy';
    const skill = this.currentAttack === 'normal' ? undefined : COMBAT_SKILLS[this.mode][this.currentAttack];
    const reach = skill?.reach ?? (this.mode === 'scimitar' ? 2.65 : 2.25);
    const comboBonus = this.comboStep === 3 ? 2 : 0;
    const dmg = skill?.damage ?? (this.mode === 'scimitar' ? 21 : 17) + comboBonus;

    const fwdX = Math.sin(this.aladdin.rotation.y);
    const fwdZ = Math.cos(this.aladdin.rotation.y);

    for (const e of this.enemies) {
      if (e.dead || !e.enabled()) continue;
      const dx = e.group.position.x - this.aladdin.position.x;
      const dz = e.group.position.z - this.aladdin.position.z;
      const d = Math.hypot(dx, dz);
      if (d > reach) continue;
      if (!isSpin && d > 0.25) {
        const dot = (dx / d) * fwdX + (dz / d) * fwdZ;
        if (dot < (this.currentAttack === 'normal' ? 0.46 : 0.20)) continue;
      }
      this.damageEnemy(e, dmg, isSpin, dx, dz, d);
    }
  }

  private damageEnemy(e: EnemyEntity, dmg: number, crit: boolean, dx: number, dz: number, d: number, source = this.mode): void {
    // P1 colossus: the arcane shield soaks most body damage until it is broken.
    let applied = dmg;
    if (e.archetype === 'colossus_boss' && this.colossusPhase === 1 && this.colossusShieldHp > 0) {
      applied = Math.max(1, Math.round(dmg * 0.25));
      if (source === 'magic') this.damageColossusShield(dmg);
    }
    e.hp = Math.max(0, e.hp - applied);
    e.hurtFlashTimer = 0.22;
    // Interrupt enemy windup with heavy hit or unarmed strike
    if (crit || source === 'unarmed') {
      e.windupTimer = 0;
      e.telegraphRing.visible = false;
    }
    if (e.archetype === 'colossus_boss' && this.colossusPhase === 2 && this.colossusShockwaveCharge > 0 && e.hp > 0) {
      this.colossusStaggerHits += 1;
      if (crit || source === 'unarmed' || this.colossusStaggerHits >= 5) {
        this.interruptColossusShockwave(e);
      }
    }
    if (d > 0.1) {
      const knock = crit ? 6.5 : 3.8;
      e.vx += (dx / d) * knock;
      e.vz += (dz / d) * knock;
    }
    if (
      e.archetype === 'colossus_boss' &&
      this.colossusPhase === 1 &&
      e.hp > 0 &&
      (e.hp <= e.maxHp * 0.5 || this.colossusShieldHp <= 0)
    ) {
      this.enterColossusPhase2();
    }
    this.cb.audio.playEnemyHit(crit);
    this.cb.skyAtmo.spawnDust(e.group.position.x, e.group.position.y + 1.0, e.group.position.z, crit ? 14 : 9, crit);
    this.spawnHitBurstVfx(e.group.position, crit);
    drawHpBillboard(e.hpCtx, e.hpTex, e.name, e.hp, e.maxHp, false);

    if (!this.firstBanditDone && e.archetype === 'bandit' && e.hp > 0) {
      if (!this.firstHitShown) {
        this.firstHitShown = true;
        this.activeFeedbackStage = 'hit';
        this.feedbackTimer = 2.2;
        this.cb.showSubtitle(`✦ 攻击命中${e.name}（-${applied} 体力）！趁收招破绽继续连招！`, 2100);
      } else if (this.activeFeedbackStage !== 'telegraph') {
        this.activeFeedbackStage = 'hit';
        this.feedbackTimer = 1.6;
      }
    }

    if (e.hp <= 0) {
      e.dead = true;
      if (e.archetype === 'bandit') {
        this.firstBanditDone = true;
        this.activeFeedbackStage = 'none';
        this.feedbackTimer = 0;
      }
      e.respawnTimer = isBossArchetype(e.archetype) ? 999999 : 45;
      e.group.visible = false;
      e.telegraphRing.visible = false;
      this.cb.skyAtmo.spawnDust(e.group.position.x, e.group.position.y + 1.1, e.group.position.z, 18, true);
      if (e.archetype === 'shadow_boss') {
        this.cb.audio.playVictoryFanfare();
        this.cb.audio.playVoice('aladdin_combat_win');
        this.cb.grantReward(120, 100);
      } else if (e.archetype === 'colossus_boss') {
        this.onColossusDefeated(e);
        this.cb.audio.playVictoryFanfare();
        this.cb.audio.playVoice('aladdin_combat_win');
        this.cb.grantReward(260, 220);
      } else if (e.archetype === 'bandit_leader') {
        this.cb.audio.playVictoryFanfare();
        this.cb.audio.playVoice('aladdin_combat_win');
        this.cb.grantReward(90, 80);
      } else {
        this.cb.audio.playChime(2.6);
        this.cb.grantReward(e.archetype === 'sentinel' ? 40 : 25, e.archetype === 'sentinel' ? 35 : 22);
      }
      this.cb.onEnemyDefeated(e.archetype);
    }
  }

  private spawnHitBurstVfx(pos: THREE.Vector3, crit: boolean): void {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.28, crit ? 0.92 : 0.72, 20),
      new THREE.MeshBasicMaterial({
        color: crit ? 0xffe46b : 0x74f7ff,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    ring.position.set(pos.x, pos.y + 1.1, pos.z);
    ring.rotation.x = -Math.PI * 0.25;
    ring.rotation.y = this.aladdin.rotation.y;
    this.scene.add(ring);
    this.vfxList.push({
      mesh: ring,
      age: 0,
      life: 0.26,
      expandRate: crit ? 6.2 : 4.8,
      spinSpeed: 8
    });
  }

  public getActiveAnimOverride(): { state: AnimState; progress: number; attack?: CombatAttack } | null {
    if (this.attackTimer > 0 && this.currentSwingState) {
      const p = 1 - Math.max(0, Math.min(1, this.attackTimer / Math.max(0.05, this.attackDuration)));
      return { state: this.currentSwingState, progress: p, attack: this.currentAttack };
    }
    if (this.hurtTimer > 0) {
      return { state: 'hurt', progress: 0.5 };
    }
    return null;
  }

  public getClosestActiveBoss(): { name: string; hp: number; maxHp: number } | null {
    let best: EnemyEntity | null = null;
    let bestDist = Infinity;
    for (const e of this.enemies) {
      if (e.dead || !e.enabled() || !isBossArchetype(e.archetype)) continue;
      const minRange = e.archetype === 'shadow_boss' ? 22 : e.aggroRadius + 6;
      const dist = this.aladdin.position.distanceTo(e.group.position);
      if (dist < minRange && dist < bestDist) {
        best = e;
        bestDist = dist;
      }
    }
    if (!best) return null;
    return { name: this.getBossHudName(best), hp: best.hp, maxHp: best.maxHp };
  }

  public getEnemySnapshots(): Array<{ id: string; archetype: EnemyArchetype; hp: number; maxHp: number; dead: boolean; x: number; z: number }> {
    return this.enemies.map((e) => ({
      id: e.id,
      archetype: e.archetype,
      hp: e.hp,
      maxHp: e.maxHp,
      dead: e.dead,
      x: e.group.position.x,
      z: e.group.position.z
    }));
  }

  public update(
    dt: number,
    elapsed: number,
    combatSuppressed: boolean,
    recovery: 'normal' | 'fountain' | 'blocked' = 'normal'
  ): void {
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    this.comboWindowTimer = Math.max(0, this.comboWindowTimer - dt);

    for (const mode of MODE_ORDER) {
      for (const slot of COMBAT_SKILL_SLOTS) {
        this.skillCooldowns[mode][slot] = Math.max(0, this.skillCooldowns[mode][slot] - dt);
      }
    }

    if (this.attackTimer > 0) {
      this.attackTimer = Math.max(0, this.attackTimer - dt);
      const progress = 1 - this.attackTimer / Math.max(0.05, this.attackDuration);
      if (!this.attackVfxTriggered) {
        if (this.mode === 'magic' && progress >= (this.currentAttack === 'heavy' ? 0.48 : 0.24)) {
          this.attackVfxTriggered = true;
          this.cb.audio.playMagicCast(this.currentAttack === 'heavy');
          this.fireMagicProjectile(this.currentAttack);
        } else if (this.mode !== 'magic' && progress >= 0.40) {
          this.attackVfxTriggered = true;
          if (this.mode === 'scimitar') this.cb.audio.playSwordSlash(this.currentAttack === 'heavy' ? 3 : this.currentAttack === 'quick' ? 2 : 1);
          else this.cb.audio.playPunchImpact(this.currentAttack === 'heavy');
          this.spawnMeleeWave(this.currentAttack, this.mode);
        }
      }
      if (!this.attackHitApplied && this.mode !== 'magic' && progress >= 0.44) {
        this.attackHitApplied = true;
        this.applyPlayerMeleeHit();
      }
      if (this.attackTimer <= 0) this.currentSwingState = null;
    }

    this.syncHandGearVisibility();

    for (let i = this.skillEffects.length - 1; i >= 0; i--) {
      const effect = this.skillEffects[i];
      effect.age += dt;
      const progress = effect.age / effect.life;
      if (progress >= 1) {
        disposeCombatWave(effect.wave);
        this.skillEffects.splice(i, 1);
        continue;
      }
      effect.wave.scale.setScalar(effect.expanding ? 1 + progress * 1.85 : 1 + progress * 0.35);
      updateCombatWave(effect.wave, effect.age, 1 - progress);
    }

    // Update slash rings & shockwaves
    for (let i = this.vfxList.length - 1; i >= 0; i--) {
      const v = this.vfxList[i];
      v.age += dt;
      const t = v.age / v.life;
      if (t >= 1) {
        this.scene.remove(v.mesh);
        v.mesh.geometry.dispose();
        (v.mesh.material as THREE.Material).dispose();
        this.vfxList.splice(i, 1);
        continue;
      }
      v.mesh.scale.setScalar((v.baseScale ?? 1) * (1 + v.age * v.expandRate));
      v.mesh.rotation.z += dt * v.spinSpeed;
      (v.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.88 * (1 - t));
    }

    // Boss shield throttles its own hit feedback; the ring itself spins in the enemy AI pass.
    if (this.colossusShieldFeedbackTimer > 0) {
      this.colossusShieldFeedbackTimer = Math.max(0, this.colossusShieldFeedbackTimer - dt);
    }
    if (this.colossusShield && this.colossusBoss && !this.colossusBoss.dead) {
      this.colossusShield.rotation.y += dt * 1.15;
      this.colossusShield.rotation.x = Math.sin(elapsed * 0.9) * 0.08;
      const orbit = this.colossusShield.getObjectByName('shield_orbit');
      if (orbit) orbit.rotation.y -= dt * 2.4;
      this.colossusShield.scale.setScalar(1 + Math.sin(elapsed * 3.6) * 0.045);
    }

    // Update magic projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.age += dt;
      if (!pr.fromPlayer && pr.homing) {
        const homingSpeed = pr.vel.length();
        const tx = this.aladdin.position.x - pr.mesh.position.x;
        const tz = this.aladdin.position.z - pr.mesh.position.z;
        const tl = Math.hypot(tx, tz);
        if (tl > 0.001) {
          const steer = Math.min(1, dt * 1.7);
          pr.vel.x += ((tx / tl) * homingSpeed - pr.vel.x) * steer;
          pr.vel.z += ((tz / tl) * homingSpeed - pr.vel.z) * steer;
          pr.vel.y *= Math.exp(-3 * dt);
        }
      }
      this.projectilePrevious.copy(pr.mesh.position);
      pr.mesh.position.addScaledVector(pr.vel, dt);
      let hit = false;

      if (pr.fromPlayer) {
        const strength = Math.min(1, pr.age / 0.065, (pr.life - pr.age) / 0.14);
        updateCombatWave(pr.mesh, pr.age, Math.max(0, strength));
        const sx = pr.mesh.position.x - this.projectilePrevious.x;
        const sz = pr.mesh.position.z - this.projectilePrevious.z;
        const stepSq = Math.max(0.0001, sx * sx + sz * sz);
        for (const e of this.enemies) {
          if (e.dead || !e.enabled() || pr.hitEnemies.has(e)) continue;
          if (Math.abs(e.group.position.y + 0.9 - pr.mesh.position.y) > 1.65) continue;
          const ex = e.group.position.x - this.projectilePrevious.x;
          const ez = e.group.position.z - this.projectilePrevious.z;
          const t = THREE.MathUtils.clamp((ex * sx + ez * sz) / stepSq, 0, 1);
          const dx = ex - sx * t;
          const dz = ez - sz * t;
          const d = Math.hypot(dx, dz);
          if (d >= pr.radius) continue;
          pr.hitEnemies.add(e);
          this.damageEnemy(e, pr.damage, pr.attack === 'heavy', dx, dz, d, 'magic');
          if (pr.attack === 'normal') {
            hit = true;
            break;
          }
        }
      } else {
        pr.mesh.rotation.y += dt * 9;
        pr.mesh.rotation.x += dt * 6;
        if (!combatSuppressed && this.invulnTimer <= 0) {
          const dPlayer = Math.hypot(this.aladdin.position.x - pr.mesh.position.x, this.aladdin.position.z - pr.mesh.position.z);
          if (dPlayer < Math.max(1.15, pr.radius) && Math.abs(this.aladdin.position.y + 0.9 - pr.mesh.position.y) < 1.35) {
            this.damagePlayer(pr.damage);
            hit = true;
          }
        }
      }

      if (hit || pr.age >= pr.life) {
        if (pr.fromPlayer) disposeCombatWave(pr.mesh);
        else {
          pr.mesh.removeFromParent();
          disposeObject3D(pr.mesh);
        }
        this.projectiles.splice(i, 1);
      }
    }

    this.feedbackTimer = Math.max(0, this.feedbackTimer - dt);
    if (this.feedbackTimer <= 0 && this.activeFeedbackStage === 'escaped') {
      this.activeFeedbackStage = 'none';
    }
    this.nearestBanditDist = 999;

    let inActiveFight = false;
    for (const e of this.enemies) {
      if (e.dead) {
        e.respawnTimer -= dt;
        if (e.respawnTimer <= 0 && !isBossArchetype(e.archetype)) {
          e.dead = false;
          e.hp = e.maxHp;
          e.group.position.copy(e.home);
          e.group.visible = true;
          e.vx = e.vz = 0;
          drawHpBillboard(e.hpCtx, e.hpTex, e.name, e.hp, e.maxHp, false);
        }
        continue;
      }

      const active = e.enabled();
      e.group.visible = active;
      if (!active) continue;

      if (e.hurtFlashTimer > 0) e.hurtFlashTimer = Math.max(0, e.hurtFlashTimer - dt);
      if (e.attackAnimTimer > 0) e.attackAnimTimer = Math.max(0, e.attackAnimTimer - dt);
      if (e.attackCooldown > 0) e.attackCooldown = Math.max(0, e.attackCooldown - dt);

      const dToPlayer = Math.hypot(this.aladdin.position.x - e.group.position.x, this.aladdin.position.z - e.group.position.z);
      if (e.archetype === 'bandit' && dToPlayer < this.nearestBanditDist) {
        this.nearestBanditDist = dToPlayer;
      }
      const dToHome = Math.hypot(e.home.x - e.group.position.x, e.home.z - e.group.position.z);
      const engaged = !combatSuppressed && dToPlayer < e.aggroRadius && dToHome < e.leashRadius;
      if (engaged) inActiveFight = true;

      if (
        !combatSuppressed &&
        !this.firstBanditDone &&
        !this.banditApproachShown &&
        e.archetype === 'bandit' &&
        dToPlayer <= 14.5
      ) {
        this.banditApproachShown = true;
        this.activeFeedbackStage = 'approach';
        this.feedbackTimer = 4.5;
        this.cb.showSubtitle('✦ 前方有沙盗出没！红圈亮起时侧移躲刀，落刀后反击！', 3000);
      }

      e.hpBarSprite.visible = dToPlayer < 15 && (engaged || e.hp < e.maxHp);

      if (engaged) {
        if (!e.taunted) {
          e.taunted = true;
          const vId =
            e.archetype === 'shadow_boss' || e.archetype === 'colossus_boss'
              ? 'villain_jafar_shadow'
              : e.archetype === 'sentinel'
              ? 'villain_sentinel_roar'
              : 'villain_bandit_taunt';
          this.cb.audio.playVoice(vId);
          if (e.archetype === 'bandit' && !this.firstBanditDone) {
            this.banditApproachShown = true;
            // Fair opening grace window on first Bandit encounter so player can read HUD without immediate hit
            e.attackCooldown = Math.max(e.attackCooldown, 1.15);
            this.activeFeedbackStage = 'approach';
            this.feedbackTimer = 4.2;
            this.cb.showSubtitle('沙盗：“站住！宝物归我们！”（提示：红圈亮起时侧移，落刀后反击）', 2800);
          } else {
            this.cb.showSubtitle(
              e.archetype === 'shadow_boss'
                ? '魔导师暗影：“不自量力的小鬼！让我见识你的弯刀与秘法吧！”'
                : e.archetype === 'colossus_boss'
                ? '魔导师残响：“紫焰为盾，吾之巨像不可撼动！”'
                : e.archetype === 'bandit_leader'
                ? '沙盗头目：“赤巾哈桑在此，沙海之下不留活口！”'
                : e.archetype === 'sentinel'
                ? '黑曜石守卫：“擅闯狮窟外域者，接我黑曜石重戟！”'
                : '沙盗：“站住小子！这片沙海的宝物归我们沙盗所有！”',
              2600
            );
          }
        }

        const dirX = (this.aladdin.position.x - e.group.position.x) / Math.max(0.01, dToPlayer);
        const dirZ = (this.aladdin.position.z - e.group.position.z) / Math.max(0.01, dToPlayer);
        e.group.rotation.y = Math.atan2(dirX, dirZ);

        if (e.archetype === 'colossus_boss') {
          this.updateColossusBoss(e, dt, elapsed, dToPlayer);
        } else if (e.windupTimer > 0) {
          e.windupTimer -= dt;
          e.telegraphRing.visible = true;
          const firstTele = !this.firstBanditDone && e.archetype === 'bandit';
          e.telegraphRing.scale.setScalar((firstTele ? 1.15 : 0.96) + Math.sin(elapsed * 22) * 0.16);
          const ringMat = e.telegraphRing.material as THREE.MeshBasicMaterial;
          ringMat.color.setHex(e.windupTimer < 0.22 ? 0xffaa2c : 0xff2e4c);
          ringMat.opacity = 0.92;
          if (e.windupTimer <= 0) {
            e.telegraphRing.visible = false;
            e.attackAnimTimer = 0.35;
            e.attackCooldown =
              e.archetype === 'shadow_boss' ? 1.8 : e.archetype === 'bandit_leader' ? 2.3 : 1.5;
            drawHpBillboard(e.hpCtx, e.hpTex, e.name, e.hp, e.maxHp, false);
            if (e.archetype === 'shadow_boss') {
              this.fireEnemyMagicBolt(e);
              this.cb.audio.playMagicCast(false);
            } else if (dToPlayer < e.attackRange + 0.15) {
              this.cb.audio.playSwordSlash(e.archetype === 'bandit_leader' ? 3 : 1);
              this.damagePlayer(e.damage);
            } else {
              this.cb.audio.playSwordSlash(e.archetype === 'bandit_leader' ? 3 : 1);
              this.cb.skyAtmo.spawnDust(
                e.group.position.x + dirX * 1.3,
                e.group.position.y + 0.9,
                e.group.position.z + dirZ * 1.3,
                8,
                false
              );
              if (!this.firstBanditDone && e.archetype === 'bandit' && !this.firstDodgeShown) {
                this.firstDodgeShown = true;
                this.activeFeedbackStage = 'dodged';
                this.feedbackTimer = 2.4;
                this.cb.showSubtitle('✦ 漂亮侧移躲开落刀！趁沙盗收招破绽点击攻击反击！', 2200);
              }
            }
          }
        } else if (dToPlayer <= e.attackRange && e.attackCooldown <= 0) {
          const isFirstBanditWindup = !this.firstBanditDone && e.archetype === 'bandit' && !this.firstTelegraphShown;
          e.windupTimer = isFirstBanditWindup ? 1.25 : e.windupDuration;
          drawHpBillboard(e.hpCtx, e.hpTex, e.name, e.hp, e.maxHp, true);
          if (!this.firstBanditDone && e.archetype === 'bandit') {
            this.cb.audio.playTelegraphAlert();
            if (!this.firstTelegraphShown) {
              this.firstTelegraphShown = true;
              this.activeFeedbackStage = 'telegraph';
              this.feedbackTimer = 2.5;
              this.cb.showSubtitle('⚠ 红圈亮起！快向侧面移动躲开斩击，落刀后再反击！', 2400);
            }
          } else if (e.archetype === 'bandit_leader' || e.archetype === 'sentinel') {
            this.cb.audio.playTelegraphAlert();
          }
        } else if (dToPlayer > e.attackRange * 0.85) {
          const chaseSpd =
            e.archetype === 'bandit'
              ? 3.7
              : e.archetype === 'bandit_leader'
              ? 3.2
              : e.archetype === 'sentinel'
              ? 2.8
              : 2.2;
          e.vx += (dirX * chaseSpd - e.vx) * Math.min(1, dt * 6);
          e.vz += (dirZ * chaseSpd - e.vz) * Math.min(1, dt * 6);
        }
      } else {
        e.windupTimer = 0;
        e.telegraphRing.visible = false;
        if (e.archetype === 'colossus_boss') {
          this.resetColossusArmedState();
          e.vx *= Math.exp(-8 * dt);
          e.vz *= Math.exp(-8 * dt);
        } else if (dToHome > 0.6) {
          const hx = (e.home.x - e.group.position.x) / dToHome;
          const hz = (e.home.z - e.group.position.z) / dToHome;
          e.vx += (hx * 2.2 - e.vx) * Math.min(1, dt * 5);
          e.vz += (hz * 2.2 - e.vz) * Math.min(1, dt * 5);
          e.group.rotation.y = Math.atan2(hx, hz);
        } else {
          e.vx *= Math.exp(-8 * dt);
          e.vz *= Math.exp(-8 * dt);
        }
      }

      const previousX = e.group.position.x;
      const previousZ = e.group.position.z;
      e.group.position.x += e.vx * dt;
      e.group.position.z += e.vz * dt;
      e.vx *= Math.exp(-4 * dt);
      e.vz *= Math.exp(-4 * dt);
      resolveHorizontalCollisions(e.group.position, 0.5, this.cb.physicsWorld, false);
      if (!this.cb.canEnemyWalkAt(e.group.position.x, e.group.position.z)) {
        e.group.position.x = previousX;
        e.group.position.z = previousZ;
        e.vx = e.vz = 0;
      }
      e.group.position.y = this.cb.getWorldGroundY(e.group.position.x, e.group.position.z);

      const moveSpd = Math.hypot(e.vx, e.vz);
      const animState: AnimState =
        e.hurtFlashTimer > 0
          ? 'hurt'
          : e.attackAnimTimer > 0
          ? e.archetype === 'colossus_boss'
            ? this.colossusPhase === 2
              ? 'attack_sword_1'
              : 'attack_magic'
            : e.archetype === 'shadow_boss'
            ? 'attack_magic'
            : 'attack_sword_1'
          : moveSpd > 0.4
          ? 'walk'
          : engaged
          ? 'look_around'
          : 'idle';

      if (dToPlayer < 40) {
        animateCharacter(e.group, {
          state: animState,
          speed: moveSpd,
          attackProgress: e.attackAnimTimer > 0 ? 1 - e.attackAnimTimer / 0.35 : 0.5,
          elapsed,
          dt
        });
      }
    }

    if (this.inDangerLastFrame && !inActiveFight && !this.justDefeatedPlayer && !combatSuppressed) {
      if (this.activeFeedbackStage !== 'none' || !this.firstBanditDone) {
        this.activeFeedbackStage = 'escaped';
        this.feedbackTimer = 2.8;
        this.cb.audio.playDisengageRelief();
        this.cb.showSubtitle('✦ 已脱离危险区域，体力正在缓慢恢复。', 2400);
      }
    }
    this.inDangerLastFrame = inActiveFight;
    this.inActiveFight = inActiveFight;
    this.justDefeatedPlayer = false;

    if (inActiveFight || recovery === 'blocked') {
      this.outOfCombatTimer = 0;
    } else {
      this.outOfCombatTimer += dt;
      if (this.outOfCombatTimer > 7 && this.playerHp < this.playerMaxHp) {
        const rate = recovery === 'fountain' ? 5 : 3;
        this.playerHp = Math.min(this.playerMaxHp, this.playerHp + rate * dt);
      }
    }
  }

  public takeDrowningDamage(): boolean {
    return this.damagePlayer(10, 'drowning');
  }

  private damagePlayer(dmg: number, cause: 'combat' | 'drowning' = 'combat'): boolean {
    if (this.invulnTimer > 0) return false;
    this.playerHp = Math.max(0, this.playerHp - dmg);
    this.invulnTimer = 0.78;
    this.hurtTimer = 0.25;
    this.outOfCombatTimer = 0;
    this.cb.audio.playPlayerHurt();
    this.cb.onPlayerHurtUI();
    if (this.playerHp <= 0) {
      this.justDefeatedPlayer = true;
      this.inDangerLastFrame = false;
      this.activeFeedbackStage = 'none';
      this.feedbackTimer = 0;
      this.playerHp = this.playerMaxHp;
      this.cb.onPlayerDefeated(cause);
      return true;
    }
    return false;
  }
}
