"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { X, Sparkles, Edit2, FileText, ChevronLeft } from "lucide-react";

interface PublishPopupProps {
  isOpen: boolean;
  onClose: () => void;
}

export function PublishPopup({ isOpen, onClose }: PublishPopupProps) {
  const router = useRouter();
  const cardRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const handleAnimatedClose = useCallback(() => {
    if (isClosing) return;
    setIsClosing(true);
    setTimeout(() => {
      setIsClosing(false);
      onClose();
    }, 230);
  }, [isClosing, onClose]);

  useEffect(() => {
    setMounted(true);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleAnimatedClose();
    };
    if (isOpen) {
      document.addEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "hidden";
    }
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "";
    };
  }, [isOpen, handleAnimatedClose]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        handleAnimatedClose();
      }
    };
    if (isOpen) {
      document.addEventListener("mousedown", onClick);
    }
    return () => document.removeEventListener("mousedown", onClick);
  }, [isOpen, handleAnimatedClose]);

  if (!mounted || !isOpen) return null;

  const goCreate = () => {
    handleAnimatedClose();
    router.push("/create");
  };

  const goStudio = () => {
    handleAnimatedClose();
    router.push("/studio");
  };

  return (
    <>
      {/* Backdrop overlay */}
      <div
        className={`fixed inset-0 z-[99] bg-black/40 backdrop-blur-xs transition-opacity duration-200 ${
          isClosing ? "opacity-0" : "animate-fadeIn"
        }`}
        onClick={handleAnimatedClose}
        aria-hidden="true"
      />

      {/* Pop-up card — fixed at bottom right of screen, expanding from bottom-right plus icon location */}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="publish-popup-title"
        className={`fixed bottom-20 right-4 sm:bottom-6 sm:right-6 z-[100] w-[calc(100vw-2rem)] max-w-sm rounded-[var(--radius-lg)] bg-[#FCD34D] p-5 sm:p-6 shadow-2xl border-2 border-[#991B1B] ${
          isClosing ? "animate-collapseBR" : "animate-expandBR"
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <h2
            id="publish-popup-title"
            className="font-[family-name:var(--font-space-grotesk)] text-lg font-bold text-[#991B1B]"
          >
            Publish a New Spark
          </h2>
          <button
            type="button"
            onClick={handleAnimatedClose}
            className="p-1.5 rounded-full hover:bg-[#991B1B]/15 text-[#991B1B] transition-all transform hover:scale-110 cursor-pointer"
            aria-label="Close and convert back to plus icon"
          >
            <X className="w-5 h-5 stroke-[2.5]" />
          </button>
        </div>

        {/* Two option cards */}
        <div className="space-y-3">
          {/* Free Style */}
          <button
            type="button"
            onClick={goCreate}
            className="w-full group relative rounded-[var(--radius-md)] bg-white p-4 sm:p-5 border-2 border-transparent transition-all duration-200 hover:border-[#991B1B]/40 hover:shadow-lg hover:shadow-[#991B1B]/10 hover:scale-[1.02] cursor-pointer"
          >
            <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#991B1B]/10 text-[#991B1B] opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
            <div className="flex items-start gap-4">
              <div className="w-11 h-11 rounded-[var(--radius-md)] bg-[#991B1B]/10 flex items-center justify-center shrink-0 group-hover:bg-[#991B1B]/20 transition-colors">
                <Edit2 className="w-5 h-5 text-[#991B1B] stroke-[2]" />
              </div>
              <div className="flex-1 min-w-0 text-left">
                <h3 className="font-semibold text-[#991B1B] text-sm sm:text-base">Free Style</h3>
                <p className="text-xs sm:text-sm text-[#991B1B]/70 mt-0.5">
                  Write your Spark from scratch — title, body, tags, category.
                </p>
              </div>
              <ChevronLeft className="w-5 h-5 text-[#991B1B]/50 rotate-180 shrink-0 group-hover:text-[#991B1B] transition-colors" />
            </div>
          </button>

          {/* Use Templates */}
          <button
            type="button"
            onClick={goStudio}
            className="w-full group relative rounded-[var(--radius-md)] bg-white p-4 sm:p-5 border-2 border-transparent transition-all duration-200 hover:border-[#991B1B]/40 hover:shadow-lg hover:shadow-[#991B1B]/10 hover:scale-[1.02] cursor-pointer"
          >
            <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#991B1B]/10 text-[#991B1B] opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
            <div className="flex items-start gap-4">
              <div className="w-11 h-11 rounded-[var(--radius-md)] bg-[#991B1B]/10 flex items-center justify-center shrink-0 group-hover:bg-[#991B1B]/20 transition-colors">
                <FileText className="w-5 h-5 text-[#991B1B] stroke-[2]" />
              </div>
              <div className="flex-1 min-w-0 text-left">
                <h3 className="font-semibold text-[#991B1B] text-sm sm:text-base">Use Templates</h3>
                <p className="text-xs sm:text-sm text-[#991B1B]/70 mt-0.5">
                  Guided 6-stage Studio flow with structured templates.
                </p>
              </div>
              <ChevronLeft className="w-5 h-5 text-[#991B1B]/50 rotate-180 shrink-0 group-hover:text-[#991B1B] transition-colors" />
            </div>
          </button>
        </div>
      </div>
    </>
  );
}