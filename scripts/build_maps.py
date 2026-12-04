"""정식 맵 배경 생성기: python3 scripts/build_maps.py  → public/maps/{1-1,1-2,1-3}.png

아트 레퍼런스 시트 v1.3 16쪽(1장 맵) 규칙을 절차적 그래픽으로 구현한다.
- 화풍: 수묵 담채(한지 바탕 + 옅은 채색 번짐 + 굵기가 변하는 먹선), 강조색 인주 #B23A2E
- 카메라: 30° 부감 평행 투영(지면 원형 = 가로:세로 약 1:0.62 타원, 높이는 위로 세움), 광원 좌상단 → 그림자 우하단
- 길 폭 72px(시트 96px 기준을 1280×720 화면에 맞춰 축소), 길 가장자리 붓선, 길 양옆 1타일(40px) 안 장식 금지
- 부지: 원형 석축(빈 부지 표식은 게임이 인주 테두리로 겹쳐 그림)
- 스테이지 무드: 1-1 초여름 정오(보정 없음) / 1-2 늦은 오후(색온도 +10%, 그림자 +15%) / 1-3 흐린 황혼(채도 -15%, 명도 -10%)
경로·부지·모병소 좌표는 public/data/stages/*.json 을 그대로 읽으므로, 좌표를 고치면 이 스크립트를 다시 실행한다.
필요: Python 3 + numpy + Pillow
"""
import json
import math
import os
import random
import sys

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = 1280, 720
S = 2  # 2배로 그린 뒤 축소(안티에일리어싱)
ROAD_W = 72
ELL = 0.62  # 30° 부감에서 지면 원의 세로 비율

PAL = {
    'ink': (35, 31, 28),
    'paper': (239, 230, 210),
    'road': (184, 153, 104),
    'road_edge': (142, 115, 80),
    'grass': (140, 154, 94),
    'grass_dark': (110, 127, 85),
    'millet': (168, 154, 90),
    'earth_wall': (166, 134, 96),
    'stream': (111, 142, 143),
    'stone': (154, 148, 138),
    'straw': (201, 160, 74),
    'tile': (109, 106, 99),
    'wood': (107, 74, 46),
    'vermilion': (178, 58, 46),
    'yt_yellow': (212, 167, 44),
    'peach': (233, 161, 166),
    'willow': (128, 150, 92),
    'charred': (62, 54, 50),
    'purple': (74, 53, 80),
}


# ───────────────────────── 기본 도구 ─────────────────────────
def noise(w, h, scale, seed, octaves=4):
    """값 노이즈(0~1). scale = 가장 큰 덩어리 크기(px)"""
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        cell = max(2, int(scale / (2 ** o)))
        gw, gh = w // cell + 2, h // cell + 2
        grid = rng.random((gh, gw)).astype(np.float32)
        img = Image.fromarray((grid * 255).astype(np.uint8)).resize((gw * cell, gh * cell), Image.BICUBIC)
        out += np.asarray(img, np.float32)[:h, :w] / 255 * amp
        tot += amp
        amp *= 0.5
    return out / tot


def mask_img():
    return Image.new('L', (W * S, H * S), 0)


def P(x, y):
    return (x * S, y * S)


def blend(base, color, mask, alpha=1.0, box=None):
    """base(RGB float array)에 color를 mask(0~255 L 이미지 또는 0~1 배열) 비율로 섞기. box=(x0,y0,x1,y1)이면 그 영역만"""
    m = np.asarray(mask, np.float32) / 255.0 if not isinstance(mask, np.ndarray) else mask
    c = np.array(color, np.float32)
    if box:
        x0, y0, x1, y1 = box
        sub = base[y0:y1, x0:x1]
        mm = m[..., None] * alpha
        sub[:] = sub * (1 - mm) + c * mm
        return
    m = m * alpha
    base[:] = base * (1 - m[..., None]) + c * m[..., None]


_NOISE = {}


def big_noise(seed):
    if seed not in _NOISE:
        _NOISE[seed] = noise(W * S, H * S, 60 * S, seed, 3)
    return _NOISE[seed]


def crop_box(mask, pad):
    bb = mask.getbbox()
    if not bb:
        return None
    x0, y0, x1, y1 = bb
    return (max(0, x0 - pad), max(0, y0 - pad), min(W * S, x1 + pad), min(H * S, y1 + pad))


def wash(base, color, mask, alpha, seed, pool=0.35, blur=3):
    """담채: 번진 가장자리 + 가장자리 물감 고임(pooling) + 얼룩. 마스크 영역만 계산"""
    box = crop_box(mask, int((blur + 8) * S * 2))
    if not box:
        return
    mk = mask.crop(box)
    m = mk.filter(ImageFilter.GaussianBlur(max(0.1, blur * S)))
    arr = np.asarray(m, np.float32) / 255
    er = np.asarray(mk.filter(ImageFilter.MinFilter(9)).filter(ImageFilter.GaussianBlur(4 * S)), np.float32) / 255
    edge = np.clip(arr - er, 0, 1)
    x0, y0, x1, y1 = box
    n = big_noise(seed % 7)[y0:y1, x0:x1]
    a = arr * (0.78 + 0.35 * n) + edge * pool
    blend(base, color, np.clip(a, 0, 1), alpha, box)


def ink_line(d, pts, width, seed, rough=1.2, color=None, alpha=255):
    """굵기가 변하는 먹선(붓). pts = 화면 좌표. 4px 조각마다 굵기를 바꿔 이음"""
    rng = random.Random(seed)
    col = (color or PAL['ink']) + (alpha,)
    phase = rng.random() * 3
    prev = None
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        L = math.hypot(x2 - x1, y2 - y1)
        n = max(1, int(L / 4))
        for k in range(n + 1):
            t = k / n
            x = x1 + (x2 - x1) * t + rng.uniform(-rough, rough) * 0.25
            y = y1 + (y2 - y1) * t + rng.uniform(-rough, rough) * 0.25
            w = width * (0.6 + 0.55 * abs(math.sin(phase + t * math.pi))) * (0.9 + 0.2 * rng.random())
            r = w * S / 2
            if prev:
                d.line([prev, (x * S, y * S)], fill=col, width=max(1, int(w * S)))
            d.ellipse((x * S - r, y * S - r, x * S + r, y * S + r), fill=col)
            prev = (x * S, y * S)


