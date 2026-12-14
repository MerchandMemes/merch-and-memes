// Lists the pins held by the Octopin key, and with APPLY=true deletes every pin
// that is not the current root. Read-only unless APPLY is set.
//
// Pin records nest the hash and name under `pin`, so both are read from there.
// The raw first row is printed so the shape stays visible.

const KEY = process.env.OCTOPIN_KEY
const KEEP = process.env.KEEP || ''
const APPLY = process.env.APPLY === 'true'
const PSA = 'https://api.octopin.app/psa'
const HEADERS = { Authorization: `Bearer ${KEY}`, 'User-Agent': 'merchandmemes-prune/1.0' }

const fail = (msg) => {
  console.error(msg)
  process.exit(1)
}

const cidOf = (p) => p.pin?.cid || p.cid || ''
const nameOf = (p) => p.pin?.name || p.name || ''

if (!KEY) fail('OCTOPIN_KEY is required')

const res = await fetch(`${PSA}/pins?limit=1000`, { headers: HEADERS })
if (!res.ok) fail(`pin list -> ${res.status} ${(await res.text()).slice(0, 300)}`)

const pins = (await res.json()).results ?? []
console.log(`${pins.length} pin(s) held`)
if (pins[0]) console.log(`first row shape: ${JSON.stringify(pins[0])}`)
console.log(`keep: ${KEEP || '(none — listing only)'}`)

let keepId = ''
for (const pin of pins) {
  const cid = cidOf(pin)
  const keep = !!cid && cid === KEEP
  if (keep) keepId = pin.requestid
  const role = keep ? 'KEEP' : nameOf(pin).startsWith('shell') ? 'bundle' : 'other'
  console.log(`${role.padEnd(6)} ${cid || '(no cid field)'}  ${pin.created || '?'}  ${nameOf(pin) || '(unnamed)'}`)
}

if (!keepId) fail(`no pin matches the keep CID ${KEEP} — nothing deleted`)

if (!APPLY) {
  console.log('listing only — run again with apply=true to delete the non-keep pins')
  process.exit(0)
}

let removed = 0
for (const pin of pins) {
  if (pin.requestid === keepId) continue
  const del = await fetch(`${PSA}/pins/${pin.requestid}`, { method: 'DELETE', headers: HEADERS })
  console.log(`unpin ${cidOf(pin)} -> ${del.status}`)
  if (del.ok) removed++
}
console.log(`removed ${removed}, kept ${KEEP}`)
