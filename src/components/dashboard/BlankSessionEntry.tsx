import { getOpenBlankSession } from "@/lib/actions/blank-session.actions"
import { EntryLink } from "./EntryLink"

/** Entry to off-programme training, or the way back into a session left open. */
export async function BlankSessionEntry() {
    const open = await getOpenBlankSession()
    const session = open.success ? open.data : null

    return (
        <EntryLink
            href={session ? `/session/${session.id}` : "/session/new"}
            className={session ? "border-amber-500/50 text-amber-400" : undefined}
        >
            {session ? `Resume blank session (${session.exercise_sets.length} sets)` : "Blank session"}
        </EntryLink>
    )
}
