-- Custom migration: Löschfristen für das Audit-Log.
-- missal_app darf das Audit-Log nur lesen und ergänzen. Diese Funktion löscht
-- gezielt, und nur in der aktuellen Schule (app.school_id):
--   * Einträge zu Ausleihen, Meldungen und Terminen, die es nicht mehr gibt,
--   * alle übrigen Einträge, die älter als p_before sind, außer sie gehören zu
--     einer Ausleihe oder Meldung, die noch aufbewahrt wird.
-- Untergrenzen stehen hier, nicht in der API: Einträge jünger als 6 Monate
-- bleiben immer, und die allgemeine Frist muss mindestens 12 Monate sein.
CREATE FUNCTION public.purge_audit_logs(p_before timestamptz)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_school uuid := nullif(current_setting('app.school_id', true), '')::uuid;
  v_floor timestamptz := now() - interval '6 months';
  v_count integer;
BEGIN
  IF v_school IS NULL THEN
    RETURN 0;
  END IF;
  IF p_before > now() - interval '12 months' THEN
    RAISE EXCEPTION 'audit log must be kept at least 12 months';
  END IF;
  DELETE FROM audit_logs a
  WHERE a.school_id = v_school
    AND a.created_at < v_floor
    AND (
      (a.entity_type = 'loan'
        AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.id = a.entity_id))
      OR (a.entity_type = 'ticket'
        AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.id = a.entity_id))
      OR (a.entity_type = 'appointment'
        AND NOT EXISTS (SELECT 1 FROM appointments p WHERE p.id = a.entity_id))
      OR (a.created_at < p_before
        AND NOT (a.entity_type = 'loan'
          AND EXISTS (SELECT 1 FROM loans l WHERE l.id = a.entity_id))
        AND NOT (a.entity_type = 'ticket'
          AND EXISTS (SELECT 1 FROM tickets t WHERE t.id = a.entity_id)))
    );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.purge_audit_logs(timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.purge_audit_logs(timestamptz) TO missal_app;
