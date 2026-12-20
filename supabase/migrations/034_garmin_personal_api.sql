-- Garmin personal API: richer daily readings, activities, and a pull log.
-- Only the service role writes these tables, so owners get SELECT only.

-- An older, empty, unused garmin_activities (different schema) lives in the
-- database. Keep it under a new name rather than dropping it, and free its
-- index names so the new table's primary key can take garmin_activities_pkey.
DO $$
BEGIN
  IF to_regclass('public.garmin_activities') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'garmin_activities' AND column_name = 'garmin_id'
     ) THEN
    ALTER TABLE public.garmin_activities RENAME TO garmin_activities_legacy;
    ALTER TABLE public.garmin_activities_legacy
      RENAME CONSTRAINT garmin_activities_pkey TO garmin_activities_legacy_pkey;
    ALTER TABLE public.garmin_activities_legacy
      RENAME CONSTRAINT garmin_activities_user_id_garmin_activity_id_key
      TO garmin_activities_legacy_user_id_garmin_activity_id_key;
    ALTER INDEX public.idx_garmin_activities_user RENAME TO idx_garmin_activities_legacy_user;
    ALTER INDEX public.idx_garmin_activities_unprocessed RENAME TO idx_garmin_activities_legacy_unprocessed;
  END IF;
END $$;

ALTER TABLE garmin_daily
  ADD COLUMN hrv_weekly_avg int,
  ADD COLUMN hrv_baseline_low int,
  ADD COLUMN hrv_baseline_high int,
  ADD COLUMN body_battery_latest int,
  ADD COLUMN sleep_need_min int,
  ADD COLUMN pulled_at timestamptz;

CREATE TABLE garmin_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  garmin_id bigint NOT NULL,
  type_key text NOT NULL,
  name text,
  start_gmt timestamptz NOT NULL,
  start_local timestamp NOT NULL,
  duration_s numeric NOT NULL,
  distance_m numeric,
  avg_hr int,
  max_hr int,
  calories int,
  training_load numeric,
  aerobic_effect numeric,
  anaerobic_effect numeric,
  hr_zones_s numeric[],
  active_sets int,
  workout_id uuid REFERENCES workouts(id) ON DELETE SET NULL,
  raw jsonb NOT NULL,
  pulled_at timestamptz NOT NULL,
  UNIQUE (user_id, garmin_id),
  UNIQUE (workout_id)
);
CREATE INDEX idx_garmin_activities_user_start ON garmin_activities(user_id, start_local DESC);

CREATE TABLE garmin_pull_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  runner text NOT NULL CHECK (runner IN ('mac','vercel')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text CHECK (status IN ('ok','failed','rate_limited')),
  failed_step text,
  http_status int,
  days_written int NOT NULL DEFAULT 0,
  activities_written int NOT NULL DEFAULT 0,
  matched int NOT NULL DEFAULT 0
);
CREATE INDEX idx_garmin_pull_runs_user_started ON garmin_pull_runs(user_id, started_at DESC);

ALTER TABLE garmin_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE garmin_pull_runs ENABLE ROW LEVEL SECURITY;

CREATE POLICY garmin_activities_owner_select ON garmin_activities FOR SELECT
  USING (auth.uid() = user_id);
CREATE POLICY garmin_pull_runs_owner_select ON garmin_pull_runs FOR SELECT
  USING (auth.uid() = user_id);
