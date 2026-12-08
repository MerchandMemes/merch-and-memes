// Pins the published root CID to Octopin so the archive has a second home that
// is an exact copy — same CID, same media, fetched from the network.
// Best-effort: every failure path exits 0 so a mirror can never block a publish.

const KEY = process.env.OCTOPIN_KEY
const CID = process.env.CID
const API = 'https://api.octopin.app/psa'
const PREFIX = 'mirror-'
const UA = 'merchandmemes-backup/1.0'
const HEADERS = { Authorization: `Bearer ${KEY}`, 'User-Agent': UA }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

if (!KEY) {
  console.warn('OCTOPIN_KEY not set — skipping mirror')
  process.exit(0)
}
if (!CID) {
  console.warn('no CID — skipping mirror')
  process.exit(0)
}

// One root only: drop the previous mirror pin before adding this one.
const listRes = await fetch(`${API}/pins?limit=1000`, { headers: HEADERS })
if (listRes.ok) {
  const body = await listRes.json()
  for (const pin of body.results ?? []) {
    if (!(pin.name || '').startsWith(PREFIX)) continue
    const res = await fetch(`${API}/pins/${pin.requestid}`, {
      method: 'DELETE',
      headers: HEADERS,
    })
    console.log(`unpin ${pin.cid} -> ${res.status}`)
  }
} else {
  console.warn(`pin list -> ${listRes.status}`)
}

const res = await fetch(`${API}/pins`, {
  method: 'POST',
  headers: { ...HEADERS, 'Content-Type': 'application/json' },
  body: JSON.stringify({ cid: CID, name: `${PREFIX}${Date.now()}` }),
})
const text = await res.text()

if (!res.ok) {
  console.log(`pin request -> ${res.status} ${text.slice(0, 200)}`)
  process.exit(0)
}

const requestid = JSON.parse(text).requestid
console.log(`mirror queued: ${requestid}`)

// Octopin fetches the DAG from the network. A 393-file bundle takes minutes;
// give it twelve before giving up.
for (let i = 0; i < 24; i++) {
  await sleep(30000)
  const check = await fetch(`${API}/pins/${requestid}`, { headers: HEADERS })
  if (!check.ok) {
    console.log(`status -> ${check.status}`)
    continue
  }
  const body = await check.json()
  console.log(`status -> ${body.status} (${(i + 1) * 30}s)`)
  if (body.status === 'pinned') {
    console.log(`mirrored ${CID} on Octopin`)
    process.exit(0)
  }
  if (body.status === 'failed') {
    console.log(`mirror failed for ${CID}`)
    process.exit(0)
  }
}

console.log('mirror still pending after 12 minutes — leaving it queued')
process.exit(0)
