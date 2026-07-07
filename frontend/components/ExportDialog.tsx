import { useState, useEffect, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { getExportInfo } from "@/lib/api";
import type { ExportInfo } from "@/lib/types";
import { Loader2, Download, CheckCircle, Copy, FolderOpen } from "lucide-react";

interface ExportDialogProps {
  dataset: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ExportDialog({ dataset, open, onOpenChange }: ExportDialogProps) {
  const [info, setInfo] = useState<ExportInfo | null>(null);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [total, setTotal] = useState(0);
  const [result, setResult] = useState<{
    success_path: string; failure_path: string;
    success_count: number; failure_count: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadInfo = useCallback(() => {
    if (info) return;
    getExportInfo(dataset).then(setInfo).catch((e) => setError(e.message));
  }, [dataset, info]);
  useEffect(() => { if (open) loadInfo(); }, [open, loadInfo]);

  // Poll progress
  useEffect(() => {
    if (!taskId) return;
    pollRef.current = setInterval(async () => {
      try {
        const r = await fetch(`/api/datasets/${encodeURIComponent(dataset)}/export/status/${taskId}`);
        const data = await r.json();
        setProgress(data.progress || 0);
        setTotal(data.total || 0);
        if (data.status === "done") {
          setResult(data.result);
          clearInterval(pollRef.current!);
        } else if (data.status === "error") {
          setError(data.error || "导出失败");
          clearInterval(pollRef.current!);
        }
      } catch {}
    }, 500);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [taskId, dataset]);

  const [ratio, setRatio] = useState(5);
  const [keyMap, setKeyMap] = useState<Record<string, string>>({});
  const [keyMapLoaded, setKeyMapLoaded] = useState(false);

  // Load key mapping on open
  useEffect(() => {
    if (!open || keyMapLoaded) return;
    fetch(`/api/datasets/${encodeURIComponent(dataset)}/keys`)
      .then((r) => r.json())
      .then((data) => {
        if (Object.keys(data).length === 0) {
          setKeyMap({ RealSense_head: "side1_classifier", RealSense_wrist: "wrist1_classifier" });
        } else {
          setKeyMap(data);
        }
        setKeyMapLoaded(true);
      });
  }, [open, dataset, keyMapLoaded]);

  const handleExport = async () => {
    setError(null);
    try {
      // Save key mapping first
      await fetch(`/api/datasets/${encodeURIComponent(dataset)}/keys`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(keyMap),
      });
      const r = await fetch(`/api/datasets/${encodeURIComponent(dataset)}/export?max_fail_ratio=${ratio}`, { method: "POST" });
      const data = await r.json();
      setTaskId(data.task_id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "导出失败");
    }
  };

  const handleReset = () => {
    setInfo(null); setResult(null); setError(null);
    setTaskId(null); setProgress(0); setTotal(0);
  };

  // ── Copy to hilserl ──────────────────────────────────────────────
  const [expName, setExpName] = useState(dataset);
  const [copying, setCopying] = useState(false);
  const [copyResult, setCopyResult] = useState<string | null>(null);

  const handleCopyToHilserl = async () => {
    if (!result) return;
    setCopying(true);
    setCopyResult(null);
    try {
      const r = await fetch(`/api/datasets/${encodeURIComponent(dataset)}/export/copy-to-hilserl`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          success_path: result.success_path,
          failure_path: result.failure_path,
          exp_name: expName,
        }),
      });
      const data = await r.json();
      setCopyResult(data.target);
    } catch {
      setError("复制失败");
    } finally {
      setCopying(false);
    }
  };

  const pct = total > 0 ? Math.round((progress / total) * 100) : 0;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleReset(); onOpenChange(o); }}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>导出标注数据</DialogTitle>
          <DialogDescription>{dataset}</DialogDescription>
        </DialogHeader>

        {error ? (
          <div className="text-sm text-destructive">{error}</div>
        ) : result ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-emerald-600">
              <CheckCircle className="h-5 w-5" />
              <span className="font-medium">导出完成</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-muted/50 p-3 text-center">
                <p className="text-2xl font-bold text-emerald-500">{result.success_count}</p>
                <p className="text-xs text-muted-foreground">成功帧</p>
                <a href={`/api/datasets/${encodeURIComponent(dataset)}/export/download/${result.success_path}`}
                   className="inline-flex items-center gap-1 mt-2 text-xs text-primary hover:underline">
                  <Download className="h-3 w-3" /> 下载
                </a>
              </div>
              <div className="rounded-lg bg-muted/50 p-3 text-center">
                <p className="text-2xl font-bold text-destructive">{result.failure_count}</p>
                <p className="text-xs text-muted-foreground">失败帧</p>
                <a href={`/api/datasets/${encodeURIComponent(dataset)}/export/download/${result.failure_path}`}
                   className="inline-flex items-center gap-1 mt-2 text-xs text-primary hover:underline">
                  <Download className="h-3 w-3" /> 下载
                </a>
              </div>
            </div>

            {/* Copy to hilserl */}
            <Separator />
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">复制到 hilserl</p>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">实验名</span>
                <input
                  value={expName}
                  onChange={(e) => setExpName(e.target.value)}
                  className="flex-1 bg-muted border rounded px-2 py-1 text-xs font-mono"
                />
              </div>
              <p className="text-[11px] text-muted-foreground/60">
                目标: hilserl/examples/experiments/{expName || "..."}/classifier_data/
              </p>
              <Button size="sm" variant="secondary" onClick={handleCopyToHilserl} disabled={copying || !expName}>
                {copying ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                ) : (
                  <Copy className="w-3.5 h-3.5 mr-1" />
                )}
                {copying ? "复制中..." : "复制到 hilserl"}
              </Button>
              {copyResult && (
                <div className="flex items-center gap-1.5 text-xs text-emerald-600">
                  <FolderOpen className="w-3.5 h-3.5" />
                  已复制到 {copyResult}
                </div>
              )}
            </div>
          </div>
        ) : taskId ? (
          <div className="space-y-3 py-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              正在导出...
            </div>
            <Progress value={pct} />
            <p className="text-xs text-muted-foreground text-center">
              {progress} / {total} 帧 ({pct}%)
            </p>
          </div>
        ) : info ? (
          <div className="space-y-3">
            <div className="rounded-lg bg-muted/50 p-4 space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">标注的 Episode 数</span>
                <Badge variant="secondary">{info.episode_count}</Badge>
              </div>
              <Separator />
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">成功帧数</span>
                <span className="font-medium text-emerald-600">{info.success_count}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">失败帧数</span>
                <span className="font-medium text-destructive">{info.failure_count}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">总帧数</span>
                <span className="font-medium">{info.success_count + info.failure_count}</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )}

        <DialogFooter>
          {result ? (
            <Button variant="outline" onClick={handleReset}>再次导出</Button>
          ) : (
            <>
              <div className="space-y-2">
                <p className="text-[10px] text-muted-foreground">导出 key 映射</p>
                {Object.entries(keyMap).map(([cam, key]) => (
                  <div key={cam} className="flex items-center gap-2">
                    <span className="text-xs font-mono text-muted-foreground w-32 truncate" title={cam}>{cam}</span>
                    <span className="text-[10px] text-muted-foreground">→</span>
                    <input
                      value={key}
                      onChange={(e) => setKeyMap((prev) => ({ ...prev, [cam]: e.target.value }))}
                      className="flex-1 bg-muted border rounded px-2 py-1 text-xs font-mono"
                    />
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                失败:成功
                <select value={ratio} onChange={(e) => setRatio(Number(e.target.value))}
                  className="bg-muted border rounded px-1.5 py-0.5 text-xs">
                  <option value={0}>全部</option>
                  <option value={1}>1:1</option>
                  <option value={2}>2:1</option>
                  <option value={3}>3:1</option>
                  <option value={5}>5:1</option>
                  <option value={10}>10:1</option>
                </select>
              </div>
              <Button onClick={handleExport} disabled={!!taskId || !info}>
                {taskId && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {taskId ? "导出中..." : "确认导出"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
