# Classifier Data Selector

用于从 `insert_usb_v4_1` 等多相机 dataset 中挑选和标注片段，生成 `serl_2_realman` 多画面二值分类器训练数据。

## 架构

- **后端**: FastAPI (Python) — 图片服务 + 标注 CRUD + pickle 导出
- **前端**: Next.js (TypeScript + Tailwind CSS) — 双画面标注工作台
- **存储**: SQLite (`annotations.db`)

## 目录结构

```
classifier-data-selector/
├── backend/
│   ├── main.py              # FastAPI 入口
│   ├── models.py            # Pydantic 模型
│   ├── database.py          # SQLite 操作
│   ├── requirements.txt
│   └── routers/
│       ├── datasets.py      # 数据集/Episode 扫描 + 图片 API
│       ├── annotations.py   # 标注 CRUD API
│       └── export.py        # 导出 pickle API
├── frontend/
│   ├── pages/
│   │   ├── index.tsx                  # Dataset 列表
│   │   ├── [dataset]/index.tsx        # Episode 列表
│   │   └── [dataset]/[episode].tsx    # 标注工作台
│   ├── components/
│   │   ├── DualCamera.tsx    # 双画面同步显示
│   │   ├── Timeline.tsx      # 时间轴 + 片段框选
│   │   └── SegmentList.tsx   # 已标注片段管理
│   └── lib/
│       ├── api.ts            # API 客户端
│       └── types.ts          # TypeScript 类型
└── README.md
```

## 数据层级

```
<data-root>/                    ← 启动时通过环境变量 DATA_ROOT 指定
└── insert_usb_v4_1/            ← dataset
    ├── 20260514_220926/        ← episode (~948 帧 × 2 相机)
    │   ├── RealSense_head_rgb_*.jpg   → side1_classifier
    │   └── RealSense_wrist_rgb_*.jpg  → wrist1_classifier
    └── ...
```

## 快速开始

### 1. 安装后端依赖

```bash
cd backend
pip install -r requirements.txt
```

### 2. 启动后端

```bash
DATA_ROOT=/path/to/your/datasets uvicorn main:app --host 0.0.0.0 --port 9055
```

示例（使用本项目数据）:
```bash
DATA_ROOT=/home/ym/code/chainpray/datasets uvicorn main:app --host 0.0.0.0 --port 9055
```

### 3. 安装前端依赖

```bash
cd frontend
npm install
```

### 4. 配置前端代理端口

编辑 `frontend/next.config.ts`，将 `destination` 中的端口改为你后端实际使用的端口。

### 5. 启动前端

```bash
npm run dev
```

### 6. 使用

1. 打开浏览器访问 `http://localhost:3000`
2. 点击 dataset 进入 episode 列表
3. 点击 episode 进入标注工作台
4. 在时间轴上拖动框选帧范围
5. 点击"标记为成功"或"标记为失败"保存片段
6. 键盘快捷键：`S` = 成功, `F` = 失败, `← →` = 逐帧, `Space` = 播放

## API 一览

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/datasets` | 列出所有 dataset |
| GET | `/api/datasets/{name}/episodes` | 列出某 dataset 的 episodes |
| GET | `/api/datasets/{name}/episodes/{ep}/info` | episode 详情 |
| GET | `/api/datasets/{name}/episodes/{ep}/frames/{camera}/{frame}.jpg` | 单帧图片 |
| GET | `/api/datasets/{name}/episodes/{ep}/annotations` | 获取标注 |
| POST | `/api/datasets/{name}/episodes/{ep}/annotations` | 创建标注 |
| PUT | `/api/annotations/{id}` | 更新标注 |
| DELETE | `/api/annotations/{id}` | 删除标注 |
| GET | `/api/datasets/{name}/export/info` | 导出统计 |
| POST | `/api/datasets/{name}/export` | 导出 pickle |

## 导出格式

导出生成 pickle 文件，与 `train_reward_classifier.py` 兼容：

```python
# success_images.pkl 中的每个 transition:
{
    "observations": {
        "side1_classifier": np.ndarray,   # (H, W, 3) uint8
        "wrist1_classifier": np.ndarray,  # (H, W, 3) uint8
        "state": { ... }                  # placeholder zeros
    },
    "actions": np.zeros(7),   # placeholder
    "labels": 1,              # 1=success, 0=failure
}
```

## 相机映射

默认映射（可通过 `backend/routers/datasets.py` 中的 `DEFAULT_CAMERA_MAPPING` 修改）:

- `RealSense_head` → `side1_classifier`
- `RealSense_wrist` → `wrist1_classifier`
