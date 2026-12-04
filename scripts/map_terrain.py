"""맵 지형지물(build_maps_v2.py에서 사용): 언덕·연못·맨땅 + 덤불·바위 무더기·대숲·마을 소품·전장 잔해

- 바닥형(길보다 먼저 칠함): hill(언덕 음영 + 먹 준), pond(연못), bare(맨땅·진흙)
- 세움형(깊이 정렬 큐): bush, rock_pile, bamboo, haystack, woodpile, cart, well, jars, fence, stump, stele, spears, debris, lotus
- 배치: 낮은 소품은 길 가장자리 14px까지(유닛을 가리지 않음), 키 큰 것은 기존 규칙(길+40px)
"""
import math
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

import build_maps as bm
import build_maps_ai as ai
from build_maps import ELL, H, P, PAL, ROAD_W, S, W, mask_img

INK = PAL['ink']


def arr(m):
    return np.asarray(m, np.float32) / 255.0


# ───────────────────────── 배치 판정 ─────────────────────────
def free_low(self, x, y, r=8, road_pad=14):
    """낮은 소품 자리: 길 가장자리 road_pad, 부지 46px, 오브젝트 80px, 기존 장식과 겹치지 않음"""
    if x < 6 or x > W - 6 or y < 50 or y > H - 4:
        return False
    for road in self.roads:
        for a, b in zip(road, road[1:]):
            if bm.seg_dist((x, y), a, b) < ROAD_W / 2 + road_pad + r:
                return False
    for sx, sy in self.slots:
        if math.hypot(x - sx, y - sy) < 46 + r:
            return False
    for o in self.objects:
        if math.hypot(x - o['x'], y - o['y']) < 80 + r:
            return False
    for bx, by, br in self.blocked:
        if math.hypot(x - bx, y - by) < br + r:
            return False
    for road in self.roads:
        fy = road[1][1] - 52
        if abs(x - 46) < 48 + r and abs(y - fy) < 48 + r:
            return False
    return True


def avoid_map(self):
    """1 = 지형 칠 가능, 0 = 길·부지(언덕 음영이 길 위에 번지지 않게)"""
    if getattr(self, '_avoid', None) is not None:
        return self._avoid
    m = mask_img()
    d = ImageDraw.Draw(m)
    for road in self.roads:
        d.line([P(*q) for q in road], fill=255, width=int((ROAD_W + 28) * S), joint='curve')
        for q in road:
            r = (ROAD_W / 2 + 14) * S
            d.ellipse((q[0] * S - r, q[1] * S - r, q[0] * S + r, q[1] * S + r), fill=255)
    for sx, sy in self.slots:
        d.ellipse((P(sx - 44, sy - 32), P(sx + 44, sy + 34)), fill=255)
    self._avoid = 1 - arr(m.filter(ImageFilter.GaussianBlur(8 * S)))
    return self._avoid


class Local:
    """작은 RGBA 캔버스(2배)에 그린 뒤 화면 (x0, y0)에 합성"""

    def __init__(self, x0, y0, w, h):
        self.x0, self.y0 = x0, y0
        self.img = Image.new('RGBA', (int(w * S), int(h * S)), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.img)

    def p(self, x, y):
        return ((x - self.x0) * S, (y - self.y0) * S)

    def ell(self, cx, cy, rx, ry, fill, outline=None, width=1.0):
        self.d.ellipse((self.p(cx - rx, cy - ry), self.p(cx + rx, cy + ry)), fill=fill, outline=outline, width=max(1, int(width * S)) if outline else 0)

    def poly(self, pts, fill, outline=None, width=1.0):
        self.d.polygon([self.p(*q) for q in pts], fill=fill)
        if outline:
            self.line(pts + [pts[0]], outline, width)

    def line(self, pts, fill, width=1.0):
        self.d.line([self.p(*q) for q in pts], fill=fill, width=max(1, int(width * S)), joint='curve')

    def put(self, painter, blur=0.25):
        img = self.img
        if blur:
            img = img.filter(ImageFilter.GaussianBlur(blur * S))
        a_ = np.asarray(img, np.float32)
        X0, Y0 = int(round(self.x0 * S)), int(round(self.y0 * S))
        ax0, ay0 = max(0, X0), max(0, Y0)
        ax1, ay1 = min(W * S, X0 + img.width), min(H * S, Y0 + img.height)
        if ax1 <= ax0 or ay1 <= ay0:
            return
        sub = a_[ay0 - Y0:ay1 - Y0, ax0 - X0:ax1 - X0]
        al = sub[..., 3:4] / 255
        painter.base[ay0:ay1, ax0:ax1] = painter.base[ay0:ay1, ax0:ax1] * (1 - al) + sub[..., :3] * al


