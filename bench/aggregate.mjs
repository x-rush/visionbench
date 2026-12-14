#!/usr/bin/env node
/**
 * 聚合：runs → 榜单 JSON（site/data/leaderboard.json + 每 run 摘要）
 *
 * v0 只聚合「自动指标层」。因为样本量小（每族 4 题 × 1 张），
 * 榜单明确标注 sample="pilot"，不给出统计显著性结论 —— 这正是方法文档要求的态度。
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const RUNS = join(HERE, 'runs');
const OUT = join(ROOT, 'site', 'data');
const ART = join(ROOT, 'site', 'artifacts');
mkdirSync(OUT, { recursive: true });
mkdirSync(ART, { recursive: true });

const SUITE = JSON.parse(readFileSync(join(HERE, 'prompts', 'still-v1.json'), 'utf8'));
const CONFIGS = JSON.parse(readFileSync(join(HERE, 'configs.json'), 'utf8')).configs;
const REVIEWS_PATH = join(HERE, 'reviews', 'expert-v0.json');
const REVIEWS = existsSync(REVIEWS_PATH) ? JSON.parse(readFileSync(REVIEWS_PATH, 'utf8')) : null;
const W = REVIEWS?.weights ?? { text_accuracy: 0.35, instruction: 0.3, aesthetic: 0.2, artifacts: 0.15 };
const expertScore = (r) => {
  const rv = REVIEWS?.reviews?.[r];
  if (!rv) return null;
  return (rv.text_accuracy * W.text_accuracy + rv.instruction * W.instruction + rv.aesthetic * W.aesthetic + rv.artifacts * W.artifacts) / (W.text_accuracy + W.instruction + W.aesthetic + W.artifacts);
};
const dirs = readdirSync(RUNS).filter((d) => d !== 'index.jsonl' && existsSync(join(RUNS, d, 'run.json')));

const rows = [];
const runs = [];
for (const d of dirs) {
  const m = JSON.parse(readFileSync(join(RUNS, d, 'run.json'), 'utf8'));
  const sp = join(RUNS, d, 'scores.json');
  const sc = existsSync(sp) ? JSON.parse(readFileSync(sp, 'utf8')) : null;
  const a0 = m.artifacts?.[0];
  let webArt = null;
  // 站点用图由 bench/tools/make-thumbs.py 从 bench/runs 生成（-thumb 640 / -full 1600），
  // 仓库只提交这两种派生图，原始 PNG/WebP 留在本地（体积大，可由 runner 复跑重建）。
  if (a0) webArt = `${d}${extname(a0.path)}`;   // 站点文件名以 run_id 为基名
  runs.push({
    run_id: d, family: m.task_family, prompt_id: m.prompt_id, prompt: m.prompt,
    expected_text: m.expected_text, model: m.model, params: m.params,
    requested_at: m.requested_at, latency_s: m.latency_s, cost_usd: m.cost_usd,
    cost_source: m.cost_source, status: m.status, artifact: webArt,
    artifact_bytes: a0?.bytes ?? null, sha256: a0?.sha256 ?? null,
    auto: sc?.auto ?? null, failures: sc?.failures ?? [], text_detail: sc?.text_detail ?? null,
    expert: REVIEWS?.reviews?.[d] ?? null, expert_score: expertScore(d),
  });
}

// 每个 model×provider 聚合
const byModel = new Map();
for (const r of runs) {
  const key = r.model.id;
  if (!byModel.has(key)) byModel.set(key, { id: key, model: r.model.model, provider: r.model.provider, runs: [] });
  byModel.get(key).runs.push(r);
}
const agg = [];
for (const [id, g] of byModel) {
  const ok = g.runs.filter((r) => r.status === 'ok');
  const withText = ok.filter((r) => r.auto && r.auto.text_metric_reliable);
  const textCov = withText.length ? withText.reduce((s, r) => s + (r.auto.text_coverage ?? 0), 0) / withText.length : null;
  const textCer = withText.length ? withText.reduce((s, r) => s + (r.auto.text_cer ?? 0), 0) / withText.length : null;
  const aspectOk = ok.length ? ok.filter((r) => (r.auto?.aspect_dev ?? 1) <= 0.05).length / ok.length : null;
  const sharp = ok.filter((r) => r.auto?.sharpness != null).map((r) => r.auto.sharpness);
  const famScores = {};
  for (const fam of SUITE.prompts.reduce((a, p) => (a.includes(p.family) ? a : [...a, p.family]), [])) {
    const rs = ok.filter((r) => r.family === fam);
    if (!rs.length) continue;
    famScores[fam] = {
      n: rs.length,
      text_coverage: rs.every((r) => r.auto?.text_metric_reliable === false) ? null : rs.reduce((s, r) => s + (r.auto?.text_coverage ?? 0), 0) / rs.length,
      sharpness: rs.reduce((s, r) => s + (r.auto?.sharpness ?? 0), 0) / rs.length,
    };
  }
  const costs = ok.map((r) => r.cost_usd).filter((c) => typeof c === 'number');
  const failCodes = {};
  for (const r of runs.filter((x) => x.model.id === id)) for (const f of r.failures) failCodes[f] = (failCodes[f] ?? 0) + 1;
  agg.push({
    id, model: g.model, provider: g.provider,
    runs: g.runs.length, ok: ok.length, delivery_rate: g.runs.length ? ok.length / g.runs.length : null,
    text_coverage: textCov, text_cer: textCer, text_sample: withText.length,
    aspect_ok: aspectOk,
    sharpness_median: sharp.length ? sharp.slice().sort((a, b) => a - b)[Math.floor(sharp.length / 2)] : null,
    cost_mean: costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : null,
    cost_sum: costs.reduce((a, b) => a + b, 0),
    latency_mean: ok.length ? ok.reduce((s, r) => s + (r.latency_s ?? 0), 0) / ok.length : null,
    families: famScores,
    fail_codes: failCodes,
  });
}

// v0 综合分：只在"可测量"的维度上做归一化，明确写进 JSON
const norm01 = (v, lo, hi) => (v == null ? null : Math.max(0, Math.min(1, (v - lo) / (hi - lo))));
for (const a of agg) {
  const parts = [];
  if (a.text_coverage != null) parts.push(['text', norm01(a.text_coverage, 0.5, 1.0), 0.55]);   // 文字是 T1 的核心
  if (a.aspect_ok != null) parts.push(['aspect', a.aspect_ok, 0.15]);
  if (a.sharpness_median != null) parts.push(['sharp', norm01(a.sharpness_median, 200, 2000), 0.15]);
  parts.push(['delivery', a.delivery_rate ?? 0, 0.15]);
  const wsum = parts.reduce((s, [, , w]) => s + w, 0);
  a.score_v0 = parts.reduce((s, [, v, w]) => s + v * w, 0) / wsum;
  a.score_parts = parts.map(([k, v, w]) => ({ k, v: +v.toFixed(3), w }));
}

// ---- 分任务族：只有 T1（排版海报）现在有自动指标；其余族需要 MLLM 评审 ----
const families = {};
for (const p of SUITE.prompts) {
  const fam = p.family;
  if (families[fam]) continue;
  const rs = runs.filter((r) => r.family === fam);
  const byCfg = {};
  for (const r of rs) {
    const k = r.model.id;
    byCfg[k] ??= { id: k, model: r.model.model, provider: r.model.provider, runs: [] };
    byCfg[k].runs.push(r);
  }
  const famRows = Object.values(byCfg).map((g) => {
    const ok = g.runs.filter((r) => r.status === 'ok');
    const measurable = ok.filter((r) => r.auto?.text_metric_reliable);
    return {
      id: g.id, model: g.model, provider: g.provider,
      n: g.runs.length, ok: ok.length,
      text_coverage: measurable.length ? measurable.reduce((s, r) => s + (r.auto.text_coverage ?? 0), 0) / measurable.length : null,
      text_cer: measurable.length ? measurable.reduce((s, r) => s + (r.auto.text_cer ?? 0), 0) / measurable.length : null,
      aspect_ok: ok.length ? ok.filter((r) => (r.auto?.aspect_dev ?? 1) <= 0.05).length / ok.length : null,
      unread: g.runs.some((r) => r.failures.includes('OCR-UNCOVERED')),
      cost_mean: ok.length ? ok.reduce((s, r) => s + (r.cost_usd ?? 0), 0) / ok.length : null,
      latency_mean: ok.length ? ok.reduce((s, r) => s + (r.latency_s ?? 0), 0) / ok.length : null,
      artifact: ok[0]?.artifact ?? null,
      expert_score: ok.length && ok.some((r) => r.expert) ? ok.reduce((s, r) => s + (r.expert_score ?? 0), 0) / ok.filter((r) => r.expert).length : null,
      expert_n: ok.filter((r) => r.expert).length,
    };
  });
  const scorable = famRows.some((r) => r.text_coverage != null);
  const hasExpert = famRows.some((r) => r.expert_score != null);
  families[fam] = {
    family: fam,
    name: SUITE.prompts.find((x) => x.family === fam).family_name,
    prompts: SUITE.prompts.filter((x) => x.family === fam).length,
    status: hasExpert ? 'expert-scored' : (scorable ? 'auto-scored' : 'pending-mllm'),
    metric: hasExpert
      ? '专家评分（文字 0.35 / 指令 0.3 / 审美 0.2 / 崩坏 0.15），单人复核、非独立盲评'
      : (scorable ? '文字覆盖（多尺度 OCR）' : '需要 MLLM 成对评审（自动指标不适用）'),
    rows: famRows.sort((a, b) => ((b.expert_score ?? -1) - (a.expert_score ?? -1)) || ((b.text_coverage ?? -1) - (a.text_coverage ?? -1))),
  };
}

const leaderboard = {
  schema_version: 1,
  suite: SUITE.suite,
  week: 'pilot',
  sample: 'pilot',
  families,
  sample_note: '每族仅 4 条 prompt × 1 张图，样本量不足以给出统计显著性结论；CI 与 BT 拟合留待扩样后启用。',
  method: {
    score_v0: 'v0 pilot 指数（文字覆盖 + 画幅 + 清晰度 + 交付率的加权归一化）。⚠️ n=4/族，不做质量排名用；站上以分族指标为主，模糊综合分仅作概览',
    text: '多尺度 macOS Vision OCR（原图 + 1600/1000/640 缩放），形近字归一；竖排/书法体可能漏读 → 标记 OCR-UNCOVERED 并从文字分中剔除',
    sharpness: '拉普拉斯方差中位数（越高越锐，但过锐也可能是伪影）',
    cost: 'fal 取 usage.cost 实扣；Replicate 取账本估算（provider 未回传实扣）',
    expert: 'bench/reviews/expert-v0.json —— 单人多模态复核，rubric 明确、不可复跑，作为 v0 专家层占位；正式榜单需 5-8 人独立盲评 + Krippendorff α',
    status: 'pilot：每族 1-2 题 × 1 张，无统计显著性',
  },
  updated: new Date().toISOString(),
  rows: agg.sort((a, b) => b.score_v0 - a.score_v0),
  runs: runs.sort((a, b) => a.run_id.localeCompare(b.run_id)),
};

writeFileSync(join(OUT, 'leaderboard.json'), JSON.stringify(leaderboard, null, 2) + '\n');
writeFileSync(join(OUT, 'runs.json'), JSON.stringify(runs, null, 2) + '\n');
console.log(`聚合完成：${agg.length} 个 config / ${runs.length} 个 run`);
console.table(agg.map((a) => ({
  id: a.id, runs: `${a.ok}/${a.runs}`,
  text: a.text_coverage == null ? '—' : `${(a.text_coverage * 100).toFixed(0)}%`,
  cer: a.text_cer == null ? '—' : a.text_cer.toFixed(3),
  sharp: Math.round(a.sharpness_median ?? 0),
  cost: a.cost_mean ? `$${a.cost_mean.toFixed(4)}` : '—',
  score: a.score_v0.toFixed(3),
})));
