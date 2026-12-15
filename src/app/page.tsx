import { EntryForm } from "@/components/Auth/EntryForm";

export default function EntryPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg)] text-[var(--fg)] p-4">
      <div className="w-full max-w-[360px]">
        <EntryForm />
      </div>
    </main>
  );
}