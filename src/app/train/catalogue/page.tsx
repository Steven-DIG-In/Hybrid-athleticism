import { BackLink } from "@/components/train/BackLink"
import { CatalogueScreen } from "@/components/train/CatalogueScreen"

export default function TrainCataloguePage() {
    return (
        <div className="space-y-4">
            <BackLink href="/train">Train</BackLink>
            <h1 className="text-xl font-space-grotesk font-bold">Catalogue</h1>
            <CatalogueScreen />
        </div>
    )
}