def mix(c, k):
    return tuple(int(max(0, min(255, v * k))) for v in c)


# ───────────────────────── 바닥형 지형 ─────────────────────────
def hill(self, cx, cy, rx, ry, seed, tone=(122, 140, 84), strength=1.0):
    """완만한 언덕: 높이장 → 좌상단 광원 음영 + 우하단 먹 준(皴)"""
    rng = random.Random(seed)
    pad = int(max(rx, ry) * 0.9)
    x0, y0 = int(max(0, cx - rx - pad)), int(max(0, cy - ry - pad))
    x1, y1 = int(min(W, cx + rx + pad)), int(min(H, cy + ry + pad))
    if x1 <= x0 or y1 <= y0:
        return
    # 높이장(실수 연산, 띠 무늬 없음): 봉우리 2~3개 가우스 합
    ys, xs = np.mgrid[y0 * S:y1 * S, x0 * S:x1 * S].astype(np.float32) / S
    hf = np.zeros_like(xs)
    for k in range(rng.randint(2, 3)):
        ox, oy = rng.uniform(-0.35, 0.35) * rx, rng.uniform(-0.3, 0.3) * ry
        sc = rng.uniform(0.55, 0.8)
        hf += np.exp(-(((xs - cx - ox) / (rx * sc)) ** 2 + ((ys - cy - oy) / (ry * sc)) ** 2))
    hf /= hf.max() + 1e-6
    gy, gx = np.gradient(hf)
    sh = gx + gy * 1.3  # 좌상단 광원: 좌상 비탈이 밝음
    sh /= (np.abs(sh).max() + 1e-6)
    sh = np.sign(sh) * np.abs(sh) ** 0.8
    av = avoid_map(self)[y0 * S:y1 * S, x0 * S:x1 * S]
    box = (x0 * S, y0 * S, x1 * S, y1 * S)
    bm.blend(self.base, tone, hf * 0.3 * av * strength, 1.0, box)
    bm.blend(self.base, (236, 232, 196), np.clip(sh * 1.4, 0, 1) * 0.6 * av * strength, 1.0, box)
    bm.blend(self.base, (58, 66, 44), np.clip(-sh * 1.4, 0, 1) * 0.42 * av * strength, 1.0, box)
    # 먹 준: 그늘 쪽 짧은 붓질(등고선 따라)
    ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    di = ImageDraw.Draw(ink)
    av_full = avoid_map(self)
    for k in range(int(4 + rx / 12)):
        t = rng.uniform(0.1, 1.3) * math.pi / 2  # 오른쪽 아래 그늘
        lv = rng.uniform(0.45, 0.75)
        px, py = cx + math.cos(t) * rx * lv, cy + math.sin(t) * ry * lv
        if not (0 <= px < W and 0 <= py < H) or av_full[int(py * S), int(px * S)] < 0.8:
            continue
        L = rng.uniform(6, 14)
        tx, ty = -math.sin(t), math.cos(t) * ELL
        pts = [(px - tx * L / 2, py - ty * L / 2), (px + tx * L / 2 + rng.uniform(-1, 1), py + ty * L / 2 + rng.uniform(-1, 1))]
        bm.ink_line(di, pts, rng.uniform(0.7, 1.3), rng.randint(0, 9999), rough=0.4, alpha=int(90 * strength))
    self.paste_ink(ink, 0.35)
    self.blocked.append((cx, cy, min(rx, ry) * 0.35))  # 언덕 위에도 소품은 올 수 있게 중심만 살짝


