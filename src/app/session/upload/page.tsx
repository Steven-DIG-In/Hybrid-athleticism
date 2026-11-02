import { CardioUpload } from "@/components/workout/CardioUpload"

export default function UploadCardioPage() {
    return (
        <div className="min-h-screen bg-black text-white">
            <div className="max-w-lg mx-auto px-4 py-10">
                <h1 className="text-xl font-space-grotesk font-bold mb-6">Upload Cardio</h1>
                <CardioUpload />
            </div>
        </div>
    )
}
