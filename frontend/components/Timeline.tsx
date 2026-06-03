import { useRef, useCallback, useEffect, useState } from "react";
import type { AnnotationSegment } from "@/lib/types";

interface TimelineProps {
  totalFrames: number;
  currentFrame: number;
  annotations: AnnotationSegment[];
  selectionStart: number | null;
  selectionEnd: number | null;
  onFrameChange: (frame: number) => void;
  onSelectionChange: (start: number | null, end: number | null) => void;
  onSegmentResize: (id: number, edge: "start" | "end", newFrame: number) => void;
  onSegmentSplit: (id: number, atFrame: number) => void;
  onSegmentDelete: (id: number) => void;
  selectedSegments: Set<number>;
  onToggleSelect: (id: number) => void;
  onClearSelect: () => void;
}

export default function Timeline({
  totalFrames,
  currentFrame,
  annotations,
  selectionStart,
  selectionEnd,
  onFrameChange,
  onSelectionChange,
  onSegmentResize,
  onSegmentSplit,
  onSegmentDelete,
  selectedSegments,
  onToggleSelect,
  onClearSelect,
}: TimelineProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const resizeDrag = useRef<{
    id: number;
    edge: "start" | "end";
  } | null>(null);
  const shouldIgnoreClick = useRef(false);

  const [hoveredEdge, setHoveredEdge] = useState<{
    id: number;
    edge: "start" | "end";
  } | null>(null);

  const [tooltip, setTooltip] = useState<{
    x: number;
    y: number;
    frame: number;
  } | null>(null);

  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    segmentId: number;
    frame: number;
  } | null>(null);

  const frameFromEvent = useCallback(
    (e: React.MouseEvent | MouseEvent): number => {
      if (!barRef.current) return 0;
      const rect = barRef.current.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      return Math.floor(ratio * (totalFrames - 1));
    },
    [totalFrames]
  );

  const getSegmentPixelBounds = useCallback(
    (seg: AnnotationSegment, totalWidth: number) => {
      const maxFrame = Math.max(totalFrames - 1, 1);
      const leftPx = (seg.start_frame / maxFrame) * totalWidth;
      const widthRatio =
        (seg.end_frame - seg.start_frame + 1) / Math.max(totalFrames, 1);
      const rightPx = leftPx + widthRatio * totalWidth;
      return { leftPx, rightPx };
    },
    [totalFrames]
  );

  const detectEdge = useCallback(
    (
      e: React.MouseEvent | MouseEvent
    ): { id: number; edge: "start" | "end" } | null => {
      if (!barRef.current) return null;
      const rect = barRef.current.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const totalWidth = rect.width;
      const threshold = 4;

      for (const seg of annotations) {
        const { leftPx, rightPx } = getSegmentPixelBounds(seg, totalWidth);

        if (Math.abs(mouseX - leftPx) <= threshold) {
          return { id: seg.id, edge: "start" };
        }
        if (Math.abs(mouseX - rightPx) <= threshold) {
          return { id: seg.id, edge: "end" };
        }
      }
      return null;
    },
    [annotations, getSegmentPixelBounds]
  );

  const findSegmentAt = useCallback(
    (
      e: React.MouseEvent | MouseEvent
    ): AnnotationSegment | null => {
      if (!barRef.current) return null;
      const rect = barRef.current.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const totalWidth = rect.width;

      for (const seg of annotations) {
        const { leftPx, rightPx } = getSegmentPixelBounds(seg, totalWidth);
        if (mouseX >= leftPx && mouseX <= rightPx) {
          return seg;
        }
      }
      return null;
    },
    [annotations, getSegmentPixelBounds]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      const edge = detectEdge(e);
      setHoveredEdge(edge);
    },
    [detectEdge]
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      const edge = detectEdge(e);
      if (edge) {
        shouldIgnoreClick.current = true;
        resizeDrag.current = { id: edge.id, edge: edge.edge };
        const frame = frameFromEvent(e);
        setTooltip({ x: e.clientX, y: e.clientY - 24, frame });

        const onMove = (ev: MouseEvent) => {
          if (!resizeDrag.current) return;
          const f = frameFromEvent(ev);
          setTooltip({ x: ev.clientX, y: ev.clientY - 24, frame: f });
        };

        const onUp = (ev: MouseEvent) => {
          if (resizeDrag.current) {
            const f = frameFromEvent(ev);
            onSegmentResize(
              resizeDrag.current.id,
              resizeDrag.current.edge,
              f
            );
          }
          resizeDrag.current = null;
          setTooltip(null);
          setHoveredEdge(null);
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
        };

        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
        return;
      }

      if (e.ctrlKey || e.metaKey) {
        const seg = findSegmentAt(e);
        if (seg) {
          shouldIgnoreClick.current = true;
          onToggleSelect(seg.id);
          return;
        }
      }

      shouldIgnoreClick.current = false;
      onClearSelect();
      dragging.current = true;
      const frame = frameFromEvent(e);
      onSelectionChange(frame, null);
      onFrameChange(frame);

      const onMove = (ev: MouseEvent) => {
        if (!dragging.current) return;
        const endFrame = frameFromEvent(ev);
        onSelectionChange(
          Math.min(frame, endFrame),
          Math.max(frame, endFrame)
        );
      };

      const onUp = () => {
        dragging.current = false;
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [
      frameFromEvent,
      onFrameChange,
      onSelectionChange,
      detectEdge,
      findSegmentAt,
      onToggleSelect,
      onClearSelect,
      onSegmentResize,
    ]
  );

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      if (shouldIgnoreClick.current) {
        shouldIgnoreClick.current = false;
        return;
      }
      const frame = frameFromEvent(e);
      onFrameChange(frame);
      onSelectionChange(null, null);
    },
    [frameFromEvent, onFrameChange, onSelectionChange]
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const seg = findSegmentAt(e);
      if (seg) {
        const frame = frameFromEvent(e);
        setContextMenu({
          x: e.clientX,
          y: e.clientY,
          segmentId: seg.id,
          frame,
        });
      } else {
        setContextMenu(null);
      }
    },
    [findSegmentAt, frameFromEvent]
  );

  useEffect(() => {
    if (contextMenu) {
      const close = () => setContextMenu(null);
      const id = setTimeout(() => {
        window.addEventListener("click", close);
      }, 0);
      return () => {
        clearTimeout(id);
        window.removeEventListener("click", close);
      };
    }
  }, [contextMenu]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onSelectionChange(null, null);
        setContextMenu(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSelectionChange]);

  const currentPercent = (currentFrame / Math.max(totalFrames - 1, 1)) * 100;

  return (
    <div className="w-full select-none relative">
      <div
        ref={barRef}
        className="relative w-full h-10 bg-secondary rounded overflow-hidden"
        style={{ cursor: hoveredEdge ? "ew-resize" : "pointer" }}
        onMouseDown={handleMouseDown}
        onClick={handleClick}
        onMouseMove={handleMouseMove}
        onContextMenu={handleContextMenu}
      >
        {/* Annotation segments */}
        {annotations.map((seg) => {
          const left =
            (seg.start_frame / Math.max(totalFrames - 1, 1)) * 100;
          const width =
            ((seg.end_frame - seg.start_frame + 1) /
              Math.max(totalFrames, 1)) *
            100;
          const isSelected = selectedSegments.has(seg.id);
          return (
            <div
              key={seg.id}
              className={`absolute top-0 h-full ${
                seg.label === 1
                  ? "bg-emerald-500/60"
                  : "bg-destructive/60"
              } ${isSelected ? "ring-2 ring-inset ring-blue-500" : ""}`}
              style={{
                left: `${left}%`,
                width: `${Math.max(width, 0.3)}%`,
              }}
              title={`${seg.label === 1 ? "成功" : "失败"}: ${seg.start_frame}-${seg.end_frame}`}
            />
          );
        })}

        {/* Selection range */}
        {selectionStart !== null && selectionEnd !== null && (
          <div
            className="absolute top-0 h-full bg-primary/30"
            style={{
              left: `${(Math.min(selectionStart, selectionEnd) / Math.max(totalFrames - 1, 1)) * 100}%`,
              width: `${(Math.abs(selectionEnd - selectionStart) / Math.max(totalFrames, 1)) * 100}%`,
            }}
          />
        )}

        {/* Current frame indicator */}
        <div
          className="absolute top-0 w-0.5 h-full bg-primary z-10 shadow-sm"
          style={{ left: `${currentPercent}%` }}
        />
      </div>

      {/* Frame labels */}
      <div className="flex justify-between text-xs text-muted-foreground mt-1">
        <span>0</span>
        <span>{Math.floor(totalFrames / 2)}</span>
        <span>{totalFrames - 1}</span>
      </div>

      {/* Resize tooltip */}
      {tooltip && (
        <div
          className="fixed bg-popover text-popover-foreground px-2 py-1 rounded text-xs shadow-md pointer-events-none z-50"
          style={{ left: tooltip.x, top: tooltip.y }}
        >
          帧 {tooltip.frame}
        </div>
      )}

      {/* Context menu */}
      {contextMenu && (
        <div
          className="fixed bg-popover text-popover-foreground rounded shadow-lg border py-1 z-50 min-w-[120px]"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <button
            className="w-full px-3 py-1.5 text-left text-sm hover:bg-accent"
            onClick={() => {
              onSegmentDelete(contextMenu.segmentId);
              setContextMenu(null);
            }}
          >
            删除
          </button>
          <button
            className="w-full px-3 py-1.5 text-left text-sm hover:bg-accent"
            onClick={() => {
              onSegmentSplit(contextMenu.segmentId, contextMenu.frame);
              setContextMenu(null);
            }}
          >
            在此处拆分
          </button>
        </div>
      )}
    </div>
  );
}
