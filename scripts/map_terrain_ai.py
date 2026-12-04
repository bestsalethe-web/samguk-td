"""지형지물 AI 그림판(Gemini 생성 원본, scripts/map_art/): map_terrain.py의 도형 그림을 같은 이름·같은 배치로 덮어쓴다.

원본(마젠타 배경 2행×4열 시트, 워터마크 제거)
  village.png 1행: 우물, 짚단, 장작더미, 곡식 수레 / 2행: 장독 무더기, 나무 울타리, 비석 봉분, 대숲
  small.png   1행: 둥근 덤불, 덤불 무리, 억새, 이끼 바위 무더기 / 2행: 그루터기, 부서진 수레, 꽂힌 창·누런 천, 모닥불
  land.png    1행: 풀 언덕, 바위 벼랑(소나무), 연못, 무너진 토담 / 2행: 바퀴 자국 맨땅, 불탄 자리, 방패·화살 잔해, 꽃나무 덤불
"""
import random

from PIL import Image

import build_maps_ai as ai
import map_terrain as mt

VILLAGE = SMALL = LAND = None


def sheets():
    global VILLAGE, SMALL, LAND
    if VILLAGE is None:
        VILLAGE = ai.load_sheet('village.png')
        SMALL = ai.load_sheet('small.png')
        LAND = ai.load_sheet('land.png', keep_pink=(7,))


def put(p, img, x, y, width, flip=False):
    if img is None:
        return
    if flip:
        img = img.transpose(Image.FLIP_LEFT_RIGHT)
    ai.paste(p, img, x, y, width=width)


def fit(self, cx, cy, rx, ry):
    """바닥 그림이 길(가장자리 +6px)·부지(반경 50)에 닿지 않게 크기를 줄인다. 너무 작아지면 0"""
    import math
    import build_maps as bm
    from build_maps import ROAD_W
    for sc in (1.0, 0.9, 0.8, 0.7, 0.6, 0.5):
        ok = True
        for k in range(28):
            a = 2 * math.pi * k / 28
            x, y = cx + math.cos(a) * rx * sc, cy + math.sin(a) * ry * sc
            if any(bm.seg_dist((x, y), u, v) < ROAD_W / 2 + 6 for road in self.roads for u, v in zip(road, road[1:])) or \
               any(math.hypot(x - sx, (y - sy) * 1.3) < 50 for sx, sy in self.slots):
                ok = False
                break
        if ok:
            return sc
    return 0


def rng_at(x, y, k=0):
    return random.Random(int(x * 31 + y * 17 + k))


# ── 바닥형(길보다 먼저, 즉시 칠) ──
def hill(self, cx, cy, rx, ry, seed, tone=None, strength=1.0):
    sheets()
    sc = fit(self, cx, cy, rx, ry)
    if not sc:
        return
    rx, ry = rx * sc, ry * sc
    self.shadow(cx + rx * 0.15, cy + ry * 0.35, rx * 0.9, ry * 0.45, 0.22, dx=14, dy=6)
    put(self, LAND[0], cx, cy + ry * 0.55, rx * 2, flip=seed % 2 == 1)
    self.blocked.append((cx, cy, min(rx, ry) * 0.6))


def pond(self, cx, cy, rx, ry, seed, lotus=True):
    sheets()
    sc = fit(self, cx, cy, rx + 9, ry + 6)
    if not sc:
        return
    rx, ry = rx * sc, ry * sc
    put(self, LAND[2], cx, cy + ry * 1.05, rx * 2 + 18, flip=seed % 2 == 1)
    self.blocked.append((cx, cy, max(rx, ry) + 10))


def bare(self, cx, cy, rx, ry, seed, col=(176, 150, 110), alpha=0.45):
    sheets()
    sc = fit(self, cx, cy, rx, ry)
    if not sc:
        return
    rx, ry = rx * sc, ry * sc
    burnt = sum(col) < 300
    put(self, LAND[5] if burnt else LAND[4], cx, cy + ry * 0.9, rx * 2.1, flip=seed % 2 == 1)