def ellipse_pts(cx, cy, rx, ry, n=28, start=0.0, end=2 * math.pi):
    return [(cx + rx * math.cos(start + (end - start) * k / n), cy + ry * math.sin(start + (end - start) * k / n)) for k in range(n + 1)]


def seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L))
    return math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1])


# ───────────────────────── 레이어 ─────────────────────────
class Painter:
    def __init__(self, stage, seed):
        self.st = stage
        self.seed = seed
        self.rng = random.Random(seed)
        air = set(stage.get('airPaths', []))
        self.roads = [[(p['x'], p['y']) for p in path] for k, path in enumerate(stage['paths']) if k not in air]
        self.air = [[(p['x'], p['y']) for p in path] for k, path in enumerate(stage['paths']) if k in air]
        self.slots = [(s['x'], s['y']) for s in stage['slots']]
        self.objects = stage.get('objects', [])
        self.base = np.zeros((H * S, W * S, 3), np.float32)
        self.blocked = []  # (x, y, r) 장식 금지 원
        self.decor_area = 0.0

    # 장식 금지 판정: 길 + 1타일(40px), 부지, 오브젝트, 진입로 깃발 자리, 영웅 카드 영역
    def free(self, x, y, r=10):
        if x < 8 or x > W - 8 or y < 52 or y > H - 6:
            return False
        for road in self.roads:
            for a, b in zip(road, road[1:]):
                if seg_dist((x, y), a, b) < ROAD_W / 2 + 40 + r:
                    return False
        for sx, sy in self.slots:
            if math.hypot(x - sx, y - sy) < 56 + r:
                return False
        for o in self.objects:
            if math.hypot(x - o['x'], y - o['y']) < 90 + r:
                return False
        for bx, by, br in self.blocked:
            if math.hypot(x - bx, y - by) < br + r:
                return False
        for road in self.roads:  # 진입로 척후 깃발 자리 96×96
            fy = road[1][1] - 52
            if abs(x - 46) < 48 + r and abs(y - fy) < 48 + r:
                return False
        return True

    def ground(self, tint):
        b = self.base
        b[:] = np.array(PAL['paper'], np.float32)
        # 한지 결 + 풀밭 담채(큰 얼룩)
        grain = noise(W * S, H * S, 6 * S, self.seed + 1, 2)
        blot = noise(W * S, H * S, 260 * S, self.seed + 2, 4)
        m = np.clip(0.42 + (blot - 0.5) * 0.9, 0.12, 0.75)
        blend(b, PAL['grass'], m)
        dark = np.clip((noise(W * S, H * S, 140 * S, self.seed + 3, 3) - 0.6) * 1.6, 0, 0.3)
        blend(b, PAL['grass_dark'], dark)
        b *= (0.96 + grain[..., None] * 0.08)
        # 좌상단 광원: 오른쪽 아래로 갈수록 아주 약하게 어둡게
        yy, xx = np.mgrid[0:H * S, 0:W * S].astype(np.float32)
        b *= (1.03 - 0.06 * (xx / (W * S) * 0.5 + yy / (H * S) * 0.5))[..., None]
        if tint:
            blend(b, tint[0], np.full((H * S, W * S), tint[1], np.float32))

    def road(self):
        m = mask_img()
        d = ImageDraw.Draw(m)
        for road in self.roads:
            for a, b in zip(road, road[1:]):
                d.line([P(*a), P(*b)], fill=255, width=ROAD_W * S)
            for p in road:
                r = ROAD_W / 2 * S
                d.ellipse((p[0] * S - r, p[1] * S - r, p[0] * S + r, p[1] * S + r), fill=255)
        # 가장자리 흔들림(붓 자국)
        n = Image.fromarray((noise(W * S, H * S, 18 * S, self.seed + 5, 3) * 255).astype(np.uint8))
        soft = m.filter(ImageFilter.GaussianBlur(4 * S))
        m2 = Image.fromarray(np.where(np.asarray(soft, np.float32) + (np.asarray(n, np.float32) - 128) * 0.9 > 128, 255, 0).astype(np.uint8))
        edge = ImageChops.subtract(m2, m2.filter(ImageFilter.MinFilter(9)))
        wash(self.base, PAL['road'], m2, 0.92, self.seed + 6, pool=0.2, blur=1)
        # 다진 흙결·수레바퀴 자국
        tex = noise(W * S, H * S, 10 * S, self.seed + 7, 2)
        mm = np.asarray(m2.filter(ImageFilter.GaussianBlur(2 * S)), np.float32) / 255
        blend(self.base, PAL['road_edge'], np.clip((tex - 0.62) * 1.6, 0, 0.35) * mm)
        blend(self.base, PAL['road_edge'], edge.filter(ImageFilter.GaussianBlur(2 * S)), 0.9)
        ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
        d2 = ImageDraw.Draw(ink)
        rng = random.Random(self.seed + 8)
        # 길 가장자리 먹선: 끊어진 붓선. 다른 길 위(모서리·합류부)로 넘어가는 조각은 생략
        segs = [(a, b) for road in self.roads for a, b in zip(road, road[1:])]

        def on_other_road(q, own):
            return any(seg_dist(q, a2, b2) < ROAD_W / 2 - 3 for (a2, b2) in segs if (a2, b2) != own)

        for road in self.roads:
            for a, b in zip(road, road[1:]):
                dx, dy = b[0] - a[0], b[1] - a[1]
                L = math.hypot(dx, dy)
                nx, ny = -dy / L, dx / L
                for side in (-1, 1):
                    t = 0.0
                    while t < L:
                        seg = rng.uniform(30, 90)
                        if rng.random() < 0.7:
                            off = side * (ROAD_W / 2 + rng.uniform(-2, 3))
                            t2 = min(L, t + seg)
                            pts = []
                            for k in range(int((t2 - t) / 6) + 2):
                                tt = min(t2, t + k * 6)
                                q = (a[0] + dx * tt / L + nx * off, a[1] + dy * tt / L + ny * off)
                                if on_other_road(q, (a, b)):
                                    if len(pts) > 1:
                                        ink_line(d2, pts, rng.uniform(1.2, 2.4), rng.randint(0, 9999), alpha=150)
                                    pts = []
                                else:
                                    pts.append(q)
                            if len(pts) > 1:
                                ink_line(d2, pts, rng.uniform(1.2, 2.4), rng.randint(0, 9999), alpha=150)
                        t += seg + rng.uniform(10, 40)
                # 바퀴 자국 2줄(모서리에서는 끊음)
                for side in (-1, 1):
                    off = side * 12
                    pts = []
                    for k in range(int(L / 8) + 1):
                        tt = k * 8
                        q = (a[0] + dx * tt / L + nx * off, a[1] + dy * tt / L + ny * off)
                        inside_corner = tt < ROAD_W / 2 or tt > L - ROAD_W / 2
                        if inside_corner:
                            if len(pts) > 1:
                                ink_line(d2, pts, 1.0, rng.randint(0, 9999), color=PAL['road_edge'], alpha=70)
                            pts = []
                        else:
                            pts.append(q)
                    if len(pts) > 1:
                        ink_line(d2, pts, 1.0, rng.randint(0, 9999), color=PAL['road_edge'], alpha=70)
        self.paste_ink(ink, blur=0.6)

    def paste_ink(self, rgba, blur=0.8):
        box = crop_box(rgba.getchannel('A'), int(blur * S * 3) + 4)
        if not box:
            return
        rgba = rgba.crop(box)
        if blur:
            rgba = rgba.filter(ImageFilter.GaussianBlur(blur * S))
        arr = np.asarray(rgba, np.float32)
        a = arr[..., 3] / 255
        x0, y0, x1, y1 = box
        sub = self.base[y0:y1, x0:x1]
        sub[:] = sub * (1 - a[..., None]) + arr[..., :3] * a[..., None]

    def shadow(self, x, y, rx, ry, alpha=0.3, dx=8, dy=6):
        m = mask_img()
        ImageDraw.Draw(m).ellipse((P(x + dx - rx, y + dy - ry), P(x + dx + rx, y + dy + ry)), fill=255)
        self.soft(m, PAL['ink'], 5, alpha * self.shadow_mult)

    def soft(self, m, color, blur, alpha):
        """흐린 마스크 칠(그림자·연기·빛): 영역만 계산"""
        box = crop_box(m, int(blur * S * 3))
        if not box:
            return
        mk = m.crop(box).filter(ImageFilter.GaussianBlur(blur * S))
        blend(self.base, color, np.asarray(mk, np.float32) / 255, alpha, box)

    # ── 오브젝트 ──
    def slot_stone(self, x, y):
        rx, ry, h = 34, 34 * ELL, 9
        self.shadow(x, y + 4, rx + 2, ry + 3, 0.32)
        m = mask_img()
        d = ImageDraw.Draw(m)
        d.ellipse((P(x - rx, y - ry + h), P(x + rx, y + ry + h)), fill=255)
        d.rectangle((P(x - rx, y), P(x + rx, y + h)), fill=255)
        blend(self.base, tuple(int(c * 0.78) for c in PAL['stone']), m)
        m2 = mask_img()
        ImageDraw.Draw(m2).ellipse((P(x - rx, y - ry), P(x + rx, y + ry)), fill=255)
        wash(self.base, PAL['stone'], m2, 1.0, self.rng.randint(0, 9999), pool=0.15, blur=0.5)
        # 좌상단 하이라이트
        m3 = mask_img()
        ImageDraw.Draw(m3).ellipse((P(x - rx + 6, y - ry + 3), P(x + 4, y + 2)), fill=255)
        self.soft(m3, (205, 198, 186), 4, 0.45)
        ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
        d2 = ImageDraw.Draw(ink)
        ink_line(d2, ellipse_pts(x, y, rx, ry), 1.6, self.rng.randint(0, 9999), alpha=200)
        ink_line(d2, ellipse_pts(x, y + h, rx, ry, 14, 0, math.pi), 2.2, self.rng.randint(0, 9999), alpha=220)
        ink_line(d2, [(x - rx, y), (x - rx, y + h)], 1.6, 1, alpha=200)
        ink_line(d2, [(x + rx, y), (x + rx, y + h)], 2.0, 2, alpha=200)
        # 석축 돌 줄눈
        for k in range(-2, 3):
            xx = x + k * 13
            ink_line(d2, [(xx, y + ry * 0.8 * math.cos(k * 0.35) + 1), (xx, y + ry * 0.8 + h - 1)], 0.8, k + 9, alpha=110)
        self.paste_ink(ink, 0.5)

    def tree(self, x, y, size=1.0, kind='round'):
        """수묵 나무: 먹 줄기 + 겹친 잎 덩어리(담채) + 미점(먹 점) 질감, 그림자 우하단"""
        r = 22 * size
        cy = y - r * 1.15
        self.shadow(x + 4, y + 2, r * 1.15, r * 0.5, 0.3, dx=12, dy=5)
        ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
        d = ImageDraw.Draw(ink)
        ink_line(d, [(x - 1, y + 2), (x + 1, y - r * 0.5), (x - 2, cy)], 3.2 * size, self.rng.randint(0, 999), color=(74, 56, 40), alpha=255)
        if kind != 'willow':
            ink_line(d, [(x, y - r * 0.5), (x + r * 0.5, cy - r * 0.2)], 1.6 * size, 3, color=(74, 56, 40), alpha=230)
        self.paste_ink(ink, 0.3)
        crown = mask_img()
        dc = ImageDraw.Draw(crown)
        if kind == 'willow':
            col = PAL['willow']
            for k in range(6):
                a = -math.pi * (0.05 + 0.9 * k / 5)
                px, py = x + math.cos(a) * r * 0.85, cy + math.sin(a) * r * 0.45
                dc.ellipse((P(px - r * 0.5, py - r * 0.35), P(px + r * 0.5, py + r * 0.55)), fill=255)
        else:
            col = PAL['grass_dark'] if kind != 'mulberry' else (98, 122, 78)
            for k in range(7):
                a = self.rng.uniform(0, 2 * math.pi)
                px, py = x + math.cos(a) * r * 0.5, cy + math.sin(a) * r * 0.38
                rr = r * self.rng.uniform(0.5, 0.75)
                dc.ellipse((P(px - rr, py - rr * 0.8), P(px + rr, py + rr * 0.8)), fill=255)
        wash(self.base, col, crown, 0.95, self.rng.randint(0, 9999), pool=0.45, blur=0.8)
        # 좌상단 밝은 면 / 우하단 그늘(그림자 1톤)
        hi = mask_img()
        ImageDraw.Draw(hi).ellipse((P(x - r * 0.95, cy - r * 0.85), P(x + r * 0.15, cy + r * 0.05)), fill=255)
        self.soft(ImageChops.multiply(hi, crown), (182, 190, 124), 3, 0.55)
        sh = mask_img()
        ImageDraw.Draw(sh).ellipse((P(x - r * 0.1, cy), P(x + r * 1.1, cy + r * 0.9)), fill=255)
        self.soft(ImageChops.multiply(sh, crown), (52, 66, 46), 3, 0.35)
        ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
        d = ImageDraw.Draw(ink)
        if kind == 'willow':
            for k in range(12):  # 늘어진 버들가지
                sx = x + self.rng.uniform(-r * 1.1, r * 1.1)
                sy = cy + self.rng.uniform(-r * 0.2, r * 0.3)
                ink_line(d, [(sx, sy), (sx + self.rng.uniform(-2, 2), sy + r * self.rng.uniform(0.7, 1.3))], 0.9, k, color=(62, 84, 46), alpha=210)
        else:
            for k in range(int(16 * size)):  # 미점(먹 점)
                a = self.rng.uniform(0, 2 * math.pi)
                rr = self.rng.uniform(0.2, 0.95) * r
                px, py = x + math.cos(a) * rr, cy + math.sin(a) * rr * 0.75
                if (px - x) + (py - cy) < -r * 0.3:
                    continue  # 밝은 면은 비움
                d.ellipse((P(px - 1.6, py - 1.0), P(px + 1.6, py + 1.0)), fill=(40, 46, 34, 190))
        if kind == 'peach':  # 도원 복사꽃
            for k in range(22):
                a = self.rng.uniform(0, 2 * math.pi)
                rr = self.rng.uniform(0, r * 0.95)
                px, py = x + math.cos(a) * rr, cy + math.sin(a) * rr * 0.75
                d.ellipse((P(px - 2.4, py - 2.4), P(px + 2.4, py + 2.4)), fill=PAL['peach'] + (255,))
        if kind == 'mulberry':  # 오디
            for k in range(8):
                a = self.rng.uniform(0, 2 * math.pi)
                rr = self.rng.uniform(0, r * 0.8)
                px, py = x + math.cos(a) * rr, cy + math.sin(a) * rr * 0.7
                d.ellipse((P(px - 1.6, py - 1.6), P(px + 1.6, py + 1.6)), fill=(92, 40, 60, 230))
        ink_line(d, ellipse_pts(x, cy, r * 1.02, r * 0.8, 20, math.pi * 0.1, math.pi * 1.05), 1.5, self.rng.randint(0, 999), alpha=180)
        self.paste_ink(ink, 0.4)
        self.decor_area += math.pi * r * r

    def tufts(self, n, seed):
        """풀 포기: 짧은 먹선 묶음(한지 위 붓 터치)"""
        rng = random.Random(seed)
        ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
        d = ImageDraw.Draw(ink)
        k = 0
        for _ in range(n * 6):
            if k >= n:
                break
            x, y = rng.uniform(10, W - 10), rng.uniform(56, H - 8)
            if not self.free(x, y, -28):
                continue
            k += 1
            for j in range(3):
                a = -math.pi / 2 + (j - 1) * 0.45 + rng.uniform(-0.15, 0.15)
                L = rng.uniform(5, 9)
                ink_line(d, [(x + (j - 1) * 2, y), (x + (j - 1) * 2 + math.cos(a) * L, y + math.sin(a) * L)], 0.8, j, color=(70, 86, 52), alpha=150)
        self.paste_ink(ink, 0.3)

    def gate(self, x, y):
        """마을 어귀 문: 길 양옆 판축 문기둥 2개(기와 갓) + 인주 깃발. 길 위는 비워 가독성 유지"""
        half = ROAD_W / 2 + 14
        for py in (y - half, y + half):
            self.shadow(x + 8, py + 4, 16, 9, 0.3)
            body = [(x - 13, py - 34), (x + 13, py - 34), (x + 13, py + 6), (x - 13, py + 6)]
            m = mask_img()
            ImageDraw.Draw(m).polygon([P(*p) for p in body], fill=255)
            wash(self.base, (176, 140, 98), m, 1.0, 2, pool=0.25, blur=0.3)
            cap = [(x - 19, py - 32), (x + 19, py - 32), (x + 13, py - 46), (x - 13, py - 46)]
            m = mask_img()
            ImageDraw.Draw(m).polygon([P(*p) for p in cap], fill=255)
            wash(self.base, PAL['tile'], m, 1.0, 4, pool=0.3, blur=0.3)
            ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
            d = ImageDraw.Draw(ink)
            ink_line(d, body + [body[0]], 1.6, 3, alpha=220)
            ink_line(d, cap + [cap[0]], 1.8, 5, alpha=230)
            for k in range(1, 3):
                ink_line(d, [(x - 12, py - 34 + k * 13), (x + 12, py - 34 + k * 13)], 0.6, k, color=(120, 96, 66), alpha=140)
            self.paste_ink(ink, 0.3)

    def field(self, x, y, w, h, angle_rows=0):
        """조밭: 평행사변형 + 이랑"""
        sk = h * 0.35
        poly = [(x, y), (x + w, y), (x + w - sk, y + h), (x - sk, y + h)]
        m = mask_img()
        ImageDraw.Draw(m).polygon([P(*p) for p in poly], fill=255)
        wash(self.base, PAL['millet'], m, 0.85, self.rng.randint(0, 9999), pool=0.25, blur=1)
        ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
        d = ImageDraw.Draw(ink)
        rows = int(h / 9)
        for k in range(1, rows):
            t = k / rows
            ink_line(d, [(x - sk * t + 4, y + h * t), (x + w - sk * t - 4, y + h * t)], 1.0, k, color=(120, 104, 56), alpha=170)
        ink_line(d, [p for p in poly] + [poly[0]], 1.3, 5, alpha=120)
        self.paste_ink(ink, 0.4)
        self.decor_area += w * h

    def house(self, x, y, w=54, d_=34, h=22, roof='straw', burnt=False, wall=None):
        """초가/기와집(30° 부감): 앞벽 + 지붕"""
        self.shadow(x + w * 0.25, y + 6, w * 0.65, d_ * 0.5, 0.3, dx=14, dy=8)
        wall_col = wall or PAL['earth_wall']
        m = mask_img()
        ImageDraw.Draw(m).rectangle((P(x - w / 2, y - h), P(x + w / 2, y)), fill=255)
        wash(self.base, wall_col, m, 1.0, self.rng.randint(0, 999), pool=0.2, blur=0.5)
        ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
        di = ImageDraw.Draw(ink)
        di.rectangle((P(x - 6, y - h * 0.75), P(x + 6, y)), fill=(70, 52, 36, 255))  # 문
        self.paste_ink(ink, 0.3)
        top = y - h
        poly = [(x - w / 2 - 8, top + 4), (x + w / 2 + 8, top + 4), (x + w / 2 - 4, top - d_ * ELL - 10), (x - w / 2 + 4, top - d_ * ELL - 10)]
        rc = PAL['charred'] if burnt else (PAL['straw'] if roof == 'straw' else PAL['tile'])
        m = mask_img()
        ImageDraw.Draw(m).polygon([P(*p) for p in poly], fill=255)
        wash(self.base, rc, m, 1.0, self.rng.randint(0, 999), pool=0.3, blur=0.5)
        ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
        di = ImageDraw.Draw(ink)
        if burnt:  # 타다 남은 서까래 + 구멍
            di.polygon([P(x - 8, top - 6), P(x + 14, top - 4), P(x + 6, top - 16)], fill=(30, 26, 24, 255))
        else:
            for k in range(1, 7):
                t = k / 7
                px = poly[0][0] + (poly[1][0] - poly[0][0]) * t
                qx = poly[3][0] + (poly[2][0] - poly[3][0]) * t
                ink_line(di, [(px, top + 3), (qx, top - d_ * ELL - 9)], 0.7, k, color=tuple(int(c * 0.7) for c in rc), alpha=160)
        ink_line(di, poly + [poly[0]], 1.8, self.rng.randint(0, 99), alpha=220)
        ink_line(di, [(x - w / 2, top + 4), (x - w / 2, y), (x + w / 2, y), (x + w / 2, top + 4)], 1.6, 3, alpha=200)
        self.paste_ink(ink, 0.4)
        self.decor_area += w * (h + d_)

    def smoke(self, x, y, n=5):
        for k in range(n):
            m = mask_img()
            r = 8 + k * 4
            cx, cy = x + k * 6 + self.rng.uniform(-3, 3), y - k * 13
            ImageDraw.Draw(m).ellipse((P(cx - r, cy - r * 0.7), P(cx + r, cy + r * 0.7)), fill=255)
            self.soft(m, (90, 86, 84), 6, 0.32 - k * 0.04)

    def flag(self, x, y, color, h=46, w=14):
        self.shadow(x + 6, y, 6, 3, 0.25)
        ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
        d = ImageDraw.Draw(ink)
        ink_line(d, [(x, y), (x, y - h)], 2.0, self.rng.randint(0, 99), color=PAL['wood'])
        wave = self.rng.uniform(-3, 3)
        poly = [(x + 1, y - h), (x + w + 1, y - h + 3 + wave), (x + w, y - h + w * 1.5 + wave), (x + 1, y - h + w * 1.5)]
        d.polygon([P(*p) for p in poly], fill=color + (255,))
        ink_line(d, poly + [poly[0]], 1.0, 7, alpha=200)
        self.paste_ink(ink, 0.4)

    def palisade(self, a, b, h=20):
        """목책: 뾰족한 말뚝 줄"""
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        n = int(L / 8)
        ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
        d = ImageDraw.Draw(ink)
        for k in range(n + 1):
            t = k / max(1, n)
            x, y = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
            hh = h * self.rng.uniform(0.85, 1.1)
            d.polygon([P(x - 3, y), P(x + 3, y), P(x + 3, y - hh + 4), P(x, y - hh), P(x - 3, y - hh + 4)], fill=(124, 88, 56, 255))
            ink_line(d, [(x + 3, y), (x + 3, y - hh + 4), (x, y - hh)], 0.8, k, alpha=200)
        ink_line(d, [(a[0], a[1] - h * 0.35), (b[0], b[1] - h * 0.35)], 1.6, 3, color=(80, 56, 36), alpha=230)
        self.paste_ink(ink, 0.3)
        self.shadow((a[0] + b[0]) / 2 + 6, (a[1] + b[1]) / 2 + 2, L / 2, 5, 0.22)
        self.decor_area += L * 12

    def wall(self, a, b, h=24, t=14, col=None):
        """토담(30° 부감): 윗면 띠 + 앞면(아래쪽으로 보이는 높이). 세로 담은 윗면 + 끝 단면"""
        col = col or PAL['earth_wall']
        top_col = (204, 178, 136)
        vertical = abs(b[0] - a[0]) < abs(b[1] - a[1])
        self.shadow((a[0] + b[0]) / 2 + 10, (a[1] + b[1]) / 2 + 6, abs(b[0] - a[0]) / 2 + 10, abs(b[1] - a[1]) / 2 + 8, 0.25)
        ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
        di = ImageDraw.Draw(ink)
        if vertical:
            x = a[0]
            y0, y1 = min(a[1], b[1]), max(a[1], b[1])
            face = [(x - t / 2, y1 - h), (x + t / 2, y1 - h), (x + t / 2, y1), (x - t / 2, y1)]
            topf = [(x - t / 2, y0 - h), (x + t / 2, y0 - h), (x + t / 2, y1 - h), (x - t / 2, y1 - h)]
            side = [(x + t / 2, y0 - h), (x + t / 2 + 5, y0 - h + 4), (x + t / 2 + 5, y1 + 3), (x + t / 2, y1)]
            for poly, c in ((side, tuple(int(v * 0.7) for v in col)), (face, tuple(int(v * 0.85) for v in col)), (topf, top_col)):
                m = mask_img()
                ImageDraw.Draw(m).polygon([P(*p) for p in poly], fill=255)
                wash(self.base, c, m, 1.0, 3, pool=0.2, blur=0.3)
            ink_line(di, [(x - t / 2, y0 - h), (x - t / 2, y1 - h), (x - t / 2, y1), (x + t / 2, y1), (x + t / 2, y0 - h), (x - t / 2, y0 - h)], 1.4, 2, alpha=210)
            for yy in range(int(y0 - h) + 12, int(y1 - h), 12):  # 판축 층
                ink_line(di, [(x - t / 2 + 1, yy), (x + t / 2 - 1, yy)], 0.6, yy, color=(120, 96, 66), alpha=140)
        else:
            m = mask_img()
            ImageDraw.Draw(m).polygon([P(a[0], a[1] - h), P(b[0], b[1] - h), P(b[0], b[1]), P(a[0], a[1])], fill=255)
            wash(self.base, tuple(int(c * 0.85) for c in col), m, 1.0, self.rng.randint(0, 99), pool=0.25, blur=0.4)
            m2 = mask_img()
            ImageDraw.Draw(m2).polygon([P(a[0], a[1] - h - t * ELL), P(b[0], b[1] - h - t * ELL), P(b[0], b[1] - h), P(a[0], a[1] - h)], fill=255)
            wash(self.base, top_col, m2, 1.0, self.rng.randint(0, 99), pool=0.2, blur=0.4)
            ink_line(di, [(a[0], a[1] - h - t * ELL), (b[0], b[1] - h - t * ELL)], 1.2, 1, alpha=160)
            ink_line(di, [(a[0], a[1] - h), (b[0], b[1] - h)], 1.2, 2, alpha=160)
            ink_line(di, [(a[0], a[1]), (b[0], b[1])], 2.0, 3, alpha=220)
            for k in range(1, 3):  # 판축 층
                yy = h * k / 3
                ink_line(di, [(a[0] + 2, a[1] - yy), (b[0] - 2, b[1] - yy)], 0.6, k, color=(120, 96, 66), alpha=130)
        self.paste_ink(ink, 0.4)

    def stream(self, pts, width=26):
        m = mask_img()
        d = ImageDraw.Draw(m)
        for a, b in zip(pts, pts[1:]):
            d.line([P(*a), P(*b)], fill=255, width=int(width * S))
        for p in pts:
            r = width / 2 * S
            d.ellipse((p[0] * S - r, p[1] * S - r, p[0] * S + r, p[1] * S + r), fill=255)
        wash(self.base, PAL['stream'], m, 0.9, self.rng.randint(0, 99), pool=0.35, blur=2)
        ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
        di = ImageDraw.Draw(ink)
        for k, (a, b) in enumerate(zip(pts, pts[1:])):  # 물결
            mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
            ink_line(di, [(mx - 8, my), (mx - 2, my - 2), (mx + 6, my)], 0.8, k, color=(230, 238, 236), alpha=170)
        self.paste_ink(ink, 0.3)

    def bridge(self, x, y, horizontal_road=True, length=86):
        ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
        d = ImageDraw.Draw(ink)
        half = length / 2
        for k in range(-4, 5):
            if horizontal_road:
                d.rectangle((P(x + k * 9 - 4, y - half * 0.55), P(x + k * 9 + 4, y + half * 0.55)), fill=(150, 112, 70, 255))
                ink_line(d, [(x + k * 9 - 4, y - half * 0.55), (x + k * 9 - 4, y + half * 0.55)], 0.6, k, alpha=150)
            else:
                d.rectangle((P(x - half * 0.55, y + k * 9 - 4), P(x + half * 0.55, y + k * 9 + 4)), fill=(150, 112, 70, 255))
        self.paste_ink(ink, 0.3)

    def rock(self, x, y, r=12):
        self.shadow(x + 4, y + 3, r, r * 0.5, 0.25)
        m = mask_img()
        ImageDraw.Draw(m).polygon([P(x - r, y), P(x - r * 0.6, y - r * 0.8), P(x + r * 0.3, y - r), P(x + r, y - r * 0.2), P(x + r * 0.8, y + r * 0.2)], fill=255)
        wash(self.base, (126, 122, 114), m, 1.0, self.rng.randint(0, 99), pool=0.3, blur=0.3)
        ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
        ink_line(ImageDraw.Draw(ink), [(x - r, y), (x - r * 0.6, y - r * 0.8), (x + r * 0.3, y - r), (x + r, y - r * 0.2), (x + r * 0.8, y + r * 0.2)], 1.4, 1, alpha=200)
        self.paste_ink(ink, 0.3)

    def tent(self, x, y, col=(225, 214, 190), w=40):
        self.shadow(x + 8, y + 2, w * 0.55, 8, 0.28)
        m = mask_img()
        poly = [(x - w / 2, y), (x + w / 2, y), (x + w * 0.1, y - w * 0.7), (x - w * 0.1, y - w * 0.7)]
        ImageDraw.Draw(m).polygon([P(*p) for p in poly], fill=255)
        wash(self.base, col, m, 1.0, self.rng.randint(0, 99), pool=0.25, blur=0.3)
        ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
        d = ImageDraw.Draw(ink)
        d.polygon([P(x - 5, y), P(x + 5, y), P(x, y - w * 0.45)], fill=(60, 48, 38, 255))
        ink_line(d, poly + [poly[0]], 1.5, 2, alpha=210)
        self.paste_ink(ink, 0.3)
        self.decor_area += w * w * 0.5

    def altar(self, x, y):
        """3단 석단 제단 + 향로 + 누런 부적 깃발"""
        for k, (rx, h) in enumerate([(62, 10), (46, 10), (30, 10)]):
            yy = y - k * 12
            self.shadow(x, yy + 2, rx, rx * ELL, 0.22 if k == 0 else 0.1)
            m = mask_img()
            d = ImageDraw.Draw(m)
            d.ellipse((P(x - rx, yy - rx * ELL + h), P(x + rx, yy + rx * ELL + h)), fill=255)
            d.rectangle((P(x - rx, yy), P(x + rx, yy + h)), fill=255)
            blend(self.base, (110, 104, 96), m)
            m2 = mask_img()
            ImageDraw.Draw(m2).ellipse((P(x - rx, yy - rx * ELL), P(x + rx, yy + rx * ELL)), fill=255)
            wash(self.base, (150, 144, 132), m2, 1.0, k, pool=0.15, blur=0.3)
            ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
            ink_line(ImageDraw.Draw(ink), ellipse_pts(x, yy, rx, rx * ELL), 1.4, k, alpha=200)
            self.paste_ink(ink, 0.3)
        # 향로 + 부적 깃발 + 망령빛
        glow = mask_img()
        ImageDraw.Draw(glow).ellipse((P(x - 80, y - 70), P(x + 80, y + 30)), fill=255)
        self.soft(glow, (127, 200, 184), 18, 0.22)
        ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
        d = ImageDraw.Draw(ink)
        d.ellipse((P(x - 9, y - 40), P(x + 9, y - 28)), fill=(120, 84, 40, 255))
        ink_line(d, ellipse_pts(x, y - 34, 9, 6), 1.2, 3, alpha=220)
        self.paste_ink(ink, 0.3)
        for dx in (-44, 44):
            self.flag(x + dx, y - 4, PAL['yt_yellow'], h=52, w=12)

    # ── 공통 마무리 ──
    def finish(self, grade):
        """색 보정: grade = (색온도 +, 채도 배율, 명도 배율)"""
        b = self.base
        warm, sat, bright = grade
        if warm:
            b[..., 0] *= 1 + warm * 0.6
            b[..., 2] *= 1 - warm * 0.6
        if sat != 1:
            gray = b.mean(axis=2, keepdims=True)
            b[:] = gray + (b - gray) * sat
        b *= bright
        # 가장자리 비네팅(한지 가장자리)
        yy, xx = np.mgrid[0:H * S, 0:W * S].astype(np.float32)
        v = ((xx / (W * S) - 0.5) ** 2 + (yy / (H * S) - 0.5) ** 2) ** 0.5
        b *= (1.02 - np.clip(v - 0.42, 0, 1) * 0.35)[..., None]
        img = Image.fromarray(np.clip(b, 0, 255).astype(np.uint8)).resize((W, H), Image.LANCZOS)
        return img


