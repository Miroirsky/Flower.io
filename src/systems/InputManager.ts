import type { Vec2 } from '../utils/math';

export class InputManager {
  private readonly target: HTMLElement;
  private readonly pointerPosition: Vec2;
  private hasMoved = false;

  constructor(target: HTMLElement, initialPosition: Vec2) {
    this.target = target;
    this.pointerPosition = { x: initialPosition.x, y: initialPosition.y };

    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerdown', this.handlePointerMove);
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

  public destroy(): void {
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerdown', this.handlePointerMove);
  }

  private readonly handlePointerMove = (event: PointerEvent): void => {
    const rect = this.target.getBoundingClientRect();
    this.pointerPosition.x = event.clientX - rect.left;
    this.pointerPosition.y = event.clientY - rect.top;
    this.hasMoved = true;
  };
}
