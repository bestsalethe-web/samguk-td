"""맵 주민(생활 연출) 스프라이트: Gemini 2×4 시트(마젠타 배경, 칸 2개씩 2프레임 동작) → 동작별 2프레임 가로 띠 PNG.

원본: art_ref/villagers/sheet1_raw.png, sheet2_raw.png (워터마크는 WM 좌표를 마젠타로 덮어 제거)
출력: public/sprites/villagers/<name>.png (프레임 2개 가로, 프레임 크기 같음, 발밑 가운데 기준)
프레임 정렬: 두 칸의 '아래 35%'(땅·배·모루·우물 등 고정부) 중심을 맞춘다.
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(__file__))
from build_maps_ai import key_magenta  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'art_ref', 'villagers')
OUT = os.path.join(ROOT, 'public', 'sprites', 'villagers')
SCALE = 0.5  # 원본 대비 저장 배율(게임에서 다시 0.5배로 표시 → 원본의 1/4)

# 시트별: (이름, 칸 A, 칸 B) — 칸 번호 0~7(행 우선)
SHEETS = {
    'sheet1_raw.png': {
        'pairs': [('farmer', 0, 1), ('fisher', 2, 3), ('smith', 6, 7)],  # 4·5(우물가 여인)는 한복풍이라 제외 → sheet3
        'wm': [(1261, 658, 22)],
        'net': (2, 3),
    },
    'sheet2_raw.png': {
        'pairs': [('cowshed', 0, 1), ('woodcutter', 2, 3), ('plough', 6, 7)],  # 4·5(빨래 여인)는 한복풍이라 제외 → sheet3
        'wm': [(1261, 653, 22)],
    },
    'sheet3_raw.png': {  # 후한 서민 복식(교령 상의·두건)으로 다시 그린 여인·탈곡
        'pairs': [('well', 0, 1), ('washer', 2, 3), ('chickens', 4, 5)],  # 6·7(도리깨)은 두 프레임 인물이 달라 제외
        'wm': [],
        'scale': 0.31,  # 이 시트는 인물이 1.6배 크게 그려짐 → 다른 시트와 키 맞춤
    },
}


def despeckle(cell, min_area=40):
    """작은 떨어진 조각(워터마크·두레박 잔상) 제거"""
    m = cell[..., 3] > 60
    H, W = m.shape
    seen = np.zeros_like(m)
    for y0 in range(H):
        for x0 in np.where(m[y0] & ~seen[y0])[0]:
            stack, comp = [(y0, x0)], []
            seen[y0, x0] = True
            while stack:
                y, x = stack.pop()
                comp.append((y, x))
                for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                    if 0 <= ny < H and 0 <= nx < W and m[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        stack.append((ny, nx))
            if len(comp) < min_area:
                ys, xs = zip(*comp)
                cell[list(ys), list(xs), 3] = 0
    return cell


def net_key(raw, cell):
    """분홍빛 그물(반투명): 배경 마젠타와의 색 거리로 알파를 살리고 회갈색으로 바꿈"""
    a = raw.astype(float)
    d = np.sqrt((a[..., 0] - 255) ** 2 + (a[..., 1] - 0) ** 2 + (a[..., 2] - 255) ** 2)
    na = np.clip((d - 60) / 110, 0, 1) * 0.85
    low = cell[..., 3] < na * 255
    g = a[..., 1]
    col = np.dstack([g * 0.75 + 50, g * 0.7 + 45, g * 0.6 + 38]).clip(0, 255)
    cell[low, :3] = col[low]
    cell[low, 3] = (na[low] * 255).astype(np.uint8)
    return cell


def cells(path, wm, net=()):
    im = Image.open(path).convert('RGB')
    d = ImageDraw.Draw(im)
    for (x, y, r) in wm:
        d.ellipse((x - r, y - r, x + r, y + r), fill=(255, 0, 255))
    a = np.array(im)
    rgb, al = key_magenta(a)
    al = np.where(al < 40, 0, al).astype(np.uint8)
    h, w = al.shape
    out = []
    for r in range(2):
        for c in range(4):
            y0, y1, x0, x1 = h * r // 2, h * (r + 1) // 2, w * c // 4, w * (c + 1) // 4
            cell = np.dstack([rgb[y0:y1, x0:x1], al[y0:y1, x0:x1]])
            if r * 4 + c in net:
                cell = net_key(a[y0:y1, x0:x1], cell)
            # 남은 분홍 기운(마젠타 번짐) 빼기
            c3 = cell[..., :3].astype(int)
            m = np.clip(np.minimum(c3[..., 0], c3[..., 2]) - c3[..., 1] - 10, 0, None)
            c3[..., 0] -= m
            c3[..., 2] -= m
            cell[..., :3] = c3.clip(0, 255).astype(np.uint8)
            out.append(despeckle(cell, 100))
    return out


def base_anchor(cell):
    """불투명 영역의 바닥선과, 아래 35% 구간의 가로 중심"""
    ys, xs = np.where(cell[..., 3] > 128)
    top, bot = ys.min(), ys.max()
    cut = bot - (bot - top) * 0.35
    sel = ys >= cut
    return float(xs[sel].mean()), float(bot)


def pair_strip(A, B, scale=SCALE):
    (ax, ay), (bx, by) = base_anchor(A), base_anchor(B)
    dx, dy = round(ax - bx), round(ay - by)
    # B를 A 좌표로 옮긴 뒤 두 프레임 합집합 상자로 자름
    H, W = A.shape[:2]
    B2 = np.zeros_like(B)
    sy0, sy1 = max(0, -dy), min(H, H - dy)
    sx0, sx1 = max(0, -dx), min(W, W - dx)
    B2[sy0 + dy:sy1 + dy, sx0 + dx:sx1 + dx] = B[sy0:sy1, sx0:sx1]
    m = (A[..., 3] > 30) | (B2[..., 3] > 30)
    ys, xs = np.where(m)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    cx = ax - x0
    # 가로 중심을 기준점(ax)에 맞추려고 좌우 여백을 대칭으로
    half = int(max(cx, (x1 - x0) - cx)) + 2
    fw, fh = half * 2, y1 - y0 + 2
    frames = []
    for img in (A, B2):
        f = Image.new('RGBA', (fw, fh))
        crop = Image.fromarray(img[y0:y1, x0:x1].astype(np.uint8), 'RGBA')
        f.paste(crop, (int(half - cx), 0))
        frames.append(f)
    fw2, fh2 = round(fw * scale), round(fh * scale)
    strip = Image.new('RGBA', (fw2 * 2, fh2))
    for i, f in enumerate(frames):
        strip.paste(f.resize((fw2, fh2), Image.LANCZOS), (fw2 * i, 0))
    return strip, fw2, fh2


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, spec in SHEETS.items():
        path = os.path.join(SRC, name)
        if not os.path.exists(path):
            print('없음', path)
            continue
        cs = cells(path, spec['wm'], spec.get('net', ()))
        fix = spec.get('fix')
        for (nm, a, b) in spec['pairs']:
            A, B = cs[a].copy(), cs[b].copy()
            strip, fw, fh = pair_strip(A, B, spec.get('scale', SCALE))
            strip.save(os.path.join(OUT, f'{nm}.png'), optimize=True)
            print(nm, fw, fh)


def well_fix(A, B):
    """우물 B칸은 도르래가 빠져 있음 → A칸 우물(오른쪽) + B칸 여인(왼쪽)을 합성"""
    ax, _ = base_anchor(A)
    bx, _ = base_anchor(B)
    # 여인은 우물 왼쪽: 각 칸에서 우물 시작 x(불투명 열 중 아래쪽 가장 왼쪽 큰 덩어리)를 찾기 어렵다 → 고정 비율로 분할
    W = A.shape[1]
    ys, xs = np.where(A[..., 3] > 128)
    x0, x1 = xs.min(), xs.max()
    split_a = x0 + (x1 - x0) * 0.36  # 여인|우물 경계(원본 관찰: 여인 폭 ≈ 전체의 36%)
    ys, xs = np.where(B[..., 3] > 128)
    bx0, bx1 = xs.min(), xs.max()
    split_b = bx0 + (bx1 - bx0) * 0.36
    out = A.copy()
    # A의 여인·들어 올린 두레박 지움(경계 왼쪽 전부 + 경계~+20px의 위쪽 45%)
    H = A.shape[0]
    ys, xs = np.where(A[..., 3] > 128)
    top = ys.min()
    out[:, :int(split_a)] = 0
    out[:int(top + (ys.max() - top) * 0.4), :int(split_a + 22)] = 0
    # B의 여인을 같은 경계 기준으로 붙임
    shift = int(round(split_a - split_b))
    woman = B[:, :int(split_b)]
    for x in range(woman.shape[1]):
        tx = x + shift
        if 0 <= tx < W:
            m = woman[:, x, 3] > 0
            out[m, tx] = woman[m, x]
    return out


# 걷는 주민: Gemini 걸음 시트(2행×4열)를 1:1 확대 화면에서 잘라 둔 타일(행마다 한 장). 3·4칸은 삿갓이 생겨 1·2칸만 사용
WALK = {
    'porter': ('walk_tile_row1.png', (0, 0, 800, 384)),  # 멜대에 채소 바구니를 진 사내
    'carrier': ('walk_tile_row2.png', (0, 200, 800, 600)),  # 물통 든 여인
}
WALK_SCALE = 0.21


def walk_strips():
    for nm, (fn, box) in WALK.items():
        path = os.path.join(SRC, fn)
        if not os.path.exists(path):
            continue
        a = np.array(Image.open(path).convert('RGB').crop(box))
        rgb, al = key_magenta(a)
        al = np.where(al < 40, 0, al).astype(np.uint8)
        c3 = rgb.astype(int)
        m = np.clip(np.minimum(c3[..., 0], c3[..., 2]) - c3[..., 1] - 10, 0, None)
        c3[..., 0] -= m
        c3[..., 2] -= m
        img = np.dstack([c3.clip(0, 255).astype(np.uint8), al])
        w = img.shape[1]
        cells = [despeckle(img[:, :w * 43 // 100].copy(), 100), despeckle(img[:, w * 43 // 100:w * 86 // 100].copy(), 100)]
        A, B = cells
        strip, fw, fh = pair_strip(A, B, WALK_SCALE)
        f0, f1 = strip.crop((0, 0, fw, fh)), strip.crop((fw, 0, fw * 2, fh))
        out = Image.new('RGBA', (fw * 4, fh))
        for i, f in enumerate((f0, f1, f0, f1)):
            out.paste(f, (fw * i, 0))
        out.save(os.path.join(OUT, f'walk_{nm}.png'), optimize=True)
        print('walk', nm, fw, fh)


def hen():
    """모이 주는 여인 칸(sheet3 5번)에서 서 있는 닭 한 마리를 잘라 낸다"""
    cs = cells(os.path.join(SRC, 'sheet3_raw.png'), [])
    piece = cs[5][222:280, 98:148]
    ys, xs = np.where(piece[..., 3] > 60)
    piece = piece[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    im = Image.fromarray(np.ascontiguousarray(piece), 'RGBA')
    sc = 0.4
    im = im.resize((round(im.width * sc), round(im.height * sc)), Image.LANCZOS)
    im.save(os.path.join(OUT, 'hen.png'), optimize=True)
    print('hen', im.size)


# ── 걷는 주민(관절식): Gemini 부품 시트(walk_parts_raw.png, 2행×3열: 윗몸 / 가까운 다리 / 먼 다리) ──
# 프레임 그림 대신 부품을 게임에서 엉덩이 관절로 돌려 걸음을 만든다 → 프레임 간 모양이 어긋나지 않음
PARTS = {
    'porter': {'row': 0, 'tint_far': False},
    'carrier': {'row': 1, 'tint_far': False, 'hip': (9.5, 35)},  # 물통이 손과 붙어 자동 엉덩이 검출이 물통 바닥을 잡음 → 저장본 px로 지정
}
PART_SCALE = 0.16  # 원본 → 저장(게임에서 0.5배로 표시: 인물 키 약 44px)


def big_parts(cell, min_area=600):
    """글자 표시((A) 등)·잡티를 빼고 큰 덩어리만 남김"""
    return despeckle(cell, min_area)


def components(alpha, thr=60):
    """불투명 덩어리 목록(각 덩어리: (ys, xs))"""
    m = alpha > thr
    H, W = m.shape
    seen = np.zeros_like(m)
    out = []
    for y0 in range(H):
        for x0 in np.where(m[y0] & ~seen[y0])[0]:
            stack, ys, xs = [(y0, x0)], [], []
            seen[y0, x0] = True
            while stack:
                y, x = stack.pop()
                ys.append(y)
                xs.append(x)
                for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                    if 0 <= ny < H and 0 <= nx < W and m[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        stack.append((ny, nx))
            out.append((np.array(ys), np.array(xs)))
    return out


def save_part(arr, name, origin):
    """arr를 잘라 저장. origin(원본 좌표의 기준점)을 저장본 좌표로 돌려줌"""
    ys, xs = np.where(arr[..., 3] > 60)
    y0, x0 = ys.min(), xs.min()
    crop = arr[y0:ys.max() + 1, x0:xs.max() + 1]
    pim = Image.fromarray(np.ascontiguousarray(crop), 'RGBA')
    pim = pim.resize((max(1, round(pim.width * PART_SCALE)), max(1, round(pim.height * PART_SCALE))), Image.LANCZOS)
    pim.save(os.path.join(OUT, name), optimize=True)
    return {'w': pim.width, 'h': pim.height, 'ox': round((origin[0] - x0) * PART_SCALE, 1), 'oy': round((origin[1] - y0) * PART_SCALE, 1)}


def part_rows():
    """부품마다 PNG와 기준점(walk2.json, 저장본 px): body.ox/oy = 엉덩이, leg.ox/oy = 다리 위끝 가운데(관절),
    basket.ox/oy = 바구니 끈이 모이는 윗점, body.poleL/poleR = 멜대 양끝(끈 매는 곳)"""
    import json
    path = os.path.join(SRC, 'walk_parts_raw.png')
    if not os.path.exists(path):
        return
    im = Image.open(path).convert('RGB')
    ImageDraw.Draw(im).ellipse((1256 - 26, 648 - 26, 1256 + 26, 648 + 26), fill=(255, 0, 255))  # 워터마크
    a = np.array(im)
    rgb, al = key_magenta(a)
    al = np.where(al < 40, 0, al).astype(np.uint8)
    c3 = rgb.astype(int)
    m = np.clip(np.minimum(c3[..., 0], c3[..., 2]) - c3[..., 1] - 10, 0, None)
    c3[..., 0] -= m
    c3[..., 2] -= m
    img = np.dstack([c3.clip(0, 255).astype(np.uint8), al])
    H, W = al.shape
    bx = [0, 0.43, 0.71, 1.0]  # 윗몸 / 가까운 다리 / 먼 다리 칸 경계
    meta = {}
    for nm, spec in PARTS.items():
        r = spec['row']
        parts = {}
        for ci, part in enumerate(('body', 'near', 'far')):
            cell = img[H * r // 2:H * (r + 1) // 2, int(W * bx[ci]):int(W * bx[ci + 1])].copy()
            comps = [c for c in components(cell[..., 3]) if len(c[0]) >= 600]  # 글자 표시·잡티 제외
            keep = np.zeros(cell.shape[:2], bool)
            for ys, xs in comps:
                keep[ys, xs] = True
            cell[~keep, 3] = 0
            if part != 'body':
                ys, xs = np.where(keep)
                top = ys.min()
                tx = xs[ys < top + 6].mean()
                parts[part] = save_part(cell, f'walk2_{nm}_{part}.png', (tx, top))
                continue
            # 윗몸: 가장 큰 덩어리 = 몸통(+멜대), 나머지 큰 덩어리 = 바구니
            comps.sort(key=lambda c: -len(c[0]))
            torso = comps[0]
            body = np.zeros_like(cell)
            body[torso[0], torso[1]] = cell[torso[0], torso[1]]
            # 엉덩이: 몸통 가운데 열들의 맨 아래(윗옷 아랫단)
            ys, xs = torso
            cx = np.median(xs[ys > np.percentile(ys, 60)])
            hem = ys[np.abs(xs - cx) < 25].max()
            info = save_part(body, f'walk2_{nm}_body.png', (cx, hem - 12))
            if nm == 'porter':
                # 멜대 양끝: 몸통 덩어리의 가장 왼쪽·오른쪽 점
                li, ri = xs.argmin(), xs.argmax()
                bys, bxs = np.where(body[..., 3] > 60)
                y0, x0 = bys.min(), bxs.min()
                info['poleL'] = [round((xs[li] - x0) * PART_SCALE, 1), round((ys[li] - y0) * PART_SCALE, 1)]
                info['poleR'] = [round((xs[ri] - x0) * PART_SCALE, 1), round((ys[ri] - y0) * PART_SCALE, 1)]
                baskets = sorted(comps[1:3], key=lambda c: c[1].mean())
                for side, (bys2, bxs2) in zip(('L', 'R'), baskets):
                    bk = np.zeros_like(cell)
                    bk[bys2, bxs2] = cell[bys2, bxs2]
                    parts[f'basket{side}'] = save_part(bk, f'walk2_{nm}_basket{side}.png', (bxs2.mean(), bys2.min()))
            if spec.get('hip'):
                info['ox'], info['oy'] = spec['hip']
            parts['body'] = info
        meta[nm] = parts
        print('walk2', nm, parts)
    with open(os.path.join(OUT, 'walk2.json'), 'w') as f:
        json.dump(meta, f)

if __name__ == '__main__':
    main()
    walk_strips()
    hen()
    part_rows()
