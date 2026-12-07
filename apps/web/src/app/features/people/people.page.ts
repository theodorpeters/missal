import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  computed,
  Component,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import {
  createAccountWithoutEmailSchema,
  createInvitationSchema,
  SCHOOL_ROLES,
  type CreatedAccountWithoutEmail,
  type CreatedInvitation,
  type SchoolRole,
} from '@missal/domain';
import { TranslocoDirective } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { SessionStore } from '../../core/session.store';
import { EmptyStateComponent } from '../../shared/empty-state.component';
import {
  applyServerErrors,
  errorKey,
  zodValidator,
} from '../../shared/zod-validator';
import { MissalDatePipe } from '../../shared/date.pipe';
import { MissalRolesPipe } from '../../shared/roles.pipe';

interface Member {
  membershipId: string;
  givenName: string;
  familyName: string;
  email: string | null;
  username: string | null;
  roles: SchoolRole[];
  classes: string[];
}

interface PendingInvitation {
  id: string;
  email: string | null;
  roles: SchoolRole[];
  expiresAt: string;
}

/** Personen der Schule, Einladungen und Konten ohne E-Mail. */
@Component({
  selector: 'missal-people-page',
  imports: [
    MissalRolesPipe,
    MissalDatePipe,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatTableModule,
    TranslocoDirective,
    CanDirective,
    EmptyStateComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './people.page.html',
  styleUrl: './people.page.scss',
})
export class PeoplePage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly fb = inject(FormBuilder).nonNullable;
  protected readonly session = inject(SessionStore);
  protected readonly errorKey = errorKey;
  protected readonly roles = SCHOOL_ROLES;
  protected readonly columns = ['name', 'login', 'roles', 'classes'];
  protected readonly shownColumns = computed(() =>
    this.session.can('user.roles.manage', 'school')
      ? [...this.columns, 'actions']
      : this.columns,
  );
  protected readonly confirmLeave = signal<string | null>(null);
  protected readonly leaveError = signal<string | null>(null);
  protected readonly leaveMessage = signal<string | null>(null);

  protected readonly members = signal<Member[]>([]);
  protected readonly pending = signal<PendingInvitation[]>([]);
  protected readonly createdInvitation = signal<CreatedInvitation | null>(null);
  protected readonly createdAccount = signal<CreatedAccountWithoutEmail | null>(
    null,
  );
  protected readonly inviteError = signal<string | null>(null);
  protected readonly accountError = signal<string | null>(null);
  protected readonly busy = signal(false);

  private readonly inv = createInvitationSchema.shape;
  protected readonly inviteForm = this.fb.group({
    email: ['', zodValidator(this.inv.email)],
    roles: [['teacher'] as SchoolRole[], zodValidator(this.inv.roles)],
  });
  private readonly acc = createAccountWithoutEmailSchema.shape;
  protected readonly accountForm = this.fb.group({
    givenName: ['', zodValidator(this.acc.givenName)],
    familyName: ['', zodValidator(this.acc.familyName)],
    username: ['', zodValidator(this.acc.username)],
    requiresGuardianConsent: [true],
  });

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  private async load(): Promise<void> {
    if (this.session.can('user.view')) {
      this.members.set(
        await firstValueFrom(this.http.get<Member[]>('/api/school/members')),
      );
    }
    if (this.session.can('user.invite', 'school')) {
      this.pending.set(
        await firstValueFrom(
          this.http.get<PendingInvitation[]>('/api/school/invitations'),
        ),
      );
    }
  }

  protected async invite(): Promise<void> {
    if (this.inviteForm.invalid) return this.inviteForm.markAllAsTouched();
    this.busy.set(true);
    this.inviteError.set(null);
    const { email, roles } = this.inviteForm.getRawValue();
    try {
      const created = await firstValueFrom(
        this.http.post<CreatedInvitation>('/api/school/invitations', {
          email: email || undefined,
          roles,
        }),
      );
      this.createdInvitation.set(created);
      this.inviteForm.reset({ email: '', roles: ['teacher'] });
      await this.load();
    } catch (e) {
      const err = toUiError(e);
      applyServerErrors(this.inviteForm, err.fields);
      this.inviteError.set(err.messageKey);
    } finally {
      this.busy.set(false);
    }
  }

  /** Person hat die Schule verlassen (Schul-Admin). */
  protected async leave(membershipId: string): Promise<void> {
    this.busy.set(true);
    this.leaveError.set(null);
    this.leaveMessage.set(null);
    try {
      await firstValueFrom(
        this.http.post(`/api/school/members/${membershipId}/leave`, {}),
      );
      this.confirmLeave.set(null);
      this.leaveMessage.set('people.left');
      await this.load();
    } catch (e) {
      this.leaveError.set(toUiError(e).messageKey);
    } finally {
      this.busy.set(false);
    }
  }

  protected async revoke(id: string): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/school/invitations/${id}`));
    await this.load();
  }

  protected async createAccount(): Promise<void> {
    if (this.accountForm.invalid) return this.accountForm.markAllAsTouched();
    this.busy.set(true);
    this.accountError.set(null);
    try {
      const created = await firstValueFrom(
        this.http.post<CreatedAccountWithoutEmail>(
          '/api/school/accounts/without-email',
          this.accountForm.getRawValue(),
        ),
      );
      this.createdAccount.set(created);
      this.accountForm.reset({
        givenName: '',
        familyName: '',
        username: '',
        requiresGuardianConsent: true,
      });
      await this.load();
    } catch (e) {
      const err = toUiError(e);
      applyServerErrors(this.accountForm, err.fields);
      if (err.code === 'USERNAME_TAKEN')
        applyServerErrors(this.accountForm, {
          username: 'errors.USERNAME_TAKEN',
        });
      this.accountError.set(err.messageKey);
    } finally {
      this.busy.set(false);
    }
  }

  protected async copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Zwischenablage nicht verfügbar: Der Link steht markierbar auf der Seite.
    }
  }

  protected print(): void {
    window.print();
  }
}
