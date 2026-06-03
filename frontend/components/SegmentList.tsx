import { useState } from "react";
import type { AnnotationSegment } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface SegmentListProps {
  segments: AnnotationSegment[];
  onJumpTo: (frame: number) => void;
  onEditLabel: (id: number, newLabel: number) => void;
  onDelete: (id: number) => void;
}

export default function SegmentList({
  segments,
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
      <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
        <p className="text-lg font-medium">暂无标注片段</p>
        <p className="text-sm mt-1">在时间轴上拖动框选来创建</p>
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {segments.map((seg) => (
          <Badge
            key={seg.id}
            variant={seg.label === 1 ? "default" : "destructive"}
            className="cursor-pointer px-3 py-1.5 text-sm hover:opacity-80 transition-opacity"
            onClick={() => onJumpTo(seg.start_frame)}
            onDoubleClick={() => onEditLabel(seg.id, seg.label === 1 ? 0 : 1)}
            onContextMenu={(e) => {
              e.preventDefault();
              setDeleteTarget(seg);
            }}
            title={`[${seg.start_frame}-${seg.end_frame}] — 点击跳转 | 双击切换 | 右键删除`}
          >
            <span className="mr-1">{seg.label === 1 ? "✅" : "❌"}</span>
            [{seg.start_frame}-{seg.end_frame}]
          </Badge>
        ))}
      </div>

      {/* Delete confirmation dialog */}
      <Dialog open={deleteTarget !== null} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除片段</DialogTitle>
            <DialogDescription>
              确定要删除标注片段 [{deleteTarget?.start_frame}-{deleteTarget?.end_frame}] 吗？此操作不可撤销。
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
