import type { ProgramDefinition } from "@/lib/train/format"
import { describeSession, programNotes } from "./program-text"

function Sessions({ def, sessions }: { def: ProgramDefinition; sessions: ProgramDefinition["sessions"] }) {
    return (
        <div className="space-y-3">
            {sessions.map(session => {
                const text = describeSession(def, session)
                return (
                    <section key={text.key} className="border border-[#222222] bg-[#0a0a0a] p-4 space-y-3">
                        <h3 className="text-sm font-space-grotesk font-bold">
                            {text.name}
                            {text.hard && <span className="ml-2 text-xs font-mono uppercase text-neutral-400">Hard day</span>}
                        </h3>
                        {text.blocks.map((block, i) => (
                            <div key={i} className="space-y-1">
                                {block.title && <p className="text-sm font-inter font-semibold text-neutral-100">{block.title}</p>}
                                <ul className="space-y-0.5">
                                    {block.lines.map((line, j) => (
                                        <li key={j} className="text-sm font-inter text-neutral-300">{line}</li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                    </section>
                )
            })}
        </div>
    )
}

/** Every session of the cycle in order, then the optional ones. */
export function SessionList({ def }: { def: ProgramDefinition }) {
    return (
        <div className="space-y-6">
            {programNotes(def).map(note => (
                <p key={note} className="text-sm font-inter text-neutral-300">{note}</p>
            ))}
            <section className="space-y-3">
                <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-400">
                    {def.sessions.length === 1 ? "The session" : `The ${def.sessions.length} sessions, in order`}
                </h2>
                <Sessions def={def} sessions={def.sessions} />
            </section>
            {def.optional.length > 0 && (
                <section className="space-y-3">
                    <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-400">Optional, any time</h2>
                    <Sessions def={def} sessions={def.optional} />
                </section>
            )}
        </div>
    )
}
