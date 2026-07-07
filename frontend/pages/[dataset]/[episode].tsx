'use client';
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
import { ExportDialog } from "@/components/ExportDialog";
import { DatasetConfigDialog } from "@/components/DatasetConfigDialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Card, CardContent } from "@/components/ui/card";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { toast } from "sonner";
import { ArrowLeft, Play, Pause, ChevronLeft, ChevronRight, Download, Scissors } from "lucide-react";

// 六维力类型
type ForceItem = {
  Fx: number;
  Fy: number;
  Fz: number;
  Mx: number;
  My: number;
  Mz: number;
};
// 修复：补全Mz字段，消除类型缺失报错
const emptyForce: ForceItem = { Fx: 0, Fy: 0, Fz: 0, Mx: 0, My: 0, Mz: 0 };

export default function AnnotatorPage() {
  const router = useRouter();
  const { dataset, episode } = router.query as { dataset: string; episode: string };

  const [info, setInfo] = useState<EpisodeInfo | null>(null);
  const [annotations, setAnnotations] = useState<AnnotationSegment[]>([]);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 新增六维力状态
  const [forceDict, setForceDict] = useState<Record<number, number[]>>({});
  const [currentForce, setCurrentForce] = useState<ForceItem>(emptyForce);

  // Cut-based editing
  const [cutPoints, setCutPoints] = useState<number[]>([]);
  const [selectedSegment, setSelectedSegment] = useState<{ start: number; end: number } | null>(null);

  const [playing, setPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState(1);
  const [showExport, setShowExport] = useState(false);

  // Debounced frame for scrubbing
  const scrubRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 更新六维面板函数
  const updateForcePanel = useCallback((frame: number, dict = forceDict) => {
    const arr = dict[frame] ?? [0, 0, 0, 0, 0, 0];
    setCurrentForce({
      Fx: Number(arr[0].toFixed(3)),
      Fy: Number(arr[1].toFixed(3)),
      Fz: Number(arr[2].toFixed(3)),
      Mx: Number(arr[3].toFixed(3)),
      My: Number(arr[4].toFixed(3)),
      Mz: Number(arr[5].toFixed(3)),
    });
  }, [forceDict]);

  const handleScrub = useCallback((frame: number) => {
    setCurrentFrame(frame);
    updateForcePanel(frame);
    if (scrubRef.current) clearTimeout(scrubRef.current);
    scrubRef.current = setTimeout(() => {
      setCurrentFrame((prev) => prev);
    }, 30);
  }, [updateForcePanel]);

  // Load data
  useEffect(() => {
    if (!dataset || !episode) return;
    Promise.all([getEpisodeInfo(dataset, episode), getAnnotations(dataset, episode)])
      .then(([infoData, annData]) => {
        setInfo(infoData);
        setAnnotations(annData);
        const forceData = infoData.force_6d ?? {};
        setForceDict(forceData);
        updateForcePanel(0, forceData);
        const cuts = new Set<number>();
        for (const a of annData) {
          cuts.add(a.start_frame);
          cuts.add(a.end_frame + 1);
        }
        setCutPoints([...cuts].sort((a, b) => a - b));
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [dataset, episode, updateForcePanel]);

  // 视频播放帧回调同步六维力
  const onWSFrame = useCallback((frame: number) => {
    setCurrentFrame(frame);
    updateForcePanel(frame);
  }, [updateForcePanel]);

  const refreshAnnotations = useCallback(async () => {
    if (!dataset || !episode) return;
    const anns = await getAnnotations(dataset, episode);
    setAnnotations(anns);
  }, [dataset, episode]);

  // Add/remove cut point
  const handleAddCut = useCallback((frame: number) => {
    setCutPoints((prev) => {
      const exists = prev.includes(frame);
      if (exists) return prev;
      const next = [...prev, frame].sort((a, b) => a - b);
      const maxFrame = info?.frame_count ?? 999;
      const cuts = [0, ...next.filter((c) => c > 0 && c < maxFrame - 1), maxFrame - 1];
      for (let i = 0; i < cuts.length - 1; i++) {
        if (frame >= cuts[i] && frame < cuts[i + 1]) {
          setTimeout(() => setSelectedSegment({ start: cuts[i], end: cuts[i + 1] - (i === cuts.length - 1 ? 0 : 1) }), 0);
          break;
        }
      }
      return next;
    });
  }, [info?.frame_count]);

  // Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedSegment(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Mark segment
  const handleMarkSegment = useCallback(
    async (label: number) => {
      if (!selectedSegment || !dataset || !episode) return;
      // 非空断言消除selectedSegment可能为null报错
      const { start, end } = selectedSegment!;
      try {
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

  // Delete annotation
  const handleDelete = useCallback(
    async (id: number) => {
      await deleteAnnotation(id);
      toast.success("已删除");
      await refreshAnnotations();
    },
    [refreshAnnotations],
  );

  // 键盘快捷键（左右帧同步六维力）
  useEffect(() => {
    if (!info) return;
    const maxFrame = info.frame_count - 1;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      switch (e.key) {
        case "ArrowLeft": {
          const newFrame = Math.max(0, currentFrame - 1);
          setCurrentFrame(newFrame);
          updateForcePanel(newFrame);
          break;
        }
        case "ArrowRight": {
          const newFrame = Math.min(maxFrame, currentFrame + 1);
          setCurrentFrame(newFrame);
          updateForcePanel(newFrame);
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
  }, [info, currentFrame, selectedSegment, annotations, handleAddCut, handleMarkSegment, handleDelete, updateForcePanel]);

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
  const maxFrameCount = info.frame_count - 1;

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

      {/* DualCamera 画面区域 */}
      <div className="flex-shrink-0">
        <DualCamera
          dataset={dataset} episode={episode}
          cameras={info.cameras} cameraMapping={info.camera_mapping}
          currentFrame={currentFrame} playing={playing} fps={playSpeed * 20}
          totalFrames={info.frame_count} onFrame={onWSFrame}
        />
      </div>

      {/* 新增：六维力传感器面板 */}
      <Card className="flex-shrink-0">
        <CardContent className="p-4">
          <h3 className="text-sm font-semibold mb-3">六维力传感器实时数据</h3>
          <div className="grid grid-cols-6 gap-3">
            <div className="bg-muted rounded p-2 text-center">
              <div className="text-xs text-muted-foreground">Fx</div>
              <div className="text-base font-mono">{currentForce.Fx}</div>
            </div>
            <div className="bg-muted rounded p-2 text-center">
              <div className="text-xs text-muted-foreground">Fy</div>
              <div className="text-base font-mono">{currentForce.Fy}</div>
            </div>
            <div className="bg-muted rounded p-2 text-center">
              <div className="text-xs text-muted-foreground">Fz</div>
              <div className="text-base font-mono">{currentForce.Fz}</div>
            </div>
            <div className="bg-muted rounded p-2 text-center">
              <div className="text-xs text-muted-foreground">Mx</div>
              <div className="text-base font-mono">{currentForce.Mx}</div>
            </div>
            <div className="bg-muted rounded p-2 text-center">
              <div className="text-xs text-muted-foreground">My</div>
              <div className="text-base font-mono">{currentForce.My}</div>
            </div>
            <div className="bg-muted rounded p-2 text-center">
              <div className="text-xs text-muted-foreground">Mz</div>
              <div className="text-base font-mono">{currentForce.Mz}</div>
            </div>
          </div>
          <div className="mt-2 text-[10px] text-muted-foreground">当前帧：{currentFrame} · 数据来源 episode_data.xlsx</div>
        </CardContent>
      </Card>

      {/* Playback controls */}
      <div className="flex items-center gap-1.5 flex-shrink-0 bg-muted/30 rounded-lg px-2 py-1">
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => {
          const newFrame = Math.max(0, currentFrame - 1);
          setCurrentFrame(newFrame);
          updateForcePanel(newFrame);
        }}>
          <ChevronLeft className="w-4 h-4" />
        </Button>
        <span className="text-sm font-mono tabular-nums min-w-[70px] text-center select-none">
          {currentFrame}<span className="text-muted-foreground">/{maxFrameCount}</span>
        </span>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => {
          const newFrame = Math.min(maxFrameCount, currentFrame + 1);
          setCurrentFrame(newFrame);
          updateForcePanel(newFrame);
        }}>
          <ChevronRight className="w-4 h-4" />
        </Button>
        <div className="w-px h-4 bg-border mx-1" />
        <Button variant={playing ? "default" : "ghost"} size="sm" className="h-7" onClick={() => setPlaying(!playing)}>
          {playing ? <Pause className="w-3.5 h-3.5 mr-1" /> : <Play className="w-3.5 mr-1" />}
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
          onFrameChange={(f) => { setCurrentFrame(f); updateForcePanel(f); setSelectedSegment(null); }}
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
          onJumpTo={(f) => { setCurrentFrame(f); updateForcePanel(f); setSelectedSegment(null); }}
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