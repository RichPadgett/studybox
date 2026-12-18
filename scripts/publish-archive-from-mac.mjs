#!/usr/bin/env node
// Publish the pre-2026 Church of the Word archive to the cloud library straight from this Mac.
// Mirrors scripts/sync-cloud-library.mjs (same S3 key scheme, sha256 verification and sync payload),
// but reads whole audio files + Whisper transcripts from disk instead of the Pi library.
//
//   node scripts/publish-archive-from-mac.mjs --dry-run                 build every payload, no network
//   node scripts/publish-archive-from-mac.mjs --only "Hoshiana" --limit 1
//   node scripts/publish-archive-from-mac.mjs                           publish everything not yet published
//
// Credentials: ~/.studybox-cloud/{accesskey,secretkey,bucket,cloud-sync-token} (never in the repo).
// State: data/cotw-publish-state.json (idempotent; re-running skips anything already synced).
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, writeFile, stat, rename, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, extname, join } from "node:path";
import { homedir } from "node:os";
import { spawn } from "node:child_process";

const root = new URL("..", import.meta.url).pathname;
const require = createRequire(join(root, "package.json"));
const { HeadObjectCommand, S3Client } = require("@aws-sdk/client-s3");
const { Upload } = require("@aws-sdk/lib-storage");

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const dryRun = flag("--dry-run");
const only = opt("--only");
const limit = Number(opt("--limit") ?? Infinity);
const republish = opt("--republish");          // re-send teachings whose file name contains this text
const allowNoDescription = flag("--allow-no-description");

