"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Chart, registerables } from "chart.js";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { getForceData, type ForceData } from "@/lib/api";
import { Waves, ZoomIn } from "lucide-react";

Chart.register(...registerables);

// ── Palette (validated) ──────────────────────────────────────────────
const FORCE_COLORS_LIGHT = ["#2a78d6", "#1baf7a", "#e34948"];
const TORQUE_COLORS_LIGHT = ["#4a3aa7", "#eda100", "#008300"];
const FORCE_COLORS_DARK  = ["#3987e5", "#199e70", "#e66767"];
const TORQUE_COLORS_DARK  = ["#9085e9", "#c98500", "#008300"];

const CHROME_LIGHT = {
  surface: "#fcfcfb", gridline: "#e1e0d9", baseline: "#c3c2b7",
  textPrimary: "#0b0b0b", textSecondary: "#52514e",
  playhead: "#e34948", snapPlayhead: "#eab308",
  windowFill: "rgba(227,73,72,0.06)", windowStroke: "rgba(227,73,72,0.25)",
};
const CHROME_DARK = {
  surface: "#1a1a19", gridline: "#2c2c2a", baseline: "#383835",
  textPrimary: "#ffffff", textSecondary: "#c3c2b7",
  playhead: "#e66767", snapPlayhead: "#facc15",
  windowFill: "rgba(230,103,103,0.08)", windowStroke: "rgba(230,103,103,0.30)",
};

const FORCE_KEYS = ["Fx", "Fy", "Fz"];
const TORQUE_KEYS = ["Tx", "Ty", "Tz"];
const WINDOW_SIZES = [25, 50, 100, 200, 500]; // 滚轮循环
const SNAP_THRESHOLD = 3; // 吸附阈值（帧）

interface ForcePanelProps {
  dataset: string; episode: string;
  currentFrame: number; totalFrames: number;
  snapped?: boolean;
  visible?: boolean;
}

