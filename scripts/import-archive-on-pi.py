#!/usr/bin/env python3
"""Run ON THE PI: import the archive bundle into the Studybox library DB (text only, no audio).
Usage: sudo python3 import-archive-on-pi.py BUNDLE.json [--apply]   (default is a dry run)
Idempotent: documents already present are skipped. Backs up studybox.db before writing."""
import json, os, shutil, sqlite3, sys, time, uuid
LIB = "/var/lib/studybox/library"; DB = f"{LIB}/studybox.db"
bundle = json.load(open(sys.argv[1])); apply = "--apply" in sys.argv
db = sqlite3.connect(DB)
have = {r[0] for r in db.execute("select recording_id from documents")}
todo = [d for d in bundle["documents"] if d["recordingId"] not in have]
if "--refresh-text" in sys.argv:
    n = 0
    for d in bundle["documents"]:
        if d["recordingId"] in have:
            open(f"{LIB}/{d['recordingId']}/transcript.txt", "w", encoding="utf8").write(d["transcript"]); n += 1
    print("rewrote transcript.txt for", n, "documents"); sys.exit(0)
print(f"bundle {len(bundle['documents'])}, already in library {len(bundle['documents'])-len(todo)}, to import {len(todo)}")
if not apply: print("dry run; pass --apply to write"); sys.exit(0)
backup = f"{DB}.bak-{time.strftime('%Y%m%d%H%M%S')}"; shutil.copy2(DB, backup); print("backup:", backup)
owner = os.stat(LIB)
now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
for d in todo:
    rid = d["recordingId"]; wd = f"{LIB}/{rid}"; os.makedirs(wd, exist_ok=True)
    open(f"{wd}/transcript.txt", "w", encoding="utf8").write(d["transcript"])
    for p in (wd, f"{wd}/transcript.txt"): os.chown(p, owner.st_uid, owner.st_gid)
    with db:
        db.execute("insert into documents (recording_id, recording_uuid, source_file_uuid, source_file_sha256, title, description, full_text_path, status, created_at, updated_at, error, recorded_at) values (?,?,?,?,?,?,?,?,?,?,?,?)",
                   (rid, str(uuid.uuid5(uuid.NAMESPACE_URL, rid)), str(uuid.uuid5(uuid.NAMESPACE_URL, rid + "/src")), d["sourceFileSha256"], d["title"], d["description"], f"{wd}/transcript.txt", "completed", now, now, None, d["recordedAt"]))
        for c in d["chunks"]:
            db.execute("insert into chunks values (?,?,?,?,?,?,?,?,?,?)", (c["id"], c["fileUuid"], rid, c["index"], c["startSeconds"], c["endSeconds"], "", c["text"], "transcribed", None))
            db.execute("insert into transcript_fts values (?,?,?)", (c["id"], rid, c["text"]))
print("imported", len(todo), "documents; docs now", db.execute("select count(*) from documents").fetchone()[0],
      "| chunks", db.execute("select count(*) from chunks").fetchone()[0])
