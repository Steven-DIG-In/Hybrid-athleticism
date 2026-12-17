-- Train: published programs run by rule.
-- See docs/superpowers/specs/2026-12-16-train-section-design.md
--
-- Adds three owner-only tables, a third kind of workout ('train'), and the three
-- functions that are the only way the app saves Train data. Each function is one
-- transaction, so a session and the program state it produces are saved together
-- or not at all.
--
-- Apply this file as ONE TRANSACTION (psql: --single-transaction). The old workouts
-- checks are dropped and replaced in the middle of it, and the tables are useless
-- without their policies and functions. Run statement by statement, a failure part
-- way would leave production half changed, and the file could not be run again.
--
-- Changes no existing row. Applied to production on 17 December 2026.

-- ─── train_settings ──────────────────────────────────────────────────────────
CREATE TABLE public.train_settings (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    days_per_week SMALLINT NOT NULL CHECK (days_per_week BETWEEN 1 AND 7),
    levels JSONB NOT NULL DEFAULT '{}'::jsonb,
    weight_step_kg NUMERIC NOT NULL DEFAULT 2.5 CHECK (weight_step_kg > 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.train_settings IS
    'Train''s own settings, one row per athlete. Separate from the onboarding profile.';
COMMENT ON COLUMN public.train_settings.levels IS
    'Level per domain, e.g. { "strength": "intermediate" }.';

CREATE TRIGGER set_train_settings_updated_at
    BEFORE UPDATE ON public.train_settings
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ─── program_enrolments ──────────────────────────────────────────────────────
CREATE TABLE public.program_enrolments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    program_key TEXT NOT NULL,
    program_version INT NOT NULL,
    domain TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'paused', 'finished', 'stopped')),
    inputs JSONB NOT NULL,
    state JSONB NOT NULL CHECK (jsonb_typeof(state) = 'object'),
    revision INT NOT NULL DEFAULT 0,
    started_on DATE NOT NULL,
    ended_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.program_enrolments IS
    'One athlete running one version of one program. Definitions live in the repo.';
COMMENT ON COLUMN public.program_enrolments.state IS
    'Where the athlete is in the program: position, weights, paces.';
COMMENT ON COLUMN public.program_enrolments.revision IS
    'Rises by one when a session starts and with every change of state. Anything that changes '
    'state must match the revision it read and raise it, so no two changes can overwrite each other.';

CREATE UNIQUE INDEX idx_program_enrolments_one_active
    ON public.program_enrolments (user_id, domain)
    WHERE status = 'active';

-- ─── program_sessions ────────────────────────────────────────────────────────
CREATE TABLE public.program_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    enrolment_id UUID NOT NULL REFERENCES public.program_enrolments(id) ON DELETE CASCADE,
    workout_id UUID NOT NULL UNIQUE REFERENCES public.workouts(id) ON DELETE CASCADE,
    session_key TEXT NOT NULL,
    cycle INT NOT NULL,
    variant TEXT NOT NULL CHECK (variant IN ('full', 'short')),
    optional BOOLEAN NOT NULL DEFAULT FALSE,
    prescription JSONB NOT NULL,
    state_before JSONB NOT NULL,
    state_after JSONB,
    outcome JSONB,
    reasons JSONB,
    finished_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.program_sessions IS
    'What a program asked for and what came of it, one per Train workout. Open until finished_at is set.';
COMMENT ON COLUMN public.program_sessions.state_before IS
    'Program state this session was prescribed from. A correction is recalculated from it.';

CREATE INDEX idx_program_sessions_enrolment
    ON public.program_sessions (enrolment_id, finished_at);

-- ─── Row security ────────────────────────────────────────────────────────────
ALTER TABLE public.train_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.program_enrolments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.program_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage their own train settings"
    ON public.train_settings FOR ALL
    USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users manage their own program enrolments"
    ON public.program_enrolments FOR ALL
    USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users manage their own program sessions"
    ON public.program_sessions FOR ALL
    USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

REVOKE ALL ON public.train_settings FROM anon;
REVOKE ALL ON public.program_enrolments FROM anon;
REVOKE ALL ON public.program_sessions FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.train_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.program_enrolments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.program_sessions TO authenticated;

-- ─── workouts ────────────────────────────────────────────────────────────────
-- A train row gets the guarantee a blank row has (migration 028): no microcycle and
-- no inventory link, so it can never touch block progress. Names are kept from 028.
--
-- Every existing row already satisfies these. Today's check allows only 'programmed'
-- and 'blank', and for those two values each new condition reads the same as the old.
--
-- No IF EXISTS on purpose: if production's names have drifted this must stop here,
-- not leave the old checks in place beside the new ones.
ALTER TABLE public.workouts
    DROP CONSTRAINT workouts_source_check,
    DROP CONSTRAINT workouts_programmed_has_microcycle,
    DROP CONSTRAINT workouts_blank_has_no_block_link,
    ADD CONSTRAINT workouts_source_check
        CHECK (source IN ('programmed', 'blank', 'train')),
    ADD CONSTRAINT workouts_programmed_has_microcycle
        CHECK (source IN ('blank', 'train') OR microcycle_id IS NOT NULL),
    ADD CONSTRAINT workouts_blank_has_no_block_link
        CHECK (source NOT IN ('blank', 'train')
               OR (microcycle_id IS NULL AND session_inventory_id IS NULL));

