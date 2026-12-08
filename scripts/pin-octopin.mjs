// Uploads the built bundle to Octopin and reports the returned CID.
// Diagnostic for now: the raw response is logged so the accepted shape is
// visible. Best-effort, always exits 0.

import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

const KEY = process.env.OCTOPIN_KEY
const ROOT = 'out'
const UPLOAD = 'https://upload.octopin.app/api/upload'
const PSA = 'https://api.octopin.app/psa'
const UA = 'merchandmemes-backup/1.0'
const HEADERS = { Authorization: `Bearer ${KEY}`, 'User-Agent': UA }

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

if (!KEY) {
  console.warn('OCTOPIN_KEY not set — skipping')
  process.exit(0)
}

// Drop the previous Octopin copy so only one root is ever held.
const list = await fetch(`${PSA}/pins?limit=1000`, { headers: HEADERS })
if (list.ok) {
  const body = await list.json()
  for (const pin of body.results ?? []) {
    if (!(pin.name || '').startsWith('shell-')) continue
    const res = await fetch(`${PSA}/pins/${pin.requestid}`, { method: 'DELETE', headers: HEADERS })
    console.log(`unpin ${pin.cid} -> ${res.status}`)
  }
}

const files = await walk(ROOT)
console.log(`uploading ${files.length} files`)

const form = new FormData()
for (const file of files) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/')
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'
  form.append('file', new Blob([await readFile(file)], { type }), rel)
}

const res = await fetch(UPLOAD, { method: 'POST', headers: HEADERS, body: form })
const text = await res.text()
console.log(`upload -> ${res.status}`)
console.log(text.slice(0, 500))
process.exit(0)