export default function ForcePanel({
  dataset, episode, currentFrame, totalFrames,
  snapped = false,
  visible = true,
}: ForcePanelProps) {
  const [forceData, setForceData] = useState<ForceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // UI state
  const [windowHalf, setWindowHalf] = useState(50);      // 滑窗半径
  const [yAutoFit, setYAutoFit] = useState(true);        // Y轴自适应/锁定

  // Refs for plugins to read latest values without triggering rebuild
  const frameRef = useRef(currentFrame);
  frameRef.current = currentFrame;
  const totalRef = useRef(totalFrames);
  totalRef.current = totalFrames;
  const windowHalfRef = useRef(windowHalf);
  windowHalfRef.current = windowHalf;
  const snappedRef = useRef(snapped);
  snappedRef.current = snapped;
  // Canvas refs
  const forceCvs = useRef<HTMLCanvasElement>(null);
  const torqueCvs = useRef<HTMLCanvasElement>(null);
  const forceLocalCvs = useRef<HTMLCanvasElement>(null);
  const torqueLocalCvs = useRef<HTMLCanvasElement>(null);

  // Chart instances
  const charts = useRef<{ force?: Chart; torque?: Chart; forceL?: Chart; torqueL?: Chart }>({});

  const isDark = typeof window !== "undefined"
    ? window.matchMedia("(prefers-color-scheme: dark)").matches : false;

  // ── Fetch ──────────────────────────────────────────────────────────

  useEffect(() => {
    if (!dataset || !episode) return;
    setLoading(true); setError(null);
    getForceData(dataset, episode)
      .then(setForceData)
      .catch((e) => {
        if (!e.message?.includes("404")) setError(e.message);
        setForceData(null);
      })
      .finally(() => setLoading(false));
  }, [dataset, episode]);

  // ── Build charts once when data arrives ────────────────────────────

  useEffect(() => {
    if (!forceData || !visible) return;
    const src = forceData.zero_force;
    const labels = forceData.frames as unknown as string[];
    const chrome = isDark ? CHROME_DARK : CHROME_LIGHT;
    const fColors = isDark ? FORCE_COLORS_DARK : FORCE_COLORS_LIGHT;
    const tColors = isDark ? TORQUE_COLORS_DARK : TORQUE_COLORS_LIGHT;

    const makeDS = (keys: string[], colors: string[]) =>
      keys.map((k, i) => ({
        label: k, data: src[k] || [],
        borderColor: colors[i], backgroundColor: colors[i] + "20",
        borderWidth: 2, pointRadius: 0, pointHoverRadius: 4,
        pointHoverBackgroundColor: colors[i], tension: 0, fill: false,
      }));

    const baseOpts = (yLabel: string): any => ({
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: "index" as const, intersect: false },
      plugins: {
        legend: {
          display: true, position: "top" as const, align: "end" as const,
          labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 10,
                     font: { size: 10 }, color: chrome.textSecondary },
        },
        tooltip: { enabled: false },
      },
      scales: {
        x: {
          type: "linear" as const, min: 0, max: totalFrames - 1,
          grid: { color: chrome.gridline },
          ticks: { color: chrome.textSecondary, font: { size: 9 }, maxTicksLimit: 8,
                   callback: (v: any) => Math.round(Number(v)) },
        },
        y: {
          title: { display: true, text: yLabel, color: chrome.textSecondary, font: { size: 10 } },
          grid: { color: chrome.gridline },
          ticks: { color: chrome.textSecondary, font: { size: 9 }, maxTicksLimit: 5 },
        },
      },
    });

    const localOpts = (yLabel: string): any => ({
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: "index" as const, intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          enabled: true,
          backgroundColor: isDark ? "#2c2c2a" : "#ffffff",
          titleColor: chrome.textPrimary, bodyColor: chrome.textSecondary,
          borderColor: isDark ? "#383835" : "#e1e0d9",
          borderWidth: 1, padding: 6, cornerRadius: 4,
          titleFont: { size: 10, weight: "bold" }, bodyFont: { size: 10 },
          callbacks: {
            title: (items: any) => `Frame ${items[0].label}`,
            label: (item: any) => ` ${item.dataset.label}: ${(item.raw as number).toFixed(2)}`,
          },
        },
      },
      scales: {
        x: {
          type: "linear" as const,
          min: Math.max(0, currentFrame - windowHalf),
          max: Math.min(totalFrames - 1, currentFrame + windowHalf),
          grid: { color: chrome.gridline },
          ticks: { color: chrome.textSecondary, font: { size: 9 }, maxTicksLimit: 6,
                   callback: (v: any) => Math.round(Number(v)) },
        },
        y: {
          title: { display: true, text: yLabel, color: chrome.textSecondary, font: { size: 10 } },
          grid: { color: chrome.gridline },
          ticks: { color: chrome.textSecondary, font: { size: 9 }, maxTicksLimit: 5 },
        },
      },
    });

    // Destroy previous
    Object.values(charts.current).forEach(c => c?.destroy());
    charts.current = {};

    if (forceCvs.current) {
      charts.current.force = new Chart(forceCvs.current, {
        type: "line", data: { labels, datasets: makeDS(FORCE_KEYS, fColors) },
        options: baseOpts("Force (N)"),
        plugins: [playheadPlugin(frameRef, snappedRef, chrome, false),
                   windowHighlightPlugin(frameRef, windowHalfRef, totalRef, chrome)],
      });
    }
    if (torqueCvs.current) {
      charts.current.torque = new Chart(torqueCvs.current, {
        type: "line", data: { labels, datasets: makeDS(TORQUE_KEYS, tColors) },
        options: baseOpts("Torque (Nm)"),
        plugins: [playheadPlugin(frameRef, snappedRef, chrome, false),
                   windowHighlightPlugin(frameRef, windowHalfRef, totalRef, chrome)],
      });
    }

    if (forceLocalCvs.current) {
      charts.current.forceL = new Chart(forceLocalCvs.current, {
        type: "line", data: { labels, datasets: makeDS(FORCE_KEYS, fColors) },
        options: localOpts("Force (N)"),
        plugins: [playheadPlugin(frameRef, snappedRef, chrome, true)],
      });
    }
    if (torqueLocalCvs.current) {
      charts.current.torqueL = new Chart(torqueLocalCvs.current, {
        type: "line", data: { labels, datasets: makeDS(TORQUE_KEYS, tColors) },
        options: localOpts("Torque (Nm)"),
        plugins: [playheadPlugin(frameRef, snappedRef, chrome, true)],
      });
    }
  }, [forceData, visible]);

  // ── Update charts on seek / zoom / Y-toggle ─────────────────────

  const updateCharts = useCallback(() => {
    const { force, torque, forceL, torqueL } = charts.current;
    if (!force && !torque && !forceL && !torqueL) return;

    const half = windowHalf;
    const xMin = Math.max(0, currentFrame - half);
    const xMax = Math.min(totalFrames - 1, currentFrame + half);

    // Update local window X range
    for (const c of [forceL, torqueL]) {
      if (!c) continue;
      const xScale = c.options.scales?.x;
      if (xScale) { xScale.min = xMin; xScale.max = xMax; }
      // Y auto-fit: recompute from visible data
      if (yAutoFit) {
        const yScale = c.options.scales?.y;
        if (yScale) {
          let yMin = Infinity, yMax = -Infinity;
          for (const ds of c.data.datasets) {
            const d = ds.data as number[];
            for (let i = xMin; i <= xMax && i < d.length; i++) {
              if (d[i] < yMin) yMin = d[i];
              if (d[i] > yMax) yMax = d[i];
            }
          }
          if (yMin !== Infinity) {
            const pad = Math.max((yMax - yMin) * 0.1, 0.1);
            yScale.min = yMin - pad;
            yScale.max = yMax + pad;
          }
        }
      }
      c.update("none");
    }
    force?.update("none");
    torque?.update("none");
  }, [currentFrame, windowHalf, yAutoFit, totalFrames]);

  useEffect(() => { updateCharts(); }, [updateCharts]);

  // ── Cleanup ────────────────────────────────────────────────────────

  useEffect(() => {
    return () => {
      Object.values(charts.current).forEach(c => c?.destroy());
      charts.current = {};
    };
  }, []);

  // ── Wheel: zoom sliding window ────────────────────────────────────

  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const idx = WINDOW_SIZES.indexOf(windowHalf);
    const next = e.deltaY > 0
      ? Math.min(idx + 1, WINDOW_SIZES.length - 1)
      : Math.max(idx - 1, 0);
    if (WINDOW_SIZES[next] !== windowHalf) {
      setWindowHalf(WINDOW_SIZES[next]);
    }
  }, [windowHalf]);

  // ── Loading / empty / error ────────────────────────────────────────

  if (loading) {
    return <Card className="w-full"><CardContent className="p-4">
      <div className="flex items-center gap-2 text-sm text-muted-foreground"><Waves className="h-4 w-4 animate-pulse" />加载力数据…</div>
    </CardContent></Card>;
  }
  if (!forceData && !error) return null;
  if (error) {
    return <Card className="w-full border-amber-500/30"><CardContent className="p-4">
      <div className="flex items-center gap-2 text-sm text-amber-600 dark:text-amber-400"><Waves className="h-4 w-4" />力数据不可用</div>
    </CardContent></Card>;
  }

  const winStart = Math.max(0, currentFrame - windowHalf);
  const winEnd = Math.min(totalFrames - 1, currentFrame + windowHalf);
  const chrome = isDark ? CHROME_DARK : CHROME_LIGHT;

  return (
    <Card className="w-full flex-shrink-0 overflow-hidden">
      <CardContent className="p-3">
        {/* Header */}
        <div className="flex items-center gap-2 mb-2">
          <Badge variant="outline" className="font-mono text-[11px] gap-1">
            <Waves className="h-3 w-3" />末端六维力 (标定去重力)
          </Badge>
          <span className="text-[11px] text-muted-foreground hidden sm:inline">已标定，去除末端夹爪重力</span>
          <span className="ml-auto text-[10px] text-muted-foreground/50 tabular-nums">Frame {currentFrame}</span>
        </div>

        {/* Full-range charts */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mb-2">
          <div className="rounded-md border p-1">
            <div className="text-[10px] text-muted-foreground/50 px-1">完整力波形</div>
            <div className="relative w-full h-[140px]"><canvas ref={forceCvs} /></div>
          </div>
          <div className="rounded-md border p-1">
            <div className="text-[10px] text-muted-foreground/50 px-1">完整力矩波形</div>
            <div className="relative w-full h-[140px]"><canvas ref={torqueCvs} /></div>
          </div>
        </div>

        {/* Local-window charts */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <div className="rounded-md border border-rose-200 dark:border-rose-800 bg-rose-50/30 dark:bg-rose-950/20 p-1"
               onWheel={handleWheel}>
            <div className="flex items-center gap-1 px-1 mb-0.5">
              <ZoomIn className="h-3 w-3 text-rose-500" />
              <span className="text-[10px] text-rose-600 dark:text-rose-400 font-medium">力 局部滑窗</span>
              <span className="text-[10px] text-muted-foreground tabular-nums ml-1">[{winStart} – {winEnd}]</span>
              <span className="text-[10px] text-muted-foreground/50 ml-1">±{windowHalf}</span>
              {/* Y-axis toggle */}
              <button
                className="ml-auto text-[10px] text-rose-500 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                title={yAutoFit ? "Y轴自适应（点击锁定）" : "Y轴已锁定（点击自适应）"}
                onClick={(e) => { e.stopPropagation(); setYAutoFit(!yAutoFit); }}
              >
                {yAutoFit ? "Auto" : "Lock"}
              </button>
            </div>
            <div className="relative w-full h-[120px]"><canvas ref={forceLocalCvs} /></div>
          </div>
          <div className="rounded-md border border-rose-200 dark:border-rose-800 bg-rose-50/30 dark:bg-rose-950/20 p-1"
               onWheel={handleWheel}>
            <div className="flex items-center gap-1 px-1 mb-0.5">
              <ZoomIn className="h-3 w-3 text-rose-500" />
              <span className="text-[10px] text-rose-600 dark:text-rose-400 font-medium">力矩 局部滑窗</span>
              <span className="text-[10px] text-muted-foreground tabular-nums ml-1">[{winStart} – {winEnd}]</span>
              <span className="text-[10px] text-muted-foreground/50 ml-1">±{windowHalf}</span>
              <button
                className="ml-auto text-[10px] text-rose-500 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                title={yAutoFit ? "Y轴自适应（点击锁定）" : "Y轴已锁定（点击自适应）"}
                onClick={(e) => { e.stopPropagation(); setYAutoFit(!yAutoFit); }}
              >
                {yAutoFit ? "Auto" : "Lock"}
              </button>
            </div>
            <div className="relative w-full h-[120px]"><canvas ref={torqueLocalCvs} /></div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap gap-2 mt-2 text-[10px] text-muted-foreground/60">
          <span>Fx,Fy,Fz: 力 (N)</span><span>·</span><span>Tx,Ty,Tz: 力矩 (Nm)</span>
          {snapped && <span className="text-yellow-500">· 已吸附标注边界</span>}
          <span>·</span><span>滑窗 ±{windowHalf} 帧（滚轮缩放）</span>
          <span>·</span>
          <span className="flex items-center gap-1">
            <span className="inline-block w-3 h-px" style={{ background: `repeating-linear-gradient(to right, ${chrome.playhead} 0, ${chrome.playhead} 2px, transparent 2px, transparent 4px)` }} />当前帧
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

// ═══════════════════════════════════════════════════════════════════════
//  Chart.js plugins
// ═══════════════════════════════════════════════════════════════════════

function playheadPlugin(
  frameRef: React.MutableRefObject<number>,
  snappedRef: React.MutableRefObject<boolean>,
  chrome: typeof CHROME_LIGHT,
  fixed: boolean,
) {
  return {
    id: "playhead",
    afterDraw(chart: Chart) {
      const xS = chart.scales.x, yS = chart.scales.y;
      if (!xS || !yS) return;
      const frame = frameRef.current;
      const x = xS.getPixelForValue(frame);
      if (x < xS.left || x > xS.right) return;
      const isSnap = snappedRef.current;
      const c = chart.ctx;
      c.save();
      c.setLineDash(fixed ? [2, 2] : [4, 3]);
      c.strokeStyle = isSnap ? chrome.snapPlayhead : chrome.playhead;
      c.lineWidth = isSnap ? 2.5 : (fixed ? 2 : 1.5);
      c.globalAlpha = isSnap ? 0.95 : (fixed ? 0.8 : 0.6);
      c.beginPath(); c.moveTo(x, yS.top); c.lineTo(x, yS.bottom); c.stroke();
      // Snap indicator: yellow triangle at top
      if (isSnap) {
        c.fillStyle = chrome.snapPlayhead;
        c.beginPath();
        c.moveTo(x, yS.top);
        c.lineTo(x - 5, yS.top + 10);
        c.lineTo(x + 5, yS.top + 10);
        c.closePath();
        c.fill();
      }
      c.restore();
    },
  };
}

function windowHighlightPlugin(
  frameRef: React.MutableRefObject<number>,
  halfRef: React.MutableRefObject<number>,
  totalRef: React.MutableRefObject<number>,
  chrome: typeof CHROME_LIGHT,
) {
  return {
    id: "windowHighlight",
    afterDraw(chart: Chart) {
      const xS = chart.scales.x, yS = chart.scales.y;
      if (!xS || !yS) return;
      const frame = frameRef.current;
      const half = halfRef.current;
      const total = totalRef.current;
      const s = Math.max(0, frame - half);
      const e = Math.min(total - 1, frame + half);
      const x1 = xS.getPixelForValue(s), x2 = xS.getPixelForValue(e);
      const c = chart.ctx;
      c.save();
      c.fillStyle = chrome.windowFill;
      c.fillRect(x1, yS.top, x2 - x1, yS.bottom - yS.top);
      c.strokeStyle = chrome.windowStroke;
      c.lineWidth = 1; c.setLineDash([3, 3]);
      c.strokeRect(x1, yS.top, x2 - x1, yS.bottom - yS.top);
      c.restore();
    },
  };
}

