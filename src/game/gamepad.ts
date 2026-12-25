export const GP_BTN = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  SELECT: 8,
  START: 9,
  L3: 10,
  R3: 11,
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15,
} as const;

export type GamepadButtonId = (typeof GP_BTN)[keyof typeof GP_BTN];

export type GamepadFamily = 'xbox' | 'playstation' | 'nintendo' | 'generic';

export type RumblePreset = 'click' | 'build' | 'demolish' | 'error' | 'levelup';

export interface GamepadLabels {
  family: GamepadFamily;
  confirm: string;
  cancel: string;
  rotate: string;
  category: string;
  lb: string;
  rb: string;
  lt: string;
  rt: string;
  start: string;
  select: string;
  l3: string;
  r3: string;
}

export function detectGamepadFamily(id: string): GamepadFamily {
  const lower = id.toLowerCase();
  if (
    lower.includes('dualsense') ||
    lower.includes('dualshock') ||
    lower.includes('playstation') ||
    lower.includes('wireless controller') ||
    lower.includes('054c')
  ) {
    return 'playstation';
  }
  if (
    lower.includes('nintendo') ||
    lower.includes('pro controller') ||
    lower.includes('joy-con') ||
    lower.includes('057e')
  ) {
    return 'nintendo';
  }
  if (
    lower.includes('xbox') ||
    lower.includes('xinput') ||
    lower.includes('045e') ||
    lower.includes('steam')
  ) {
    return 'xbox';
  }
  return 'generic';
}

export function getGamepadLabels(family: GamepadFamily): GamepadLabels {
  if (family === 'playstation') {
    return {
      family,
      confirm: '✕',
      cancel: '○',
      rotate: '□',
      category: '△',
      lb: 'L1',
      rb: 'R1',
      lt: 'L2',
      rt: 'R2',
      start: 'Options',
      select: 'Create',
      l3: 'L3',
      r3: 'R3',
    };
  }
  if (family === 'nintendo') {
    return {
      family,
      confirm: 'B',
      cancel: 'A',
      rotate: 'Y',
      category: 'X',
      lb: 'L',
      rb: 'R',
      lt: 'ZL',
      rt: 'ZR',
      start: '+',
      select: '−',
      l3: 'L3',
      r3: 'R3',
    };
  }
  return {
    family,
    confirm: 'A',
    cancel: 'B',
    rotate: 'X',
    category: 'Y',
    lb: 'LB',
    rb: 'RB',
    lt: 'LT',
    rt: 'RT',
    start: 'Menu',
    select: 'View',
    l3: 'L3',
    r3: 'R3',
  };
}

export interface GamepadFrame {
  connected: boolean;
  id: string;
  family: GamepadFamily;
  anyInput: boolean;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  navUp: boolean;
  navDown: boolean;
  navLeft: boolean;
  navRight: boolean;
  justPressed: (btn: GamepadButtonId) => boolean;
  isHeld: (btn: GamepadButtonId) => boolean;
  justRepeated: (btn: GamepadButtonId) => boolean;
}

const BUTTON_COUNT = 16;
const STICK_DEADZONE = 0.18;
const DIGITAL_STICK_THRESHOLD = 0.56;
const REPEAT_INITIAL_DELAY = 0.34;
const REPEAT_INTERVAL = 0.11;

function applyRadialDeadzone(rawX: number, rawY: number, deadzone: number): { x: number; y: number } {
  const mag = Math.hypot(rawX, rawY);
  if (mag <= deadzone) return { x: 0, y: 0 };
  const normalized = Math.min(1, (mag - deadzone) / (1 - deadzone));
  // Smooth hybrid curve: gentle precision near center, brisk speed at full tilt
  const curved = normalized * (0.45 + 0.55 * normalized);
  return {
    x: (rawX / mag) * curved,
    y: (rawY / mag) * curved,
  };
}

function isButtonPressed(gp: Gamepad, idx: number): boolean {
  const b = gp.buttons[idx];
  if (!b) return false;
  return b.pressed || b.value > 0.5;
}

function hasAnyButtonPressed(gp: Gamepad): boolean {
  for (let i = 0; i < BUTTON_COUNT; i++) {
    if (isButtonPressed(gp, i)) return true;
  }
  return false;
}