# ── 세움형(깊이 정렬) ──
def sprite(self, x, y, img, width, shadow=(0.5, 0.18), flip=None, yq=None):
    r = rng_at(x, y)
    fl = r.random() < 0.5 if flip is None else flip

    def draw():
        if shadow:
            self.shadow(x + width * 0.12, y + 1, width * shadow[0], width * shadow[1], 0.3, dx=width * 0.18, dy=3)
        put(self, img, x, y + 2, width, fl)
    mt.q(self, y if yq is None else yq, draw)


def well(self, x, y):
    sheets()
    sprite(self, x, y, VILLAGE[0], 40)


def haystack(self, x, y, s=1.0):
    sheets()
    sprite(self, x, y, VILLAGE[1], 34 * s)


def woodpile(self, x, y):
    sheets()
    sprite(self, x, y, VILLAGE[2], 38)


def cart(self, x, y, flip=False, broken=False):
    sheets()
    sprite(self, x, y, SMALL[5] if broken else VILLAGE[3], 56, flip=flip)


def jars(self, x, y, n=4):
    sheets()
    sprite(self, x, y, VILLAGE[4], 30 + n * 2)


def fence(self, a, b, posts=None):
    sheets()
    import math
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    n = max(1, round(L / 34))
    for k in range(n):
        t = (k + 0.5) / n
        x, y = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
        sprite(self, x, y, VILLAGE[5], L / n + 6, shadow=None, flip=k % 2 == 1)


def stele(self, x, y):
    sheets()
    sprite(self, x, y, VILLAGE[6], 40)


def bamboo(self, x, y, n=9, h=58):
    sheets()
    sprite(self, x, y, VILLAGE[7], 50, shadow=(0.55, 0.2))


def bush(self, x, y, s=1.0, tone=None, berries=False):
    sheets()
    r = rng_at(x, y, 1)
    img = SMALL[1] if r.random() < 0.4 else SMALL[0]
    if tone is None and r.random() < 0.12:
        img = LAND[7]  # 꽃나무 덤불
    sprite(self, x, y, img, (38 if img is SMALL[1] else 28) * s)


def grass_clump(self, x, y, s=1.0, tone=None):
    sheets()
    sprite(self, x, y, SMALL[2], 22 * s, shadow=None)


def rock_pile(self, x, y, size=1.0, kind=None):
    sheets()
    r = rng_at(x, y, 2)
    if r.random() < 0.5:
        sprite(self, x, y, SMALL[3], 40 * size)
    else:
        ai.assets()
        idx = kind if kind is not None else r.choice((6, 9, 10, 11, 7))
        sprite(self, x, y, ai.PROPS[idx], (34 if idx in (6, 10) else 30) * size * 1.25)


def stump(self, x, y):
    sheets()
    sprite(self, x, y, SMALL[4], 26, shadow=(0.4, 0.15))


def spears(self, x, y, n=3, banner=None):
    sheets()
    sprite(self, x, y, SMALL[6], 30, shadow=None)


def debris(self, x, y, color=None):
    sheets()
    sprite(self, x, y, LAND[6], 38, shadow=None, yq=y - 4)


def campfire(self, x, y, lit=False):
    sheets()
    sprite(self, x, y, SMALL[7], 30, shadow=None)


def cliff(self, x, y, w=90):
    """바위 벼랑(소나무) — 키 큰 랜드마크"""
    sheets()
    sprite(self, x, y, LAND[1], w, shadow=(0.55, 0.2))


def ruin_wall(self, x, y, w=80):
    sheets()
    sprite(self, x, y, LAND[3], w, shadow=(0.5, 0.15))


def install(Painter):
    for f in (hill, pond, bare, well, haystack, woodpile, cart, jars, fence, stele, bamboo, bush, grass_clump, rock_pile, stump, spears, debris, campfire, cliff, ruin_wall):
        setattr(Painter, f.__name__, f)
