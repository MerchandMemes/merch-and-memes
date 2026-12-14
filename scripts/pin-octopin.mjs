// Primary pin. Uploads the built bundle to Octopin as a single folder request
// and publishes the root CID as the step output. A failure here aborts the
// publish, because this is the copy ENS is about to point at.
//
// The DAG shape comes from the `paths` field, which must precede the file
// parts: a JSON array, one entry per file, same order. A single shared top
// folder is stripped by the API, so index.html lands at the CID root.
//
// The pin is renamed to `shell-<ts>` straight after verification. The stripped
// folder means the upload's own name is not `shell…`, and cleanup matches on
// that prefix — without the rename, old bundles are never pruned.
//
// Previous bundles are dropped only after the new one is verified, so a failed
// upload never leaves zero copies.

import { readdir, openAsBlob, stat } from 'node:fs/promises'
import { appendFileSync } from 'node:fs'
import path from 'node:path'

const KEY = process.env.OCTOPIN_KEY
const ROOT = 'out'
const FOLDER = 'shell'          // stripped by the API
const PREFIX = 'shell'
const UPLOAD = 'https://upload.octopin.app/api/upload'
const PSA = 'https://api.octopin.app/psa'
const UA = 'merchandmemes-builder/1.0'
const HEADERS = { Authorization: `Bearer ${KEY}`, 'User-Agent': UA }
const FILE_LIMIT = Number(process.env.OCTOPIN_FILE_LIMIT_MB || 500) * 1024 * 1024

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.txt': 'text/plain',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const fail = (msg) => {
  console.error(msg)
  process.exit(1)
}

async function walk(dir) {
  const out = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await walk(full)))
    else out.push(full)
  }
  return out
}

if (!KEY) fail('OCTOPIN_KEY is required')

// Give the new pin a name the cleanup can recognise. Same CID, so this is a
// rename, not a re-pin.
async function label(cid) {
  const res = await fetch(`${PSA}/pins?cid=${cid}&limit=10`, { headers: HEADERS })
  if (!res.ok) {
    console.warn(`label lookup -> ${res.status} — old bundles will not be pruned`)
    return
  }
  const hit = ((await res.json()).results ?? []).find((p) => p.cid === cid)
  if (!hit) {
    console.warn('no pin record for the new CID — old bundles will not be pruned')
    return
  }
  const put = await fetch(`${PSA}/pins/${hit.requestid}`, {
    method: 'POST',
    headers: { ...HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify({ cid, name: `${PREFIX}-${Date.now()}` }),
  })
  console.log(`label -> ${put.status}`)
  if (!put.ok) console.warn((await put.text()).slice(0, 200))
}

async function dropBundles(keep) {
  const res = await fetch(`${PSA}/pins?limit=1000`, { headers: HEADERS })
  if (!res.ok) {
    console.warn(`pin list -> ${res.status} — previous copies left in place`)
    return
  }
  const pins = (await res.json()).results ?? []
  const ours = pins.filter((p) => (p.name || '').startsWith(PREFIX))
  console.log(`${pins.length} pins held, ${ours.length} bundle(s)`)
  if (ours.length > 4) console.warn('more than four bundles pinned — check for strays')
  for (const pin of ours) {
    if (pin.cid === keep) continue
    const del = await fetch(`${PSA}/pins/${pin.requestid}`, { method: 'DELETE', headers: HEADERS })
    console.log(`unpin ${pin.cid} -> ${del.status}`)
  }
}

// One sorted list feeds both arrays, so paths and file parts cannot drift.
const files = (await walk(ROOT)).sort()
if (!files.length) fail(`${ROOT} is empty`)
const paths = files.map((f) => `${FOLDER}/${path.relative(ROOT, f).split(path.sep).join('/')}`)

let total = 0
for (const f of files) {
  const { size } = await stat(f)
  total += size
  if (size > FILE_LIMIT) fail(`${path.relative(ROOT, f)} is ${size} B, over the ${FILE_LIMIT} B per-file limit`)
}
console.log(`uploading ${files.length} files, ${total} bytes`)

const form = new FormData()
form.append('paths', JSON.stringify(paths)) // must precede the first file
for (let i = 0; i < files.length; i++) {
  const type = MIME[path.extname(files[i]).toLowerCase()] || 'application/octet-stream'
  form.append('file', await openAsBlob(files[i], { type }), paths[i])
}

let res
let text
for (let attempt = 1; attempt <= 4; attempt++) {
  res = await fetch(UPLOAD, { method: 'POST', headers: HEADERS, body: form })
  text = await res.text()
  console.log(`upload -> ${res.status}`)
  if (res.status !== 429 && res.status !== 503) break
  const wait = Number(res.headers.get('retry-after') || 15) * 1000
  console.log(`busy, retrying in ${wait / 1000}s`)
  await sleep(wait)
}

if (res.status === 402) {
  fail('402 — the upload would exceed the plan storage limit. Check what else is pinned on the account.')
}
if (!res.ok) fail(`upload failed: ${res.status} ${text.slice(0, 500)}`)

let data
try {
  data = JSON.parse(text).data
} catch {
  fail(`unparseable response: ${text.slice(0, 200)}`)
}
if (!data?.cid) fail('no CID in response')
if (!data.isDirectory) fail('response isDirectory:false — the folder was not built')

const { cid, urls } = data
console.log(`CID=${cid}`)

// The root must serve the site, not a directory listing.
let served = 0
for (let attempt = 1; attempt <= 10; attempt++) {
  try {
    const probe = await fetch(urls.path, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) })
    served = probe.status
    console.log(`root probe -> ${served}`)
    if (probe.ok) break
  } catch (err) {
    console.log(`root probe -> ${err.message}`)
  }
  await sleep(6000)
}
if (!served || served >= 400) fail(`root did not serve (${served || 'unreachable'})`)

if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `cid=${cid}\n`)

// Only now is the new copy safe. Label it, then drop the previous ones.
await label(cid)
await dropBundles(cid)

if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Octopin pin: ${cid} (${files.length} files, ${total} B)\n`)
}