def blob_poly(cx, cy, rx, ry, rng, n=30, jitter=0.18):
    ph = [rng.uniform(0, 6.28) for _ in range(3)]
    pts = []
    for k in range(n):
        a = 2 * math.pi * k / n
        r = 1 + jitter * (0.6 * math.sin(2 * a + ph[0]) + 0.3 * math.sin(3 * a + ph[1]) + 0.2 * math.sin(5 * a + ph[2]))
        pts.append((cx + math.cos(a) * rx * r, cy + math.sin(a) * ry * r))
    return pts


def pond(self, cx, cy, rx, ry, seed, lotus=True):
    rng = random.Random(seed)
    pts = blob_poly(cx, cy, rx, ry, rng)
    bank = mask_img()
    ImageDraw.Draw(bank).polygon([P(*q) for q in blob_poly(cx + 2, cy + 2, rx + 9, ry + 7, random.Random(seed))], fill=255)
    bm.wash(self.base, (190, 176, 134), bank, 0.8, seed, pool=0.15, blur=2)
    water = mask_img()
    ImageDraw.Draw(water).polygon([P(*q) for q in pts], fill=255)
    wa = arr(water.filter(ImageFilter.GaussianBlur(1.2 * S)))
    deep = arr(water.filter(ImageFilter.GaussianBlur(min(rx, ry) * 0.5 * S)))
    col = np.stack([np.full_like(wa, 132), np.full_like(wa, 164), np.full_like(wa, 162)], -1)
    col *= (1 - deep[..., None] * 0.35)
    # 좌상단 둑 그림자(물에 비친 둑)
    shadow = np.clip(wa - np.roll(np.roll(wa, int(7 * S), 0), int(7 * S), 1), 0, 1)
    self.base[:] = self.base * (1 - wa[..., None]) + col * wa[..., None]
    bm.blend(self.base, (40, 52, 50), arr(Image.fromarray((shadow * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3 * S))) * 0.35)
    ink = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(ink)
    bm.ink_line(d, pts + pts[:1], 1.2, seed, rough=0.5, alpha=150)
    for k in range(int(rx / 8)):  # 물결
        x, y = cx + rng.uniform(-0.6, 0.6) * rx, cy + rng.uniform(-0.5, 0.5) * ry
        L = rng.uniform(4, 9)
        d.line([P(x - L, y), P(x + L, y)], fill=(236, 244, 240, 150), width=int(1.0 * S))
    self.paste_ink(ink, 0.3)
    if lotus:  # 연잎
        L = Local(cx - rx, cy - ry, rx * 2, ry * 2)
        for k in range(int(rx / 6)):
            a, r = rng.uniform(0, 6.28), rng.uniform(0.2, 0.75)
            x, y = cx + math.cos(a) * rx * r, cy + math.sin(a) * ry * r
            s = rng.uniform(3.5, 6)
            L.ell(x, y, s, s * ELL, (92, 124, 70, 255), (48, 64, 40, 255), 0.6)
            L.line([(x, y), (x + s * 0.8, y - s * 0.2)], (60, 82, 48, 255), 0.6)
            if rng.random() < 0.25:
                L.ell(x + 1, y - 2, 2, 1.6, (236, 176, 186, 255))
        L.put(self, 0.2)
    # 갈대: 둑 가장자리
    reed = Local(cx - rx - 20, cy - ry - 30, rx * 2 + 40, ry * 2 + 50)
    for q in pts:
        if rng.random() < 0.5:
            for j in range(rng.randint(2, 4)):
                x0 = q[0] + rng.uniform(-3, 3)
                Lr = rng.uniform(9, 17)
                tip = (x0 + rng.uniform(-3, 3), q[1] - Lr)
                reed.line([(x0, q[1] + 2), tip], (84, 100, 56, 230), 0.9)
                if rng.random() < 0.3:
                    reed.ell(tip[0], tip[1] + 2, 1.3, 3, (120, 92, 60, 240))
    reed.put(self, 0.15)
    self.blocked.append((cx, cy, max(rx, ry) + 10))


