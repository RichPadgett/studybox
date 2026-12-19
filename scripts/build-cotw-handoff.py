#!/usr/bin/env python3
"""Build the transcript handoff for the cotw-calendar session.
Reads the audio manifest (episode titles/dates), the local whisper transcripts and the Pi's 2026 live transcripts.
Writes data/cotw-handoff/ (transcripts + handoff-manifest.csv + MISSING.txt) and prints a completeness check."""
import csv, json, os, shutil, glob, datetime as dt, zoneinfo
R = os.path.expanduser("~/Developer/Personal/studybox/data")
AUD = os.path.expanduser("~/Downloads/Church of the Word - pre-2026")
OUT = f"{R}/cotw-handoff"; os.makedirs(f"{OUT}/transcripts", exist_ok=True)
rows, missing = [], []
for m in csv.DictReader(open(f"{AUD}/manifest.csv", newline="", encoding="utf-8")):
    audio = m["file"]; base = os.path.splitext(audio)[0]
    src = f"{R}/cotw-transcripts/{base}.txt"
    if os.path.getsize(src) if os.path.exists(src) else 0:
        shutil.copy(src, f"{OUT}/transcripts/{base}.txt")
        words = len(open(src, encoding="utf-8").read().split())
    else:
        missing.append(audio); words = 0
    rows.append(dict(source="spotify-archive-local-whisper", transcript_file=f"transcripts/{base}.txt" if words else "",
        spotify_episode_date=m["episode_date"], episode_title=m["episode_title"], audio_file=audio,
        audio_bytes=m["bytes"], words=words, date_note="Spotify episode date; may be a late post, cotw-calendar to map to the real Shabbat/high-day"))
tz = zoneinfo.ZoneInfo("America/Chicago")
for rid, title, rec, created, status in json.load(open(f"{R}/cotw-transcripts-2026-pi/pi-2026-documents.json")):
    t = f"{R}/cotw-transcripts-2026-pi/{rid}/transcript.txt"
    ms = int(rid.split("-")[1]); d = dt.datetime.fromtimestamp(ms/1000, tz).date().isoformat()
    safe = title.replace("/", "-").replace(":", " -")
    name = f"{d} - {safe}.txt"
    ok = os.path.exists(t) and os.path.getsize(t) > 500
    if ok: shutil.copy(t, f"{OUT}/transcripts/{name}")
    else: missing.append(f"{rid} ({title})")
    rows.append(dict(source="pi-live-recording-2026", transcript_file=f"transcripts/{name}" if ok else "",
        spotify_episode_date="", episode_title=title, audio_file=rid, audio_bytes="",
        words=len(open(t, encoding="utf-8").read().split()) if ok else 0,
        date_note=f"Recording start date {d} (from Pi recording id, America/Chicago); NOT a Spotify date. Match to Spotify 2026 episodes by title"))
with open(f"{OUT}/handoff-manifest.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)
open(f"{OUT}/MISSING.txt", "w").write("\n".join(missing) + ("\n" if missing else ""))
print(f"rows={len(rows)} transcripts={sum(1 for r in rows if r['transcript_file'])} missing={len(missing)}")
