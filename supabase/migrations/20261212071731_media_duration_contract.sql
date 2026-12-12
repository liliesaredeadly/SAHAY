BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';

-- Catalog checked on the existing baseline: the multi-column duration CHECK is media_assets_check.
-- Nominal recording limits remain video 30 s / audio 60 s, with <=250 ms container/mux overhead.
-- Keep the true measured duration and raw source; never clamp metadata or truncate accepted evidence.
DO $$
DECLARE definition text;
BEGIN
 SELECT pg_get_constraintdef(oid) INTO definition FROM pg_constraint
 WHERE conrelid='public.media_assets'::regclass AND conname='media_assets_check' AND contype='c';
 IF definition IS NULL OR position('duration_seconds' IN definition)=0 THEN
  RAISE EXCEPTION 'Expected media duration constraint is absent; inspect the catalog before applying';
 END IF;
END$$;
ALTER TABLE public.media_assets DROP CONSTRAINT media_assets_check;
ALTER TABLE public.media_assets ADD CONSTRAINT media_assets_check CHECK(
 duration_seconds IS NULL OR (duration_seconds>0 AND
  ((kind='video' AND duration_seconds<=30.25) OR (kind='audio' AND duration_seconds<=60.25)))
);
NOTIFY pgrst,'reload schema';
COMMIT;