const audioDir = opt("--audio-dir") ?? join(homedir(), "Downloads", "Church of the Word - pre-2026");
const textDir = opt("--transcripts") ?? join(root, "data", "cotw-transcripts");
const statePath = join(root, "data", "cotw-publish-state.json");
const held = new Set((await readFile(join(root, "data", "cotw-publish-hold.txt"), "utf8").catch(() => "")).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")));
const descriptions = await loadDescriptions(join(root, "data", "cotw-descriptions"));
const credDir = join(homedir(), ".studybox-cloud");
const cloudSyncUrl = opt("--sync-url") ?? "https://enochscalendar.com/api/library/sync";
const CHUNK_SECONDS = 300;

const state = JSON.parse(await readFile(statePath, "utf8").catch(() => '{"documents":{}}'));
state.documents ??= {};

const rows = parseCsv(await readFile(join(audioDir, "manifest.csv"), "utf8"));
const entries = [];
for (const row of rows) {
  const file = row.file;
  if (!file) continue;
  const base = file.slice(0, file.length - extname(file).length);
  const txt = await readFile(join(textDir, `${base}.txt`), "utf8").catch(() => undefined);
  const srt = await readFile(join(textDir, "srt", `${base}.srt`), "utf8").catch(() => undefined);
  if (!txt?.trim() || !srt) { console.log(`skip (no transcript): ${file}`); continue; }
  entries.push({ file, base, title: (row.episode_title || base).trim(), date: row.episode_date || file.slice(0, 10), txt, srt });
}
entries.sort((a, b) => a.date.localeCompare(b.date) || a.file.localeCompare(b.file));

let s3, client, syncToken;
if (!dryRun) {
  const [accessKeyId, secretAccessKey, bucketFile, token] = await Promise.all(
    ["accesskey", "secretkey", "bucket", "cloud-sync-token"].map((name) => readFile(join(credDir, name), "utf8")));
  const [bucket, endpointLine] = bucketFile.split(/\r?\n/).map((v) => v.trim()).filter(Boolean);
  s3 = { bucket, endpoint: endpointLine.startsWith("http") ? endpointLine : `https://${endpointLine}` };
  client = new S3Client({ endpoint: s3.endpoint, region: "us-east-1", forcePathStyle: true, credentials: { accessKeyId: accessKeyId.trim(), secretAccessKey: secretAccessKey.trim() } });
  syncToken = token.trim();
}

let done = 0, failed = 0;
for (const entry of entries) {
  if (done >= limit) break;
  if (only && !entry.file.toLowerCase().includes(only.toLowerCase())) continue;
  const recordingId = `archive-${createHash("sha1").update(entry.file).digest("hex").slice(0, 16)}`;
  if (state.documents[recordingId] && !(republish && entry.file.toLowerCase().includes(republish.toLowerCase()))) continue;
  if (held.has(entry.file)) { console.log(`HOLD (listed in data/cotw-publish-hold.txt): ${entry.file}`); continue; }
  const description = descriptions.get(entry.file) ?? null;
  if (!description && !allowNoDescription) { console.log(`skip (no description yet): ${entry.file}`); continue; }
  try {
    const audioPath = join(audioDir, entry.file);
    const info = await stat(audioPath);
    const chunks = buildChunks(recordingId, entry.srt);
    if (!chunks.length) throw new Error("no timed sections parsed from the subtitle file");
    const recordedAt = `${entry.date}T12:00:00.000Z`;
    const now = new Date().toISOString();
    if (dryRun) {
      console.log(`DRY ${recordingId} ${entry.date} ${(info.size / 1e6).toFixed(0)}MB ${chunks.length} sections  ${entry.title.slice(0, 60)}`);
      done += 1; continue;
    }
    const sha256 = await sha256File(audioPath);
    const audioAsset = await uploadAudio({ recordingId, title: entry.title, date: entry.date, audioPath, size: info.size, sha256 });
    const durationSeconds = Math.round(chunks.at(-1).endSeconds ?? await mediaDuration(audioPath));
    const document = {
      recordingId, recordingUuid: randomUUID(), sourceFileUuid: randomUUID(), sourceFileSha256: sha256, sourceFileName: entry.file,
      title: entry.title, description, fullTextPath: "", chunks, markers: [], status: "completed",
      recordedAt, createdAt: now, updatedAt: now, audioAsset
    };
    const recording = { id: recordingId, title: entry.title, startedAt: recordedAt, durationSeconds, assets: [audioAsset] };
    await postJson(cloudSyncUrl, { recording, document, audioAsset, zoomAsset: null }, syncToken);
    state.documents[recordingId] = { title: entry.title, file: entry.file, date: entry.date, syncedAt: now, audioAsset };
    await saveState();
    console.log(`PUBLISHED ${recordingId} ${entry.date} ${entry.title.slice(0, 60)}`);
    done += 1;
  } catch (error) {
    failed += 1;
    console.error(`FAILED ${entry.file}: ${error instanceof Error ? error.message : error}`);
  }
}
console.log(`${dryRun ? "dry-run " : ""}done: ${done}, failed: ${failed}, remaining unpublished: ${entries.filter((e) => !state.documents[`archive-${createHash("sha1").update(e.file).digest("hex").slice(0, 16)}`]).length}`);

async function loadDescriptions(dir) {
  const map = new Map();
  const { readdir } = await import("node:fs/promises");
  for (const name of (await readdir(dir).catch(() => [])).filter((n) => n.endsWith(".json") && !n.startsWith("todo-"))) {
    const part = JSON.parse(await readFile(join(dir, name), "utf8"));
    for (const [file, text] of Object.entries(part)) if (typeof text === "string" && text.trim()) map.set(file, text.trim());
  }
  return map;
}

function buildChunks(recordingId, srt) {
  const cues = [];
  for (const block of srt.replace(/\r/g, "").split(/\n\n+/)) {
    const lines = block.trim().split("\n");
    const timing = lines.find((line) => line.includes("-->"));
    if (!timing) continue;
    const [start, end] = timing.split("-->").map((part) => toSeconds(part.trim()));
    const text = lines.slice(lines.indexOf(timing) + 1).join(" ").trim();
    if (text) cues.push({ start, end, text });
  }
  const chunks = [];
  let current;
  for (const cue of cues) {
    if (!current || cue.start - current.startSeconds >= CHUNK_SECONDS) {
      current = { id: `${recordingId}-chunk-${chunks.length}`, fileUuid: randomUUID(), index: chunks.length, startSeconds: cue.start, endSeconds: cue.end, audioFileName: "", status: "transcribed", text: "" };
      chunks.push(current);
    }
    current.text = `${current.text} ${cue.text}`.trim();
    current.endSeconds = cue.end;
  }
  return chunks;
}

function toSeconds(stamp) {
  const [h, m, rest] = stamp.split(":");
  return Number(h) * 3600 + Number(m) * 60 + Number(rest.replace(",", "."));
}

async function uploadAudio({ recordingId, title, date, audioPath, size, sha256 }) {
  const extension = extname(audioPath).slice(1).toLowerCase();
  const contentType = { mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "audio/mp4", wav: "audio/wav" }[extension] ?? "audio/mp4";
  const key = `audio/${date}/${recordingId}-${slug(title)}.${extension}`;
  const head = await client.send(new HeadObjectCommand({ Bucket: s3.bucket, Key: key })).catch((error) => {
    if (error?.name === "NotFound" || error?.$metadata?.httpStatusCode === 404) return undefined;
    throw error;
  });
  let verified = head && Number(head.ContentLength) === size && head.Metadata?.sha256 === sha256 ? head : undefined;
  if (!verified) {
    await new Upload({
      client, queueSize: 2, partSize: 10 * 1024 * 1024, leavePartsOnError: false,
      params: { Bucket: s3.bucket, Key: key, Body: createReadStream(audioPath), ContentLength: size, ContentType: contentType, Metadata: { sha256, recordingid: recordingId } }
    }).done();
    verified = await client.send(new HeadObjectCommand({ Bucket: s3.bucket, Key: key }));
    if (Number(verified.ContentLength) !== size || verified.Metadata?.sha256 !== sha256) throw new Error(`S3 verification failed for ${key}`);
  }
  return {
    kind: "audio", label: "Room audio", status: "available", fileName: basename(audioPath), mimeType: contentType, sizeBytes: size,
    archiveProvider: "s3", archiveBucket: s3.bucket, archiveKey: key, archiveEndpoint: s3.endpoint, archiveSha256: sha256, archiveEtag: verified.ETag?.replaceAll('"', "")
  };
}

async function postJson(url, body, token) {
  let lastError;
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(`sync failed (${response.status}): ${(await response.text()).slice(0, 300)}`);
      return response.json();
    } catch (error) {
      lastError = error;
      if (attempt < 5) await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
    }
  }
  throw lastError;
}

async function saveState() {
  await mkdir(join(root, "data"), { recursive: true });
  const tmp = `${statePath}.tmp-${process.pid}`;
  await writeFile(tmp, JSON.stringify(state, null, 2));
  await rename(tmp, statePath);
}

async function sha256File(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

function mediaDuration(path) {
  return new Promise((resolve) => {
    let out = "";
    const child = spawn("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", path], { stdio: ["ignore", "pipe", "ignore"] });
    child.stdout.on("data", (c) => { out += c; });
    child.on("close", () => resolve(Math.max(0, Math.round(Number(out.trim()) || 0))));
    child.on("error", () => resolve(0));
  });
}

function slug(value) {
  return String(value).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "teaching";
}

function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [header, ...rest] = rows;
  return rest.filter((r) => r.length > 1).map((r) => Object.fromEntries(header.map((name, i) => [name.trim(), r[i]])));
}
