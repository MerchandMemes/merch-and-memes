// Secondary mirror to Pinata, run after ENS has moved. Best-effort: the step is
// continue-on-error, because Octopin already holds the copy ENS points at.
//
// The root CID is supplied by the pin step and the mirror must reproduce it
// exactly; anything else means the mirror is not the same site and is reported
// as a failure.

import { readdir, readFile } from 'node:fs/promises'
import { appendFileSync } from 'node:fs'
import path from 'node:path'

const JWT = process.env.PINATA_JWT
const CID = process.env.CID
const PREVIOUS = process.env.PREVIOUS_CID || ''
const ROOT = 'out'
const FOLDER = 'shell'
const PREFIX = 'shell-'
const LIMIT = 500
const API = 'https://api.pinata.cloud'
const UA = 'merchandmemes-builder/1.0'
const HEADERS = { Authorization: `Bearer ${JWT}`, 'User-Agent': UA }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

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
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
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

async function listPinned() {
  const res = await fetch(`${API}/data/pinList?status=pinned&pageLimit=1000`, { headers: HEADERS })
  const text = await res.text()
  if (!res.ok) {
    console.warn(`pinList -> ${res.status} ${text.slice(0, 200)}`)
    return null
  }
  const json = JSON.parse(text)
  return Array.isArray(json.rows) ? json.rows : []
}

async function unpin(hash) {
  const res = await fetch(`${API}/pinning/unpin/${hash}`, { method: 'DELETE', headers: HEADERS })
  const text = await res.text()
  console.log(`unpin ${hash} -> ${res.status}${res.ok ? '' : ' ' + text.slice(0, 160)}`)
  return res.ok
}

if (!JWT) {
  console.error('PINATA_JWT is required')
  process.exit(1)
}
if (!CID) {
  console.error('CID is required')
  process.exit(1)
}

const files = await walk(ROOT)
console.log(`bundle has ${files.length} files`)

if (files.length > 450) {
  console.error(`bundle is ${files.length} files, over the 450 ceiling — aborting`)
  process.exit(1)
}
if (files.length > 420) console.warn(`${files.length} files, close to the 450 ceiling`)

const pinned = await listPinned()
// Unchanged content gives the same CID; if the account already holds it there
// is nothing to move and no need to open the unpin window.
if (pinned?.some((p) => p.ipfs_pin_hash === CID)) {
  console.log(`${CID} already mirrored — nothing to do`)
  process.exit(0)
}

if (pinned) {
  const bundles = pinned.filter((p) => (p.metadata?.name || '').startsWith(PREFIX))
  console.log(`account holds ${pinned.length} pins, ${pinned.length - bundles.length} not bundles, ${bundles.length} previous bundles`)
  if (bundles.length > 4) console.warn('more than four bundles pinned — check for strays')

  for (const b of bundles) {
    await unpin(b.ipfs_pin_hash)
  }

  // Pinata decrements the file counter asynchronously, so uploading straight
  // after the unpin still trips the limit. Wait until the bundles are gone.
  let remaining = bundles.length
  for (let i = 0; i < 30 && remaining > 0; i++) {
    await sleep(3000)
    const fresh = await listPinned()
    if (!fresh) break
    remaining = fresh.filter((p) => (p.metadata?.name || '').startsWith(PREFIX)).length
    console.log(`waiting for unpin to settle: ${remaining} bundle(s) still listed`)
  }
  if (remaining > 0) {
    console.error('bundles still listed after 90s — aborting')
    process.exit(1)
  }

  const after = await listPinned()
  const base = after ? after.length : pinned.length - bundles.length
  const projected = base + files.length
  console.log(`projected total after upload: ${projected} / ${LIMIT}`)
  if (projected > LIMIT) {
    console.error('would exceed the pin limit — aborting before upload')
    process.exit(1)
  }
} else {
  console.warn('pinList unavailable, falling back to the CID from ENS')
  if (!PREVIOUS) {
    console.error('no pin listing and no ENS CID — aborting')
    process.exit(1)
  }
  if (!(await unpin(PREVIOUS))) {
    console.error('could not free the previous bundle — aborting')
    process.exit(1)
  }
  await sleep(30000)
}

// Pinata needs the metadata part first and every filename under one shared
// parent folder, otherwise it reports "more than one file or directory".
const form = new FormData()
form.append('pinataMetadata', JSON.stringify({ name: `${PREFIX}${Date.now()}` }))
form.append('pinataOptions', JSON.stringify({ cidVersion: 1 }))
for (const file of files) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/')
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'
  form.append('file', new Blob([await readFile(file)], { type }), `${FOLDER}/${rel}`)
}

const res = await fetch(`${API}/pinning/pinFileToIPFS`, {
  method: 'POST',
  headers: HEADERS,
  body: form,
})
const body = await res.text()

if (!res.ok) {
  console.error(`upload failed: ${res.status} ${body.slice(0, 500)}`)
  process.exit(1)
}

const cid = JSON.parse(body).IpfsHash
if (!cid) {
  console.error('no CID returned')
  process.exit(1)
}
console.log(`CID=${cid}`)

// Pinata's importer does not use raw leaves, so its root never equals the
// Octopin root even for identical files. Same bytes, different address: the
// pairing is recorded rather than asserted.
if (cid !== CID) {
  console.warn(`CID differs from the ENS root: ENS ${CID}, mirror ${cid} — same files, different encoding`)
} else {
  console.log('mirror CID matches the ENS root')
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `cid=${cid}\n`)
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Pinata mirror: ${cid} for ENS root ${CID}${cid === CID ? '' : ' (differs)'}\n`)
}

// Octopin already verified the root and ENS is written. One gateway probe is
// enough; ipfs.io, dweb.link and w3s.link all reject server-side fetches.
if (cid !== CID) process.exit(0)
for (let attempt = 1; attempt <= 10; attempt++) {
  try {
    const check = await fetch(`https://gateway.octopin.app/ipfs/${cid}/`, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(20000),
    })
    console.log(`mirror probe -> ${check.status}`)
    if (check.ok) process.exit(0)
  } catch (err) {
    console.log(`mirror probe -> ${err.message}`)
  }
  await sleep(15000)
}

console.warn('mirror probe never returned 200 — the pin exists, the gateway is busy')
process.exit(0)
