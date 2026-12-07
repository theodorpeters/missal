import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoDirective } from '@jsverse/transloco';

let nextId = 0;

/**
 * Feld zum Unterschreiben mit Finger, Stift oder Maus. Wer nicht zeichnen kann
 * (Tastatur, Screenreader), tippt den Namen ein; er wird als Schriftzug ins Feld
 * gesetzt. Gibt die Unterschrift als PNG-Data-URL aus, `null` wenn leer.
 */
@Component({
  selector: 'missal-signature-pad',
  imports: [
    TranslocoDirective,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <p class="hint" [id]="hintId">{{ t('signature.hint') }}</p>
      <canvas
        #canvas
        width="600"
        height="200"
        role="img"
        [attr.aria-label]="t('signature.canvas')"
        [attr.aria-describedby]="hintId"
        data-testid="signature-pad"
        (pointerdown)="start($event)"
        (pointermove)="move($event)"
        (pointerup)="end()"
        (pointercancel)="end()"
        (pointerleave)="end()"
      ></canvas>
      <div class="row">
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>{{ t('signature.typed') }}</mat-label>
          <input
            matInput
            autocomplete="off"
            [value]="typed()"
            (input)="type($any($event.target).value)"
            data-testid="signature-typed"
          />
        </mat-form-field>
        <button mat-button type="button" [disabled]="empty()" (click)="clear()">
          {{ t('signature.clear') }}
        </button>
      </div>
    </ng-container>
  `,
  styles: `
    :host {
      display: block;
    }
    .hint {
      margin: 0 0 8px;
      color: var(--mat-sys-on-surface-variant);
    }
    canvas {
      display: block;
      width: 100%;
      max-width: 600px;
      aspect-ratio: 3 / 1;
      /* Papier-Optik in hellem und dunklem Design, Tinte bleibt schwarz */
      background: #fff;
      border: 1px solid var(--mat-sys-outline);
      border-radius: 8px;
      touch-action: none;
      cursor: crosshair;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin-top: 12px;
    }
    mat-form-field {
      flex: 1 1 240px;
    }
  `,
})
export class SignaturePadComponent {
  /** Neue Unterschrift (PNG-Data-URL) oder `null`, wenn das Feld leer ist. */
  readonly changed = output<string | null>();

  private readonly canvas =
    viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  protected readonly empty = signal(true);
  protected readonly typed = signal('');
  protected readonly hintId = `signature-hint-${++nextId}`;
  private drawing = false;
  private last: { x: number; y: number } | null = null;

  protected start(event: PointerEvent): void {
    event.preventDefault();
    if (this.typed()) {
      this.typed.set('');
      this.wipe();
    }
    const el = this.canvas().nativeElement;
    el.setPointerCapture?.(event.pointerId);
    this.drawing = true;
    this.last = this.point(event);
    // Ein Punkt, damit auch ein kurzes Antippen sichtbar ist.
    this.line(this.last, { x: this.last.x + 0.1, y: this.last.y + 0.1 });
  }

  protected move(event: PointerEvent): void {
    if (!this.drawing || !this.last) return;
    const p = this.point(event);
    this.line(this.last, p);
    this.last = p;
  }

  protected end(): void {
    if (!this.drawing) return;
    this.drawing = false;
    this.last = null;
    this.emit();
  }

  protected type(value: string): void {
    this.typed.set(value);
    this.wipe();
    const name = value.trim();
    if (name) {
      const ctx = this.context();
      ctx.font = 'italic 56px "Segoe Script", "Brush Script MT", cursive';
      ctx.textBaseline = 'middle';
      ctx.fillText(name, 24, 104, 552);
      this.empty.set(false);
    }
    this.emit();
  }

  protected clear(): void {
    this.typed.set('');
    this.wipe();
    this.emit();
  }

  private wipe(): void {
    const el = this.canvas().nativeElement;
    this.context().clearRect(0, 0, el.width, el.height);
    this.empty.set(true);
  }

  private line(
    from: { x: number; y: number },
    to: { x: number; y: number },
  ): void {
    const ctx = this.context();
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    this.empty.set(false);
  }

  private point(event: PointerEvent): { x: number; y: number } {
    const el = this.canvas().nativeElement;
    const r = el.getBoundingClientRect();
    return {
      x: ((event.clientX - r.left) * el.width) / r.width,
      y: ((event.clientY - r.top) * el.height) / r.height,
    };
  }

  private context(): CanvasRenderingContext2D {
    const ctx = this.canvas().nativeElement.getContext('2d');
    if (!ctx) throw new Error('canvas not supported');
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111';
    ctx.fillStyle = '#111';
    return ctx;
  }

  private emit(): void {
    this.changed.emit(
      this.empty() ? null : this.canvas().nativeElement.toDataURL('image/png'),
    );
  }
}
