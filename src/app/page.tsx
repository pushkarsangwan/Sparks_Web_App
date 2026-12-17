import { EntryForm } from "@/components/Auth/EntryForm";
import Image from "next/image";

export default function EntryPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg)] text-[var(--fg)] p-4">
      <div className="w-full max-w-[360px]">
        {/* Header with Sparks Logo and Text */}
        <div className="flex flex-col items-center mb-8 text-center">
          <div className="w-16 h-16 rounded-xl overflow-hidden shadow-lg mb-4 bg-[var(--surface)] border border-[var(--border)]">
            <Image
              src="/sparks-logo.png"
              alt="Sparks logo"
              fill
              className="object-cover"
              priority
            />
          </div>
          <h1 className="font-[family-name:var(--font-space-grotesk)] text-3xl font-bold text-[var(--spark-text)] tracking-tight">
            Sparks
          </h1>
          <p className="text-[var(--fg-secondary)] mt-1 text-base">Where projects begin.</p>
        </div>
        <EntryForm />
        <p className="text-center text-[var(--fg-muted)] text-xs mt-6">
          Built By: Pushkar Sangwan
        </p>
      </div>
    </main>
  );
}