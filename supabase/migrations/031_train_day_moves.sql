-- Train: sessions the athlete moved to another day.
-- See docs/superpowers/specs/2026-12-17-train-dashboard-design.md
--
-- The dates of sessions are worked out from the picked weekdays and the program's queue,
-- and never stored. A row here says only "the session of this date is on that date instead".
-- Like the days, moves belong to the kind of training (strength, rower), not to one enrolment.
--
-- Changes no existing table or row. Apply this before deploying the code that reads it:
-- without the table Train still works, but the days and the plan stay hidden, every read logs
-- an error, and changed days cannot be saved. Apply it as ONE TRANSACTION
-- (psql: --single-transaction), so the table never exists without its row security.

-- ─── train_day_moves ─────────────────────────────────────────────────────────
CREATE TABLE public.train_day_moves (
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    domain TEXT NOT NULL,
    from_date DATE NOT NULL,
    to_date DATE NOT NULL CHECK (to_date <> from_date),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, domain, from_date)
);

COMMENT ON TABLE public.train_day_moves IS
    'Sessions moved to another day, one row per athlete, domain and original date. Moving one back deletes its row.';
COMMENT ON COLUMN public.train_day_moves.from_date IS
    'The date the picked weekdays gave the session.';
COMMENT ON COLUMN public.train_day_moves.to_date IS
    'The date it is on instead.';

-- ─── Row security ────────────────────────────────────────────────────────────
ALTER TABLE public.train_day_moves ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage their own train day moves"
    ON public.train_day_moves FOR ALL
    USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

REVOKE ALL ON public.train_day_moves FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.train_day_moves TO authenticated;
