import type { CombatAttack } from './combatSkills';

export type SpeedMode = 'idle' | 'walk' | 'jog' | 'sprint';

export class InputController {
  private keys = new Set<string>();
  private interactQueued = false;
  private jumpQueued = false;
  private sprintActive = false;
  private touchSprint = false;
  private walkHeld = false;
  private cameraPointerId: number | null = null;
  private downX = 0;
  private downY = 0;
  private downTime = 0;
  private lastX = 0;
  private lastY = 0;
  private joyX = 0;
  private joyZ = 0;
  private rawJoyX = 0;
  private rawJoyZ = 0;
  private tapQueued: { clientX: number; clientY: number } | null = null;
  private dragMoved = false;

  public yaw = 0;
  public pitch = 0.28;
  public manualOrbit = false;
  public manualOrbitCooldown = 0;
  public forceLandscapeRotated = false;
  public rubDelta = 0;
  public rubActive = false;
  public descendHeld = false;
  public ascendHeld = false;
  private attackQueued: CombatAttack | null = null;
  private switchCombatModeQueued: number | 'next' | null = null;
  private worldInputLocked = false;

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onPointerDownBound: (e: PointerEvent) => void;
  private readonly onPointerMoveBound: (e: PointerEvent) => void;
  private readonly onPointerUpBound: (e: PointerEvent) => void;

  constructor(private readonly domElement: HTMLElement) {
    this.onKeyDownBound = (e) => {
      const code = e.code;
      if (this.worldInputLocked) return;
      this.keys.add(code);
      if (code === 'KeyE' && !e.repeat) {
        this.interactQueued = true;
      }
      if (code === 'Space') {
        if (!e.repeat) this.jumpQueued = true;
        this.ascendHeld = true;
      }
      if (code === 'ShiftLeft' || code === 'ShiftRight') {
        this.sprintActive = true;
      }
      if (code === 'AltLeft' || code === 'AltRight') {
        this.walkHeld = true;
      }
      if (code === 'KeyC' || code === 'KeyQ' || code === 'ControlLeft' || code === 'ControlRight') {
        this.descendHeld = true;
      }
      if ((code === 'KeyJ' || code === 'KeyX') && !e.repeat) {
        this.queueAttack();
      }
      if (code === 'KeyU' && !e.repeat) this.queueAttack('quick');
      if (code === 'KeyI' && !e.repeat) this.queueAttack('heavy');
      if ((code === 'KeyK' || code === 'Tab') && !e.repeat) {
        if (code === 'Tab') e.preventDefault();
        this.switchCombatModeQueued = 'next';
      }
      if (code === 'Digit1' && !e.repeat) this.switchCombatModeQueued = 0;
      if (code === 'Digit2' && !e.repeat) this.switchCombatModeQueued = 1;
      if (code === 'Digit3' && !e.repeat) this.switchCombatModeQueued = 2;
    };
    this.onKeyUpBound = (e) => {
      const code = e.code;
      this.keys.delete(code);
      if (code === 'Space') this.ascendHeld = false;
      if (code === 'ShiftLeft' || code === 'ShiftRight') this.sprintActive = false;
      if (code === 'AltLeft' || code === 'AltRight') this.walkHeld = false;
      if (code === 'KeyC' || code === 'KeyQ' || code === 'ControlLeft' || code === 'ControlRight') {
        this.descendHeld = false;
      }
    };
    this.onPointerDownBound = (e) => {
      if (this.rubActive) {
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        return;
      }
      if (this.worldInputLocked) return;
      if (e.target !== this.domElement) return;
      if (this.cameraPointerId === null) {
        this.cameraPointerId = e.pointerId;
        this.downX = e.clientX;
        this.downY = e.clientY;
        this.downTime = performance.now();
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        this.dragMoved = false;
      }
    };
    this.onPointerMoveBound = (e) => {
      const sdx = e.clientX - this.lastX;
      const sdy = e.clientY - this.lastY;
      const dx = this.forceLandscapeRotated ? sdy : sdx;
      const dy = this.forceLandscapeRotated ? -sdx : sdy;
      if (this.rubActive) {
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        if (Math.abs(dx) + Math.abs(dy) < 220) {
          this.rubDelta += Math.abs(dx) + Math.abs(dy) * 0.35;
        }
        return;
      }
      if (this.worldInputLocked) return;
      if (this.cameraPointerId === e.pointerId) {
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        if (Math.hypot(e.clientX - this.downX, e.clientY - this.downY) > 5) {
          this.dragMoved = true;
          this.manualOrbit = true;
          this.manualOrbitCooldown = 2.2;
        }
        this.yaw -= dx * 0.0044;
        this.pitch = Math.max(-0.22, Math.min(0.88, this.pitch + dy * 0.0036));
      }
    };
    this.onPointerUpBound = (e) => {
      if (this.cameraPointerId === e.pointerId) {
        const moveDist = Math.hypot(e.clientX - this.downX, e.clientY - this.downY);
        const dt = performance.now() - this.downTime;
        if (!this.rubActive && moveDist < 10 && dt < 320 && e.target === this.domElement) {
          this.tapQueued = { clientX: e.clientX, clientY: e.clientY };
        }
        this.cameraPointerId = null;
      }
    };

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    domElement.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    window.addEventListener('pointercancel', this.onPointerUpBound);
  }