function finiteAxis(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export class GamepadManager {
  private prevPressed: boolean[] = new Array(BUTTON_COUNT).fill(false);
  private holdTimers: number[] = new Array(BUTTON_COUNT).fill(0);
  private repeatFired: boolean[] = new Array(BUTTON_COUNT).fill(false);

  private stickPrev = { up: false, down: false, left: false, right: false };
  private stickTimers = { up: 0, down: 0, left: 0, right: 0 };

  private activeIndex: number | null = null;
  private activeKey: string | null = null;

  private adoptGamepad(gp: Gamepad): Gamepad {
    const key = `${gp.index}:${gp.id}`;
    if (key !== this.activeKey) {
      // Troca de controle: zera edge-state/timers para botão segurado no
      // controle antigo não virar input fantasma (ou repeat preso) no novo.
      if (this.activeKey !== null) this.reset();
      this.activeKey = key;
      this.activeIndex = gp.index;
    }
    return gp;
  }

  public getPrimaryGamepad(): Gamepad | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return null;
    }
    const pads = navigator.getGamepads();
    if (!pads) return null;

    if (this.activeIndex !== null) {
      const current = pads[this.activeIndex];
      if (current && current.connected) {
        // Outro controle apertando botão assume: o primeiro conectado não
        // vence para sempre se o jogador trocou de controle.
        if (!hasAnyButtonPressed(current)) {
          for (let i = 0; i < pads.length; i++) {
            const other = pads[i];
            if (other && other.connected && i !== this.activeIndex && hasAnyButtonPressed(other)) {
              return this.adoptGamepad(other);
            }
          }
        }
        return this.adoptGamepad(current);
      }
    }

    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (gp && gp.connected) {
        return this.adoptGamepad(gp);
      }
    }
    this.activeIndex = null;
    this.activeKey = null;
    return null;
  }

  public reset(): void {
    this.prevPressed.fill(false);
    this.holdTimers.fill(0);
    this.repeatFired.fill(false);
    this.stickPrev = { up: false, down: false, left: false, right: false };
    this.stickTimers = { up: 0, down: 0, left: 0, right: 0 };
  }

  public poll(dt: number): GamepadFrame {
    // dt inválido (NaN/negativo/aba suspensa) não pode travar nem disparar
    // repeats: clamp para um frame plausível.
    const safeDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0;
    const gp = this.getPrimaryGamepad();
    if (!gp) {
      this.reset();
      return {
        connected: false,
        id: '',
        family: 'generic',
        anyInput: false,
        lx: 0,
        ly: 0,
        rx: 0,
        ry: 0,
        navUp: false,
        navDown: false,
        navLeft: false,
        navRight: false,
        justPressed: () => false,
        isHeld: () => false,
        justRepeated: () => false,
      };
    }

    const currPressed: boolean[] = new Array(BUTTON_COUNT).fill(false);
    const edgePressed: boolean[] = new Array(BUTTON_COUNT).fill(false);
    const repeated: boolean[] = new Array(BUTTON_COUNT).fill(false);
    let anyBtn = false;

    for (let i = 0; i < BUTTON_COUNT; i++) {
      const down = isButtonPressed(gp, i);
      currPressed[i] = down;
      if (down) {
        anyBtn = true;
        if (!this.prevPressed[i]) {
          edgePressed[i] = true;
          repeated[i] = true;
          this.holdTimers[i] = 0;
          this.repeatFired[i] = false;
        } else {
          this.holdTimers[i] += safeDt;
          const threshold = this.repeatFired[i] ? REPEAT_INTERVAL : REPEAT_INITIAL_DELAY;
          if (this.holdTimers[i] >= threshold) {
            this.holdTimers[i] = 0;
            this.repeatFired[i] = true;
            repeated[i] = true;
          }
        }
      } else {
        this.holdTimers[i] = 0;
        this.repeatFired[i] = false;
      }
      this.prevPressed[i] = down;
    }

    const rawLx = finiteAxis(gp.axes[0]);
    const rawLy = finiteAxis(gp.axes[1]);
    const rawRx = finiteAxis(gp.axes[2]);
    const rawRy = finiteAxis(gp.axes[3]);

    const left = applyRadialDeadzone(rawLx, rawLy, STICK_DEADZONE);
    const right = applyRadialDeadzone(rawRx, rawRy, STICK_DEADZONE);

    // Digital stick directions (for menus/panels) with smooth auto-repeat
    const updateStickDir = (
      key: 'up' | 'down' | 'left' | 'right',
      active: boolean
    ): boolean => {
      let fire = false;
      if (active) {
        if (!this.stickPrev[key]) {
          fire = true;
          this.stickTimers[key] = 0;
        } else {
          this.stickTimers[key] += safeDt;
          if (this.stickTimers[key] >= REPEAT_INITIAL_DELAY) {
            this.stickTimers[key] = REPEAT_INITIAL_DELAY - REPEAT_INTERVAL;
            fire = true;
          }
        }
      } else {
        this.stickTimers[key] = 0;
      }
      this.stickPrev[key] = active;
      return fire;
    };

    const stickUp = updateStickDir('up', rawLy < -DIGITAL_STICK_THRESHOLD);
    const stickDown = updateStickDir('down', rawLy > DIGITAL_STICK_THRESHOLD);
    const stickLeft = updateStickDir('left', rawLx < -DIGITAL_STICK_THRESHOLD);
    const stickRight = updateStickDir('right', rawLx > DIGITAL_STICK_THRESHOLD);

    const anyStick =
      Math.abs(left.x) > 0 ||
      Math.abs(left.y) > 0 ||
      Math.abs(right.x) > 0 ||
      Math.abs(right.y) > 0;

    return {
      connected: true,
      id: gp.id,
      family: detectGamepadFamily(gp.id),
      anyInput: anyBtn || anyStick,
      lx: left.x,
      ly: left.y,
      rx: right.x,
      ry: right.y,
      navUp: repeated[GP_BTN.UP] || stickUp,
      navDown: repeated[GP_BTN.DOWN] || stickDown,
      navLeft: repeated[GP_BTN.LEFT] || stickLeft,
      navRight: repeated[GP_BTN.RIGHT] || stickRight,
      justPressed: (btn) => edgePressed[btn] ?? false,
      isHeld: (btn) => currPressed[btn] ?? false,
      justRepeated: (btn) => repeated[btn] ?? false,
    };
  }

  public rumble(preset: RumblePreset): void {
    const gp = this.getPrimaryGamepad();
    if (!gp) return;
    const actuator = (
      gp as Gamepad & {
        vibrationActuator?: {
          playEffect?: (
            type: string,
            params: {
              duration: number;
              strongMagnitude: number;
              weakMagnitude: number;
            }
          ) => Promise<void> | void;
        };
      }
    ).vibrationActuator;

    if (!actuator?.playEffect) return;

    const cfg =
      preset === 'click'
        ? { duration: 35, weakMagnitude: 0.16, strongMagnitude: 0.04 }
        : preset === 'build'
          ? { duration: 85, weakMagnitude: 0.35, strongMagnitude: 0.32 }
          : preset === 'demolish'
            ? { duration: 105, weakMagnitude: 0.32, strongMagnitude: 0.52 }
            : preset === 'levelup'
              ? { duration: 190, weakMagnitude: 0.65, strongMagnitude: 0.45 }
              : { duration: 110, weakMagnitude: 0.52, strongMagnitude: 0.24 };

    try {
      const result = actuator.playEffect('dual-rumble', cfg);
      // playEffect rejeita em alguns navegadores (sem gesto, aba oculta):
      // sem catch vira unhandled rejection no console.
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
    } catch {
      // Ignore browsers/devices without dual-rumble support
    }
  }
}

