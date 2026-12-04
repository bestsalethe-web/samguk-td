"""맵 배경 v2(품질 개선판): python3 scripts/build_maps_v2.py [1-1 1-2 1-3] → public/maps/*.png

build_maps.py(배치·좌표) + build_maps_ai.py(AI 나무·집·천막·바위·바닥 질감)를 그대로 쓰고 다음을 다시 그린다.
- 길: 모서리를 둥글게(반경 44px) + 가운데 밝고 가장자리 어두운 다진 흙 + 자갈·바퀴 자국 + 둑 그림자(광원 좌상단)
      + 가장자리 풀 섶. 적 이동 경로(좌표)는 그대로라 모서리 안쪽으로 최대 약 13px 비켜도 길 폭(72px) 안
- 부지: 다듬은 돌을 쌓은 원형 석축(윗면 돌 이음·옆면 단·이끼)
- 바닥: AI 풀밭 질감을 원본 해상도로 반복(확대로 인한 흐림 제거) + 넓은 풀밭/마른땅 얼룩 + 들꽃
- 장식: 화면 가장자리 숲띠·나무 무리·덤불을 늘리고, 모든 세움 장식은 아래쪽(y)이 큰 것을 나중에 그려 앞뒤 겹침을 맞춤
- 개울: 모래 둑 + 물빛 그라데이션 + 갈대
- 지형지물(scripts/map_terrain.py): 언덕·연못·맨땅(길보다 먼저) + 덤불·어린나무·억새·바위 무더기·그루터기
  + 스테이지별 소품(1-1 우물·짚단·수레·울타리·대숲·비석 / 1-2 불탄 자리·부서진 수레·창·잔해 / 1-3 진영 바닥·모닥불·창·잔해)
- 마무리: 축소 후 선명화
경로·부지·오브젝트 좌표는 public/data/stages/*.json 그대로(밸런스 영향 없음).
필요: Python 3 + numpy + Pillow
"""
import math
import os
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_maps as bm  # noqa: E402
import build_maps_ai as ai  # noqa: E402  (AI 스프라이트 덮어쓰기 적용)
import map_terrain as mt  # noqa: E402  (지형지물)
from build_maps import H, P, PAL, ROAD_W, S, W, mask_img  # noqa: E402

Painter = bm.Painter
R_CORNER = 44


# ───────────────────────── 기하 ─────────────────────────
def smooth_path(pts, r=R_CORNER, step=4):
    """꺾인 선 → 모서리 원호(반경 r)로 다듬은 촘촘한 점열"""
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        a, b, c = pts[i - 1], pts[i], pts[i + 1]
        l1 = math.hypot(b[0] - a[0], b[1] - a[1])
        l2 = math.hypot(c[0] - b[0], c[1] - b[1])
        rr = min(r, l1 / 2, l2 / 2)
        p1 = (b[0] + (a[0] - b[0]) * rr / l1, b[1] + (a[1] - b[1]) * rr / l1)
        p2 = (b[0] + (c[0] - b[0]) * rr / l2, b[1] + (c[1] - b[1]) * rr / l2)
        out.append(p1)
        for k in range(1, 12):  # 2차 베지어(원호 근사)
            t = k / 12
            out.append(((1 - t) ** 2 * p1[0] + 2 * (1 - t) * t * b[0] + t * t * p2[0], (1 - t) ** 2 * p1[1] + 2 * (1 - t) * t * b[1] + t * t * p2[1]))
        out.append(p2)
    out.append(pts[-1])
    # 일정 간격으로 다시 찍기
    res = [out[0]]
    acc = 0.0
    for (x1, y1), (x2, y2) in zip(out, out[1:]):
        L = math.hypot(x2 - x1, y2 - y1)
        if L == 0:
            continue
        d = step - acc
        while d <= L:
            res.append((x1 + (x2 - x1) * d / L, y1 + (y2 - y1) * d / L))
            d += step
        acc = L - (d - step)
    res.append(out[-1])
    return res


