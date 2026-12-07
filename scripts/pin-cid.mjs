// Pins a bare CID to Pinata so it is announced to the public IPFS network,
// then waits until the network reports a provider for it or a gateway serves
// it. Exits non-zero if the CID never becomes announced.
//
// Note: pinByHash needs the content to be retrievable somewhere already. If
// nobody is providing the CID, Pinata cannot fetch it and the request fails.

const CID = process.env.CID
const JWT = process.env.PINATA_JWT

const API = 'https://api.pinata.cloud'
const ROUTING = 'https://delegated-ipfs.dev/routing/v1/providers'
const UA = 'merchandmemes-recovery/1.0'
const GATEWAYS = [
  (cid) => `https://${cid}.ipfs.dweb.link/`,
  (cid) => `https://${cid}.ipfs.w3s.link/`,
  (cid) => `https://ipfs.io/ipfs/${cid}/`,
]

if (!CID) {
  console.error('CID is required')
  process.exit(1)
}
if (!JWT) {
  console.error('PINATA_JWT is required')
  process.exit(1)
}

console.log(`pinning ${CID}`)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function createPin() {
  const res = await fetch(`${API}/pinning/pinByHash`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${JWT}`,
      'Content-Type': 'application/json',
      'User-Agent': UA,
    },
    body: JSON.stringify({
      hashToPin: CID,
      pinataMetadata: { name: `shell-root-${Date.now()}` },
      pinataOptions: { cidVersion: 1 },
    }),
  })
  const body = await res.text()

  // A CID that is already pinned is a pass, not a failure. This happens on a
  // re-run of the same build.
  if (!res.ok) {
    if (/already/i.test(body)) {
      console.log(`already pinned: ${body.slice(0, 200)}`)
      return
    }
    throw new Error(`Pin request failed: ${res.status} ${body.slice(0, 300)}`)
  }
  console.log(`pin accepted: ${body.slice(0, 200)}`)
}

// The delegated routing endpoint is what a gateway asks when it needs to find
// peers for a CID. A bitswap provider record means the content is announced.
async function hasProviders() {
  try {
    const res = await fetch(`${ROUTING}/${CID}`, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) {
      console.log(`routing lookup -> ${res.status}`)
      return false
    }
    const body = await res.json()
    const providers = (body?.Providers ?? []).filter((p) => p?.ID)
    console.log(`routing lookup -> ${providers.length} provider(s)`)
    return providers.length > 0
  } catch (err) {
    console.log(`routing lookup -> ${err.message}`)
    return false
  }
}

async function anyGatewayServes() {
  for (const build of GATEWAYS) {
    const url = build(CID)
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(15000),
      })
      console.log(`${url} -> ${res.status}`)
      if (res.ok) return true
    } catch (err) {
      console.log(`${url} -> ${err.message}`)
    }
  }
  return false
}

async function reachable() {
  return (await hasProviders()) || (await anyGatewayServes())
}

await createPin()

for (let round = 0; round < 20; round++) {
  if (await reachable()) {
    console.log(`CID ${CID} is pinned and reachable`)
    process.exit(0)
  }
  await sleep(10000)
}

throw new Error('CID was pinned but never became announced or reachable')
