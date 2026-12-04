"""장비·계책 아이콘(Gemini 격자 시트, 마젠타 배경) → public/sprites/items/<id>.png (128px, 투명 배경)

원본: scripts/item_art/items_sheet_v1.png(장비 4×2), strat_sheet_v1.png(계책 3×2)
장비 순서: 쌍고검·청룡언월도·장팔사모·찰갑 / 등무 황건 피갑·정원지 개산부·장보 부적·병장기
실행: python3 scripts/build_items.py
"""
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'scripts/item_art/items_sheet_v1.png'
OUT = ROOT / 'public/sprites/items'
IDS = [
    'weapon_liu_bei', 'weapon_guan_yu', 'weapon_zhang_fei', 'armor_chalgap',
    'deng_mao_armor', 'cheng_yuanzhi_weapon', 'zhang_bao_treasure', 'armament',
]
GLOW = {'zhang_bao_treasure'}  # 후광이 있는 그림
COLS, ROWS = 4, 2

# 시트 목록: (원본, 아이콘 id 순서, 열, 행, 미리보기)
SHEETS = [
    (SRC, IDS, 4, 2, 'preview.png'),
    # 계책 6칸(3×2): 원군 호출·화공·매복 / 공성 지시·수공·(6번째 두루마리는 미사용)
    (ROOT / 'scripts/item_art/strat_sheet_v1.png',
     ['strat_reinforce', 'strat_fire', 'strat_ambush', 'strat_siege_order', 'strat_flood', None], 3, 2, 'preview_strat.png'),
]
SIZE = 128
PAD = 4


def key_magenta(rgb: np.ndarray) -> np.ndarray:
    """마젠타 거리로 알파(0~1) + 가장자리 마젠타 번짐 제거"""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    # 마젠타스러움: R·B가 G보다 얼마나 큰지
    mag = np.minimum(r, b) - g
    a = np.clip((135 - mag) / 75.0, 0, 1)
    # 번짐 제거: 반투명 가장자리에서 R·B 의 마젠타 성분만큼 낮춤
    k = np.clip(mag, 0, None) * np.where(a < 1, 1.0, 0.0)
    rgb = rgb.copy()
    rgb[..., 0] = np.clip(r - k, 0, 255)
    rgb[..., 2] = np.clip(b - k, 0, 255)
    return rgb, a


def components(mask: np.ndarray):
    """4-연결 성분(작게 줄인 마스크에서). [(크기, 픽셀목록)]"""
    h, w = mask.shape
    seen = np.zeros_like(mask, bool)
    out = []
    for y in range(h):
        for x in range(w):
            if not mask[y, x] or seen[y, x]:
                continue
            q = deque([(y, x)])
            seen[y, x] = True
            pts = []
            while q:
                cy, cx = q.popleft()
                pts.append((cy, cx))
                for ny, nx in ((cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)):
                    if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        q.append((ny, nx))
            out.append(pts)
    return sorted(out, key=len, reverse=True)


def build(SRC, IDS, COLS, ROWS, PV):
    im = Image.open(SRC).convert('RGB')
    W, H = im.size
    OUT.mkdir(parents=True, exist_ok=True)
    full = np.asarray(im).astype(np.float32)
    rgb, a = key_magenta(full)
    cw, ch = W / COLS, H / ROWS
    previews = []
    for i, iid in enumerate(IDS):
        if not iid:
            continue
        cx, cy = i % COLS, i // COLS
        x0, y0, x1, y1 = int(cx * cw), int(cy * ch), int((cx + 1) * cw), int((cy + 1) * ch)
        ca = a[y0:y1, x0:x1]
        # 작은 조각(Gemini 워터마크 별 등) 제거: 1/8 축소 마스크에서 가장 큰 성분 + 그 10% 이상 성분만 남김
        S = 8
        small = ca[::S, ::S] > 0.5
        comps = components(small)
        keep = np.zeros_like(small)
        big = len(comps[0])
        for pts in comps:
            if len(pts) >= big * 0.1:
                for (py, px) in pts:
                    keep[py, px] = True
        keepf = np.kron(keep, np.ones((S, S), bool))[: ca.shape[0], : ca.shape[1]]
        keepf = np.asarray(Image.fromarray((keepf * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(2 * S + 1))) > 0
        ca = ca * keepf
        ys, xs = np.where(ca > 0.05)
        by0, by1, bx0, bx1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        crgb = rgb[y0:y1, x0:x1].copy()
        if iid in GLOW:
            # 분홍(마젠타 섞인) 후광 → 금빛 후광
            o = full[y0:y1, x0:x1]
            pink = np.clip((np.minimum(o[..., 0], o[..., 2]) - o[..., 1] + 5) / 45.0, 0, 1)[..., None]
            crgb = crgb * (1 - pink) + np.array([246, 206, 112]) * pink
            ca = ca * (1 - 0.45 * pink[..., 0])
        crop = np.dstack([crgb[by0:by1, bx0:bx1], ca[by0:by1, bx0:bx1] * 255]).astype(np.uint8)
        tile = Image.fromarray(crop, 'RGBA')
        s = (SIZE - PAD * 2) / max(tile.size)
        tile = tile.resize((max(1, round(tile.width * s)), max(1, round(tile.height * s))), Image.LANCZOS)
        canvas = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
        canvas.paste(tile, ((SIZE - tile.width) // 2, (SIZE - tile.height) // 2), tile)
        canvas.save(OUT / f'{iid}.png', optimize=True)
        previews.append(canvas)
        print(iid, tile.size)
    # 확인용 미리보기(먹색 바탕)
    pv = Image.new('RGBA', (SIZE * COLS + 10 * (COLS + 1), SIZE * ROWS + 10 * (ROWS + 1)), (27, 23, 19, 255))
    for i, c in enumerate(previews):
        pv.paste(c, (10 + (i % COLS) * (SIZE + 10), 10 + (i // COLS) * (SIZE + 10)), c)
    pv.save(ROOT / 'scripts/item_art' / PV)


def main():
    for sh in SHEETS:
        if sh[0].exists():
            build(*sh)


if __name__ == '__main__':
    main()
