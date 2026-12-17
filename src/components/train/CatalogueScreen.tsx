"use client"

import { getCatalogue } from "@/lib/actions/train-programs.actions"
import { DOMAIN_LABELS } from "./program-text"
import { LoadView } from "./LoadView"
import { ProgramCard } from "./ProgramCard"
import { LoadedSettings } from "./SettingsScreen"
import { useLoad } from "./use-load"

/**
 * One shelf per domain, with its coach. Recommended programs come first; the rest stay visible and openable.
 * Who comes here before his settings were ever saved gets them first, because the advice rests on them.
 */
export function CatalogueScreen() {
    const { state, retry } = useLoad(getCatalogue)
    return (
        <LoadView state={state} retry={retry}>
            {({ settingsSaved, sections }) => settingsSaved ? (
                <div className="space-y-8">
                    {sections.map(section => (
                        <section key={section.domain} className="space-y-3">
                            <div className="space-y-1">
                                <p className="text-xs font-mono uppercase tracking-wider text-neutral-400">{DOMAIN_LABELS[section.domain]}</p>
                                <h2 className="text-lg font-space-grotesk font-bold">{section.coach.name}</h2>
                                <p className="text-sm font-inter text-neutral-300">{section.coach.intro}</p>
                            </div>
                            {section.items.map(item => (
                                <ProgramCard
                                    key={item.def.key}
                                    def={item.def}
                                    rec={item.rec}
                                    activeEnrolmentId={item.active?.enrolmentId ?? null}
                                    href={`/train/catalogue/${item.def.key}`}
                                />
                            ))}
                        </section>
                    ))}
                </div>
            ) : (
                <div className="space-y-4">
                    <h2 className="text-lg font-space-grotesk font-bold">First, your settings</h2>
                    {/* From the start, not behind the form: it would hide an error. */}
                    <LoadedSettings onSaved={retry} />
                </div>
            )}
        </LoadView>
    )
}
