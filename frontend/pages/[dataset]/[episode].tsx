import { useRouter } from "next/router";
import Link from "next/link";
import { useEffect, useState, useCallback, useRef } from "react";
import {
  getEpisodeInfo, getAnnotations, createAnnotation, updateAnnotation, deleteAnnotation,
} from "@/lib/api";
import type { EpisodeInfo, AnnotationSegment } from "@/lib/types";
import DualCamera from "@/components/DualCamera";
import Timeline from "@/components/Timeline";
import SegmentList from "@/components/SegmentList";
import ForcePanel from "@/components/ForcePanel";
import { ExportDialog } from "@/components/ExportDialog";
import { DatasetConfigDialog } from "@/components/DatasetConfigDialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Card, CardContent } from "@/components/ui/card";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { toast } from "sonner";
import { ArrowLeft, Play, Pause, ChevronLeft, ChevronRight, Download, Scissors } from "lucide-react";

export default function AnnotatorPage() {
  const router = useRouter();
  const { dataset, episode } = router.query as { dataset: string; episode: string };

  const [info, setInfo] = useState<EpisodeInfo | null>(null);
  const [annotations, setAnnotations] = useState<AnnotationSegment[]>([]);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Cut-based editing
  const [cutPoints, setCutPoints] = useState<number[]>([]);
  const [selectedSegment, setSelectedSegment] = useState<{ start: number; end: number } | null>(null);

  const [playing, setPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState(1);
  const [showExport, setShowExport] = useState(false);
  const [snapped, setSnapped] = useState(false);

  // Debounced frame for scrubbing (skip intermediate frames during fast drag)
  const scrubRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleScrub = useCallback((frame: number) => {
    setCurrentFrame(frame);
    if (scrubRef.current) clearTimeout(scrubRef.current);
    scrubRef.current = setTimeout(() => {
      setCurrentFrame((prev) => prev); // trigger the actual seek effect
    }, 30);
  }, []);

  // Load data
  useEffect(() => {
    if (!dataset || !episode) return;
    Promise.all([getEpisodeInfo(dataset, episode), getAnnotations(dataset, episode)])
      .then(([infoData, annData]) => {
        setInfo(infoData);
        setAnnotations(annData);
        // Initialize cuts from existing annotations
        const cuts = new Set<number>();
        for (const a of annData) {
          cuts.add(a.start_frame);
          cuts.add(a.end_frame + 1);
        }
        setCutPoints([...cuts].sort((a, b) => a - b));
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [dataset, episode]);

  // Frame callback from DualCamera during playback
  const onWSFrame = useCallback((frame: number) => {
    setCurrentFrame(frame);
  }, []);

  const refreshAnnotations = useCallback(async () => {
    if (!dataset || !episode) return;
    const anns = await getAnnotations(dataset, episode);
    setAnnotations(anns);
  }, [dataset, episode]);

  // Add/remove cut point at current frame, auto-select new segment
  const handleAddCut = useCallback((frame: number) => {
    setCutPoints((prev) => {
      const exists = prev.includes(frame);
      if (exists) return prev.filter((c) => c !== frame);
      const next = [...prev, frame].sort((a, b) => a - b);
      // Auto-select: find the segment containing this frame
      const cuts = [0, ...next.filter((c) => c > 0 && c < (info?.frame_count ?? 999) - 1), (info?.frame_count ?? 999) - 1];
      for (let i = 0; i < cuts.length - 1; i++) {
        if (frame >= cuts[i] && frame < cuts[i + 1]) {
          setTimeout(() => setSelectedSegment({ start: cuts[i], end: cuts[i + 1] - (i === cuts.length - 2 ? 0 : 1) }), 0);
          break;
        }
      }
      return next;
    });
  }, [info?.frame_count]);

  // Escape to deselect
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedSegment(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Mark selected segment
  const handleMarkSegment = useCallback(
    async (label: number) => {
      if (!selectedSegment || !dataset || !episode) return;
      const { start, end } = selectedSegment;
      try {
        // Check if annotation already exists for this start
        const existing = annotations.find((a) => a.start_frame === start);
        if (existing) {
          await updateAnnotation(existing.id, { label, end_frame: end });
        } else {
          await createAnnotation(dataset, episode, {
            dataset, episode, start_frame: start, end_frame: end, label,
          });
        }
        toast.success(label === 1 ? "标记为成功" : "标记为失败");
        await refreshAnnotations();
      } catch { toast.error("标记失败"); }
    },
    [selectedSegment, dataset, episode, annotations, refreshAnnotations],
  );

  // Delete annotation on selected segment
  const handleDelete = useCallback(
    async (id: number) => {
      await deleteAnnotation(id);
      toast.success("已删除");
      await refreshAnnotations();
    },
    [refreshAnnotations],
  );

  // Snap frame to nearest annotation/cut boundary
  const snapThreshold = 3;
  const snapFrame = useCallback((frame: number): { frame: number; snapped: boolean } => {
    const targets = new Set<number>();
    for (const a of annotations) {
      targets.add(a.start_frame);
      targets.add(a.end_frame);
    }
    for (const c of cutPoints) targets.add(c);
    let best = frame;
    let bestDist = snapThreshold + 1;
    for (const t of targets) {
      const d = Math.abs(t - frame);
      if (d < bestDist) { bestDist = d; best = t; }
    }
    return { frame: best, snapped: best !== frame };
  }, [annotations, cutPoints]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!info) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      switch (e.key) {
        case "ArrowLeft": {
          const target = Math.max(0, currentFrame - 1);
          const s = snapFrame(target);
          setSnapped(s.snapped);
          setCurrentFrame(s.frame);
          break;
        }
        case "ArrowRight": {
          const target = Math.min(info.frame_count - 1, currentFrame + 1);
          const s = snapFrame(target);
          setSnapped(s.snapped);
          setCurrentFrame(s.frame);
          break;
        }
        case " ":
          e.preventDefault();
          setPlaying((p) => !p);
          break;
        case "k":
        case "K":
          handleAddCut(currentFrame);
          break;
        case "s":
        case "S":
          if (selectedSegment) handleMarkSegment(1);
          break;
        case "f":
        case "F":
          if (selectedSegment) handleMarkSegment(0);
          break;
        case "Delete":
          if (selectedSegment) {
            const ann = annotations.find((a) => a.start_frame === selectedSegment.start);
            if (ann) handleDelete(ann.id);
          }
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [info, currentFrame, selectedSegment, annotations, handleAddCut, handleMarkSegment, handleDelete, snapFrame]);

  if (loading) return <LoadingSpinner fullScreen />;

  if (error) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8">
        <Link href={`/${encodeURIComponent(dataset || "")}`}>
          <Button variant="ghost" size="sm"><ArrowLeft className="w-4 h-4 mr-1" />返回</Button>
        </Link>
        <Card className="mt-4 border-destructive/50">
          <CardContent className="p-6">
            <h2 className="font-semibold text-lg text-destructive">加载失败</h2>
            <p className="text-muted-foreground mt-1">{error}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!info) return null;

  const annotatedFrames = annotations.reduce((s, a) => s + (a.end_frame - a.start_frame + 1), 0);

  return (
    <div className="max-w-7xl mx-auto px-4 py-2 flex flex-col h-screen gap-1.5">
      {/* Header */}
      <div className="flex items-center gap-3 flex-shrink-0">
        <Link href={`/${encodeURIComponent(dataset)}`}>
          <Button variant="ghost" size="sm" className="h-7"><ArrowLeft className="w-3.5 h-3.5 mr-1" />返回</Button>
        </Link>
        <h1 className="text-base font-bold truncate">{episode}</h1>
        <Badge variant="outline" className="text-xs">20fps</Badge>
        <Badge variant="secondary" className="ml-auto text-xs">已标注 {annotatedFrames}/{info.frame_count}</Badge>
        <DatasetConfigDialog dataset={dataset} cameras={info.cameras} />
        <Button variant="outline" size="sm" className="h-7" onClick={() => setShowExport(true)}>
          <Download className="w-3.5 h-3.5 mr-1" />导出
        </Button>
      </div>

      {/* Dual Camera */}
      <div className="flex-shrink-0">
        <DualCamera
          dataset={dataset} episode={episode}
          cameras={info.cameras} cameraMapping={info.camera_mapping}
          currentFrame={currentFrame} playing={playing} fps={playSpeed * 20}
          totalFrames={info.frame_count} onFrame={onWSFrame}
        />
      </div>

      {/* Force/Torque Panel */}
      <div className="flex-shrink-0">
        <ForcePanel
          dataset={dataset} episode={episode}
          currentFrame={currentFrame} totalFrames={info.frame_count}
          snapped={snapped}
        />
      </div>

      {/* Playback controls */}
      <div className="flex items-center gap-1.5 flex-shrink-0 bg-muted/30 rounded-lg px-2 py-1">
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setCurrentFrame((p) => Math.max(0, p - 1))}>
          <ChevronLeft className="w-4 h-4" />
        </Button>
        <span className="text-sm font-mono tabular-nums min-w-[70px] text-center select-none">
          {currentFrame}<span className="text-muted-foreground">/{info.frame_count - 1}</span>
        </span>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setCurrentFrame((p) => Math.min(info.frame_count - 1, p + 1))}>
          <ChevronRight className="w-4 h-4" />
        </Button>
        <div className="w-px h-4 bg-border mx-1" />
        <Button variant={playing ? "default" : "ghost"} size="sm" className="h-7" onClick={() => setPlaying(!playing)}>
          {playing ? <Pause className="w-3.5 h-3.5 mr-1" /> : <Play className="w-3.5 h-3.5 mr-1" />}
          {playing ? "暂停" : "播放"}
        </Button>
        <div className="flex rounded-md border">
          {[1, 2, 5, 10].map((s, i) => (
            <button key={s}
              className={`h-7 px-2 text-xs transition-colors ${
                i > 0 ? "border-l" : ""
              } ${
                playSpeed === s ? "bg-primary text-primary-foreground" : "hover:bg-muted"
              }`}
              onClick={() => setPlaySpeed(s)}
            >{s}x</button>
          ))}
        </div>
        <div className="w-px h-4 bg-border mx-1" />
        <Button variant="ghost" size="sm" className="h-7" onClick={() => handleAddCut(currentFrame)} title="K 键添加切点">
          <Scissors className="w-3.5 h-3.5 mr-1" />切分
        </Button>
        {/* Inline shortcut hints */}
        <span className="ml-auto text-[11px] text-muted-foreground/60 hidden sm:flex items-center gap-2">
          <span><kbd className="px-1 py-0.5 bg-background border rounded text-[10px] font-mono">K</kbd>切分</span>
          <span><kbd className="px-1 py-0.5 bg-background border rounded text-[10px] font-mono">S</kbd>成功</span>
          <span><kbd className="px-1 py-0.5 bg-background border rounded text-[10px] font-mono">F</kbd>失败</span>
          <span><kbd className="px-1 py-0.5 bg-background border rounded text-[10px] font-mono">Esc</kbd>取消</span>
        </span>
      </div>

      {/* Timeline */}
      <div className="flex-shrink-0">
        <Timeline
          totalFrames={info.frame_count}
          currentFrame={currentFrame}
          annotations={annotations}
          cutPoints={cutPoints}
          selectedSegment={selectedSegment}
          onFrameChange={(f) => { setCurrentFrame(f); setSelectedSegment(null); setSnapped(false); }}
          onAddCut={handleAddCut}
          onSelectSegment={(start, end) => start === 0 && end === 0 ? setSelectedSegment(null) : setSelectedSegment({ start, end })}
        />
      </div>

      {/* Selection actions + segment header */}
      <div className="flex items-center gap-2 flex-shrink-0">
        {selectedSegment ? (
          <>
            <span className="text-sm font-medium tabular-nums">
              已选 [{selectedSegment.start} – {selectedSegment.end}]
            </span>
            <Button size="sm" onClick={() => handleMarkSegment(1)} className="bg-emerald-500 hover:bg-emerald-600 text-white h-7 text-xs">
              ✓ 成功
            </Button>
            <Button size="sm" variant="destructive" onClick={() => handleMarkSegment(0)} className="h-7 text-xs">
              ✗ 失败
            </Button>
          </>
        ) : (
          <span className="text-xs text-muted-foreground">
            点击时间轴片段选中 · 双击未标记片段自动切分
          </span>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          {annotations.length} 个片段
        </span>
      </div>

      <Separator />

      {/* Segment list */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <SegmentList
          segments={annotations}
          selectedStartFrame={selectedSegment?.start ?? null}
          onJumpTo={(f) => { setCurrentFrame(f); setSelectedSegment(null); }}
          onEditLabel={async (id, label) => {
            await updateAnnotation(id, { label });
            await refreshAnnotations();
            toast.success(label === 1 ? "已切换为成功" : "已切换为失败");
          }}
          onDelete={handleDelete}
        />
      </div>

      <ExportDialog dataset={dataset} open={showExport} onOpenChange={setShowExport} />
    </div>
  );
}
