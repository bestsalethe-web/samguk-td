// ElevenLabs API로 BGM(Eleven Music)·효과음(Sound Effects) 생성 → public/audio/{bgm,sfx}/<key>.mp3
// 사용: node scripts/gen_audio.mjs [bgm|sfx|all] [key...] [--force]
// API 키: 환경변수 ELEVENLABS_API_KEY (클라우드 환경에서는 네트워크 시크릿으로 헤더 자동 주입)
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
// .env(git 제외)에 ELEVENLABS_API_KEY= 가 있으면 읽음
try {
  for (const l of fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*ELEVENLABS_API_KEY\s*=\s*(.+?)\s*$/);
    if (m && !process.env.ELEVENLABS_API_KEY) process.env.ELEVENLABS_API_KEY = m[1].replace(/^['"]|['"]$/g, '');
  }
} catch {
  /* .env 없음 */
}
const P = JSON.parse(fs.readFileSync(path.join(root, 'scripts/audio_prompts.json'), 'utf8'));
const args = process.argv.slice(2);
const force = args.includes('--force');
const kind = ['bgm', 'sfx', 'all'].includes(args[0]) ? args[0] : 'all';
const only = args.filter((a) => !a.startsWith('--') && !['bgm', 'sfx', 'all'].includes(a));
const headers = { 'Content-Type': 'application/json', ...(process.env.ELEVENLABS_API_KEY ? { 'xi-api-key': process.env.ELEVENLABS_API_KEY } : {}) };
const API = 'https://api.elevenlabs.io/v1';
const MUSIC_MODEL = process.env.MUSIC_MODEL ?? 'music_v2_5';
const SFX_MODEL = process.env.SFX_MODEL ?? 'eleven_text_to_sound_v3';

async function post(url, body, out) {
  for (let k = 0; k < 3; k++) {
    const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    if (r.ok) {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
      return;
    }
    const t = await r.text();
    if (r.status >= 500 || r.status === 429) {
      console.warn(`  재시도(${r.status})`);
      await new Promise((s) => setTimeout(s, 4000 * (k + 1)));
      continue;
    }
    throw new Error(`${r.status} ${t.slice(0, 300)}`);
  }
  throw new Error('재시도 초과');
}

const jobs = [];
if (kind !== 'sfx') for (const [key, v] of Object.entries(P.bgm)) jobs.push({ kind: 'bgm', key, v });
if (kind !== 'bgm') for (const [key, v] of Object.entries(P.sfx)) jobs.push({ kind: 'sfx', key, v });

let fail = 0;
for (const j of jobs) {
  if (only.length && !only.includes(j.key)) continue;
  const out = path.join(root, 'public/audio', j.kind, `${j.key}.mp3`);
  if (fs.existsSync(out) && !force) {
    console.log(`건너뜀 ${j.kind}/${j.key} (이미 있음)`);
    continue;
  }
  process.stdout.write(`생성 ${j.kind}/${j.key} … `);
  try {
    if (j.kind === 'bgm') {
      // 최신 모델 우선, 계정·플랜에서 거부되면 v1로 재시도
      const body = { prompt: j.v.prompt, music_length_ms: j.v.ms, force_instrumental: true };
      try {
        await post(`${API}/music?output_format=mp3_44100_128`, { ...body, model_id: MUSIC_MODEL }, out);
      } catch (e) {
        if (MUSIC_MODEL === 'music_v1') throw e;
        console.warn(`  ${MUSIC_MODEL} 실패 → music_v1: ${e.message.slice(0, 120)}`);
        await post(`${API}/music?output_format=mp3_44100_128`, { ...body, model_id: 'music_v1' }, out);
      }
    } else {
      await post(`${API}/sound-generation?output_format=mp3_44100_128`, { text: j.v.prompt, duration_seconds: j.v.sec, prompt_influence: 0.5, model_id: SFX_MODEL }, out);
    }
    console.log(`${(fs.statSync(out).size / 1024).toFixed(0)}KB`);
  } catch (e) {
    fail++;
    console.log(`실패: ${e.message}`);
  }
}
process.exit(fail ? 1 : 0);
