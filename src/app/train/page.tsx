import Link from "next/link"
import { Card } from "@/components/ui/card"

// Placeholder: the home screen (each active program's next session) replaces this page.
export default function TrainPage() {
    return (
        <div className="space-y-4">
            <h1 className="text-xl font-space-grotesk font-bold">Train</h1>
            <Link href="/train/catalogue" className="block">
                <Card className="bg-[#0a0a0a] p-4 min-h-11 hover:bg-white/5">
                    <p className="text-lg font-space-grotesk font-bold">Catalogue</p>
                    <p className="text-sm font-inter text-neutral-400">Pick a program to start.</p>
                </Card>
            </Link>
            <Link href="/train/settings" className="block">
                <Card className="bg-[#0a0a0a] p-4 min-h-11 hover:bg-white/5">
                    <p className="text-lg font-space-grotesk font-bold">Settings</p>
                    <p className="text-sm font-inter text-neutral-400">Days a week, levels and your smallest weight jump.</p>
                </Card>
            </Link>
        </div>
    )
}