def bare(self, cx, cy, rx, ry, seed, col=(176, 150, 110), alpha=0.45):
    """맨땅·진흙 얼룩 + 잔돌"""
    rng = random.Random(seed)
    m = mask_img()
    ImageDraw.Draw(m).polygon([P(*q) for q in blob_poly(cx, cy, rx, ry, rng, jitter=0.3)], fill=255)
    a = arr(m.filter(ImageFilter.GaussianBlur(5 * S))) * avoid_map(self)
    bm.blend(self.base, col, a * alpha)
    ink = Local(cx - rx, cy - ry, rx * 2, ry * 2)
    for k in range(int(rx / 3)):
        x, y = cx + rng.uniform(-0.8, 0.8) * rx, cy + rng.uniform(-0.7, 0.7) * ry
        r = rng.uniform(0.8, 2.0)
        ink.ell(x, y, r, r * 0.7, rng.choice(((128, 112, 88, 220), (206, 192, 160, 220))))
    ink.put(self, 0.15)


# ───────────────────────── 세움형 소품(깊이 정렬) ─────────────────────────
def q(self, y, fn):
    self.queue.append((y, len(self.queue), fn))


def bush(self, x, y, s=1.0, tone=None, berries=False):
    rng = random.Random(int(x * 31 + y * 17))
    tone = tone or rng.choice(((96, 108, 64), (108, 116, 70), (86, 98, 62), (112, 112, 66)))

    def draw():
        self.shadow(x + 3, y + 1, 15 * s, 6 * s, 0.32, dx=6, dy=3)
        L = Local(x - 26 * s, y - 30 * s, 52 * s, 36 * s)
        blobs = []
        for k in range(rng.randint(5, 7)):
            bx, by = x + rng.uniform(-11, 11) * s, y - 7 * s + rng.uniform(-7, 4) * s
            r = rng.uniform(6, 9.5) * s
            blobs.append((bx, by, r))
        blobs.sort(key=lambda t: t[1])
        for bx, by, r in blobs:  # 먹 외곽(합집합)
            L.ell(bx, by, r + 1.0, r * 0.85 + 1.0, INK + (190,))
        for bx, by, r in blobs:
            L.ell(bx, by, r, r * 0.85, mix(tone, rng.uniform(0.85, 1.05)) + (255,))
        for bx, by, r in blobs:  # 좌상단 빛
            L.ell(bx - r * 0.3, by - r * 0.35, r * 0.5, r * 0.36, mix(tone, 1.25) + (150,))
        for k in range(int(18 * s)):  # 잎 결
            bx, by, r = rng.choice(blobs)
            px, py = bx + rng.uniform(-r, r) * 0.7, by + rng.uniform(-r, r) * 0.6
            L.line([(px, py), (px + 1.6, py - 1.2)], mix(tone, 0.6) + (200,), 0.6)
        if berries:
            for k in range(6):
                bx, by, r = rng.choice(blobs)
                L.ell(bx + rng.uniform(-r, r) * 0.6, by + rng.uniform(-r, r) * 0.5, 1.2, 1.2, (196, 64, 52, 255))
        L.put(self, 0.25)
    q(self, y, draw)


def rock_pile(self, x, y, size=1.0, kind=None):
    ai.assets()
    rng = random.Random(int(x * 7 + y * 13))
    idx = kind if kind is not None else rng.choice((6, 9, 10, 11, 7))

    def draw():
        w = 34 * size if idx in (6, 10) else 30 * size
        self.shadow(x + 5, y + 1, w * 0.55, w * 0.2, 0.3, dx=8, dy=3)
        ai.paste(self, ai.PROPS[idx], x, y + 3 * size, width=w * 1.25)
    q(self, y, draw)


