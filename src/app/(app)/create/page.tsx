"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useCallback, useMemo } from "react";
import { CATEGORIES, STARTER_TEMPLATES } from "@/lib/constants";
import { sanitizeLinks } from "@/lib/markdown";
import { Session } from "@/types/index";
import { getSession } from "@/lib/auth";
import { loadSparks, addSpark, saveTemplateDraft, loadTemplateDraft } from "@/lib/storage";
import { Button } from "@/components/UI/Button";
import { X } from "lucide-react";

interface Template {
  id: string;
  name: string;
  description: string;
  fields: string[];
  icon: string;
}

export default function CreateSparkPage() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [category, setCategory] = useState<string>("");
  const [title, setTitle] = useState<string>("");
  const [body, setBody] = useState<string>("");
  const [mode, setMode] = useState<"template" | "freeform">("freeform");
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null);
  const [templateAnswers, setTemplateAnswers] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const s = getSession();
    if (!s) {
      router.replace("/");
      return;
    }
    setSession(s);
  }, [router]);

  const handlePublish = useCallback(async () => {
    if (!session || !category) return;

    setIsSaving(true);
    try {
      const rawBody =
        mode === "template" && selectedTemplate
          ? Object.entries(templateAnswers)
              .map(([key, val]) => `${key}: ${val}`)
              .join("\n\n")
          : body;

      // Sanitize: strip links for security and UX
      const finalBody = sanitizeLinks(rawBody);

      addSpark({
        authorEntryNumber: session.entryNumber,
        authorName: session.name,
        category,
        title,
        body: finalBody,
        mediaUrls: [],
        mediaTypes: [],
        tags: [],
      });

      router.push("/home");
    } finally {
      setIsSaving(false);
    }
  }, [session, category, title, body, mode, selectedTemplate, templateAnswers, router]);

  const computedBody = useMemo(() => {
    if (mode !== "template" || !selectedTemplate) return body;
    return Object.entries(templateAnswers)
      .map(([key, val]) => `${key}: ${val}`)
      .join("\n\n");
  }, [mode, selectedTemplate, templateAnswers, body, title]);

  const isReady = category && title && computedBody.trim().length > 0;

  const handleCancel = () => {
    router.back();
  };

  // Template picker view
  const showTemplatePicker = mode === "template" && !selectedTemplate;

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-xl font-semibold text-[var(--fg)] font-[family-name:var(--font-space-grotesk)]">
          Create a Spark
        </h2>
        <button onClick={handleCancel} className="p-2 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer">
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Category Selection */}
      {!category && (
        <div>
          <h3 className="text-sm font-medium text-[var(--fg-secondary)] mb-2">Category</h3>
          <div className="grid grid-cols-1 gap-2">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setCategory(cat.name)}
                className="w-full p-3 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] hover:border-[var(--border-hover)] text-left transition-all cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div
                    className="w-3 h-3 rounded-full flex-shrink-0"
                    style={{ backgroundColor: cat.color }}
                  />
                  <div>
                    <p className="text-sm font-medium text-[var(--fg)]">{cat.name}</p>
                    <p className="text-xs text-[var(--fg-muted)]">{cat.description}</p>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {category && (
        <>
          {/* Mode selection if no title yet */}
          {!title && (
            <div>
              <h3 className="text-sm font-medium text-[var(--fg-secondary)] mb-2">How would you like to write?</h3>
              <div className="space-y-2">
                <button
                  onClick={() => setMode("freeform")}
                  className="w-full p-3 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] hover:border-[var(--border-hover)] text-left cursor-pointer"
                >
                  <h4 className="text-sm font-medium text-[var(--fg)]">Free-form</h4>
                  <p className="text-xs text-[var(--fg-muted)]">Write your own title and body</p>
                </button>
                <button
                  onClick={() => setMode("template")}
                  className="w-full p-3 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] hover:border-[var(--border-hover)] text-left cursor-pointer"
                >
                  <h4 className="text-sm font-medium text-[var(--fg)]">Template</h4>
                  <p className="text-xs text-[var(--fg-muted)]">Get structured with a guided template</p>
                </button>
                <button
                  onClick={() => router.push("/studio")}
                  className="w-full p-3 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] hover:border-[var(--border-hover)] text-left cursor-pointer"
                  style={{ borderColor: "var(--primary)", background: "var(--primary-dim)" }}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-xl">✨</span>
                    <div>
                      <h4 className="text-sm font-medium text-[var(--fg)]">Spark Studio</h4>
                      <p className="text-xs text-[var(--fg-muted)]">Guided 6-stage idea development workspace</p>
                    </div>
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* Title and Body Editor */}
          {(mode === "freeform" || selectedTemplate) && (
            <>
              <div>
                <label className="block text-sm font-medium text-[var(--fg-secondary)] mb-2">
                  {selectedTemplate ? "Fill in the template" : "Title"}
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="What's your spark about?"
                  maxLength={80}
                  className="w-full px-3 py-2.5 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-secondary)]"
                />
              </div>

              {/* Template fields or regular body */}
              {mode === "template" && selectedTemplate ? (
                <div>
                  <label className="block text-sm font-medium text-[var(--fg-secondary)] mb-2">
                    Answers
                  </label>
                  <div className="space-y-2">
                    {selectedTemplate.fields.map((field) => (
                      <textarea
                        key={field}
                        value={templateAnswers[field] || ""}
                        onChange={(e) => {
                          const updated = { ...templateAnswers, [field]: e.target.value };
                          setTemplateAnswers(updated);
                          saveTemplateDraft(selectedTemplate.id, { category, title, answers: updated });
                        }}
                        placeholder={field}
                        rows={2}
                        className="w-full px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-secondary)] resize-none"
                      />
                    ))}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-sm font-medium text-[var(--fg-secondary)] mb-2">
                    Body
                  </label>
                  <textarea
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="Describe your idea, project, or proposal..."
                    rows={5}
                    className="w-full px-3 py-2.5 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-secondary)] resize-none"
                  />
                </div>
              )}
            </>
          )}

          {/* Template Picker Modal */}
          {showTemplatePicker && (
            <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
              <div className="bg-[var(--bg-elevated)] rounded-[var(--radius-lg)] border border-[var(--border)] w-full max-w-md max-h-[80vh] flex flex-col">
                <div className="px-4 py-3 border-b border-[var(--border)]">
                  <h3 className="text-lg font-semibold text-[var(--fg)]">Choose a Template</h3>
                </div>
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {STARTER_TEMPLATES.map((template) => (
                    <button
                      key={template.id}
                      onClick={() => {
                        setSelectedTemplate(template);
                        setMode("template");
                        const draft = loadTemplateDraft(template.id);
                        if (draft) {
                          setCategory(draft.category);
                          setTemplateAnswers(draft.answers);
                        }
                      }}
                      className="w-full p-3 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-hover)] text-left transition-all cursor-pointer"
                    >
                      <h4 className="text-sm font-medium text-[var(--fg)]">{template.name}</h4>
                      <p className="text-xs text-[var(--fg-muted)] mt-1">{template.description}</p>
                    </button>
                  ))}
                </div>
                <div className="p-3 border-t border-[var(--border)]">
                  <button
                    onClick={() => setMode("freeform")}
                    className="w-full py-2 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Publish Button */}
          <Button
            disabled={!isReady || isSaving}
            onClick={handlePublish}
            className="w-full"
            size="lg"
          >
            {isSaving ? "Publishing..." : isReady ? "Post as Spark" : "Title and body required"}
          </Button>
        </>
      )}

      <button
        onClick={handleCancel}
        className="w-full py-2 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
      >
        Cancel
      </button>
    </div>
  );
}