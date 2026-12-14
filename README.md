# VisionBench

**评测大模型生成「静态视觉作品」与「动画视频」能力的基准站** —— 同一批 prompt、同样的参数、公开成本，逐模型出片；每条分数都能点开原始产物、prompt、参数、成本与评审理由。

## 现状：pilot 已经跑完（真实数据）

| 项 | 事实 |
|---|---|
| 真实生成 | **30 次**（5 个模型×通道 × 6 条 prompt） |
| 实扣成本 | **$2.37**（fal 走 `usage.cost` 实扣；Replicate 走账本估算） |
| 产物 | 30 件全部公开，每件可点开到证据页 |
| 任务族 | T1 排版海报（4 题）· T2 插画/风格 · T3 写实摄影 |
| 结论 | 见站点首页"三个结论"卡片（含成本对比与反直觉发现） |

### pilot 的三个真实发现

1. **中文排版，贵的不一定对**：T1 专家分 nb21@fal **5.00**（$0.056/次），nb21@replicate **4.85**（$0.034）；GPT Image 2 成本 3 倍（$0.16）只拿 4.51；Grok 2 最便宜（$0.02）但版面几乎不做设计（3.73）。
2. **风格遵循比"好看"更拉分**：同一句"水彩插画"，Grok 2 出厚涂油画、Flare 出写实油画，只有 nb21 保留水彩纸边与晕染（4.65 vs 3.20）。
3. **写实摄影差距最小、成本差最大**：T3 五模型都在 3.6–4.8；nb21 在 Replicate 反而略胜 fal（4.75 vs 4.65），单价只有 61%。

## 站点

纯静态（无框架、无构建依赖）：

```bash
cd site && python3 -m http.server 8777    # http://127.0.0.1:8777
```

页面：`index` 总览 · `leaderboard` 分族榜单 · `gallery` 作品墙 · `compare` 并排对比 · `method` 方法与局限 · `run-<id>` 每条 run 的证据页（30 个）。

## 复现整条链路

```bash
# 0) 依赖：Node ≥18，macOS（OCR 用内置 Vision）；图像统计需要 Python + Pillow + numpy
bash bench/tools/build-ocr.sh                     # 编译 OCR 小工具（一次）

# 1) 生成（花钱；先看价单）
node bench/runner.mjs --dry-run
node bench/runner.mjs --skip-existing

# 2) 打分（多尺度 OCR + 图像统计）
VB_PYTHON=/path/to/python node bench/score.mjs

# 3) 聚合 + 生成站点
node bench/aggregate.mjs
python3 bench/tools/make-thumbs.py
node site/build.mjs
```

## 方法（要点）

| 层 | 内容 | 状态 |
|---|---|---|
| 生成协议 | 同 prompt/参数/画幅；每 (模型,prompt) 1 张；**不重试择优**；记录 endpoint+版本+日期+成本 | ✅ |
| 自动指标 | 多尺度 OCR（原图 + 1600/1000/640）+ 形近字归一；画幅偏差；边缘密度（诊断用） | ✅ |
| 专家 rubric | 文字准确 0.35 / 指令遵循 0.3 / 审美 0.2 / 崩坏 0.15 | ✅ 单人复核（非盲评） |
| MLLM 成对评审 | 双家族盲评、换序一致性过滤 | ⏳ 待接入 |
| 人类盲投 + 专家小组 | Arena + 5–8 人，报告 Krippendorff α | ⏳ 待接入 |
| Bradley–Terry + CI | 样本 ≥30/对才给 ±0.05 CI | ⏳ 待扩样 |

### 诚实记录的翻车（都写进了 `method` 页）

- **OCR 漏读超大字**：GPT Image 2 主标题单字 ~200px，原图尺度读不到；加 640 宽缩放才读到 → 改多尺度。
- **OCR 读不出竖排书法**：nb21 的"春风十里不如你"四档缩放 + 双向旋转 + 分区放大只读出"春" → 标记 `OCR-UNCOVERED` 并从文字分中剔除，不当模型写错。
- **OCR 读不出旋转竖排小字**：音乐节海报"早鸟票 199 元起"，五个模型都画对了，OCR 只读到"199"。
- **清晰度会骗人**：Replicate 的 jpg 图 sharpness 高于 fal 的 png，那是压缩差不是画质差 → 不做主指标。
- **文字读对 ≠ 排版好**：T1 五模型 OCR 覆盖率都是 100%，专家分却从 3.73 到 5.00 → 这正是必须有人类/MLLM 层的原因。

## 目录

```
bench/
  prompts/still-v1.json      # 公开 prompt 套件（含 expected_text 供文字核对）
  configs.json               # 模型×通道组合 + 每通道的画幅适配
  runner.mjs                 # 生成器（复用 image-forge CLI，先 dry-run 出价单）
  score.mjs                  # 自动指标（多尺度 OCR + 图像统计）
  aggregate.mjs              # runs → leaderboard.json
  rebuild-manifests.mjs      # 从磁盘产物重建 manifest（不花钱）
  reviews/expert-v0.json     # 专家层（单人多模态，明确标注非独立盲评）
  tools/ocr.swift|ocr        # macOS Vision OCR 小工具
  tools/imgstats.py          # 清晰度/亮度/对比度/饱和度
  tools/make-thumbs.py       # 站点用图（640/1600）
  runs/<run_id>/run.json     # 每次生成的证据（产物本身不入库）
site/                        # 静态站生成器 + 输出
design/                      # 方法与架构设计（00–04）
```

## 为什么值得做

现有评测三种形态各有缺口：论文指标（看不到作品）、盲投竞技场（答不了"哪类任务强、多少钱"）、榜单站（缺失败模式与可复现性）。本项目的差异点是**把作品 + 参数 + 成本 + 失败原因 + 一键复跑放在同一页**，并给出**成本归一**与**失败模式**两个别人没有的视图。

## 局限（必须读）

- 每族仅 1–2 题 × 1 张，**没有统计显著性**；分数用于理解差异方向，不是质量定论。
- 专家层是**单人复核、非盲评、不可复跑**。
- 视频轴（M1–M8）尚未开跑。
- OCR 对竖排/书法/旋转文字不可靠，相关条目已显式标记。

MIT.
