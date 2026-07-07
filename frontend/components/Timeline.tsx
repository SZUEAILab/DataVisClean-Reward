import { useRef, useCallback, useMemo, useState, useEffect } from "react";
import type { AnnotationSegment } from "@/lib/types";

interface TimelineProps {
  totalFrames: number;
  currentFrame: number;
  annotations: AnnotationSegment[];
  cutPoints: number[];
  selectedSegment: { start: number; end: number } | null;
  onFrameChange: (frame: number) => void;
  onAddCut: (frame: number) => void;
  onSelectSegment: (start: number, end: number) => void;
}

const SNAP_THRESHOLD = 3; // frames

export default function Timeline({
  totalFrames,
  currentFrame,
  annotations,
  cutPoints,
  selectedSegment,
  onFrameChange,
  onAddCut,
  onSelectSegment,
}: TimelineProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const [hoverFrame, setHoverFrame] = useState<number | null>(null);
  const [snapped, setSnapped] = useState(false);

  const frameFromEvent = useCallback(
    (e: React.MouseEvent | MouseEvent): number => {
      if (!barRef.current) return 0;
      const rect = barRef.current.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      return Math.round(ratio * (totalFrames - 1));
    },
    [totalFrames],
  );

  // Snap to nearest cut point if within threshold
  const snapFrame = useCallback(
    (frame: number): number => {
      for (const c of cutPoints) {
        if (Math.abs(c - frame) <= SNAP_THRESHOLD) return c;
      }
      return frame;
    },
    [cutPoints],
  );

  // Drag any element on the timeline (playhead or cut marker)
  const startDrag = useCallback(
    (e: React.MouseEvent, onDrag: (frame: number) => void, onEnd?: () => void) => {
      e.stopPropagation();
      e.preventDefault();

      const onMove = (ev: MouseEvent) => {
        if (barRef.current) {
          const rect = barRef.current.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
          const f = Math.round(ratio * (totalFrames - 1));
          onDrag(f);
        }
      };

      const onUp = () => {
        onEnd?.();
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [totalFrames],
  );

  // ── Playhead drag ──
  const handlePlayheadMouseDown = useCallback(
    (e: React.MouseEvent) => {
      startDrag(e,
        (f) => {
          const sf = snapFrame(f);
          setSnapped(cutPoints.some((c) => Math.abs(c - sf) <= SNAP_THRESHOLD));
          onFrameChange(sf);
        },
        () => setSnapped(false),
      );
    },
    [startDrag, snapFrame, onFrameChange, cutPoints],
  );

  // ── Cut marker drag ──
  const cutDragRef = useRef({ from: 0, to: 0 });

  const handleCutDrag = useCallback(
    (cutFrame: number) => (e: React.MouseEvent) => {
      cutDragRef.current = { from: cutFrame, to: cutFrame };
      startDrag(e,
        (f) => { cutDragRef.current.to = f; },
        () => {
          const { from, to } = cutDragRef.current;
          if (from !== to) {
            onAddCut(from);     // remove old position
            onAddCut(to);       // add new position
          }
        },
      );
    },
    [startDrag, onAddCut],
  );

  // Timeline bar click: move playhead to clicked position
  const handleBarClick = useCallback(
    (e: React.MouseEvent) => {
      let f = frameFromEvent(e);
      f = snapFrame(f);
      onFrameChange(f);
    },
    [frameFromEvent, snapFrame, onFrameChange],
  );

  // Ctrl+click on bar or segment: add cut
  const handleBarCtrlClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.ctrlKey || e.metaKey) {
        const f = snapFrame(frameFromEvent(e));
        onAddCut(f);
      }
    },
    [frameFromEvent, snapFrame, onAddCut],
  );

  // Esc to deselect
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onSelectSegment(0, 0); // signal deselect
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSelectSegment]);

  // Derive segments from cuts
  const segments = useMemo(() => {
    const cuts = [0, ...cutPoints.filter((c) => c > 0 && c < totalFrames - 1), totalFrames - 1];
    const segs: { start: number; end: number; label: number | null }[] = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      const start = cuts[i];
      const end = i === cuts.length - 2 ? cuts[i + 1] : cuts[i + 1] - 1;
      const ann = annotations.find((a) => a.start_frame === start);
      segs.push({ start, end, label: ann?.label ?? null });
    }
    return segs;
  }, [cutPoints, annotations, totalFrames]);

  const playheadPct = totalFrames > 1 ? (currentFrame / (totalFrames - 1)) * 100 : 0;

  return (
    <div className="w-full select-none overflow-visible">
      {/* Timeline bar */}
      <div
        ref={barRef}
        className="relative w-full h-14 bg-secondary rounded cursor-pointer overflow-visible mt-3"
        onClick={(e) => { handleBarCtrlClick(e); handleBarClick(e); }}
        onMouseMove={(e) => setHoverFrame(frameFromEvent(e))}
        onMouseLeave={() => setHoverFrame(null)}
      >
        {/* Segment colors */}
        {segments.map((seg) => {
          const left = totalFrames > 1 ? (seg.start / (totalFrames - 1)) * 100 : 0;
          const width = totalFrames > 1 ? ((seg.end - seg.start + 1) / (totalFrames - 1)) * 100 : 100;
          const sel =
            selectedSegment &&
            selectedSegment.start === seg.start &&
            selectedSegment.end === seg.end;
          const color =
            seg.label === 1 ? "bg-emerald-500/40" :
            seg.label === 0 ? "bg-destructive/40" :
            "bg-foreground/5";
          return (
            <div
              key={seg.start}
              className={`absolute top-0 h-full ${color} ${sel ? "ring-2 ring-inset ring-blue-500" : ""}`}
              style={{ left: `${left}%`, width: `${Math.max(width, 0.5)}%` }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectSegment(seg.start, seg.end);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                // Double-click unlabeled segment: add cut at start and end+1
                if (seg.label === null) {
                  onAddCut(seg.start);
                  if (seg.end + 1 < totalFrames - 1) onAddCut(seg.end + 1);
                }
              }}
              title={`${seg.start}-${seg.end} ${seg.label === 1 ? "✓成功" : seg.label === 0 ? "✗失败" : "未标记 (双击切分)"}`}
            />
          );
        })}

        {/* Cut markers */}
        {cutPoints
          .filter((c) => c > 0 && c < totalFrames - 1)
          .map((c) => {
            const left = totalFrames > 1 ? (c / (totalFrames - 1)) * 100 : 0;
            return (
              <div
                key={c}
                className="absolute top-0 w-px h-full bg-red-500 z-10 cursor-col-resize hover:bg-red-400 hover:w-0.5"
                style={{ left: `calc(${left}% - 2px)` }}
                title={`切点 ${c} (拖拽移动 / 点击删除)`}
                onMouseDown={(e) => {
                  cutDragRef.current.from = c;
                  cutDragRef.current.to = c;
                  handleCutDrag(c)(e);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  // Only delete if no drag happened (from == to)
                  if (cutDragRef.current.from === c && cutDragRef.current.to === c) {
                    onAddCut(c);
                  }
                }}
              />
            );
          })}

        {/* Playhead vertical line through bar */}
        <div
          className="absolute top-0 z-20 pointer-events-none"
          style={{ left: `calc(${playheadPct}% - 0.5px)` }}
        >
          <div className={`w-[2px] h-full ${snapped ? "bg-yellow-400" : "bg-primary"}`} />
        </div>
        {/* Triangle above bar, draggable */}
        <div
          className={`absolute z-30 cursor-grab active:cursor-grabbing ${snapped ? "text-yellow-400" : "text-primary"}`}
          style={{
            left: `${playheadPct}%`,
            top: -14,
            transform: "translateX(-50%)",
          }}
          onMouseDown={handlePlayheadMouseDown}
          title="拖动寻帧"
        >
          <svg width="14" height="14" viewBox="0 0 14 14">
            <polygon points="7,14 0,0 14,0" fill="currentColor" />
          </svg>
        </div>

        {/* Hover indicator */}
        {hoverFrame !== null && (
          <div
            className="absolute top-0 w-px h-full bg-foreground/30 z-10 pointer-events-none"
            style={{ left: `${totalFrames > 1 ? (hoverFrame / (totalFrames - 1)) * 100 : 0}%` }}
          />
        )}
      </div>

    </div>
  );
}
