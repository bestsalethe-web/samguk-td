import Phaser from 'phaser';
import { loadSave, writeSave } from './save';

/**
 * 배경음악(BGM)·효과음(SFX) 관리.
 * - 파일: public/audio/{bgm,sfx}/<key>.mp3 (ElevenLabs 생성, scripts/gen_audio.mjs · scripts/audio_prompts.json)
 * - 파일이 없거나 로드 실패해도 게임은 그대로 진행(무음)
 * - 음량: 설정 → 배경음악·효과음 (0~10단계, 저장됨)
 * - BGM은 게임 전역 사운드 매니저에 하나만 유지: 같은 곡이면 장면이 바뀌어도 끊기지 않음
 */

export type BgmKey = 'title' | 'map' | 'battle' | 'boss' | 'duel' | 'victory' | 'defeat';

/** 곡별 기본 음량(믹스 균형)과 반복 여부. 파일은 scripts/normalize_audio.sh 로 -16 LUFS 정규화됨 */
const BGM: Record<BgmKey, { vol: number; loop: boolean }> = {
  title: { vol: 0.7, loop: true },
  map: { vol: 0.6, loop: true },
  battle: { vol: 0.5, loop: true },
  boss: { vol: 0.6, loop: true },
  duel: { vol: 0.65, loop: true },
  victory: { vol: 0.65, loop: false },
  defeat: { vol: 0.75, loop: false },
};

/** 효과음: 기본 음량, 같은 소리 최소 간격(ms), 동시 재생 상한 */
const SFX = {
  ui_click: { vol: 0.7, gap: 40, max: 2 },
  ui_open: { vol: 0.45, gap: 120, max: 1 },
  tower_build: { vol: 0.9, gap: 100, max: 2 },
  tower_upgrade: { vol: 0.7, gap: 100, max: 2 },
  tower_sell: { vol: 0.6, gap: 100, max: 2 },
  arrow_shot: { vol: 0.28, gap: 70, max: 4 },
  arrow_shot_3: { vol: 0.34, gap: 90, max: 3 },
  arrow_hit: { vol: 0.3, gap: 70, max: 3 },
  mage_cast: { vol: 0.34, gap: 110, max: 3 },
  mage_cast_3: { vol: 0.4, gap: 140, max: 2 },
  mage_hit: { vol: 0.3, gap: 90, max: 3 },
  siege_launch: { vol: 0.42, gap: 120, max: 3 },
  siege_boom: { vol: 0.5, gap: 110, max: 3 },
  melee_hit: { vol: 0.25, gap: 90, max: 3 },
  hero_rally: { vol: 0.75, gap: 300, max: 1 },
  hero_cleave: { vol: 0.75, gap: 300, max: 1 },
  hero_roar: { vol: 0.8, gap: 300, max: 1 },
  hero_sweep: { vol: 0.7, gap: 300, max: 1 },
  hero_flurry: { vol: 0.7, gap: 300, max: 1 },
  duel_gong: { vol: 0.8, gap: 500, max: 1 },
  duel_round: { vol: 0.8, gap: 200, max: 1 },
  duel_clash: { vol: 0.75, gap: 120, max: 2 },
  duel_perfect: { vol: 0.85, gap: 120, max: 1 },
  duel_miss: { vol: 0.65, gap: 120, max: 1 },
  duel_win: { vol: 0.8, gap: 500, max: 1 },
  duel_lose: { vol: 0.8, gap: 500, max: 1 },
  wave_start: { vol: 0.75, gap: 800, max: 1 },
  boss_appear: { vol: 0.85, gap: 1000, max: 1 },
  enemy_die: { vol: 0.3, gap: 80, max: 3 },
  life_lost: { vol: 0.55, gap: 250, max: 1 },
  stratagem: { vol: 0.7, gap: 200, max: 2 },
} satisfies Record<string, { vol: number; gap: number; max: number }>;

export type SfxKey = keyof typeof SFX;

const BGM_KEYS = Object.keys(BGM) as BgmKey[];
const SFX_KEYS = Object.keys(SFX) as SfxKey[];
const STEPS = 10;

let current: { key: BgmKey; snd: Phaser.Sound.BaseSound; sc: Phaser.Scene } | null = null;
let wanted: BgmKey | null = null;
const lastAt = new Map<SfxKey, number>();
const loading = new Set<string>();
const failed = new Set<string>();

/** 저장된 음량 단계(0~10) */
export function volumeStep(kind: 'bgm' | 'sfx'): number {
  const s = loadSave().settings;
  const v = kind === 'bgm' ? s.bgmVol : s.sfxVol;
  return Math.max(0, Math.min(STEPS, Math.round(v ?? 7)));
}

export function setVolumeStep(kind: 'bgm' | 'sfx', step: number) {
  const s = loadSave().settings;
  const v = Math.max(0, Math.min(STEPS, step));
  if (kind === 'bgm') s.bgmVol = v;
  else s.sfxVol = v;
  writeSave();
  if (kind === 'bgm' && current) (current.snd as Phaser.Sound.WebAudioSound).setVolume(BGM[current.key].vol * gain('bgm'));
}

/** 켜기/끄기. 끄면 음량 단계는 그대로 두고 소리만 0 */
export function soundOn(kind: 'bgm' | 'sfx'): boolean {
  const s = loadSave().settings;
  return (kind === 'bgm' ? s.bgmOn : s.sfxOn) !== false;
}

