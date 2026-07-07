import { useRouter } from "next/router";
import Link from "next/link";
import { useEffect, useState } from "react";
import { listEpisodes } from "@/lib/api";
import type { EpisodeInfo } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { StatCard } from "@/components/StatCard";
import { EmptyState } from "@/components/EmptyState";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { ExportDialog } from "@/components/ExportDialog";
import { ArrowLeft, Camera, Tag, CheckCircle, Download } from "lucide-react";
import { DatasetConfigDialog } from "@/components/DatasetConfigDialog";

export default function DatasetPage() {
  const router = useRouter();
  const { dataset } = router.query as { dataset: string };
  const [episodes, setEpisodes] = useState<EpisodeInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showExport, setShowExport] = useState(false);

  useEffect(() => {
    if (!dataset) return;
    listEpisodes(dataset)
      .then(setEpisodes)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [dataset]);

  if (loading) {
    return <LoadingSpinner fullScreen />;
  }

  if (error) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8">
        <Link href="/" className="inline-block mb-4">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="w-4 h-4 mr-1" /> 返回 Dataset 列表
          </Button>
        </Link>
        <Card className="border-destructive/50">
          <CardContent className="p-6">
            <h2 className="font-semibold text-lg text-destructive">加载失败</h2>
            <p className="text-muted-foreground mt-1">{error}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const totalFrames = episodes.reduce((s, e) => s + e.frame_count, 0);
  const totalAnnotated = episodes.reduce((s, e) => s + e.annotated_count, 0);
  const completeCount = episodes.filter((e) => e.annotated_count > 0).length;

  return (
    <div className="max-w-5xl mx-auto px-4 py-8">
      <Link href="/" className="inline-block mb-4">
        <Button variant="ghost" size="sm">
          <ArrowLeft className="w-4 h-4 mr-1" /> 返回 Dataset 列表
        </Button>
      </Link>

      <div className="flex items-center gap-3 mb-1">
        <h1 className="text-2xl font-bold tracking-tight">{dataset}</h1>
        <DatasetConfigDialog dataset={dataset} cameras={episodes[0]?.cameras || []} />
        <Button variant="outline" size="sm" onClick={() => setShowExport(true)}>
          <Download className="h-3.5 w-3.5 mr-1" /> 导出
        </Button>
      </div>
      <p className="text-muted-foreground mb-6">
        {episodes.length} 个 episode · 相机: {episodes[0]?.cameras.map((cam) => {
          const c = episodes[0]?.crop_configs?.[cam];
          const cropped = c && c.length === 4 && c[2] < c[3];
          return `${cropped ? "🟢" : "⚪"}${cam}`;
        }).join("  ") || "—"}
      </p>

      {/* Stats */}
      <div className="grid gap-4 md:grid-cols-3 mb-6">
        <StatCard icon={Camera} label="Episode 总数" value={episodes.length} iconColor="text-blue-500" iconBg="bg-blue-50" />
        <StatCard icon={Tag} label="总帧数" value={totalFrames} iconColor="text-green-500" iconBg="bg-green-50" />
        <StatCard icon={CheckCircle} label="已标注帧" value={`${totalAnnotated} / ${totalFrames}`} iconColor="text-purple-500" iconBg="bg-purple-50" />
      </div>

      {episodes.length === 0 ? (
        <EmptyState
          icon={Camera}
          title="该 dataset 下没有 episode"
          description="请确认数据目录下有包含图片的 episode 文件夹"
        />
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Episode</TableHead>
                <TableHead>总帧数</TableHead>
                <TableHead>已标注</TableHead>
                <TableHead className="w-[180px]">进度</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {episodes.map((ep) => {
                const progress =
                  ep.frame_count > 0
                    ? Math.round((ep.annotated_count / ep.frame_count) * 100)
                    : 0;
                return (
                  <TableRow key={ep.name}>
                    <TableCell>
                      <Link
                        href={`/${encodeURIComponent(dataset)}/${encodeURIComponent(ep.name)}`}
                        className="text-primary hover:underline font-medium"
                      >
                        {ep.name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{ep.frame_count}</TableCell>
                    <TableCell className="text-muted-foreground">{ep.annotated_count}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Progress value={progress} className="w-24 [&_[data-slot=progress-indicator]]:!bg-green-500" />
                        <span className="text-xs text-muted-foreground w-8">{progress}%</span>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <ExportDialog dataset={dataset} open={showExport} onOpenChange={setShowExport} />
    </div>
  );
}
