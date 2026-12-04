"""맵 배경 혼합안: python3 scripts/build_maps_ai.py [1-1 1-2 1-3] → public/maps/*.png

build_maps.py 의 배치(길·부지·성벽·깃발·장식 좌표)는 그대로 쓰고,
바닥 질감·나무·초가/기와집·천막·바위·조밭만 AI 원본 그림(scripts/map_art/)으로 바꿔 그린다.
- 길·부지 좌표는 stages/*.json 그대로 → 경로 가독성·밸런스 영향 없음
- 원본: Gemini 생성(마젠타 배경 2행×4열 시트 2장 + 바닥 질감 + 조밭 질감)
  trees.png  1행: 둥근 나무, 둥근 나무2, 뽕나무, 뽕나무2 / 2행: 버드나무, 버드나무2, 복사나무, 복사나무2
  props.png  (3행) 1행: 초가, 초가2, 기와집, 불탄 초가 / 2행: 흰 천막, 누런 천막, 큰 바위, 작은 바위들 / 3행: 예비
  ground.png 풀밭 질감(16:9), field.png 조밭 질감(정사각)
필요: Python 3 + numpy + Pillow
"""
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_maps as bm  # noqa: E402
from build_maps import H, S, W, P, mask_img  # noqa: E402

ART = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'map_art')


def key_magenta(a):
    r, g, b = a[..., 0].astype(int), a[..., 1].astype(int), a[..., 2].astype(int)
    mag = (r - g) + (b - g) - abs(r - b)
    alpha = np.clip((180 - mag) / 90.0, 0, 1)
    out = a.astype(float)
    lim = out[..., 1] + 25
    fix = (alpha < 1) | (mag > 20)
    out[..., 0] = np.where(fix, np.minimum(out[..., 0], np.maximum(lim, out[..., 0] * alpha)), out[..., 0])
    out[..., 2] = np.where(fix, np.minimum(out[..., 2], np.maximum(lim, out[..., 2] * alpha)), out[..., 2])
    return out.astype(np.uint8), (alpha * 255).astype(np.uint8)


def load_sheet(name, rows=2, cols=4, keep_pink=()):
    """2×4 시트 → 칸별 투명 RGBA(불투명 영역에 딱 맞게 자름)"""
    a = np.array(Image.open(os.path.join(ART, name)).convert('RGB'))
    rgb, al = key_magenta(a)
    al = np.where(al < 40, 0, al).astype(np.uint8)
    h, w = al.shape
    out = []
    for r in range(rows):
        for c in range(cols):
            y0, y1, x0, x1 = h * r // rows, h * (r + 1) // rows, w * c // cols, w * (c + 1) // cols
            sub = al[y0:y1, x0:x1]
            ys, xs = np.where(sub > 128)
            if len(ys) == 0:
                out.append(None)
                continue
            by0, by1, bx0, bx1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
            cell = rgb[y0:y1, x0:x1].astype(int)
            if r * cols + c not in keep_pink:  # 마젠타 성분 제거(버드나무 가지 사이 분홍 번짐)
                m = np.clip(np.minimum(cell[..., 0] - cell[..., 1], cell[..., 2] - cell[..., 1]), 0, None)
                cell[..., 0] -= m
                cell[..., 2] -= m
            img = np.dstack([cell.astype(np.uint8), sub])[by0:by1, bx0:bx1]
            out.append(Image.fromarray(img, 'RGBA'))
    return out


TREES = PROPS = GROUND = FIELD = None


def assets():
    global TREES, PROPS, GROUND, FIELD
    if TREES is None:
        TREES = load_sheet('trees.png', keep_pink=(6, 7))
        PROPS = load_sheet('props.png', rows=3)
        g = Image.open(os.path.join(ART, 'ground.png')).convert('RGB')
        GROUND = np.asarray(g.resize((W * S, H * S), Image.LANCZOS), np.float32)
        FIELD = Image.open(os.path.join(ART, 'field.png')).convert('RGB')