def bamboo(self, x, y, n=9, h=58):
    rng = random.Random(int(x * 3 + y * 5))

    def draw():
        self.shadow(x + 10, y + 2, 22, 7, 0.3, dx=14, dy=4)
        L = Local(x - 40, y - h - 30, 80, h + 36)
        stalks = sorted([(x + rng.uniform(-16, 16), y + rng.uniform(-5, 4), h * rng.uniform(0.7, 1.1), rng.uniform(-0.12, 0.12)) for _ in range(n)], key=lambda t: t[1])
        for sx, sy, hh, lean in stalks:
            top = (sx + lean * hh, sy - hh)
            L.line([(sx, sy), top], INK + (240,), 3.0)
            L.line([(sx, sy), top], (112, 140, 72, 255), 1.9)
            for k in range(1, 5):  # 마디
                t = k / 5
                nx, ny = sx + lean * hh * t, sy - hh * t
                L.line([(nx - 1.5, ny), (nx + 1.5, ny)], INK + (220,), 0.7)
            for k in range(rng.randint(3, 5)):  # 잎(먹 붓 잎)
                t = rng.uniform(0.55, 1.0)
                lx, ly = sx + lean * hh * t, sy - hh * t
                ang = rng.uniform(-2.6, -0.5) if rng.random() < 0.5 else rng.uniform(0.2, 0.9)
                Lf = rng.uniform(8, 13)
                ex, ey = lx + math.cos(ang) * Lf, ly + math.sin(ang) * Lf * 0.6 + 3
                mx, my = (lx + ex) / 2, (ly + ey) / 2
                nx, ny = -(ey - ly), (ex - lx)
                nn = math.hypot(nx, ny) or 1
                L.poly([(lx, ly), (mx + nx / nn * 1.8, my + ny / nn * 1.8), (ex, ey), (mx - nx / nn * 0.8, my - ny / nn * 0.8)], rng.choice(((70, 98, 50, 245), (92, 122, 60, 245), (54, 76, 44, 245))))
        L.put(self, 0.2)
    q(self, y, draw)


def haystack(self, x, y, s=1.0):
    def draw():
        self.shadow(x + 6, y + 1, 16 * s, 6 * s, 0.32, dx=8, dy=3)
        L = Local(x - 22 * s, y - 34 * s, 44 * s, 40 * s)
        r = 14 * s
        dome = [(x + math.cos(a) * r, y - 2 * s + math.sin(a) * r * 1.35 * (1 if a > math.pi else 0.35)) for a in np.linspace(0, 2 * math.pi, 30)]
        L.poly(dome, (204, 168, 92, 255), INK + (240,), 1.2)
        for k in range(-3, 4):  # 짚 결
            L.line([(x + k * 3.5 * s, y - 2 * s), (x + k * 2 * s, y - 16 * s - (3 - abs(k)) * 1.5 * s)], (150, 118, 58, 220), 0.7)
        L.ell(x - 4 * s, y - 14 * s, 6 * s, 4 * s, (232, 204, 140, 170))
        L.line([(x - 12 * s, y - 9 * s), (x + 12 * s, y - 9 * s)], (110, 80, 40, 255), 1.0)  # 새끼줄
        L.line([(x, y - 21 * s), (x + 1, y - 27 * s)], (150, 118, 58, 255), 1.4)
        L.put(self, 0.2)
    q(self, y, draw)


def woodpile(self, x, y):
    def draw():
        self.shadow(x + 5, y + 1, 18, 6, 0.3, dx=7, dy=3)
        L = Local(x - 24, y - 26, 48, 30)
        rows = [(3, y - 3), (2, y - 9), (1, y - 15)]
        for n, yy in rows:
            for k in range(n):
                cx = x + (k - (n - 1) / 2) * 9
                L.ell(cx, yy, 4.6, 4.2, (176, 138, 90, 255), INK + (240,), 0.8)
                L.ell(cx, yy, 2.2, 2.0, None, (120, 88, 52, 255), 0.5)
        L.put(self, 0.2)
    q(self, y, draw)


