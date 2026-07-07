// crop: [y1, y2, x1, x2] or null
export type CropInfo = number[];

export interface DatasetInfo {
  name: string;
  episode_count: number;
  annotated_count: number;
  total_frames: number;
  cameras: string[];
  crop_configs: Record<string, CropInfo>;
}

export type EpisodeInfo = {
  name: string;
  dataset: string;
  frame_count: number;
  cameras: string[];
  camera_mapping: Record<string, string>;
  annotated_count: number;
  crop_configs: Record<string, number[]>;
  // 新增六维力
  force_6d?: Record<number, number[]>;
};

export interface AnnotationSegment {
  id: number;
  dataset: string;
  episode: string;
  start_frame: number;
  end_frame: number;
  label: number; // 1 = success, 0 = failure
  created_at: string;
  updated_at: string;
}

export interface AnnotationCreate {
  dataset: string;
  episode: string;
  start_frame: number;
  end_frame: number;
  label: number;
}

export interface ExportInfo {
  dataset: string;
  success_count: number;
  failure_count: number;
  episode_count: number;
  annotated_episodes: string[];
}

export interface ExportResult {
  success: boolean;
  success_path: string;
  failure_path: string;
  success_count: number;
  failure_count: number;
}
