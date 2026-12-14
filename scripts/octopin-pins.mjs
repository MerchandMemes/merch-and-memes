// Lists the pins held by the Octopin key, and with APPLY=true deletes every pin
// that is not the current root. Read-only unless APPLY is set.
//
// The dashboard list is unreliable, so this talks to the Pinning Service API
// directly. Only the bundle is ever supposed to live on this account; media is
// pinned on Pinata. Everything is printed before anything is removed.

const KEY = process.env.OCTOPIN_KEY
const KEEP = process.env.KEEP || ''
const APPLY = process.env.APPLY === 'true'
const PSA = 'https://api.octopin.app/psa'
const HEADERS = { Authorization: `Bearer ${KEY}`, 'User-Agent': 'merchandmemes-prune/1.0' }

const fail = (msg) => {
  console.error(msg)
  process.exit(1)
}

if (!KEY) fail('OCTOPIN_KEY is required')

const res = await fetch(`${PSA}/pins?limit=1000`, { headers: HEADERS })
if (!res.ok) fail(`pin list -> ${res.status} ${(await res.text()).slice(0, 300)}`)

const pins = (await res.json()).results ?? []
console.log(`${pins.length} pin(s) held`)
console.log(`keep: ${KEEP || '(none — listing only)'}`)

for (const pin of pins) {
  const role = pin.cid === KEEP ? 'KEEP' : (pin.name || '').startsWith('shell') ? 'bundle' : 'other'
  console.log(`${role.padEnd(6)} ${pin.cid}  ${pin.created || '?'}  ${pin.size ?? '?'}B  ${pin.name || '(unnamed)'}`)
}

if (!pins.some((p) => p.cid === KEEP)) fail(`the keep CID ${KEEP} is not in the list — nothing deleted`)

if (!APPLY) {
  console.log('listing only — run again with apply=true to delete the non-keep pins')
  process.exit(0)
}

let removed = 0
for (const pin of pins) {
  if (pin.cid === KEEP) continue
  const del = await fetch(`${PSA}/pins/${pin.requestid}`, { method: 'DELETE', headers: HEADERS })
  console.log(`unpin ${pin.cid} -> ${del.status}`)
  if (del.ok) removed++
}
console.log(`removed ${removed}, kept ${KEEP}`)
