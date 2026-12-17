import { BottomNav } from "@/components/ui/bottom-nav"

export default function TrainLayout({ children }: { children: React.ReactNode }) {
    return (
        <div className="min-h-screen bg-[#020202] text-white flex flex-col relative pb-24">
            <nav className="w-full p-4 flex items-center border-b border-white/5 bg-[#050505]/80 backdrop-blur-md sticky top-0 z-10">
                <div className="inline-flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400"></span>
                    <span className="font-space-grotesk tracking-widest uppercase text-xs font-bold text-neutral-300">Train</span>
                </div>
            </nav>

            <main className="flex-1 w-full max-w-lg mx-auto p-4 flex flex-col gap-6">
                {children}
            </main>

            <BottomNav />
        </div>
    )
}
