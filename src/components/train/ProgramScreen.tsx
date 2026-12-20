"use client"

import Link from "next/link"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { getCatalogue } from "@/lib/actions/train-programs.actions"
import type { ProgramDefinition } from "@/lib/train/format"
import { LoadView } from "./LoadView"
import { ProgramCard } from "./ProgramCard"
import { ProgramGuidance } from "./ProgramGuidance"
import { ProgramRules } from "./ProgramRules"
import { SessionList } from "./SessionList"
import { useLoad } from "./use-load"

/** The definition arrives from the page; the verdict and whether he is on it come from the server. */
export function ProgramScreen({ def }: { def: ProgramDefinition }) {
    const { state, retry } = useLoad(getCatalogue)
    const item = state.status === "ready"
        ? state.data.sections.flatMap(s => s.items).find(i => i.def.key === def.key)
        : undefined
    const active = item?.active?.enrolmentId ?? null

    return (
        <div className="space-y-6">
            <h1 className="text-xl font-space-grotesk font-bold">{def.name}</h1>
            <LoadView state={state} retry={retry}>
                {() => (item ? <ProgramCard def={def} rec={item.rec} activeEnrolmentId={active} allReasons /> : null)}
            </LoadView>
            {/* Always offered: starting does not depend on the verdict loading. */}
            <Link href={`/train/catalogue/${def.key}/start`} className={cn(buttonVariants(), "w-full h-14")}>
                {active ? "Start again" : "Start"}
            </Link>
            <ProgramGuidance def={def} />
            <SessionList def={def} />
            <ProgramRules def={def} />
        </div>
    )
}
