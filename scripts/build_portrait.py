"""튜토리얼 화자 초상: Gemini 원본(마젠타 배경) → 배경 제거·얼굴 중심 정사각 자르기 → public/ui/advisor_jian_yong.png
사용: python3 scripts/build_portrait.py
"""
from PIL import Image
import numpy as np

SRC = 'scripts/ui_art/jian_yong_raw.png'
OUT = 'public/ui/advisor_jian_yong.png'
SIZE = 192
# 얼굴·어깨 중심 자르기(원본 1024 기준 x0, y0, 변 길이)
CROP = (152, 40, 720)

im = Image.open(SRC).convert('RGBA')
a = np.asarray(im).astype(np.float32)
r, g, b = a[..., 0], a[..., 1], a[..., 2]
# 마젠타 정도: R·B 높고 G 낮음
mag = np.clip(((r + b) / 2 - g - 60) / 80, 0, 1)
alpha = (1 - mag) * 255
# 가장자리 분홍 번짐 제거: 마젠타 성분만큼 R·B를 G 쪽으로 당김
k = mag[..., None]
rgb = a[..., :3]
gray = np.stack([g, g, g], -1)
rgb = rgb * (1 - k) + gray * k
out = np.dstack([rgb, alpha]).clip(0, 255).astype(np.uint8)
img = Image.fromarray(out, 'RGBA')
x0, y0, s = CROP
img = img.crop((x0, y0, x0 + s, y0 + s)).resize((SIZE, SIZE), Image.LANCZOS)
img.save(OUT, optimize=True)
print(OUT, img.size)
