import { notFound } from "next/navigation"
import { getProgram } from "@/lib/train/catalogue"
import { BackLink } from "@/components/train/BackLink"
import { StartScreen } from "@/components/train/StartScreen"

export default async function TrainStartPage({ params }: { params: Promise<{ key: string }> }) {
    const { key } = await params
    const def = getProgram(key)
    if (!def) notFound()
    return (
        <div className="space-y-4">
            <BackLink href={`/train/catalogue/${def.key}`}>{def.name}</BackLink>
            <h1 className="text-xl font-space-grotesk font-bold">Start {def.name}</h1>
            <StartScreen programKey={def.key} />
        </div>
    )
}
