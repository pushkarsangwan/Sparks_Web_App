"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TEMPLATES, loadDrafts, StudioDraft } from "@/lib/studio";
import { getSession } from "@/lib/auth";
import { Button } from "@/components/UI/Button";

export default function StudioLandingPage() {
  const router = useRouter();
  const user = getSession();
  const [drafts, setDrafts] = useState<StudioDraft[]>([]);
  const [hoveredTemplate, setHoveredTemplate] = useState<string | null>(null);

  useEffect(() => {
    const loaded = loadDrafts();
    setDrafts(loaded);
    const handler = () => setDrafts(loadDrafts());
    window.addEventListener("sparks:studio-drafts-updated", handler);
    return () => window.removeEventListener("sparks:studio-drafts-updated", handler);
  }, []);

  const handleNewFromTemplate = (templateId: string) => {
    router.push("/studio/new?template=" + templateId);
  };

  const handleContinueDraft = (draftId: string) => {
    router.push(`/studio/${draftId}`);
  };

  const handleNewBlank = () => {
    router.push("/studio/new");
  };

  const myStudioDrafts = drafts.filter((d) => d.stage > 0);

  return (
    <div className="min-h-screen bg-background py-12 px-4 md:px-8 lg:px-16">
      <div className="max-w-5xl mx-auto">
        {/* Hero Section */}
        <section className="text-center mb-16">
          <div className="inline-flex items-center gap-2 bg-primary/10 text-primary px-4 py-2 rounded-full text-sm font-medium mb-6">
            <span className="text-xl">✨</span>
            Spark Studio
          </div>
          <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold text-foreground mb-6 leading-tight">
            Turn your thoughts
            <br />
            <span className="text-primary">into structured ideas</span>
          </h1>
          <p className="text-lg md:text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            Spark Studio guides you through a 6-stage journey — from a raw thought to a
            fully-formed idea document you can share, refine, or publish to Sparks.
          </p>
        </section>

        {/* CTA Row */}
        <div className="flex flex-col sm:flex-row gap-4 justify-center mb-16">
          <Button
            size="lg"
            className="w-full sm:w-auto"
            onClick={handleNewBlank}
            style={{
              background: "linear-gradient(135deg, var(--primary) 0%, var(--primary-glow) 100%)",
            }}
          >
            <span className="mr-2">💭</span>
            Start with a Thought
          </Button>
          <Button
            size="lg"
            variant="outline"
            className="w-full sm:w-auto"
            onClick={() => router.push("/studio/templates")}
          >
            <span className="mr-2">📋</span>
            Explore Templates
          </Button>
        </div>

        {/* My Studio Section */}
        {myStudioDrafts.length > 0 && (
          <section className="mb-16">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-2xl font-bold text-foreground">My Studio</h2>
              <span className="text-sm text-muted-foreground">
                {myStudioDrafts.length} draft{myStudioDrafts.length !== 1 ? "s" : ""}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 hover-dim-group">
              {myStudioDrafts.map((draft) => {
                const template = TEMPLATES.find((t) => t.id === draft.templateId);
                return (
                  <Link
                    key={draft.id}
                    href={`/studio/${draft.id}`}
                    className="interactive-card card-glow group rounded-xl p-5 transition-all duration-200"
                  >
                    <div className="flex items-start gap-4">
                      <div className="text-3xl">{template?.icon || "📝"}</div>
                      <div className="flex-1 min-w-0">
                        <h3 className="font-semibold text-foreground truncate">
                          {draft.title || "Untitled Idea"}
                        </h3>
                        <p className="text-sm text-muted-foreground mt-1">
                          {template?.name || "Custom Idea"}
                        </p>
                        <div className="flex items-center gap-3 mt-3 text-xs text-muted-foreground">
                          <span>Stage {draft.stage} of 6</span>
                          <span>•</span>
                          <span>{draft.completionPercentage}% complete</span>
                        </div>
                      </div>
                    </div>
                    <div className="mt-4 pt-4 border-t border-border/50 flex items-center justify-between">
                      <span className="text-sm font-medium text-primary group-hover:underline">
                        Continue →
                      </span>
                      <div className="w-16 bg-muted rounded-full h-2">
                        <div
                          className="bg-primary h-2 rounded-full transition-all duration-300"
                          style={{ width: `${draft.completionPercentage}%` }}
                        />
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {/* Templates Section — 2 per row */}
        <section className="mb-16">
          <h2 className="text-2xl font-bold text-foreground mb-6">Templates</h2>
          <p className="text-muted-foreground mb-8 max-w-2xl">
            Choose a guided path tailored to your type of idea. Each template adapts its questions
            to help you think through what matters most.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 hover-dim-group">
            {TEMPLATES.map((template) => (
              <div
                key={template.id}
                className="interactive-card card-glow group relative rounded-xl p-6 transition-all duration-300"
                onMouseEnter={() => setHoveredTemplate(template.id)}
                onMouseLeave={() => setHoveredTemplate(null)}
              >
                <div className="flex items-start gap-4">
                  <div className="text-4xl shrink-0 transition-transform duration-300 group-hover:scale-110">
                    {template.icon}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-foreground mb-2">{template.name}</h3>
                    <p className="text-sm text-muted-foreground line-clamp-2">
                      {template.description}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-4 text-xs text-muted-foreground mt-4 mb-2">
                  <span>⏱ {template.estimatedTime}</span>
                  <span>•</span>
                  <span>{template.stages} stages</span>
                </div>
                <p className="text-xs text-muted-foreground mb-4">{template.suitableFor}</p>
                <Button
                  className="w-full"
                  variant={hoveredTemplate === template.id ? "primary" : "outline"}
                  onClick={() => handleNewFromTemplate(template.id)}
                  style={{
                    background:
                      hoveredTemplate === template.id
                        ? "linear-gradient(135deg, var(--primary) 0%, var(--primary-glow) 100%)"
                        : undefined,
                  }}
                >
                  Start with this template
                </Button>
              </div>
            ))}
          </div>
        </section>

        {/* Features */}
        <section className="border-t border-border pt-12">
          <h2 className="text-2xl font-bold text-foreground text-center mb-8">How It Works</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              { icon: "1️⃣", title: "The Thought", desc: "Capture your raw idea without pressure" },
              { icon: "2️⃣", title: "The Problem", desc: "Understand what you're trying to change" },
              { icon: "3️⃣", title: "The Solution", desc: "Envision what could exist instead" },
              { icon: "4️⃣", title: "The Approach", desc: "Explore how it might come together" },
              { icon: "5️⃣", title: "Collaboration", desc: "Consider if others could help" },
              { icon: "6️⃣", title: "Final Idea", desc: "Generate a polished idea document" },
            ].map((step, i) => (
              <div
                key={i}
                className="card-glow text-center p-6 rounded-xl"
              >
                <div className="text-4xl mb-4">{step.icon}</div>
                <h3 className="font-semibold text-foreground mb-2">{step.title}</h3>
                <p className="text-sm text-muted-foreground">{step.desc}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