def paste(p, img, x, y_bottom, width=None, height=None):
    """스프라이트를 (x, y_bottom) 하단 중앙 기준으로 2배 캔버스에 합성"""
    if img is None:
        return
    if width:
        sc = width * S / img.width
    else:
        sc = height * S / img.height
    g = img.resize((max(1, round(img.width * sc)), max(1, round(img.height * sc))), Image.LANCZOS)
    x0 = round(x * S - g.width / 2)
    y0 = round(y_bottom * S - g.height)
    arr = np.asarray(g, np.float32)
    ax0, ay0 = max(0, x0), max(0, y0)
    ax1, ay1 = min(W * S, x0 + g.width), min(H * S, y0 + g.height)
    if ax1 <= ax0 or ay1 <= ay0:
        return
    sub = arr[ay0 - y0:ay1 - y0, ax0 - x0:ax1 - x0]
    a = sub[..., 3:4] / 255
    p.base[ay0:ay1, ax0:ax1] = p.base[ay0:ay1, ax0:ax1] * (1 - a) + sub[..., :3] * a


# ── Painter 덮어쓰기 ──
def ground(self, tint):
    assets()
    self.base[:] = GROUND
    # 한지 바탕과 어울리게 약간 밝히고 채도 낮춤
    gray = self.base.mean(axis=2, keepdims=True)
    self.base[:] = gray + (self.base - gray) * 0.85
    self.base[:] = self.base * 0.92 + 255 * 0.08
    yy, xx = np.mgrid[0:H * S, 0:W * S].astype(np.float32)
    self.base *= (1.03 - 0.06 * (xx / (W * S) * 0.5 + yy / (H * S) * 0.5))[..., None]
    if tint:
        bm.blend(self.base, tint[0], np.full((H * S, W * S), tint[1], np.float32))


TREE_IDX = {'round': (0, 1), 'mulberry': (1, 2, 3), 'willow': (4, 5), 'peach': (6, 7)}


def tree(self, x, y, size=1.0, kind='round'):
    r = 22 * size
    self.shadow(x + 4, y + 2, r * 1.15, r * 0.5, 0.3, dx=12, dy=5)
    i = self.rng.choice(TREE_IDX.get(kind, (0, 1)))
    paste(self, TREES[i], x, y + 4, height=r * 2.9)


def house(self, x, y, w=54, d_=34, h=22, roof='straw', burnt=False, wall=None):
    self.shadow(x + w * 0.25, y + 6, w * 0.65, d_ * 0.5, 0.3, dx=14, dy=8)
    i = 3 if burnt else (2 if roof == 'tile' else self.rng.choice((0, 1)))
    paste(self, PROPS[i], x, y + 6, width=w * 1.35)
    self.decor_area += w * (h + d_)


def tent(self, x, y, col=(225, 214, 190), w=40):
    self.shadow(x + 8, y + 2, w * 0.55, 8, 0.28)
    yellow = col[2] < 160
    paste(self, PROPS[5 if yellow else 4], x, y + 4, width=w * 1.3)
    self.decor_area += w * w * 0.5


def rock(self, x, y, r=12):
    self.shadow(x + 4, y + 3, r, r * 0.5, 0.25)
    paste(self, PROPS[6 if r >= 14 else 7], x, y + r * 0.3, width=r * 2.6)


def field(self, x, y, w, h, angle_rows=0):
    sk = h * 0.35
    poly = [(x, y), (x + w, y), (x + w - sk, y + h), (x - sk, y + h)]
    m = mask_img()
    ImageDraw.Draw(m).polygon([P(*q) for q in poly], fill=255)
    m = m.filter(ImageFilter.GaussianBlur(1.2 * S))
    bb = m.getbbox()
    if not bb:
        return
    x0, y0, x1, y1 = bb
    tex = FIELD.resize((max(x1 - x0, 1), max(y1 - y0, 1)), Image.LANCZOS)
    t = np.asarray(tex, np.float32)
    a = np.asarray(m.crop(bb), np.float32)[..., None] / 255 * 0.92
    sub = self.base[y0:y1, x0:x1]
    sub[:] = sub * (1 - a) + t * a
    ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    bm.ink_line(ImageDraw.Draw(ink), poly + [poly[0]], 1.3, 5, alpha=120)
    self.paste_ink(ink, 0.4)
    self.decor_area += w * h


def tufts(self, n, seed):
    """AI 바닥 질감에 풀 무늬가 있어 먹 풀포기는 절반만"""
    return ORIG_TUFTS(self, n // 2, seed)


ORIG_TUFTS = bm.Painter.tufts
bm.Painter.ground = ground
bm.Painter.tree = tree
bm.Painter.house = house
bm.Painter.tent = tent
bm.Painter.rock = rock
bm.Painter.field = field
bm.Painter.tufts = tufts

if __name__ == '__main__':
    bm.main()
