import { EntryForm } from "@/components/Auth/EntryForm";
import Image from "next/image";

export default function EntryPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg)] text-[var(--fg)] p-4 relative overflow-hidden">
      {/* Top corner sparkle effects */}
      <div className="absolute top-0 left-0 w-full h-full pointer-events-none overflow-hidden">
        <div className="absolute top-10 left-10 w-6 h-6 rounded-full bg-[var(--spark-gold)]/20 blur-xl animate-twinkle" style={{ animationDelay: '0s' }} />
        <div className="absolute top-20 left-24 w-4 h-4 rounded-full bg-[var(--spark-gold)]/15 blur-lg animate-twinkle" style={{ animationDelay: '0.5s' }} />
        <div className="absolute top-16 left-4 w-3 h-3 rounded-full bg-[var(--spark-gold)]/25 blur-md animate-twinkle" style={{ animationDelay: '1s' }} />
        <div className="absolute top-10 right-10 w-6 h-6 rounded-full bg-[var(--spark-gold)]/20 blur-xl animate-twinkle" style={{ animationDelay: '0.3s' }} />
        <div className="absolute top-20 right-24 w-4 h-4 rounded-full bg-[var(--spark-gold)]/15 blur-lg animate-twinkle" style={{ animationDelay: '0.8s' }} />
        <div className="absolute top-16 right-4 w-3 h-3 rounded-full bg-[var(--spark-gold)]/25 blur-md animate-twinkle" style={{ animationDelay: '1.2s' }} />
        <div className="absolute top-30 left-40 w-2 h-2 rounded-full bg-[var(--spark-gold)]/30 blur-sm animate-twinkle" style={{ animationDelay: '0.7s' }} />
        <div className="absolute top-30 right-40 w-2 h-2 rounded-full bg-[var(--spark-gold)]/30 blur-sm animate-twinkle" style={{ animationDelay: '1.5s' }} />
      </div>

      <div className="w-full max-w-[380px] relative z-10">
        {/* Header with Sparks Logo and Text */}
        <div className="flex flex-col items-center mb-8 text-center">
          <div className="w-20 h-20 rounded-xl overflow-hidden shadow-[0_8px_32px_rgba(245,186,66,0.3)] mb-4 bg-[var(--surface)] border border-[var(--border)] relative">
            <div className="absolute inset-0 bg-gradient-to-br from-[var(--spark-gold)]/20 to-transparent" />
            <Image
              src="/sparks-logo.png"
              alt="Sparks logo"
              fill
              className="object-cover"
              priority
            />
          </div>
          <h1 className="font-[family-name:var(--font-space-grotesk)] text-4xl font-extrabold text-[var(--spark-text)] tracking-tight drop-shadow-[0_4px_16px_rgba(245,186,66,0.3)]">
            Sparks
          </h1>
          <p className="text-[var(--fg-secondary)] mt-2 text-lg font-medium">Where projects begin.</p>
        </div>
        <EntryForm />
        <p className="text-center text-[var(--fg-muted)] text-xs mt-6">
          Built By: Pushkar Sangwan
        </p>
      </div>
    </main>
  );
}