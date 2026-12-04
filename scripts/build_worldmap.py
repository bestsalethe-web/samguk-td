"""천하 지도·타이틀 배경 후처리: Gemini 원본(1376×768)에서 글자·워터마크 지우고 1280×720 JPG로 저장.
사용: python3 scripts/build_worldmap.py <map.png> <title.png>
"""
import sys
import numpy as np
from PIL import Image, ImageFilter, ImageDraw

S = 1376 / 1280  # 박스 좌표는 1280 기준


def heal(im, boxes, thresh=38, grow=3, radius=6):
    """박스 안의 어두운(글자) 획만 골라 주변색으로 메움(정규화 블러 인페인팅)"""
    a = np.asarray(im).astype(np.float32)
    lum = a.mean(axis=2)
    med = np.asarray(im.convert('L').filter(ImageFilter.MedianFilter(15))).astype(np.float32)
    mask = np.zeros(lum.shape, bool)
    for b in boxes:
        if b[0] == 'band':
            # 기울어진 글자 띠: (x0,y0)-(x1,y1) 선분 주변 폭 w
            _, (bx0, by0), (bx1, by1), w, t = b
            bm = Image.new('L', im.size, 0)
            ImageDraw.Draw(bm).line([(bx0 * S, by0 * S), (bx1 * S, by1 * S)], fill=255, width=int(w * S))
            band = np.asarray(bm) > 0
            mask |= band & ((med - lum) > t)
            continue
        x0, y0, x1, y1 = [int(v * S) for v in b[:4]]
        t = b[4] if len(b) > 4 else thresh
        sub = (med[y0:y1, x0:x1] - lum[y0:y1, x0:x1]) > t
        if len(b) > 5 and b[5] == 'all':
            sub[:] = True
        mask[y0:y1, x0:x1] |= sub
    m = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(grow))
    hole = np.asarray(m).astype(np.float32) / 255
    keep = 1 - hole
    def box(x, r, ax):
        c = np.cumsum(np.pad(x, [(r + 1, r) if i == ax else (0, 0) for i in range(2)], mode='edge'), axis=ax)
        if ax == 0:
            return (c[2 * r + 1:] - c[:-2 * r - 1]) / (2 * r + 1)
        return (c[:, 2 * r + 1:] - c[:, :-2 * r - 1]) / (2 * r + 1)

    def blur(x, r):
        # 상자 블러 3회 ≈ 가우시안
        x = x.astype(np.float32)
        for _ in range(3):
            x = box(box(x, r, 0), r, 1)
        return x
    fill = np.zeros_like(a)
    got = np.zeros(lum.shape, np.float32)
    for r in (radius, radius * 2, radius * 4):
        k = blur(keep, r)
        for c in range(3):
            v = blur(a[..., c] * keep, r) / np.maximum(k, 1e-4)
            fill[..., c] = np.where(got > 0, fill[..., c], v)
        got = np.maximum(got, (k > 0.15).astype(np.float32))
    # 종이 결 살리기: 약한 노이즈
    noise = np.random.default_rng(3).normal(0, 3, a.shape)
    soft = np.asarray(m.filter(ImageFilter.GaussianBlur(1.5))).astype(np.float32)[..., None] / 255
    out = a * (1 - soft) + (fill + noise) * soft
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))


def clone(im, box, dx, dy):
    """워터마크 자리에 옆 영역(dx,dy 만큼 떨어진 곳)을 부드러운 타원 마스크로 덮음"""
    x0, y0, x1, y1 = [int(v * S) for v in box]
    src = im.crop((x0 + int(dx * S), y0 + int(dy * S), x1 + int(dx * S), y1 + int(dy * S)))
    m = Image.new('L', src.size, 0)
    ImageDraw.Draw(m).ellipse((4, 4, src.size[0] - 4, src.size[1] - 4), fill=255)
    im.paste(src, (x0, y0), m.filter(ImageFilter.GaussianBlur(6)))
    return im


def fit(im):
    w, h = im.size
    s = max(1280 / w, 720 / h)
    im = im.resize((round(w * s), round(h * s)), Image.LANCZOS)
    x = (im.width - 1280) // 2
    y = (im.height - 720) // 2
    return im.crop((x, y, x + 1280, y + 720))


if __name__ == '__main__':
    mp = Image.open(sys.argv[1]).convert('RGB')
    mp = heal(mp, [
        ('band', (458, 542), (552, 486), 30, 8),   # Yangtze River
        (618, 535, 712, 560, 12),   # Dongting
        (838, 532, 892, 556, 12),   # Poyang
        (630, 636, 724, 668, 12),   # Dongting 아래
        (668, 610, 730, 636, 12),   # Poyang 아래
        (330, 345, 385, 392, 45),   # 산 속 글자
        (995, 625, 1045, 702, 30),  # 해안 글자
    ])
    mp = clone(mp, (1142, 574, 1198, 632), -70, 0)  # 워터마크
    fit(mp).save('public/ui/worldmap.jpg', quality=88)
    print('map ok')
    if len(sys.argv) > 2:
        tt = Image.open(sys.argv[2]).convert('RGB')
        tt = clone(tt, (1142, 574, 1198, 632), -65, -18)  # 워터마크
        fit(tt).save('public/ui/title_bg.jpg', quality=88)
        print('title ok')
