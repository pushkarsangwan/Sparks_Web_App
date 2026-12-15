"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { TEMPLATES } from "@/lib/studio";
import { Button } from "@/components/UI/Button";

export default function TemplatesPage() {
  const router = useRouter();
  const [hoveredTemplate, setHoveredTemplate] = useState<string | null>(null);

  const handleStartTemplate = (templateId: string) => {
    router.push(`/studio/new?template=${templateId}`);
  };

  return (
    <div className="min-h-screen bg-background py-12 px-4 md:px-8 lg:px-16">
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <div className="text-center mb-12">
          <div className="inline-flex items-center gap-2 bg-primary/10 text-primary px-4 py-2 rounded-full text-sm font-medium mb-6">
            <span className="text-xl">📋</span>
            Explore Templates
          </div>
          <h1 className="text-4xl md:text-5xl font-bold text-foreground mb-4">
            Choose your starting path
          </h1>
          <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
            Each template guides you through questions tailored to that type of idea. Pick the one
            that matches what you have in mind.
          </p>
        </div>

        {/* Template Grid — 2 per row so nothing overflows */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {TEMPLATES.map((template) => (
            <Link
              key={template.id}
              href={`/studio/new?template=${template.id}`}
              className="interactive-card card-glow group relative rounded-2xl p-8 transition-all duration-300"
              onMouseEnter={() => setHoveredTemplate(template.id)}
              onMouseLeave={() => setHoveredTemplate(null)}
            >
              <div className="flex items-start gap-4">
                <div className="text-5xl shrink-0 transition-transform duration-300 group-hover:scale-110">
                  {template.icon}
                </div>
                <div className="min-w-0">
                  <h3 className="text-xl font-bold text-foreground mb-2">{template.name}</h3>
                  <p className="text-muted-foreground line-clamp-3">{template.description}</p>
                </div>
              </div>

              <div className="space-y-3 mt-6">
                <div className="flex items-center gap-3 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1">⏱</span>
                  <span>{template.estimatedTime}</span>
                  <span>•</span>
                  <span className="flex items-center gap-1">📊</span>
                  <span>{template.stages} stages</span>
                </div>
                <p className="text-xs text-muted-foreground">{template.suitableFor}</p>
              </div>

              <Button
                className="w-full mt-6"
                variant={hoveredTemplate === template.id ? "primary" : "outline"}
                style={{
                  background:
                    hoveredTemplate === template.id
                      ? "linear-gradient(135deg, var(--primary) 0%, var(--primary-glow) 100%)"
                      : undefined,
                }}
              >
                Start with this template
              </Button>
            </Link>
          ))}
        </div>

        {/* Back Link */}
        <div className="text-center mt-12">
          <Link
            href="/studio"
            className="inline-flex items-center gap-2 text-primary hover:underline font-medium"
          >
            ← Back to Spark Studio
          </Link>
        </div>
      </div>
    </div>
  );
}
