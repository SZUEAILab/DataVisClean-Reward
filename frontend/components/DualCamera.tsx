import { useMemo } from "react";
import { getFrameUrl } from "@/lib/api";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

interface DualCameraProps {
  dataset: string;
  episode: string;
  cameras: string[];
  cameraMapping: Record<string, string>;
  currentFrame: number;
  playing: boolean;
  fps: number;
}

export default function DualCamera({
  dataset,
  episode,
  cameras,
  cameraMapping,
  currentFrame,
  playing,
}: DualCameraProps) {
  // Preload nearby frames for seeking (only when paused)
  const preloadFrames = useMemo(() => {
    if (playing) return [];
    const frames: number[] = [];
    for (let i = -5; i <= 5; i++) {
      const f = currentFrame + i;
      if (f >= 0) frames.push(f);
    }
    return frames;
  }, [currentFrame, playing]);

  return (
    <div className="flex gap-4 w-full">
      {cameras.map((cam) => {
        const classifierName = cameraMapping[cam] || cam;

        return (
          <Card key={cam} className="flex-1 overflow-hidden">
            <CardContent className="p-0">
              <div className="flex items-center gap-2 px-3 py-2 border-b bg-muted/30">
                <Badge variant="outline" className="font-mono text-xs">
                  {classifierName}
                </Badge>
                <span className="text-xs text-muted-foreground">{cam}</span>
                {playing && (
                  <span className="ml-auto flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-2 w-2 rounded-full bg-red-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500" />
                  </span>
                )}
              </div>
              <div className="relative w-full bg-black aspect-[4/3]">
                {/* Always single-frame; key forces reload on frame change. */}
                <img
                  key={`${cam}-${currentFrame}`}
                  src={getFrameUrl(dataset, episode, cam, currentFrame)}
                  alt={`${cam} frame ${currentFrame}`}
                  className="w-full h-full object-contain"
                />
              </div>
            </CardContent>
            {/* Preload for seeking (only when paused) */}
            {!playing && (
              <div className="hidden">
                {preloadFrames.map((f) =>
                  cameras.map((cam2) => (
                    <img
                      key={`${cam2}-${f}`}
                      src={getFrameUrl(dataset, episode, cam2, f)}
                      alt=""
                    />
                  ))
                )}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
