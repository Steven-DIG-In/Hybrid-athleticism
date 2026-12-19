import type { ProgramDefinition } from "@/lib/train/format"
import { licenceLine } from "./program-text"

/** Rules in plain words, the ones we added, and who wrote the program. */
export function ProgramRules({ def }: { def: ProgramDefinition }) {
    return (
        <div className="space-y-6">
            <section className="space-y-2">
                <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-400">How it works</h2>
                <p className="text-sm font-inter text-neutral-200">{def.description}</p>
                <p className="text-sm font-inter text-neutral-200">{def.spacing}</p>
            </section>
            {def.rules.length > 0 && (
                <section className="space-y-2">
                    <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-400">Rules</h2>
                    <ul className="list-disc pl-5 space-y-1.5">
                        {def.rules.map((rule, i) => (
                            <li key={i} className="text-sm font-inter text-neutral-200">{rule}</li>
                        ))}
                    </ul>
                </section>
            )}
            {def.gaps.length > 0 && (
                <section className="space-y-2">
                    <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-400">Rules we added</h2>
                    <ul className="list-disc pl-5 space-y-1.5">
                        {def.gaps.map((gap, i) => (
                            <li key={i} className="text-sm font-inter text-neutral-200">{gap}</li>
                        ))}
                    </ul>
                </section>
            )}
            <section className="space-y-1">
                <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-400">Licence</h2>
                <p className="text-sm font-inter text-neutral-200">{licenceLine(def.licence)}</p>
                <p className="text-sm font-inter text-neutral-300">{def.licence.note}</p>
                {def.licence.attribution !== null && (
                    <p className="text-sm font-inter text-neutral-300">{def.licence.attribution}</p>
                )}
            </section>
            <p className="text-sm font-inter text-neutral-300">
                By {def.author}.{" "}
                <a
                    href={def.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center min-h-11 text-cyan-400 underline underline-offset-4"
                >
                    Read the source
                </a>
            </p>
        </div>
    )
}
