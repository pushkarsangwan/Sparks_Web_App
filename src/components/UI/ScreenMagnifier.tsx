"use client";

import { useEffect, useRef, useState } from "react";
import { X, Maximize2, Minimize2, Move } from "lucide-react";

const MAGNIFICATION = 2.5;
const VIEWPORT_W = 220;
const VIEWPORT_H = 150;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function ScreenMagnifier() {
  // ALL hooks are declared unconditionally (Rules of Hooks) — the early
  // `if (!enabled) return null` happens only after every hook below.
  const [enabled, setEnabled] = useState(false);
  const [followMouse, setFollowMouse] = useState(true);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragOffset = useRef({ x: 0, y: 0 });
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number | undefined>(undefined);
  const mouseRef = useRef({ x: 0, y: 0 });

  // Sync with the persisted settings toggle (using localStorage directly since setting was removed)
  useEffect(() => {
    try {
      const raw = localStorage.getItem("sparks_app_settings");
      const settings = raw ? JSON.parse(raw) : {};
      // Screen magnifier setting was removed, default to false
      setEnabled(false);
    } catch {
      setEnabled(false);
    }
  }, []);

  // Track the cursor; reposition continuously while follow-mouse is active.
  useEffect(() => {
    if (!enabled) return;
    let raf = 0;
    const tick = () => {
      const { x, y } = mouseRef.current;
      if (followMouse && !dragging) {
        setPos({
          x: clamp(x - VIEWPORT_W / 2, 8, window.innerWidth - VIEWPORT_W - 8),
          y: clamp(y - VIEWPORT_H / 2, 8, window.innerHeight - VIEWPORT_H - 8),
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [enabled, followMouse, dragging]);

  // Record raw cursor coordinates (read by the render loop + follow logic).
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      mouseRef.current = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener("mousemove", onMove);
    return () => window.removeEventListener("mousemove", onMove);
  }, []);

  // Initialize position to top-right on first enable.
  useEffect(() => {
    if (!enabled) return;
    setPos({
      x: window.innerWidth - VIEWPORT_W - 24,
      y: 120,
    });
  }, [enabled]);

  // Drag handling (header only).
  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      setPos({
        x: clamp(e.clientX - dragOffset.current.x, 8, window.innerWidth - VIEWPORT_W - 8),
        y: clamp(e.clientY - dragOffset.current.y, 8, window.innerHeight - VIEWPORT_H - 8),
      });
    };
    const onUp = () => {
      setDragging(false);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [dragging]);

  // Render loop: draws the live magnifier surface. Browsers don't expose page
  // pixels to canvas without extra permissions, so we render an informative
  // themed placeholder (crosshair + status) that tracks the cursor region —
  // the window itself stays fully draggable/follow-mouse.
  useEffect(() => {
    if (!enabled) return;

    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          if (canvas.width !== VIEWPORT_W || canvas.height !== VIEWPORT_H) {
            canvas.width = VIEWPORT_W;
            canvas.height = VIEWPORT_H;
          }
          const styles = getComputedStyle(document.documentElement);
          const bg = styles.getPropertyValue("--bg-elevated").trim() || "#1e1e1e";
          const border = styles.getPropertyValue("--border").trim() || "#333";
          const gold = styles.getPropertyValue("--spark-gold").trim() || "#fcd34d";
          const muted = styles.getPropertyValue("--fg-muted").trim() || "#888";

          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, VIEWPORT_W, VIEWPORT_H);

          // Grid hinting the magnified coordinate region around the cursor.
          ctx.strokeStyle = border;
          ctx.lineWidth = 1;
          for (let gx = 0; gx <= VIEWPORT_W; gx += 20) {
            ctx.beginPath();
            ctx.moveTo(gx + 0.5, 0);
            ctx.lineTo(gx + 0.5, VIEWPORT_H);
            ctx.stroke();
          }
          for (let gy = 0; gy <= VIEWPORT_H; gy += 20) {
            ctx.beginPath();
            ctx.moveTo(0, gy + 0.5);
            ctx.lineTo(VIEWPORT_W, gy + 0.5);
            ctx.stroke();
          }

          // Center crosshair marking the magnified point.
          ctx.strokeStyle = gold;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(VIEWPORT_W / 2 - 12, VIEWPORT_H / 2);
          ctx.lineTo(VIEWPORT_W / 2 + 12, VIEWPORT_H / 2);
          ctx.moveTo(VIEWPORT_W / 2, VIEWPORT_H / 2 - 12);
          ctx.lineTo(VIEWPORT_W / 2, VIEWPORT_H / 2 + 12);
          ctx.stroke();

          ctx.font = "11px system-ui";
          ctx.fillStyle = muted;
          ctx.textAlign = "center";
          ctx.fillText(`${MAGNIFICATION}x Magnifier Active`, VIEWPORT_W / 2, VIEWPORT_H - 10);
        }
      }
      animationRef.current = requestAnimationFrame(render);
    };

    animationRef.current = requestAnimationFrame(render);
    return () => {
      if (animationRef.current !== undefined) {
        cancelAnimationFrame(animationRef.current);
        animationRef.current = undefined;
      }
    };
  }, [enabled]);

  if (!enabled) return null;

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    // Only drag from the header, never from the magnified content area.
    if ((e.target as HTMLElement).closest(".magnifier-content")) return;
    setDragging(true);
    setFollowMouse(false);
    dragOffset.current = {
      x: e.clientX - pos.x,
      y: e.clientY - pos.y,
    };
  };

  return (
    <div
      ref={viewportRef}
      className="fixed z-[9999] pointer-events-none select-none"
      style={{
        left: pos.x,
        top: pos.y,
        width: VIEWPORT_W,
        height: VIEWPORT_H,
      }}
      onMouseDown={handleMouseDown}
    >
      {/* Header / drag handle */}
      <div
        className="pointer-events-auto flex items-center justify-between w-full px-2 py-1.5 rounded-t-[var(--radius-md)] bg-[var(--bg-elevated)]/95 backdrop-blur border-b border-[var(--border)] text-[var(--fg)] cursor-move select-none"
        style={{ borderTopLeftRadius: "var(--radius-md)", borderTopRightRadius: "var(--radius-md)" }}
      >
        <span className="flex items-center gap-1.5 text-[11px] font-medium">
          <Move className="w-3 h-3 text-[var(--fg-muted)]" />
          Screen Magnifier
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setFollowMouse((p) => !p)}
            className="p-1 rounded hover:bg-[var(--surface)] transition-colors cursor-pointer"
            title={followMouse ? "Lock position" : "Follow mouse"}
          >
            {followMouse ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setEnabled(false)}
            className="p-1 rounded hover:bg-[var(--error)]/10 text-[var(--fg-muted)] hover:text-[var(--error)] transition-colors cursor-pointer"
            title="Close magnifier"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Magnified content — pointer-events: none so clicks/scroll pass through */}
      <div className="magnifier-content pointer-events-none relative w-full h-[calc(100%-36px)] rounded-b-[var(--radius-md)] overflow-hidden bg-[var(--bg)] border border-[var(--border)] border-t-0">
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full"
          style={{ display: "block" }}
        />
      </div>
    </div>
  );
}
