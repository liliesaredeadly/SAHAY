-- Local PostgreSQL need not have Supabase Realtime installed. When its
-- publication exists, add the app tables without disturbing other subscribers.
BEGIN;
DO $$
DECLARE v_table text;
BEGIN
  IF EXISTS(SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
    FOR v_table IN SELECT unnest(ARRAY['incidents','humanitarian_needs','original_reports','media_assets']) LOOP
      IF NOT EXISTS(SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename=v_table) THEN
        EXECUTE format('ALTER PUBLICATION %I ADD TABLE %I.%I','supabase_realtime','public',v_table);
      END IF;
    END LOOP;
  END IF;
END$$;
COMMIT;