def offset_line(pts, off):
    res = []
    for i, (x, y) in enumerate(pts):
        a = pts[max(0, i - 1)]
        b = pts[min(len(pts) - 1, i + 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dy) or 1
        res.append((x - dy / L * off, y + dx / L * off))
    return res


def arr(m):
    return np.asarray(m, np.float32) / 255.0


def shift(a, dx, dy):
    out = np.zeros_like(a)
    h, w = a.shape
    xs, xd = (0, dx) if dx >= 0 else (-dx, 0)
    ys, yd = (0, dy) if dy >= 0 else (-dy, 0)
    out[yd:h - ys if ys else h, xd:w - xs if xs else w] = a[ys:h - yd if yd else h, xs:w - xd if xd else w]
    return out


# ───────────────────────── 바닥 ─────────────────────────
def ground(self, tint):
    ai.assets()
    src = Image.open(os.path.join(ai.ART, 'ground.png')).convert('RGB')
    tw = 700 * S  # 화면 700px 폭으로 반복(원본 해상도 근처 → 선명)
    th = round(src.height * tw / src.width)
    t = src.resize((tw, th), Image.LANCZOS)
    # 거울 반복으로 이음매 제거
    tile = Image.new('RGB', (tw * 2, th * 2))
    tile.paste(t, (0, 0))
    tile.paste(t.transpose(Image.FLIP_LEFT_RIGHT), (tw, 0))
    tile.paste(t.transpose(Image.FLIP_TOP_BOTTOM), (0, th))
    tile.paste(t.transpose(Image.ROTATE_180), (tw, th))
    big = Image.new('RGB', (W * S, H * S))
    for yy in range(-th // 4, H * S, th * 2):
        for xx in range(-tw // 3, W * S, tw * 2):
            big.paste(tile, (xx, yy))
    b = self.base
    b[:] = np.asarray(big, np.float32)
    gray = b.mean(axis=2, keepdims=True)
    b[:] = gray + (b - gray) * 0.95
    # 넓은 얼룩: 짙은 풀밭 / 마른 땅
    lush = np.clip((bm.noise(W * S, H * S, 320 * S, self.seed + 40, 3) - 0.45) * 2.2, 0, 1)
    dry = np.clip((bm.noise(W * S, H * S, 260 * S, self.seed + 41, 3) - 0.6) * 2.5, 0, 1)
    bm.blend(b, (118, 138, 84), lush * 0.32)
    bm.blend(b, (198, 180, 136), dry * 0.28)
    # 한지 결
    grain = bm.noise(W * S, H * S, 3 * S, self.seed + 42, 2)
    b *= (0.965 + grain[..., None] * 0.07)
    yy, xx = np.mgrid[0:H * S, 0:W * S].astype(np.float32)
    b *= (1.04 - 0.08 * (xx / (W * S) * 0.5 + yy / (H * S) * 0.5))[..., None]
    if tint:
        bm.blend(b, tint[0], np.full((H * S, W * S), tint[1], np.float32))
    self.queue = []
    self.road_mask = None


def flowers(self, n, seed, colors=((236, 232, 214), (226, 196, 92), (226, 160, 170))):
    rng = random.Random(seed)
    ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(ink)
    k = 0
    for _ in range(n * 8):
        if k >= n:
            break
        x, y = rng.uniform(10, W - 10), rng.uniform(56, H - 6)
        if not self.free(x, y, -30):
            continue
        k += 1
        c = rng.choice(colors)
        for j in range(rng.randint(2, 5)):
            px, py = x + rng.uniform(-7, 7), y + rng.uniform(-4, 4)
            d.ellipse((P(px - 1.3, py - 1.0), P(px + 1.3, py + 1.0)), fill=c + (230,))
    self.paste_ink(ink, 0.2)


# ───────────────────────── 길 ─────────────────────────
def road(self):
    pre = PRE.get(self.st['id'])
    if pre:  # 바닥형 지형(언덕·연못·맨땅)은 길보다 먼저
        pre(self)
    sm = [smooth_path(r) for r in self.roads]
    self.smooth_roads = sm
    m = mask_img()
    d = ImageDraw.Draw(m)
    rr = ROAD_W / 2 * S
    for line in sm:
        d.line([P(*q) for q in line], fill=255, width=ROAD_W * S, joint='curve')
        for q in line[:: 3]:
            d.ellipse((q[0] * S - rr, q[1] * S - rr, q[0] * S + rr, q[1] * S + rr), fill=255)
    # 가장자리: 잔잔한 흔들림(붓 자국) — 너무 들쭉날쭉하지 않게
    n = bm.noise(W * S, H * S, 14 * S, self.seed + 50, 3)
    soft = arr(m.filter(ImageFilter.GaussianBlur(5 * S)))
    mk = ((soft + (n - 0.5) * 0.35) > 0.5).astype(np.float32)
    mk_img = Image.fromarray((mk * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8 * S))
    mk = arr(mk_img)
    self.road_mask = mk
    b = self.base
    # 길 밖 둑(우하단 햇빛 받는 면) 밝게, 길 안 좌상단 둑 그림자
    sh = int(6 * S)
    inner_shadow = np.clip(mk - shift(mk, sh, sh), 0, 1)
    outer_lit = np.clip(shift(mk, sh // 2, sh // 2) - mk, 0, 1)
    # 다진 흙: 가운데 밝고 가장자리 어둡게
    depth = arr(Image.fromarray((mk * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(12 * S)))
    center = np.clip((depth - 0.5) / 0.45, 0, 1)
    edge_col = np.array((150, 120, 82), np.float32)
    mid_col = np.array((200, 172, 126), np.float32)
    col = edge_col + (mid_col - edge_col) * center[..., None]
    tex = bm.noise(W * S, H * S, 5 * S, self.seed + 51, 3)
    blot = bm.noise(W * S, H * S, 40 * S, self.seed + 52, 3)
    col *= (0.9 + tex[..., None] * 0.16) * (0.95 + blot[..., None] * 0.1)
    b[:] = b * (1 - mk[..., None]) + col * mk[..., None]
    # 바퀴 자국(부드러운 두 줄)
    rut = mask_img()
    dr = ImageDraw.Draw(rut)
    for line in sm:
        for off in (-11, 11):
            dr.line([P(*q) for q in offset_line(line, off)], fill=255, width=int(4 * S), joint='curve')
    rut_a = arr(rut.filter(ImageFilter.GaussianBlur(2.2 * S))) * mk
    bm.blend(b, (120, 94, 62), rut_a * 0.28)
    # 자갈
    rng = random.Random(self.seed + 53)
    ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    di = ImageDraw.Draw(ink)
    for line in sm:
        for q in line[::2]:
            if rng.random() < 0.28:
                off = rng.uniform(-30, 30)
                px, py = q[0] + rng.uniform(-3, 3) + off * rng.choice((0, 1)), q[1] + off
                if 0 <= px < W and 0 <= py < H and mk[int(py * S), int(px * S)] > 0.9:
                    r_ = rng.uniform(0.9, 2.2)
                    tone = rng.choice(((118, 100, 76), (214, 196, 160), (140, 124, 100)))
                    di.ellipse((P(px - r_, py - r_ * 0.7), P(px + r_, py + r_ * 0.7)), fill=tone + (220,))
    self.paste_ink(ink, 0.2)
    bm.blend(b, PAL['ink'], arr(Image.fromarray((inner_shadow * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3 * S))) * 0.30)
    bm.blend(b, (236, 226, 196), arr(Image.fromarray((outer_lit * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2 * S))) * 0.35)
    # 가장자리 먹선(가는 붓, 드문드문 끊김) + 풀 섶
    ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    di = ImageDraw.Draw(ink)
    grass = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    dg = ImageDraw.Draw(grass)
    soft_core = arr(m.filter(ImageFilter.GaussianBlur(2 * S)))

    def inside_other(q):
        x, y = int(q[0] * S), int(q[1] * S)
        if not (0 <= x < W * S and 0 <= y < H * S):
            return True
        return soft_core[y, x] > 0.95

    for line in sm:
        for side in (-1, 1):
            edge = offset_line(line, side * (ROAD_W / 2 + 1))
            run = []
            for i, q in enumerate(edge):
                gap = rng.random() < 0.012
                if inside_other(q) or gap:
                    if len(run) > 3:
                        bm.ink_line(di, run, rng.uniform(0.9, 1.5), rng.randint(0, 9999), rough=0.6, alpha=120)
                    run = []
                else:
                    run.append(q)
                # 풀 섶: 가장자리를 넘나드는 짧은 잎
                if not inside_other(q) and rng.random() < 0.55:
                    out = offset_line(line, side * (ROAD_W / 2 + rng.uniform(-2, 6)))[i]
                    for j in range(rng.randint(1, 3)):
                        ang = -math.pi / 2 + rng.uniform(-0.7, 0.7)
                        L = rng.uniform(4, 9)
                        g = rng.choice(((92, 112, 64), (118, 136, 76), (70, 90, 52)))
                        x0, y0 = out[0] + rng.uniform(-2, 2), out[1] + rng.uniform(-1, 2)
                        dg.line([P(x0, y0), P(x0 + math.cos(ang) * L, y0 + math.sin(ang) * L)], fill=g + (200,), width=max(1, int(1.1 * S)))
            if len(run) > 3:
                bm.ink_line(di, run, 1.2, rng.randint(0, 9999), rough=0.6, alpha=120)
    self.paste_ink(ink, 0.35)
    self.paste_ink(grass, 0.25)


# ───────────────────────── 부지 석축 ─────────────────────────
def slot_stone(self, x, y):
    rng = random.Random(int(x * 7 + y * 13))
    rx, ry, h = 36, 36 * bm.ELL, 11
    # 접지 그림자(우하단) + 이끼 띠
    self.shadow(x, y + 6, rx + 6, ry + 5, 0.38, dx=7, dy=6)
    moss = mask_img()
    ImageDraw.Draw(moss).ellipse((P(x - rx - 5, y - ry + h - 3), P(x + rx + 5, y + ry + h + 5)), fill=255)
    self.soft(moss, (86, 108, 62), 2, 0.35)
    # 옆면(돌 단)
    side = mask_img()
    ds = ImageDraw.Draw(side)
    ds.ellipse((P(x - rx, y - ry + h), P(x + rx, y + ry + h)), fill=255)
    ds.rectangle((P(x - rx, y), P(x + rx, y + h)), fill=255)
    a = arr(side)
    box = (int((x - rx - 2) * S), int((y - 2) * S), int((x + rx + 2) * S), int((y + ry + h + 2) * S))
    xx = (np.arange(box[0], box[2]) / S - x) / rx
    shade = np.clip(0.62 + 0.25 * (-xx), 0.45, 0.9)  # 왼쪽 밝고 오른쪽 어둡게
    sub = self.base[box[1]:box[3], box[0]:box[2]]
    stone_side = np.array(PAL['stone'], np.float32)[None, None, :] * shade[None, :, None]
    aa = a[box[1]:box[3], box[0]:box[2]][..., None]
    sub[:] = sub * (1 - aa) + stone_side * aa
    # 윗면: 바깥 고리(돌 10개) + 안쪽 판석
    top = mask_img()
    ImageDraw.Draw(top).ellipse((P(x - rx, y - ry), P(x + rx, y + ry)), fill=255)
    nblk = 10
    for k in range(nblk):
        a0 = 2 * math.pi * k / nblk
        a1 = 2 * math.pi * (k + 1) / nblk
        poly = [(x + math.cos(a0 + (a1 - a0) * t / 6) * rx, y + math.sin(a0 + (a1 - a0) * t / 6) * ry) for t in range(7)]
        poly += [(x + math.cos(a1 - (a1 - a0) * t / 6) * rx * 0.66, y + math.sin(a1 - (a1 - a0) * t / 6) * ry * 0.66) for t in range(7)]
        mk = mask_img()
        ImageDraw.Draw(mk).polygon([P(*q) for q in poly], fill=255)
        tone = rng.uniform(0.9, 1.1)
        c = tuple(min(255, int(v * tone)) for v in (166, 160, 148))
        bm.blend(self.base, c, mk, 1.0)
    inner = mask_img()
    ImageDraw.Draw(inner).ellipse((P(x - rx * 0.66, y - ry * 0.66), P(x + rx * 0.66, y + ry * 0.66)), fill=255)
    bm.wash(self.base, (176, 170, 158), inner, 1.0, rng.randint(0, 99), pool=0.12, blur=0.3)
    hi = mask_img()
    ImageDraw.Draw(hi).ellipse((P(x - rx * 0.9, y - ry * 0.95), P(x + rx * 0.2, y + ry * 0.1)), fill=255)
    self.soft(hi, (226, 220, 206), 5, 0.35)
    ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(ink)
    bm.ink_line(d, bm.ellipse_pts(x, y, rx, ry, 40), 1.4, rng.randint(0, 999), rough=0.4, alpha=210)
    bm.ink_line(d, bm.ellipse_pts(x, y + h, rx, ry, 24, 0, math.pi), 1.9, rng.randint(0, 999), rough=0.4, alpha=230)
    d.line([P(x - rx, y), P(x - rx, y + h)], fill=PAL['ink'] + (200,), width=int(1.6 * S))
    d.line([P(x + rx, y), P(x + rx, y + h)], fill=PAL['ink'] + (220,), width=int(2 * S))
    bm.ink_line(d, bm.ellipse_pts(x, y, rx * 0.66, ry * 0.66, 30), 0.9, rng.randint(0, 999), rough=0.3, alpha=150)
    for k in range(nblk):  # 돌 이음
        a0 = 2 * math.pi * k / nblk
        d.line([P(x + math.cos(a0) * rx * 0.66, y + math.sin(a0) * ry * 0.66), P(x + math.cos(a0) * rx, y + math.sin(a0) * ry)], fill=(60, 54, 48, 150), width=max(1, int(0.9 * S)))
    for k in range(9):  # 옆면 돌 이음(아래쪽 반원에서만 보임)
        t = math.pi * (k + 0.5) / 9
        px = x + math.cos(t) * rx
        py = y + math.sin(t) * ry
        d.line([P(px, py + 1), P(px, py + h - 1)], fill=(60, 54, 48, 130), width=max(1, int(0.8 * S)))
    self.paste_ink(ink, 0.35)
    # 이끼 점
    for k in range(5):
        t = rng.uniform(0.1, math.pi - 0.1)
        px, py = x + math.cos(t) * rx * 0.98, y + math.sin(t) * ry + h - 1
        mm = mask_img()
        ImageDraw.Draw(mm).ellipse((P(px - 3.5, py - 2), P(px + 3.5, py + 2)), fill=255)
        self.soft(mm, (96, 120, 66), 0.6, 0.8)


# ───────────────────────── 개울 ─────────────────────────
def stream(self, pts, width=26):
    sm = smooth_path(pts, r=60)
    bank = mask_img()
    water = mask_img()
    db, dw = ImageDraw.Draw(bank), ImageDraw.Draw(water)
    db.line([P(*q) for q in sm], fill=255, width=int((width + 14) * S), joint='curve')
    dw.line([P(*q) for q in sm], fill=255, width=int(width * S), joint='curve')
    bm.wash(self.base, (196, 182, 140), bank, 0.85, 7, pool=0.15, blur=2)
    wa = arr(water.filter(ImageFilter.GaussianBlur(1.5 * S)))
    deep = arr(water.filter(ImageFilter.GaussianBlur(6 * S)))
    col = np.array((128, 160, 160), np.float32) * (1 - deep[..., None] * 0.25)
    self.base[:] = self.base * (1 - wa[..., None]) + col * wa[..., None]
    rng = random.Random(9)
    ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(ink)
    for i in range(0, len(sm) - 6, 9):  # 물결 반짝임
        q = sm[i]
        d.line([P(q[0] - 6, q[1] + rng.uniform(-3, 3)), P(q[0] + 6, q[1] + rng.uniform(-3, 3))], fill=(236, 244, 240, 170), width=int(1.1 * S))
    for side in (-1, 1):  # 둑 먹선
        bm.ink_line(d, offset_line(sm, side * width / 2), 1.0, side + 5, rough=0.5, alpha=130)
    self.paste_ink(ink, 0.3)
    # 갈대
    reed = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    dr = ImageDraw.Draw(reed)
    for i in range(0, len(sm), 5):
        if rng.random() < 0.45:
            q = offset_line(sm, rng.choice((-1, 1)) * (width / 2 + 3))[i]
            for j in range(rng.randint(2, 4)):
                x0 = q[0] + rng.uniform(-4, 4)
                Lr = rng.uniform(8, 15)
                dr.line([P(x0, q[1]), P(x0 + rng.uniform(-3, 3), q[1] - Lr)], fill=(84, 100, 56, 220), width=max(1, int(1.1 * S)))
    self.paste_ink(reed, 0.2)


# ───────────────────────── 앞뒤 겹침(깊이 정렬) ─────────────────────────
DEFERRED = ['tree', 'house', 'tent', 'rock', 'flag', 'wall', 'gate', 'palisade', 'altar', 'smoke']


def deferral(name, orig):
    def f(self, *args, **kw):
        # 기준 y: 대상의 바닥선
        if name == 'wall' or name == 'palisade':
            a, b = args[0], args[1]
            ybase = max(a[1], b[1])
        elif name == 'smoke':
            ybase = args[1] + 60
        else:
            ybase = args[1]
        if getattr(self, 'flushing', False) or not hasattr(self, 'queue'):
            return orig(self, *args, **kw)
        self.queue.append((ybase, len(self.queue), lambda: orig(self, *args, **kw)))
    return f


ORIG = {n: getattr(Painter, n) for n in DEFERRED}
for n in DEFERRED:
    setattr(Painter, n, deferral(n, ORIG[n]))


def grove(self, cx, cy, n, spread, kinds, seed, size=(0.8, 1.3)):
    rng = random.Random(seed)
    placed = 0
    for _ in range(n * 25):
        if placed >= n:
            break
        x, y = cx + rng.gauss(0, spread), cy + rng.gauss(0, spread * 0.7)
        s_ = rng.uniform(*size)
        if not self.free(x, y, 12 * s_):
            continue
        self.tree(x, y, s_, rng.choice(kinds))
        self.blocked.append((x, y, 17 * s_))
        placed += 1


def edge_forest(self, kinds, seed, density=1.0):
    """화면 가장자리 숲띠(테두리 감싸기)"""
    rng = random.Random(seed)
    pts = []
    for x in range(10, W, 26):
        pts += [(x, rng.uniform(62, 92)), (x, rng.uniform(H - 26, H - 4))]
    for y in range(80, H, 26):
        pts += [(rng.uniform(6, 30), y), (rng.uniform(W - 30, W - 6), y)]
    rng.shuffle(pts)
    for (x, y) in pts:
        if rng.random() > 0.75 * density:
            continue
        s_ = rng.uniform(0.85, 1.35)
        if self.free(x, y, 10 * s_):
            self.tree(x, y, s_, rng.choice(kinds))
            self.blocked.append((x, y, 15 * s_))


EXTRA = {}
PRE = {}


def finish(self, grade):
    extra = EXTRA.get(self.st['id'])
    sid = self.st['id']
    if sid in PROPS:  # 마을 소품·랜드마크가 먼저 자리를 잡고
        PROPS[sid](self)
    if extra:  # 숲띠·나무 무리
        extra(self)
    if sid in COMMON:  # 남은 빈자리에 덤불·바위·풀
        COMMON[sid](self)
    # 세움 장식은 위(y 작음)부터 그려 아래 것이 앞에 오게
    self.flushing = True
    for _, _, fn in sorted(self.queue, key=lambda t: (t[0], t[1])):
        fn()
    self.flushing = False
    img = ORIG_FINISH(self, grade)
    return img.filter(ImageFilter.UnsharpMask(radius=1.2, percent=55, threshold=2))


ORIG_FINISH = Painter.finish
Painter.ground = ground
Painter.road = road
Painter.slot_stone = slot_stone
Painter.stream = stream
Painter.finish = finish
Painter.grove = grove
Painter.edge_forest = edge_forest
Painter.flowers = flowers
mt.install(Painter)
import map_terrain_ai as mta  # noqa: E402  (Gemini 지형지물 그림으로 덮어쓰기)
mta.install(Painter)


# ───────────────────────── 스테이지별 추가 장식 ─────────────────────────
def extra_1_1(p):
    p.edge_forest(['round', 'mulberry', 'round'], 101)
    for (cx, cy, n) in [(80, 560, 6), (560, 640, 5), (1010, 110, 4), (300, 420, 2), (760, 160, 5), (40, 120, 3)]:
        p.grove(cx, cy, n, 30, ['round', 'mulberry'], cx + cy)
    p.grove(1180, 640, 5, 28, ['peach'], 7, size=(0.9, 1.2))
    p.flowers(90, 111)


def extra_1_2(p):
    p.edge_forest(['round', 'round', 'willow'], 201)
    for (cx, cy, n) in [(1100, 200, 6), (60, 220, 3), (470, 420, 2), (720, 80, 4), (1080, 680, 4), (210, 690, 4)]:
        p.grove(cx, cy, n, 30, ['round', 'willow'], cx + cy)
    p.flowers(60, 211, colors=((236, 232, 214), (226, 196, 92)))


def extra_1_3(p):
    p.edge_forest(['round'], 301, density=0.7)
    for (cx, cy, n) in [(1080, 120, 4), (1100, 690, 3), (900, 690, 2)]:
        p.grove(cx, cy, n, 26, ['round'], cx + cy, size=(0.8, 1.15))
    for (x, y) in [(150, 700), (880, 60), (1060, 260), (40, 700)]:
        if p.free(x, y, 6):
            p.rock(x, y, 15)
            p.blocked.append((x, y, 22))
    p.flowers(25, 311, colors=((226, 196, 92),))



# ───────────────────────── 지형지물(언덕·연못·소품) ─────────────────────────
def try_at(p, pts, fn, r=10, road_pad=14, reach=70, seed=0):
    """각 지점 근처(반경 reach)에서 빈자리를 찾아 fn(x, y)"""
    rng = random.Random(seed)
    for (x, y) in pts:
        for k in range(120):
            dx, dy = (0, 0) if k == 0 else (rng.uniform(-reach, reach), rng.uniform(-reach, reach) * 0.7)
            if p.free_low(x + dx, y + dy, r, road_pad):
                fn(x + dx, y + dy)
                p.blocked.append((x + dx, y + dy, r))
                break


def common_props(p, seed, bushes, rocks, stumps, tone=None):
    def shrub(x, y, rng):
        if rng.random() < 0.5:
            p.bush(x, y, rng.uniform(0.7, 1.0), tone)
        else:  # AI 나무 그림을 작게 = 어린나무·관목(화풍 통일)
            p.tree(x, y, rng.uniform(0.45, 0.6), rng.choice(['round', 'mulberry']))
    p.sprinkle(bushes, seed, shrub, r=20)
    p.sprinkle(rocks, seed + 1, lambda x, y, rng: p.rock_pile(x, y, rng.uniform(0.7, 1.1)), r=14)
    p.sprinkle(stumps, seed + 2, lambda x, y, rng: p.stump(x, y), r=8)
    p.sprinkle(bushes, seed + 3, lambda x, y, rng: p.grass_clump(x, y, rng.uniform(0.8, 1.2)), r=10, road_pad=8)


def pre_1_1(p):
    p.hill(880, 215, 120, 62, 1101)
    p.hill(330, 100, 90, 38, 1102)
    p.hill(80, 560, 95, 52, 1103)
    p.hill(1010, 540, 70, 40, 1104)
    p.pond(315, 300, 40, 24, 1105)
    p.pond(625, 160, 44, 22, 1106)
    p.bare(560, 330, 30, 16, 1107)
    p.bare(160, 600, 40, 18, 1108)


def pre_1_2(p):
    p.hill(1110, 210, 150, 84, 1201, tone=(130, 140, 86))
    p.hill(470, 160, 70, 40, 1202)
    p.hill(150, 330, 95, 52, 1203)
    p.pond(995, 250, 42, 24, 1204)
    for (x, y, rx) in [(735, 440, 46), (180, 450, 40), (470, 445, 40), (1000, 110, 46)]:  # 불탄 자리
        p.bare(x, y, rx, rx * 0.45, x + y, col=(96, 84, 72), alpha=0.35)


def pre_1_3(p):
    p.hill(1080, 180, 160, 92, 1301, tone=(118, 124, 96), strength=0.9)
    p.hill(1050, 470, 52, 30, 1302, strength=0.8)
    p.hill(140, 260, 80, 40, 1303, strength=0.8)
    for (x, y, rx) in [(920, 140, 70), (170, 640, 56), (650, 320, 40), (420, 640, 50), (1150, 640, 70), (60, 420, 40)]:  # 짓밟힌 진영 바닥
        p.bare(x, y, rx, rx * 0.45, x + y, col=(150, 132, 104), alpha=0.4)


def props_1_1(p):
    try_at(p, [(1000, 590), (980, 250)], p.well, r=18)
    try_at(p, [(1095, 600), (960, 300)], lambda x, y: p.jars(x, y), r=20)
    try_at(p, [(975, 560), (150, 520)], p.woodpile, r=20)
    try_at(p, [(700, 140), (770, 145), (1010, 140), (165, 480), (520, 590)], lambda x, y: p.haystack(x, y, 0.9), r=16)
    try_at(p, [(330, 590), (760, 590), (1060, 400)], p.cart, r=22)
    try_at(p, [(530, 320)], p.stele, r=22)
    try_at(p, [(40, 130)], lambda x, y: p.cliff(x, y, 70), r=30, road_pad=40)
    p.fence((682, 128), (818, 128))
    p.fence((962, 132), (1096, 132))
    p.fence((40, 470), (138, 470))
    try_at(p, [(60, 470), (40, 160), (1000, 640), (240, 690)], lambda x, y: p.bamboo(x, y), r=20, road_pad=24)


def props_1_2(p):
    try_at(p, [(1250, 420)], p.well, r=22, road_pad=20)
    try_at(p, [(640, 450), (110, 420), (1060, 160)], lambda x, y: p.jars(x, y), r=20)
    try_at(p, [(600, 400), (230, 460)], p.woodpile, r=16)
    try_at(p, [(520, 398), (990, 300), (1150, 690)], lambda x, y: p.cart(x, y, flip=x > 600, broken=x < 600), r=22)
    try_at(p, [(700, 290), (250, 560), (110, 400)], lambda x, y: p.fence((x - 24, y), (x + 24, y + 4)), r=24)
    try_at(p, [(980, 670), (600, 60), (360, 660)], lambda x, y: p.haystack(x, y, 0.9), r=16)
    p.sprinkle(10, 1211, lambda x, y, rng: p.spears(x, y, rng.randint(2, 3), PAL['yt_yellow'] if rng.random() < 0.5 else None), r=14)
    p.sprinkle(12, 1212, lambda x, y, rng: p.debris(x, y), r=12, road_pad=4)
    try_at(p, [(1230, 150), (30, 560)], lambda x, y: p.bamboo(x, y), r=20, road_pad=24)
    try_at(p, [(1000, 520), (470, 90)], p.stele, r=18)
    try_at(p, [(1235, 110)], lambda x, y: p.cliff(x, y, 80), r=34, road_pad=40)
    try_at(p, [(120, 470), (760, 300)], lambda x, y: p.ruin_wall(x, y, 70), r=30, road_pad=30)


def props_1_3(p):
    p.sprinkle(16, 1311, lambda x, y, rng: p.spears(x, y, rng.randint(2, 4), PAL['yt_yellow'] if rng.random() < 0.6 else None), r=14)
    p.sprinkle(18, 1312, lambda x, y, rng: p.debris(x, y), r=12, road_pad=4)
    try_at(p, [(930, 170), (180, 650), (1150, 600), (430, 660), (880, 640), (60, 600)], lambda x, y: p.campfire(x, y, True), r=14)
    try_at(p, [(990, 200), (520, 680), (120, 300)], p.woodpile, r=20)
    try_at(p, [(860, 200), (280, 640), (1240, 600)], lambda x, y: p.jars(x, y, 3), r=20)
    try_at(p, [(960, 90), (560, 330)], lambda x, y: p.cart(x, y, flip=x > 800, broken=True), r=22)
    try_at(p, [(1180, 230), (930, 600)], lambda x, y: p.haystack(x, y, 0.85), r=16)
    try_at(p, [(1180, 130), (60, 260)], lambda x, y: p.cliff(x, y, 90), r=36, road_pad=40)
    try_at(p, [(660, 330), (60, 640)], lambda x, y: p.ruin_wall(x, y, 70), r=30, road_pad=30)


PRE.update({'1-1': pre_1_1, '1-2': pre_1_2, '1-3': pre_1_3})
PROPS = {'1-1': props_1_1, '1-2': props_1_2, '1-3': props_1_3}
COMMON = {
    '1-1': lambda p: common_props(p, 1111, 45, 18, 10),
    '1-2': lambda p: common_props(p, 1221, 40, 18, 12),
    '1-3': lambda p: common_props(p, 1321, 30, 20, 14, tone=(92, 104, 70)),
}

EXTRA.update({'1-1': extra_1_1, '1-2': extra_1_2, '1-3': extra_1_3})

def apply_painted():
    """scripts/map_art/bg_<id>.png(Gemini 통그림, 우리 렌더를 원본으로 다시 그린 것)이 있으면 최종 배경으로 쓴다.
    길·부지 위치가 스테이지 JSON과 맞는지 확인된 그림만 넣는다."""
    from PIL import Image
    art = os.path.join(os.path.dirname(__file__), 'map_art')
    for sid in ('1-1', '1-2', '1-3'):
        src = os.path.join(art, f'bg_{sid}.png')
        if os.path.exists(src):
            Image.open(src).convert('RGB').resize((1280, 720), Image.LANCZOS).save(
                os.path.join(bm.ROOT, 'public', 'maps', f'{sid}.png'), optimize=True)
            print(sid, '통그림 적용', src)


if __name__ == '__main__':
    bm.main()
    apply_painted()