-- One open Train session at a time, whichever program it belongs to.
CREATE UNIQUE INDEX idx_workouts_one_open_train
    ON public.workouts (user_id)
    WHERE source = 'train' AND NOT is_completed;

COMMENT ON COLUMN public.workouts.source IS
    'programmed = generated by the block pipeline; blank = athlete-built off-programme session; '
    'train = session of a Train program, with a program_sessions row.';

-- ─── Save functions ──────────────────────────────────────────────────────────
-- All three run with the caller's own rights, so row security and migration 026's
-- column grants still apply. Each also checks ownership itself. The user always comes
-- from auth.uid(), never from the arguments.
--
-- Lock order is enrolment, workout, program session. Everything is read again after
-- the enrolment lock is held, because the first read may be out of date by then.

-- Starts a program, stopping the one it replaces (if any) in the same step.
CREATE FUNCTION public.train_enrol(
    p_program_key TEXT,
    p_program_version INT,
    p_domain TEXT,
    p_inputs JSONB,
    p_state JSONB,
    p_started_on DATE,
    p_replace UUID DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_replaced_status TEXT;
    v_enrolment_id UUID;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'not authenticated';
    END IF;

    IF p_replace IS NOT NULL THEN
        SELECT status INTO v_replaced_status
        FROM public.program_enrolments
        WHERE id = p_replace AND user_id = v_user_id AND domain = p_domain
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'enrolment not found';
        END IF;
    END IF;

    -- Also catches a second tap: by then the first tap's enrolment is the active one.
    IF EXISTS (
        SELECT 1 FROM public.program_enrolments
        WHERE user_id = v_user_id AND domain = p_domain AND status = 'active'
          AND id IS DISTINCT FROM p_replace
    ) THEN
        RAISE EXCEPTION 'program already active';
    END IF;

    IF p_replace IS NOT NULL THEN
        -- One that already ended keeps its own ending.
        IF v_replaced_status NOT IN ('active', 'paused') THEN
            RAISE EXCEPTION 'enrolment not active';
        END IF;

        IF EXISTS (
            SELECT 1 FROM public.program_sessions
            WHERE enrolment_id = p_replace AND user_id = v_user_id AND finished_at IS NULL
        ) THEN
            RAISE EXCEPTION 'session still open';
        END IF;

        UPDATE public.program_enrolments
        SET status = 'stopped', ended_at = now(), revision = revision + 1
        WHERE id = p_replace AND user_id = v_user_id;
    END IF;

    BEGIN
        INSERT INTO public.program_enrolments
            (user_id, program_key, program_version, domain, inputs, state, started_on)
        VALUES
            (v_user_id, p_program_key, p_program_version, p_domain, p_inputs, p_state, p_started_on)
        RETURNING id INTO v_enrolment_id;
    EXCEPTION WHEN unique_violation THEN
        -- Two enrolments sent at the same moment: the index lets one through.
        RAISE EXCEPTION 'program already active';
    END;

    RETURN v_enrolment_id;
END;
$$;

-- Creates the workout, its sets and its program session.
-- Raises the revision, so a change of state read before the start (a weight drop, say)
-- finds no row to update, instead of being overwritten when this session finishes.
-- A second open Train session is refused by idx_workouts_one_open_train (23505).
CREATE FUNCTION public.train_start_session(
    p_enrolment_id UUID,
    p_expected_revision INT,
    p_session JSONB,
    p_workout JSONB,
    p_sets JSONB
) RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_enrolment public.program_enrolments%ROWTYPE;
    v_workout_id UUID;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'not authenticated';
    END IF;

    SELECT * INTO v_enrolment
    FROM public.program_enrolments
    WHERE id = p_enrolment_id AND user_id = v_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'enrolment not found';
    END IF;
    IF v_enrolment.status <> 'active' THEN
        RAISE EXCEPTION 'enrolment not active';
    END IF;
    IF v_enrolment.revision IS DISTINCT FROM p_expected_revision THEN
        RAISE EXCEPTION 'enrolment changed';
    END IF;

    UPDATE public.program_enrolments
    SET revision = revision + 1
    WHERE id = p_enrolment_id AND user_id = v_user_id;

    INSERT INTO public.workouts
        (user_id, source, name, modality, scheduled_date, is_allocated, is_completed,
         microcycle_id, session_inventory_id)
    VALUES
        (v_user_id, 'train', p_workout ->> 'name',
         (p_workout ->> 'modality')::public.workout_modality,
         (p_workout ->> 'scheduled_date')::date, TRUE, FALSE, NULL, NULL)
    RETURNING id INTO v_workout_id;

    -- Targets are set here and never again: migration 026 makes them write-once.
    INSERT INTO public.exercise_sets
        (workout_id, user_id, exercise_name, muscle_group, set_number, target_reps, target_weight_kg)
    SELECT v_workout_id, v_user_id, s.exercise_name, s.muscle_group, s.set_number,
           s.target_reps, s.target_weight_kg
    FROM jsonb_to_recordset(p_sets) AS s(
        exercise_name TEXT, muscle_group TEXT, set_number SMALLINT,
        target_reps SMALLINT, target_weight_kg NUMERIC
    );

    INSERT INTO public.program_sessions
        (user_id, enrolment_id, workout_id, session_key, cycle, variant, optional,
         prescription, state_before)
    VALUES
        (v_user_id, p_enrolment_id, v_workout_id,
         p_session ->> 'session_key',
         (p_session ->> 'cycle')::int,
         p_session ->> 'variant',
         (p_session ->> 'optional')::boolean,
         p_session -> 'prescription',
         p_session -> 'state_before');

    RETURN v_workout_id;
END;
$$;

-- Saves a session's log, its outcome and the program's new state.
--   finish   closes an open session; on one already finished it does nothing
--   correct  rewrites the latest finished session, keeping when it was done. Refused
--            once anything else has changed the program's state, such as an accepted
--            weight drop: the corrected state would undo that change.
CREATE FUNCTION public.train_save_result(
    p_workout_id UUID,
    p_mode TEXT,
    p_sets JSONB,
    p_cardio JSONB,
    p_outcome JSONB,
    p_state_after JSONB,
    p_reasons JSONB,
    p_completion JSONB
) RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_enrolment_id UUID;
    v_enrolment_status TEXT;
    v_enrolment_state JSONB;
    v_is_completed BOOLEAN;
    v_session public.program_sessions%ROWTYPE;
    v_latest_id UUID;
    v_updated INT;
    -- A JSON null and a missing argument mean the same thing.
    v_sets JSONB := COALESCE(NULLIF(p_sets, 'null'::jsonb), '[]'::jsonb);
    v_cardio JSONB := NULLIF(p_cardio, 'null'::jsonb);
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'not authenticated';
    END IF;
    IF p_mode IS NULL OR p_mode NOT IN ('finish', 'correct') THEN
        RAISE EXCEPTION 'unknown mode';
    END IF;

    SELECT enrolment_id INTO v_enrolment_id
    FROM public.program_sessions
    WHERE workout_id = p_workout_id AND user_id = v_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'session not found';
    END IF;

    SELECT status, state INTO v_enrolment_status, v_enrolment_state
    FROM public.program_enrolments
    WHERE id = v_enrolment_id AND user_id = v_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'enrolment not found';
    END IF;

    SELECT is_completed INTO v_is_completed
    FROM public.workouts
    WHERE id = p_workout_id AND user_id = v_user_id AND source = 'train'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'session not found';
    END IF;

    SELECT * INTO v_session
    FROM public.program_sessions
    WHERE workout_id = p_workout_id AND user_id = v_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'session not found';
    END IF;

    IF p_mode = 'finish' THEN
        -- A second tap, or a retry after a lost reply. A workout completed some other way
        -- has no finished_at, so its result was never saved and is saved now.
        IF v_session.finished_at IS NOT NULL THEN
            RETURN;
        END IF;
        IF p_completion ->> 'completed_at' IS NULL OR p_completion ->> 'completed_date' IS NULL THEN
            RAISE EXCEPTION 'completion missing';
        END IF;
    ELSE
        IF v_enrolment_status <> 'active' THEN
            RAISE EXCEPTION 'enrolment not active';
        END IF;
        IF NOT v_is_completed OR v_session.finished_at IS NULL THEN
            RAISE EXCEPTION 'session not correctable';
        END IF;
        IF EXISTS (
            SELECT 1 FROM public.program_sessions
            WHERE enrolment_id = v_enrolment_id AND user_id = v_user_id AND finished_at IS NULL
        ) THEN
            RAISE EXCEPTION 'session still open';
        END IF;

        SELECT id INTO v_latest_id
        FROM public.program_sessions
        WHERE enrolment_id = v_enrolment_id AND user_id = v_user_id AND finished_at IS NOT NULL
        ORDER BY finished_at DESC, created_at DESC
        LIMIT 1;

        IF v_latest_id <> v_session.id THEN
            RAISE EXCEPTION 'session not correctable';
        END IF;

        -- The program must still be where this session left it. A correction writes both
        -- states together, so the same session can be corrected again.
        IF v_enrolment_state IS DISTINCT FROM v_session.state_after THEN
            RAISE EXCEPTION 'session not correctable';
        END IF;
    END IF;

    UPDATE public.exercise_sets AS es
    SET actual_reps = s.reps,
        actual_weight_kg = s.weight_kg,
        logged_at = COALESCE(es.logged_at, now())
    FROM jsonb_to_recordset(v_sets) AS s(id UUID, reps SMALLINT, weight_kg NUMERIC)
    WHERE es.id = s.id AND es.workout_id = p_workout_id AND es.user_id = v_user_id;

    -- Every set sent must be one of this workout's, and sent once.
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated <> jsonb_array_length(v_sets) THEN
        RAISE EXCEPTION 'set not found';
    END IF;

    IF v_cardio IS NOT NULL THEN
        UPDATE public.cardio_logs AS c
        SET cardio_type = v.cardio_type,
            duration_minutes = v.duration_minutes,
            distance_km = v.distance_km,
            avg_pace_sec_per_km = v.avg_pace_sec_per_km,
            avg_heart_rate_bpm = v.avg_heart_rate_bpm,
            perceived_effort_rpe = v.perceived_effort_rpe,
            device_source = 'train'
        FROM jsonb_to_record(v_cardio) AS v(
            cardio_type TEXT, duration_minutes NUMERIC, distance_km NUMERIC,
            avg_pace_sec_per_km NUMERIC, avg_heart_rate_bpm SMALLINT, perceived_effort_rpe NUMERIC
        )
        WHERE c.workout_id = p_workout_id AND c.user_id = v_user_id;

        IF NOT FOUND THEN
            INSERT INTO public.cardio_logs
                (workout_id, user_id, cardio_type, duration_minutes, distance_km,
                 avg_pace_sec_per_km, avg_heart_rate_bpm, perceived_effort_rpe, device_source)
            SELECT p_workout_id, v_user_id, v.cardio_type, v.duration_minutes, v.distance_km,
                   v.avg_pace_sec_per_km, v.avg_heart_rate_bpm, v.perceived_effort_rpe, 'train'
            FROM jsonb_to_record(v_cardio) AS v(
                cardio_type TEXT, duration_minutes NUMERIC, distance_km NUMERIC,
                avg_pace_sec_per_km NUMERIC, avg_heart_rate_bpm SMALLINT, perceived_effort_rpe NUMERIC
            );
        END IF;
    END IF;

    IF p_mode = 'finish' THEN
        UPDATE public.workouts
        SET is_completed = TRUE,
            completed_at = (p_completion ->> 'completed_at')::timestamptz,
            completed_date = (p_completion ->> 'completed_date')::date,
            actual_duration_minutes = round((p_completion ->> 'duration_minutes')::numeric)::int
        WHERE id = p_workout_id AND user_id = v_user_id;
    ELSIF v_cardio IS NOT NULL THEN
        -- A corrected row may have new minutes. When it was done never changes.
        UPDATE public.workouts
        SET actual_duration_minutes = round((v_cardio ->> 'duration_minutes')::numeric)::int
        WHERE id = p_workout_id AND user_id = v_user_id;
    END IF;

    -- finished_at is the server's clock, so "latest" does not depend on the phone's.
    UPDATE public.program_sessions
    SET outcome = p_outcome,
        state_after = p_state_after,
        reasons = p_reasons,
        finished_at = COALESCE(finished_at, now())
    WHERE id = v_session.id AND user_id = v_user_id;

    UPDATE public.program_enrolments
    SET state = p_state_after,
        revision = revision + 1
    WHERE id = v_enrolment_id AND user_id = v_user_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.train_enrol(TEXT, INT, TEXT, JSONB, JSONB, DATE, UUID)
    FROM public, anon;
GRANT EXECUTE ON FUNCTION public.train_enrol(TEXT, INT, TEXT, JSONB, JSONB, DATE, UUID)
    TO authenticated;

REVOKE EXECUTE ON FUNCTION public.train_start_session(UUID, INT, JSONB, JSONB, JSONB)
    FROM public, anon;
GRANT EXECUTE ON FUNCTION public.train_start_session(UUID, INT, JSONB, JSONB, JSONB)
    TO authenticated;

REVOKE EXECUTE ON FUNCTION public.train_save_result(UUID, TEXT, JSONB, JSONB, JSONB, JSONB, JSONB, JSONB)
    FROM public, anon;
GRANT EXECUTE ON FUNCTION public.train_save_result(UUID, TEXT, JSONB, JSONB, JSONB, JSONB, JSONB, JSONB)
    TO authenticated;
