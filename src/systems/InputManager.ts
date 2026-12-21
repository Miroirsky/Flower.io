import type { Vec2 } from '../utils/math';

const UP_KEYS = new Set(['w', 'arrowup']);
const DOWN_KEYS = new Set(['s', 'arrowdown']);
const LEFT_KEYS = new Set(['a', 'arrowleft']);
const RIGHT_KEYS = new Set(['d', 'arrowright']);
const MOVEMENT_KEYS = new Set([
  ...UP_KEYS,
  ...DOWN_KEYS,
  ...LEFT_KEYS,
  ...RIGHT_KEYS,
]);

export class InputManager {
  private readonly target: HTMLElement;
  private readonly pointerPosition: Vec2;
  private readonly pressedKeys = new Set<string>();
  private hasMoved = false;

  constructor(target: HTMLElement, initialPosition: Vec2) {
    this.target = target;
    this.pointerPosition = { x: initialPosition.x, y: initialPosition.y };

    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerdown', this.handlePointerMove);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
  }

  public getPointerPosition(): Readonly<Vec2> {
    return this.pointerPosition;
  }

  public hasPointerMoved(): boolean {
    return this.hasMoved;
  }

  public setPointerPosition(x: number, y: number): void {
    this.pointerPosition.x = x;
    this.pointerPosition.y = y;
  }

  /**
   * Returns a normalized 2D movement direction vector from held WASD / Arrow keys.
   * Returns { x: 0, y: 0 } when no movement keys are held or opposite keys cancel out.
   */
  public getKeyboardMovementVector(): Vec2 {
    let x = 0;
    let y = 0;

    for (const key of this.pressedKeys) {
      if (UP_KEYS.has(key)) y -= 1;
      if (DOWN_KEYS.has(key)) y += 1;
      if (LEFT_KEYS.has(key)) x -= 1;
      if (RIGHT_KEYS.has(key)) x += 1;
    }

    const len = Math.hypot(x, y);
    if (len > 0) {
      x /= len;
      y /= len;
    }

    return { x, y };
  }

  public clearKeys(): void {
    this.pressedKeys.clear();
  }

  public destroy(): void {
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerdown', this.handlePointerMove);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
  }

  private readonly handlePointerMove = (event: PointerEvent): void => {
    const rect = this.target.getBoundingClientRect();
    this.pointerPosition.x = event.clientX - rect.left;
    this.pointerPosition.y = event.clientY - rect.top;
    this.hasMoved = true;
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable)
    ) {
      return;
    }

    const key = event.key.toLowerCase();
    if (!MOVEMENT_KEYS.has(key)) {
      return;
    }

    if (key.startsWith('arrow')) {
      event.preventDefault();
    }
    this.pressedKeys.add(key);
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    const key = event.key.toLowerCase();
    this.pressedKeys.delete(key);
  };

  private readonly handleWindowBlur = (): void => {
    this.pressedKeys.clear();
  };
}