def cart(self, x, y, flip=False, broken=False):
    f = -1 if flip else 1

    def draw():
        self.shadow(x + 6, y + 2, 26, 8, 0.3, dx=8, dy=3)
        L = Local(x - 44, y - 34, 88, 42)
        wood, dark = (140, 100, 62, 255), (92, 64, 40, 255)
        bed = [(x - 20 * f, y - 14), (x + 16 * f, y - 18), (x + 20 * f, y - 8), (x - 16 * f, y - 4)]
        L.poly(bed, wood, INK + (240,), 1.0)
        for k in (0.33, 0.66):
            a = (bed[0][0] + (bed[1][0] - bed[0][0]) * k, bed[0][1] + (bed[1][1] - bed[0][1]) * k)
            b = (bed[3][0] + (bed[2][0] - bed[3][0]) * k, bed[3][1] + (bed[2][1] - bed[3][1]) * k)
            L.line([a, b], dark, 0.6)
        if not broken:  # 끌채
            L.line([(x + 18 * f, y - 12), (x + 38 * f, y - 16)], INK + (255,), 2.2)
            L.line([(x + 18 * f, y - 12), (x + 38 * f, y - 16)], wood, 1.2)
        # 짐(볏단·자루)
        L.ell(x - 4 * f, y - 18, 9, 5, (200, 180, 130, 255), INK + (230,), 0.8)
        L.ell(x + 7 * f, y - 20, 7, 4.5, (186, 158, 104, 255), INK + (230,), 0.8)
        wx = x - 2 * f
        ry_ = 9
        if broken:
            L.ell(x + 26 * f, y + 1, 9, 3, (120, 88, 56, 255), INK + (240,), 1.0)
        L.ell(wx, y - 4, 4, ry_, (120, 88, 56, 255), INK + (255,), 1.2)
        L.ell(wx, y - 4, 1.4, 2.6, INK + (255,))
        L.put(self, 0.2)
    q(self, y, draw)


def well(self, x, y):
    def draw():
        self.shadow(x + 4, y + 2, 18, 8, 0.3, dx=7, dy=3)
        L = Local(x - 24, y - 46, 48, 52)
        L.ell(x, y - 4, 15, 15 * ELL + 2, (150, 144, 132, 255), INK + (255,), 1.1)
        L.d.rectangle((L.p(x - 15, y - 9), L.p(x + 15, y - 4)), fill=(132, 126, 116, 255))
        L.ell(x, y - 9, 15, 15 * ELL, (170, 164, 150, 255), INK + (255,), 1.1)
        L.ell(x, y - 9, 10, 10 * ELL, (54, 70, 72, 255), INK + (255,), 0.8)
        for k in range(8):  # 돌 이음
            a = k / 8 * 2 * math.pi
            L.line([(x + math.cos(a) * 10, y - 9 + math.sin(a) * 6), (x + math.cos(a) * 15, y - 9 + math.sin(a) * 9.3)], INK + (160,), 0.5)
        for sx in (-13, 13):  # 도르래 틀
            L.line([(x + sx, y - 9), (x + sx, y - 34)], INK + (255,), 2.0)
            L.line([(x + sx, y - 9), (x + sx, y - 34)], (128, 92, 58, 255), 1.0)
        L.poly([(x - 18, y - 33), (x + 18, y - 33), (x + 12, y - 42), (x - 12, y - 42)], (110, 106, 98, 255), INK + (255,), 1.0)
        L.line([(x, y - 30), (x, y - 16)], (80, 60, 40, 255), 0.6)
        L.ell(x, y - 15, 2.5, 2, (128, 92, 58, 255), INK + (255,), 0.6)
        L.put(self, 0.2)
    q(self, y, draw)


def jars(self, x, y, n=4):
    rng = random.Random(int(x + y * 3))

    def draw():
        self.shadow(x + 4, y + 1, 18, 6, 0.3, dx=6, dy=3)
        L = Local(x - 26, y - 26, 52, 30)
        items = sorted([(x + rng.uniform(-13, 13), y - rng.uniform(0, 7), rng.uniform(0.75, 1.1)) for _ in range(n)], key=lambda t: t[1])
        for jx, jy, s in items:
            col = rng.choice(((112, 72, 46), (96, 62, 40), (126, 84, 52)))
            L.ell(jx, jy - 8 * s, 7 * s, 8 * s, col + (255,), INK + (255,), 0.9)
            L.ell(jx - 2 * s, jy - 11 * s, 2.5 * s, 3.5 * s, mix(col, 1.45) + (200,))
            L.ell(jx, jy - 15.5 * s, 3.8 * s, 1.6 * s, mix(col, 0.6) + (255,), INK + (255,), 0.6)
        L.put(self, 0.2)
    q(self, y, draw)


