-- Train: a plan that ends finishes its enrolment.
-- See docs/superpowers/specs/2026-12-19-catalogue-batch-1-design.md, "Weeks and the end".
--
-- Replaces train_save_result (029) with the same arguments. Two changes:
--   1. A save whose new state says the plan is complete ("finished": true) finishes an
--      active enrolment (status 'finished', ended_at now()) in the same transaction.
--   2. A correction may rewrite the session that finished a program, on the finished
--      enrolment. Its new state must still say finished: a correction never reopens it.
-- Nothing here ever sets an enrolment back to active. The rest is 029's text.
--
-- Apply as ONE TRANSACTION. Changes no existing row: no stored state says "finished" yet.
-- Grants are restated; CREATE OR REPLACE keeps them, so who may call it does not change.

CREATE OR REPLACE FUNCTION public.train_save_result(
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
    v_sets JSONB := COALESCE(NULLIF(p_sets, 'null'::jsonb), '[]'::jsonb);
    v_cardio JSONB := NULLIF(p_cardio, 'null'::jsonb);
    -- An absent key is NULL here, and means not finished: COALESCE keeps IF NOT v_completes from skipping.
    v_completes BOOLEAN := COALESCE((p_state_after -> 'finished') = 'true'::jsonb, FALSE);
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
        IF v_session.finished_at IS NOT NULL THEN
            RETURN;
        END IF;
        IF p_completion ->> 'completed_at' IS NULL OR p_completion ->> 'completed_date' IS NULL THEN
            RAISE EXCEPTION 'completion missing';
        END IF;
    ELSE
        IF v_enrolment_status = 'finished' THEN
            -- Only the session that finished it can be corrected, and it stays finished.
            IF (v_session.state_after -> 'finished') IS DISTINCT FROM 'true'::jsonb THEN
                RAISE EXCEPTION 'enrolment not active';
            END IF;
            IF NOT v_completes THEN
                RAISE EXCEPTION 'program stays finished';
            END IF;
        ELSIF v_enrolment_status <> 'active' THEN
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
        UPDATE public.workouts
        SET actual_duration_minutes = round((v_cardio ->> 'duration_minutes')::numeric)::int
        WHERE id = p_workout_id AND user_id = v_user_id;
    END IF;

    UPDATE public.program_sessions
    SET outcome = p_outcome,
        state_after = p_state_after,
        reasons = p_reasons,
        finished_at = COALESCE(finished_at, now())
    WHERE id = v_session.id AND user_id = v_user_id;

    -- The save that completes a plan finishes an active enrolment. SET sees the old row,
    -- so a finished one keeps its ended_at and is never set back to active.
    UPDATE public.program_enrolments
    SET state = p_state_after,
        revision = revision + 1,
        status = CASE WHEN status = 'active' AND v_completes THEN 'finished' ELSE status END,
        ended_at = CASE WHEN status = 'active' AND v_completes THEN now() ELSE ended_at END
    WHERE id = v_enrolment_id AND user_id = v_user_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.train_save_result(UUID, TEXT, JSONB, JSONB, JSONB, JSONB, JSONB, JSONB)
    FROM public, anon;
GRANT EXECUTE ON FUNCTION public.train_save_result(UUID, TEXT, JSONB, JSONB, JSONB, JSONB, JSONB, JSONB)
    TO authenticated;
