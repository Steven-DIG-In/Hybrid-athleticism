import Link from "next/link"
import { AlertTriangle } from "lucide-react"
import { getTrainingOverview, getHealthSnapshot, getTrainingAdherence } from "@/lib/actions/data.actions"
import { TrainingOverview } from "@/components/data/TrainingOverview"
import { HealthSnapshotTile } from "@/components/data/overview/HealthSnapshotTile"
import { recentSessionDay, recentSessionHref } from "@/components/data/recent-session"
import { BlankSessionEntry } from "@/components/dashboard/BlankSessionEntry"

export default async function DataPage() {
    const [trainingRes, healthRes, adherenceRes] = await Promise.all([
        getTrainingOverview(),
        getHealthSnapshot(),
        getTrainingAdherence(),
    ])

    if (!trainingRes.success) {
        return (
            <div className="p-6 text-center mt-12">
                <AlertTriangle className="w-12 h-12 text-red-500 mx-auto mb-4" />
                <h2 className="text-xl font-space-grotesk text-white mb-2">Failed to Load</h2>
                <p className="text-neutral-500 font-inter">{trainingRes.error}</p>
            </div>
        )
    }
    const { data } = trainingRes

    const healthTile = healthRes.success ? (
        <HealthSnapshotTile
            bloodwork={healthRes.data.bloodwork}
            garmin={healthRes.data.garmin}
            activeSupplements={healthRes.data.activeSupplements}
        />
    ) : null

    const adherence = adherenceRes.success
        ? adherenceRes.data
        : { cells: [], ragByCoach: {}, tally: { total: 0, byModality: {} }, interventions: [] }

    if (!data.mesocycleName) {
        return (
            <div className="p-6 animate-in fade-in duration-500">
                <div className="text-center mt-12 mb-12">
                    <div className="w-12 h-12 mx-auto mb-4 rounded-full bg-neutral-900 flex items-center justify-center">
                        <span className="text-2xl">📊</span>
                    </div>
                    <h2 className="text-xl font-space-grotesk text-white mb-2">No Active Training Block</h2>
                    <p className="text-neutral-500 font-inter text-sm">
                        Start a mesocycle to see your training data here.
                    </p>
                </div>
                <BlankSessionEntry />
                {data.recentSessions.length > 0 && (
                    <div className="mb-4">
                        <h3 className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest mb-2">Recent Activity</h3>
                        <ul className="space-y-1">
                            {data.recentSessions.map(s => {
                                const label = `${recentSessionDay(s)} · ${s.name}${s.keyMetric ? ` · ${s.keyMetric}` : ""}`
                                const href = recentSessionHref(s)
                                return href ? (
                                    <li key={s.id}>
                                        <Link
                                            href={href}
                                            className="flex items-center min-h-11 text-xs font-inter text-neutral-300 hover:text-white"
                                        >
                                            {label}
                                        </Link>
                                    </li>
                                ) : (
                                    <li key={s.id} className="text-xs font-inter text-neutral-300">{label}</li>
                                )
                            })}
                        </ul>
                    </div>
                )}
                {healthTile}
            </div>
        )
    }

    return (
        <div className="animate-in fade-in duration-500">
            <div className="px-4"><BlankSessionEntry /></div>
            <TrainingOverview data={data} adherence={adherence} healthTile={healthTile} />
        </div>
    )
}
