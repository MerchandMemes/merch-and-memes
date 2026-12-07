// Mirrors the current bundle and the media it references to a second Pinata
// account, so a lock or outage on the primary does not take the archive down.
// Best-effort: every failure path exits 0.

import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

const JWT = process.env.PINATA_JWT_BACKUP
const CID = process.env.CID
const ROOT = 'out'
const PREFIX = 'shell-root-'
const API = 'https://api.pinata.cloud'
const UA = 'merchandmemes-backup/1.0'
const HEADERS = { Authorization: `Bearer ${JWT}`, 'User-Agent': UA }

const CID_RE = /\b(baf[a-z0-9]{50,}|Qm[1-9A-HJ-NP-Za-km-z]{44})\b/g

async function walk(dir) {
  const out = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await walk(full)))
    else out.push(full)
  }
  return out
}

async function pinByHash(hash, name) {
  const res = await fetch(`${API}/pinning/pinByHash`, {
    method: 'POST',
    headers: { ...HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      hashToPin: hash,
      pinataMetadata: { name },
      pinataOptions: { cidVersion: 1 },
    }),
  })
  const text = await res.text()
  if (res.ok) return 'pinned'
  if (/already/i.test(text)) return 'already'
  console.log(`pin ${hash} -> ${res.status} ${text.slice(0, 120)}`)
  return 'failed'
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

// Media CIDs referenced by the built pages.
const media = new Set()
for (const file of await walk(ROOT)) {
  if (!file.endsWith('.html')) continue
  const html = await readFile(file, 'utf8')
  for (const match of html.match(CID_RE) ?? []) media.add(match)
}

let pinned = 0
for (const hash of media) {
  if ((await pinByHash(hash, `media-${hash.slice(0, 12)}`)) === 'pinned') pinned++
}
console.log(`media: ${media.size} referenced, ${pinned} newly pinned`)

const result = await pinByHash(CID, `${PREFIX}${Date.now()}`)
console.log(`root ${CID} -> ${result}`)
process.exit(0)
