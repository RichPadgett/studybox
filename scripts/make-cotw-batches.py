#!/usr/bin/env python3
"""Group finished transcripts (date order) into batches of 30 under data/cotw-handoff/batch-NN/.
Only full batches are made. Each batch has transcripts/ and batch-manifest.csv (Spotify episode date, title, audio file). Idempotent."""
import csv, os, shutil
R = os.path.expanduser("~/Developer/Personal/studybox/data")
A = os.path.expanduser("~/Downloads/Church of the Word - pre-2026")
rows = list(csv.DictReader(open(f"{A}/manifest.csv", newline="", encoding="utf-8")))
rows.sort(key=lambda r: r["file"])            # file names start with the Spotify episode date
ready = [r for r in rows if os.path.exists(f"{R}/cotw-transcripts/{os.path.splitext(r['file'])[0]}.txt")]
# a batch is the next 30 rows in full date order, and only when all 30 are transcribed
for n in range(len(rows) // 30 + 1):
    chunk = rows[n*30:(n+1)*30]
    if not chunk or len(chunk) < 30 and n*30 + len(chunk) < len(rows): continue
    if not all(r in ready for r in chunk): break
    d = f"{R}/cotw-handoff/batch-{n+1:02d}"
    if os.path.exists(f"{d}/batch-manifest.csv"): continue
    os.makedirs(f"{d}/transcripts", exist_ok=True)
    with open(f"{d}/batch-manifest.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f); w.writerow(["transcript_file","spotify_episode_date","episode_title","audio_file","audio_bytes","words"])
        for r in chunk:
            b = os.path.splitext(r["file"])[0]
            shutil.copy(f"{R}/cotw-transcripts/{b}.txt", f"{d}/transcripts/{b}.txt")
            w.writerow([f"transcripts/{b}.txt", r["episode_date"], r["episode_title"], r["file"], r["bytes"],
                        len(open(f"{R}/cotw-transcripts/{b}.txt", encoding="utf-8").read().split())])
    print("made", d)
