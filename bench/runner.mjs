#!/usr/bin/env node
/**
 * VisionBench runner v0
 *
 * 复用 image-forge 的 CLI 作为执行器（同一套 registry / 参数校验 / 价格 / 账本），
 * 把每次生成结果落成 run manifest：bench/runs/<run_id>/run.json
 *
 * 用法：
 *   node bench/runner.mjs --dry-run          # 只出价单，不调用 API
 *   node bench/runner.mjs                    # 真实执行（花钱）
 *   node bench/runner.mjs --only nb21-fal    # 只跑某个 config
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, appendFileSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const SKILL = join(ROOT, '..', 'image-forge', 'scripts', 'gen-image.mjs');   // 复用 image-forge
const SUITE = JSON.parse(readFileSync(join(HERE, 'prompts', 'still-v1.json'), 'utf8'));
const CONFIGS = JSON.parse(readFileSync(join(HERE, 'configs.json'), 'utf8')).configs;

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i > -1 ? argv[i + 1] : d; };
const DRY = argv.includes('--dry-run');
const ONLY = opt('--only', null);          // 只跑某个 config
const ONLY_PROMPT = opt('--prompt', null); // 只跑某个 prompt（逗号分隔）
const SKIP_EXISTING = argv.includes('--skip-existing');
const RUNS = join(HERE, 'runs');
mkdirSync(RUNS, { recursive: true });

const num = (s) => Number((String(s).match(/估算 \$([0-9.]+)/) || [])[1] ?? 0);

let planned = 0;
const tasks = [];
for (const cfg of CONFIGS) {
  if (ONLY && cfg.id !== ONLY) continue;
  for (const p of SUITE.prompts) {
    if (ONLY_PROMPT && !ONLY_PROMPT.split(',').includes(p.id)) continue;
    if (SKIP_EXISTING && existsSync(join(RUNS, `${SUITE.suite}-${p.id}-${cfg.id}`, 'run.json'))) continue;
    const runId = `${SUITE.suite}-${p.id}-${cfg.id}`;
    const outDir = join(RUNS, runId);
    const shape = cfg.size_map
      ? ['--size', cfg.size_map[p.aspect] ?? '1024x1024']
      : ['--aspect', p.aspect];
    const args = [SKILL, '--model', cfg.model, '--provider', cfg.provider, '--prompt', p.prompt, ...shape, ...cfg.extra];
    if (DRY) args.push('--dry-run');
    else args.push('--out', join(outDir, 'artifact.png')); // 扩展名由 CLI 按返回格式改写
    planned++;
    tasks.push({ cfg, p, runId, outDir, args });
  }
}

if (DRY) {
  let total = 0;
  console.log('📋 价单（dry-run，不调用 API）');
  console.log('| run | 估价 |');
  console.log('|---|---|');
  for (const t of tasks) {
    const r = spawnSync(process.execPath, t.args, { encoding: 'utf8' });
    const ok = r.status === 0;
    const est = ok ? num(r.stdout) : NaN;
    if (ok) total += est;
    console.log(`| ${t.runId} | ${ok ? '$' + est.toFixed(4) : '❌ ' + (r.stderr || '').trim().slice(0, 60)} |`);
  }
  console.log(`\n合计：${tasks.length} runs ≈ $${total.toFixed(2)}`);
  process.exit(0);
}

// 真实执行
const ledger = join(ROOT, '..', 'image-forge', 'scripts', 'gen-log.jsonl');
const ledgerCount = () => existsSync(ledger) ? readFileSync(ledger, 'utf8').split('\n').filter(Boolean).length : 0;

let okN = 0, failN = 0, spent = 0;
for (const t of tasks) {
  mkdirSync(t.outDir, { recursive: true });
  const before = ledgerCount();
  const started = Date.now();
  const r = spawnSync(process.execPath, t.args, { encoding: 'utf8' });
  const secs = Math.round((Date.now() - started) / 1000);
  const out = (r.stdout || '') + (r.stderr || '');
  // 从账本读这次的真实成本（image-forge 记录 actual_usd）
  let entry = null;
  try {
    const lines = readFileSync(ledger, 'utf8').split('\n').filter(Boolean);
    if (lines.length > before) entry = JSON.parse(lines[lines.length - 1]);
  } catch { /* ignore */ }
  const cost = entry?.actual_usd ?? entry?.est_usd ?? 0;
  const IMG_EXT = ['.png', '.jpg', '.jpeg', '.webp'];
  const artifactFile = existsSync(t.outDir)
    ? readdirSync(t.outDir).find((f) => IMG_EXT.some((e) => f.toLowerCase().endsWith(e)) && f !== 'thumb.jpg')
    : null;
  const artifact = artifactFile ?? null;
  const manifest = {
    run_id: t.runId, schema_version: 1, axis: 'still', task_family: t.p.family,
    prompt_id: t.p.id, prompt_version: SUITE.version, prompt: t.p.prompt,
    expected_text: t.p.expected_text, seed: null,
    params: { aspect_ratio: t.p.aspect, resolution: '1K', extra: t.cfg.extra },
    model: { id: t.cfg.id, model: t.cfg.model, provider: t.cfg.provider },
    requested_at: new Date().toISOString(),
    latency_s: secs,
    cost_usd: Number(cost) || 0,
    cost_source: entry?.actual_usd != null ? 'provider-usage.cost' : 'estimate',
    artifacts: artifact ? [{ path: artifact, bytes: statSync(join(t.outDir, artifact)).size, sha256: null }] : [],
    status: r.status === 0 && artifact ? 'ok' : 'error',
    error: r.status === 0 ? null : out.trim().split('\n').slice(-3).join(' | '),
  };
  writeFileSync(join(t.outDir, 'run.json'), JSON.stringify(manifest, null, 2) + '\n');
  appendFileSync(join(RUNS, 'index.jsonl'), JSON.stringify({ run_id: manifest.run_id, status: manifest.status, cost_usd: manifest.cost_usd, latency_s: secs }) + '\n');
  if (manifest.status === 'ok') okN++; else failN++;
  spent += manifest.cost_usd;
  console.log(`${manifest.status === 'ok' ? '✅' : '❌'} ${manifest.run_id}  ${secs}s  $${manifest.cost_usd.toFixed(4)}`);
}
console.log(`\n完成：${okN} 成功 / ${failN} 失败，实扣合计 $${spent.toFixed(4)}`);