def fence(self, a, b, posts=None):
    """나무 울타리(낮음)"""
    def draw():
        L = Local(min(a[0], b[0]) - 6, min(a[1], b[1]) - 20, abs(b[0] - a[0]) + 12, abs(b[1] - a[1]) + 26)
        n = posts or max(2, int(math.hypot(b[0] - a[0], b[1] - a[1]) / 12))
        pts = [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n + 1)]
        for hh in (6, 11):
            L.line([(p_[0], p_[1] - hh) for p_ in pts], INK + (230,), 1.6)
            L.line([(p_[0], p_[1] - hh) for p_ in pts], (150, 112, 70, 255), 0.8)
        for px, py in pts:
            L.line([(px, py), (px, py - 15)], INK + (255,), 2.2)
            L.line([(px, py), (px, py - 15)], (128, 92, 58, 255), 1.2)
        L.put(self, 0.2)
    q(self, max(a[1], b[1]), draw)


def stump(self, x, y):
    def draw():
        self.shadow(x + 3, y + 1, 8, 3, 0.3, dx=4, dy=2)
        L = Local(x - 12, y - 14, 24, 18)
        L.d.rectangle((L.p(x - 6, y - 8), L.p(x + 6, y - 1)), fill=(110, 80, 52, 255))
        L.ell(x, y - 1, 6, 2.6, (110, 80, 52, 255), INK + (255,), 0.8)
        L.line([(x - 6, y - 8), (x - 6, y - 1)], INK + (255,), 0.8)
        L.line([(x + 6, y - 8), (x + 6, y - 1)], INK + (255,), 0.8)
        L.ell(x, y - 8, 6, 3, (200, 168, 120, 255), INK + (255,), 0.8)
        L.ell(x, y - 8, 3, 1.5, None, (150, 118, 80, 255), 0.5)
        L.put(self, 0.2)
    q(self, y, draw)


def stele(self, x, y):
    """돌비석 + 작은 무덤 봉분"""
    def draw():
        self.shadow(x + 5, y + 1, 18, 6, 0.3, dx=7, dy=3)
        L = Local(x - 26, y - 36, 52, 40)
        L.ell(x + 8, y - 3, 14, 7, (126, 140, 86, 255), INK + (220,), 0.9)
        L.ell(x + 5, y - 6, 7, 3, (156, 168, 104, 200))
        L.d.rectangle((L.p(x - 12, y - 4), L.p(x - 2, y - 1)), fill=(140, 134, 124, 255))
        L.poly([(x - 11, y - 4), (x - 3, y - 4), (x - 3, y - 26), (x - 7, y - 29), (x - 11, y - 26)], (170, 164, 152, 255), INK + (255,), 0.9)
        L.line([(x - 5, y - 6), (x - 5, y - 26)], (120, 114, 104, 255), 1.0)
        for k in range(3):
            L.line([(x - 9, y - 22 + k * 5), (x - 7, y - 22 + k * 5)], INK + (200,), 0.6)
        L.put(self, 0.2)
    q(self, y, draw)


def spears(self, x, y, n=3, banner=None):
    """땅에 꽂힌 창·부러진 깃대(전장 흔적)"""
    rng = random.Random(int(x * 11 + y))

    def draw():
        L = Local(x - 26, y - 46, 52, 50)
        for k in range(n):
            sx = x + rng.uniform(-12, 12)
            ang = rng.uniform(-0.45, 0.45)
            Lh = rng.uniform(22, 36)
            top = (sx + math.sin(ang) * Lh, y - math.cos(ang) * Lh)
            L.line([(sx, y), top], INK + (255,), 1.8)
            L.line([(sx, y), top], (122, 90, 56, 255), 0.9)
            tx, ty = top[0] + math.sin(ang) * 6, top[1] - math.cos(ang) * 6
            L.poly([(top[0] - 1.6, top[1]), (top[0] + 1.6, top[1]), (tx, ty)], (176, 176, 168, 255), INK + (255,), 0.5)
            if banner and k == 0:
                L.poly([top, (top[0] + 9, top[1] + 2), (top[0] + 7, top[1] + 9), (top[0] + 1, top[1] + 10)], banner + (255,), INK + (255,), 0.6)
        L.put(self, 0.2)
    q(self, y, draw)


