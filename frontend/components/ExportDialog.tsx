import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { getExportInfo, exportDataset } from "@/lib/api";
import type { ExportInfo, ExportResult } from "@/lib/types";
import { Loader2, Download, CheckCircle } from "lucide-react";

interface ExportDialogProps {
  dataset: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ExportDialog({ dataset, open, onOpenChange }: ExportDialogProps) {
  const [info, setInfo] = useState<ExportInfo | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadInfo = () => {
    if (!open || info) return;
    getExportInfo(dataset)
      .then(setInfo)
      .catch((e) => setError(e.message));
  };

  // Load info when dialog opens
  if (open && !info && !loading) {
    loadInfo();
  }

  const handleExport = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await exportDataset(dataset);
      setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "导出失败");
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setInfo(null);
    setResult(null);
    setError(null);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) handleReset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>导出标注数据</DialogTitle>
          <DialogDescription>
            {dataset}
          </DialogDescription>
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
                <a
                  href={`/api/datasets/${encodeURIComponent(dataset)}/export/download/${result.success_path}`}
                  className="inline-flex items-center gap-1 mt-2 text-xs text-primary hover:underline"
                >
                  <Download className="h-3 w-3" /> 下载
                </a>
              </div>
              <div className="rounded-lg bg-muted/50 p-3 text-center">
                <p className="text-2xl font-bold text-destructive">{result.failure_count}</p>
                <p className="text-xs text-muted-foreground">失败帧</p>
                <a
                  href={`/api/datasets/${encodeURIComponent(dataset)}/export/download/${result.failure_path}`}
                  className="inline-flex items-center gap-1 mt-2 text-xs text-primary hover:underline"
                >
                  <Download className="h-3 w-3" /> 下载
                </a>
              </div>
            </div>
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
            {info.annotated_episodes.length > 0 && (
              <div className="text-xs text-muted-foreground">
                涉及 episode: {info.annotated_episodes.join(", ")}
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )}

        <DialogFooter>
          {result ? (
            <Button variant="outline" onClick={handleReset}>
              再次导出
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                取消
              </Button>
              <Button onClick={handleExport} disabled={loading || !info}>
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                确认导出
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
