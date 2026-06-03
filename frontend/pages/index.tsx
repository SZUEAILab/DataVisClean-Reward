import { useEffect, useState } from "react";
import Link from "next/link";
import { listDatasets } from "@/lib/api";
import type { DatasetInfo } from "@/lib/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/StatCard";
import { EmptyState } from "@/components/EmptyState";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { ExportDialog } from "@/components/ExportDialog";
import { FolderOpen, Camera, Tag, Download } from "lucide-react";

export default function Home() {
  const [datasets, setDatasets] = useState<DatasetInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportDataset, setExportDataset] = useState<string | null>(null);

  useEffect(() => {
    listDatasets()
      .then(setDatasets)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Card className="max-w-md border-destructive/50">
          <CardHeader>
            <CardTitle className="text-destructive">加载失败</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">{error}</p>
            <p className="text-muted-foreground text-sm mt-2">
              请确保后端服务已启动
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (loading) {
    return <LoadingSpinner fullScreen />;
  }

  const totalEpisodes = datasets.reduce((s, d) => s + d.episode_count, 0);
  const totalAnnotated = datasets.reduce((s, d) => s + d.annotated_count, 0);
  const totalFrames = datasets.reduce((s, d) => s + d.total_frames, 0);

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      <h1 className="text-2xl font-bold tracking-tight mb-6">数据标注管理</h1>

      {/* Stats */}
      <div className="grid gap-4 md:grid-cols-3 mb-6">
        <StatCard icon={FolderOpen} label="Dataset 总数" value={datasets.length} iconColor="text-blue-500" iconBg="bg-blue-50" />
        <StatCard icon={Camera} label="Episode 总数" value={totalEpisodes} iconColor="text-green-500" iconBg="bg-green-50" />
        <StatCard icon={Tag} label="已标注帧数" value={`${totalAnnotated} / ${totalFrames}`} iconColor="text-purple-500" iconBg="bg-purple-50" />
      </div>

      {datasets.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title="没有找到任何 Dataset"
          description="请确认 DATA_ROOT 路径下有包含 episode 的 dataset 文件夹"
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {datasets.map((ds) => {
            const progress =
              ds.total_frames > 0
                ? Math.round((ds.annotated_count / ds.total_frames) * 100)
                : 0;
            return (
              <Link key={ds.name} href={`/${encodeURIComponent(ds.name)}`}>
                <Card className="h-full hover:shadow-md hover:border-primary/30 transition-all cursor-pointer">
                  <CardHeader>
                    <CardTitle className="text-lg flex items-center gap-2">
                      <FolderOpen className="h-5 w-5 text-blue-500" />
                      {ds.name}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="text-sm text-muted-foreground space-y-1">
                      <p>{ds.episode_count} 个 episode</p>
                      <p>相机: {ds.cameras.join(", ") || "—"}</p>
                      <p>已标注: {ds.annotated_count} / {ds.total_frames} 帧</p>
                    </div>
                    <div className="space-y-1">
                      <Progress value={progress} className={progress > 0 ? "[&_[data-slot=progress-indicator]]:!bg-green-500" : ""} />
                      <p className="text-xs text-muted-foreground text-right">{progress}%</p>
                    </div>
                    <div className="mt-3 pt-3 border-t flex justify-end">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={(e) => {
                          e.preventDefault();
                          setExportDataset(ds.name);
                        }}
                      >
                        <Download className="h-3.5 w-3.5 mr-1" /> 导出
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}

      <ExportDialog
        dataset={exportDataset || ""}
        open={exportDataset !== null}
        onOpenChange={(o) => { if (!o) setExportDataset(null); }}
      />
    </div>
  );
}
