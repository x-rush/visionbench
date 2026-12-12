# 系统架构与数据结构

## 1. 总体形态：静态优先 + 结果即代码（results-as-code）

```
                    ┌──────────────────────────────┐
  GitHub Actions    │  Scheduler (cron + 手动触发)   │
  （或本地 cron）    └──────────────┬───────────────┘
                                   │ 生成任务清单
                                   ▼
   ┌──────────────────────────────────────────────────────┐
   │ Runner（Docker，Node 22）                              │
   │  provider adapters ── 复用 forge-core 的 createFal /   │
   │                        createReplicate / 价格解析        │
   │  每个 run：prompt + 参数 + seed → 产物 → manifest.json  │
   └──────────────┬───────────────────────────────────────┘
                  │ 产物（png/mp4/wav）+ 缩略图/封面帧
                  ▼
   ┌──────────────────────────┐        ┌──────────────────┐
   │ 对象存储 R2/S3 + CDN      │        │ 结果仓库（Git）    │
   │ artifacts/<sha>/…         │        │ results/YYYY-Www/ │
   └──────────────────────────┘        │  *.json 榜单与打分 │
                                       └────────┬─────────┘
                                                │ 每日构建
                                                ▼
                                    ┌────────────────────────┐
                                    │ 静态站（Astro）+ API   │
                                    │ /leaderboard /model    │
                                    │ /run /compare /arena   │
                                    └────────────────────────┘
```

**为什么静态优先**：评测是批处理，不是实时服务；静态站几乎零运维、天然 CDN、历史可永久留档；结果 JSON 进 Git 让"谁改了什么分数"可审计。

**只有两处需要服务端**：
1. **Arena 投票**（需要写库 + 防刷）→ 用 Cloudflare Workers + D1/KV，或 Hono + SQLite。
2. **API**（读多写少）→ 可直接用静态 JSON + CDN，或 Worker 读 D1。

## 2. 组件清单

| 组件 | 职责 | 技术选型（推荐） |
|---|---|---|
| `runner/` | 调 provider、落产物、写 manifest | Node 22 + forge-core（你的现成适配器） |
| `scoring/` | 自动指标 + MLLM 评审 + 融合 | Node + Python（CLIP/ArcFace/OCR/VBench 类指标用 Python） |
| `site/` | 展示层 | Astro + React islands + Tailwind；视频用 `<video>` + HLS/mp4 + 封面帧 |
| `api/` | JSON API + MCP 工具 | Hono on Workers（或静态 JSON） |
| `arena/` | 盲投 | Worker + D1 + 速率限制 |
| `ops/` | 预算、重试、告警 | Actions + 账本（复用你的 `--dry-run` / 预算门思路） |

## 3. 数据结构（关键三张表都就是 JSON 文件）

### `run.json`（一次生成）

```json
{
  "run_id": "2026W50-still-T1-nb21-42",
  "schema_version": 1,
  "axis": "still",
  "task_family": "T1-poster-typography",
  "prompt_id": "P-T1-014",
  "prompt_version": 3,
  "prompt": "一张中文字体海报，主标题「城市夜行」，副标题…",
  "seed": "vbench-seed-2",
  "params": {"resolution": "2K", "aspect_ratio": "3:4", "output_format": "png"},
  "model": {"provider": "fal", "slug": "google/nano-banana-2.1", "version": "2026-12-06"},
  "requested_at": "2026-12-12T10:00:00Z",
  "latency_s": 31.7,
  "cost_usd": 0.0614,
  "cost_source": "provider-usage.cost",
  "artifacts": [{"path": "artifacts/9f1c…/out.png", "sha256": "9f1c…", "width": 2048, "height": 2048}],
  "status": "ok",            // ok | blocked | error | timeout
  "rerun_of": null
}
```

### `scores.json`（一个 run 的打分）

