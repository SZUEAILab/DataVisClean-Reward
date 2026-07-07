import { useState } from "react";
import type { AnnotationSegment } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { GripVertical, Trash2 } from "lucide-react";

interface SegmentListProps {
  segments: AnnotationSegment[];
  selectedStartFrame?: number | null;
  onJumpTo: (frame: number) => void;
  onEditLabel: (id: number, newLabel: number) => void;
  onDelete: (id: number) => void;
}

export default function SegmentList({
  segments,
  selectedStartFrame,
  onJumpTo,
  onEditLabel,
  onDelete,
}: SegmentListProps) {
  const [deleteTarget, setDeleteTarget] = useState<AnnotationSegment | null>(null);

  const handleDelete = () => {
    if (deleteTarget) {
      onDelete(deleteTarget.id);
      setDeleteTarget(null);
    }
  };

  if (segments.length === 0) {
    return (
      <Card className="border-dashed bg-muted/20">
        <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
          <p className="text-sm font-medium">暂无标注片段</p>
          <p className="text-xs mt-1 text-muted-foreground/60">
            按 <kbd className="px-1 py-0.5 bg-muted border rounded text-[11px] font-mono">K</kbd> 添加切点 · 点击片段选中 · 按 <kbd className="px-1 py-0.5 bg-muted border rounded text-[11px] font-mono">S</kbd>/<kbd className="px-1 py-0.5 bg-muted border rounded text-[11px] font-mono">F</kbd> 标记
          </p>
        </div>
      </Card>
    );
  }

  const successCount = segments.filter((s) => s.label === 1).length;
  const failureCount = segments.filter((s) => s.label === 0).length;

  return (
    <>
      {/* Summary bar */}
      <div className="flex items-center gap-2 mb-2 text-xs text-muted-foreground">
        <Badge variant="secondary" className="text-xs gap-1">
          <span className="w-2 h-2 rounded-full bg-emerald-400" />
          {successCount} 成功
        </Badge>
        <Badge variant="secondary" className="text-xs gap-1">
          <span className="w-2 h-2 rounded-full bg-red-400" />
          {failureCount} 失败
        </Badge>
      </div>

      {/* Segment cards */}
      <div className="space-y-1">
        {segments.map((seg) => {
          const duration = seg.end_frame - seg.start_frame + 1;
          const isSelected = selectedStartFrame === seg.start_frame;
          return (
            <Card
              key={seg.id}
              className={`cursor-pointer transition-all hover:bg-accent/30 ${
                isSelected ? "ring-2 ring-blue-500 border-blue-500/50" : ""
              } ${
                seg.label === 1
                  ? "border-l-emerald-400 border-l-2"
                  : seg.label === 0
                  ? "border-l-red-400 border-l-2"
                  : ""
              }`}
              onClick={() => onJumpTo(seg.start_frame)}
              onDoubleClick={() => onEditLabel(seg.id, seg.label === 1 ? 0 : 1)}
              onContextMenu={(e) => {
                e.preventDefault();
                setDeleteTarget(seg);
              }}
            >
              <div className="flex items-center gap-3 px-3 py-2">
                <GripVertical className="w-3.5 h-3.5 text-muted-foreground/40" />
                {/* Label */}
                <Badge
                  variant={seg.label === 1 ? "default" : "destructive"}
                  className="text-xs min-w-[44px] justify-center"
                >
                  {seg.label === 1 ? "成功" : "失败"}
                </Badge>
                {/* Frame range */}
                <span className="text-sm font-mono tabular-nums">
                  {seg.start_frame}
                  <span className="text-muted-foreground"> – </span>
                  {seg.end_frame}
                </span>
                {/* Duration */}
                <Badge variant="outline" className="text-xs text-muted-foreground">
                  {duration}f
                </Badge>
                {/* Quick actions */}
                <div className="ml-auto flex items-center gap-1">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditLabel(seg.id, seg.label === 1 ? 0 : 1);
                    }}
                    className="text-[10px] text-muted-foreground hover:text-foreground px-1.5 py-0.5 rounded hover:bg-muted transition-colors"
                    title="双击切换标签"
                  >
                    切换
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteTarget(seg);
                    }}
                    className="text-muted-foreground/40 hover:text-destructive p-0.5 rounded hover:bg-destructive/10 transition-colors"
                    title="删除"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Delete confirmation dialog */}
      <Dialog open={deleteTarget !== null} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除片段</DialogTitle>
            <DialogDescription>
              确定要删除标注片段 [{deleteTarget?.start_frame}–{deleteTarget?.end_frame}] 吗？此操作不可撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              取消
            </Button>
            <Button variant="destructive" onClick={handleDelete}>
              删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