  public setJoystickVector(x: number, z: number): void {
    this.rawJoyX = Math.max(-1, Math.min(1, x));
    this.rawJoyZ = Math.max(-1, Math.min(1, z));
  }

  public update(dt: number): void {
    if (!this.isCameraDragging() && this.manualOrbitCooldown > 0) {
      this.manualOrbitCooldown = Math.max(0, this.manualOrbitCooldown - dt);
    }
    const rawMag = Math.hypot(this.rawJoyX, this.rawJoyZ);
    if (rawMag < 0.001) {
      const decay = 1 - Math.exp(-24 * dt);
      this.joyX += (0 - this.joyX) * decay;
      this.joyZ += (0 - this.joyZ) * decay;
      if (Math.hypot(this.joyX, this.joyZ) < 0.005) {
        this.joyX = 0;
        this.joyZ = 0;
      }
    } else {
      const alpha = 1 - Math.exp(-10.5 * dt);
      this.joyX += (this.rawJoyX - this.joyX) * alpha;
      this.joyZ += (this.rawJoyZ - this.joyZ) * alpha;
    }
  }

  public setTouchSprint(active: boolean): void {
    this.touchSprint = active;
  }

  public toggleTouchSprint(): boolean {
    this.touchSprint = !this.touchSprint;
    return this.touchSprint;
  }

  public isTouchSprint(): boolean {
    return this.touchSprint;
  }

  public setWorldInputLocked(locked: boolean): void {
    if (this.worldInputLocked === locked) return;
    this.worldInputLocked = locked;
    if (locked) {
      this.clearTransientInputs();
    }
  }

  public isWorldInputLocked(): boolean {
    return this.worldInputLocked;
  }

  public clearTransientInputs(): void {
    this.keys.clear();
    this.interactQueued = false;
    this.jumpQueued = false;
    this.attackQueued = null;
    this.switchCombatModeQueued = null;
    this.tapQueued = null;
    this.descendHeld = false;
    this.ascendHeld = false;
    this.sprintActive = false;
    this.touchSprint = false;
    this.walkHeld = false;
    this.rawJoyX = 0;
    this.rawJoyZ = 0;
    this.joyX = 0;
    this.joyZ = 0;
    this.cameraPointerId = null;
    this.dragMoved = false;
  }

