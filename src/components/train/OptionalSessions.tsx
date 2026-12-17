import { Button } from "@/components/ui/button"
import type { Prescription } from "@/lib/train/format"

/** The sessions he may do in place of the one shown. */
export function OptionalSessions({ options, chosen, onChoose }: {
    options: Prescription[]
    /** Key of the one that is shown now, if it is one of these. */
    chosen: string | undefined
    onChoose: (sessionKey: string) => void
}) {
    if (options.length === 0) return null
    return (
        <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-inter text-neutral-400">or</span>
            {options.map(o => (
                <Button
                    key={o.sessionKey}
                    variant={chosen === o.sessionKey ? "secondary" : "ghost"}
                    aria-pressed={chosen === o.sessionKey}
                    onClick={() => onChoose(o.sessionKey)}
                    className="px-3 normal-case"
                >
                    {o.name}
                </Button>
            ))}
        </div>
    )
}