```json
{
  "run_id": "2026W50-still-T1-nb21-42",
  "auto": {
    "text_cer": 0.04, "text_overflow": false,
    "aesthetic": 0.71, "artifact_score": 0.88,
    "layout_score": 0.79
  },
  "judges": [
    {"judge": "mllm-a", "rubric_version": 2, "verdict": "A", "reason": "…"},
    {"judge": "mllm-b", "rubric_version": 2, "verdict": "A", "reason": "…"}
  ],
  "failures": ["TXT-1"],
  "human": {"votes": 12, "win_rate": 0.58}
}
```

### `leaderboard/<week>/<axis>.json`（聚合结果）

```json
{
  "axis": "still",
  "week": "2026-W50",
  "method": "bradley-terry-lower-bound-bootstrap",
  "n_runs": 1860,
  "rows": [
    {"model": "nb21@fal", "score": 0.612, "ci": [0.594, 0.631],
     "cost_per_ok": 0.0511, "value": 11.97,
     "delivery_rate": 0.98, "runs": 420, "stale": false}
  ]
}
```

### `artifacts/` 目录约定

```
artifacts/<sha256前16>/out.{png,mp4}
artifacts/<sha256前16>/thumb.jpg        # 图像缩略图
artifacts/<sha256前16>/poster.jpg       # 视频封面帧
artifacts/<sha256前16>/preview.mp4      # 视频 480p 预览（首 3 秒循环）
artifacts/<sha256前16>/sheet.jpg        # 视频抽帧九宫格
```

## 4. 成本模型（跑一周要多少钱）

| 轴 | 每 run 均价 | 周 run 数 | 周成本 |
|---|---|---|---|
| Still | 图像 $0.02–0.15（按模型/分辨率） | 5 模型 × 140 prompt × 3 seed ≈ 2100 | ≈ $60–300 |
| Motion | 视频 $0.03–1.8（5s，随分辨率/是否含视频输入） | 5 模型 × 60 prompt × 1 seed ≈ 300 | ≈ $30–500 |

控制手段（全部来自你自己的引擎经验，直接可复用）：
1. **先 `--dry-run` 出价单**，超预算的模型/分辨率自动降档（如视频先 480P 跑主力榜单，1080P 只跑 top-3）。
2. **提示词去重 + seed 只跑 3 次**，不重试择优。
3. **失败不计费**（`blocked`/`error` 的 run 成本记 0 但计入 delivery_rate）。
4. **每月硬预算**：超出即停并在榜单标注"本期样本不足"。
5. **实际成本记账**：能拿到 `usage.cost` 就写实扣（你在 image-forge 已经做过）。

## 5. 部署与运维

| 项 | 方案 |
|---|---|
| 站点 | Cloudflare Pages（Astro 静态输出） |
| 产物 | R2（免费额度够早期；视频 CDN 走 Cloudflare） |
| 定时评测 | GitHub Actions cron（每周一次全量 + 每日增量抽测） |
| Arena 写操作 | Workers + D1 |
| 监控 | 每次 run 写 `ops/ledger.jsonl`，异常（错误率 > 15% / 成本超预算 80%）开 issue 告警 |

## 6. 与现有资产的复用（重要）

你已经有半个 runner：

| 需要 | 你已经有的 | 复用方式 |
|---|---|---|
| fal / Replicate 传输 | `forge-core` 的 `createFal` / `createReplicate`、`probe*Auth` | 直接 import，作为 provider adapter 底座 |
| 价格与实扣 | `estimateUsd` / `falActualCost` / 注册表 price tiers | 榜单的 `cost_per_ok` 直接来自账本 |
| 预算门 / dry-run | image/video-forge 的 CLI 与账本格式 | runner 里照搬：先 dry-run 出价单再执行 |
| 媒体处理 | `cutout.mjs`、`assemble.mjs`、`inspect.mjs` | 缩略图/封面帧/九宫格/音画对齐预处理 |
| CI 模式 | 5 个仓库的 `verify.mjs` + 无密钥 CI | 评测仓库同样加 `verify`（schema/资产引用/榜单一致性） |

**结论**：这个项目不是从零开始，是把已有的引擎"倒过来用"——以前是给 agent 生成，现在是给评测生成并留证。
