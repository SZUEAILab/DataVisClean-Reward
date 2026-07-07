import { useEffect, useRef, useCallback, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CropOverlay, SavedCropIndicator } from "@/components/CropOverlay";
import { Crop } from "lucide-react";
import { toast } from "sonner";

interface DualCameraProps {
  dataset: string;
  episode: string;
  cameras: string[];
  cameraMapping: Record<string, string>;
  currentFrame: number;
  playing: boolean;
  fps: number;
  totalFrames: number;
  onFrame?: (frame: number) => void;
}

function videoUrl(dataset: string, episode: string, camera: string) {
  return `/api/datasets/${encodeURIComponent(dataset)}/episodes/${encodeURIComponent(episode)}/video/${encodeURIComponent(camera)}.mp4`;
}

function CameraCard({
  cam, classifierName, playing, dataset, videoRef, videoSrc,
}: {
  cam: string; classifierName: string; playing: boolean;
  dataset: string;
  videoRef: (el: HTMLVideoElement | null) => void;
  videoSrc: string;
}) {
  const [savedCrop, setSavedCrop] = useState<{x:number;y:number;w:number;h:number}|null>(null);
  const [cropEditing, setCropEditing] = useState(false);
  const videoContainerRef = useRef<HTMLDivElement>(null);

  const loadCrop = useCallback(() => {
    fetch(`/api/datasets/${encodeURIComponent(dataset)}/crop`)
      .then((r) => r.json())
      .then((data) => {
        const c = data[cam];
        if (c && Array.isArray(c) && c.length === 4 && c[2] < c[3]) {
          setSavedCrop({ x: c[2], y: c[0], w: c[3] - c[2], h: c[1] - c[0] });
        } else {
          setSavedCrop(null);
        }
      })
      .catch(() => {});
  }, [dataset, cam]);

  useEffect(() => { loadCrop(); }, [loadCrop]);

  // Listen for crop-updated event from config dialog
  useEffect(() => {
    const handler = () => loadCrop();
    window.addEventListener("crop-updated", handler);
    return () => window.removeEventListener("crop-updated", handler);
  }, [loadCrop]);

  return (
    <Card className="flex-1 !overflow-visible" style={{ overflow: "visible" }}>
      <CardContent className="p-0">
        <div className="flex items-center gap-2 px-2.5 py-1.5 border-b bg-muted/30">
          <Badge variant="outline" className="font-mono text-[11px]">{classifierName}</Badge>
          <span className="text-[11px] text-muted-foreground">{cam}</span>
          <div className="ml-auto flex items-center gap-1.5">
            {savedCrop && savedCrop.w > 0 ? (
              <Badge variant="outline" className="text-xs border-lime-400/40 text-lime-400 gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-lime-400" />
                {savedCrop.w}×{savedCrop.h}
              </Badge>
            ) : (
              <span className="text-[11px] text-muted-foreground/40">未裁剪</span>
            )}
            <button
              className={`text-[11px] px-1.5 py-0.5 rounded transition-colors ${
                cropEditing ? "bg-lime-400 text-black" : "bg-muted text-muted-foreground hover:bg-muted-foreground/20"
              }`}
              onClick={() => {
                if (cropEditing) {
                  // Exiting edit mode — reload from server to confirm saved state
                  setCropEditing(false);
                  loadCrop();
                } else {
                  setCropEditing(true);
                }
              }}
            >
              {cropEditing ? "完成" : "裁剪"}
            </button>
          </div>
          {playing && (
            <span className="flex h-1.5 w-1.5">
              <span className="animate-ping absolute inline-flex h-1.5 w-1.5 rounded-full bg-red-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-red-500" />
            </span>
          )}
        </div>
        <div ref={videoContainerRef} className="relative w-full bg-black aspect-[16/10] max-h-[50vh]">
          <video
            ref={videoRef}
            src={videoSrc}
            className="w-full h-full object-contain"
            preload="auto" muted loop playsInline
          />
          <CropOverlay
            saved={savedCrop}
            editing={cropEditing}
            containerRef={videoContainerRef}
            onSave={async (c) => {
              setSavedCrop(c);
              const cropArr = [c.y, c.y + c.h, c.x, c.x + c.w];
              try {
                const r = await fetch(`/api/datasets/${encodeURIComponent(dataset)}/crop/${encodeURIComponent(cam)}`, {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(cropArr),
                });
                if (!r.ok) throw new Error(await r.text());
                toast.success(`裁剪已保存: ${cam}`);
                window.dispatchEvent(new CustomEvent("crop-updated"));
              } catch (e) {
                toast.error(`裁剪保存失败: ${cam}`);
                console.error("Crop save error:", e);
              }
            }}
          />
          <SavedCropIndicator containerRef={videoContainerRef} saved={savedCrop} />
        </div>
      </CardContent>
    </Card>
  );
}

export default function DualCamera({
  dataset, episode, cameras, cameraMapping,
  currentFrame, playing, fps, totalFrames, onFrame,
}: DualCameraProps) {
  const videoRefs = useRef<Map<number, HTMLVideoElement>>(new Map());
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const fpsRef = useRef(fps);
  fpsRef.current = fps;
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;
  const setVideoRef = useCallback((ci: number) => (el: HTMLVideoElement | null) => {
    if (el) videoRefs.current.set(ci, el);
  }, []);

  // Always seek video to currentFrame (both playback and user scrub)
  useEffect(() => {
    const time = currentFrame / 20;
    videoRefs.current.forEach((v) => {
      if (Math.abs(v.currentTime - time) > 0.05) {
        v.currentTime = time;
      }
    });
  }, [currentFrame]);

  // Frame-by-frame playback: advance frame counter, video seeks via effect
  const framePlayingRef = useRef(currentFrame);
  framePlayingRef.current = currentFrame;
  const totalRef = useRef(totalFrames);
  totalRef.current = totalFrames;

  useEffect(() => {
    if (!playing) return;
    let raf: number;
    let last = performance.now();
    const interval = 1000 / fps;

    const tick = (now: number) => {
      if (!playingRef.current) return;
      if (now - last >= interval) {
        last = now;
        const skip = Math.max(1, Math.round(fps / 20));
        framePlayingRef.current = (framePlayingRef.current + skip) % totalRef.current;
        onFrameRef.current?.(framePlayingRef.current);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, fps]);

  return (
    <div className="flex gap-4 w-full">
      {cameras.map((cam, ci) => {
        const classifierName = cameraMapping[cam] || cam;
        return (
          <CameraCard
            key={cam}
            cam={cam}
            classifierName={classifierName}
            playing={playing}
            dataset={dataset}
            videoRef={setVideoRef(ci)}
            videoSrc={videoUrl(dataset, episode, cam)}
          />
        );
      })}
    </div>
  );
}
