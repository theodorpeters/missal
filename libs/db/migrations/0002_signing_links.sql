CREATE TABLE "signing_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"loan_id" uuid NOT NULL,
	"agreement_id" uuid NOT NULL,
	"signer_role" "signer_role" NOT NULL,
	"recipient_name" text NOT NULL,
	"recipient_email" text,
	"token_hash" text NOT NULL,
	"created_by_membership_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"signature_id" uuid
);
--> statement-breakpoint
ALTER TABLE "signing_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "signatures" ALTER COLUMN "signer_membership_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "signatures" ADD COLUMN "signer_name" text;--> statement-breakpoint
ALTER TABLE "signatures" ADD CONSTRAINT "signatures_id_schoolId_unique" UNIQUE("id","school_id");--> statement-breakpoint
ALTER TABLE "signing_links" ADD CONSTRAINT "signing_links_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_links" ADD CONSTRAINT "signing_links_loan_fk" FOREIGN KEY ("loan_id","school_id") REFERENCES "public"."loans"("id","school_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_links" ADD CONSTRAINT "signing_links_agreement_fk" FOREIGN KEY ("agreement_id","school_id") REFERENCES "public"."loan_agreements"("id","school_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_links" ADD CONSTRAINT "signing_links_created_by_fk" FOREIGN KEY ("created_by_membership_id","school_id") REFERENCES "public"."memberships"("id","school_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_links" ADD CONSTRAINT "signing_links_signature_fk" FOREIGN KEY ("signature_id","school_id") REFERENCES "public"."signatures"("id","school_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "signing_links_token_uq" ON "signing_links" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "signing_links_loan_idx" ON "signing_links" USING btree ("loan_id");--> statement-breakpoint
ALTER TABLE "signatures" ADD CONSTRAINT "signatures_signer_known" CHECK (signer_membership_id is not null or signer_name is not null);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "signing_links" AS PERMISSIVE FOR ALL TO "missal_app" USING (school_id = (select nullif(current_setting('app.school_id', true), '')::uuid)) WITH CHECK (school_id = (select nullif(current_setting('app.school_id', true), '')::uuid));--> statement-breakpoint

-- Rechte und Suche per Token (vor der Anmeldung). Die Funktion gibt nur
-- Link- und Schul-ID zurück; alles Weitere liest die API unter RLS der Schule.
GRANT SELECT, INSERT, UPDATE, DELETE ON signing_links TO missal_app;
--> statement-breakpoint
CREATE FUNCTION public.find_signing_link(p_token_hash text)
RETURNS TABLE (id uuid, school_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT l.id, l.school_id FROM signing_links l WHERE l.token_hash = p_token_hash
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.find_signing_link(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.find_signing_link(text) TO missal_app;