export function setSoundOn(kind: 'bgm' | 'sfx', on: boolean) {
  const s = loadSave().settings;
  if (kind === 'bgm') s.bgmOn = on;
  else s.sfxOn = on;
  writeSave();
  if (kind === 'bgm' && current) (current.snd as Phaser.Sound.WebAudioSound).setVolume(BGM[current.key].vol * gain('bgm'));
}

/** 단계 → 실제 배율(귀에 맞춰 제곱 곡선). 꺼져 있으면 0 */
function gain(kind: 'bgm' | 'sfx'): number {
  if (!soundOn(kind)) return 0;
  const k = volumeStep(kind) / STEPS;
  return k * k;
}

const bgmId = (k: BgmKey) => `bgm_${k}`;
const sfxId = (k: SfxKey) => `sfx_${k}`;

/** 효과음은 첫 장면에서 한꺼번에 미리 받음(용량 작음). BGM은 쓸 때 받음 */
export function preloadSfx(sc: Phaser.Scene) {
  for (const k of SFX_KEYS) {
    const id = sfxId(k);
    if (!sc.cache.audio.exists(id)) sc.load.audio(id, `audio/sfx/${k}.mp3`);
  }
  sc.load.on('loaderror', (f: Phaser.Loader.File) => failed.add(f.key));
}

/** 효과음 재생. 같은 소리 연타·동시 재생 수를 제한 */
export function sfx(sc: Phaser.Scene, key: SfxKey, o: { rate?: number; vol?: number } = {}) {
  const def = SFX[key];
  const g = gain('sfx');
  if (!def || g <= 0) return;
  const id = sfxId(key);
  if (!sc.cache.audio.exists(id)) return;
  const now = performance.now();
  if (now - (lastAt.get(key) ?? -1e9) < def.gap) return;
  if (sc.sound.getAll(id).filter((s) => s.isPlaying).length >= def.max) return;
  lastAt.set(key, now);
  // 반복 재생 피로를 줄이려고 음높이를 살짝 흔듦
  const detune = o.rate ?? 1 + (Math.random() - 0.5) * 0.08;
  sc.sound.play(id, { volume: def.vol * (o.vol ?? 1) * g, rate: detune });
}

/** 배경음악 전환. 같은 곡이 이미 흐르면 그대로 둠. null = 정지 */
export function bgm(sc: Phaser.Scene, key: BgmKey | null, fadeMs = 700) {
  wanted = key;
  if (current && current.key === key && current.snd.isPlaying) return;
  stopCurrent(sc, fadeMs);
  if (!key) return;
  const id = bgmId(key);
  if (failed.has(id)) return;
  if (sc.cache.audio.exists(id)) return startBgm(sc, key, fadeMs);
  if (loading.has(id)) return;
  // 지연 로드: 별도 로더로 받아 장면 로더와 섞이지 않게 함
  loading.add(id);
  const ld = new Phaser.Loader.LoaderPlugin(sc);
  ld.audio(id, `audio/bgm/${key}.mp3`);
  ld.once('complete', () => {
    loading.delete(id);
    if (!sc.cache.audio.exists(id)) failed.add(id);
    else if (wanted === key) startBgm(sc, key, fadeMs);
    ld.destroy();
  });
  ld.start();
}

function startBgm(sc: Phaser.Scene, key: BgmKey, fadeMs: number) {
  const def = BGM[key];
  const target = def.vol * gain('bgm');
  const snd = sc.sound.add(bgmId(key), { loop: def.loop, volume: fadeMs > 0 ? 0 : target });
  current = { key, snd, sc };
  const go = () => {
    snd.play();
    if (fadeMs > 0) sc.tweens.add({ targets: snd, volume: target, duration: fadeMs });
  };
  // 브라우저 자동 재생 제한: 첫 입력 전이면 잠금 해제 후 재생
  if (sc.sound.locked) sc.sound.once(Phaser.Sound.Events.UNLOCKED, go);
  else go();
  if (!def.loop) snd.once(Phaser.Sound.Events.COMPLETE, () => current?.snd === snd && (current = null));
}

function stopCurrent(sc: Phaser.Scene, fadeMs: number) {
  if (!current) return;
  const snd = current.snd;
  // 페이드 인 트윈이 남아 있으면 먼저 끊음(파괴된 소리에 볼륨을 넣다 게임이 멈추는 문제)
  current.sc.tweens?.killTweensOf(snd);
  current = null;
  if (!snd.isPlaying || fadeMs <= 0) {
    snd.destroy();
    return;
  }
  // 장면이 바뀌어도 페이드가 끝나도록 전역 타이머 사용
  const from = (snd as Phaser.Sound.WebAudioSound).volume;
  const t0 = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / fadeMs);
    (snd as Phaser.Sound.WebAudioSound).setVolume(from * (1 - k));
    if (k < 1) requestAnimationFrame(step);
    else snd.destroy();
  };
  requestAnimationFrame(step);
  void sc;
}

/** 일기토 등 일시 전환 후 원래 곡으로 복귀할 때 쓰는 현재 곡 */
export function currentBgm(): BgmKey | null {
  return current?.key ?? wanted;
}

export const AUDIO_KEYS = { bgm: BGM_KEYS, sfx: SFX_KEYS };
