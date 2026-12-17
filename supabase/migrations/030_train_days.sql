-- Train: the weekdays an athlete picked for each kind of training.
-- See docs/superpowers/specs/2026-12-17-train-days-design.md
--
-- Days are reminders only: nothing in a program reads them. They belong to the kind of
-- training (strength, rower), not to one enrolment, so they outlive a change of program.
--
-- Changes no existing table or row. Apply this before deploying the code that reads it:
-- without the table Train still works, but the days stay hidden and every read logs an
-- error. Apply it as ONE TRANSACTION (psql: --single-transaction), so the table never
-- exists without its row security.

-- ─── train_days ──────────────────────────────────────────────────────────────
CREATE TABLE public.train_days (
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    domain TEXT NOT NULL,
    days SMALLINT[] NOT NULL DEFAULT '{}'
        CHECK (days <@ ARRAY[1,2,3,4,5,6,7]::smallint[] AND cardinality(days) <= 7),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, domain)
);

COMMENT ON TABLE public.train_days IS
    'The weekdays picked for each kind of training, one row per athlete and domain. Reminders only.';
COMMENT ON COLUMN public.train_days.days IS
    '1 (Monday) to 7 (Sunday). An empty list means none picked.';

CREATE TRIGGER set_train_days_updated_at
    BEFORE UPDATE ON public.train_days
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ─── Row security ────────────────────────────────────────────────────────────
ALTER TABLE public.train_days ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage their own train days"
    ON public.train_days FOR ALL
    USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

REVOKE ALL ON public.train_days FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.train_days TO authenticated;
