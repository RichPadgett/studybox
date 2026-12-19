#!/usr/bin/env python3
"""Build data/cotw-archive-bundle.json from the published archive state, transcripts, SRTs and descriptions.
Same ids/chunking as publish-archive-from-mac.mjs so the Pi matches the cloud. No audio is included."""
import csv, glob, hashlib, json, os, re, uuid
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
state = json.load(open(f"{root}/data/cotw-publish-state.json"))["documents"]
desc = {}
for f in glob.glob(f"{root}/data/cotw-descriptions/part-*.json"):
    desc.update(json.load(open(f)))
def secs(s):
    h, m, r = s.split(":"); return int(h)*3600 + int(m)*60 + float(r.replace(",", "."))
def chunks(rid, srt):
    cues = []
    for block in re.split(r"\n\n+", srt.replace("\r", "")):
        lines = block.strip().split("\n")
        t = next((l for l in lines if "-->" in l), None)
        if not t: continue
        a, b = [secs(p.strip()) for p in t.split("-->")]
        text = " ".join(lines[lines.index(t)+1:]).strip()
        if text: cues.append((a, b, text))
    out, cur = [], None
    for a, b, text in cues:
        if cur is None or a - cur["startSeconds"] >= 300:
            cur = {"id": f"{rid}-chunk-{len(out)}", "fileUuid": str(uuid.uuid5(uuid.NAMESPACE_URL, f"{rid}/{len(out)}")),
                   "index": len(out), "startSeconds": a, "endSeconds": b, "audioFileName": "", "status": "transcribed", "text": ""}
            out.append(cur)
        cur["text"] = (cur["text"] + " " + text).strip(); cur["endSeconds"] = b
    return out
def stamp(sec):
    t = int(sec); h, m, x = t // 3600, (t % 3600) // 60, t % 60
    return f"{h}:{m:02d}:{x:02d}" if h else f"{m}:{x:02d}"
docs = []
for rid, d in sorted(state.items(), key=lambda kv: kv[1]["date"]):
    base = os.path.splitext(d["file"])[0]
    txt = open(f"{root}/data/cotw-transcripts/{base}.txt", encoding="utf8").read()
    srt = open(f"{root}/data/cotw-transcripts/srt/{base}.srt", encoding="utf8").read()
    assert rid == "archive-" + hashlib.sha1(d["file"].encode()).hexdigest()[:16]
    ch = chunks(rid, srt)
    txt = "\n".join(f"[{stamp(c['startSeconds'])}]\n{c['text']}" for c in ch)  # reader format: [M:SS] then text
    docs.append({"recordingId": rid, "title": d["title"], "description": desc.get(d["file"]), "date": d["date"],
                 "recordedAt": f"{d['date']}T12:00:00.000Z", "sourceFileSha256": d["audioAsset"]["archiveSha256"],
                 "transcript": txt, "chunks": ch})
json.dump({"documents": docs}, open(f"{root}/data/cotw-archive-bundle.json", "w"), ensure_ascii=False)
print(len(docs), "documents,", sum(len(x["chunks"]) for x in docs), "chunks")
