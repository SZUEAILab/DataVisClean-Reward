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
                <Card className="h-full hover:shadow-lg hover:border-primary/20 transition-all cursor-pointer group">
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between">
                      <CardTitle className="text-lg flex items-center gap-2">
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50">
                          <FolderOpen className="h-4 w-4 text-blue-500" />
                        </div>
                        {ds.name}
                      </CardTitle>
                      <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                        progress > 80 ? "bg-emerald-100 text-emerald-700" :
                        progress > 30 ? "bg-amber-100 text-amber-700" :
                        "bg-muted text-muted-foreground"
                      }`}>
                        {progress}%
                      </span>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {/* Stats row */}
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-md bg-muted/50 py-2">
                        <p className="text-lg font-semibold tabular-nums">{ds.episode_count}</p>
                        <p className="text-[10px] text-muted-foreground">Episodes</p>
                      </div>
                      <div className="rounded-md bg-muted/50 py-2">
                        <p className="text-lg font-semibold tabular-nums">{ds.total_frames}</p>
                        <p className="text-[10px] text-muted-foreground">总帧</p>
                      </div>
                      <div className="rounded-md bg-muted/50 py-2">
                        <p className="text-lg font-semibold tabular-nums">{ds.annotated_count}</p>
                        <p className="text-[10px] text-muted-foreground">已标注</p>
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-muted-foreground">
                        <span>标注进度</span>
                        <span>{ds.annotated_count}/{ds.total_frames}</span>
                      </div>
                      <Progress value={progress} className="h-1.5 [&_[data-slot=progress-indicator]]:!bg-green-500" />
                    </div>

                    {/* Cameras */}
                    <div className="flex flex-wrap gap-1.5">
                      {ds.cameras.map((cam) => {
                        const c = ds.crop_configs?.[cam];
                        const cropped = c && c.length === 4 && c[2] < c[3];
                        return (
                          <span key={cam} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] ${
                            cropped ? "bg-lime-100 text-lime-700" : "bg-muted text-muted-foreground"
                          }`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${cropped ? "bg-lime-400" : "bg-muted-foreground/30"}`} />
                            {cam}
                          </span>
                        );
                      })}
                    </div>

                    {/* Actions */}
                    <div className="flex gap-2 pt-1 border-t">
                      <Button variant="ghost" size="sm" className="flex-1 h-7 text-xs opacity-0 group-hover:opacity-100 transition-opacity">
                        进入标注 →
                      </Button>
                      <Button
                        variant="outline" size="sm" className="h-7 text-xs"
                        onClick={(e) => {
                          e.preventDefault();
                          setExportDataset(ds.name);
                        }}
                      >
                        <Download className="h-3 w-3 mr-1" />导出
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
