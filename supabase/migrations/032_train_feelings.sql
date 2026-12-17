-- Train: how a lift or a whole session felt, with a note.
-- See docs/superpowers/specs/2026-12-17-catalogue-filters-design.md
--
-- For the athlete to look back on. Nothing in a program reads it: a face never changes a weight.
--
-- Changes no existing table or row. Applied to production on 17 December 2026. Apply this before deploying the code that reads it:
-- without the table Train still works, but the faces stay hidden and every read logs an
-- error. Apply it as ONE TRANSACTION (psql: --single-transaction), so the table never
-- exists without its row security.

-- ─── train_feelings ──────────────────────────────────────────────────────────
CREATE TABLE public.train_feelings (
    workout_id UUID NOT NULL REFERENCES public.workouts(id) ON DELETE CASCADE,
    part TEXT NOT NULL CHECK (part <> ''),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    face SMALLINT CHECK (face BETWEEN 1 AND 5),
    note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (workout_id, part),
    CHECK (face IS NOT NULL OR note <> '')
);

COMMENT ON TABLE public.train_feelings IS
    'How one lift or a whole Train session felt. Taking both the face and the note away deletes the row.';
COMMENT ON COLUMN public.train_feelings.part IS
    'The key of the lift in its program, or "session" for the whole session.';
COMMENT ON COLUMN public.train_feelings.face IS
    '1 (awful) to 5 (great). Null when there is only a note.';

CREATE INDEX idx_train_feelings_user ON public.train_feelings (user_id);

CREATE TRIGGER set_train_feelings_updated_at
    BEFORE UPDATE ON public.train_feelings
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ─── Row security ────────────────────────────────────────────────────────────
ALTER TABLE public.train_feelings ENABLE ROW LEVEL SECURITY;

-- The workout is checked too: its key is not secret, and a row on someone else's would block theirs.
CREATE POLICY "Users manage how their own train sessions felt"
    ON public.train_feelings FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.workouts w
            WHERE w.id = workout_id AND w.user_id = auth.uid() AND w.source = 'train'
        )
    );

REVOKE ALL ON public.train_feelings FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.train_feelings TO authenticated;
