"""오프닝 컷 그림 후처리: Gemini 원본(2752×1536 또는 1376×768)에서 오른쪽 아래 워터마크를 지우고
1600×900 JPG(public/ui/intro_<n>.jpg)로 저장.
사용: python3 scripts/build_intro.py <cut1.png> <cut2.png> <cut3.png> <cut4.png>
원본 보관: art_ref/ui_bg/intro_<n>_src.png (project-files)
"""
import os
import sys
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(__file__))
from build_worldmap import heal, S as HEAL_S  # noqa: E402

# 컷별로 지울 글자 영역(원본 2752×1536 기준 픽셀). 3컷: 방문에 Gemini가 한글을 써 넣음 → 먹 얼룩만 남김
TEXT_BOXES = {
    3: [(2262, 560, 2400, 622), (2420, 510, 2570, 630), (2600, 478, 2752, 600)],
}

OUT_W, OUT_H = 1600, 900
# 워터마크(별 모양) 위치: 원본 폭·높이 대비 비율
WM = (0.9375, 0.888, 0.982, 0.966)
SHIFT = -0.06  # 왼쪽으로 이만큼 떨어진 영역을 복제해 덮음


def unmark(im):
    w, h = im.size
    x0, y0, x1, y1 = int(WM[0] * w), int(WM[1] * h), int(WM[2] * w), int(WM[3] * h)
    dx = int(SHIFT * w)
    src = im.crop((x0 + dx, y0, x1 + dx, y1))
    m = Image.new('L', src.size, 0)
    pad = max(4, src.size[0] // 14)
    ImageDraw.Draw(m).ellipse((pad, pad, src.size[0] - pad, src.size[1] - pad), fill=255)
    im.paste(src, (x0, y0), m.filter(ImageFilter.GaussianBlur(pad)))
    return im


def fit(im):
    w, h = im.size
    s = max(OUT_W / w, OUT_H / h)
    im = im.resize((round(w * s), round(h * s)), Image.LANCZOS)
    x = (im.width - OUT_W) // 2
    y = (im.height - OUT_H) // 2
    return im.crop((x, y, x + OUT_W, y + OUT_H))


if __name__ == '__main__':
    for i, p in enumerate(sys.argv[1:], 1):
        im = Image.open(p).convert('RGB')
        k = im.size[0] / 2752
        boxes = [tuple(v * k / HEAL_S for v in b) + (22,) for b in TEXT_BOXES.get(i, [])]
        if boxes:
            im = heal(im, boxes, grow=9, radius=14)
        im = unmark(im)
        fit(im).save(f'public/ui/intro_{i}.jpg', quality=86, optimize=True)
        print(f'intro_{i} ok')
