import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import sharp from 'sharp'
import { revalidatePath } from 'next/cache'

// Env vars needed (in .env.local and Vercel):
//   PINATA_JWT
//
// Media is pinned to Pinata on approval. Filebase is no longer in this path.

// Uploads bytes to Pinata and returns the CID it assigns.
// Throws on failure so an approval aborts rather than publishing without media.
async function pinToPinata(data: Buffer, name: string, contentType: string): Promise<string> {
  const jwt = process.env.PINATA_JWT
  if (!jwt) throw new Error('PINATA_JWT is not set')

  const form = new FormData()
  form.append('file', new Blob([new Uint8Array(data)], { type: contentType }), name)
  form.append('pinataMetadata', JSON.stringify({ name: `merchmemes-${name}` }))

  const res = await fetch('https://api.pinata.cloud/pinning/pinFileToIPFS', {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}` },
    body: form,
  })
  const body = await res.text()
  if (!res.ok) throw new Error(`Pinata upload failed: ${res.status} ${body}`)

  const parsed = JSON.parse(body)
  if (!parsed?.IpfsHash) throw new Error('Pinata returned no CID')
  return parsed.IpfsHash
}

export async function POST(request: NextRequest) {
  try {
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    )

    const { submissionId, artefactId, action, note } = await request.json()

    if (!submissionId || !artefactId || !action) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    // All image records for this artefact (one row per uploaded image)
    const { data: mediaAssets } = await supabase
      .from('media_assets')
      .select('id, staging_path, ipfs_cid')
      .eq('artefact_id', artefactId)

    if (action === 'approve') {
      for (const asset of mediaAssets || []) {
        // Skip images already pinned on an earlier attempt, or without a staged file
        if (asset.ipfs_cid || !asset.staging_path) continue

        const { data: fileData } = await supabase.storage
          .from('staging')
          .download(asset.staging_path)

        if (!fileData) {
          return NextResponse.json(
            { error: 'A staged image file is missing. Approval aborted; submission remains pending.' },
            { status: 500 }
          )
        }

        // The staging path doubles as the object name, so the original stays locatable
        const key = asset.staging_path
        const buffer = Buffer.from(await fileData.arrayBuffer())

        try {
          const cid = await pinToPinata(buffer, key, fileData.type || 'application/octet-stream')

          console.log('IPFS CID:', cid, 'for media asset:', asset.id)

          // Store the raw CID on this specific image row
          const { error: updateError } = await supabase
            .from('media_assets')
            .update({ ipfs_cid: cid })
            .eq('id', asset.id)

          if (updateError) {
            throw updateError
          }

          // Grid thumbnail, best-effort. A failure here must not block the
          // approval: the artefact page uses the original, and grids fall back
          // to it whenever thumb_cid is null.
          try {
            const thumb = await sharp(buffer)
              .resize(400, 400, { fit: 'inside', withoutEnlargement: true })
              .webp({ quality: 72 })
              .toBuffer()

            const thumbCid = await pinToPinata(thumb, `${key}.thumb.webp`, 'image/webp')

            await supabase
              .from('media_assets')
              .update({ thumb_cid: thumbCid })
              .eq('id', asset.id)
          } catch (thumbError) {
            console.error('Thumbnail generation failed:', thumbError)
          }

          // Remove from staging only once the upload and CID are confirmed
          await supabase.storage.from('staging').remove([asset.staging_path])
        } catch (mediaError) {
          // Abort the approval rather than publish with a broken or missing image.
          // Images already pinned keep their CID and are skipped on retry.
          console.error('Media upload failed:', mediaError)
          return NextResponse.json(
            { error: 'Media upload failed. Approval aborted; submission remains pending.' },
            { status: 502 }
          )
        }
      }

      // Publish the artefact
      await supabase
        .from('artefacts')
        .update({ published_at: new Date().toISOString() })
        .eq('id', artefactId)

      // Update submission status
      await supabase
        .from('submissions')
        .update({
          status: 'approved',
          reviewed_at: new Date().toISOString(),
          moderator_note: note || null,
        })
        .eq('id', submissionId)

      // Log action
      await supabase.from('audit_log').insert({
        action: 'submission_approved',
        entity_type: 'submission',
        entity_id: submissionId,
        note: note || 'Approved',
      })

      // Rebuild the public shell and repoint ENS. A failure here must not
      // undo the approval, so it is swallowed.
      try {
        const res = await fetch('https://api.github.com/repos/MerchandMemes/merch-and-memes/dispatches', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.GITHUB_DISPATCH_TOKEN}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ event_type: 'publish' }),
        })
        if (!res.ok) console.error('Publish dispatch failed:', res.status, await res.text())
      } catch (dispatchError) {
        console.error('Publish dispatch failed:', dispatchError)
      }

    } else if (action === 'reject') {
      // Collect every staged file belonging to this submission
      const stagingPaths = new Set<string>()
      for (const asset of mediaAssets || []) {
        if (asset.staging_path) stagingPaths.add(asset.staging_path)
      }

      const { data: submission } = await supabase
        .from('submissions')
        .select('staging_path')
        .eq('id', submissionId)
        .single()

      if (submission?.staging_path) stagingPaths.add(submission.staging_path)

      // Delete from staging bucket
      if (stagingPaths.size > 0) {
        await supabase.storage
          .from('staging')
          .remove(Array.from(stagingPaths))
      }

      // Update submission status
      await supabase
        .from('submissions')
        .update({
          status: 'rejected',
          reviewed_at: new Date().toISOString(),
          moderator_note: note,
        })
        .eq('id', submissionId)

      // Log action
      await supabase.from('audit_log').insert({
        action: 'submission_rejected',
        entity_type: 'submission',
        entity_id: submissionId,
        note: note,
      })
    }

    revalidatePath('/admin/moderation')
    return NextResponse.json({ success: true })

  } catch (error) {
    console.error('Moderation error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
