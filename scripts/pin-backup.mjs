// Mirrors the current bundle and the media it references to a second Pinata
// account, so a lock or outage on the primary does not take the archive down.
// pinByHash is paid-only, so everything is uploaded as bytes and the returned
// CIDs are compared with the originals. Best-effort: exits 0 regardless.

import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

const JWT = process.env.PINATA_JWT_BACKUP
const CID = process.env.CID
const ROOT = 'out'
const FOLDER = 'shell'
const PREFIX = 'shell-root-'
const API = 'https://api.pinata.cloud'
const UA = 'merchandmemes-backup/1.0'
const HEADERS = { Authorization: `Bearer ${JWT}`, 'User-Agent': UA }

const CID_RE = /\b(baf[a-z0-9]{50,}|Qm[1-9A-HJ-NP-Za-km-z]{44})\b/g
const SOURCES = [
  (cid) => `https://gateway.pinata.cloud/ipfs/${cid}`,
  (cid) => `https://${cid}.ipfs.dweb.link/`,
  (cid) => `https://ipfs.io/ipfs/${cid}`,
]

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
  '.gif': 'image/gif',
  '.webp': 'image/webp',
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

async function uploadForm(form) {
  const res = await fetch(`${API}/pinning/pinFileToIPFS`, {
    method: 'POST',
    headers: HEADERS,
    body: form,
  })
  const text = await res.text()
  if (!res.ok) {
    console.log(`upload -> ${res.status} ${text.slice(0, 160)}`)
    return null
  }
  return JSON.parse(text).IpfsHash ?? null
}

async function fetchBytes(hash) {
  for (const build of SOURCES) {
    try {
      const res = await fetch(build(hash), {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(20000),
      })
      if (res.ok) return Buffer.from(await res.arrayBuffer())
    } catch {}
  }
  return null
}

if (!JWT) {
  console.warn('PINATA_JWT_BACKUP not set — skipping mirror')
  process.exit(0)
}
if (!CID) {
  console.warn('no CID — skipping mirror')
  process.exit(0)
}

// Drop the previous mirror bundle. Media stays; it is the archive.
const list = await fetch(`${API}/data/pinList?status=pinned&pageLimit=1000`, { headers: HEADERS })
if (list.ok) {
  const rows = (await list.json()).rows ?? []
  for (const row of rows) {
    if (!(row.metadata?.name || '').startsWith(PREFIX)) continue
    const res = await fetch(`${API}/pinning/unpin/${row.ipfs_pin_hash}`, {
      method: 'DELETE',
      headers: HEADERS,
    })
    console.log(`unpin ${row.ipfs_pin_hash} -> ${res.status}`)
  }
}

// Media referenced by the built pages, carried across so the mirror is whole.
const media = new Set()
for (const file of await walk(ROOT)) {
  if (!file.endsWith('.html')) continue
  const html = await readFile(file, 'utf8')
  for (const match of html.match(CID_RE) ?? []) media.add(match)
}

let same = 0
let differ = 0
for (const hash of media) {
  const bytes = await fetchBytes(hash)
  if (!bytes) {
    console.log(`media ${hash} -> unreachable`)
    continue
  }
  const form = new FormData()
  form.append('pinataMetadata', JSON.stringify({ name: `media-${hash.slice(0, 12)}` }))
  form.append('pinataOptions', JSON.stringify({ cidVersion: 1 }))
  form.append('file', new Blob([bytes]), 'media')
  const got = await uploadForm(form)
  if (!got) continue
  if (got === hash) same++
  else {
    differ++
    console.log(`media ${hash} -> MISMATCH ${got}`)
  }
}
console.log(`media: ${media.size} referenced, ${same} preserved, ${differ} differ`)

// The bundle itself, in the same folder shape as the primary.
const files = await walk(ROOT)
const form = new FormData()
form.append('pinataMetadata', JSON.stringify({ name: `${PREFIX}${Date.now()}` }))
form.append('pinataOptions', JSON.stringify({ cidVersion: 1 }))
for (const file of files) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/')
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'
  form.append('file', new Blob([await readFile(file)], { type }), `${FOLDER}/${rel}`)
}
const root = await uploadForm(form)
if (root === CID) console.log(`root ${CID} mirrored, CID preserved`)
else console.log(`root ${CID} mirrored as ${root}`)
process.exit(0)
