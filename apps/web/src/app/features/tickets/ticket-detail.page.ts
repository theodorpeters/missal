import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import {
  DAMAGE_CAUSES,
  parseEuroToCents,
  REPAIR_OUTCOMES,
  TICKET_PRIORITIES,
  TICKET_WAITING_REASONS,
  ticketPurpose,
  type DamageCause,
  type RepairOutcome,
  type TicketAction,
  type TicketDetail,
  type TicketPriority,
  type TicketWaitingReason,
} from '@missal/domain';
import { firstValueFrom, type Observable } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { SessionStore } from '../../core/session.store';
import { MissalDatePipe } from '../../shared/date.pipe';
import { TicketStatusComponent } from '../../shared/ticket-status.component';

/** Schritte mit Pflicht-Begründung. */
const NEEDS_REASON: readonly TicketAction[] = ['reopen', 'dismiss'];

/** Eine Meldung: Daten, Fotos, Nachrichten, Bearbeitung und Verlauf. */
@Component({
  selector: 'missal-ticket-detail-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoDirective,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
    MissalDatePipe,
    TicketStatusComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <a mat-button routerLink="/tickets" class="back">
        <mat-icon aria-hidden="true">arrow_back</mat-icon
        >{{ t('tickets.title') }}
      </a>
      @if (message(); as m) {
        <p class="message" role="status">{{ m }}</p>
      }
      @if (error(); as e) {
        <p class="error" role="alert">{{ t(e) }}</p>
      }
      @if (ticket(); as tk) {
        <div class="title">
          <h1>#{{ tk.number }} {{ tk.title }}</h1>
          <missal-ticket-status [status]="tk.status" />
        </div>
        @if (tk.device && bookable(tk.status) && canBook()) {
          <a
            mat-stroked-button
            class="appointment"
            routerLink="/appointments"
            [queryParams]="{ ticketId: tk.id }"
          >
            <mat-icon aria-hidden="true">event</mat-icon
            >{{ t('appointments.forLoan') }}
          </a>
        }

        <div class="grid">
          @if (tk.actions.length) {
            <mat-card appearance="outlined" class="wide">
              <mat-card-content>
                <div class="buttons">
                  @for (a of tk.actions; track a) {
                    @if (a === primary()) {
                      <button
                        mat-flat-button
                        type="button"
                        [disabled]="busy()"
                        (click)="start(a)"
                      >
                        {{ t('tickets.actions.' + a) }}
                      </button>
                    } @else {
                      <button
                        mat-stroked-button
                        type="button"
                        [disabled]="busy()"
                        (click)="start(a)"
                      >
                        {{ t('tickets.actions.' + a) }}
                      </button>
                    }
                  }
                </div>
                @if (open(); as a) {
                  <form
                    class="panel"
                    [formGroup]="actionForm"
                    (ngSubmit)="confirm(a)"
                    [attr.aria-label]="t('tickets.actions.' + a)"
                  >
                    @switch (a) {
                      @case ('triage') {
                        <mat-form-field>
                          <mat-label>{{
                            t('tickets.detail.priority')
                          }}</mat-label>
                          <mat-select formControlName="priority">
                            @for (p of priorities; track p) {
                              <mat-option [value]="p">{{
                                t('tickets.priorities.' + p)
                              }}</mat-option>
                            }
                          </mat-select>
                        </mat-form-field>
                        <mat-form-field>
                          <mat-label>{{
                            t('tickets.detail.assignee')
                          }}</mat-label>
                          <mat-select formControlName="assigneeMembershipId">
                            @for (s of tk.staff; track s.membershipId) {
                              <mat-option [value]="s.membershipId">{{
                                s.name
                              }}</mat-option>
                            }
                          </mat-select>
                        </mat-form-field>
                      }
                      @case ('start_repair') {
                        <mat-form-field>
                          <mat-label>{{
                            t('tickets.actions.vendor')
                          }}</mat-label>
                          <input matInput formControlName="externalVendor" />
                        </mat-form-field>
                        <mat-form-field>
                          <mat-label>{{
                            t('tickets.actions.reference')
                          }}</mat-label>
                          <input matInput formControlName="externalReference" />
                        </mat-form-field>
                      }
                      @case ('wait') {
                        <mat-form-field>
                          <mat-label>{{
                            t('tickets.actions.waitingReason')
                          }}</mat-label>
                          <mat-select formControlName="waitingReason">
                            @for (r of waitingReasons; track r) {
                              <mat-option [value]="r">{{
                                t('tickets.waitingReasons.' + r)
                              }}</mat-option>
                            }
                          </mat-select>
                        </mat-form-field>
                      }
                      @case ('resolve') {
                        @if (tk.status === 'in_repair') {
                          <mat-radio-group
                            formControlName="repairOutcome"
                            [attr.aria-label]="t('tickets.actions.resolve')"
                          >
                            @for (o of outcomes; track o) {
                              <mat-radio-button [value]="o">{{
                                t('tickets.repairOutcomes.' + o)
                              }}</mat-radio-button>
                            }
                          </mat-radio-group>
                        }
                        @if (tk.can.damageCause) {
                          <mat-form-field>
                            <mat-label>{{
                              t('tickets.detail.damageCause')
                            }}</mat-label>
                            <mat-select formControlName="damageCause">
                              <mat-option [value]="null">–</mat-option>
                              @for (c of causes; track c) {
                                <mat-option [value]="c">{{
                                  t('tickets.damageCauses.' + c)
                                }}</mat-option>
                              }
                            </mat-select>
                          </mat-form-field>
                        }
                        <mat-form-field>
                          <mat-label>{{ t('tickets.actions.cost') }}</mat-label>
                          <input
                            matInput
                            inputmode="decimal"
                            formControlName="cost"
                          />
                          @if (costError()) {
                            <mat-error>{{
                              t('tickets.validation.cost')
                            }}</mat-error>
                          }
                        </mat-form-field>
                        <mat-checkbox formControlName="isWarrantyCase">{{
                          t('tickets.actions.warranty')
                        }}</mat-checkbox>
                      }
                    }
                    <mat-form-field>
                      <mat-label>{{
                        t(
                          needsReason(a)
                            ? 'tickets.actions.reason'
                            : 'tickets.actions.comment'
                        )
                      }}</mat-label>
                      <textarea
                        matInput
                        rows="2"
                        formControlName="comment"
                      ></textarea>
                    </mat-form-field>
                    <div class="buttons">
                      <button
                        mat-flat-button
                        type="submit"
                        [disabled]="
                          busy() || (needsReason(a) && !actionComment().trim())
                        "
                      >
                        {{ t('tickets.actions.confirm') }}
                      </button>
                      <button mat-button type="button" (click)="open.set(null)">
                        {{ t('loans.actions.back') }}
                      </button>
                    </div>
                  </form>
                }
              </mat-card-content>
            </mat-card>
          }

          <mat-card appearance="outlined">
            <mat-card-content>
              <dl data-testid="ticket-data">
                <dt>{{ t('tickets.detail.device') }}</dt>
                <dd>
                  @if (tk.device; as d) {
                    @if (canSeeDevices()) {
                      <a [routerLink]="['/devices', d.id]">{{
                        d.inventoryNumber
                      }}</a>
                    } @else {
                      {{ d.inventoryNumber }}
                    }
                    · {{ d.model }}
                  } @else {
                    –
                  }
                </dd>
                <dt>{{ t('tickets.detail.category') }}</dt>
                <dd>{{ t('tickets.categories.' + tk.category) }}</dd>
                @if (staff()) {
                  <dt>{{ t('tickets.detail.priority') }}</dt>
                  <dd>{{ t('tickets.priorities.' + tk.priority) }}</dd>
                }
                <dt>{{ t('tickets.detail.reporter') }}</dt>
                <dd>{{ tk.reporter.name }}</dd>
                <dt>{{ t('tickets.detail.assignee') }}</dt>
                <dd>{{ tk.assignee?.name ?? t('tickets.detail.nobody') }}</dd>
                <dt>{{ t('tickets.detail.createdAt') }}</dt>
                <dd>{{ tk.createdAt | missalDate: 'dateTime' }}</dd>
                @if (tk.canStillWork !== null) {
                  <dt>{{ t('tickets.detail.canStillWork') }}</dt>
                  <dd>
                    {{
                      t(
                        tk.canStillWork ? 'tickets.form.yes' : 'tickets.form.no'
                      )
                    }}
                  </dd>
                }
                @if (tk.waitingReason) {
                  <dt>{{ t('tickets.statuses.waiting') }}</dt>
                  <dd>
                    {{
                      t('tickets.detail.waiting', {
                        reason: t('tickets.waitingReasons.' + tk.waitingReason),
                      })
                    }}
                  </dd>
                }
                @if (tk.externalVendor) {
                  <dt>{{ t('tickets.detail.vendor') }}</dt>
                  <dd>
                    {{ tk.externalVendor }}
                    @if (tk.externalReference) {
                      ({{ tk.externalReference }})
                    }
                  </dd>
                }
                @if (tk.costCents !== null) {
                  <dt>{{ t('tickets.detail.cost') }}</dt>
                  <dd>{{ euro(tk.costCents) }}</dd>
                }
                @if (tk.isWarrantyCase) {
                  <dt>{{ t('tickets.detail.warranty') }}</dt>
                  <dd>{{ t('tickets.form.yes') }}</dd>
                }
                @if (tk.damageCause) {
                  <dt>{{ t('tickets.detail.damageCause') }}</dt>
                  <dd>{{ t('tickets.damageCauses.' + tk.damageCause) }}</dd>
                }
              </dl>
              @if (tk.loanId) {
                <a mat-button [routerLink]="['/loans', tk.loanId]">{{
                  t('tickets.detail.loan')
                }}</a>
              }
            </mat-card-content>
          </mat-card>

          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('tickets.detail.description') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              <p class="pre">{{ tk.description ?? '–' }}</p>
              @if (tk.photos.length || tk.can.addPhoto) {
                <h3>{{ t('tickets.detail.photos') }}</h3>
                <div class="photos" data-testid="ticket-photos">
                  @for (p of tk.photos; track p.id; let i = $index) {
                    @if (photoUrls()[p.id]; as url) {
                      <a [href]="url" target="_blank" rel="noopener">
                        <img
                          [src]="url"
                          [alt]="t('tickets.detail.photo', { index: i + 1 })"
                        />
                      </a>
                    }
                  }
                </div>
                @if (tk.can.addPhoto) {
                  <input
                    #photoInput
                    type="file"
                    class="visually-hidden"
                    tabindex="-1"
                    aria-hidden="true"
                    accept="image/jpeg,image/png,image/webp,image/heic"
                    (change)="addPhoto($any($event.target).files)"
                  />
                  <button
                    mat-stroked-button
                    type="button"
                    [disabled]="busy()"
                    (click)="photoInput.click()"
                  >
                    <mat-icon aria-hidden="true">add_a_photo</mat-icon>
                    {{ t('tickets.detail.addPhoto') }}
                  </button>
                }
              }
            </mat-card-content>
          </mat-card>

          <mat-card appearance="outlined" class="wide">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('tickets.detail.conversation') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              <ol class="comments" data-testid="ticket-comments">
                @for (c of tk.comments; track c.id) {
                  <li [class.internal]="c.internal">
                    <div class="meta">
                      <strong>{{
                        c.author?.name ?? t('tickets.detail.system')
                      }}</strong>
                      · {{ c.createdAt | missalDate: 'dateTime' }}
                      @if (c.internal) {
                        · <em>{{ t('tickets.detail.internal') }}</em>
                      }
                    </div>
                    <p class="pre">{{ c.body }}</p>
                  </li>
                } @empty {
                  <li class="muted">{{ t('tickets.detail.noComments') }}</li>
                }
              </ol>
              @if (tk.can.comment) {
                <form [formGroup]="commentForm" (ngSubmit)="sendComment()">
                  <mat-form-field class="full">
                    <mat-label>{{ t('tickets.detail.comment') }}</mat-label>
                    <textarea
                      matInput
                      rows="3"
                      formControlName="body"
                    ></textarea>
                  </mat-form-field>
                  @if (tk.can.internal) {
                    <mat-checkbox formControlName="internal">{{
                      t('tickets.detail.internalToggle')
                    }}</mat-checkbox>
                  }
                  <div class="buttons">
                    <button
                      mat-flat-button
                      type="submit"
                      [disabled]="busy() || !commentBody().trim()"
                    >
                      {{ t('tickets.detail.send') }}
                    </button>
                  </div>
                </form>
              }
            </mat-card-content>
          </mat-card>

          <mat-card appearance="outlined" class="wide">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('tickets.detail.history') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              <ol class="history" data-testid="ticket-history">
                @for (h of tk.history; track h.id) {
                  <li>
                    {{ h.at | missalDate: 'dateTime' }} ·
                    {{ t('tickets.history.' + h.action.replace('.', '_')) }}
                    @if (h.actor) {
                      · {{ h.actor }}
                    }
                  </li>
                }
              </ol>
            </mat-card-content>
          </mat-card>
        </div>
      }
    </ng-container>
  `,
  styles: `
    .appointment {
      margin-bottom: 16px;
    }
    .back {
      margin-left: -12px;
    }
    .title {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 16px;
      align-items: center;
      margin-bottom: 16px;
    }
    h1 {
      margin: 0;
      overflow-wrap: anywhere;
    }
    h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    h3 {
      font: var(--mat-sys-title-small);
      margin: 16px 0 8px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
      gap: 16px;
      align-items: start;
    }
    .wide {
      grid-column: 1 / -1;
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .panel {
      display: grid;
      gap: 8px;
      margin-top: 16px;
      max-width: 520px;
    }
    mat-radio-group {
      display: grid;
      gap: 4px;
    }
    dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 6px 16px;
      margin: 0;
    }
    dt {
      color: var(--mat-sys-on-surface-variant);
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .pre {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      margin: 0;
    }
    .photos {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 8px;
    }
    .photos img {
      width: 120px;
      height: 90px;
      object-fit: cover;
      border-radius: 8px;
      border: 1px solid var(--mat-sys-outline-variant);
    }
    .comments,
    .history {
      list-style: none;
      padding: 0;
      margin: 0 0 16px;
      display: grid;
      gap: 12px;
    }
    .comments li {
      padding: 8px 12px;
      border-radius: 8px;
      background: var(--mat-sys-surface-container);
    }
    .comments li.internal {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .meta {
      font: var(--mat-sys-label-medium);
      margin-bottom: 4px;
    }
    .full {
      width: 100%;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .message {
      color: var(--mat-sys-primary);
    }
    .error {
      color: var(--mat-sys-error);
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  `,
})
export class TicketDetailPage {
  readonly id = input.required<string>();
  /** Nummer einer gerade angelegten Meldung (?created=12). */
  readonly created = input<string>();

  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly session = inject(SessionStore);
  private readonly fb = inject(FormBuilder);

  protected readonly priorities = TICKET_PRIORITIES;
  protected readonly waitingReasons = TICKET_WAITING_REASONS;
  protected readonly outcomes = REPAIR_OUTCOMES;
  protected readonly causes = DAMAGE_CAUSES;
  protected readonly ticket = signal<TicketDetail | null>(null);
  protected readonly photoUrls = signal<Record<string, string>>({});
  protected readonly open = signal<TicketAction | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly message = signal<string | null>(null);
  protected readonly costError = signal(false);
  protected readonly staff = computed(() =>
    this.session.can('ticket.view', 'school'),
  );
  protected readonly canSeeDevices = computed(() =>
    this.session.can('device.view', 'school'),
  );
  /** Der wichtigste nächste Schritt wird hervorgehoben. */
  protected readonly primary = computed(() => {
    const order: TicketAction[] = [
      'triage',
      'start_repair',
      'resolve',
      'resume_repair',
      'resume_review',
      'close',
    ];
    return order.find((a) => this.ticket()?.actions.includes(a)) ?? null;
  });

  protected readonly actionForm = this.fb.group({
    priority: this.fb.control<TicketPriority | null>(null),
    assigneeMembershipId: this.fb.control<string | null>(null),
    externalVendor: this.fb.nonNullable.control(''),
    externalReference: this.fb.nonNullable.control(''),
    waitingReason: this.fb.control<TicketWaitingReason>('reporter'),
    repairOutcome: this.fb.control<RepairOutcome>('available'),
    damageCause: this.fb.control<DamageCause | null>(null),
    cost: this.fb.nonNullable.control(''),
    isWarrantyCase: this.fb.nonNullable.control(false),
    comment: this.fb.nonNullable.control(''),
  });
  protected readonly commentForm = this.fb.nonNullable.group({
    body: '',
    internal: false,
  });
  /** Als Signal, damit Knöpfe auch ohne Zone.js aktuell bleiben. */
  protected readonly commentBody = toSignal(
    this.commentForm.controls.body.valueChanges,
    { initialValue: '' },
  );
  protected readonly actionComment = toSignal(
    this.actionForm.controls.comment.valueChanges,
    { initialValue: '' },
  );

  constructor() {
    effect(() => void this.load(this.id()));
    effect(() => {
      const n = this.created();
      if (n)
        this.message.set(
          this.transloco.translate('tickets.form.created', { number: n }),
        );
    });
    inject(DestroyRef).onDestroy(() => this.revokePhotos());
  }

  protected bookable(status: string): boolean {
    return ticketPurpose(status) !== null;
  }

  protected canBook(): boolean {
    return this.session.can('appointment.book');
  }

  protected needsReason(a: TicketAction): boolean {
    return NEEDS_REASON.includes(a);
  }

  protected euro(cents: number): string {
    return new Intl.NumberFormat('de-DE', {
      style: 'currency',
      currency: 'EUR',
    }).format(cents / 100);
  }

  private async load(id: string): Promise<void> {
    try {
      this.show(
        await firstValueFrom(
          this.http.get<TicketDetail>(`/api/school/tickets/${id}`),
        ),
      );
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  private show(t: TicketDetail): void {
    this.ticket.set(t);
    void this.loadPhotos(t);
  }

  /** Fotos über die API laden (mit Anmeldung) und als Blob-URL zeigen. */
  private async loadPhotos(t: TicketDetail): Promise<void> {
    const urls = { ...this.photoUrls() };
    for (const p of t.photos) {
      if (urls[p.id]) continue;
      const blob = await firstValueFrom(
        this.http.get(`/api/school/tickets/${t.id}/photos/${p.id}`, {
          responseType: 'blob',
        }),
      );
      urls[p.id] = URL.createObjectURL(blob);
    }
    this.photoUrls.set(urls);
  }

  private revokePhotos(): void {
    for (const url of Object.values(this.photoUrls())) URL.revokeObjectURL(url);
  }

  protected start(a: TicketAction): void {
    const t = this.ticket();
    this.message.set(null);
    this.error.set(null);
    this.costError.set(false);
    this.actionForm.reset({
      priority: t?.priority ?? 'normal',
      assigneeMembershipId: t?.assignee?.membershipId ?? null,
      waitingReason: 'reporter',
      repairOutcome: 'available',
      damageCause: t?.damageCause ?? null,
      cost: '',
      isWarrantyCase: false,
      comment: '',
      externalVendor: t?.externalVendor ?? '',
      externalReference: t?.externalReference ?? '',
    });
    this.open.set(a);
  }

  protected async confirm(event: TicketAction): Promise<void> {
    const t = this.ticket();
    if (!t) return;
    const v = this.actionForm.getRawValue();
    const body: Record<string, unknown> = {
      event,
      version: t.version,
      comment: v.comment.trim() || null,
    };
    if (event === 'triage') {
      body['priority'] = v.priority;
      // Ohne Auswahl übernimmt die Person, die bestätigt.
      if (v.assigneeMembershipId)
        body['assigneeMembershipId'] = v.assigneeMembershipId;
    }
    if (event === 'start_repair') {
      body['externalVendor'] = v.externalVendor || null;
      body['externalReference'] = v.externalReference || null;
    }
    if (event === 'wait') body['waitingReason'] = v.waitingReason;
    if (event === 'resolve') {
      const cents = parseEuroToCents(v.cost);
      if (Number.isNaN(cents)) {
        this.costError.set(true);
        this.actionForm.controls.cost.setErrors({ cost: true });
        return;
      }
      body['repairOutcome'] = v.repairOutcome;
      body['costCents'] = cents;
      body['isWarrantyCase'] = v.isWarrantyCase;
      if (t.can.damageCause) body['damageCause'] = v.damageCause;
    }
    const ok = await this.run(
      this.http.post<TicketDetail>(`/api/school/tickets/${t.id}/actions`, body),
    );
    if (ok) {
      this.open.set(null);
      this.message.set(
        this.transloco.translate('tickets.actions.done', {
          action: this.transloco.translate('tickets.actions.' + event),
        }),
      );
    }
  }

  protected async sendComment(): Promise<void> {
    const t = this.ticket();
    const v = this.commentForm.getRawValue();
    if (!t || !v.body.trim()) return;
    const ok = await this.run(
      this.http.post<TicketDetail>(`/api/school/tickets/${t.id}/comments`, {
        body: v.body,
        internal: v.internal,
      }),
    );
    if (ok) this.commentForm.reset({ body: '', internal: false });
  }

  protected async addPhoto(files: FileList | null): Promise<void> {
    const t = this.ticket();
    const file = files?.item(0);
    if (!t || !file) return;
    const body = new FormData();
    body.append('file', file, file.name);
    await this.run(
      this.http.post<TicketDetail>(`/api/school/tickets/${t.id}/photos`, body),
    );
  }

  private async run(call: Observable<TicketDetail>): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    try {
      this.show(await firstValueFrom(call));
      return true;
    } catch (e) {
      const err = toUiError(e);
      this.error.set(Object.values(err.fields)[0] ?? err.messageKey);
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
