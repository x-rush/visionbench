#!/usr/bin/env node
/**
 * 静态站点生成器：读 site/data/leaderboard.json + runs.json → 输出纯静态 HTML。
 * 无框架、无构建依赖；可直接 `python3 -m http.server` 预览，也可推 gh-pages。
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = join(HERE, 'data');
const LB = JSON.parse(readFileSync(join(DATA, 'leaderboard.json'), 'utf8'));
const RUNS = JSON.parse(readFileSync(join(DATA, 'runs.json'), 'utf8'));
const CUR_PATH = join(HERE, '..', 'bench', 'curation.json');
const CUR = existsSync(CUR_PATH) ? JSON.parse(readFileSync(CUR_PATH, 'utf8')) : { collections: [] };
const RUN_BY_ID = new Map(RUNS.map((r) => [r.run_id, r]));
const hasShare = (id) => existsSync(join(HERE, 'assets', `share-${id}.jpg`));

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const usd = (n) => (n == null ? '—' : '$' + Number(n).toFixed(4));
const pct = (n) => (n == null ? '—' : (n * 100).toFixed(0) + '%');
const f2 = (n) => (n == null ? '—' : Number(n).toFixed(2));
const thumb = (art) => (art ? art.replace(/\.[^.]+$/, '') + '-thumb.jpg' : null);
const full = (art) => (art ? art.replace(/\.[^.]+$/, '') + '-full.jpg' : null);
const MODEL_LABEL = { 'nb21': 'Nano Banana 2.1', 'grok2': 'Grok 2 Image', 'gpt2': 'GPT Image 2', 'flare': 'Flux / Flare', 'sunburst': 'Sunburst' };

const NAV = [
  ['index.html', '总览'],
  ['leaderboard.html', '榜单'],
  ['featured.html', '精选'],
  ['gallery.html', '作品墙'],
  ['compare.html', '对比'],
  ['method.html', '方法'],
];

function page({ title, path, body, desc, og }) {
  const nav = NAV.map(([h, t]) => `<a href="${h}"${h === path ? ' aria-current="page"' : ''}>${t}</a>`).join('');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc ?? '')}"/>
<meta property="og:type" content="article"/>
<meta property="og:title" content="${esc(title)}"/>
<meta property="og:description" content="${esc(desc ?? '')}"/>
<meta property="og:site_name" content="VisionBench"/>
${og ? `<meta property="og:image" content="${esc(og)}"/>
<meta name="twitter:card" content="summary_large_image"/>
<meta name="twitter:image" content="${esc(og)}"/>` : ''}
<link rel="stylesheet" href="assets/style.css"/>
</head>
<body>
<header><div class="hd">
  <div class="brand">Vision<span>Bench</span></div>
  <div class="badges"><span class="badge pilot">pilot</span><span class="badge live">${LB.families && Object.keys(LB.families).length} families</span><span class="badge">${RUNS.length} runs</span></div>
  <nav>${nav}</nav>
</div></header>
<main>
${body}
</main>
<footer><div class="wrap">
  <div>VisionBench · 生成于 ${LB.updated.slice(0, 16).replace('T', ' ')} UTC · 套件 ${esc(LB.suite)}</div>
  <div>${esc(LB.sample_note || '')} · <a href="method.html">方法与局限</a></div>
</div></footer>
<div id="lb"><span class="x">×</span><img alt=""/><div class="cap"></div></div>
<script src="assets/app.js"></script>
</body>
</html>`;
}

const maxCost = Math.max(...RUNS.map((r) => r.cost_usd ?? 0));
const families = LB.families;

// ---------- 榜单表格 ----------
function boardTable(fam) {
  const rows = fam.rows.map((r, i) => {
    const value = r.expert_score && r.cost_mean ? r.expert_score / r.cost_mean : 0;
    return `<tr data-score="${r.expert_score ?? 0}" data-value="${value}">
      <td class="rank">${i + 1}</td>
      <td><div class="mname">${MODEL_LABEL[r.model] ?? r.model}<span class="prov">${r.provider}</span></div>
        <div class="bar expert"><i style="width:${((r.expert_score ?? 0) / 5) * 100}%"></i></div></td>
      <td class="num"><b>${f2(r.expert_score)}</b><div class="small">/ 5</div></td>
      <td class="num">${usd(r.cost_mean)}</td>
      <td class="num">${value ? '$' + (r.cost_mean / (r.expert_score / 5)).toFixed(3) : '—'}<div class="small">每分</div></td>
      <td class="num">${pct(r.text_coverage)}</td>
      <td class="num">${r.latency_mean ? Math.round(r.latency_mean) + 's' : '—'}</td>
      <td>${r.artifact ? `<a href="artifacts/${full(r.artifact)}" data-lightbox="artifacts/${full(r.artifact)}" data-caption="${esc(r.id)}">看作品</a>` : '—'}</td>
    </tr>`;
  }).join('');
  return `<table id="board"><thead><tr>
    <th>#</th><th>模型</th><th class="num">专家分</th><th class="num">$/次</th><th class="num">每分成本</th><th class="num">文字覆盖</th><th class="num">耗时</th><th>证据</th>
  </tr></thead><tbody>${rows}</tbody></table>`;
}

// ---------- 首页 ----------
const heroArts = ['still-v1-P-T1-04-nb21-replicate', 'still-v1-P-T1-03-nb21-fal', 'still-v1-P-T2-01-nb21-fal', 'still-v1-P-T3-01-nb21-replicate'];
const heroTiles = heroArts.map((id) => {
  const r = RUNS.find((x) => x.run_id === id);
  if (!r?.artifact) return '';
  return `<a class="tile hero" href="run-${id}.html" style="display:block">
    <img src="artifacts/${thumb(r.artifact)}" alt="${esc(id)}" loading="${id === heroArts[0] ? 'eager' : 'lazy'}"/>
    <div class="meta"><span class="who">${MODEL_LABEL[r.model.model] ?? r.model.model} · ${r.model.provider}</span><span class="score">${f2(r.expert_score)}</span></div></a>`;
}).join('');

const totalCost = RUNS.reduce((s, r) => s + (r.cost_usd ?? 0), 0);
const topPerFam = Object.entries(families).map(([k, f]) => {
  const top = f.rows[0];
  return `<div class="card">
    <div class="eyebrow">${k} · ${esc(f.name)}</div>
    <div style="font-size:17px;font-weight:700">${MODEL_LABEL[top.model] ?? top.model} <span class="prov">${top.provider}</span></div>
    <div class="small" style="margin-top:4px">专家分 ${f2(top.expert_score)} · ${usd(top.cost_mean)}/次 · 文字覆盖 ${pct(top.text_coverage)}</div>
    <div class="bar expert" style="margin-top:10px"><i style="width:${((top.expert_score ?? 0) / 5) * 100}%"></i></div>
    <div style="margin-top:12px"><a href="leaderboard.html#${k}">看分族榜单 →</a></div>
  </div>`;
}).join('');

const indexBody = `<div class="wrap hero">
  <div class="eyebrow">Pilot run · ${LB.suite} · ${RUNS.length} 次真实生成</div>
  <h1>同一个 prompt，五个模型，<br/>真实成本与真实产物。</h1>
  <p class="lede">VisionBench 评测大模型生成<b>静态视觉作品</b>与<b>动画视频</b>的能力。每一条分数都能点开原始产物、prompt、参数、成本与评审理由。本次为 pilot：${RUNS.length} 次真实调用，实扣 <b>$${totalCost.toFixed(2)}</b>，全部产物公开。</p>
  <div class="hero-stats">
    <div class="stat"><b>${RUNS.length}</b><span>真实生成</span></div>
    <div class="stat"><b>${Object.keys(families).length}</b><span>任务族</span></div>
    <div class="stat"><b>5</b><span>模型×通道</span></div>
    <div class="stat"><b>$${totalCost.toFixed(2)}</b><span>实扣总成本</span></div>
    <div class="stat"><b>100%</b><span>产物可点开</span></div>
  </div>
</div>

<div class="wrap"><div class="gal" style="grid-template-columns:repeat(4,minmax(0,1fr));margin-top:30px">${heroTiles}</div></div>

<div class="wrap">
  <h2>分族领先者</h2>
  <p class="small">只有 T1（排版海报）能用 OCR 自动打分；T2/T3 靠专家 rubric。视频轴（M1–M8）尚未开跑。</p>
  <div class="grid g3">${topPerFam}</div>

  <h2>精选作品</h2>
  <p class="small">挑出 ${CUR.collections.reduce((n, c) => n + c.runs.length, 0)} 件值得单独看的作品，附 1200×630 分享卡。<a href="featured.html">看精选与分享卡 →</a></p>
  <div class="gal" style="grid-template-columns:repeat(4,minmax(0,1fr))">${CUR.collections.flatMap((c) => c.runs.slice(0, 1)).map((id) => {
    const r = RUN_BY_ID.get(id);
    return r?.artifact ? `<a class="tile" href="run-${r.run_id}.html"><img src="artifacts/${thumb(r.artifact)}" alt="${esc(r.run_id)}" loading="lazy"/><div class="meta"><span class="who">${MODEL_LABEL[r.model.model] ?? r.model.model}</span><span class="score">${f2(r.expert_score)}</span></div></a>` : '';
  }).join('')}</div>

  <h2>这次 pilot 的三个结论</h2>
  <div class="grid g2">
    <div class="card"><h3 style="margin-top:0">1 · 中文排版，贵的不一定对</h3>
      <p class="small">T1 专家分：Nano Banana 2.1 在 fal <b>5.00</b>（$0.056/次），在 Replicate <b>4.85</b>（$0.034/次）。GPT Image 2 成本 3 倍（$0.16）却只拿 <b>4.51</b>；Grok 2 最便宜（$0.02）但版面几乎不做设计（<b>3.73</b>）。</p>
      <div class="note">结论：中文海报优先 nb21；预算极紧且能接受"只有字对、没有设计"时才用 grok2。</div></div>
    <div class="card"><h3 style="margin-top:0">2 · 风格遵循比"好看"更拉分</h3>
      <p class="small">同一句"水彩插画"，Grok 2 给出厚涂油画、Flare 给出写实油画，只有 nb21 保留水彩纸边与晕染。风格指令偏离是 T2 分差的主要来源（4.65 vs 3.20）。</p>
      <div class="note">结论：要特定画风，选 nb21 并在 prompt 里强化纸纹/笔触等可观察特征。</div></div>
    <div class="card"><h3 style="margin-top:0">3 · 写实摄影差距最小，成本差最大</h3>
      <p class="small">T3 五个模型都在 3.6–4.8 区间；nb21 在 Replicate 反而略胜 fal（4.75 vs 4.65），而单价只有 fal 的 61%。</p>
      <div class="note">结论：写实类走 Replicate 的 nb21，性价比最高。</div></div>
    <div class="card"><h3 style="margin-top:0">可信度自述</h3>
      <p class="small">本次只有 ${RUNS.length} 次生成、每族 1–2 题，<b>没有统计显著性</b>。专家层是单人复核，非独立盲评；MLLM 评审与人类盲投尚未接入。方法页写明了所有局限——包括 OCR 读不出竖排书法体这类真实翻车。</p>
      <div style="margin-top:10px"><a href="method.html">读方法与局限 →</a></div></div>
  </div>
</div>`;

// ---------- 榜单页 ----------
const famSections = Object.entries(families).map(([k, f]) => `
<div id="${k}" style="margin-top:34px">
  <div class="sec-head"><h2 style="margin:0">${k} · ${esc(f.name)}</h2>
    <span class="small">${f.status === 'expert-scored' ? '专家评分' : f.status} · ${f.rows.reduce((s, r) => s + r.n, 0)} runs</span></div>
  <p class="small" style="margin:6px 0 14px">${esc(f.metric)}${f.rows.some((r) => r.unread) ? ' · <span class="tag warn">该族部分题目的文案是竖排/旋转文字，OCR 无法覆盖，已从文字覆盖率中剔除</span>' : ''}</p>
  <div class="card">${boardTable(f)}</div>
</div>`).join('');

const lbBody = `<div class="wrap" style="padding-top:34px">
  <h1>分族榜单</h1>
  <p class="lede">排序默认按<b>专家分</b>（文字准确性权重最高）。可切"按分数 / 按成本效率"；每行右侧可直接打开该模型在本族的代表作。</p>
  <div class="toolbar">
    <span class="small">排序：</span>
    <span class="tab" data-sort="score" aria-pressed="true">专家分</span>
    <span class="tab" data-sort="value" aria-pressed="false">成本效率（分/美元）</span>
  </div>
  <div class="note">⚠️ pilot：每族 1–2 题 × 1 张图。分数用于理解差异方向，不构成质量定论。</div>
  ${famSections}
  <h2>待接入</h2>
  <div class="card"><p class="small" style="margin:0">Motion 轴（M1 文生视频 / M2 图生视频 / M3 镜头 / M4 物理 / M7 口播对嘴 …）尚未开跑：需要视频自动指标（光流、闪烁、音画对齐）与更长的生成时间预算。设计见 <a href="method.html">方法页</a>。</p></div>
</div>`;

// ---------- 作品墙 ----------
const tiles = RUNS.filter((r) => r.artifact).map((r) => `
<a class="tile" href="run-${r.run_id}.html" data-family="${r.family}">
  <img src="artifacts/${thumb(r.artifact)}" alt="${esc(r.prompt.slice(0, 40))}" loading="lazy"/>
  <div class="meta"><span class="who">${MODEL_LABEL[r.model.model] ?? r.model.model} · ${r.model.provider}</span><span class="score">${f2(r.expert_score)}</span></div>
</a>`).join('');

const galleryBody = `<div class="wrap" style="padding-top:34px">
  <h1>作品墙</h1>
  <p class="lede">所有 ${RUNS.length} 件产物，按任务族筛选。点开进证据页（prompt / 参数 / seed / 成本 / 评审理由），或直接点图放大。</p>
  <div class="toolbar">
    <span class="tab" data-filter="all" aria-pressed="true">全部</span>
    <span class="tab" data-filter="T1" aria-pressed="false">T1 排版海报</span>
    <span class="tab" data-filter="T2" aria-pressed="false">T2 插画/风格</span>
    <span class="tab" data-filter="T3" aria-pressed="false">T3 写实摄影</span>
  </div>
  <div class="gal" id="gal">${tiles}</div>
</div>`;

// ---------- 对比页 ----------
const ids = Object.keys(families.T1.rows.reduce((a, r) => (a[r.id] = 1, a), {}));
const prompts = [...new Set(RUNS.map((r) => r.prompt_id))];
const cmpBody = `<div class="wrap" style="padding-top:34px">
  <h1>并排对比</h1>
  <p class="lede">同一 prompt、同参数，把任意两个模型×通道放在一起看。下方每格里还标注了该 run 的专家分与实扣成本。</p>
  ${prompts.map((pid) => {
    const rs = RUNS.filter((r) => r.prompt_id === pid && r.artifact);
    if (!rs.length) return '';
    return `<div id="${pid}" style="margin-top:30px">
      <div class="sec-head"><h2 style="margin:0">${pid} · ${esc(rs[0].prompt.slice(0, 46))}…</h2><span class="small">${rs.length} 个模型</span></div>
      <div class="gal" style="margin-top:12px">${rs.map((r) => `
        <a class="tile" href="run-${r.run_id}.html">
          <img src="artifacts/${thumb(r.artifact)}" alt="${esc(r.run_id)}" loading="lazy"/>
          <div class="meta"><span class="who">${MODEL_LABEL[r.model.model] ?? r.model.model} · ${r.model.provider}</span><span class="score">${f2(r.expert_score)} · ${usd(r.cost_usd)}</span></div>
        </a>`).join('')}</div>
    </div>`;
  }).join('')}
</div>`;

// ---------- run 证据页 ----------
function runPage(r) {
  const a = r.auto ?? {};
  const detail = (r.text_detail ?? []).map((t) => `<tr><td class="mono">${esc(t.item)}</td>
      <td>${t.hit ? '<span class="tag ok">读到且正确</span>' : (t.cer >= 0.4 ? '<span class="tag warn">OCR 未覆盖</span>' : '<span class="tag bad">读到但写错</span>')}</td>
      <td class="mono small">${esc((t.nearest ?? '').slice(0, 42))}</td></tr>`).join('');
  const rv = r.expert;
  return page({
    title: `${r.run_id} · VisionBench`,
    path: 'leaderboard.html',
    desc: `${MODEL_LABEL[r.model.model] ?? r.model.model} @ ${r.model.provider} · 专家分 ${f2(r.expert_score)} · ${usd(r.cost_usd)} · ${r.prompt.slice(0, 80)}`,
    og: hasShare(r.run_id) ? `assets/share-${r.run_id}.jpg` : `artifacts/${thumb(r.artifact)}`,
    body: `<div class="wrap" style="padding-top:30px">
      <div class="eyebrow">run 证据 · ${r.family} · ${r.prompt_id}</div>
      <h1 style="font-size:clamp(20px,2.4vw,28px)">${esc(r.prompt.slice(0, 60))}${r.prompt.length > 60 ? '…' : ''}</h1>
      <div class="detail">
        <div>
          <a href="artifacts/${full(r.artifact)}" data-lightbox="artifacts/${full(r.artifact)}" data-caption="${esc(r.run_id)}">
            <img src="artifacts/${full(r.artifact)}" alt="${esc(r.run_id)}" style="width:100%;border-radius:12px;border:1px solid var(--line)"/>
          </a>
          <p class="small" style="margin-top:8px">点图放大 · <a href="artifacts/${full(r.artifact)}" download>下载 1600px 版</a> · 原始文件 ${esc(r.artifact)}（${(r.artifact_bytes ?? 0) / 1024 | 0}KB，可由 runner 重建）</p>
        </div>
        <div>
          <div class="card">
            <div class="eyebrow">模型</div>
            <div style="font-size:17px;font-weight:700">${MODEL_LABEL[r.model.model] ?? r.model.model}<span class="prov">${r.model.provider}</span></div>
            <div class="kv" style="margin-top:12px">
              <b>专家分</b><span><b>${f2(r.expert_score)}</b> / 5</span>
              <b>成本</b><span>${usd(r.cost_usd)} <span class="small">(${r.cost_source === 'provider-usage.cost' ? '实扣' : '估算'})</span></span>
              <b>耗时</b><span>${r.latency_s ?? '—'}s</span>
              <b>画幅</b><span>${a.width ?? '?'}×${a.height ?? '?'}</span>
              <b>请求画幅</b><span>${esc(r.params?.aspect_ratio ?? '—')}（偏差 ${a.aspect_dev == null ? '—' : (a.aspect_dev * 100).toFixed(1) + '%'}）</span>
              <b>文字覆盖</b><span>${pct(a.text_coverage)}</span>
              <b>CER</b><span>${a.text_cer == null ? '—' : a.text_cer.toFixed(3)}</span>
              <b>边缘密度</b><span>${a.sharpness == null ? '—' : a.sharpness} <span class="small">（768px 归一化；随内容变化，不作画质用）</span></span>
              <b>SHA256</b><span class="mono small">${esc((r.sha256 ?? '').slice(0, 16))}…</span>
            </div>
          </div>
          ${rv ? `<div class="card" style="margin-top:14px">
            <div class="eyebrow">专家 rubric</div>
            <div class="kv">
              <b>文字准确</b><span>${rv.text_accuracy} / 5</span>
              <b>指令遵循</b><span>${rv.instruction} / 5</span>
              <b>审美</b><span>${rv.aesthetic} / 5</span>
              <b>崩坏</b><span>${rv.artifacts} / 5</span>
            </div>
            <div class="note" style="margin-top:10px">${esc(rv.note)}</div>
            <div class="small" style="margin-top:6px">单人多模态复核 · 非独立盲评（见 <a href="method.html">方法</a>）</div>
          </div>` : ''}
        </div>
      </div>

      <h2>Prompt（可复制）</h2>
      <pre>${esc(r.prompt)}</pre>
      ${detail ? `<h2>文字核对（OCR）</h2><div class="card"><table><thead><tr><th>期望文案</th><th>判定</th><th>最接近的 OCR 行</th></tr></thead><tbody>${detail}</tbody></table></div>` : ''}
      ${r.failures?.length ? `<h2>失败标记</h2><div class="card">${r.failures.map((f) => `<span class="tag warn">${esc(f)}</span>`).join('')}</div>` : ''}
      <h2>复跑</h2>
      <pre>node bench/runner.mjs --prompt ${r.prompt_id} --only ${r.model.id}</pre>
    </div>`,
  });
}

// ---------- 精选页 ----------
const featuredBody = `<div class="wrap" style="padding-top:34px">
  <h1>精选作品</h1>
  <p class="lede">从 ${RUNS.length} 件真实产物里挑出来、值得单独看的集合。每张都附一条分享卡（1200×630），可直接下载发到 X / 小红书 / 即刻。</p>
  ${CUR.collections.map((c) => {
    const items = c.runs.map((id) => RUN_BY_ID.get(id)).filter(Boolean);
    if (!items.length) return '';
    return `<section id="${c.id}" style="margin-top:34px">
      <div class="sec-head">
        <h2 style="margin:0">${esc(c.title)}</h2>
        <span class="small">${items.length} 件</span>
      </div>
      <p class="small" style="margin:6px 0 16px">${esc(c.desc)}</p>
      <div class="gal">${items.map((r) => `
        <a class="tile" href="run-${r.run_id}.html">
          <img src="artifacts/${thumb(r.artifact)}" alt="${esc(r.run_id)}" loading="lazy"/>
          <div class="meta"><span class="who">${MODEL_LABEL[r.model.model] ?? r.model.model} · ${r.model.provider}</span><span class="score">${f2(r.expert_score)} · ${usd(r.cost_usd)}</span></div>
        </a>`).join('')}</div>
      ${hasShare(items[0].run_id) ? `<p class="small" style="margin-top:10px">分享卡：<a href="assets/share-${items[0].run_id}.jpg" download>下載 1200×630</a>${items.slice(1).map((r) => hasShare(r.run_id) ? ` · <a href="assets/share-${r.run_id}.jpg" download>${esc(r.prompt_id)}</a>` : '').join('')}</p>` : ''}
    </section>`;
  }).join('')}
  <h2>怎么用这些作品</h2>
  <div class="card"><ul class="small" style="margin:0">
    <li><b>做选题</b>：同一 prompt 的多模型并排图，本身就是一个可以发的内容（对比图天然有传播力）。</li>
    <li><b>做素材</b>：全部为本项目自建 prompt 生成的产物；使用前请确认各 provider 的商用条款。</li>
    <li><b>做证据</b>：每件都能点进 run 页，看到 prompt、参数、成本、OCR 判定与评审理由——被质疑时直接甩链接。</li>
  </ul></div>
</div>`;

// ---------- 方法页 ----------
const methodBody = `<div class="wrap" style="padding-top:34px">
  <h1>方法与局限</h1>
  <p class="lede">所有分数都能追到 prompt、参数、成本与评审理由。这一页写清怎么做、以及现在还做不到什么。</p>

  <h2>1 · 生成了什么</h2>
  <div class="card"><div class="kv">
    <b>套件</b><span>${esc(LB.suite)}（${prompts.length} 条 prompt，T1 4 条 + T2 1 条 + T3 1 条）</span>
    <b>模型×通道</b><span>${Object.keys(families.T1.rows.reduce((a, r) => (a[r.id] = 1, a), {})).join(' · ')}</span>
    <b>规模</b><span>${RUNS.length} 次生成，每 (模型, prompt) 1 张</span>
    <b>成本</b><span>实扣合计 ${usd(RUNS.reduce((s, r) => s + (r.cost_usd ?? 0), 0))}（fal 走 usage.cost 实扣，Replicate 走账本估算）</span>
  </div></div>

  <h2>2 · 三层评审</h2>
  <div class="grid g3">
    <div class="card"><h3 style="margin-top:0">自动指标（已启用）</h3><ul class="small">
      <li><b>多尺度 OCR</b>：macOS Vision，原图 + 1600/1000/640 三档缩放，合并行去重</li>
      <li><b>形近字归一</b>：巿→市、巳/己→已（保留原始 OCR 供复核）</li>
      <li><b>画幅偏差</b>：实际宽高比与请求的偏差</li>
      <li><b>边缘密度</b>：768px 归一化后的拉普拉斯方差（随内容变化，不作画质用）</li>
    </ul></div>
    <div class="card"><h3 style="margin-top:0">专家 rubric（已启用，单人）</h3><ul class="small">
      <li>文字准确 0.35 · 指令遵循 0.3 · 审美 0.2 · 崩坏 0.15</li>
      <li>逐张复核，理由写进每个 run 页</li>
      <li><b>局限</b>：单人、非盲评、不可复跑 → 只作 v0 占位</li>
    </ul></div>
    <div class="card"><h3 style="margin-top:0">MLLM + 人类盲投（未接入）</h3><ul class="small">
      <li>双家族 MLLM 成对比较（换序一致性过滤）</li>
      <li>Arena 盲投 + 5–8 人专家小组，报告 Krippendorff α</li>
      <li>Bradley–Terry 拟合 + bootstrap CI，样本不足则灰显</li>
    </ul></div>
  </div>

  <h2>3 · 真实翻过的车（都留着）</h2>
  <div class="card">
    <div class="note"><b>OCR 漏读超大字</b>：GPT Image 2 的主标题单字约 200px，原图尺度 Vision 完全读不到；加 640 宽缩放后才读到。→ 已改为多尺度。</div>
    <div class="note"><b>OCR 读不出竖排书法</b>：nb21 的"春风十里不如你"竖排毛笔字，四个尺度 + 双向旋转 + 分区放大都只读出"春"。→ 标记 <span class="tag warn">OCR-UNCOVERED</span> 并从文字分中剔除，不当成模型写错。</div>
    <div class="note"><b>OCR 读不出旋转竖排小字</b>：音乐节海报左下角"早鸟票 199 元起"是 90° 旋转竖排，五个模型都画对了，OCR 只读到"199"。→ 同样归入未覆盖。</div>
    <div class="note"><b>清晰度会骗人（两个层面）</b>：① 原生分辨率下的拉普拉斯方差几乎只是在测量分辨率，所以统一缩到 768px 再算；② 即便归一化后，线稿海报（数字文物那张 11190）也远高于照片，因为边缘本来就多。→ 站上只把它当诊断值，不进任何分数。</div>
    <div class="note"><b>干净文字不代表好排版</b>：T1 五个模型文字覆盖率都是 100%，但专家分从 3.73 到 5.00。→ 这正是必须有人类/MLLM 层的原因。</div>
  </div>

  <h2>4 · 复现</h2>
  <pre># 1) 生成（花钱，先 --dry-run 看价单）
node bench/runner.mjs --dry-run
node bench/runner.mjs --skip-existing

# 2) 打分（多尺度 OCR + 图像统计）
VB_PYTHON=/path/to/python node bench/score.mjs

# 3) 聚合 + 生成站点
node bench/aggregate.mjs && node site/build.mjs</pre>

  <h2>5 · 为什么现在只有图像轴</h2>
  <div class="card"><p class="small" style="margin:0">视频轴（M1–M8）需要光流/闪烁/音画对齐等指标与更长的生成预算，且单条 5s 视频在 $0.03–1.8 之间。设计已完成（见仓库 design/01-methodology.md），待接入。</p></div>
</div>`;

// ---------- 写文件 ----------
writeFileSync(join(HERE, 'index.html'), page({ title: 'VisionBench · 视觉与动画生成能力评测', path: 'index.html', body: indexBody, desc: '同一批 prompt、同样参数、公开成本的视觉生成评测；每条分数可点开原始产物。' }));
writeFileSync(join(HERE, 'leaderboard.html'), page({ title: '分族榜单 · VisionBench', path: 'leaderboard.html', body: lbBody, desc: '按任务族的中文排版/插画/写实能力榜单，含成本与证据。' }));
writeFileSync(join(HERE, 'featured.html'), page({ title: '精选作品 · VisionBench', path: 'featured.html', body: featuredBody, desc: '从 30 件真实产物里挑出的值得看的集合，附可直接分享的 1200×630 卡片。', og: `artifacts/${thumb(RUN_BY_ID.get(CUR.collections[0]?.runs[0])?.artifact)}` }));
writeFileSync(join(HERE, 'gallery.html'), page({ title: '作品墙 · VisionBench', path: 'gallery.html', body: galleryBody, desc: '全部真实产物，可筛选与放大。' }));
writeFileSync(join(HERE, 'compare.html'), page({ title: '并排对比 · VisionBench', path: 'compare.html', body: cmpBody, desc: '同 prompt 多模型并排对比。' }));
writeFileSync(join(HERE, 'method.html'), page({ title: '方法与局限 · VisionBench', path: 'method.html', body: methodBody, desc: '评测方法、打分公式与已知局限。' }));
for (const r of RUNS) writeFileSync(join(HERE, `run-${r.run_id}.html`), runPage(r));
console.log(`生成 ${7 + RUNS.length} 个页面`);