# ───────────────────────── 스테이지별 구성 ─────────────────────────
def scatter(p, n, kinds, seed, area=None, size=(0.8, 1.2)):
    rng = random.Random(seed)
    placed = 0
    tries = 0
    while placed < n and tries < n * 60:
        tries += 1
        x0, y0, x1, y1 = area or (10, 60, W - 10, H - 10)
        x, y = rng.uniform(x0, x1), rng.uniform(y0, y1)
        s = rng.uniform(*size)
        if not p.free(x, y, 18 * s):
            continue
        p.tree(x, y, s, rng.choice(kinds))
        p.blocked.append((x, y, 26 * s))
        placed += 1


def stage_1_1(st):
    """탁현 의병: 초여름 정오. 황토 단일 길, 조밭·뽕나무·버드나무, 토담 마을(본진), 의용군 깃발, 개울"""
    p = Painter(st, 11)
    p.shadow_mult = 1.0
    p.ground(None)
    p.stream([(-20, 706), (120, 700), (250, 712), (400, 702), (520, 704), (700, 712), (780, 730)], 22)
    p.road()
    # 탁현 마을(본진): 세로 토담 + 문루(길 위) + 초가
    ex, ey = 1130, 330
    p.wall((ex, 150), (ex, ey - ROAD_W / 2 - 22), h=22, t=18)
    p.wall((ex, ey + ROAD_W / 2 + 44), (ex, 540), h=22, t=18)
    p.gate(ex, ey)
    for (x, y) in [(1205, 215), (1250, 160), (1200, 470), (1255, 520)]:
        p.house(x, y)
    p.blocked += [(1210, 200, 90), (1210, 490, 90), (ex, 250, 40), (ex, 430, 40)]
    for (x, y) in [(ex + 22, ey - ROAD_W / 2 - 18), (ex + 22, ey + ROAD_W / 2 + 18)]:
        p.flag(x, y, PAL['vermilion'], h=60)
    # 조밭
    for (x, y, w, h) in [(40, 390, 100, 74), (460, 610, 120, 56), (960, 616, 130, 60), (680, 66, 140, 54), (980, 70, 120, 56)]:
        if p.free(x + w / 2, y + h / 2, 8):
            p.field(x, y, w, h)
            p.blocked.append((x + w / 2, y + h / 2, max(w, h) * 0.7))
    # 도원(복사꽃) 숲: 마을 아래 개울가
    for (x, y, s_) in [(1100, 690, 1.0), (1160, 700, 1.1), (1225, 684, 0.95), (585, 700, 0.9)]:
        if p.free(x, y, 4):
            p.tree(x, y, s_, 'peach')
            p.blocked.append((x, y, 30))
    # 버드나무: 개울가 / 뽕나무·둥근 나무: 들판
    for (x, y) in [(60, 676), (330, 660), (720, 690)]:
        if p.free(x, y, 4):
            p.tree(x, y, 1.0, 'willow')
            p.blocked.append((x, y, 30))
    scatter(p, 26, ['round', 'mulberry', 'mulberry', 'round'], 12, size=(0.8, 1.25))
    p.tufts(140, 13)
    for (x, y) in [(150, 470), (770, 640)]:
        if p.free(x, y, 6):
            p.flag(x, y, PAL['vermilion'])
    for s_ in p.slots:
        p.slot_stone(*s_)
    return p.finish((0, 1.0, 1.0)), p


