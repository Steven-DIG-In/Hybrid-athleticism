import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { cn } from "@/lib/utils"

/** A way from the dashboard to another kind of training, one row high. */
export function EntryLink({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
    return (
        <Link
            href={href}
            className={cn(
                "flex items-center justify-between px-4 h-12 my-3 border text-[12px] font-mono uppercase tracking-wider transition-colors",
                className ?? "border-neutral-700 text-neutral-300 hover:text-white hover:border-neutral-500",
            )}
        >
            {children}
            <ArrowRight aria-hidden className="w-3 h-3" />
        </Link>
    )
}
