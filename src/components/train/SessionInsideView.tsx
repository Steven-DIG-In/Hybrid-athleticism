import type { SessionInside } from "./dashboard.state"
import { PrescriptionView } from "./PrescriptionView"

/** What is in a planned session: with its numbers when it is the program's next one, else without. */
export function SessionInsideView({ inside }: { inside: SessionInside }) {
    if ("numbers" in inside) return <PrescriptionView rx={inside.numbers} brief named={false} />
    const { items, note } = inside.outline
    return (
        <div className="space-y-4">
            {items.map((item, i) => (
                <section key={i} className="space-y-1">
                    <h3 className="text-sm font-space-grotesk font-semibold">{item.title}</h3>
                    <ul className="space-y-0.5">
                        {item.lines.map((line, j) => (
                            <li key={j} className="text-sm font-inter text-neutral-200">{line}</li>
                        ))}
                    </ul>
                </section>
            ))}
            {note && <p className="text-xs font-inter text-neutral-400">{note}</p>}
        </div>
    )
}
