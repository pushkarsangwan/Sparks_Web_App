"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { STAGE_CONFIG, TEMPLATES, loadDrafts, saveDrafts, updateDraft, deleteDraft, generateIdeaDocument, mapIdeaToSpark, StudioDraft } from "@/lib/studio";
import { getSession } from "@/lib/auth";
import { Button } from "@/components/UI/Button";
import { Input } from "@/components/UI/Input";
import { Textarea } from "@/components/UI/Textarea";
import { Select } from "@/components/UI/Select";
import { Checkbox } from "@/components/UI/Checkbox";
import { addSpark } from "@/lib/storage";
import { toast } from "sonner";
import { CATEGORIES } from "@/lib/constants";

const STUDIO_CATEGORIES = CATEGORIES.map((c) => c.name);
const DEFAULT_STUDIO_CATEGORY = CATEGORIES[9]?.name || "Open Exploration";

interface StageQuestion {
  key: string;
  label: string;
  type: string;
  options?: { id: string; label: string }[];
  placeholder?: string;
  optional?: boolean;
}

export default function StudioWorkspace() {
  const params = useParams();
  const router = useRouter();
  const user = getSession();
  const draftId = (params?.id as string) || "new";
  const isNew = draftId === "new";

  const [draft, setDraft] = useState<StudioDraft | null>(null);
  const [currentStage, setCurrentStage] = useState(1);
  const [isSaving, setIsSaving] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [sparkTitle, setSparkTitle] = useState("");
  const [sparkCategory, setSparkCategory] = useState(DEFAULT_STUDIO_CATEGORY);
  const autosaveTimer = useRef<NodeJS.Timeout | null>(null);

  // Track whether the draft has been persisted at least once.
  // Once saved, autosave must UPDATE the same draft — never insert a new one
  // (this was the source of duplicate drafts piling up).
  const persistedIdRef = useRef<string | null>(isNew ? null : draftId);

  // Load draft on mount
  useEffect(() => {
    if (!isNew) {
      const drafts = loadDrafts();
      const found = drafts.find((d) => d.id === draftId);
      if (found) {
        setDraft(found);
        setCurrentStage(found.stage || 1);
        persistedIdRef.current = found.id;
      } else {
        router.push("/studio");
      }
    } else {
      // New draft - check for template in query
      const templateId = new URLSearchParams(window.location.search).get("template") || "open-exploration";
      const template = TEMPLATES.find((t) => t.id === templateId) || TEMPLATES[TEMPLATES.length - 1];
      const newDraft: StudioDraft = {
        id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: "",
        templateId: template.id,
        stage: 1,
        answers: {},
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        completionPercentage: 0,
      };
      setDraft(newDraft);
    }
  }, [draftId, isNew, router]);

  // Auto-save function
  const autosave = useCallback(async () => {
    if (!draft || isSaving) return;

    const updated = {
      ...draft,
      stage: currentStage,
      updatedAt: new Date().toISOString(),
      completionPercentage: Math.round((currentStage / 6) * 100),
    };

    setIsSaving(true);
    try {
      if (persistedIdRef.current === null) {
        // First save of a brand-new draft: insert once, remember its id
        const saved = await saveDraftToStorage(updated);
        persistedIdRef.current = saved.id;
        setDraft(saved);
        window.history.replaceState({}, "", `/studio/${saved.id}`);
      } else {
        await updateDraftInStorage({ ...updated, id: persistedIdRef.current });
        setDraft({ ...updated, id: persistedIdRef.current });
      }
    } catch (error) {
      console.error("Autosave failed:", error);
    } finally {
      setIsSaving(false);
    }
  }, [draft, currentStage, isSaving]);

  // Debounced autosave
  useEffect(() => {
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(autosave, 1000);
    return () => {
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    };
  }, [draft, currentStage, autosave]);

  // Handle answer changes
  const handleAnswerChange = (key: string, value: any) => {
    if (!draft) return;
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            answers: { ...prev.answers, [key]: value },
            updatedAt: new Date().toISOString(),
          }
        : prev
    );
  };

  // Navigation
  const goToStage = (stage: number) => {
    if (stage >= 1 && stage <= 6) {
      setCurrentStage(stage);
    }
  };

  const nextStage = () => {
    if (currentStage < 6) {
      setCurrentStage(currentStage + 1);
    }
  };

  const prevStage = () => {
    if (currentStage > 1) {
      setCurrentStage(currentStage - 1);
    }
  };

  // Check if can proceed
  const canProceed = () => {
    if (!draft) return false;
    const stageConfig = STAGE_CONFIG[currentStage - 1];
    if (stageConfig.id === 1) {
      return !!draft.answers.thought;
    }
    if (stageConfig.id === 6) {
      return true; // Final stage always can proceed
    }
    // For stages 2-5, check if required fields are filled
    if (stageConfig.questions) {
      return (stageConfig.questions as StageQuestion[])
        .filter((q) => !q.optional)
        .every((q) => {
          const val = draft.answers[q.key];
          if (q.type === "multi-select") return val && val.length > 0;
          return val && val.toString().trim() !== "";
        });
    }
    return true;
  };

  // Publish to Sparks
  const handlePublish = async () => {
    if (!draft || !user) return;
    setIsPublishing(true);
    try {
      const doc = generateIdeaDocument({ ...draft.answers, title: sparkTitle || draft.title || "Untitled Idea" });
      const sparkData = mapIdeaToSpark(doc);
      sparkData.authorEntryNumber = user.entryNumber;
      sparkData.authorName = user.name;
      sparkData.authorAvatarUrl = user.avatarUrl;
      sparkData.category = sparkCategory;

      await addSpark(sparkData);
      toast.success("Idea published to Sparks!");
      setShowPublishModal(false);
      // Delete the draft after publishing
      await deleteDraftInStorage(draft.id);
      router.push("/home");
      router.refresh();
    } catch (error) {
      console.error("Publish failed:", error);
      toast.error("Failed to publish. Please try again.");
    } finally {
      setIsPublishing(false);
    }
  };

  const handleDelete = async () => {
    if (!draft) return;
    try {
      await deleteDraftInStorage(draft.id);
      toast.success("Draft deleted");
      router.push("/studio");
      router.refresh();
    } catch (error) {
      console.error("Delete failed:", error);
      toast.error("Failed to delete draft");
    } finally {
      setShowDeleteConfirm(false);
    }
  };

  const currentStageConfig = STAGE_CONFIG[currentStage - 1];
  const template = draft ? TEMPLATES.find((t) => t.id === draft.templateId) : TEMPLATES[TEMPLATES.length - 1];

  // Helper functions for storage
  async function saveDraftToStorage(d: StudioDraft): Promise<StudioDraft> {
    const drafts = loadDrafts();
    // Insert only if a draft with this id doesn't already exist
    if (!drafts.some((x) => x.id === d.id)) {
      drafts.unshift(d);
      saveDrafts(drafts);
    }
    return d;
  }

  async function updateDraftInStorage(d: StudioDraft): Promise<void> {
    const drafts = loadDrafts();
    const idx = drafts.findIndex((x) => x.id === d.id);
    if (idx !== -1) {
      drafts[idx] = d;
      saveDrafts(drafts);
    }
  }

  async function deleteDraftInStorage(id: string): Promise<void> {
    const drafts = loadDrafts().filter((d) => d.id !== id);
    saveDrafts(drafts);
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 bg-background/95 backdrop-blur-sm border-b border-border">
        <div className="max-w-6xl mx-auto px-4 md:px-8 lg:px-16">
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center gap-4">
              <Button variant="ghost" size="icon" onClick={() => router.push("/studio")} className="text-muted-foreground hover:text-foreground">
                ←
              </Button>
              <div>
                <p className="text-sm font-medium text-foreground">{template?.name || "Custom Idea"}</p>
                <p className="text-xs text-muted-foreground">Stage {currentStage} of 6 • {draft?.completionPercentage || 0}% complete</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowDeleteConfirm(true)}
                disabled={isNew}
                className="text-muted-foreground hover:text-destructive hover:border-destructive"
              >
                Delete
              </Button>
              {currentStage === 6 && (
                <Button
                  size="sm"
                  onClick={() => setShowPublishModal(true)}
                  disabled={isPublishing}
                  style={{ background: "linear-gradient(135deg, var(--primary) 0%, var(--primary-glow) 100%)" }}
                >
                  {isPublishing ? "Publishing..." : "Publish to Sparks"}
                </Button>
              )}
            </div>
          </div>

          {/* Progress Bar */}
          <div className="h-1 bg-muted relative overflow-hidden">
            <div
              className="h-full bg-primary transition-all duration-500 ease-out"
              style={{ width: `${(currentStage / 6) * 100}%` }}
            />
            <div className="absolute top-0 left-0 right-0 bottom-0 flex">
              {STAGE_CONFIG.map((stage, i) => (
                <div
                  key={stage.id}
                  className="flex-1 relative flex items-end justify-center pb-1"
                  style={{ borderRight: i < 5 ? "1px solid transparent" : "none" }}
                >
                  <div
                    className={`w-2 h-2 rounded-full transition-all ${
                      i + 1 < currentStage
                        ? "bg-primary"
                        : i + 1 === currentStage
                        ? "bg-primary ring-2 ring-primary ring-offset-2 ring-offset-background"
                        : "bg-muted"
                    }`}
                  />
                  <span className="absolute bottom-full mb-1 text-[10px] text-muted-foreground whitespace-nowrap">
                    {stage.shortTitle}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-3xl mx-auto px-4 md:px-8 lg:px-16 py-8">
        {currentStageConfig.id === 6 ? (
          <FinalStageView
            draft={draft}
            template={template}
            sparkTitle={sparkTitle}
            setSparkTitle={setSparkTitle}
            sparkCategory={sparkCategory}
            setSparkCategory={setSparkCategory}
            onPublish={handlePublish}
            onBack={prevStage}
          />
        ) : (
          <StageView
            stage={currentStageConfig}
            draft={draft}
            template={template}
            onAnswerChange={handleAnswerChange}
            onNext={nextStage}
            onBack={prevStage}
            canProceed={canProceed()}
            isFirst={currentStage === 1}
            isLast={currentStage === 5}
          />
        )}
      </main>

      {/* Publish Modal */}
      {showPublishModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-card rounded-2xl p-6 w-full max-w-md animate-in slide-in-from-top-4 duration-200">
            <h3 className="text-xl font-bold mb-4">Publish to Sparks</h3>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-2">Title</label>
                <Input
                  value={sparkTitle}
                  onChange={(e) => setSparkTitle(e.target.value)}
                  placeholder="Give your idea a title"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">Category</label>
                <Select
                  value={sparkCategory}
                  onChange={(e) => setSparkCategory(e.target.value)}
                  options={STUDIO_CATEGORIES}
                />
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <Button variant="outline" className="flex-1" onClick={() => setShowPublishModal(false)}>
                Cancel
              </Button>
              <Button
                className="flex-1"
                onClick={handlePublish}
                disabled={isPublishing || !sparkTitle.trim()}
                style={{ background: "linear-gradient(135deg, var(--primary) 0%, var(--primary-glow) 100%)" }}
              >
                {isPublishing ? "Publishing..." : "Publish"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-card rounded-2xl p-6 w-full max-w-md animate-in slide-in-from-top-4 duration-200">
            <h3 className="text-xl font-bold mb-2">Delete this draft?</h3>
            <p className="text-muted-foreground mb-6">This action cannot be undone. Your progress will be permanently lost.</p>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1" onClick={() => setShowDeleteConfirm(false)}>
                Keep Draft
              </Button>
              <Button variant="destructive" className="flex-1" onClick={handleDelete}>
                Delete Permanently
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Stage 1-5 View Component
function StageView({
  stage,
  draft,
  template,
  onAnswerChange,
  onNext,
  onBack,
  canProceed,
  isFirst,
  isLast,
}: {
  stage: typeof STAGE_CONFIG[0];
  draft: StudioDraft | null;
  template: typeof TEMPLATES[0] | undefined;
  onAnswerChange: (key: string, value: any) => void;
  onNext: () => void;
  onBack: () => void;
  canProceed: boolean;
  isFirst: boolean;
  isLast: boolean;
}) {
  const answers = draft?.answers || {};

const renderQuestion = (q: StageQuestion, idx: number) => {
    const value = answers[q.key] || "";
    const isMulti = q.type === "multi-select";

    // Handle optional property
    const isOptional = q.optional === true;

    switch (q.type) {
      case "select":
        return (
          <div key={q.key} className="space-y-2">
            <label className="block text-sm font-medium text-foreground">
              {q.label}
              {isOptional && <span className="text-muted-foreground ml-1">(Optional)</span>}
            </label>
            <Select
              value={value}
              onChange={(e) => onAnswerChange(q.key, e.target.value)}
              options={q.options?.map((o) => o.id) || []}
              optionLabels={q.options?.reduce((acc, o) => ({ ...acc, [o.id]: o.label }), {} as Record<string, string>) || {}}
              placeholder="Select an option"
            />
          </div>
        );
      case "multi-select":
        return (
          <div key={q.key} className="space-y-2">
            <label className="block text-sm font-medium text-foreground">
              {q.label}
              {isOptional && <span className="text-muted-foreground ml-1">(Optional)</span>}
            </label>
            <div className="flex flex-wrap gap-2">
              {q.options?.map((opt) => (
                <label
                  key={opt.id}
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border transition-all cursor-pointer ${
                    (value as string[])?.includes(opt.id)
                      ? "bg-primary/10 border-primary text-primary"
                      : "border-border hover:border-primary/50"
                  }`}
                >
                  <Checkbox
                    checked={(value as string[])?.includes(opt.id) || false}
                    onChange={(checked) => {
                      const current = (value as string[]) || [];
                      const updated = checked
                        ? [...current, opt.id]
                        : current.filter((v) => v !== opt.id);
                      onAnswerChange(q.key, updated);
                    }}
                    className="mr-1"
                  />
                  <span className="text-sm">{opt.label}</span>
                </label>
              ))}
            </div>
          </div>
        );
      case "textarea":
        return (
          <div key={q.key} className="space-y-2">
            <label className="block text-sm font-medium text-foreground">
              {q.label}
              {isOptional && <span className="text-muted-foreground ml-1">(Optional)</span>}
            </label>
            <Textarea
              value={value}
              onChange={(e) => onAnswerChange(q.key, e.target.value)}
              placeholder={q.placeholder}
              rows={4}
              className="min-h-[100px]"
            />
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      {/* Stage Header */}
      <div className="text-center mb-8">
        <div className="inline-flex items-center gap-2 bg-primary/10 text-primary px-4 py-2 rounded-full text-sm font-medium mb-4">
          Stage {stage.id} of 6
        </div>
        <h1 className="text-3xl md:text-4xl font-bold text-foreground mb-3">{stage.title}</h1>
        <p className="text-lg text-muted-foreground max-w-2xl mx-auto">{stage.description}</p>
      </div>

      {/* Stage 1: Special handling */}
      {stage.id === 1 && (
        <div className="space-y-6">
          <div className="space-y-2">
            <label className="block text-sm font-medium text-foreground">What is that one thing you've been thinking about?</label>
            <Textarea
              value={answers.thought || ""}
              onChange={(e) => onAnswerChange("thought", e.target.value)}
              placeholder={stage.placeholder}
              rows={6}
              className="min-h-[150px] text-lg"
            />
          </div>

          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">Or start with a prompt:</p>
            <div className="flex flex-wrap gap-2">
              {stage.optionalPrompts?.map((prompt) => (
                <Button
                  key={prompt}
                  variant="outline"
                  size="sm"
                  className="text-left"
                  onClick={() => onAnswerChange("thought", prompt)}
                >
                  {prompt}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-2 pt-4 border-t border-border">
            <label className="block text-sm font-medium text-foreground">{stage.additionalQuestion}</label>
            <div className="grid grid-cols-2 gap-3">
              {stage.additionalOptions?.map((opt) => (
                <label
                  key={opt.id}
                  className={`p-4 rounded-xl border transition-all cursor-pointer ${
                    answers.developmentStage === opt.id
                      ? "bg-primary/10 border-primary"
                      : "border-border hover:border-primary/50"
                  }`}
                >
                  <input
                    type="radio"
                    name="developmentStage"
                    value={opt.id}
                    checked={answers.developmentStage === opt.id}
                    onChange={() => onAnswerChange("developmentStage", opt.id)}
                    className="sr-only"
                  />
                  <div className="font-medium text-foreground">{opt.label}</div>
                  <div className="text-sm text-muted-foreground mt-1">{opt.description}</div>
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Stages 2-5: Questions */}
      {stage.id >= 2 && stage.id <= 5 && stage.questions && (
        <div className="space-y-6">
          {stage.questions.map((q, i) => renderQuestion(q, i))}

          {/* Reflective Questions for Stage 2 */}
          {stage.id === 2 && stage.reflectiveQuestions && (
            <div className="bg-muted/50 rounded-xl p-4 border border-border/50">
              <p className="text-sm font-medium text-foreground mb-3">Questions to reflect on:</p>
              <ul className="space-y-2 text-sm text-muted-foreground">
                {stage.reflectiveQuestions.map((rq) => (
                  <li key={rq} className="flex gap-2">
                    <span className="text-primary">•</span>
                    {rq}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Comparison Prompt for Stage 3 */}
          {stage.id === 3 && stage.comparisonPrompt && (
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-muted/50 rounded-xl p-4 border border-border/50">
                <p className="text-sm font-medium text-muted-foreground mb-2">{stage.comparisonPrompt.today}</p>
                <Textarea
                  value={answers.currentSituation || ""}
                  onChange={(e) => onAnswerChange("currentSituation", e.target.value)}
                  placeholder="Describe the current situation..."
                  rows={3}
                />
              </div>
              <div className="bg-primary/10 rounded-xl p-4 border border-primary/20">
                <p className="text-sm font-medium text-primary mb-2">{stage.comparisonPrompt.vision}</p>
                <Textarea
                  value={answers.visionSituation || ""}
                  onChange={(e) => onAnswerChange("visionSituation", e.target.value)}
                  placeholder="Describe your vision..."
                  rows={3}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Navigation Buttons */}
      <div className="flex items-center justify-between pt-4 border-t border-border mt-8">
        <Button variant="outline" onClick={onBack} disabled={isFirst}>
          ← Back
        </Button>
        <Button
          onClick={onNext}
          disabled={!canProceed}
          style={{ background: "linear-gradient(135deg, var(--primary) 0%, var(--primary-glow) 100%)" }}
        >
          {isLast ? "Review Final Idea →" : "Continue →"}
        </Button>
      </div>
    </div>
  );
}

// Final Stage (Stage 6) View
function FinalStageView({
  draft,
  template,
  sparkTitle,
  setSparkTitle,
  sparkCategory,
  setSparkCategory,
  onPublish,
  onBack,
}: {
  draft: StudioDraft | null;
  template: typeof TEMPLATES[0] | undefined;
  sparkTitle: string;
  setSparkTitle: (v: string) => void;
  sparkCategory: string;
  setSparkCategory: (v: string) => void;
  onPublish: () => void;
  onBack: () => void;
}) {
  const answers = draft?.answers || {};

  const getVal = (key: string, def = "") => answers[key] ?? def;
  const getArr = (key: string) => answers[key] ? (Array.isArray(answers[key]) ? answers[key].join(", ") : answers[key]) : "";

  const developmentStageMap: Record<string, string> = {
    "just-thought": "Just a Thought — I have a vague concept",
    "emerging-idea": "An Emerging Idea — I know roughly what I want",
    "clear-direction": "A Clear Direction — I have a fairly specific concept",
    "almost-project": "Almost a Project — I know what I want to build, but need structure",
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      {/* Header */}
      <div className="text-center mb-8">
        <div className="inline-flex items-center gap-2 bg-primary/10 text-primary px-4 py-2 rounded-full text-sm font-medium mb-4">
          Stage 6 of 6
        </div>
        <h1 className="text-3xl md:text-4xl font-bold text-foreground mb-3">{STAGE_CONFIG[5].title}</h1>
        <p className="text-lg text-muted-foreground max-w-2xl mx-auto">{STAGE_CONFIG[5].description}</p>
      </div>

      {/* Idea Document Preview */}
      <div className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold text-foreground">Your Idea Document</h2>
          <span className="text-xs text-muted-foreground">Ready to publish</span>
        </div>

        <div className="space-y-6 text-sm leading-relaxed">
          {/* Title & Core Concept */}
          <div>
            <Input
              value={sparkTitle || getVal("thought", "").slice(0, 60) || "Untitled Idea"}
              onChange={(e) => setSparkTitle(e.target.value)}
              className="text-2xl font-bold bg-transparent border-none focus:ring-0 text-foreground placeholder-muted-foreground"
              placeholder="Enter a title for your idea"
            />
            <p className="text-muted-foreground mt-2">{getVal("thought")}</p>
            <p className="text-xs text-muted-foreground mt-1">
              Development Stage: {developmentStageMap[getVal("developmentStage")] || getVal("developmentStage")}
            </p>
          </div>

          <div className="border-t border-border pt-4">
            <h3 className="font-semibold text-foreground mb-2">The Problem / Opportunity</h3>
            <div className="space-y-2 text-muted-foreground">
              <p><strong>Inspiration:</strong> {getArr("inspiration")}</p>
              <p><strong>Beneficiaries:</strong> {getArr("beneficiaries")}</p>
              <p><strong>What's Missing:</strong> {getVal("missing")}</p>
              <p><strong>Importance:</strong> {getVal("importance")}</p>
            </div>
          </div>

          <div className="border-t border-border pt-4">
            <h3 className="font-semibold text-foreground mb-2">The Proposed Solution</h3>
            <div className="space-y-2 text-muted-foreground">
              <p><strong>Solution Type:</strong> {getVal("solutionType")}</p>
              <p><strong>Ideal Outcome:</strong> {getVal("idealOutcome")}</p>
              <p><strong>Interaction & Benefit:</strong> {getVal("interaction")}</p>
              {getVal("differentiation") && <p><strong>Differentiation:</strong> {getVal("differentiation")}</p>}
            </div>
          </div>

          <div className="border-t border-border pt-4">
            <h3 className="font-semibold text-foreground mb-2">How It Could Work</h3>
            <div className="space-y-2 text-muted-foreground">
              <p><strong>Resources Needed:</strong> {getArr("resources")}</p>
              <p><strong>Approach:</strong> {getVal("approachKnown")}</p>
              {getVal("implementation") && <p><strong>Implementation Details:</strong> {getVal("implementation")}</p>}
              <p><strong>Biggest Challenge:</strong> {getVal("biggestChallenge")}</p>
            </div>
          </div>

          <div className="border-t border-border pt-4">
            <h3 className="font-semibold text-foreground mb-2">Collaboration Opportunities</h3>
            <div className="space-y-2 text-muted-foreground">
              <p><strong>Work Preference:</strong> {getVal("workPreference")}</p>
              <p><strong>Collaborators Needed:</strong> {getArr("collaboratorTypes")}</p>
              <p><strong>Personal Contribution:</strong> {getVal("personalContribution")}</p>
              {getVal("usefulSkills") && <p><strong>Useful Skills:</strong> {getVal("usefulSkills")}</p>}
              <p><strong>Intention:</strong> {getVal("intention")}</p>
            </div>
          </div>
        </div>

        {/* Publish Settings */}
        <div className="border-t border-border pt-4 space-y-4">
          <h3 className="font-semibold text-foreground">Publish Settings</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-2">Title</label>
              <Input
                value={sparkTitle}
                onChange={(e) => setSparkTitle(e.target.value)}
                placeholder="Title for your Spark post"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-2">Category</label>
              <Select
                value={sparkCategory}
                onChange={(e) => setSparkCategory(e.target.value)}
                options={[
                  "Problem Solving",
                  "Product & Innovation",
                  "Technology & Engineering",
                  "Campus Improvement",
                  "Social Impact",
                  "Research & Exploration",
                  "Creative Concepts",
                  "Open Exploration",
                ]}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <div className="flex items-center justify-between pt-4">
        <Button variant="outline" onClick={onBack}>
          ← Back to Collaboration
        </Button>
        <Button
          onClick={onPublish}
          size="lg"
          style={{ background: "linear-gradient(135deg, var(--primary) 0%, var(--primary-glow) 100%)" }}
        >
          Publish to Sparks →
        </Button>
      </div>
    </div>
  );
}