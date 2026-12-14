#!/usr/bin/env node
/**
 * VisionBench scorer v0（自动指标层）
 *
 * 只做可复跑、可解释的客观指标，不含 MLLM 评审与人类盲投（那两层在后续阶段）。
 *
 * 指标：
 *  - text_coverage  期望文案被 OCR 命中的比例（归一化后子串匹配）
 *  - text_cer       期望文案与最佳 OCR 片段的字符错误率（越小越好）
 *  - aspect_dev     实际画幅与请求画幅的相对偏差
 *  - sharpness      拉普拉斯方差（清晰度代理指标）
 *  - brightness     平均亮度（避免全黑/全白废图）
 *  - failures       失败模式代码（TXT-1 文字缺失/错误、AST-1 画幅不符、IMG-1 疑似无效图）
 *
 * 用法：node bench/score.mjs            # 全部 run
 *      node bench/score.mjs --run <id>
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const RUNS = join(HERE, 'runs');
const OCR = join(HERE, 'tools', 'ocr');
const IMG = ['.png', '.jpg', '.jpeg', '.webp'];

const argv = process.argv.slice(2);
const only = argv.includes('--run') ? argv[argv.indexOf('--run') + 1] : null;

// 常见形近字归一（OCR 常把「市」读成「巿」、「巳/己/已」混淆等）。
// 注意：这是**归一化**不是评分放宽——报告里仍保留原始 OCR 文本，供人工复核。
const VARIANTS = { '巿': '市', '巳': '已', '己': '已', '贰': '二', '〇': '零' };
const norm = (s) => String(s)
  .replace(/[\s·・、,，。.：:;；'"''""()（）\-—_|/\\]/g, '')
  .toLowerCase()
  .replace(/[巿巳己贰〇]/g, (c) => VARIANTS[c] ?? c);

function cer(expected, actual) {
  // Levenshtein / len(expected)
  const a = norm(expected), b = norm(actual);
  const m = a.length, n = b.length;
  if (m === 0) return 0;
  const dp = new Array(n + 1).fill(0).map((_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const t = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return Math.min(1, dp[n] / m);
}

/**
 * 多尺度 OCR：单个尺度会漏字——
 *  - 超大字（海报主标题，单字 ~200px）在原图尺度上常被 Vision 漏读；
 *  - 小字在过度缩放后糊掉。
 * 因此按原图 + 若干缩放各跑一次，合并所有行（去重），显著降低"没读到"的假失败。
 */
