Recovery procedure
How to preserve or rebuild this archive without the project's cooperation.
Diagram: docs/infrastructure.svg

Two different jobs. Preserving what already exists needs nothing private and
takes minutes. Rebuilding it from source needs database access. Do the first
one first; it is the one that matters.

1. Preserve the published bundle
Get the CID
Route A — no terminal. Open the name in the ENS Explorer:

Go to https://explorer.ens.domains/
Search merchandmemes.eth
Open the Records tab
Find the row labelled Contenthash — it reads ipfs://bafy...
Copy everything after ipfs://
That string is the CID. It is also the address of the archive, so it is the one
thing you must not mistype.

Route B — terminal. The same value, without decoding anything by hand:

bash
git clone https://github.com/MerchandMemes/merch-and-memes
cd merch-and-memes
npm ci
node scripts/read-contenthash.mjs merchandmemes.eth
It prints the CID and three ready-made gateway URLs.
The script assumes the dag-pb codec (0x70), which is what a directory root
uses. A CID printed with a `bafyrei` prefix instead of `bafybei` will not
resolve.

Download it
Route A. Open https://dweb.link/ipfs/<CID>/ with the CID substituted. To
take a copy rather than browse it, from a terminal:

bash
CID=<paste CID here>
wget --recursive --no-parent --no-host-directories "https://dweb.link/ipfs/$CID/"
--no-parent keeps the download inside the bundle; --no-host-directories drops
the dweb.link/ipfs/<CID> wrapper so the files land in the current directory.

Route B. With a local IPFS node, which also proves you now hold every object:

bash
ipfs get $CID --output archive
ipfs refs -r $CID | wc -l      # how many objects you have
ipfs add -r --pin archive       # re-pin under your own root
Every artefact image CID is also visible in the downloaded HTML, so the whole
archive is recoverable from the bundle alone — no database, no credentials.

Keep it
The pipeline pins to Octopin, which is what ENS points at. To pin a copy by
hand against the same account, upload the folder (see docs/upload-api on
octopin.app) — a bare re-pin by CID needs a paid plan. `scripts/pin-cid.mjs`
still works for Pinata, which the pipeline keeps as a secondary mirror.

A local node kept online also works — `ipfs pin add` it, then
`ipfs routing provide $CID` so the network can find you. Filebase is no longer
required; its endpoint was `POST https://api.filebase.io/v1/ipfs/pins` if the
account is ever revived.

Note the limits: the plan allows 50,000 files, 500 MB per file and 25 GB
storage; the bundle is about 390 files. Previous bundles are unpinned after
each upload, so two sit side by side during a run without trouble. If the
account ever drops to the free tier the floor is 500 files and 25 MB per file,
and HTML then serves as a download for 14 days. A manual pin outside the
pipeline eats the headroom.

2. Rebuild from source
Needs the repository and a database connection.

bash
git clone https://github.com/MerchandMemes/merch-and-memes
cd merch-and-memes
npm ci
Environment for the build:

NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...     # only if building the artefact pages
NEXT_PUBLIC_API_BASE=https://merch-and-memes.vercel.app
NEXT_PUBLIC_SITE_URL=https://merchandmemes.eth.limo
STATIC_EXPORT=1
The two public values are recoverable from the bundle: search the JavaScript for
supabase.co. The service-role key is not public and must come from whoever
holds the project.

If you only have the anon key, edit these three files to use
NEXT_PUBLIC_SUPABASE_ANON_KEY instead of SUPABASE_SERVICE_ROLE_KEY and the
build will run against the RLS-scoped reads:

app/artefact/[id]/page.tsx
app/page.tsx
app/browse/page.tsx
Then:

bash
npm run build:ipfs
Output lands in out/. Pin it, and point the name at your CID.

3. Repoint the name
Only the owner wallet, or an address the resolver has approved, can do this.
scripts/set-contenthash.mjs does it:

bash
CID=bafy... ENS_NAME=merchandmemes.eth ENS_RPC_URL=... \
ENS_UPDATER_PRIVATE_KEY=... node scripts/set-contenthash.mjs
Without the owner's key the ENS name cannot be moved — but the content remains
reachable at any gateway by CID, and can be served under a domain you control.

4. Gateway fallback
eth.limo is a convenience gateway, not the archive. If it fails, the same CID
works at:

https://gateway.octopin.app/ipfs/<CID>/
https://dweb.link/ipfs/<CID>/        (browser only since 2026-09-21)
https://ipfs.io/ipfs/<CID>/          (browser only since 2026-09-21)
Brave, Opera and Freedom resolve .eth natively without any gateway.

What cannot be recovered
The database. Submissions, comments, reactions, corrections and the moderation
log live in Supabase and are not in the bundle. The pages render the data they
were built with, so the archive survives — but new contributions do not.

5. Things that expire

Each of these fails quietly. Check them quarterly; none of them announce
themselves when they lapse.

GITHUB_DISPATCH_TOKEN — Vercel, Production only. Fine-grained token, Contents
read and write, scoped to this repository alone. Expires 2027-12-02. The value
is shown once at creation and cannot be read back afterwards; if it is lost,
generate a new one and update Vercel in the same sitting.

When it lapses, approval still works and the artefact still appears on the
Vercel domain, which is what makes it easy to miss. Nothing rebuilds, the ENS
record stops tracking the archive, and the canonical site silently freezes.
Tell-tale: no new run in Actions after an approval. Check the Vercel log for
"Publish dispatch failed" and its status code.

CI wallet 0xee9876160e52f571dA56E26162Ae05a6c72DE95D — needs ETH for the repoint
transaction. Top up when it falls below 0.005 ETH.

OCTOPIN_KEY — GitHub secret, used by the primary pin step. Create it in
Settings → api keys; it is shown once and starts with opk_. Ten keys per
account. A pin step failing with 401 means the key was revoked or mistyped;
402 means the plan storage limit was hit, not a network fault. Revoke and
replace if it leaks. Record its creation date here.

PINATA_JWT — PINATA_JWT — GitHub secret, used by the secondary mirror and by recovery. The key needs
the legacy pinFileToIPFS, pinByHash and unpin permissions; nothing else. Record
its expiry date here when it is created. A pin step failing with 403 or 400
means a lapsed or re-scoped key, not a network fault — check the log line for
`CURRENT_USER_HAS_NOT_PINNED_CID` or `unpin failed`.
