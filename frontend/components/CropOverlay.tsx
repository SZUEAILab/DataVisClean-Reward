import { useState, useCallback, useRef, useEffect } from "react";
import { createPortal } from "react-dom";

interface Props {
  saved: { x: number; y: number; w: number; h: number } | null;
  editing: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  imageWidth?: number;
  imageHeight?: number;
  onSave: (crop: { x: number; y: number; w: number; h: number }) => void;
}

// Convert image pixels → container percentages
function toPct(v: number, total: number) { return (v / total) * 100; }

export function CropOverlay({ saved, editing, containerRef, imageWidth = 640, imageHeight = 480, onSave }: Props) {
  const [crop, setCrop] = useState(saved || { x: 0, y: 0, w: 0, h: 0 });
  const cropRef = useRef(crop);
  cropRef.current = crop;
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  useEffect(() => { if (saved) setCrop(saved); }, [saved]);

  const getImagePos = useCallback((e: React.MouseEvent) => {
    if (!containerRef.current) return { x: 0, y: 0 };
    const r = containerRef.current.getBoundingClientRect();
    return {
      x: Math.round(((e.clientX - r.left) / r.width) * imageWidth),
      y: Math.round(((e.clientY - r.top) / r.height) * imageHeight),
    };
  }, [imageWidth, imageHeight]);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    const p = getImagePos(e);
    const start = { ...p };
    setCrop({ x: p.x, y: p.y, w: 0, h: 0 });
    const onMove = (ev: MouseEvent) => {
      const pp = getImagePos(ev as unknown as React.MouseEvent);
      setCrop({
        x: Math.min(start.x, pp.x),
        y: Math.min(start.y, pp.y),
        w: Math.max(1, Math.abs(pp.x - start.x)),
        h: Math.max(1, Math.abs(pp.y - start.y)),
      });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      const c = cropRef.current;
      if (c.w > 0 && c.h > 0) onSaveRef.current({ x: c.x, y: c.y, w: c.w, h: c.h });
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, [getImagePos]);

  return (
    <>
      {editing && (
        <div
          className="absolute inset-0 cursor-crosshair"
          style={{ zIndex: 9999, background: "rgba(0,0,0,0.25)" }}
          onMouseDown={handleMouseDown}
        >
          {crop.w === 0 && (
            <div className="absolute inset-0 flex items-center justify-center text-white/60 text-sm pointer-events-none">
              拖拽绘制裁剪区域
            </div>
          )}
          {crop.w > 0 && crop.h > 0 && (
            <>
              <div className="absolute bg-black/40" style={{ top: 0, left: 0, right: 0, height: `${toPct(crop.y, imageHeight)}%` }} />
              <div className="absolute bg-black/40" style={{ top: `${toPct(crop.y + crop.h, imageHeight)}%`, left: 0, right: 0, bottom: 0 }} />
              <div className="absolute bg-black/40" style={{ top: `${toPct(crop.y, imageHeight)}%`, left: 0, width: `${toPct(crop.x, imageWidth)}%`, height: `${toPct(crop.h, imageHeight)}%` }} />
              <div className="absolute bg-black/40" style={{ top: `${toPct(crop.y, imageHeight)}%`, left: `${toPct(crop.x + crop.w, imageWidth)}%`, right: 0, height: `${toPct(crop.h, imageHeight)}%` }} />
              <div className="absolute border-2 border-lime-400" style={{
                left: `${toPct(crop.x, imageWidth)}%`, top: `${toPct(crop.y, imageHeight)}%`,
                width: `${toPct(crop.w, imageWidth)}%`, height: `${toPct(crop.h, imageHeight)}%`,
              }}>
                <span className="absolute -top-5 left-0 text-[11px] text-lime-400 bg-black/60 px-1 rounded">
                  {crop.w}×{crop.h}
                </span>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}

export function SavedCropIndicator({
  containerRef, saved, imageWidth = 640, imageHeight = 480,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  saved: { x: number; y: number; w: number; h: number } | null;
  imageWidth?: number; imageHeight?: number;
}) {
  const [, forceUpdate] = useState(0);
  useEffect(() => {
    const id = setInterval(() => forceUpdate((n) => n + 1), 500);
    return () => clearInterval(id);
  }, []);

  if (!saved || saved.w === 0 || saved.h === 0 || !containerRef.current) return null;
  const r = containerRef.current.getBoundingClientRect();
  const left = r.left + (saved.x / imageWidth) * r.width;
  const top = r.top + (saved.y / imageHeight) * r.height;
  const width = (saved.w / imageWidth) * r.width;
  const height = (saved.h / imageHeight) * r.height;

  if (typeof document === "undefined") return null;
  return createPortal(
    <div style={{
      position: "fixed", left, top, width, height,
      border: "2px solid rgba(163,230,53,0.8)",
      boxShadow: "0 0 8px rgba(163,230,53,0.3)",
      pointerEvents: "none", zIndex: 99999,
    }}>
      <span style={{
        position: "absolute", top: -20, left: -2,
        fontSize: 10, fontWeight: 600, color: "#1a1a1a",
        background: "#a3e635", padding: "1px 4px", borderRadius: 2,
      }}>
        {saved.w}×{saved.h}
      </span>
    </div>,
    document.body,
  );
}
