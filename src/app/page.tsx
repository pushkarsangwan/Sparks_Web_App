import { EntryForm } from "@/components/Auth/EntryForm";
import Image from "next/image";

export default function EntryPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg)] text-[var(--fg)] p-4 relative overflow-hidden">
      {/* Dark golden background with radial gradient for depth */}
      <div className="absolute inset-0 bg-gradient-to-br from-[#1a140a] via-[#0f0c07] to-[#080604]" />
      {/* Corner star glow elements */}
      <div className="absolute top-0 left-0 w-full h-full pointer-events-none overflow-hidden">
        {/* Top-left corner glow */}
        <div className="absolute top-20 left-20 w-48 h-48 rounded-full bg-[var(--spark-gold)]/10 blur-3xl animate-twinkle" style={{ animationDelay: '0s' }} />
        <div className="absolute top-10 left-10 w-8 h-8 rounded-full bg-[var(--spark-gold)]/30 blur-xl animate-twinkle" style={{ animationDelay: '0.3s' }} />
        <div className="absolute top-32 left-8 w-5 h-5 rounded-full bg-[var(--spark-gold)]/20 blur-lg animate-twinkle" style={{ animationDelay: '0.8s' }} />
        <div className="absolute top-8 left-40 w-4 h-4 rounded-full bg-[var(--spark-gold)]/25 blur-md animate-twinkle" style={{ animationDelay: '1.2s' }} />

        {/* Top-right corner glow */}
        <div className="absolute top-20 right-20 w-48 h-48 rounded-full bg-[var(--spark-gold)]/10 blur-3xl animate-twinkle" style={{ animationDelay: '0.5s' }} />
        <div className="absolute top-10 right-10 w-8 h-8 rounded-full bg-[var(--spark-gold)]/30 blur-xl animate-twinkle" style={{ animationDelay: '0.7s' }} />
        <div className="absolute top-32 right-8 w-5 h-5 rounded-full bg-[var(--spark-gold)]/20 blur-lg animate-twinkle" style={{ animationDelay: '1s' }} />
        <div className="absolute top-8 right-40 w-4 h-4 rounded-full bg-[var(--spark-gold)]/25 blur-md animate-twinkle" style={{ animationDelay: '1.5s' }} />

        {/* Bottom-left corner glow */}
        <div className="absolute bottom-20 left-20 w-48 h-48 rounded-full bg-[var(--spark-gold)]/8 blur-3xl animate-twinkle" style={{ animationDelay: '0.4s' }} />
        <div className="absolute bottom-10 left-10 w-6 h-6 rounded-full bg-[var(--spark-gold)]/20 blur-xl animate-twinkle" style={{ animationDelay: '0.9s' }} />
        <div className="absolute bottom-32 left-8 w-4 h-4 rounded-full bg-[var(--spark-gold)]/15 blur-lg animate-twinkle" style={{ animationDelay: '1.3s' }} />
        <div className="absolute bottom-8 left-40 w-3 h-3 rounded-full bg-[var(--spark-gold)]/25 blur-md animate-twinkle" style={{ animationDelay: '1.8s' }} />

        {/* Bottom-right corner glow */}
        <div className="absolute bottom-20 right-20 w-48 h-48 rounded-full bg-[var(--spark-gold)]/8 blur-3xl animate-twinkle" style={{ animationDelay: '0.6s' }} />
        <div className="absolute bottom-10 right-10 w-6 h-6 rounded-full bg-[var(--spark-gold)]/20 blur-xl animate-twinkle" style={{ animationDelay: '1.1s' }} />
        <div className="absolute bottom-32 right-8 w-4 h-4 rounded-full bg-[var(--spark-gold)]/15 blur-lg animate-twinkle" style={{ animationDelay: '1.4s' }} />
        <div className="absolute bottom-8 right-40 w-3 h-3 rounded-full bg-[var(--spark-gold)]/25 blur-md animate-twinkle" style={{ animationDelay: '1.9s' }} />

        {/* Center-top and center-bottom subtle glows */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-6 h-6 rounded-full bg-[var(--spark-gold)]/15 blur-xl animate-twinkle" style={{ animationDelay: '0.2s' }} />
        <div className="absolute top-1/3 left-1/3 w-3 h-3 rounded-full bg-[var(--spark-gold)]/10 blur-lg animate-twinkle" style={{ animationDelay: '1.6s' }} />
        <div className="absolute top-1/3 right-1/3 w-3 h-3 rounded-full bg-[var(--spark-gold)]/10 blur-lg animate-twinkle" style={{ animationDelay: '1.8s' }} />
        <div className="absolute bottom-1/3 left-1/3 w-3 h-3 rounded-full bg-[var(--spark-gold)]/10 blur-lg animate-twinkle" style={{ animationDelay: '2s' }} />
        <div className="absolute bottom-1/3 right-1/3 w-3 h-3 rounded-full bg-[var(--spark-gold)]/10 blur-lg animate-twinkle" style={{ animationDelay: '2.2s' }} />
      </div>

      <div className="w-full max-w-[380px] relative z-10">
        {/* Header with Sparks Logo and Text */}
        <div className="flex flex-col items-center mb-8 text-center">
          <div className="w-24 h-24 rounded-[14px] overflow-hidden shadow-[0_12px_40px_rgba(245,186,66,0.4)] mb-4 bg-[var(--surface)] border-2 border-[var(--spark-gold)]/30 relative">
            <div className="absolute inset-0 bg-gradient-to-br from-[var(--spark-gold)]/30 via-transparent to-[var(--accent)]/10" />
            <Image
              src="/sparks-logo.png"
              alt="Sparks logo"
              fill
              className="object-cover"
              priority
            />
          </div>
          <h1 className="font-[family-name:var(--font-space-grotesk)] text-5xl font-extrabold text-[var(--spark-text)] tracking-tight drop-shadow-[0_6px_24px_rgba(245,186,66,0.4)]">
            Sparks
          </h1>
          <p className="text-[var(--fg-secondary)] mt-3 text-xl font-medium tracking-wide">Where projects begin.</p>
        </div>
        <EntryForm />
        <p className="text-center text-[var(--fg-muted)] text-xs mt-8">
          Built By: Pushkar Sangwan
        </p>
      </div>
    </main>
  );
}