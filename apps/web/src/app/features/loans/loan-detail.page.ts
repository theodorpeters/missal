import { NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import {
  DEVICE_CONDITIONS,
  extendLoanSchema,
  loanPurpose,
  type DeviceCondition,
  type DeviceDetail,
  type DeviceListItem,
  type DeviceListResponse,
  type DeviceSetDetail,
  type DeviceSetListItem,
  type LoanAction,
  type LoanDetail,
} from '@missal/domain';
import { debounceTime, distinctUntilChanged, firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { SessionStore } from '../../core/session.store';
import { MissalDatePipe } from '../../shared/date.pipe';
import { LoanStatusComponent } from '../../shared/loan-status.component';
import { LoanAgreementComponent } from './loan-agreement.component';
import { errorKey, zodValidator } from '../../shared/zod-validator';

interface ChecklistRow {
  label: string;
  accessoryId?: string;
  checked: boolean;
}

/** Eine Ausleihe mit allen Schritten; angeboten wird nur, was die API erlaubt (`actions`). */
@Component({
  selector: 'missal-loan-detail-page',
  imports: [
    LoanAgreementComponent,
    NgTemplateOutlet,
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    TranslocoDirective,
    LoanStatusComponent,
    MissalDatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <a mat-button routerLink="/loans" class="back"
        >← {{ t('loans.detail.back') }}</a
      >
      @if (error()) {
        <p class="error" role="alert">{{ t(error()!) }}</p>
      }
      @if (message()) {
        <p class="message" role="status">{{ message() }}</p>
      }
      @if (loan(); as l) {
        <div class="head">
          <h1>{{ l.borrower.name }}</h1>
          <missal-loan-status
            [status]="l.status"
            [overdue]="l.overdue"
            data-testid="loan-status"
          />
        </div>
        <p class="sub">{{ t('loans.kinds.' + l.kind) }}</p>
        @if (bookable(l.status) && canBook()) {
          <a
            mat-stroked-button
            class="appointment"
            routerLink="/appointments"
            [queryParams]="{ loanId: l.id }"
          >
            <mat-icon aria-hidden="true">event</mat-icon
            >{{ t('appointments.forLoan') }}
          </a>
        }

        <div class="grid">
          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('loans.detail.actions') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              @if (!l.actions.length) {
                <p class="muted">{{ t('loans.detail.noActions') }}</p>
              } @else if (!open()) {
                <div class="buttons">
                  @for (a of l.actions; track a) {
                    @if (primary(a)) {
                      <button mat-flat-button type="button" (click)="start(a)">
                        {{ t('loans.actions.' + a) }}
                      </button>
                    } @else {
                      <button
                        mat-stroked-button
                        type="button"
                        (click)="start(a)"
                      >
                        {{ t('loans.actions.' + a) }}
                      </button>
                    }
                  }
                </div>
              } @else {
                @switch (open()) {
                  @case ('approve') {
                    <button
                      mat-flat-button
                      type="button"
                      (click)="run('approve', {})"
                    >
                      {{ t('loans.actions.confirm') }}
                    </button>
                  }
                  @case ('close') {
                    <button
                      mat-flat-button
                      type="button"
                      (click)="run('close', {})"
                    >
                      {{ t('loans.actions.confirm') }}
                    </button>
                  }
                  @case ('reject') {
                    <mat-form-field class="full">
                      <mat-label>{{
                        t('loans.actions.rejectReason')
                      }}</mat-label>
                      <textarea
                        matInput
                        [formControl]="reason"
                        rows="2"
                      ></textarea>
                    </mat-form-field>
                    <button
                      mat-flat-button
                      type="button"
                      [disabled]="!reason.value.trim()"
                      (click)="run('reject', { reason: reason.value })"
                    >
                      {{ t('loans.actions.reject') }}
                    </button>
                  }
                  @case ('cancel') {
                    <mat-form-field class="full">
                      <mat-label>{{
                        t('loans.actions.cancelReason')
                      }}</mat-label>
                      <input matInput [formControl]="reason" />
                    </mat-form-field>
                    <button
                      mat-flat-button
                      type="button"
                      (click)="run('cancel', { reason: reason.value || null })"
                    >
                      {{ t('loans.actions.cancel') }}
                    </button>
                  }
                  @case ('extend') {
                    <mat-form-field class="full">
                      <mat-label>{{ t('loans.actions.newDueOn') }}</mat-label>
                      <input
                        matInput
                        [formControl]="dueOn"
                        inputmode="numeric"
                        autocomplete="off"
                      />
                      <mat-hint>{{ t('devices.dateHint') }}</mat-hint>
                      @if (errorKey(dueOn); as key) {
                        <mat-error>{{ t(key) }}</mat-error>
                      }
                    </mat-form-field>
                    <button
                      mat-flat-button
                      type="button"
                      [disabled]="dueOn.invalid"
                      (click)="run('extend', { dueOn: dueOn.value })"
                    >
                      {{ t('loans.actions.extend') }}
                    </button>
                  }
                  @case ('assign_device_without_agreement') {
                    @if (sets().length) {
                      <mat-form-field class="full" subscriptSizing="dynamic">
                        <mat-label>{{ t('loans.actions.pickSet') }}</mat-label>
                        <mat-select
                          (selectionChange)="pickSet($event.value)"
                          data-testid="set-select"
                        >
                          @for (s of sets(); track s.id) {
                            <mat-option
                              [value]="s.id"
                              [disabled]="s.availableCount === 0"
                            >
                              {{ s.name }} ·
                              {{
                                t('loans.actions.setAvailable', {
                                  count: s.availableCount,
                                  total: s.deviceCount,
                                })
                              }}
                            </mat-option>
                          }
                        </mat-select>
                      </mat-form-field>
                      @if (setNote(); as note) {
                        <p class="muted" role="status" data-testid="set-note">
                          {{ note }}
                        </p>
                      }
                    }
                    <mat-form-field class="full" subscriptSizing="dynamic">
                      <mat-label>{{
                        t('loans.actions.searchDevice')
                      }}</mat-label>
                      <mat-icon matPrefix aria-hidden="true">search</mat-icon>
                      <input
                        matInput
                        type="search"
                        [formControl]="deviceSearch"
                        autocomplete="off"
                        data-testid="device-search"
                      />
                    </mat-form-field>
                    <ul class="pick" data-testid="device-candidates">
                      @for (d of candidates(); track d.id) {
                        <li>
                          <mat-checkbox
                            [checked]="picked().has(d.id)"
                            (change)="togglePick(d.id)"
                          >
                            {{ d.inventoryNumber }} · {{ d.model.manufacturer }}
                            {{ d.model.name }}
                          </mat-checkbox>
                        </li>
                      }
                    </ul>
                    <button
                      mat-flat-button
                      type="button"
                      [disabled]="!picked().size"
                      (click)="run('assign', { deviceIds: [...picked()] })"
                    >
                      {{ t('loans.actions.assign') }} ({{ picked().size }})
                    </button>
                  }
                  @case ('issue') {
                    <ng-container [ngTemplateOutlet]="handover" />
                  }
                  @case ('return') {
                    <ng-container [ngTemplateOutlet]="handover" />
                  }
                }
                <button mat-button type="button" (click)="open.set(null)">
                  {{ t('loans.actions.back') }}
                </button>
              }

              <ng-template #handover>
                <form [formGroup]="handoverForm" class="handover" novalidate>
                  <mat-form-field>
                    <mat-label>{{ t('loans.actions.condition') }}</mat-label>
                    <mat-select formControlName="condition">
                      @for (c of conditions; track c) {
                        <mat-option [value]="c">{{
                          t('devices.conditions.' + c)
                        }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>
                  @if (checklist().length) {
                    <fieldset>
                      <legend>{{ t('loans.actions.checklist') }}</legend>
                      @for (row of checklist(); track $index) {
                        <mat-checkbox
                          [checked]="row.checked"
                          (change)="toggleCheck($index)"
                          >{{ row.label }}</mat-checkbox
                        >
                      }
                    </fieldset>
                  }
                  @if (open() === 'return') {
                    <mat-checkbox formControlName="damageFound">{{
                      t('loans.actions.damageFound')
                    }}</mat-checkbox>
                  }
                  <mat-form-field>
                    <mat-label>{{ t('loans.actions.notes') }}</mat-label>
                    <textarea
                      matInput
                      formControlName="notes"
                      rows="2"
                    ></textarea>
                  </mat-form-field>
                  <button mat-flat-button type="button" (click)="runHandover()">
                    {{ t('loans.actions.' + open()) }}
                  </button>
                </form>
              </ng-template>
            </mat-card-content>
          </mat-card>

          @if (l.agreement) {
            <missal-loan-agreement
              class="wide"
              [loan]="l"
              (updated)="signed($event)"
            />
          }

          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('loans.devices') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              @for (d of l.devices; track d.id) {
                <p>
                  @if (canSeeDevices()) {
                    <a [routerLink]="['/devices', d.id]">{{
                      d.inventoryNumber
                    }}</a>
                  } @else {
                    {{ d.inventoryNumber }}
                  }
                  · {{ d.model }}
                  @if (d.set) {
                    <span class="muted">{{
                      t('loans.fromSet', { name: d.set.name })
                    }}</span>
                  }
                </p>
              } @empty {
                <p class="muted">{{ t('loans.noDevice') }}</p>
              }
            </mat-card-content>
          </mat-card>

          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('loans.detail.data') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              <dl>
                <dt>{{ t('loans.detail.requestedBy') }}</dt>
                <dd>
                  {{ l.requestedBy.name }}, {{ l.createdAt | missalDate }}
                </dd>
                @if (l.requestedDeviceType) {
                  <dt>{{ t('loans.detail.requestedType') }}</dt>
                  <dd>{{ t('devices.types.' + l.requestedDeviceType) }}</dd>
                }
                @if (l.startsOn) {
                  <dt>{{ t('loans.startsOn') }}</dt>
                  <dd>{{ l.startsOn | missalDate }}</dd>
                }
                @if (l.dueOn) {
                  <dt>{{ t('loans.dueOn') }}</dt>
                  <dd>{{ l.dueOn | missalDate }}</dd>
                }
                @if (l.reason) {
                  <dt>{{ t('loans.detail.reason') }}</dt>
                  <dd>{{ l.reason }}</dd>
                }
                @if (l.decidedBy) {
                  <dt>{{ t('loans.detail.decidedBy') }}</dt>
                  <dd>
                    {{ l.decidedBy.name }}, {{ l.decidedAt | missalDate }}
                  </dd>
                }
                @if (l.rejectionReason) {
                  <dt>{{ t('loans.detail.rejectionReason') }}</dt>
                  <dd>{{ l.rejectionReason }}</dd>
                }
                @if (l.cancellationReason) {
                  <dt>{{ t('loans.detail.cancellationReason') }}</dt>
                  <dd>{{ l.cancellationReason }}</dd>
                }
              </dl>
            </mat-card-content>
          </mat-card>

          <mat-card appearance="outlined" class="wide">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('loans.detail.history') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              @for (h of l.handovers; track h.id) {
                <div class="protocol" [attr.data-testid]="'protocol-' + h.kind">
                  <strong>{{
                    t(
                      h.kind === 'issue'
                        ? 'loans.detail.issueProtocol'
                        : 'loans.detail.returnProtocol'
                    )
                  }}</strong>
                  · {{ h.performedAt | missalDate: 'dateTime' }} ·
                  {{ h.performedBy }} ·
                  {{ t('devices.conditions.' + h.condition) }}
                  @if (h.damageFound) {
                    · <span class="error">{{ t('loans.detail.damage') }}</span>
                  }
                  @for (c of h.checklist; track $index) {
                    <div class="check">
                      {{ c.checked ? '✓' : '✗' }} {{ c.label }}
                    </div>
                  }
                  @if (h.notes) {
                    <div class="muted">{{ h.notes }}</div>
                  }
                </div>
              }
              <ol class="history" data-testid="loan-history">
                @for (h of l.history; track h.id) {
                  <li>
                    <time [attr.datetime]="h.at">{{
                      h.at | missalDate: 'dateTime'
                    }}</time>
                    <span class="what">{{
                      t('loans.history.' + h.action.replace('.', '_'))
                    }}</span>
                    <span class="muted">{{ h.actor ?? '' }}</span>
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
    .head {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    h1 {
      margin: 0;
    }
    .sub {
      margin: 4px 0 16px;
      color: var(--mat-sys-on-surface-variant);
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
    h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 12px;
    }
    .full {
      width: 100%;
      margin-top: 12px;
    }
    .pick {
      list-style: none;
      padding: 0;
      margin: 8px 0;
      max-height: 260px;
      overflow: auto;
    }
    .handover {
      display: grid;
      gap: 8px;
      margin-top: 12px;
    }
    fieldset {
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
      display: grid;
    }
    dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 6px 16px;
      margin: 12px 0 0;
    }
    dt {
      color: var(--mat-sys-on-surface-variant);
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .protocol {
      padding: 8px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .check {
      margin-left: 8px;
    }
    .history {
      list-style: none;
      padding: 0;
      margin: 12px 0 0;
    }
    .history li {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 12px;
      padding: 6px 0;
    }
    .what {
      font-weight: 500;
    }
    .muted,
    time {
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      color: var(--mat-sys-error);
    }
    .message {
      padding: 8px 12px;
      border-radius: 8px;
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
  `,
})
export class LoanDetailPage {
  readonly id = input.required<string>();

  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly session = inject(SessionStore);
  private readonly fb = inject(FormBuilder).nonNullable;
  protected readonly errorKey = errorKey;
  protected readonly conditions = DEVICE_CONDITIONS;

  protected readonly loan = signal<LoanDetail | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly message = signal<string | null>(null);
  protected readonly open = signal<LoanAction | null>(null);
  protected readonly candidates = signal<DeviceListItem[]>([]);
  protected readonly picked = signal<ReadonlySet<string>>(new Set());
  protected readonly sets = signal<DeviceSetListItem[]>([]);
  protected readonly setNote = signal<string | null>(null);
  protected readonly checklist = signal<ChecklistRow[]>([]);
  protected readonly canSeeDevices = computed(() =>
    this.session.can('device.view', 'school'),
  );

  protected readonly reason = new FormControl('', { nonNullable: true });
  protected readonly dueOn = new FormControl('', {
    nonNullable: true,
    validators: zodValidator(extendLoanSchema.shape.dueOn),
  });
  protected readonly deviceSearch = new FormControl('', { nonNullable: true });
  protected readonly handoverForm = this.fb.group({
    condition: ['good' as DeviceCondition],
    damageFound: [false],
    notes: [''],
  });

  constructor() {
    effect(() => {
      void this.load(this.id());
    });
    this.deviceSearch.valueChanges
      .pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((q) => void this.searchDevices(q));
  }

  private async load(id: string): Promise<void> {
    try {
      this.loan.set(
        await firstValueFrom(
          this.http.get<LoanDetail>(`/api/school/loans/${id}`),
        ),
      );
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  protected primary(a: LoanAction): boolean {
    return a !== 'reject' && a !== 'cancel';
  }

  protected async start(action: LoanAction): Promise<void> {
    this.message.set(null);
    this.error.set(null);
    this.reason.setValue('');
    this.dueOn.setValue('');
    this.picked.set(new Set());
    this.setNote.set(null);
    this.open.set(action);
    if (action === 'assign_device_without_agreement') {
      await Promise.all([this.searchDevices(''), this.loadSets()]);
    }
    if (action === 'issue' || action === 'return')
      await this.prepareHandover(action);
  }

  private async searchDevices(q: string): Promise<void> {
    if (this.open() !== 'assign_device_without_agreement') return;
    let params = new HttpParams()
      .set('status', 'available')
      .set('pageSize', '25');
    if (q.trim()) params = params.set('q', q.trim());
    const res = await firstValueFrom(
      this.http.get<DeviceListResponse>('/api/school/devices', { params }),
    );
    const wanted = this.loan()?.requestedDeviceType;
    // Gewünschte Geräteart zuerst.
    this.candidates.set(
      [...res.items].sort(
        (a, b) =>
          Number(b.model.type === wanted) - Number(a.model.type === wanted),
      ),
    );
  }

  private async loadSets(): Promise<void> {
    if (!this.session.can('device.view', 'school')) return;
    try {
      this.sets.set(
        await firstValueFrom(
          this.http.get<DeviceSetListItem[]>('/api/school/device-sets'),
        ),
      );
    } catch {
      this.sets.set([]);
    }
  }

  /** Alle verfügbaren Geräte eines Satzes auswählen und oben in der Liste zeigen. */
  protected async pickSet(id: string): Promise<void> {
    const set = await firstValueFrom(
      this.http.get<DeviceSetDetail>(`/api/school/device-sets/${id}`),
    );
    const available = set.devices.filter((d) => d.status === 'available');
    this.picked.set(new Set([...this.picked(), ...available.map((d) => d.id)]));
    const ids = new Set(available.map((d) => d.id));
    this.candidates.set([
      ...available,
      ...this.candidates().filter((d) => !ids.has(d.id)),
    ]);
    const missing = set.deviceCount - available.length;
    this.setNote.set(
      this.transloco.translate(
        missing > 0
          ? 'loans.actions.setPickedMissing'
          : 'loans.actions.setPicked',
        { count: available.length, name: set.name, missing },
      ),
    );
  }

  protected togglePick(id: string): void {
    const next = new Set(this.picked());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.picked.set(next);
  }

  /** Checkliste aus dem Zubehör der Geräte; Zustand vom (ersten) Gerät übernehmen. */
  private async prepareHandover(action: 'issue' | 'return'): Promise<void> {
    const loan = this.loan();
    if (!loan) return;
    const details = this.canSeeDevices()
      ? await Promise.all(
          loan.devices
            .filter((d) => d.open)
            .map((d) =>
              firstValueFrom(
                this.http.get<DeviceDetail>(`/api/school/devices/${d.id}`),
              ),
            ),
        )
      : [];
    this.checklist.set(
      details.flatMap((d) =>
        d.accessories.map((a) => ({
          label: `${d.inventoryNumber}: ${this.transloco.translate('devices.accessoryTypes.' + a.type)}${a.label ? ' ' + a.label : ''}`,
          accessoryId: a.id,
          checked: true,
        })),
      ),
    );
    this.handoverForm.reset({
      condition: details[0]?.condition ?? 'good',
      damageFound: false,
      notes: '',
    });
    this.open.set(action);
  }

  protected toggleCheck(index: number): void {
    this.checklist.update((rows) =>
      rows.map((r, i) => (i === index ? { ...r, checked: !r.checked } : r)),
    );
  }

  protected runHandover(): Promise<void> {
    const action = this.open();
    if (action !== 'issue' && action !== 'return') return Promise.resolve();
    const { condition, damageFound, notes } = this.handoverForm.getRawValue();
    return this.run(action, {
      condition,
      checklist: this.checklist(),
      notes: notes || null,
      ...(action === 'return' ? { damageFound } : {}),
    });
  }

  /** Termin an der Ausgabe passt zum Abholen oder Zurückgeben. */
  protected bookable(status: string): boolean {
    return loanPurpose(status) !== null;
  }

  protected canBook(): boolean {
    return this.session.can('appointment.book');
  }

  protected signed(next: LoanDetail): void {
    this.loan.set(next);
    this.error.set(null);
    this.message.set(
      this.transloco.translate('loans.agreement.done', {
        status: this.transloco.translate('loans.statuses.' + next.status),
      }),
    );
  }

  protected async run(endpoint: string, body: object): Promise<void> {
    const loan = this.loan();
    if (!loan) return;
    this.error.set(null);
    try {
      const next = await firstValueFrom(
        this.http.post<LoanDetail>(`/api/school/loans/${loan.id}/${endpoint}`, {
          ...body,
          version: loan.version,
        }),
      );
      this.loan.set(next);
      this.open.set(null);
      this.message.set(
        this.transloco.translate('loans.actions.done', {
          status: this.transloco.translate('loans.statuses.' + next.status),
        }),
      );
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }
}