def stage_1_2(st):
    """청주 구원: 늦은 오후(색온도 +10%, 그림자 +15%). 2갈래 길, 불탄 초가·연기, 모병소, 황건 깃발, 청주 성벽(본진)"""
    p = Painter(st, 21)
    p.shadow_mult = 1.15
    p.ground(((214, 160, 96), 0.08))
    p.road()
    # 청주성(본진): 세로 성벽 + 길 양옆 문기둥 + 성안 기와집
    ex, ey = 1200, 590
    p.wall((ex, 410), (ex, ey - ROAD_W / 2 - 24), h=34, t=24, col=(150, 132, 108))
    p.wall((ex, ey + ROAD_W / 2 + 46), (ex, 724), h=34, t=24, col=(150, 132, 108))
    p.gate(ex, ey)
    p.house(1250, 470, w=56, d_=34, h=26, roof='tile')
    p.flag(ex + 24, ey - ROAD_W / 2 - 20, PAL['vermilion'], h=62)
    p.flag(ex + 24, ey + ROAD_W / 2 + 20, PAL['vermilion'], h=62)
    p.blocked += [(1240, 470, 60), (ex, 470, 40), (ex, 700, 40)]
    # 모병소 바닥(건물은 게임이 그림)
    for o in p.objects:
        m = mask_img()
        ImageDraw.Draw(m).ellipse((P(o['x'] - 74, o['y'] - 6), P(o['x'] + 74, o['y'] + 52)), fill=255)
        wash(p.base, (176, 150, 104), m, 0.5, 3, pool=0.2, blur=4)
    # 불탄 마을(두 갈래 사이 띠) + 연기
    for (x, y, burnt) in [(735, 410, True), (180, 420, True), (470, 418, True), (610, 418, False)]:
        if p.free(x, y, -6):
            p.house(x, y, w=50, d_=30, h=20, burnt=burnt)
            p.blocked.append((x, y, 44))
            if burnt:
                p.smoke(x + 6, y - 44, 6)
    for (x, y, burnt) in [(1000, 90, True), (1060, 120, False), (60, 300, True)]:
        if p.free(x, y, -6):
            p.house(x, y, burnt=burnt)
            p.blocked.append((x, y, 50))
            if burnt:
                p.smoke(x + 6, y - 48, 6)
    # 황건 깃발 산재
    for (x, y) in [(40, 360), (560, 70), (1140, 250), (1260, 300), (960, 700), (740, 470), (260, 470), (1100, 400)]:
        if p.free(x, y, -4):
            p.flag(x, y, PAL['yt_yellow'], h=50)
            p.blocked.append((x, y, 20))
    for (x, y) in [(1140, 330), (1210, 360), (60, 460), (1040, 700), (430, 700)]:
        if p.free(x, y, 4):
            p.rock(x, y, 15)
            p.blocked.append((x, y, 22))
    scatter(p, 22, ['round', 'round', 'willow'], 22, size=(0.8, 1.2))
    p.tufts(120, 23)
    for s_ in p.slots:
        p.slot_stone(*s_)
    return p.finish((0.05, 1.0, 1.0)), p


