import { BackLink } from "@/components/train/BackLink"
import { SessionScreen } from "@/components/train/SessionScreen"

export default async function TrainSessionPage({ params }: { params: Promise<{ workoutId: string }> }) {
    const { workoutId } = await params
    return (
        <div className="space-y-4">
            <BackLink href="/train">Train</BackLink>
            <SessionScreen key={workoutId} workoutId={workoutId} />
        </div>
    )
}