export function getScopeFocusableButtons(scopeSelector: string): HTMLButtonElement[] {
  const scope = document.querySelector(scopeSelector);
  if (!scope) return [];
  const all = Array.from(scope.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
  return all.filter((btn) => {
    if (btn.hasAttribute('data-gamepad-ignore')) return false;
    const rect = btn.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

export function navigateScopeButtons(scopeSelector: string, delta: 1 | -1): boolean {
  const buttons = getScopeFocusableButtons(scopeSelector);
  if (buttons.length === 0) return false;

  const active = document.activeElement as HTMLButtonElement | null;
  const currIdx = active ? buttons.indexOf(active) : -1;
  const nextIdx =
    currIdx === -1
      ? delta > 0
        ? 0
        : buttons.length - 1
      : (currIdx + delta + buttons.length) % buttons.length;

  const target = buttons[nextIdx];
  target.focus({ preventScroll: true });
  target.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
  return true;
}

export function activateFocusedScopeButton(scopeSelector: string): boolean {
  const buttons = getScopeFocusableButtons(scopeSelector);
  if (buttons.length === 0) return false;
  const active = document.activeElement as HTMLButtonElement | null;
  if (active && buttons.includes(active)) {
    active.click();
    return true;
  }
  return false;
}

export function scrollScopeContainer(scopeSelector: string, deltaY: number): void {
  const scope = document.querySelector<HTMLElement>(scopeSelector);
  if (!scope) return;
  const scrollables = [
    scope,
    ...Array.from(scope.querySelectorAll<HTMLElement>('.overflow-y-auto')),
  ];
  for (const el of scrollables) {
    if (el.scrollHeight > el.clientHeight + 4) {
      el.scrollTop += deltaY;
      return;
    }
  }
}

export function cycleScopeTab(scopeSelector: string): boolean {
  const scope = document.querySelector(scopeSelector);
  if (!scope) return false;
  const tabs = Array.from(scope.querySelectorAll<HTMLButtonElement>('button[data-gamepad-tab]'));
  if (tabs.length < 2) return false;
  const activeIdx = tabs.findIndex((t) => t.getAttribute('data-gamepad-tab-active') === 'true');
  const next = tabs[(activeIdx + 1) % tabs.length];
  next.click();
  return true;
}