def stage_1_3(st):
    """광종 결전: 흐린 황혼(채도 -15%, 명도 -10%). 황건 본진 목책·누런 깃발 숲, 중앙 제단, 2경로 + 공중 진입"""
    p = Painter(st, 31)
    p.shadow_mult = 0.8
    p.ground(((120, 120, 128), 0.12))
    # 하늘 여백: 왼쪽 가운데(공중 진입) 옅은 안개
    m = mask_img()
    ImageDraw.Draw(m).ellipse((P(-160, 290), P(260, 460)), fill=255)
    p.soft(m, (226, 222, 214), 40, 0.55)
    p.road()
    p.blocked.append((70, 360, 70))  # 「공중 경로」 표기 자리
    # 중앙 제단(망령이 도는 곳)
    if p.air:
        ax, ay = 390, 375
        p.altar(ax, ay + 18)
        p.blocked.append((ax, ay, 90))
    # 황건 본진 목책: 위·아래 가장자리 + 갈래 안쪽
    for a, b in [((300, 66), (480, 66)), ((560, 66), (740, 66)), ((300, 714), (480, 714)), ((560, 714), (740, 714)), ((40, 210), (40, 300)), ((40, 460), (40, 560))]:
        if a[0] == b[0]:
            continue
        p.palisade(a, b)
    # 황건 막사(누런 천막)
    for (x, y) in [(400, 700), (650, 700), (900, 100), (960, 140), (60, 690), (180, 700), (1010, 700)]:
        if p.free(x, y, -2):
            p.tent(x, y, col=(214, 190, 120), w=44)
            p.blocked.append((x, y, 30))
    # 누런 깃발 숲
    rng = random.Random(33)
    n = 0
    for _ in range(600):
        if n >= 34:
            break
        x, y = rng.uniform(20, 1060), rng.uniform(70, 712)
        if p.free(x, y, 2):
            p.flag(x, y, PAL['yt_yellow'], h=rng.uniform(44, 62), w=13)
            p.blocked.append((x, y, 18))
            n += 1
    # 관군 진영(본진): 오른쪽 위·아래 흰 막사 + 인주 깃발
    for (x, y) in [(1230, 300), (1180, 250), (1250, 520), (1205, 680), (1262, 690)]:
        if p.free(x, y, -4):
            p.tent(x, y, col=(236, 228, 210), w=46)
            p.blocked.append((x, y, 34))
    p.flag(1270, 360, PAL['vermilion'], h=62)
    p.flag(1200, 345, PAL['vermilion'], h=62)
    p.flag(1270, 455, PAL['vermilion'], h=62)
    for (x, y) in [(1100, 180), (1150, 120), (1080, 680)]:
        if p.free(x, y, 4):
            p.rock(x, y, 16)
            p.blocked.append((x, y, 24))
    scatter(p, 12, ['round'], 34, size=(0.7, 1.05))
    p.tufts(80, 35)
    for s in p.slots:
        p.slot_stone(*s)
    return p.finish((-0.02, 0.85, 0.9)), p


def main():
    out = os.path.join(ROOT, 'public', 'maps')
    os.makedirs(out, exist_ok=True)
    only = sys.argv[1:]
    for sid, fn in [('1-1', stage_1_1), ('1-2', stage_1_2), ('1-3', stage_1_3)]:
        if only and sid not in only:
            continue
        st = json.load(open(os.path.join(ROOT, 'public', 'data', 'stages', f'{sid}.json'), encoding='utf-8'))
        img, p = fn(st)
        path = os.path.join(out, f'{sid}.png')
        img.save(path, optimize=True)
        print(sid, path, f'장식 면적 {p.decor_area / (W * H) * 100:.1f}%')


if __name__ == '__main__':
    main()
