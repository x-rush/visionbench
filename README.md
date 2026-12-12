# VisionBench

**视觉与动态生成能力评测站的设计稿 + 可交互原型。**

回答三个问题：哪个模型能把图/动画做好？在给定预算下该用哪个？它具体会怎么失败？

## 目录

| 文件 | 内容 |
|---|---|
| [`design/00-overview.md`](design/00-overview.md) | 定位、差异化、两条产品轴、不做什么 |
| [`design/01-methodology.md`](design/01-methodology.md) | 任务族、prompt 套件治理、生成协议、三层评审、打分公式、失败模式库、防作弊 |
| [`design/02-architecture.md`](design/02-architecture.md) | 静态优先架构、组件、JSON schema、成本模型、与 forge-core 的复用 |
| [`design/03-site-ia.md`](design/03-site-ia.md) | 路由表、首页/榜单/模型页/证据页/对比/Arena 的版式与交互、API 与 MCP |
| [`design/04-roadmap-budget.md`](design/04-roadmap-budget.md) | 4 个阶段、每周期真实预算、风险与对策、成功指标 |
| `prototype/` | 单文件可交互原型（示意数据，非真实测评结论） |

## 看原型

```bash
cd prototype && python3 -m http.server 8777
# 打开 http://127.0.0.1:8777
```

原型包含：首页（本周变化 + 双轴榜 + 失败模式热力图）、榜单（分数/成本效率切换、任务族筛选、样本不足灰显）、模型页（分族条 + 失败面板 + 作品墙）、run 证据页、对比页、Arena（投票后揭晓）、方法页。

> 数据全部来自 `prototype/data.js`，**明确标注为示意数据**；结构与 `design/02-architecture.md` 里的真实 schema 一致。

## 为什么这个项目值得做（设计层面的判断）

现有评测三种形态各有缺口：论文指标（读者看不到作品）、盲投竞技场（答不了"哪类任务强、多少钱"）、榜单站（缺失败模式与可复现性）。
本项目的差异点是**把作品 + 参数 + 成本 + 失败原因 + 一键复跑放在同一页**，并给出**成本归一**与**失败模式热力图**两个别人没有的视图。

## 复用现有资产

- `forge-core` 的 fal/Replicate 传输与价格解析 = runner 底座
- `image-forge` / `video-forge` 的 dry-run 价单与预算门 = 成本控制
- `falActualCost` = 榜单里"$/次"的实扣来源
- `cutout`/`assemble`/`inspect` = 缩略图、封面帧、抽帧九宫格、音画对齐预处理

MIT.
