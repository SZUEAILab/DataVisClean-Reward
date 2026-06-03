import { useRouter } from "next/router";
import Link from "next/link";
import { useEffect, useState, useCallback, useRef } from "react";
import {
  getEpisodeInfo,
  getAnnotations,
  createAnnotation,
  updateAnnotation,
  deleteAnnotation,
} from "@/lib/api";
import type { EpisodeInfo, AnnotationSegment } from "@/lib/types";
import DualCamera from "@/components/DualCamera";
import Timeline from "@/components/Timeline";
import SegmentList from "@/components/SegmentList";
import { ExportDialog } from "@/components/ExportDialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { Separator } from "@/components/ui/separator";
import { Card, CardContent } from "@/components/ui/card";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { toast } from "sonner";
import { ArrowLeft, Play, Pause, ChevronLeft, ChevronRight, Download } from "lucide-react";

// Types for undo
type HistoryAction =
  | { type: "CREATE"; segment: AnnotationSegment }
  | { type: "DELETE"; segment: AnnotationSegment }
  | { type: "UPDATE"; id: number; prevLabel: number; prevStart: number; prevEnd: number };

export default function AnnotatorPage() {
  const router = useRouter();
  const { dataset, episode } = router.query as {
    dataset: string;
    episode: string;
  };

  const [info, setInfo] = useState<EpisodeInfo | null>(null);
  const [annotations, setAnnotations] = useState<AnnotationSegment[]>([]);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selStart, setSelStart] = useState<number | null>(null);
  const [selEnd, setSelEnd] = useState<number | null>(null);

  const [playing, setPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState(1);

  // Export
  const [showExport, setShowExport] = useState(false);

  // Undo
  const [undoStack, setUndoStack] = useState<HistoryAction[]>([]);

  // Selection
  const [selectedSegments, setSelectedSegments] = useState<Set<number>>(new Set());

  // Refs for frequently-changing values used in keyboard handler
  const handleUndoRef = useRef<() => Promise<void>>(async () => {});
  const selectedSegmentsRef = useRef<Set<number>>(selectedSegments);
  const annotationsRef = useRef<AnnotationSegment[]>(annotations);
  const currentFrameRef = useRef(currentFrame);
  const handleSegmentResizeRef = useRef<
    (id: number, edge: "start" | "end", newFrame: number) => Promise<void>
  >(async () => {});

  // Keep refs in sync
  selectedSegmentsRef.current = selectedSegments;
  annotationsRef.current = annotations;
  currentFrameRef.current = currentFrame;

  // Load data
  useEffect(() => {
    if (!dataset || !episode) return;
    Promise.all([
      getEpisodeInfo(dataset, episode),
      getAnnotations(dataset, episode),
    ])
      .then(([infoData, annData]) => {
        setInfo(infoData);
        setAnnotations(annData);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [dataset, episode]);

  // Playback loop
  useEffect(() => {
    if (!playing || !info) return;
    const interval = setInterval(() => {
      setCurrentFrame((prev) => {
        const next = prev + playSpeed;
        return next >= info.frame_count ? 0 : next;
      });
    }, 1000 / 20);
    return () => clearInterval(interval);
  }, [playing, playSpeed, info]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!info) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      switch (e.key) {
        case "ArrowLeft":
          if (e.shiftKey) {
            e.preventDefault();
            const prev = Math.max(0, currentFrameRef.current - 1);
            setCurrentFrame(prev);
            // If a selected segment starts at currentFrame, extend it left
            selectedSegmentsRef.current.forEach((id) => {
              const seg = annotationsRef.current.find(
                (a) => a.id === id && a.start_frame === currentFrameRef.current
              );
              if (seg) handleSegmentResizeRef.current(id, "start", prev);
            });
          } else {
            setCurrentFrame((prev) => Math.max(0, prev - 1));
          }
          break;
        case "ArrowRight":
          if (e.shiftKey) {
            e.preventDefault();
            const next = Math.min(info.frame_count - 1, currentFrameRef.current + 1);
            setCurrentFrame(next);
            // If a selected segment ends at currentFrame, extend it right
            selectedSegmentsRef.current.forEach((id) => {
              const seg = annotationsRef.current.find(
                (a) => a.id === id && a.end_frame === currentFrameRef.current
              );
              if (seg) handleSegmentResizeRef.current(id, "end", next);
            });
          } else {
            setCurrentFrame((prev) => Math.min(info.frame_count - 1, prev + 1));
          }
          break;
        case " ":
          e.preventDefault();
          setPlaying((p) => !p);
          break;
        case "s": case "S":
          if (selStart !== null && selEnd !== null) saveSegment(1);
          break;
        case "f": case "F":
          if (selStart !== null && selEnd !== null) saveSegment(0);
          break;
        case "Delete": {
          const seg = annotations.find(
            (a) => currentFrame >= a.start_frame && currentFrame <= a.end_frame
          );
          if (seg) handleDelete(seg.id);
          break;
        }
        case "z": case "Z":
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            handleUndoRef.current();
          }
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, selStart, selEnd, annotations, currentFrame, playing]);

  const refreshAnnotations = useCallback(async () => {
    if (!dataset || !episode) return;
    const anns = await getAnnotations(dataset, episode);
    setAnnotations(anns);
  }, [dataset, episode]);

  const saveSegment = useCallback(
    async (label: number) => {
      if (!dataset || !episode || selStart === null || selEnd === null) return;
      const start = Math.min(selStart, selEnd);
      const end = Math.max(selStart, selEnd);
      const count = end - start + 1;
      try {
        const created = await createAnnotation(dataset, episode, {
          dataset, episode, start_frame: start, end_frame: end, label,
        });
        setUndoStack((s) => [...s.slice(-49), { type: "CREATE", segment: created } as HistoryAction]);
        toast.success(
          label === 1
            ? `已标记 ${count} 帧为成功`
            : `已标记 ${count} 帧为失败`
        );
        setSelStart(null);
        setSelEnd(null);
        await refreshAnnotations();
      } catch (e) {
        toast.error("保存失败: " + (e instanceof Error ? e.message : "未知错误"));
      }
    },
    [dataset, episode, selStart, selEnd, refreshAnnotations]
  );

  const handleEditLabel = useCallback(
    async (id: number, newLabel: number) => {
      const seg = annotations.find((a) => a.id === id);
      if (seg) {
        setUndoStack((s) => [...s.slice(-49), {
          type: "UPDATE", id,
          prevLabel: seg.label,
          prevStart: seg.start_frame,
          prevEnd: seg.end_frame,
        } as HistoryAction]);
      }
      try {
        await updateAnnotation(id, { label: newLabel });
        toast.success(newLabel === 1 ? "已切换为成功" : "已切换为失败");
        await refreshAnnotations();
      } catch (e) {
        toast.error("更新失败");
      }
    },
    [annotations, refreshAnnotations]
  );

  const handleDelete = useCallback(
    async (id: number) => {
      const seg = annotations.find((a) => a.id === id);
      if (seg) {
        setUndoStack((s) => [...s.slice(-49), { type: "DELETE", segment: seg } as HistoryAction]);
      }
      try {
        await deleteAnnotation(id);
        toast.success("已删除片段");
        await refreshAnnotations();
      } catch (e) {
        toast.error("删除失败");
      }
    },
    [annotations, refreshAnnotations]
  );

  const handleUndo = useCallback(async () => {
    const action = undoStack[undoStack.length - 1];
    if (!action) return;
    setUndoStack((s) => s.slice(0, -1));
    try {
      switch (action.type) {
        case "CREATE":
          await deleteAnnotation(action.segment.id);
          break;
        case "DELETE":
          await createAnnotation(dataset, episode, {
            dataset,
            episode,
            start_frame: action.segment.start_frame,
            end_frame: action.segment.end_frame,
            label: action.segment.label,
          });
          break;
        case "UPDATE":
          await updateAnnotation(action.id, {
            label: action.prevLabel,
            start_frame: action.prevStart,
            end_frame: action.prevEnd,
          });
          break;
      }
      toast.success("已撤销");
      await refreshAnnotations();
    } catch {
      toast.error("撤销失败");
    }
  }, [undoStack, dataset, episode, refreshAnnotations]);

  const handleToggleSelect = useCallback((id: number) => {
    setSelectedSegments((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleSegmentResize = useCallback(
    async (id: number, edge: "start" | "end", newFrame: number) => {
      const seg = annotations.find((a) => a.id === id);
      if (!seg) return;
      const prevStart = seg.start_frame;
      const prevEnd = seg.end_frame;
      try {
        if (edge === "start") {
          await updateAnnotation(id, { start_frame: newFrame });
        } else {
          await updateAnnotation(id, { end_frame: newFrame });
        }
        setUndoStack((s) => [...s.slice(-49), {
          type: "UPDATE", id,
          prevLabel: seg.label,
          prevStart,
          prevEnd,
        } as HistoryAction]);
        toast.success("边界已调整");
        await refreshAnnotations();
      } catch {
        toast.error("调整失败");
      }
    },
    [annotations, refreshAnnotations]
  );

  const handleSegmentSplit = useCallback(
    async (id: number, atFrame: number) => {
      const seg = annotations.find((a) => a.id === id);
      if (!seg || atFrame <= seg.start_frame || atFrame >= seg.end_frame) return;
      try {
        await updateAnnotation(id, { end_frame: atFrame - 1 });
        await createAnnotation(dataset, episode, {
          dataset,
          episode,
          start_frame: atFrame,
          end_frame: seg.end_frame,
          label: seg.label,
        });
        toast.success("片段已拆分");
        await refreshAnnotations();
      } catch {
        toast.error("拆分失败");
      }
    },
    [annotations, dataset, episode, refreshAnnotations]
  );

  const handleJumpTo = useCallback((frame: number) => {
    setCurrentFrame(frame);
    setSelStart(null);
    setSelEnd(null);
  }, []);

  // Sync refs with latest callbacks
  handleUndoRef.current = handleUndo;
  handleSegmentResizeRef.current = handleSegmentResize;

  if (loading) {
    return <LoadingSpinner fullScreen />;
  }

  if (error) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8">
        <Link href={`/${encodeURIComponent(dataset || "")}`}>
          <Button variant="ghost" size="sm">
            <ArrowLeft className="w-4 h-4 mr-1" /> 返回 Episode 列表
          </Button>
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

  const annotatedFrames = annotations.reduce(
    (sum, a) => sum + (a.end_frame - a.start_frame + 1), 0
  );

  return (
    <div className="max-w-7xl mx-auto px-4 py-3 flex flex-col h-screen">
      {/* Header */}
      <div className="flex items-center gap-3 mb-2 flex-shrink-0">
        <Link href={`/${encodeURIComponent(dataset)}`}>
          <Button variant="ghost" size="sm">
            <ArrowLeft className="w-4 h-4 mr-1" /> 返回
          </Button>
        </Link>
        <h1 className="text-lg font-bold tracking-tight truncate">{episode}</h1>
        <Badge variant="secondary" className="ml-auto">
          已标注 {annotatedFrames} / {info.frame_count}
        </Badge>
        <Button variant="outline" size="sm" onClick={() => setShowExport(true)}>
          <Download className="h-3.5 w-3.5 mr-1" /> 导出
        </Button>
      </div>

      {/* Dual Camera */}
      <div className="flex-shrink-0 mb-2">
        <DualCamera
          dataset={dataset}
          episode={episode}
          cameras={info.cameras}
          cameraMapping={info.camera_mapping}
          currentFrame={currentFrame}
          playing={playing}
          fps={playSpeed * 20}
        />
      </div>

      {/* Frame controls */}
      <div className="flex items-center gap-2 mb-2 flex-shrink-0">
        <Button
          variant="outline"
          size="icon"
          onClick={() => setCurrentFrame((p) => Math.max(0, p - 1))}
        >
          <ChevronLeft className="w-4 h-4" />
        </Button>

        <div className="flex-1 px-1">
          <Slider
            value={[currentFrame]}
            min={0}
            max={info.frame_count - 1}
            step={1}
            onValueChange={(v) => {
              const fv = Array.isArray(v) ? v[0] : v;
              setCurrentFrame(fv);
              setSelStart(null);
              setSelEnd(null);
            }}
          />
        </div>

        <Button
          variant="outline"
          size="icon"
          onClick={() => setCurrentFrame((p) => Math.min(info.frame_count - 1, p + 1))}
        >
          <ChevronRight className="w-4 h-4" />
        </Button>

        <span className="text-sm text-muted-foreground min-w-[90px] text-center tabular-nums">
          {currentFrame} / {info.frame_count - 1}
        </span>

        <Button
          variant={playing ? "secondary" : "outline"}
          size="sm"
          onClick={() => setPlaying(!playing)}
        >
          {playing ? <Pause className="w-3.5 h-3.5 mr-1" /> : <Play className="w-3.5 h-3.5 mr-1" />}
          {playing ? "暂停" : "播放"}
        </Button>

        {[1, 2, 5, 10].map((speed) => (
          <Button
            key={speed}
            variant={playSpeed === speed ? "default" : "outline"}
            size="sm"
            onClick={() => setPlaySpeed(speed)}
            className="text-xs px-2"
          >
            {speed}x
          </Button>
        ))}
      </div>

      {/* Timeline */}
      <div className="mb-2 flex-shrink-0">
        <Timeline
          totalFrames={info.frame_count}
          currentFrame={currentFrame}
          annotations={annotations}
          selectionStart={selStart}
          selectionEnd={selEnd}
          onFrameChange={(frame) => {
            setCurrentFrame(frame);
            setSelStart(null);
            setSelEnd(null);
          }}
          onSelectionChange={(start, end) => {
            setSelStart(start);
            setSelEnd(end);
          }}
          selectedSegments={selectedSegments}
          onToggleSelect={handleToggleSelect}
          onClearSelect={() => setSelectedSegments(new Set())}
          onSegmentResize={handleSegmentResize}
          onSegmentSplit={handleSegmentSplit}
          onSegmentDelete={handleDelete}
        />
      </div>

      {/* Selection toolbar */}
      <div className="flex items-center gap-3 mb-2 flex-shrink-0">
        <span className="text-sm text-muted-foreground">
          {selStart !== null && selEnd !== null
            ? `选中: [${Math.min(selStart, selEnd)} - ${Math.max(selStart, selEnd)}] (${Math.abs(selEnd - selStart) + 1} 帧)`
            : "在时间轴上拖动选择帧范围"}
        </span>
        {selStart !== null && selEnd !== null && (
          <>
            <Button size="sm" onClick={() => saveSegment(1)} className="bg-emerald-500 hover:bg-emerald-600 text-white">
              标记成功
            </Button>
            <Button size="sm" variant="destructive" onClick={() => saveSegment(0)}>
              标记失败
            </Button>
          </>
        )}
      </div>

      <Separator />

      {/* Segment List */}
      <div className="flex-1 min-h-0 overflow-y-auto pt-3">
        <p className="text-sm font-medium text-muted-foreground mb-2">
          已标注片段 ({annotations.length})
        </p>
        <SegmentList
          segments={annotations}
          onJumpTo={handleJumpTo}
          onEditLabel={handleEditLabel}
          onDelete={handleDelete}
        />
      </div>

      {/* Keyboard shortcuts bar */}
      <div className="flex-shrink-0 mt-2 py-2 bg-muted/30 rounded-lg px-4">
        <div className="flex items-center justify-center gap-4 text-xs text-muted-foreground">
          <span><kbd className="px-1.5 py-0.5 bg-background border rounded text-[10px] font-mono">← →</kbd> 移动</span>
          <span><kbd className="px-1.5 py-0.5 bg-background border rounded text-[10px] font-mono">Space</kbd> 播放</span>
          <span><kbd className="px-1.5 py-0.5 bg-background border rounded text-[10px] font-mono">S</kbd> 成功</span>
          <span><kbd className="px-1.5 py-0.5 bg-background border rounded text-[10px] font-mono">F</kbd> 失败</span>
          <span><kbd className="px-1.5 py-0.5 bg-background border rounded text-[10px] font-mono">Del</kbd> 删除</span>
          <span><kbd className="px-1.5 py-0.5 bg-background border rounded text-[10px] font-mono">Ctrl+Z</kbd> 撤销</span>
          <span><kbd className="px-1.5 py-0.5 bg-background border rounded text-[10px] font-mono">Shift+←→</kbd> 边界调整</span>
        </div>
      </div>

      <ExportDialog dataset={dataset} open={showExport} onOpenChange={setShowExport} />
    </div>
  );
}
