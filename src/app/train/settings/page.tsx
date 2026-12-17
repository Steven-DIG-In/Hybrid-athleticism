import { BackLink } from "@/components/train/BackLink"
import { SettingsScreen } from "@/components/train/SettingsScreen"
import { backLabel, safeReturnTo } from "@/components/train/program-text"

export default async function TrainSettingsPage({
    searchParams,
}: {
    searchParams: Promise<{ returnTo?: string | string[] }>
}) {
    const { returnTo } = await searchParams
    const back = safeReturnTo(returnTo)
    return (
        <div className="space-y-4">
            <BackLink href={back}>{backLabel(back)}</BackLink>
            <h1 className="text-xl font-space-grotesk font-bold">Train settings</h1>
            <SettingsScreen returnTo={back} />
        </div>
    )
}
