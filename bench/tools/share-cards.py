#!/usr/bin/env python3
"""生成分享卡（1200x630，OG/社交图）：作品 + 模型 + 成本 + 专家分。
输出 site/assets/share-<run_id>.jpg
"""
import glob, json, os
from PIL import Image, ImageDraw, ImageFont

BG = (10, 14, 21); FG = (230, 236, 245); DIM = (143, 162, 186)
CY = (79, 216, 240); GR = (142, 224, 90)
FB = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
FR = '/System/Library/Fonts/Supplemental/Arial.ttf'
# 中文必须用带 CJK 字形的字体，否则渲染成豆腐块（Arial 没有中文字形）
CJK = '/System/Library/Fonts/Hiragino Sans GB.ttc'
CJK_B = '/System/Library/Fonts/STHeiti Medium.ttc'

def font_cjk(size, bold=False):
    path = CJK_B if bold else CJK
    try:
        return ImageFont.truetype(path, size, index=0)
    except Exception:
        return ImageFont.truetype('/Library/Fonts/Arial Unicode.ttf', size)
MODEL = {'nb21': 'Nano Banana 2.1', 'grok2': 'Grok 2 Image', 'gpt2': 'GPT Image 2', 'flare': 'Flux / Flare'}

runs = {r['run_id']: r for r in json.load(open('site/data/runs.json'))}
cur = json.load(open('bench/curation.json'))
out_dir = 'site/assets'
os.makedirs(out_dir, exist_ok=True)
made = 0
for coll in cur['collections']:
    for rid in coll['runs']:
        r = runs.get(rid)
        if not r or not r.get('artifact'):
            continue
        p = f'site/artifacts/{os.path.splitext(r["artifact"])[0]}-full.jpg'
        if not os.path.exists(p):
            continue
        W, H = 1200, 630
        card = Image.new('RGB', (W, H), BG)
        d = ImageDraw.Draw(card)
        # 左侧作品（保持比例，cover 裁切）
        art = Image.open(p).convert('RGB')
        box_w, box_h = 560, H
        scale = max(box_w / art.width, box_h / art.height)
        art2 = art.resize((int(art.width * scale) + 1, int(art.height * scale) + 1), Image.LANCZOS)
        left = (art2.width - box_w) // 2
        top = (art2.height - box_h) // 2
        card.paste(art2.crop((left, top, left + box_w, top + box_h)), (0, 0))
        # 右侧文字
        x = 610
        d.text((x, 70), 'VisionBench', font=ImageFont.truetype(FB, 30), fill=CY)
        d.text((x, 108), '真实生成 · 公开成本 · 可点开证据', font=font_cjk(17), fill=DIM)
        title = coll['title']
        f = font_cjk(34, bold=True)
        # 简易换行
        words = [title[i:i + 11] for i in range(0, len(title), 11)]
        y = 190
        for w in words[:2]:
            d.text((x, y), w, font=f, fill=FG); y += 44
        d.text((x, y + 14), f'{MODEL.get(r["model"]["model"], r["model"]["model"])} · {r["model"]["provider"]}', font=ImageFont.truetype(FB, 24), fill=FG)
        y2 = y + 62
        d.text((x, y2), f'专家分 {r["expert_score"]:.2f} / 5', font=font_cjk(20), fill=GR)
        d.text((x, y2 + 32), f'实扣 ${r["cost_usd"]:.4f} · {r["latency_s"]}s', font=font_cjk(20), fill=DIM)
        d.text((x, y2 + 64), f'prompt: {r["prompt_id"]}', font=ImageFont.truetype(FR, 17), fill=DIM)
        d.text((x, H - 70), 'x-rush.github.io/visionbench', font=ImageFont.truetype(FR, 17), fill=CY)
        out = f'{out_dir}/share-{rid}.jpg'
        card.save(out, quality=88, optimize=True, progressive=True)
        made += 1
print(json.dumps({'ok': True, 'cards': made}))
