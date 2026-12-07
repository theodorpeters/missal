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
import { toSignal } from '@angular/core/rxjs-interop';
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
  CLASS_STAFF_KINDS,
  classInputSchema,
  type ClassDetail,
  type ClassStaffKind,
} from '@missal/domain';
import { firstValueFrom, type Observable } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { errorKey, zodValidator } from '../../shared/zod-validator';

interface Member {
  membershipId: string;
  givenName: string;
  familyName: string;
  roles: string[];
}

/** Eine Klasse: Schülerinnen und Schüler mit Eltern, Lehrkräfte, Daten. */
@Component({
  selector: 'missal-class-detail-page',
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
    MatSelectModule,
    CanDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <a mat-button routerLink="/classes" class="back">
        <mat-icon aria-hidden="true">arrow_back</mat-icon
        >{{ t('classes.title') }}
      </a>
      @if (message(); as m) {
        <p class="message" role="status">{{ m }}</p>
      }
      @if (error(); as e) {
        <p class="error" role="alert">{{ t(e) }}</p>
      }
      @if (cls(); as c) {
        <h1>{{ c.name }}</h1>
        <p class="sub">
          {{ c.schoolYear }}
          @if (c.archived) {
            · {{ t('classes.archived') }}
          }
        </p>
        <div class="grid">
          <mat-card appearance="outlined" class="wide">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('classes.detail.students') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              <ul class="students" data-testid="class-students">
                @for (s of c.students; track s.membershipId) {
                  <li>
                    <div class="row">
                      <strong>{{ s.name }}</strong>
                      @if (s.username) {
                        <span class="muted mono">{{ s.username }}</span>
                      }
                      @if (s.requiresGuardianConsent) {
                        <span class="muted">{{
                          t('classes.detail.minor')
                        }}</span>
                      }
                      <button
                        mat-icon-button
                        type="button"
                        [attr.aria-label]="
                          t('classes.detail.remove', { name: s.name })
                        "
                        (click)="removeStudent(s.membershipId)"
                      >
                        <mat-icon aria-hidden="true">person_remove</mat-icon>
                      </button>
                    </div>
                    <div class="row muted">
                      {{ t('classes.detail.guardians') }}:
                      @for (g of s.guardians; track g.membershipId) {
                        <span class="chip"
                          >{{ g.name }}
                          <button
                            mat-icon-button
                            type="button"
                            *missalCan="'guardian.manage'; scope: 'school'"
                            [attr.aria-label]="
                              t('classes.detail.unlink', { name: g.name })
                            "
                            (click)="unlink(s.membershipId, g.membershipId)"
                          >
                            <mat-icon aria-hidden="true">link_off</mat-icon>
                          </button></span
                        >
                      } @empty {
                        {{ t('classes.detail.noGuardians') }}
                      }
                    </div>
                    @if (linking() === s.membershipId) {
                      <div class="row">
                        @if (guardians().length) {
                          <mat-form-field subscriptSizing="dynamic">
                            <mat-label>{{
                              t('classes.detail.guardian')
                            }}</mat-label>
                            <mat-select [formControl]="guardianPick">
                              @for (g of guardians(); track g.membershipId) {
                                <mat-option [value]="g.membershipId"
                                  >{{ g.givenName }}
                                  {{ g.familyName }}</mat-option
                                >
                              }
                            </mat-select>
                          </mat-form-field>
                          <button
                            mat-flat-button
                            type="button"
                            [disabled]="!guardianPick.value || busy()"
                            (click)="link(s.membershipId)"
                          >
                            {{ t('classes.detail.link') }}
                          </button>
                        } @else {
                          <span class="muted">{{
                            t('classes.detail.noGuardianAccounts')
                          }}</span>
                        }
                        <button
                          mat-button
                          type="button"
                          (click)="linking.set(null)"
                        >
                          {{ t('loans.actions.back') }}
                        </button>
                      </div>
                    } @else {
                      <button
                        mat-button
                        type="button"
                        *missalCan="'guardian.manage'; scope: 'school'"
                        (click)="linking.set(s.membershipId)"
                      >
                        {{ t('classes.detail.linkGuardian') }}
                      </button>
                    }
                  </li>
                } @empty {
                  <li class="muted">{{ t('classes.detail.noStudents') }}</li>
                }
              </ul>
            </mat-card-content>
          </mat-card>

          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('classes.detail.addStudents') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              <mat-form-field class="full">
                <mat-label>{{ t('classes.detail.search') }}</mat-label>
                <input
                  matInput
                  [formControl]="search"
                  autocomplete="off"
                  data-testid="student-search"
                />
              </mat-form-field>
              <ul class="pick" data-testid="student-candidates">
                @for (m of candidates(); track m.membershipId) {
                  <li>
                    <mat-checkbox
                      [checked]="picked().has(m.membershipId)"
                      (change)="toggle(m.membershipId, $event.checked)"
                      >{{ m.givenName }} {{ m.familyName }}</mat-checkbox
                    >
                  </li>
                }
              </ul>
              <button
                mat-flat-button
                type="button"
                [disabled]="picked().size === 0 || busy()"
                (click)="addStudents()"
              >
                {{ t('classes.detail.add', { count: picked().size }) }}
              </button>
            </mat-card-content>
          </mat-card>

          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('classes.detail.staff') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              <ul class="pick" data-testid="class-staff">
                @for (s of c.staff; track s.membershipId) {
                  <li class="row">
                    {{ s.name }} · {{ t('classes.staffKinds.' + s.kind) }}
                    <button
                      mat-icon-button
                      type="button"
                      [attr.aria-label]="
                        t('classes.detail.remove', { name: s.name })
                      "
                      (click)="removeStaff(s.membershipId)"
                    >
                      <mat-icon aria-hidden="true">person_remove</mat-icon>
                    </button>
                  </li>
                } @empty {
                  <li class="muted">{{ t('classes.detail.noStaff') }}</li>
                }
              </ul>
              <div class="row">
                <mat-form-field subscriptSizing="dynamic">
                  <mat-label>{{ t('classes.detail.addStaff') }}</mat-label>
                  <mat-select [formControl]="teacherPick">
                    @for (m of teachers(); track m.membershipId) {
                      <mat-option [value]="m.membershipId"
                        >{{ m.givenName }} {{ m.familyName }}</mat-option
                      >
                    }
                  </mat-select>
                </mat-form-field>
                <mat-form-field subscriptSizing="dynamic">
                  <mat-label>{{ t('classes.detail.asKind') }}</mat-label>
                  <mat-select [formControl]="kindPick">
                    @for (k of kinds; track k) {
                      <mat-option [value]="k">{{
                        t('classes.staffKinds.' + k)
                      }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>
                <button
                  mat-stroked-button
                  type="button"
                  [disabled]="!teacherPick.value || busy()"
                  (click)="addStaff()"
                >
                  {{ t('classes.detail.link') }}
                </button>
              </div>
            </mat-card-content>
          </mat-card>

          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('classes.detail.edit') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              <form [formGroup]="form" (ngSubmit)="save()">
                <mat-form-field>
                  <mat-label>{{ t('classes.name') }}</mat-label>
                  <input matInput formControlName="name" />
                  @if (errorKey(form.controls.name); as key) {
                    <mat-error>{{ t(key) }}</mat-error>
                  }
                </mat-form-field>
                <mat-form-field>
                  <mat-label>{{ t('classes.schoolYear') }}</mat-label>
                  <input matInput formControlName="schoolYear" />
                  @if (errorKey(form.controls.schoolYear); as key) {
                    <mat-error>{{ t(key) }}</mat-error>
                  }
                </mat-form-field>
                <div class="row">
                  <button mat-flat-button type="submit" [disabled]="busy()">
                    {{ t('classes.detail.save') }}
                  </button>
                  <button
                    mat-stroked-button
                    type="button"
                    [disabled]="busy()"
                    (click)="archive(!c.archived)"
                  >
                    {{
                      t(
                        c.archived
                          ? 'classes.detail.unarchive'
                          : 'classes.detail.archive'
                      )
                    }}
                  </button>
                </div>
              </form>
            </mat-card-content>
          </mat-card>
        </div>
      }
    </ng-container>
  `,
  styles: `
    .back {
      margin-left: -12px;
    }
    h1 {
      margin: 0;
    }
    h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .sub,
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .mono {
      font-family: ui-monospace, monospace;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
      gap: 16px;
      align-items: start;
      margin-top: 16px;
    }
    .wide {
      grid-column: 1 / -1;
    }
    .students,
    .pick {
      list-style: none;
      margin: 0 0 12px;
      padding: 0;
      display: grid;
      gap: 8px;
    }
    .students > li {
      padding-bottom: 8px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 12px;
    }
    .chip {
      display: inline-flex;
      align-items: center;
    }
    .full {
      width: 100%;
    }
    form {
      display: grid;
      gap: 4px;
    }
    .message {
      color: var(--mat-sys-primary);
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class ClassDetailPage {
  readonly id = input.required<string>();

  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly fb = inject(FormBuilder);
  protected readonly errorKey = errorKey;
  protected readonly kinds = CLASS_STAFF_KINDS;
  protected readonly cls = signal<ClassDetail | null>(null);
  protected readonly members = signal<Member[]>([]);
  protected readonly picked = signal<ReadonlySet<string>>(new Set());
  protected readonly linking = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly message = signal<string | null>(null);

  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly guardianPick = new FormControl<string | null>(null);
  protected readonly teacherPick = new FormControl<string | null>(null);
  protected readonly kindPick = new FormControl<ClassStaffKind>('homeroom', {
    nonNullable: true,
  });
  protected readonly form = this.fb.nonNullable.group({
    name: ['', zodValidator(classInputSchema.shape.name)],
    schoolYear: ['', zodValidator(classInputSchema.shape.schoolYear)],
  });

  private readonly term = toSignal(this.search.valueChanges, {
    initialValue: '',
  });
  /** Schüler/innen, die (noch) nicht in dieser Klasse sind, nach Suchbegriff. */
  protected readonly candidates = computed(() => {
    const q = this.term().trim().toLowerCase();
    const inClass = new Set(this.cls()?.students.map((s) => s.membershipId));
    if (q.length < 2) return [];
    return this.members()
      .filter(
        (m) =>
          m.roles.includes('student') &&
          !inClass.has(m.membershipId) &&
          `${m.givenName} ${m.familyName}`.toLowerCase().includes(q),
      )
      .slice(0, 20);
  });
  protected readonly teachers = computed(() =>
    this.members().filter((m) => m.roles.includes('teacher')),
  );
  protected readonly guardians = computed(() =>
    this.members().filter((m) => m.roles.includes('guardian')),
  );

  constructor() {
    effect(() => void this.load(this.id()));
  }

  private async load(id: string): Promise<void> {
    try {
      const [cls, members] = await Promise.all([
        firstValueFrom(this.http.get<ClassDetail>(`/api/school/classes/${id}`)),
        firstValueFrom(this.http.get<Member[]>('/api/school/members')),
      ]);
      this.show(cls);
      this.members.set(members);
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  private show(c: ClassDetail): void {
    this.cls.set(c);
    this.form.reset({ name: c.name, schoolYear: c.schoolYear });
  }

  protected toggle(id: string, on: boolean): void {
    const next = new Set(this.picked());
    if (on) next.add(id);
    else next.delete(id);
    this.picked.set(next);
  }

  protected async addStudents(): Promise<void> {
    await this.run(
      this.http.post<ClassDetail>(`/api/school/classes/${this.id()}/students`, {
        membershipIds: [...this.picked()],
      }),
    );
    this.picked.set(new Set());
    this.search.setValue('');
  }

  protected async removeStudent(membershipId: string): Promise<void> {
    await this.run(
      this.http.delete<ClassDetail>(
        `/api/school/classes/${this.id()}/students/${membershipId}`,
      ),
    );
  }

  protected async addStaff(): Promise<void> {
    await this.run(
      this.http.post<ClassDetail>(`/api/school/classes/${this.id()}/staff`, {
        membershipId: this.teacherPick.value,
        kind: this.kindPick.value,
      }),
    );
    this.teacherPick.setValue(null);
  }

  protected async removeStaff(membershipId: string): Promise<void> {
    await this.run(
      this.http.delete<ClassDetail>(
        `/api/school/classes/${this.id()}/staff/${membershipId}`,
      ),
    );
  }

  protected async link(studentMembershipId: string): Promise<void> {
    const ok = await this.run(
      this.http.post('/api/school/guardian-links', {
        studentMembershipId,
        guardianMembershipId: this.guardianPick.value,
      }),
      true,
    );
    if (ok) {
      this.linking.set(null);
      this.guardianPick.setValue(null);
    }
  }

  protected async unlink(student: string, guardian: string): Promise<void> {
    await this.run(
      this.http.delete(`/api/school/guardian-links/${student}/${guardian}`),
      true,
    );
  }

  protected async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const ok = await this.run(
      this.http.put<ClassDetail>(
        `/api/school/classes/${this.id()}`,
        this.form.getRawValue(),
      ),
    );
    if (ok) this.message.set(this.transloco.translate('deviceSets.saved'));
  }

  protected async archive(on: boolean): Promise<void> {
    await this.run(
      this.http.post<ClassDetail>(
        `/api/school/classes/${this.id()}/${on ? 'archive' : 'unarchive'}`,
        {},
      ),
    );
  }

  /** Aufruf ausführen; liefert er keine Klasse, wird sie neu geladen. */
  private async run(
    call: Observable<unknown>,
    reload = false,
  ): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    this.message.set(null);
    try {
      const res = await firstValueFrom(call);
      if (reload || !res) {
        this.show(
          await firstValueFrom(
            this.http.get<ClassDetail>(`/api/school/classes/${this.id()}`),
          ),
        );
      } else this.show(res as ClassDetail);
      return true;
    } catch (e) {
      const err = toUiError(e);
      for (const [field, key] of Object.entries(err.fields)) {
        this.form.get(field)?.setErrors({ server: key });
      }
      this.error.set(Object.values(err.fields)[0] ?? err.messageKey);
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
