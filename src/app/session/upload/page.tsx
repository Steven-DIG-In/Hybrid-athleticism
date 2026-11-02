import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { CardioUpload } from "@/components/workout/CardioUpload"

export default function UploadCardioPage() {
    return (
        <div className="min-h-screen bg-black text-white">
            <div className="max-w-lg mx-auto px-4 py-10">
                <Link
                    href="/session/new"
                    className="flex items-center gap-1 h-11 mb-2 text-[11px] font-mono uppercase tracking-wider text-neutral-500 hover:text-white"
                >
                    <ArrowLeft className="w-3 h-3" />
                    Back
                </Link>
                <h1 className="text-xl font-space-grotesk font-bold mb-6">Upload Cardio</h1>
                <CardioUpload />
            </div>
        </div>
    )
}
