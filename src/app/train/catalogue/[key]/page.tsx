import { notFound } from "next/navigation"
import { getProgram } from "@/lib/train/catalogue"
import { BackLink } from "@/components/train/BackLink"
import { ProgramScreen } from "@/components/train/ProgramScreen"

export default async function TrainProgramPage({ params }: { params: Promise<{ key: string }> }) {
    const { key } = await params
    const def = getProgram(key)
    if (!def) notFound()
    return (
        <div className="space-y-4">
            <BackLink href="/train/catalogue">Catalogue</BackLink>
            <ProgramScreen def={def} />
        </div>
    )
}
