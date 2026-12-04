#!/usr/bin/env python3
"""PC(데스크톱) 빌드용 글꼴을 내려받아 필요한 글자만 남겨(subset) desktop/fonts/ 에 저장한다.

- 웹판은 Google Fonts를 온라인으로 받지만, PC판은 인터넷이 없어도 같은 글꼴이 나오도록 글꼴을 함께 넣는다.
- 한국어 글꼴(Noto Sans KR·Gowun Batang): 한글 음절 11,172자 전체 + 라틴·문장부호 + 코드·데이터에 쓰인 모든 글자
- 중국어·일본어 글꼴(Noto Sans/Serif SC·JP): 코드·데이터(번역 표 포함)에 쓰인 글자만
- ★ 번역 문구에 새 한자·가나를 넣었으면 PC 빌드 전에 다시 실행:  python3 scripts/desktop_fonts.py
  필요: pip install fonttools brotli
"""
import io, os, re, pathlib, urllib.request
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'desktop' / 'fonts'
FAMILIES = {
    'Gowun Batang': [400, 700],
    'Noto Sans KR': [400, 500, 700],
    'Noto Sans SC': [400, 500, 700],
    'Noto Serif SC': [400, 700],
    'Noto Sans JP': [400, 500, 700],
    'Noto Serif JP': [400, 700],
}
KOREAN = {'Gowun Batang', 'Noto Sans KR'}


def used_chars() -> set[str]:
    s: set[str] = set()
    for d in ('src', 'public/data'):
        for p in (ROOT / d).rglob('*'):
            if p.suffix in ('.ts', '.json') and p.is_file():
                s |= set(p.read_text(encoding='utf-8'))
    s |= set((ROOT / 'index.html').read_text(encoding='utf-8'))
    s |= {chr(c) for c in range(0x20, 0x7F)}
    s |= {chr(c) for c in range(0xA0, 0x100)}
    s |= {chr(c) for c in range(0x2010, 0x2070)}  # 문장부호
    s |= {chr(c) for c in range(0x3000, 0x3040)}  # CJK 기호
    s |= {chr(c) for c in range(0xFF01, 0xFF5F)}  # 전각 문자
    return {c for c in s if ord(c) >= 0x20}


def css_url(family: str) -> list[tuple[int, str]]:
    q = family.replace(' ', '+') + ':wght@' + ';'.join(map(str, FAMILIES[family]))
    # 브라우저가 아닌 User-Agent면 글꼴 전체 TTF 주소를 준다
    req = urllib.request.Request(f'https://fonts.googleapis.com/css2?family={q}', headers={'User-Agent': 'curl/8'})
    css = urllib.request.urlopen(req).read().decode()
    return [(int(w), u) for w, u in re.findall(r'font-weight: (\d+);\s*src: url\((\S+?)\)', css)]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    base = used_chars()
    hangul = {chr(c) for c in range(0xAC00, 0xD7A4)} | {chr(c) for c in range(0x3130, 0x3190)}
    faces = []
    for fam in FAMILIES:
        text = ''.join(sorted(base | hangul if fam in KOREAN else base))
        for w, url in css_url(fam):
            name = f"{fam.replace(' ', '')}-{w}.woff2"
            font = TTFont(io.BytesIO(urllib.request.urlopen(url).read()))
            opt = subset.Options()
            opt.flavor = 'woff2'
            opt.layout_features = ['*']
            opt.name_IDs = ['*']
            sub = subset.Subsetter(options=opt)
            sub.populate(text=text)
            sub.subset(font)
            font.flavor = 'woff2'
            font.save(OUT / name)
            print(f'{name}: {os.path.getsize(OUT / name) // 1024} KB')
            faces.append(f"@font-face {{ font-family: '{fam}'; font-style: normal; font-weight: {w}; font-display: swap; src: url(./{name}) format('woff2'); }}")
    (OUT / 'fonts.css').write_text('/* scripts/desktop_fonts.py 가 만든 파일(직접 고치지 말 것) */\n' + '\n'.join(faces) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