  public getMoveVector(): { x: number; z: number } {
    if (this.worldInputLocked) return { x: 0, z: 0 };
    let x = this.joyX;
    let z = this.joyZ;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }
    return { x, z };
  }

  public isSprinting(): boolean {
    if (this.worldInputLocked) return false;
    return this.sprintActive || this.touchSprint;
  }

  public isSlowWalk(): boolean {
    if (this.worldInputLocked) return false;
    return this.walkHeld;
  }

  public getDesiredSpeedMode(): { mode: SpeedMode; move: { x: number; z: number }; mag: number } {
    const move = this.getMoveVector();
    const mag = Math.hypot(move.x, move.z);
    if (mag <= 0.05) {
      return { mode: 'idle', move, mag };
    }
    if (this.isSprinting()) {
      return { mode: 'sprint', move, mag };
    }
    const joyMag = Math.hypot(this.joyX, this.joyZ);
    const keyMoving =
      this.keys.has('KeyW') ||
      this.keys.has('ArrowUp') ||
      this.keys.has('KeyS') ||
      this.keys.has('ArrowDown') ||
      this.keys.has('KeyA') ||
      this.keys.has('ArrowLeft') ||
      this.keys.has('KeyD') ||
      this.keys.has('ArrowRight');
    if (this.walkHeld || (!keyMoving && joyMag > 0.05 && joyMag < 0.48)) {
      return { mode: 'walk', move, mag };
    }
    return { mode: 'jog', move, mag };
  }

  public consumeInteract(): boolean {
    if (this.worldInputLocked || !this.interactQueued) {
      this.interactQueued = false;
      return false;
    }
    this.interactQueued = false;
    return true;
  }

  public queueInteract(): void {
    if (this.worldInputLocked) return;
    this.interactQueued = true;
  }

  public consumeJump(): boolean {
    if (this.worldInputLocked || !this.jumpQueued) {
      this.jumpQueued = false;
      return false;
    }
    this.jumpQueued = false;
    return true;
  }

  public queueJump(): void {
    if (this.worldInputLocked) return;
    this.jumpQueued = true;
  }

  public queueAttack(attack: CombatAttack = 'normal'): void {
    if (this.worldInputLocked) return;
    this.attackQueued = attack;
  }

  public consumeAttack(): CombatAttack | null {
    const attack = this.worldInputLocked ? null : this.attackQueued;
    this.attackQueued = null;
    return attack;
  }

  public queueSwitchCombatMode(mode: number | 'next' = 'next'): void {
    if (this.worldInputLocked) return;
    this.switchCombatModeQueued = mode;
  }

  public consumeSwitchCombatMode(): number | 'next' | null {
    if (this.worldInputLocked) {
      this.switchCombatModeQueued = null;
      return null;
    }
    const val = this.switchCombatModeQueued;
    this.switchCombatModeQueued = null;
    return val;
  }

  public consumeTap(): { clientX: number; clientY: number } | null {
    if (this.worldInputLocked) {
      this.tapQueued = null;
      return null;
    }
    const t = this.tapQueued;
    this.tapQueued = null;
    return t;
  }

  public consumeRubDelta(): number {
    const val = this.rubDelta;
    this.rubDelta = 0;
    return val;
  }

  public isCameraDragging(): boolean {
    return this.cameraPointerId !== null && this.dragMoved;
  }

  public resetCamera(yaw = 0, pitch = 0.28): void {
    this.yaw = yaw;
    this.pitch = pitch;
    this.manualOrbit = false;
    this.manualOrbitCooldown = 0;
    this.rawJoyX = 0;
    this.rawJoyZ = 0;
    this.joyX = 0;
    this.joyZ = 0;
    this.dragMoved = false;
    this.interactQueued = false;
    this.jumpQueued = false;
    this.tapQueued = null;
    this.rubDelta = 0;
    this.cameraPointerId = null;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    this.domElement.removeEventListener('pointerdown', this.onPointerDownBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    window.removeEventListener('pointercancel', this.onPointerUpBound);
  }
}
