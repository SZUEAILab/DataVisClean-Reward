# Classifier Data Selector

用于从 `insert_usb_v4_1` 等多相机 dataset 中挑选和标注片段，生成 `serl_2_realman` 多画面二值分类器训练数据。

## 架构

```
classifier-data-selector/
├── package.json             # monorepo 根配置
├── .editorconfig            # 编辑器统一
├── .prettierrc              # 代码格式化
├── backend/                 # Python (uv 管理)
│   ├── pyproject.toml
│   ├── main.py              # FastAPI 入口
│   ├── models.py            # Pydantic 模型
│   ├── database.py          # SQLite 操作
│   └── routers/
│       ├── datasets.py      # 数据集/Episode 扫描 + 图片 API + MJPEG 流
│       ├── annotations.py   # 标注 CRUD API
│       └── export.py        # 导出 pickle API
├── frontend/                # Next.js 16 (npm 管理)
│   ├── pages/
│   │   ├── index.tsx                  # Dataset 列表
│   │   ├── [dataset]/index.tsx        # Episode 列表
│   │   └── [dataset]/[episode].tsx    # 标注工作台
│   ├── components/
│   │   ├── DualCamera.tsx       # 双画面同步显示
│   │   ├── Timeline.tsx         # 时间轴 + 片段框选 + 边界拖拽
│   │   ├── SegmentList.tsx      # 已标注片段管理
│   │   ├── ExportDialog.tsx     # 导出对话框
│   │   ├── EmptyState.tsx       # 空状态占位
│   │   ├── LoadingSpinner.tsx   # 加载动画
│   │   ├── StatCard.tsx         # 统计卡片
│   │   └── ui/                  # shadcn/ui 组件
│   ├── lib/
│   │   ├── api.ts               # API 客户端
│   │   ├── types.ts             # TypeScript 类型
│   │   └── utils.ts             # cn() 工具
│   └── styles/
│       └── globals.css          # Tailwind v4 + shadcn CSS 变量
└── .gitignore
```

- **后端**: FastAPI (Python) — 图片服务 + 标注 CRUD + pickle 导出
- **前端**: Next.js 16 (TypeScript + Tailwind CSS v4 + shadcn/ui) — 双画面标注工作台
- **存储**: SQLite (`annotations.db`)

## 数据层级

```
<DATA_ROOT>/                    ← 环境变量指定
└── insert_usb_v4_1/            ← dataset
    ├── 20260514_220926/        ← episode (~948 帧 × 2 相机)
    │   ├── RealSense_head_rgb_*.jpg   → side1_classifier
    │   └── RealSense_wrist_rgb_*.jpg  → wrist1_classifier
    └── ...
```

## 快速开始

### 安装

```bash
# 根目录
npm install              # 安装 concurrently

# 子项目
npm run setup            # uv sync + npm install
# 或手动:
# cd backend && uv sync
# cd frontend && npm install
```

### 开发

```bash
# 同时启动前后端
npm run dev

# 或分别启动:
npm run dev:backend     # → localhost:9055
npm run dev:frontend    # → localhost:3000
```

配置 `DATA_ROOT` 环境变量：
```bash
DATA_ROOT=/home/ym/code/chainpray/datasets npm run dev:backend
```

### 其他命令

```bash
npm run check     # TypeScript 类型检查
npm run lint      # ESLint
npm run build     # 前端构建
npm run clean     # 清理构建产物和依赖
```

## 使用

1. 打开 `http://localhost:3000`
2. 点击 dataset → episode → 进入标注工作台
3. 时间轴上拖动框选帧范围 → 标记成功/失败
4. 支持编辑：Ctrl+Z 撤销、拖拽边界、右键拆分、Ctrl+点击多选

### 键盘快捷键

| 快捷键 | 功能 |
|--------|------|
| `← →` | 逐帧移动 |
| `Space` | 播放/暂停 |
| `S` / `F` | 标记成功/失败 |
| `Del` | 删除片段 |
| `Ctrl+Z` | 撤销 |
| `Shift+← →` | 微调边界 |
| `Ctrl+点击` | 多选片段 |

## API 一览

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/datasets` | 列出所有 dataset |
| GET | `/api/datasets/{name}/episodes` | 列出 episodes |
| GET | `/api/datasets/{name}/episodes/{ep}/info` | episode 详情 |
| GET | `/api/datasets/{name}/episodes/{ep}/frames/{camera}/{frame}.jpg` | 单帧图片 |
| GET | `/api/datasets/{name}/episodes/{ep}/annotations` | 获取标注 |
| POST | `/api/datasets/{name}/episodes/{ep}/annotations` | 创建标注 |
| PUT | `/api/annotations/{id}` | 更新标注 |
| DELETE | `/api/annotations/{id}` | 删除标注 |
| GET | `/api/datasets/{name}/export/info` | 导出统计 |
| POST | `/api/datasets/{name}/export` | 导出 pickle |
| GET | `/api/datasets/{name}/export/download/{filename}` | 下载导出文件 |

## 导出格式

与 `train_reward_classifier.py` 兼容：

```python
{
    "observations": {
        "side1_classifier": np.ndarray,   # (H, W, 3) uint8
        "wrist1_classifier": np.ndarray,  # (H, W, 3) uint8
        "state": { ... }                  # placeholder zeros
    },
    "actions": np.zeros(7),
    "labels": 1,                          # 1=success, 0=failure
}
```

## 相机映射

| 原始名称 | 分类器名称 |
|----------|-----------|
| `RealSense_head` | `side1_classifier` |
| `RealSense_wrist` | `wrist1_classifier` |

可在 `backend/routers/datasets.py` 的 `DEFAULT_CAMERA_MAPPING` 中修改。
