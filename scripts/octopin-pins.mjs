// Lists the pins held by the Octopin key, and with APPLY=true deletes every pin
// that is not the current root. Read-only unless APPLY is set.
//
// The list does not use the spec field names, so the CID is read from whichever
// field carries it and matched on its tail, which survives a codec-prefix
// difference. The raw first row is printed for diagnosis.

const KEY = process.env.OCTOPIN_KEY
const KEEP = process.env.KEEP || ''
const APPLY = process.env.APPLY === 'true'
const PSA = 'https://api.octopin.app/psa'
const HEADERS = { Authorization: `Bearer ${KEY}`, 'User-Agent': 'merchandmemes-prune/1.0' }

const fail = (msg) => {
  console.error(msg)
  process.exit(1)
}

const cidOf = (p) => p.cid || p.hash || p.pinHash || p.ipfs_pin_hash || p.address || ''
const idOf = (p) => p.requestid || p.id || ''
const same = (a, b) => !!a && !!b && (a === b || (a.length > 20 && b.length > 20 && a.slice(-20) === b.slice(-20)))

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
  const keep = same(cid, KEEP)
  if (keep) keepId = idOf(pin)
  const role = keep ? 'KEEP' : (pin.name || '').startsWith('shell') ? 'bundle' : 'other'
  console.log(`${role.padEnd(6)} ${cid || '(no cid field)'}  ${pin.created || '?'}  ${pin.size ?? '?'}B  ${pin.name || '(unnamed)'}`)
}

if (!keepId) fail(`no pin matches the keep CID ${KEEP} — nothing deleted`)

if (!APPLY) {
  console.log('listing only — run again with apply=true to delete the non-keep pins')
  process.exit(0)
}

let removed = 0
for (const pin of pins) {
  if (idOf(pin) === keepId) continue
  const del = await fetch(`${PSA}/pins/${idOf(pin)}`, { method: 'DELETE', headers: HEADERS })
  console.log(`unpin ${cidOf(pin)} -> ${del.status}`)
  if (del.ok) removed++
}
console.log(`removed ${removed}, kept ${KEEP}`)
