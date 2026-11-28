import * as THREE from 'three';
import { animateCharacter, type AnimState } from '../core/animator';
import { createAladdinMesh } from '../core/builders';
import { loadModelOrFallback, type RigData } from '../core/modelLoader';
import { resolveHorizontalCollisions, type CharacterBody, type PhysicsWorld } from '../core/physics';
import type { CombatMode } from '../core/types';
import type { ProceduralAudio } from '../core/audio';
import type { SkyAndAtmosphere } from './SkyAndAtmosphere';

export type EnemyArchetype = 'bandit' | 'sentinel' | 'shadow_boss';

export interface CombatCallbacks {
  getWorldGroundY: (x: number, z: number) => number;
  physicsWorld: PhysicsWorld;
  audio: ProceduralAudio;
  skyAtmo: SkyAndAtmosphere;
  showSubtitle: (text: string, durationMs?: number) => void;
  grantReward: (gold: number, exp: number) => void;
  onPlayerHurtUI: () => void;
  onPlayerDefeated: () => void;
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
}

interface ActiveProjectile {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  life: number;
  fromPlayer: boolean;
  damage: number;
  radius: number;
  isNova?: boolean;
}

const MODE_ORDER: CombatMode[] = ['scimitar', 'unarmed', 'magic'];

export function createScimitarMesh(): THREE.Group {
  const sword = new THREE.Group();
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xf4c356,
    metalness: 0.85,
    roughness: 0.22
  });
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0xe2f4ff,
    metalness: 0.88,
    roughness: 0.16,
    emissive: 0x1c4a6b,
    emissiveIntensity: 0.28
  });

  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.15, 8), goldMat);
  grip.position.y = 0.04;
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.024, 0.036), goldMat);
  guard.position.y = 0.12;

  const lowerBlade = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.36, 0.012), bladeMat);
  lowerBlade.position.set(0, 0.31, 0);
  const upperBlade = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.28, 0.01), bladeMat);
  upperBlade.position.set(0, 0.60, 0.055);
  upperBlade.rotation.x = 0.34;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.14, 4), bladeMat);
  tip.position.set(0, 0.77, 0.12);
  tip.rotation.x = 0.5;

  sword.add(grip, guard, lowerBlade, upperBlade, tip);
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
  ctx.fillText(label, 128, 28);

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
  private currentSwingState: AnimState | null = null;
  private enemies: EnemyEntity[] = [];
  private vfxList: ActiveSlashVfx[] = [];
  private projectiles: ActiveProjectile[] = [];
  private scimitarMesh: THREE.Group;
  private magicCrystal: THREE.Mesh;
  private scimitarAttached = false;
  private shadowBossActiveFn: () => boolean = () => true;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly aladdin: THREE.Group,
    private readonly body: CharacterBody,
    private readonly cb: CombatCallbacks
  ) {
    this.scimitarMesh = createScimitarMesh();
    this.magicCrystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.085, 0),
      new THREE.MeshBasicMaterial({ color: 0x5effef, transparent: true, opacity: 0.9 })
    );
    this.attachHandGear();
    this.syncHandGearVisibility();
  }

  private attachHandGear(): void {
    const rig = this.aladdin.userData.rig as RigData | undefined;
    const rHand = rig?.bones['R_Hand'];
    if (rHand) {
      this.scimitarMesh.position.set(0.02, 0.04, 0.02);
      this.scimitarMesh.rotation.set(Math.PI * 0.48, 0, -0.15);
      rHand.add(this.scimitarMesh);
      this.magicCrystal.position.set(0, 0.08, 0.02);
      rHand.add(this.magicCrystal);
      this.scimitarAttached = true;
    } else if (!this.scimitarAttached) {
      this.scimitarMesh.position.set(0.32, 0.95, 0.25);
      this.scimitarMesh.rotation.set(Math.PI * 0.35, 0, 0);
      this.aladdin.add(this.scimitarMesh);
      this.magicCrystal.position.set(0.32, 1.0, 0.22);
      this.aladdin.add(this.magicCrystal);
    }
  }

  public syncHandGearVisibility(): void {
    if (!this.scimitarAttached && (this.aladdin.userData.rig as RigData | undefined)?.bones['R_Hand']) {
      this.scimitarMesh.parent?.remove(this.scimitarMesh);
      this.magicCrystal.parent?.remove(this.magicCrystal);
      this.attachHandGear();
    }
    const showAttackGear = this.attackTimer > 0 || this.comboWindowTimer > 0;
    this.scimitarMesh.visible = this.mode === 'scimitar' && showAttackGear;
    this.magicCrystal.visible = this.mode === 'magic';
  }

  public setShadowBossEnabledCheck(fn: () => boolean): void {
    this.shadowBossActiveFn = fn;
  }

  public cycleMode(explicitIdx?: number): CombatMode {
    const nextIdx =
      typeof explicitIdx === 'number'
        ? Math.max(0, Math.min(MODE_ORDER.length - 1, explicitIdx))
        : (MODE_ORDER.indexOf(this.mode) + 1) % MODE_ORDER.length;
    this.mode = MODE_ORDER[nextIdx];
    this.comboStep = 0;
    this.comboWindowTimer = 0;
    this.syncHandGearVisibility();
    const labels: Record<CombatMode, string> = {
      scimitar: '⚔ 切换战斗流派：【皇家弯刀三连斩】',
      unarmed: '👊 切换战斗流派：【疾风赤手格斗】',
      magic: '✦ 切换战斗流派：【星夜奥术秘法】'
    };
    this.cb.audio.playChime(1.6 + nextIdx * 0.4);
    this.cb.showSubtitle(labels[this.mode], 2000);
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
        new THREE.RingGeometry(0.85, 1.15, 24),
        new THREE.MeshBasicMaterial({ color: 0xff3b52, transparent: true, opacity: 0.78, side: THREE.DoubleSide })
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

  public healFull(): void {
    this.playerHp = this.playerMaxHp;
  }

  public triggerAttack(): boolean {
    if (this.attackTimer > 0.08) return false;

    const rangeMax = this.mode === 'magic' ? 16 : 8.5;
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

    this.comboStep = this.comboWindowTimer > 0 ? (this.comboStep % 3) + 1 : 1;
    this.attackDuration = this.mode === 'magic' ? 0.38 : this.mode === 'unarmed' ? 0.30 : 0.34;
    this.attackTimer = this.attackDuration;
    this.comboWindowTimer = 0.85;
    this.attackHitApplied = false;

    // Slight forward combat lunge
    const fwdX = Math.sin(this.aladdin.rotation.y);
    const fwdZ = Math.cos(this.aladdin.rotation.y);
    const lunge = this.mode === 'magic' ? 1.5 : this.comboStep === 3 ? 6.2 : 4.2;
    this.body.vx += fwdX * lunge;
    this.body.vz += fwdZ * lunge;

    if (this.mode === 'scimitar') {
      this.currentSwingState =
        this.comboStep === 1 ? 'attack_sword_1' : this.comboStep === 2 ? 'attack_sword_2' : 'attack_sword_3';
      this.cb.audio.playSwordSlash(this.comboStep);
      this.spawnSlashVfx(this.comboStep === 3 ? 'spin' : 'arc', 0xffdb78);
    } else if (this.mode === 'unarmed') {
      this.currentSwingState =
        this.comboStep === 1 ? 'attack_unarmed_1' : this.comboStep === 2 ? 'attack_unarmed_2' : 'attack_unarmed_3';
      this.cb.audio.playPunchImpact(this.comboStep === 3);
      this.spawnSlashVfx(this.comboStep === 3 ? 'spin' : 'ring', 0xff9e44);
    } else {
      this.currentSwingState = 'attack_magic';
      this.cb.audio.playMagicCast(this.comboStep === 3);
      if (this.comboStep === 3) {
        this.spawnSlashVfx('spin', 0x52f2ff);
      }
      this.fireMagicProjectile(this.comboStep === 3);
    }

    this.syncHandGearVisibility();
    return true;
  }

  private spawnSlashVfx(kind: 'arc' | 'spin' | 'ring', colorHex: number): void {
    const geo =
      kind === 'arc'
        ? new THREE.RingGeometry(0.95, 2.05, 18, 1, -Math.PI * 0.45, Math.PI * 0.9)
        : kind === 'spin'
        ? new THREE.RingGeometry(1.15, 2.75, 28)
        : new THREE.RingGeometry(0.4, 1.05, 20);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(this.aladdin.position);
    mesh.position.y += 1.05;
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = this.aladdin.rotation.y - Math.PI * 0.5;
    if (this.comboStep === 2 && kind === 'arc') {
      mesh.rotation.y = 0.28;
    } else if (this.comboStep === 1 && kind === 'arc') {
      mesh.rotation.y = -0.22;
    }
    this.scene.add(mesh);
    this.vfxList.push({
      mesh,
      age: 0,
      life: kind === 'spin' ? 0.34 : 0.24,
      expandRate: kind === 'ring' ? 4.8 : 2.6,
      spinSpeed: kind === 'spin' ? 12 : 4
    });
  }

  private fireMagicProjectile(isNova: boolean): void {
    const dir = new THREE.Vector3(Math.sin(this.aladdin.rotation.y), 0, Math.cos(this.aladdin.rotation.y)).normalize();
    const projMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(isNova ? 0.38 : 0.22, 0),
      new THREE.MeshBasicMaterial({ color: isNova ? 0xffe478 : 0x52f2ff })
    );
    projMesh.position.copy(this.aladdin.position).add(new THREE.Vector3(dir.x * 0.8, 1.15, dir.z * 0.8));
    this.scene.add(projMesh);
    this.projectiles.push({
      mesh: projMesh,
      vel: dir.multiplyScalar(isNova ? 18 : 22),
      age: 0,
      life: 1.0,
      fromPlayer: true,
      damage: isNova ? 38 : 24,
      radius: isNova ? 4.2 : 1.65,
      isNova
    });
  }

  private fireEnemyMagicBolt(enemy: EnemyEntity): void {
    const dir = new THREE.Vector3().subVectors(this.aladdin.position, enemy.group.position);
    dir.y = 0;
    if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
    dir.normalize();
    const bolt = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.24, 0),
      new THREE.MeshBasicMaterial({ color: 0xd452ff })
    );
    bolt.position.copy(enemy.group.position).add(new THREE.Vector3(dir.x * 0.7, 1.25, dir.z * 0.7));
    this.scene.add(bolt);
    this.projectiles.push({
      mesh: bolt,
      vel: dir.multiplyScalar(13.5),
      age: 0,
      life: 1.4,
      fromPlayer: false,
      damage: enemy.damage,
      radius: 1.0
    });
  }

  private applyPlayerMeleeHit(): void {
    const isSpin = this.comboStep === 3;
    const reach = this.mode === 'scimitar' ? (isSpin ? 3.35 : 2.95) : isSpin ? 2.75 : 2.35;
    const dmg =
      this.mode === 'scimitar' ? (isSpin ? 38 : 26) : this.mode === 'unarmed' ? (isSpin ? 32 : 21) : 22;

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
        if (dot < 0.15) continue;
      }
      this.damageEnemy(e, dmg, isSpin, dx, dz, d);
    }
  }

  private damageEnemy(e: EnemyEntity, dmg: number, crit: boolean, dx: number, dz: number, d: number): void {
    e.hp = Math.max(0, e.hp - dmg);
    e.hurtFlashTimer = 0.22;
    // Interrupt enemy windup with heavy hit or unarmed strike
    if (crit || this.mode === 'unarmed') {
      e.windupTimer = 0;
      e.telegraphRing.visible = false;
    }
    if (d > 0.1) {
      const knock = crit ? 6.5 : 3.8;
      e.vx += (dx / d) * knock;
      e.vz += (dz / d) * knock;
    }
    this.cb.audio.playEnemyHit(crit);
    this.cb.skyAtmo.spawnDust(e.group.position.x, e.group.position.y + 1.0, e.group.position.z, crit ? 12 : 7, crit);
    drawHpBillboard(e.hpCtx, e.hpTex, e.name, e.hp, e.maxHp, false);

    if (e.hp <= 0) {
      e.dead = true;
      e.respawnTimer = e.archetype === 'shadow_boss' ? 999999 : 45;
      e.group.visible = false;
      e.telegraphRing.visible = false;
      this.cb.skyAtmo.spawnDust(e.group.position.x, e.group.position.y + 1.1, e.group.position.z, 18, true);
      if (e.archetype === 'shadow_boss') {
        this.cb.audio.playVictoryFanfare();
        this.cb.audio.playVoice('aladdin_combat_win');
        this.cb.grantReward(120, 100);
      } else {
        this.cb.audio.playChime(2.6);
        this.cb.grantReward(e.archetype === 'sentinel' ? 40 : 25, e.archetype === 'sentinel' ? 35 : 22);
      }
      this.cb.onEnemyDefeated(e.archetype);
    }
  }

  public getActiveAnimOverride(): { state: AnimState; progress: number } | null {
    if (this.attackTimer > 0 && this.currentSwingState) {
      const p = 1 - Math.max(0, Math.min(1, this.attackTimer / Math.max(0.05, this.attackDuration)));
      return { state: this.currentSwingState, progress: p };
    }
    if (this.hurtTimer > 0) {
      return { state: 'hurt', progress: 0.5 };
    }
    return null;
  }

  public getClosestActiveBoss(): { name: string; hp: number; maxHp: number } | null {
    for (const e of this.enemies) {
      if (e.dead || !e.enabled() || e.archetype !== 'shadow_boss') continue;
      if (this.aladdin.position.distanceTo(e.group.position) < 22) {
        return { name: e.name, hp: e.hp, maxHp: e.maxHp };
      }
    }
    return null;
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

  public update(dt: number, elapsed: number, combatSuppressed: boolean): void {
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    this.comboWindowTimer = Math.max(0, this.comboWindowTimer - dt);

    if (this.attackTimer > 0) {
      this.attackTimer = Math.max(0, this.attackTimer - dt);
      if (!this.attackHitApplied && this.mode !== 'magic' && this.attackTimer <= this.attackDuration * 0.72) {
        this.attackHitApplied = true;
        this.applyPlayerMeleeHit();
      }
      if (this.attackTimer <= 0) {
        this.currentSwingState = null;
      }
    }

    this.syncHandGearVisibility();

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
      v.mesh.scale.setScalar(1 + v.age * v.expandRate);
      v.mesh.rotation.z += dt * v.spinSpeed;
      (v.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.88 * (1 - t));
    }

    // Update magic projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.age += dt;
      pr.mesh.position.addScaledVector(pr.vel, dt);
      pr.mesh.rotation.y += dt * 9;
      pr.mesh.rotation.x += dt * 6;
      let hit = false;

      if (pr.fromPlayer) {
        for (const e of this.enemies) {
          if (e.dead || !e.enabled()) continue;
          const dx = e.group.position.x - pr.mesh.position.x;
          const dz = e.group.position.z - pr.mesh.position.z;
          const d = Math.hypot(dx, dz);
          if (d < pr.radius) {
            this.damageEnemy(e, pr.damage, Boolean(pr.isNova), dx, dz, d);
            hit = true;
            if (!pr.isNova) break;
          }
        }
      } else if (!combatSuppressed && this.invulnTimer <= 0) {
        const dPlayer = Math.hypot(this.aladdin.position.x - pr.mesh.position.x, this.aladdin.position.z - pr.mesh.position.z);
        if (dPlayer < 1.15 && Math.abs(this.aladdin.position.y + 0.9 - pr.mesh.position.y) < 1.35) {
          this.damagePlayer(pr.damage);
          hit = true;
        }
      }

      if (hit || pr.age >= pr.life) {
        this.scene.remove(pr.mesh);
        pr.mesh.geometry.dispose();
        (pr.mesh.material as THREE.Material).dispose();
        this.projectiles.splice(i, 1);
      }
    }

    let inActiveFight = false;
    for (const e of this.enemies) {
      if (e.dead) {
        e.respawnTimer -= dt;
        if (e.respawnTimer <= 0 && e.archetype !== 'shadow_boss') {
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
      const dToHome = Math.hypot(e.home.x - e.group.position.x, e.home.z - e.group.position.z);
      const engaged = !combatSuppressed && dToPlayer < e.aggroRadius && dToHome < e.leashRadius;
      if (engaged) inActiveFight = true;

      e.hpBarSprite.visible = dToPlayer < 15 && (engaged || e.hp < e.maxHp);

      if (engaged) {
        if (!e.taunted) {
          e.taunted = true;
          const vId =
            e.archetype === 'shadow_boss'
              ? 'villain_jafar_shadow'
              : e.archetype === 'sentinel'
              ? 'villain_sentinel_roar'
              : 'villain_bandit_taunt';
          this.cb.audio.playVoice(vId);
          this.cb.showSubtitle(
            e.archetype === 'shadow_boss'
              ? '魔导师暗影：“不自量力的小鬼！让我见识你的弯刀与秘法吧！”'
              : e.archetype === 'sentinel'
              ? '黑曜石守卫：“擅闯狮窟外域者，接我黑曜石重戟！”'
              : '沙盗：“站住小子！这片沙海的宝物归我们沙盗所有！”',
            2600
          );
        }

        const dirX = (this.aladdin.position.x - e.group.position.x) / Math.max(0.01, dToPlayer);
        const dirZ = (this.aladdin.position.z - e.group.position.z) / Math.max(0.01, dToPlayer);
        e.group.rotation.y = Math.atan2(dirX, dirZ);

        if (e.windupTimer > 0) {
          e.windupTimer -= dt;
          e.telegraphRing.visible = true;
          e.telegraphRing.scale.setScalar(0.9 + Math.sin(elapsed * 22) * 0.14);
          if (e.windupTimer <= 0) {
            e.telegraphRing.visible = false;
            e.attackAnimTimer = 0.35;
            e.attackCooldown = e.archetype === 'shadow_boss' ? 1.8 : 1.5;
            drawHpBillboard(e.hpCtx, e.hpTex, e.name, e.hp, e.maxHp, false);
            if (e.archetype === 'shadow_boss') {
              this.fireEnemyMagicBolt(e);
              this.cb.audio.playMagicCast(false);
            } else if (dToPlayer < e.attackRange + 0.55) {
              this.cb.audio.playSwordSlash(1);
              this.damagePlayer(e.damage);
            }
          }
        } else if (dToPlayer <= e.attackRange && e.attackCooldown <= 0) {
          e.windupTimer = e.windupDuration;
          drawHpBillboard(e.hpCtx, e.hpTex, e.name, e.hp, e.maxHp, true);
        } else if (dToPlayer > e.attackRange * 0.85) {
          const chaseSpd = e.archetype === 'bandit' ? 3.7 : e.archetype === 'sentinel' ? 2.8 : 2.2;
          e.vx += (dirX * chaseSpd - e.vx) * Math.min(1, dt * 6);
          e.vz += (dirZ * chaseSpd - e.vz) * Math.min(1, dt * 6);
        }
      } else {
        e.windupTimer = 0;
        e.telegraphRing.visible = false;
        if (dToHome > 0.6) {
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

      e.group.position.x += e.vx * dt;
      e.group.position.z += e.vz * dt;
      e.vx *= Math.exp(-4 * dt);
      e.vz *= Math.exp(-4 * dt);
      resolveHorizontalCollisions(e.group.position, 0.5, this.cb.physicsWorld, false);
      e.group.position.y = this.cb.getWorldGroundY(e.group.position.x, e.group.position.z);

      const moveSpd = Math.hypot(e.vx, e.vz);
      const animState: AnimState =
        e.hurtFlashTimer > 0
          ? 'hurt'
          : e.attackAnimTimer > 0
          ? e.archetype === 'shadow_boss'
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

    if (inActiveFight) {
      this.outOfCombatTimer = 0;
    } else {
      this.outOfCombatTimer += dt;
      if (this.outOfCombatTimer > 4.5 && this.playerHp < this.playerMaxHp) {
        this.playerHp = Math.min(this.playerMaxHp, this.playerHp + 9 * dt);
      }
    }
  }

  private damagePlayer(dmg: number): void {
    if (this.invulnTimer > 0) return;
    this.playerHp = Math.max(0, this.playerHp - dmg);
    this.invulnTimer = 0.78;
    this.hurtTimer = 0.25;
    this.outOfCombatTimer = 0;
    this.cb.audio.playPlayerHurt();
    this.cb.onPlayerHurtUI();
    if (this.playerHp <= 0) {
      this.playerHp = this.playerMaxHp;
      this.cb.onPlayerDefeated();
    }
  }
}
