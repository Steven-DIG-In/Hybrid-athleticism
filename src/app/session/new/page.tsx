import Link from "next/link"
import { redirect } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { getOpenBlankSession } from "@/lib/actions/blank-session.actions"
import { BlankSessionChooser } from "@/components/workout/BlankSessionChooser"

export default async function NewBlankSessionPage() {
    const open = await getOpenBlankSession()
    if (open.success && open.data) redirect(`/session/${open.data.id}`)

    return (
        <div className="min-h-screen bg-black text-white">
            <div className="max-w-lg mx-auto px-4 py-10">
                <Link
                    href="/dashboard"
                    className="flex items-center gap-1 h-11 mb-2 text-[11px] font-mono uppercase tracking-wider text-neutral-500 hover:text-white"
                >
                    <ArrowLeft className="w-3 h-3" />
                    Command Center
                </Link>
                <h1 className="text-xl font-space-grotesk font-bold mb-6">Blank Session</h1>
                <BlankSessionChooser />
            </div>
        </div>
    )
}
