CREATE TABLE "usage_stats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"month" date NOT NULL,
	"metric" text NOT NULL,
	"key" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"days" integer DEFAULT 0 NOT NULL,
	"cost_cents" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_stats_metric" CHECK (metric in ('loan', 'ticket', 'appointment'))
);
--> statement-breakpoint
ALTER TABLE "usage_stats" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "usage_stats" ADD CONSTRAINT "usage_stats_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "usage_stats_uq" ON "usage_stats" USING btree ("school_id","month","metric","key");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "usage_stats" AS PERMISSIVE FOR ALL TO "missal_app" USING (school_id = (select nullif(current_setting('app.school_id', true), '')::uuid)) WITH CHECK (school_id = (select nullif(current_setting('app.school_id', true), '')::uuid));--> statement-breakpoint

-- Nur Zählungen, keine Personen. Gelöscht wird hier nichts.
GRANT SELECT, INSERT, UPDATE ON usage_stats TO missal_app;
