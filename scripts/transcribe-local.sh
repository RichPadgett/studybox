#!/usr/bin/env bash
# Local free transcription of the Church of the Word archive with whisper.cpp (large-v3 q5_0).
# Resumable: skips files that already have a transcript. Output: one "<file name>.txt" per teaching.
SRC="${1:-$HOME/Downloads/Church of the Word - pre-2026}"
OUT="${2:-$HOME/Developer/Personal/studybox/data/cotw-transcripts}"
MODEL="$HOME/whisper-models/ggml-large-v3-q5_0.bin"
TMP="$(mktemp -d)"; mkdir -p "$OUT/srt"
trap 'rm -rf "$TMP"' EXIT
ls "$SRC" | grep -E "\.(m4a|mp3|mp4|wav)$" | sort > "$TMP/list.txt"
while IFS= read -r f <&3; do
  base="${f%.*}"
  [ -s "$OUT/$base.txt" ] && continue
  echo "$(date +%T) START $f"
  if ffmpeg -nostdin -loglevel error -y -i "$SRC/$f" -ar 16000 -ac 1 "$TMP/a.wav" &&
     whisper-cli -m "$MODEL" -f "$TMP/a.wav" -l en -nt -otxt -osrt -of "$TMP/out" >/dev/null 2>&1 </dev/null && [ -s "$TMP/out.txt" ]; then
    mv "$TMP/out.srt" "$OUT/srt/$base.srt"; mv "$TMP/out.txt" "$OUT/$base.txt"
    echo "$(date +%T) DONE  $f"
  else
    echo "$(date +%T) FAIL  $f"
  fi
  rm -f "$TMP/a.wav" "$TMP/out."*
done 3< "$TMP/list.txt"
echo "ALL DONE"
