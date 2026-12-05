import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  FormBuilder,
  ReactiveFormsModule,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import {
  AGREEMENT_PLACEHOLDERS,
  agreementTemplateSchema,
  formatDate,
  renderAgreement,
  todayInBerlin,
  unknownPlaceholders,
  type AgreementTemplateInfo,
  type AgreementTemplateOverview,
} from '@missal/domain';
import { firstValueFrom, startWith } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { SessionStore } from '../../core/session.store';
import { MissalDatePipe } from '../../shared/date.pipe';
import { errorKey, zodValidator } from '../../shared/zod-validator';

function knownPlaceholders(control: AbstractControl): ValidationErrors | null {
  return unknownPlaceholders(String(control.value ?? '')).length > 0
    ? { zod: 'agreements.validation.unknownPlaceholder' }
    : null;
}

/** Vertragsvorlage der Schule bearbeiten; Speichern veröffentlicht eine neue Fassung. */
@Component({
  selector: 'missal-agreement-template-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoDirective,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MissalDatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <a mat-button routerLink="/loans" class="back">
        <mat-icon aria-hidden="true">arrow_back</mat-icon
        >{{ t('loans.actions.back') }}
      </a>
      <h1>{{ t('agreements.template.title') }}</h1>
      <p class="sub">{{ t('agreements.template.intro') }}</p>
      @if (overview(); as o) {
        <p data-testid="template-current">
          @if (o.current; as c) {
            {{
              t('agreements.template.current', {
                version: c.version,
                date: c.publishedAt | missalDate,
              })
            }}
          } @else {
            {{ t('agreements.template.none') }}
          }
        </p>
      }
      @if (message(); as m) {
        <p class="message" role="status">{{ m }}</p>
      }
      @if (error(); as e) {
        <p class="error" role="alert">{{ t(e) }}</p>
      }

      <div class="grid">
        <mat-card appearance="outlined">
          <mat-card-content>
            <form [formGroup]="form" (ngSubmit)="publish()">
              <mat-form-field>
                <mat-label>{{ t('agreements.template.name') }}</mat-label>
                <input matInput formControlName="title" />
                @if (errorKey(form.controls.title); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
              <mat-form-field>
                <mat-label>{{ t('agreements.template.body') }}</mat-label>
                <textarea
                  #body
                  matInput
                  rows="16"
                  formControlName="bodyMarkdown"
                  aria-describedby="placeholder-help"
                ></textarea>
                @if (errorKey(form.controls.bodyMarkdown); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
              <p id="placeholder-help" class="hint">
                {{ t('agreements.template.placeholderHelp') }}
              </p>
              <ul class="placeholders">
                @for (p of placeholders; track p.key) {
                  <li>
                    <button
                      mat-stroked-button
                      type="button"
                      (click)="insert(p.token)"
                    >
                      <code>{{ p.token }}</code>
                    </button>
                    <span>{{ t('agreements.placeholders.' + p.key) }}</span>
                  </li>
                }
              </ul>
              <button mat-flat-button type="submit" [disabled]="busy()">
                {{ t('agreements.template.publish') }}
              </button>
            </form>
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined">
          <mat-card-header>
            <mat-card-title
              ><h2>{{ t('agreements.template.preview') }}</h2></mat-card-title
            >
          </mat-card-header>
          <mat-card-content>
            <div
              class="text"
              tabindex="0"
              role="region"
              [attr.aria-label]="t('agreements.template.preview')"
              data-testid="template-preview"
              [textContent]="preview()"
            ></div>
          </mat-card-content>
        </mat-card>

        @if (overview()?.versions?.length) {
          <mat-card appearance="outlined" class="wide">
            <mat-card-header>
              <mat-card-title
                ><h2>
                  {{ t('agreements.template.versions') }}
                </h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              <ul class="versions">
                @for (v of overview()?.versions; track v.id) {
                  <li>
                    {{
                      t('agreements.template.version', {
                        version: v.version,
                        title: v.title,
                        date: v.publishedAt | missalDate,
                      })
                    }}
                    @if (v.retiredAt) {
                      <span class="muted">{{
                        t('agreements.template.retired', {
                          date: v.retiredAt | missalDate,
                        })
                      }}</span>
                    }
                  </li>
                }
              </ul>
            </mat-card-content>
          </mat-card>
        }
      </div>
    </ng-container>
  `,
  styles: `
    .back {
      margin-left: -12px;
    }
    .sub,
    .hint,
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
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
    form {
      display: grid;
      gap: 8px;
    }
    textarea {
      font-family: ui-monospace, monospace;
    }
    .placeholders {
      list-style: none;
      padding: 0;
      margin: 0 0 8px;
      display: grid;
      gap: 6px;
    }
    .placeholders li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .text {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      max-height: 520px;
      overflow: auto;
      padding: 12px 16px;
      border-radius: 8px;
      background: var(--mat-sys-surface-container);
    }
    .versions {
      margin: 0;
      padding-left: 20px;
    }
    .message {
      color: var(--mat-sys-primary);
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class AgreementTemplatePage {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly session = inject(SessionStore);
  protected readonly errorKey = errorKey;
  protected readonly placeholders = AGREEMENT_PLACEHOLDERS.map((key) => ({
    key,
    token: `{{${key}}}`,
  }));

  private readonly bodyField =
    viewChild.required<ElementRef<HTMLTextAreaElement>>('body');
  protected readonly overview = signal<AgreementTemplateOverview | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly message = signal<string | null>(null);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    title: ['', zodValidator(agreementTemplateSchema.shape.title)],
    bodyMarkdown: [
      '',
      [
        zodValidator(agreementTemplateSchema.shape.bodyMarkdown),
        knownPlaceholders,
      ],
    ],
  });

  private readonly body = toSignal(
    this.form.controls.bodyMarkdown.valueChanges.pipe(startWith('')),
    { initialValue: '' },
  );

  protected readonly preview = computed(() => {
    const today = formatDate(todayInBerlin());
    return renderAgreement(this.body(), {
      name: this.transloco.translate('agreements.sample.name'),
      class: '7b',
      school: this.session.context()?.school.name ?? '',
      devices: this.transloco.translate('agreements.sample.devices'),
      startsOn: today,
      dueOn: this.transloco.translate('agreements.openEnd'),
      date: today,
    });
  });

  constructor() {
    void this.load(true);
  }

  private async load(fill: boolean): Promise<void> {
    try {
      const o = await firstValueFrom(
        this.http.get<AgreementTemplateOverview>(
          '/api/school/agreement-templates',
        ),
      );
      this.overview.set(o);
      if (fill && o.current) {
        this.form.setValue({
          title: o.current.title,
          bodyMarkdown: o.current.bodyMarkdown,
        });
      } else if (fill) {
        this.form.setValue({
          title: this.transloco.translate('agreements.template.defaultTitle'),
          // In den Texten stehen Platzhalter als [[name]], damit Transloco sie
          // nicht selbst ersetzt.
          bodyMarkdown: this.transloco
            .translate('agreements.template.defaultBody')
            .replace(/\[\[(\w+)\]\]/g, '{{$1}}'),
        });
      }
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  protected insert(token: string): void {
    const el = this.bodyField().nativeElement;
    const control = this.form.controls.bodyMarkdown;
    const value = control.value;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    control.setValue(value.slice(0, start) + token + value.slice(end));
    control.markAsDirty();
    el.focus();
    el.setSelectionRange(start + token.length, start + token.length);
  }

  protected async publish(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.busy.set(true);
    this.error.set(null);
    this.message.set(null);
    try {
      const saved = await firstValueFrom(
        this.http.post<AgreementTemplateInfo>(
          '/api/school/agreement-templates',
          this.form.getRawValue(),
        ),
      );
      this.message.set(
        this.transloco.translate('agreements.template.published', {
          version: saved.version,
        }),
      );
      await this.load(false);
    } catch (e) {
      const err = toUiError(e);
      for (const [field, key] of Object.entries(err.fields)) {
        this.form.get(field)?.setErrors({ server: key });
      }
      this.error.set(err.messageKey);
    } finally {
      this.busy.set(false);
    }
  }
}
