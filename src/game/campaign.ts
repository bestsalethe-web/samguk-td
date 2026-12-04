// 천하 지도 캠페인 구성(기획안 v1.1 7장: 5장 15스테이지). MVP는 1장 3스테이지만 플레이 가능.
// x·y 는 화면 좌표(지도 그림 public/ui/worldmap.jpg 를 왼쪽으로 70px 밀어 표시한 기준)
import type { GameData } from '../types';
import { loadSave } from './save';
import { tl } from '../i18n';

export interface CampaignNode {
  id: string;
  name: string;
  place: string;
  year: string;
  x: number;
  y: number;
  /** 스테이지 JSON 이 있는 곳(MVP: 1장) */
  playable: boolean;
  story?: string;
  boss?: string;
  /** 이름표를 노드 아래에(위쪽이 붐빌 때) */
  labelBelow?: boolean;
}

export interface Chapter {
  no: number;
  title: string;
  hanja: string;
  years: string;
  nodes: CampaignNode[];
}

export const CHAPTERS: Chapter[] = [
  {
    no: 1,
    title: tl('도원결의'),
    hanja: '桃園結義',
    years: '184',
    nodes: [
      { id: '1-1', name: tl('탁현 의병'), place: tl('탁현 涿縣'), year: '184', x: 774, y: 124, playable: true, story: tl('복사꽃 아래 의형제를 맺은 세 사람. 모은 의병 오백으로 마을로 몰려오는 황건 잡병을 막는다.') },
      { id: '1-2', name: tl('청주 구원'), place: tl('청주 靑州'), year: '184', x: 872, y: 244, playable: true, story: tl('포위된 청주성의 구원 요청. 두 갈래로 밀려드는 황건군을 막는 동안 남은 형제가 원군으로 달려온다.') },
      { id: '1-3', name: tl('광종 결전'), place: tl('광종 廣宗'), year: '184', x: 732, y: 206, playable: true, labelBelow: true, story: tl('황건의 근거지 광종. 요술을 부리는 대현량사 장각과의 마지막 결전.'), boss: tl('장각') },
    ],
  },
  {
    no: 2,
    title: tl('군웅할거'),
    hanja: '群雄割據',
    years: '190~198',
    nodes: [
      { id: '2-1', name: tl('호뢰관'), place: tl('호뢰관 虎牢關'), year: '190', x: 672, y: 276, playable: false, boss: tl('여포') },
      { id: '2-2', name: tl('서주 방어'), place: tl('서주 徐州'), year: '194', x: 826, y: 334, playable: false },
      { id: '2-3', name: tl('하비 수공'), place: tl('하비 下邳'), year: '198', x: 862, y: 362, playable: false, boss: tl('여포') },
    ],
  },
  {
    no: 3,
    title: tl('유랑'),
    hanja: '流浪',
    years: '200~207',
    nodes: [
      { id: '3-1', name: tl('여남'), place: tl('여남 汝南'), year: '200', x: 722, y: 390, playable: false },
      { id: '3-2', name: tl('박망파'), place: tl('박망 博望'), year: '202', x: 630, y: 404, playable: false, boss: tl('하후돈') },
      { id: '3-3', name: tl('신야 철수'), place: tl('신야 新野'), year: '207', x: 606, y: 436, playable: false },
    ],
  },
  {
    no: 4,
    title: tl('적벽'),
    hanja: '赤壁',
    years: '208~209',
    nodes: [
      { id: '4-1', name: tl('장판파'), place: tl('장판 長坂'), year: '208', x: 548, y: 482, playable: false },
      { id: '4-2', name: tl('적벽 수전'), place: tl('적벽 赤壁'), year: '208', x: 676, y: 512, playable: false, boss: tl('조조') },
      { id: '4-3', name: tl('남군 공략'), place: tl('강릉 江陵'), year: '209', x: 514, y: 512, playable: false, boss: tl('조인') },
    ],
  },
  {
    no: 5,
    title: tl('한중왕'),
    hanja: '漢中王',
    years: '214~219',
    nodes: [
      { id: '5-1', name: tl('낙봉파'), place: tl('낙성 雒城'), year: '214', x: 266, y: 458, playable: false },
      { id: '5-2', name: tl('정군산'), place: tl('한중 漢中'), year: '219', x: 352, y: 352, playable: false, boss: tl('하후연') },
      { id: '5-3', name: tl('번성'), place: tl('번성 樊城'), year: '219', x: 592, y: 466, playable: false, boss: tl('우금·방덕') },
    ],
  },
];

export const ALL_NODES: CampaignNode[] = CHAPTERS.flatMap((c) => c.nodes);

export function chapterOf(id: string): Chapter | undefined {
  return CHAPTERS.find((c) => c.nodes.some((n) => n.id === id));
}

export type NodeState = 'cleared' | 'next' | 'locked' | 'unknown';

/** 노드 상태: 승리(cleared) / 출진 가능(next) / 같은 장 안 잠김(locked) / 아직 모르는 곳(unknown, 미구현 장) */
export function nodeState(gd: GameData, n: CampaignNode): NodeState {
  const sv = loadSave();
  const hasStage = n.playable && gd.stages.some((s) => s.id === n.id);
  if (!hasStage) return 'unknown';
  if ((sv.stars[n.id] ?? 0) > 0) return 'cleared';
  const idx = ALL_NODES.indexOf(n);
  const prev = ALL_NODES[idx - 1];
  if (!prev || (sv.stars[prev.id] ?? 0) > 0 || new URLSearchParams(location.search).get('unlockall') === '1') return 'next';
  return 'locked';
}

/** 지금 3형제 군이 향할 곳(첫 미클리어 플레이 가능 노드). 모두 클리어면 마지막 플레이 가능 노드 */
export function currentNode(gd: GameData): CampaignNode {
  const playable = ALL_NODES.filter((n) => nodeState(gd, n) !== 'unknown');
  return playable.find((n) => nodeState(gd, n) === 'next') ?? playable[playable.length - 1] ?? ALL_NODES[0];
}
