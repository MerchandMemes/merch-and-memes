import { readdir, readFile } from 'node:fs/promises'
import { appendFileSync } from 'node:fs'
import path from 'node:path'

const JWT = process.env.PINATA_JWT
const PREVIOUS = process.env.PREVIOUS_CID || ''
const ROOT = 'out'
const FOLDER = 'shell'
const API = 'https://api.pinata.cloud'
const UA = 'merchandmemes-builder/1.0'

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
  '.map': 'application/json',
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

if (!JWT) {
  console.error('PINATA_JWT is required')
  process.exit(1)
}

// Free the old bundle first. The free tier counts files and two bundles do not
// fit alongside the media, so the previous root is removed before the new one
// is uploaded. If the upload then fails, the old root is gone until a re-run.
if (PREVIOUS) {
  const res = await fetch(`${API}/pinning/unpin/${PREVIOUS}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${JWT}`, 'User-Agent': UA },
  })
  const text = await res.text()
  console.log(`unpin ${PREVIOUS} -> ${res.status} ${text.slice(0, 200)}`)
  if (!res.ok) {
    console.error('unpin failed — the key needs the legacy unpin permission')
    process.exit(1)
  }
}

const files = await walk(ROOT)
console.log(`uploading ${files.length} files`)
if (files.length > 200) {
  console.warn(`warning: ${files.length} files — are the source maps still in out/?`)
}

// Pinata needs the metadata part first and every filename under one shared
// parent folder, otherwise it reports "more than one file or directory".
const form = new FormData()
form.append('pinataMetadata', JSON.stringify({ name: `shell-${Date.now()}` }))
form.append('pinataOptions', JSON.stringify({ cidVersion: 1 }))
for (const file of files) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/')
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'
  form.append('file', new Blob([await readFile(file)], { type }), `${FOLDER}/${rel}`)
}

const res = await fetch(`${API}/pinning/pinFileToIPFS`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${JWT}`, 'User-Agent': UA },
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
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `cid=${cid}\n`)

// The content is pinned at this point. The gateway probe below only decides
// whether to wait; a busy public gateway must not hold up the ENS write.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const urls = [
  `https://${cid}.ipfs.dweb.link/`,
  `https://${cid}.ipfs.w3s.link/`,
  `https://ipfs.io/ipfs/${cid}/`,
]

for (let attempt = 1; attempt <= 20; attempt++) {
  let settled = false
  for (const url of urls) {
    try {
      const check = await fetch(url, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(20000),
      })
      console.log(`${url} -> ${check.status}`)
      if (check.ok) {
        console.log('root is serving')
        process.exit(0)
      }
    } catch (err) {
      console.log(`${url} -> ${err.message}`)
    }
  }
  if (settled) break
  await sleep(20000)
}

console.warn('gateways still busy — continuing anyway, they will catch up')
process.exit(0)
