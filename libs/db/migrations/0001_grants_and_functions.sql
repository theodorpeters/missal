-- Custom migration: Rechte der Laufzeitrollen und Hilfsfunktionen.
-- Drizzle verwaltet Policies, aber keine GRANTs und keine Funktionen.
--
-- Die Rollen legt `pnpm db:roles` an (bzw. infra/postgres/init-roles.sh im Container):
--   missal_owner     besitzt die Tabellen, führt Migrationen aus
--   missal_app       API, Fachdaten der aktuellen Schule (NOBYPASSRLS)
--   missal_auth      Better Auth: Personen, Sitzungen, Passwörter (NOBYPASSRLS)
--   missal_platform  Plattform-Admin: Schulen, Admin-Einladungen (NOBYPASSRLS)
--
-- Regel für jede künftige Migration: Neue Tabelle = Grant in derselben Migration.
-- Der Mandanten-Test prüft, dass jede Tabelle RLS hat und missal_app nichts Fremdes sieht.

GRANT USAGE ON SCHEMA public TO missal_app, missal_auth, missal_platform;
--> statement-breakpoint

-- missal_app: alle Fachtabellen der aktuellen Schule
GRANT SELECT, INSERT, UPDATE, DELETE ON
  memberships, membership_roles, classes, class_staff, class_enrollments, guardian_links,
  invitations, support_grants,
  locations, device_models, device_sets, devices, accessories,
  loans, loan_items, agreement_templates, loan_agreements, signatures, handover_protocols,
  tickets, ticket_comments,
  school_holidays, appointment_series, appointment_slots, appointments,
  attachments, form_submissions, notifications, notification_deliveries, notification_preferences
TO missal_app;
--> statement-breakpoint
-- Personen: lesen und berichtigen; anlegen nur über das Auth-Modul.
GRANT SELECT, UPDATE ON users TO missal_app;
--> statement-breakpoint
GRANT SELECT, UPDATE ON schools TO missal_app;
--> statement-breakpoint
-- Audit-Log: nur anhängen und lesen. Kein UPDATE/DELETE → unveränderbar.
GRANT SELECT, INSERT ON audit_logs TO missal_app;
--> statement-breakpoint
-- Bewusst KEIN Zugriff für missal_app auf: sessions, accounts, verifications, two_factors, rate_limits.

-- missal_auth: Better Auth und Annahme von Einladungen
GRANT SELECT, INSERT, UPDATE, DELETE ON users, sessions, accounts, verifications, two_factors, rate_limits TO missal_auth;
--> statement-breakpoint
GRANT SELECT ON schools, memberships, membership_roles TO missal_auth;
--> statement-breakpoint
GRANT SELECT, UPDATE ON invitations TO missal_auth;
--> statement-breakpoint

-- missal_platform: Schulen, Admin-Einladungen, eigene Support-Freigaben
GRANT SELECT, INSERT, UPDATE ON schools TO missal_platform;
--> statement-breakpoint
GRANT SELECT, INSERT ON invitations TO missal_platform;
--> statement-breakpoint
GRANT SELECT ON support_grants TO missal_platform;
--> statement-breakpoint

-- QR-Scan: Token → Schule, ohne Schulkontext. SECURITY DEFINER läuft mit den Rechten
-- des Owners und umgeht RLS gezielt, gibt aber nur Schul-ID und -namen zurück.
CREATE FUNCTION public.resolve_qr_token(p_token text)
RETURNS TABLE (school_id uuid, school_name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT d.school_id, s.name
  FROM devices d
  JOIN schools s ON s.id = d.school_id
  WHERE d.qr_token = p_token
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.resolve_qr_token(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.resolve_qr_token(text) TO missal_app, missal_auth;
--> statement-breakpoint

-- Einladung per Token finden, ohne Schulkontext (vor der Anmeldung).
-- Gibt nur, was die Annahme-Seite braucht.
CREATE FUNCTION public.find_invitation(p_token_hash text)
RETURNS TABLE (
  id uuid, school_id uuid, school_name text, school_slug text, email text,
  roles school_role[], class_id uuid, expires_at timestamptz, accepted_at timestamptz, revoked_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT i.id, i.school_id, s.name, s.slug, i.email, i.roles, i.class_id, i.expires_at, i.accepted_at, i.revoked_at
  FROM invitations i
  JOIN schools s ON s.id = i.school_id
  WHERE i.token_hash = p_token_hash
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.find_invitation(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.find_invitation(text) TO missal_app, missal_auth;
