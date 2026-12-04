#!/usr/bin/env bash
# 생성된 음원 음량 정규화(ffmpeg 필요). gen_audio.mjs 실행 후 1회 실행.
# - 모든 파일: 목표 LUFS로 게인 조정, 피크는 -1 dBFS 이하로 제한
# - 반복 BGM: 앞뒤 무음 제거 + 30ms 페이드(반복 이음새 끊김 방지)
# 결과 음량이 고르므로 곡·효과음 간 균형은 src/game/audio.ts 의 vol 값으로만 조절
set -euo pipefail
cd "$(dirname "$0")/.."
LOOPS="title map battle boss duel"
norm() { # file target_lufs trim(0/1)
  local f=$1 t=$2 trim=$3 tmp; tmp=$(mktemp --suffix=.mp3)
  local pre="anull"
  if [ "$trim" = 1 ]; then
    pre="silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse"
  fi
  ffmpeg -v error -y -i "$f" -af "$pre" "$tmp"
  local st I P G D
  st=$(ffmpeg -hide_banner -i "$tmp" -af ebur128=peak=sample -f null - 2>&1)
  I=$(echo "$st" | grep -E '^\s+I:' | tail -1 | awk '{print $2}')
  P=$(echo "$st" | grep -E '^\s+Peak:' | tail -1 | awk '{print $2}')
  G=$(awk -v t="$t" -v i="$I" -v p="$P" 'BEGIN{g=t-i; c=-1-p; if(c<g)g=c; printf "%.2f", g}')
  D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$tmp")
  local fx="volume=${G}dB"
  [ "$trim" = 1 ] && fx="$fx,afade=t=in:d=0.03,afade=t=out:st=$(awk -v d="$D" 'BEGIN{printf "%.3f", d-0.03}'):d=0.03"
  ffmpeg -v error -y -i "$tmp" -af "$fx" -ar 44100 -b:a 128k "$f"
  rm -f "$tmp"
  printf '%-34s %6s LUFS  %+6s dB\n' "$f" "$I" "$G"
}
for f in public/audio/bgm/*.mp3; do k=$(basename "$f" .mp3); [[ " $LOOPS " == *" $k "* ]] && norm "$f" -16 1 || norm "$f" -16 0; done
for f in public/audio/sfx/*.mp3; do norm "$f" -16 0; done