function ocrAt(path) {
  try {
    const out = execFileSync(OCR, [path], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    return JSON.parse(out).lines ?? [];
  } catch { return []; }
}
function ocrText(path, tmpdir) {
  if (!existsSync(OCR)) return null;                 // 非 macOS：跳过文字指标
  const lines = new Set(ocrAt(path));
  for (const maxDim of [1600, 1000, 640]) {
    const scaled = join(tmpdir, `scaled-${maxDim}.png`);
    try {
      execFileSync('sips', ['-Z', String(maxDim), path, '--out', scaled], { stdio: 'ignore' });
      for (const l of ocrAt(scaled)) lines.add(l);
    } catch { /* sips 失败不影响主流程 */ }
  }
  return [...lines].join('\n');
}

const PYTHON = process.env.VB_PYTHON ?? 'python3';
const IMGSTATS = join(HERE, 'tools', 'imgstats.py');
/** 客观图像统计（清晰度/亮度/对比度/饱和度），走 tools/imgstats.py */
function imageQuality(path) {
  try {
    const out = execFileSync(PYTHON, [IMGSTATS, path], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
    const j = JSON.parse(out)[path] ?? {};
    const { width, height, bytes, ...rest } = j;
    return rest;
  } catch { return { sharpness: null, brightness: null, contrast: null, saturation: null }; }
}

function imageStats(path) {
  // 用 sips 取尺寸（macOS 自带）；sharpness/brightness 交给 Python 侧按需补
  try {
    const out = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', path], { encoding: 'utf8' });
    const w = Number((out.match(/pixelWidth:\s*(\d+)/) || [])[1]);
    const h = Number((out.match(/pixelHeight:\s*(\d+)/) || [])[1]);
    return { width: w, height: h };
  } catch { return { width: null, height: null }; }
}

const aspectNum = (s) => { const [a, b] = String(s).split(':').map(Number); return a / b; };

let n = 0;
const dirs = readdirSync(RUNS).filter((d) => d !== 'index.jsonl' && existsSync(join(RUNS, d, 'run.json')));
for (const d of dirs) {
  if (only && d !== only) continue;
  const m = JSON.parse(readFileSync(join(RUNS, d, 'run.json'), 'utf8'));
  const art = m.artifacts?.[0]?.path ? join(RUNS, d, m.artifacts[0].path) : null;
  if (!art || !existsSync(art)) { console.log('skip (无产物)', d); continue; }

  const stats = imageStats(art);
  const tmp = mkdtempSync(join(tmpdir(), 'vb-ocr-'));
  const text = ocrText(art, tmp);
  rmSync(tmp, { recursive: true, force: true });
  const expected = m.expected_text ?? [];
  const failures = [];

  let coverage = null, textCer = null, ocrReliable = null, unreadCount = 0;
  if (text !== null && expected.length) {
    // 逐条期望文案：先看整页是否命中（coverage），再对「最相似的 OCR 行」算 CER。
    // 直接拿整页 OCR 与期望拼接比会因页面文字远多于期望而必然接近 1.0，没有意义。
    const occLines = text.split('\n').filter(Boolean);
    const perItem = expected.map((e) => {
      const ne = norm(e);
      const hit = norm(text).includes(ne);
      // 最佳行：按公共前缀长度/长度比粗排，再精确算 CER
      const best = occLines
        .map((l) => {
          const nl = norm(l);
          const share = ne ? (ne.length && nl.includes(ne) ? ne.length : 0) : 0;
          const dist = cer(ne, nl);
          return { line: l, dist, share };
        })
        .sort((a, b) => (b.share - a.share) || (a.dist - b.dist))[0];
      // 三类：hit（读到且正确）/ near_miss（读到了但错，模型问题）/ unread（几乎没读到，OCR 问题）
      // "没读到" 不能算模型写错了 —— 竖排与艺术字是 OCR 的已知短板。
      const cover = best ? Math.max(0, 1 - best.dist) : 0;
      const kind = hit ? 'hit' : cover >= 0.6 ? 'near_miss' : 'unread';
      return { item: e, hit, kind, cover: +cover.toFixed(3), cer: hit ? 0 : (best ? best.dist : 1), bestLine: best?.line ?? '' };
    });
    coverage = perItem.filter((x) => x.hit).length / expected.length;
    // CER 只对"读到但写错"的条目计分；"没读到"的条目排除在分数之外，单独统计
    const measurable = perItem.filter((x) => x.kind !== 'unread');
    textCer = measurable.length ? measurable.reduce((s, x) => s + x.cer, 0) / measurable.length : null;
    unreadCount = perItem.filter((x) => x.kind === 'unread').length;
    ocrReliable = unreadCount === 0;
    if (unreadCount) failures.push('OCR-UNCOVERED');         // 数据质量问题，不算模型扣分
    if (measurable.length && measurable.some((x) => !x.hit)) failures.push('TXT-1');  // 真·文字错误
  }

  let aspectDev = null;
  if (stats.width && stats.height) {
    const real = stats.width / stats.height;
    const want = aspectNum(m.params?.aspect_ratio ?? '1:1');
    aspectDev = Math.abs(real - want) / want;
    if (aspectDev > 0.05) failures.push('AST-1');
  }
  if (m.artifacts?.[0]?.bytes != null && m.artifacts[0].bytes < 20 * 1024) failures.push('IMG-1');

  const imgStats = imageQuality(art);
  const scores = {
    run_id: d,
    auto: {
      text_coverage: coverage,
      text_cer: textCer,
      text_metric_reliable: ocrReliable,
      text_unread_items: unreadCount,
      aspect_dev: aspectDev,
      width: stats.width, height: stats.height,
      bytes: m.artifacts?.[0]?.bytes ?? null,
      ...imgStats,
    },
    ocr_lines: text === null ? null : text.split('\n').filter(Boolean).length,
    text_detail: expected.length ? (text === null ? null : (() => {
      const L = text.split('\n').filter(Boolean);
      const page = norm(text);
      return expected.map((e) => {
        const ne = norm(e);
        const hit = page.includes(ne);
        const best = L.map((l) => ({ l, d: cer(ne, l) })).sort((a, b) => a.d - b.d)[0];
        return { item: e, hit, nearest: best?.l ?? '', cer: hit ? 0 : +(best ? best.d : 1).toFixed(3) };
      });
    })()) : null,
    expected_text: expected,
    ocr_text: text,
    failures,
    judges: [],    // MLLM 层：待接
    human: null,   // Arena 层：待接
  };
  writeFileSync(join(RUNS, d, 'scores.json'), JSON.stringify(scores, null, 2) + '\n');
  n++;
  const txt = coverage === null ? '—' : `${(coverage * 100).toFixed(0)}%`;
  console.log(`${d.padEnd(44)} text=${txt.padEnd(5)} cer=${textCer === null ? '—' : textCer.toFixed(3)} aspect_dev=${aspectDev === null ? '—' : aspectDev.toFixed(3)} fails=[${failures.join(',')}]`);
}
console.log(`\n打分了 ${n} 个 run`);
