import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import {
  ACCESSORY_STATUSES,
  ACCESSORY_TYPES,
  type AccessoryItem,
  type AccessoryStatus,
  type DeviceDetail,
  type DeviceHistoryEntry,
  type DeviceModelItem,
  type LocationItem,
  type ManualDeviceEvent,
} from '@missal/domain';
import { formatDate } from '@missal/i18n';
import { toDataURL } from 'qrcode';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { SessionStore } from '../../core/session.store';
import { DeviceStatusComponent } from '../../shared/device-status.component';
import { MissalDatePipe } from '../../shared/date.pipe';

type Confirm = ManualDeviceEvent | 'renewQr' | null;

/** Gerätedetails: Stammdaten, Status, QR-Code, Zubehör und Verlauf. */
@Component({
  selector: 'missal-device-detail-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    TranslocoDirective,
    CanDirective,
    DeviceStatusComponent,
    MissalDatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <a mat-button routerLink="/devices" class="back"
        >← {{ t('devices.detail.back') }}</a
      >
      @if (error()) {
        <p class="error" role="alert">{{ t(error()!) }}</p>
      }
      @if (message()) {
        <p class="message" role="status">{{ message() }}</p>
      }
      @if (device(); as d) {
        <div class="head">
          <h1>{{ d.inventoryNumber }}</h1>
          <missal-device-status
            [status]="d.status"
            data-testid="device-status"
          />
        </div>
        <p class="sub">
          {{ d.model.manufacturer }} {{ d.model.name }} ·
          {{ t('devices.types.' + d.model.type) }}
        </p>
        <div class="links">
          <a
            mat-stroked-button
            routerLink="/tickets/new"
            [queryParams]="{ deviceId: d.id }"
            *missalCan="'ticket.create'; scope: 'school'"
          >
            <mat-icon aria-hidden="true">report_problem</mat-icon
            >{{ t('tickets.report') }}
          </a>
          <a
            mat-button
            routerLink="/tickets"
            [queryParams]="{ deviceId: d.id, group: 'all' }"
            *missalCan="'ticket.view'; scope: 'school'"
          >
            {{ t('tickets.title') }}
          </a>
        </div>

        <div class="grid">
          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('devices.detail.data') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              <dl>
                <dt>{{ t('devices.serialNumber') }}</dt>
                <dd class="mono">{{ d.serialNumber }}</dd>
                <dt>{{ t('devices.condition') }}</dt>
                <dd>{{ t('devices.conditions.' + d.condition) }}</dd>
                <dt>{{ t('devices.location') }}</dt>
                <dd>{{ d.location?.name ?? '–' }}</dd>
                <dt>{{ t('devices.detail.set') }}</dt>
                <dd data-testid="device-set">
                  @if (d.set; as set) {
                    <a [routerLink]="['/devices/sets', set.id]">{{
                      set.name
                    }}</a>
                  } @else {
                    –
                  }
                </dd>
                <dt>{{ t('devices.purchasedOn') }}</dt>
                <dd>
                  {{ d.purchasedOn ? (d.purchasedOn | missalDate) : '–' }}
                </dd>
                <dt>{{ t('devices.warrantyUntil') }}</dt>
                <dd>
                  {{ d.warrantyUntil ? (d.warrantyUntil | missalDate) : '–' }}
                </dd>
                @if (d.mdmId) {
                  <dt>{{ t('devices.mdmId') }}</dt>
                  <dd>{{ d.mdmId }}</dd>
                }
                @if (d.notes) {
                  <dt>{{ t('devices.notes') }}</dt>
                  <dd class="notes">{{ d.notes }}</dd>
                }
              </dl>
              @if (d.status !== 'retired') {
                <a
                  mat-stroked-button
                  [routerLink]="['/devices', d.id, 'edit']"
                  *missalCan="'device.manage'; scope: 'school'"
                >
                  <mat-icon aria-hidden="true">edit</mat-icon
                  >{{ t('devices.detail.edit') }}
                </a>
              }
            </mat-card-content>
          </mat-card>

          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('devices.status') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              @if (d.currentLoan; as loan) {
                <p class="loan" data-testid="current-loan">
                  <a [routerLink]="['/loans', loan.id]">{{
                    t('devices.detail.currentLoan', { name: loan.borrower })
                  }}</a>
                  @if (loan.dueOn) {
                    {{
                      t('devices.detail.dueOn', {
                        date: loan.dueOn | missalDate,
                      })
                    }}
                  }
                </p>
              }
              @if (d.events.length) {
                <div class="buttons">
                  @for (e of d.events; track e) {
                    <button
                      mat-stroked-button
                      type="button"
                      [disabled]="busy()"
                      (click)="startEvent(e)"
                    >
                      {{ t('devices.events.' + e) }}
                    </button>
                  }
                </div>
                @if (confirm() === 'retire') {
                  <div class="confirm" role="alert">
                    <p>{{ t('devices.retireConfirm') }}</p>
                    <button
                      mat-flat-button
                      type="button"
                      (click)="runEvent('retire')"
                    >
                      {{ t('devices.events.retire') }}
                    </button>
                    <button
                      mat-button
                      type="button"
                      (click)="confirm.set(null)"
                    >
                      {{ t('common.cancel') }}
                    </button>
                  </div>
                }
              } @else {
                <p class="muted">{{ t('devices.detail.noEvents') }}</p>
              }
            </mat-card-content>
          </mat-card>

          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('devices.detail.qr') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content class="qr">
              @if (qr()) {
                <img
                  [src]="qr()"
                  width="160"
                  height="160"
                  [alt]="t('devices.detail.qr') + ' ' + d.inventoryNumber"
                />
              }
              <p class="muted">{{ t('devices.detail.qrHint') }}</p>
              <p class="link mono" data-testid="qr-url">{{ d.qrUrl }}</p>
              <div class="buttons">
                <a
                  mat-stroked-button
                  routerLink="/devices/labels"
                  [queryParams]="{ ids: d.id }"
                  *missalCan="'device.labels.print'; scope: 'school'"
                >
                  <mat-icon aria-hidden="true">print</mat-icon
                  >{{ t('devices.detail.printLabel') }}
                </a>
                @if (d.status !== 'retired') {
                  <button
                    mat-button
                    type="button"
                    (click)="confirm.set('renewQr')"
                    *missalCan="'device.manage'; scope: 'school'"
                  >
                    {{ t('devices.detail.renewQr') }}
                  </button>
                }
              </div>
              @if (confirm() === 'renewQr') {
                <div class="confirm" role="alert">
                  <p>{{ t('devices.detail.renewQrConfirm') }}</p>
                  <button mat-flat-button type="button" (click)="renewQr()">
                    {{ t('devices.detail.renewQr') }}
                  </button>
                  <button mat-button type="button" (click)="confirm.set(null)">
                    {{ t('common.cancel') }}
                  </button>
                </div>
              }
            </mat-card-content>
          </mat-card>

          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('devices.detail.accessories') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              @if (d.accessories.length) {
                <ul class="accessories">
                  @for (a of d.accessories; track a.id) {
                    <li>
                      <span class="grow">
                        {{ t('devices.accessoryTypes.' + a.type) }}
                        @if (a.label) {
                          · {{ a.label }}
                        }
                      </span>
                      @if (canManage()) {
                        <mat-form-field subscriptSizing="dynamic" class="small">
                          <mat-select
                            [value]="a.status"
                            (selectionChange)="
                              setAccessoryStatus(a, $event.value)
                            "
                            [aria-label]="
                              t('devices.status') +
                              ' ' +
                              t('devices.accessoryTypes.' + a.type)
                            "
                          >
                            @for (s of accessoryStatuses; track s) {
                              <mat-option [value]="s">{{
                                t('devices.accessoryStatuses.' + s)
                              }}</mat-option>
                            }
                          </mat-select>
                        </mat-form-field>
                        <button
                          mat-icon-button
                          type="button"
                          (click)="removeAccessory(a)"
                          [attr.aria-label]="
                            t('devices.detail.removeAccessory', {
                              name: t('devices.accessoryTypes.' + a.type),
                            })
                          "
                        >
                          <mat-icon aria-hidden="true">delete</mat-icon>
                        </button>
                      } @else {
                        <span>{{
                          t('devices.accessoryStatuses.' + a.status)
                        }}</span>
                      }
                    </li>
                  }
                </ul>
              } @else {
                <p class="muted">{{ t('devices.detail.noAccessories') }}</p>
              }
              @if (canManage() && d.status !== 'retired') {
                <form
                  [formGroup]="accessoryForm"
                  (ngSubmit)="addAccessory()"
                  class="add"
                  novalidate
                >
                  <mat-form-field subscriptSizing="dynamic">
                    <mat-label>{{ t('devices.catalog.type') }}</mat-label>
                    <mat-select formControlName="type">
                      @for (type of accessoryTypes; track type) {
                        <mat-option [value]="type">{{
                          t('devices.accessoryTypes.' + type)
                        }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>
                  <mat-form-field subscriptSizing="dynamic" class="grow">
                    <mat-label>{{
                      t('devices.detail.accessoryLabel')
                    }}</mat-label>
                    <input
                      matInput
                      formControlName="label"
                      autocomplete="off"
                    />
                  </mat-form-field>
                  <button mat-stroked-button type="submit" [disabled]="busy()">
                    {{ t('devices.detail.addAccessory') }}
                  </button>
                </form>
              }
            </mat-card-content>
          </mat-card>

          <mat-card appearance="outlined" class="wide">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('devices.detail.history') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              @if (d.history.length) {
                <ol class="history" data-testid="device-history">
                  @for (h of d.history; track h.id) {
                    <li>
                      <time [attr.datetime]="h.at">{{
                        h.at | missalDate: 'dateTime'
                      }}</time>
                      <span class="what">{{
                        t('devices.historyActions.' + actionKey(h))
                      }}</span>
                      <span class="who">{{
                        h.actor ??
                          (h.actorKind === 'platform_support'
                            ? t('devices.detail.support')
                            : t('devices.detail.system'))
                      }}</span>
                      @for (c of h.changes; track c.field) {
                        <span class="change"
                          >{{ fieldLabel(c.field) }}:
                          {{ valueLabel(c.field, c.from) }} →
                          {{ valueLabel(c.field, c.to) }}</span
                        >
                      }
                    </li>
                  }
                </ol>
              } @else {
                <p class="muted">{{ t('devices.detail.noHistory') }}</p>
              }
            </mat-card-content>
          </mat-card>
        </div>
      }
    </ng-container>
  `,
  styles: `
    .links {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 0 0 16px;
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
    dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 6px 16px;
      margin: 12px 0 16px;
    }
    dt {
      color: var(--mat-sys-on-surface-variant);
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .notes {
      white-space: pre-line;
    }
    .mono {
      font-family: ui-monospace, monospace;
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 12px;
    }
    .confirm {
      margin-top: 12px;
      padding: 12px;
      border-radius: 12px;
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .confirm p {
      margin: 0 0 8px;
    }
    .qr img {
      display: block;
      background: #fff;
      padding: 8px;
      border-radius: 8px;
      margin-top: 12px;
    }
    .link {
      overflow-wrap: anywhere;
      font-size: 0.85em;
    }
    .accessories {
      list-style: none;
      padding: 0;
      margin: 12px 0;
    }
    .accessories li {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 0;
    }
    .grow {
      flex: 1;
    }
    .small {
      width: 140px;
    }
    .add {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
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
      padding: 8px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .what {
      font-weight: 500;
    }
    .who,
    time {
      color: var(--mat-sys-on-surface-variant);
    }
    .change {
      flex-basis: 100%;
      font-size: 0.9em;
    }
    .muted {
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
export class DeviceDetailPage {
  readonly id = input.required<string>();

  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly session = inject(SessionStore);
  private readonly fb = inject(FormBuilder);

  protected readonly accessoryTypes = ACCESSORY_TYPES;
  protected readonly accessoryStatuses = ACCESSORY_STATUSES;
  protected readonly device = signal<DeviceDetail | null>(null);
  protected readonly qr = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly message = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly confirm = signal<Confirm>(null);
  protected readonly canManage = computed(() =>
    this.session.can('device.manage', 'school'),
  );

  private models = new Map<string, string>();
  private locations = new Map<string, string>();

  protected readonly accessoryForm = this.fb.nonNullable.group({
    type: ['charger' as (typeof ACCESSORY_TYPES)[number]],
    label: [''],
  });

  constructor() {
    effect(() => {
      void this.load(this.id());
    });
  }

  private async load(id: string): Promise<void> {
    try {
      const [device, models, locations] = await Promise.all([
        firstValueFrom(
          this.http.get<DeviceDetail>(`/api/school/devices/${id}`),
        ),
        firstValueFrom(
          this.http.get<DeviceModelItem[]>('/api/school/device-models'),
        ),
        firstValueFrom(this.http.get<LocationItem[]>('/api/school/locations')),
      ]);
      this.models = new Map(
        models.map((m) => [m.id, `${m.manufacturer} ${m.name}`]),
      );
      this.locations = new Map(locations.map((l) => [l.id, l.name]));
      await this.show(device);
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  private async show(device: DeviceDetail): Promise<void> {
    this.device.set(device);
    this.qr.set(
      await toDataURL(device.qrUrl, {
        margin: 1,
        width: 320,
        errorCorrectionLevel: 'M',
      }),
    );
  }

  private async act(
    request: Promise<DeviceDetail>,
    message?: (d: DeviceDetail) => string,
  ): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    this.message.set(null);
    try {
      const d = await request;
      await this.show(d);
      if (message) this.message.set(message(d));
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    } finally {
      this.busy.set(false);
      this.confirm.set(null);
    }
  }

  protected startEvent(event: ManualDeviceEvent): void {
    if (event === 'retire') this.confirm.set('retire');
    else void this.runEvent(event);
  }

  protected runEvent(event: ManualDeviceEvent): Promise<void> {
    return this.act(
      firstValueFrom(
        this.http.post<DeviceDetail>(
          `/api/school/devices/${this.id()}/transition`,
          { event },
        ),
      ),
      (d) =>
        this.transloco.translate('devices.detail.statusChanged', {
          status: this.transloco.translate(`devices.statuses.${d.status}`),
        }),
    );
  }

  protected renewQr(): Promise<void> {
    return this.act(
      firstValueFrom(
        this.http.post<DeviceDetail>(
          `/api/school/devices/${this.id()}/qr-token`,
          {},
        ),
      ),
      () => this.transloco.translate('devices.detail.qrRenewed'),
    );
  }

  protected async addAccessory(): Promise<void> {
    const { type, label } = this.accessoryForm.getRawValue();
    await this.act(
      firstValueFrom(
        this.http.post<DeviceDetail>(
          `/api/school/devices/${this.id()}/accessories`,
          { type, label: label || null },
        ),
      ),
    );
    this.accessoryForm.reset({ type: 'charger', label: '' });
  }

  protected setAccessoryStatus(
    a: AccessoryItem,
    status: AccessoryStatus,
  ): Promise<void> {
    return this.act(
      firstValueFrom(
        this.http.put<DeviceDetail>(`/api/school/accessories/${a.id}`, {
          type: a.type,
          label: a.label,
          serialNumber: a.serialNumber,
          status,
        }),
      ),
    );
  }

  protected removeAccessory(a: AccessoryItem): Promise<void> {
    return this.act(
      firstValueFrom(
        this.http.delete<DeviceDetail>(`/api/school/accessories/${a.id}`),
      ),
    );
  }

  protected actionKey(h: DeviceHistoryEntry): string {
    return h.action.replace('.', '_');
  }

  protected fieldLabel(field: string): string {
    const key =
      field === 'modelId'
        ? 'model'
        : field === 'locationId'
          ? 'location'
          : field;
    return this.transloco.translate(`devices.${key}`);
  }

  protected valueLabel(field: string, value: unknown): string {
    if (value === null || value === undefined || value === '') return '–';
    const v = String(value);
    switch (field) {
      case 'status':
        return this.transloco.translate(`devices.statuses.${v}`);
      case 'condition':
        return this.transloco.translate(`devices.conditions.${v}`);
      case 'modelId':
        return this.models.get(v) ?? '–';
      case 'locationId':
        return this.locations.get(v) ?? '–';
      case 'purchasedOn':
      case 'warrantyUntil':
        return formatDate(v);
      default:
        return v;
    }
  }
}