def debris(self, x, y, color=(212, 167, 44)):
    """흩어진 방패·화살·천 조각"""
    rng = random.Random(int(x * 5 + y * 9))

    def draw():
        L = Local(x - 22, y - 14, 44, 20)
        L.ell(x - 6, y - 3, 6, 3.6, (128, 92, 58, 255), INK + (255,), 0.8)  # 방패
        L.ell(x - 6, y - 3, 2, 1.2, (176, 150, 100, 255))
        for k in range(4):  # 화살
            ax, ay = x + rng.uniform(-4, 14), y + rng.uniform(-6, 2)
            ang = rng.uniform(-0.6, 0.6)
            L.line([(ax, ay), (ax + math.cos(ang) * 11, ay + math.sin(ang) * 4)], INK + (230,), 0.7)
        L.poly([(x + 4, y - 2), (x + 13, y - 5), (x + 15, y + 1), (x + 6, y + 2)], color + (240,), INK + (200,), 0.5)
        L.put(self, 0.15)
    q(self, y - 2, draw)


def grass_clump(self, x, y, s=1.0, tone=None):
    """억새·풀 무더기(낮음, 즉시 칠)"""
    rng = random.Random(int(x * 13 + y * 7))
    L = Local(x - 16 * s, y - 22 * s, 32 * s, 26 * s)
    tone = tone or rng.choice(((112, 124, 70), (132, 136, 78), (96, 110, 64)))
    for k in range(rng.randint(7, 12)):
        ang = -math.pi / 2 + rng.uniform(-0.8, 0.8)
        Lg = rng.uniform(8, 17) * s
        x0 = x + rng.uniform(-6, 6) * s
        tip = (x0 + math.cos(ang) * Lg, y + math.sin(ang) * Lg)
        mid = (x0 + math.cos(ang) * Lg * 0.5 + rng.uniform(-1, 1), y + math.sin(ang) * Lg * 0.5)
        L.line([(x0, y), mid, tip], mix(tone, rng.uniform(0.7, 1.2)) + (235,), rng.uniform(0.8, 1.3))
        if rng.random() < 0.25:
            L.ell(tip[0], tip[1], 1.4 * s, 2.6 * s, (214, 200, 160, 220))
    L.put(self, 0.15)


def campfire(self, x, y, lit=False):
    def draw():
        L = Local(x - 14, y - 18, 28, 22)
        L.ell(x, y - 2, 9, 4.5, (70, 62, 56, 255), INK + (255,), 0.8)
        for k in range(6):
            a = k / 6 * 2 * math.pi
            L.ell(x + math.cos(a) * 8, y - 2 + math.sin(a) * 4, 2.2, 1.6, (150, 144, 134, 255), INK + (220,), 0.5)
        L.line([(x - 5, y - 1), (x + 5, y - 5)], (90, 60, 38, 255), 1.4)
        L.line([(x - 5, y - 5), (x + 5, y - 1)], (90, 60, 38, 255), 1.4)
        if lit:
            L.poly([(x - 3, y - 3), (x, y - 13), (x + 3, y - 3)], (230, 150, 60, 230))
        L.put(self, 0.2)
    q(self, y, draw)


# ───────────────────────── 흩뿌리기 ─────────────────────────
def sprinkle(self, n, seed, fn, r=10, road_pad=14, area=None, block=None):
    """free_low 자리에 fn(x, y, rng) n개"""
    rng = random.Random(seed)
    placed = 0
    x0, y0, x1, y1 = area or (8, 52, W - 8, H - 6)
    for _ in range(n * 60):
        if placed >= n:
            break
        x, y = rng.uniform(x0, x1), rng.uniform(y0, y1)
        if not free_low(self, x, y, r, road_pad):
            continue
        fn(x, y, rng)
        self.blocked.append((x, y, block or r))
        placed += 1
    return placed


def install(Painter):
    for f in (free_low, hill, pond, bare, bush, rock_pile, bamboo, haystack, woodpile, cart, well, jars, fence, stump, stele, spears, debris, campfire, sprinkle, grass_clump):
        setattr(Painter, f.__name__, f)
