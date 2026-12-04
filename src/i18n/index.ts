// 다국어(i18n). 원문(한국어)을 키로 쓰고, 언어별 번역 표(strings*.ts)에서 찾는다. 없으면 원문 그대로.
// - 언어는 localStorage(samguk_td_lang)에 저장. 처음 실행 시 브라우저 언어로 고름(ko·zh·ja, 그 밖은 en)
// - 언어를 바꾸면 페이지를 다시 불러온다(모듈 상수·데이터가 불러올 때 한 번 번역되므로)
// - 자리표시 {0}{1}… = tl(키, [값…])의 값. 번역문에서 순서를 바꾸거나 빼도 된다(한국어 조사 자리 등)
import { ROWS } from './strings';

export type Lang = 'ko' | 'en' | 'zh' | 'ja';
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'ko', label: '한국어' },
  { id: 'en', label: 'English' },
  { id: 'zh', label: '简体中文' },
  { id: 'ja', label: '日本語' },
];
const KEY = 'samguk_td_lang';

function detect(): Lang {
  try {
    const s = localStorage.getItem(KEY);
    if (s === 'ko' || s === 'en' || s === 'zh' || s === 'ja') return s;
  } catch {
    /* 저장소 없음 */
  }
  const nav = (typeof navigator !== 'undefined' ? navigator.languages?.[0] ?? navigator.language : 'ko') || 'ko';
  const p = nav.toLowerCase();
  if (p.startsWith('ko')) return 'ko';
  if (p.startsWith('zh')) return 'zh';
  if (p.startsWith('ja')) return 'ja';
  return 'en';
}

export const LANG: Lang = detect();

const COL: Record<Lang, number> = { ko: 0, en: 1, zh: 2, ja: 3 };
const dict = new Map<string, string>();
if (LANG !== 'ko') for (const r of ROWS) if (r[COL[LANG]]) dict.set(r[0], r[COL[LANG]]);

/** 번역. vars는 원문 속 {0}{1}… 자리에 들어갈 값 */
export function tl(ko: string, vars?: (string | number | undefined | null)[]): string {
  let s = LANG === 'ko' ? ko : dict.get(ko) ?? ko;
  if (vars) s = s.replace(/\{(\d+)\}/g, (_, i) => String(vars[Number(i)] ?? ''));
  return s;
}

/** 이 언어 번역에 쓰인 모든 글자(웹 글꼴 subset 미리 받기용) */
export function langSample(): string {
  const set = new Set<string>('0123456789ABCabc');
  for (const v of dict.values()) for (const ch of v) set.add(ch);
  return [...set].join('');
}

/** 이 언어에 번역이 있는가(한국어는 항상 true) */
export function hasTl(ko: string): boolean {
  return LANG === 'ko' || dict.has(ko);
}

export function setLang(l: Lang) {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* 저장 실패: 이번 세션만 */
  }
  location.reload();
}

/** 한국어 조사(받침 유무). 다른 언어는 빈 문자열 */
export function josa(word: string, withB: string, withoutB: string): string {
  if (LANG !== 'ko') return '';
  const c = word.charCodeAt(word.length - 1);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0 ? withB : withoutB;
}

/** 공백 구분 언어인가(영어). 중국어·일본어는 붙여 쓰기 */
export const SPACED = LANG === 'en' || LANG === 'ko';

/** JSON 데이터의 표시용 문자열을 현재 언어로 바꾼다. 로직 값(kind·morale 등)과 _주석은 건드리지 않음 */
const KEEP = new Set(['kind', 'morale', 'sprite', 'id', 'family', 'unlock', 'unlockAfter', 'leader', 'slot', 'hanja', 'icon', 'texture', 'bg', 'music', 'faction', 'troop']);
export function localizeData<T>(o: T, key = ''): T {
  if (LANG === 'ko') return o;
  if (Array.isArray(o)) return o.map((v) => localizeData(v, key)) as unknown as T;
  if (o && typeof o === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) out[k] = k.startsWith('_') || KEEP.has(k) ? v : localizeData(v, k);
    return out as T;
  }
  if (typeof o === 'string' && /[가-힣]/.test(o)) return (dict.get(o) ?? o) as unknown as T;
  return o;
}
