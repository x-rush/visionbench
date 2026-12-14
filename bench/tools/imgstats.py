#!/usr/bin/env python3
"""图像客观统计：清晰度（拉普拉斯方差）、亮度、对比度、饱和度。
用于 VisionBench 的自动指标层（不依赖任何模型）。输出 JSON 到 stdout。
"""
import json, sys, os
import numpy as np
from PIL import Image

def stats(path):
    im = Image.open(path).convert('RGB')
    # 统一缩到 768 长边再算清晰度：清晰度对分辨率极其敏感，
    # 不归一化就会把"分辨率高"误读成"画质好"（本次 pilot 已踩过）。
    target = 768
    if max(im.size) > target:
        r = target / max(im.size)
        im = im.resize((max(1, round(im.width * r)), max(1, round(im.height * r))), Image.LANCZOS)
    g = np.asarray(im.convert('L'), dtype=np.float32)
    # 拉普拉斯卷积（4 邻域）
    lap = np.abs(
        4 * g[1:-1, 1:-1]
        - g[:-2, 1:-1] - g[2:, 1:-1] - g[1:-1, :-2] - g[1:-1, 2:]
    )
    rgb = np.asarray(im, dtype=np.float32) / 255.0
    sat = float(np.mean(rgb.max(axis=2) - rgb.min(axis=2)))
    return {
        'width': im.width, 'height': im.height,
        'sharpness': round(float(lap.var()), 2),
        'brightness': round(float(g.mean()), 2),
        'contrast': round(float(g.std()), 2),
        'saturation': round(sat, 3),
        'bytes': os.path.getsize(path),
    }

if __name__ == '__main__':
    out = {}
    for p in sys.argv[1:]:
        try:
            out[p] = stats(p)
        except Exception as e:
            out[p] = {'error': str(e)}
    print(json.dumps(out))
