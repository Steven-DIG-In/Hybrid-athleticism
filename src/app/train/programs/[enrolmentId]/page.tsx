import { BackLink } from "@/components/train/BackLink"
import { EnrolmentScreen } from "@/components/train/EnrolmentScreen"

export default async function TrainEnrolmentPage({ params }: { params: Promise<{ enrolmentId: string }> }) {
    const { enrolmentId } = await params
    return (
        <div className="space-y-4">
            <BackLink href="/train">Train</BackLink>
            <EnrolmentScreen key={enrolmentId} enrolmentId={enrolmentId} />
        </div>
    )
}
