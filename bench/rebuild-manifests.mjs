#!/usr/bin/env node
/**
 * 从磁盘上已有的产物重建 manifest（不调用 API、不花钱）。
 * 用途：修正 runner 早期的产物检测 bug，或对已跑完的批次重新归档。
 */
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNS = join(HERE, 'runs');
const SUITE = JSON.parse(readFileSync(join(HERE, 'prompts', 'still-v1.json'), 'utf8'));
const CONFIGS = JSON.parse(readFileSync(join(HERE, 'configs.json'), 'utf8')).configs;
const LEDGER = join(HERE, '..', '..', 'image-forge', 'scripts', 'gen-log.jsonl');
const IMG = ['.png', '.jpg', '.jpeg', '.webp'];

const ledger = existsSync(LEDGER) ? readFileSync(LEDGER, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];

let n = 0;
for (const cfg of CONFIGS) {
  for (const p of SUITE.prompts) {
    const runId = `${SUITE.suite}-${p.id}-${cfg.id}`;
    const dir = join(RUNS, runId);
    const file = existsSync(dir) ? readdirSync(dir).find((f) => IMG.some((e) => f.toLowerCase().endsWith(e))) : null;
    if (!file) { console.log('skip (无产物)', runId); continue; }
    const path = join(dir, file);
    const sha = createHash('sha256').update(readFileSync(path)).digest('hex');
    // 从账本按「同通道 + 同模型 + 时间最接近产物 mtime」匹配一次记录，取真实成本与耗时
    // （image-forge 的账本不记录 prompt 全文，且 20 次调用间隔约 10-40s，用时间最近最可靠）
    const mtime = statSync(path).mtimeMs;
    const candidates = ledger.filter((e) => e.model === cfg.model && e.channel === cfg.provider);
    const rec = candidates
      .map((e) => ({ e, dt: Math.abs(new Date(e.ts).getTime() + (e.secs ? 0 : 0) - mtime) }))
      .filter((x) => x.dt < 15 * 60 * 1000)
      .sort((a, b) => a.dt - b.dt)[0]?.e ?? null;
    const manifest = {
      run_id: runId, schema_version: 1, axis: 'still', task_family: p.family,
      prompt_id: p.id, prompt_version: SUITE.version, prompt: p.prompt,
      expected_text: p.expected_text, seed: rec?.seed ?? null,
      params: { aspect_ratio: p.aspect, resolution: '1K', extra: cfg.extra },
      model: { id: cfg.id, model: cfg.model, provider: cfg.provider },
      requested_at: rec?.ts ?? statSync(path).mtime.toISOString(),
      latency_s: rec?.secs ?? null,
      cost_usd: rec?.actual_usd ?? rec?.est_usd ?? null,
      cost_source: rec?.actual_usd != null ? 'provider-usage.cost' : 'estimate',
      artifacts: [{ path: file, bytes: statSync(path).size, sha256: sha }],
      status: 'ok', error: null,
    };
    writeFileSync(join(dir, 'run.json'), JSON.stringify(manifest, null, 2) + '\n');
    n++;
  }
}
console.log(`重建 ${n} 个 manifest`);
