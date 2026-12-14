#!/usr/bin/env python3
"""从 bench/runs 的原始产物生成站点用图：
   site/artifacts/<base>-thumb.jpg  640px  列表/作品墙
   site/artifacts/<base>-full.jpg  1600px 证据页/灯箱
原始产物（PNG/WebP，体积大）不进仓库，可由 runner 复跑重建。
"""
import glob, json, os
from PIL import Image

OUT = 'site/artifacts'
os.makedirs(OUT, exist_ok=True)
IMG = ('.png', '.jpg', '.jpeg', '.webp')
count = 0
for d in sorted(glob.glob('bench/runs/*/')):
    files = [f for f in glob.glob(d + '*') if os.path.splitext(f)[1].lower() in IMG]
    if not files:
        continue
    src = files[0]
    base = os.path.basename(d.rstrip('/'))
    im = Image.open(src).convert('RGB')
    for suffix, size in (('-thumb', 640), ('-full', 1600)):
        im2 = im.copy()
        im2.thumbnail((size, size), Image.LANCZOS)
        im2.save(os.path.join(OUT, base + suffix + '.jpg'), quality=82, optimize=True, progressive=True)
        count += 1
print(json.dumps({'ok': True, 'images': count}))
