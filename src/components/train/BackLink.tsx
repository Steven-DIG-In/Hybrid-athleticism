import Link from "next/link"
import { ArrowLeft } from "lucide-react"

export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
    return (
        <Link
            href={href}
            className="flex items-center gap-1 h-11 text-xs font-mono uppercase tracking-wider text-neutral-400 hover:text-white"
        >
            <ArrowLeft className="w-3 h-3" />
            {children}
        </Link>
    )
}
