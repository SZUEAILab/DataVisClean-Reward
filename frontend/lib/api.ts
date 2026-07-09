import type {
  DatasetInfo,
  EpisodeInfo,
  AnnotationSegment,
  AnnotationCreate,
  ExportInfo,
  ExportResult,
} from "./types";

const BASE = ""; // proxied by Next.js rewrites

async function fetchJSON<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${url}`, init);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API error ${res.status}: ${text}`);
  }
  return res.json();
}

export async function listDatasets(): Promise<DatasetInfo[]> {
  return fetchJSON("/api/datasets");
}

export async function listEpisodes(dataset: string): Promise<EpisodeInfo[]> {
  return fetchJSON(`/api/datasets/${encodeURIComponent(dataset)}/episodes`);
}

export async function getEpisodeInfo(
  dataset: string,
  episode: string
): Promise<EpisodeInfo> {
  return fetchJSON(
    `/api/datasets/${encodeURIComponent(dataset)}/episodes/${encodeURIComponent(episode)}/info`
  );
}

export function getFrameUrl(
  dataset: string,
  episode: string,
  camera: string,
  frame: number
): string {
  return `/api/datasets/${encodeURIComponent(dataset)}/episodes/${encodeURIComponent(episode)}/frames/${encodeURIComponent(camera)}/${frame}.jpg`;
}

export async function getAnnotations(
  dataset: string,
  episode: string
): Promise<AnnotationSegment[]> {
  return fetchJSON(
    `/api/datasets/${encodeURIComponent(dataset)}/episodes/${encodeURIComponent(episode)}/annotations`
  );
}

export async function createAnnotation(
  dataset: string,
  episode: string,
  data: AnnotationCreate
): Promise<AnnotationSegment> {
  return fetchJSON(
    `/api/datasets/${encodeURIComponent(dataset)}/episodes/${encodeURIComponent(episode)}/annotations`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }
  );
}

export async function updateAnnotation(
  id: number,
  data: Partial<Pick<AnnotationCreate, "start_frame" | "end_frame" | "label">>
): Promise<AnnotationSegment> {
  return fetchJSON(`/api/annotations/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export async function deleteAnnotation(id: number): Promise<void> {
  await fetchJSON(`/api/annotations/${id}`, { method: "DELETE" });
}

export async function getExportInfo(dataset: string): Promise<ExportInfo> {
  return fetchJSON(
    `/api/datasets/${encodeURIComponent(dataset)}/export/info`
  );
}

export async function exportDataset(dataset: string): Promise<ExportResult> {
  return fetchJSON(`/api/datasets/${encodeURIComponent(dataset)}/export`, {
    method: "POST",
  });
}

// ── Force/torque data ─────────────────────────────────────────────────

export interface ForceData {
  frames: number[];
  raw_force: Record<string, number[]>;
  zero_force: Record<string, number[]>;
  axis_names: string[];
}

export async function getForceData(
  dataset: string,
  episode: string
): Promise<ForceData> {
  return fetchJSON(
    `/api/datasets/${encodeURIComponent(dataset)}/episodes/${encodeURIComponent(episode)}/force`
  );
}
