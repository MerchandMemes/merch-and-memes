'use client'

import { useState } from 'react'
import Link from 'next/link'
import * as Sentry from '@sentry/nextjs'
import { apiUrl } from '@/lib/lib/api'

const CATEGORIES = [
  { name: 'Hoodies & Sweatshirts', slug: 'hoodies-sweatshirts', licence: 'CC0' },
  { name: 'T-Shirts', slug: 't-shirts', licence: 'CC0' },
  { name: 'Caps & Hats', slug: 'caps-hats', licence: 'CC0' },
  { name: 'Stickers', slug: 'stickers', licence: 'CC0' },
  { name: 'Badges & Pins', slug: 'badges-pins', licence: 'CC0' },
  { name: 'Posters & Flyers', slug: 'posters-flyers', licence: 'CC0' },
  { name: 'Hardware', slug: 'hardware', licence: 'CC0' },
  { name: 'Bottles', slug: 'bottles', licence: 'CC0' },
  { name: 'Mugs', slug: 'mugs', licence: 'CC0' },
  { name: 'Keyrings', slug: 'keyrings', licence: 'CC0' },
  { name: 'Bags', slug: 'bags', licence: 'CC0' },
  { name: 'Other Merchandise', slug: 'other-merchandise', licence: 'CC0' },
  { name: 'Memes', slug: 'memes', licence: 'CC BY 4.0' },
  { name: 'Photography', slug: 'photography', licence: 'CC BY 4.0' },
  { name: 'Artwork & Illustrations', slug: 'artwork-illustrations', licence: 'CC BY 4.0' },
  { name: 'Publications', slug: 'publications', licence: 'CC BY 4.0' },
  { name: 'Screenshots', slug: 'screenshots', licence: 'CC BY 4.0' },
  { name: 'POAPs', slug: 'poaps', licence: 'CC BY 4.0' },
]

const inputStyle = {
  width: '100%',
  background: '#1A1A1A',
  border: '1px solid #2A2A2A',
  borderRadius: '10px',
  padding: '12px 16px',
  fontSize: '0.95rem',
  color: '#F5F5F5',
  outline: 'none',
  boxSizing: 'border-box' as const,
}

const labelStyle = {
  display: 'block',
  fontSize: '0.85rem',
  fontWeight: 600,
  color: '#888',
  marginBottom: '6px',
}

const submitResponsiveStyle = `
  @media (max-width: 420px) {
    .submit-category-grid { grid-template-columns: 1fr !important; }
  }
`

export default function SubmitPage() {
  const [step, setStep] = useState(1)

  const goToStep = (n: number) => {
    setStep(n)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
  const [selectedCategory, setSelectedCategory] = useState('')
  const [title, setTitle] = useState('')
    const [story, setStory] = useState('')
  const [year, setYear] = useState('')
  const [source, setSource] = useState('')
  const [creditAs, setCreditAs] = useState('')
  const [notificationEmail, setNotificationEmail] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')
  const [reference, setReference] = useState('')

  const selectedCat = CATEGORIES.find(c => c.slug === selectedCategory)
  const isMeme = ['memes', 'photography', 'artwork-illustrations', 'screenshots'].includes(selectedCategory)

      const resetForm = () => {
    setSubmitted(false); setStep(1); setSelectedCategory(''); setTitle('')
    setStory(''); setYear(''); setSource(''); setCreditAs('')
    setFiles([]); setNotificationEmail(''); setReference('')
  }

    const compressImage = (input: File): Promise<File> => {
    return new Promise((resolve) => {
      if (input.type === 'application/pdf') { resolve(input); return }
      const img = new window.Image()
      const objectUrl = URL.createObjectURL(input)
      img.onload = () => {
        const maxDimension = 1920
        let { width, height } = img
        if (width > maxDimension || height > maxDimension) {
          if (width > height) { height = Math.round((height * maxDimension) / width); width = maxDimension }
          else { width = Math.round((width * maxDimension) / height); height = maxDimension }
        }
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) { URL.revokeObjectURL(objectUrl); resolve(input); return }
        ctx.drawImage(img, 0, 0, width, height)
        canvas.toBlob((blob) => {
          URL.revokeObjectURL(objectUrl)
          if (!blob) { resolve(input); return }
          resolve(new File([blob], input.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' }))
        }, 'image/jpeg', 0.82)
      }
      img.onerror = () => { URL.revokeObjectURL(objectUrl); resolve(input) }
      img.src = objectUrl
    })
  }

  const isHeic = (f: File) => /image\/hei[cf]/i.test(f.type) || /\.(heic|heif)$/i.test(f.name)

  const toUploadable = async (input: File): Promise<File> => {
    if (!isHeic(input)) return input
    try {
      const heic2any = (await import('heic2any')).default
      const out = await heic2any({ blob: input, toType: 'image/jpeg', quality: 0.9 })
      const blob = Array.isArray(out) ? out[0] : out
      return new File([blob], input.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' })
    } catch {
      return input
    }
  }
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
            if (files.length === 0) { setError('Please select at least one image to upload.'); return }
    setSubmitting(true); setError('')
    try {
      const uploadFiles = await Promise.all(files.map(compressImage))
      const formData = new FormData()
      uploadFiles.forEach((f) => formData.append('files', f))
            formData.append('title', title)
      formData.append('story', story)
      formData.append('category', selectedCategory)
      formData.append('year', year)
      formData.append('source', source)
      formData.append('creditAs', creditAs)
      formData.append('notificationEmail', notificationEmail)
      const res = await fetch(apiUrl('/api/submit'), { method: 'POST', body: formData })
      if (!res.ok) { const data = await res.json(); throw new Error(data.error || 'Submission failed') }
      const body = await res.json()
      setReference(body.code || '')
      setSubmitted(true)
    } catch (err) {
      Sentry.captureException(err, { extra: { fileCount: files.length, category: selectedCategory } })
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setSubmitting(false)
    }
  }

  if (submitted) {
    return (
      <main style={{ background: '#0D0D0D', minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#F5F5F5' }}>
        <div style={{ textAlign: 'center', maxWidth: '480px', padding: '0 24px' }}>
          <div style={{ fontSize: '4rem', marginBottom: '24px' }}>🎉</div>
          <h1 style={{ fontSize: '2rem', fontWeight: 700, fontFamily: 'Space Grotesk, sans-serif', marginBottom: '16px', color: 'white' }}>
            Submission received
          </h1>
          <p style={{ color: '#999', marginBottom: '16px', lineHeight: 1.7 }}>
            Your artefact is now in the moderation queue and will be reviewed before publication.
          </p>
          {reference && (
            <div style={{ background: '#1A1A1A', border: '1px solid #627EEA', borderRadius: '12px', padding: '16px', marginBottom: '16px', textAlign: 'left' }}>
              <p style={{ fontSize: '0.8rem', color: '#999', marginBottom: '6px' }}>Your reference code</p>
              <p style={{ fontFamily: 'Space Grotesk, sans-serif', fontSize: '1.4rem', fontWeight: 700, color: 'white', letterSpacing: '0.14em', marginBottom: '10px' }}>
                {reference}
              </p>
              <p style={{ fontSize: '0.85rem', color: '#888', lineHeight: 1.6, marginBottom: '10px' }}>
                Save this. It is the only way to check your submission later, and it is in the notification email.
              </p>
              <Link href={`/status?code=${reference}`} style={{ fontSize: '0.85rem', color: '#627EEA' }}>
                Check status →
              </Link>
            </div>
          )}
          <div style={{ background: '#1A1A1A', border: '1px solid #2A2A2A', borderRadius: '12px', padding: '16px', marginBottom: '32px', textAlign: 'left' }}>
            <p style={{ fontSize: '0.9rem', color: '#888', lineHeight: 1.7 }}>
              <span style={{ fontWeight: 600, color: '#F5F5F5' }}>When will it appear?</span><br />
              Moderation happens during daytime European hours (CET/CEST). If you are submitting
              from the US or Asia, your artefact will typically be reviewed the following morning
              European time. We appreciate your patience, every submission is reviewed by a human.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
            <Link href="/browse" style={{
              padding: '12px 24px', borderRadius: '12px', fontWeight: 700, textDecoration: 'none',
              background: 'linear-gradient(135deg, #627EEA, #DC1FFF)', color: 'white', fontSize: '0.95rem',
            }}>Browse the archive</Link>
            <button onClick={resetForm} style={{
              padding: '12px 24px', borderRadius: '12px', fontWeight: 600, cursor: 'pointer',
              border: '1px solid #2A2A2A', background: 'transparent', color: '#F5F5F5', fontSize: '0.95rem',
            }}>Submit another</button>
          </div>
        </div>
      </main>
    )
  }

  return (
    <main style={{ background: '#0D0D0D', minHeight: '100vh', color: '#F5F5F5' }}>

      {/* Navigation */}
      <nav style={{
        borderBottom: '1px solid #2A2A2A', background: 'rgba(13,13,13,0.95)',
        padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        position: 'sticky', top: 0, zIndex: 50, backdropFilter: 'blur(8px)',
      }}>
        <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: '10px', textDecoration: 'none' }}>
          <img src="/logo_nofold.webp" alt="Merch&Memes" style={{ width: '36px', height: '36px', objectFit: 'contain' }} />
          <span style={{ fontWeight: 700, color: 'white', fontFamily: 'Space Grotesk, sans-serif' }}>Merch&Memes</span>
        </Link>
        <Link href="/browse" style={{ fontSize: '0.9rem', color: '#888', textDecoration: 'none' }}>Browse</Link>
      </nav>

      <div style={{ maxWidth: '640px', margin: '0 auto', padding: '48px 24px' }}>

        <h1 style={{ fontSize: '2rem', fontWeight: 700, fontFamily: 'Space Grotesk, sans-serif', color: 'white', marginBottom: '8px' }}>
          Contribute an artefact
        </h1>
        <p style={{ color: '#666', marginBottom: '40px' }}>Share a piece of Web3 history with the community.</p>

        {/* Step indicator */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '40px' }}>
          {[1, 2, 3].map((s) => (
            <div key={s} style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{
                width: '36px', height: '36px', borderRadius: '50%', display: 'flex',
                alignItems: 'center', justifyContent: 'center', fontSize: '0.9rem', fontWeight: 700,
                background: step >= s ? 'linear-gradient(135deg, #627EEA, #DC1FFF)' : '#1A1A1A',
                color: step >= s ? 'white' : '#444',
                border: step >= s ? 'none' : '1px solid #2A2A2A',
              }}>{s}</div>
              {s < 3 && <div style={{ width: '48px', height: '1px', background: step > s ? '#627EEA' : '#2A2A2A' }} />}
            </div>
          ))}
          <span style={{ fontSize: '0.85rem', color:'#999', marginLeft: '8px' }}>
            {step === 1 ? 'Choose category' : step === 2 ? 'Add details' : 'Confirm & submit'}
          </span>
        </div>

        {/* Step 1 */}
        {step === 1 && (
          <div>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 600, color: 'white', marginBottom: '20px' }}>
              What are you contributing?
            </h2>
            <div style={{
              background: 'rgba(0,255,163,0.06)',
              border: '1px solid rgba(0,255,163,0.25)',
              borderRadius: '12px',
              padding: '14px 16px',
              marginBottom: '24px',
            }}>
              <p style={{ fontSize: '0.85rem', color: '#bbb', lineHeight: 1.6, margin: 0 }}>
                <strong style={{ color: '#00FFA3' }}>Nothing is required.</strong>{' '}
                No account, no wallet, no email, no fee. Submit anonymously if you prefer —
                but an anonymous artefact is published without your name attached, so add a
                credit name in the next step if you want to be named.
              </p>
            </div>
                        <style>{submitResponsiveStyle}</style>
            <div className="submit-category-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '24px' }}>
                            {CATEGORIES.map((cat) => (
                <button
                  key={cat.slug}
                  onClick={() => { setSelectedCategory(cat.slug); goToStep(2) }}
                  style={{
                    textAlign: 'left', padding: '14px 16px', borderRadius: '12px', cursor: 'pointer',
                    border: selectedCategory === cat.slug ? '2px solid #627EEA' : '1px solid #2A2A2A',
                    background: selectedCategory === cat.slug ? 'rgba(98,126,234,0.15)' : '#1A1A1A',
                    transition: 'all 0.15s',
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: '0.9rem', color: selectedCategory === cat.slug ? '#627EEA' : '#F5F5F5', marginBottom: '2px' }}>
                    {cat.name}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: selectedCategory === cat.slug ? '#627EEA' : '#555' }}>
                    {cat.licence}
                  </div>
                </button>
              ))}
            </div>
                      </div>
        )}

        {/* Step 2 */}
        {step === 2 && (
          <form onSubmit={(e) => { e.preventDefault(); goToStep(3) }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

              <div>
                <label style={labelStyle}>Title <span style={{ color: '#DC1FFF' }}>*</span></label>
                <input required value={title} onChange={e => setTitle(e.target.value)}
                  placeholder="e.g. Devcon IV Hoodie, Berlin 2018" style={inputStyle} />
              </div>

                            <div>
                <label style={labelStyle}>Tell us about this artefact</label>
                <textarea value={story} onChange={e => setStory(e.target.value)}
                  placeholder="What is it? Where did you get it? What does it mean to you?"
                  rows={5} style={{ ...inputStyle, resize: 'none' }} />
              </div>
              <div>
                <label style={labelStyle}>
                  Credit as <span style={{ color: '#555', fontWeight: 400 }}>(optional)</span>
                </label>
                <input value={creditAs} onChange={e => setCreditAs(e.target.value)}
                  placeholder="Name or handle to publish with. Leave blank to stay anonymous."
                  maxLength={60} style={inputStyle} />
                <p style={{ fontSize: '0.75rem', color: '#999', marginTop: '6px' }}>
                  Published on the artefact. Free text, no validation — your call how you are named.
                </p>
              </div>

              <div>
                <label style={labelStyle}>Approximate year</label>
                <input type="number" value={year} onChange={e => setYear(e.target.value)}
                  placeholder="e.g. 2018" min="2008" max="2030" style={inputStyle} />
              </div>

              {isMeme && (
                <div>
                  <label style={labelStyle}>Source <span style={{ color: '#DC1FFF' }}>*</span></label>
                  <input required={isMeme} value={source} onChange={e => setSource(e.target.value)}
                    placeholder="Where did this originate? URL, platform, community..." style={inputStyle} />
                </div>
              )}

                            <div>
                <label style={labelStyle}>Images <span style={{ color: '#DC1FFF' }}>*</span></label>
                                <input type="file" accept="image/*,.heic,.heif,application/pdf" multiple
                  onChange={async (e) => {
                    const picked = Array.from(e.target.files || [])
                    e.target.value = ''
                    const uploadable = await Promise.all(picked.map(toUploadable))
                    setFiles(prev => {
                      const seen = new Set(prev.map(f => `${f.name}-${f.size}-${f.lastModified}`))
                      const additions = uploadable.filter(f => !seen.has(`${f.name}-${f.size}-${f.lastModified}`))
                      return [...prev, ...additions].slice(0, 5)
                    })
                  }}
                  style={{ ...inputStyle, padding: '10px 16px' }} />
                <p style={{ fontSize: '0.75rem', color: '#999', marginTop: '6px' }}>
                  JPG, PNG, GIF, WebP, HEIC or PDF. Max 50MB each. HEIC from iPhone is converted automatically. Tap the field again to add more images ({files.length}/5).
                </p>
                {files.length > 0 && (
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px' }}>
                    {files.map((f, i) => (
                      <div key={i} style={{ position: 'relative', width: '64px', height: '64px' }}>
                        <img src={URL.createObjectURL(f)} alt={f.name}
                          style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '8px', border: '1px solid #2A2A2A' }} />
                        <button type="button" onClick={() => setFiles(prev => prev.filter((_, idx) => idx !== i))}
                          style={{
                            position: 'absolute', top: '-6px', right: '-6px', width: '20px', height: '20px',
                            borderRadius: '50%', background: '#DC1FFF', color: 'white', border: 'none',
                            fontSize: '0.7rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                          }}>×</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ borderTop: '1px solid #2A2A2A', paddingTop: '20px' }}>
                <label style={labelStyle}>
                  Notification email <span style={{ color: '#555', fontWeight: 400 }}>(optional)</span>
                </label>
                <input type="email" value={notificationEmail} onChange={e => setNotificationEmail(e.target.value)}
                  placeholder="Reaction notifications coming soon, leave your email to be first"
                  style={inputStyle} />
                <p style={{ fontSize: '0.75rem', color: '#999', marginTop: '6px' }}>
                  Only used for reaction notifications. Never shared or used for anything else.
                </p>
              </div>

            </div>

            <div style={{ display: 'flex', gap: '12px', marginTop: '32px' }}>
              <button type="button" onClick={() => goToStep(1)} style={{
                flex: 1, padding: '14px', borderRadius: '12px', fontWeight: 600, cursor: 'pointer',
                border: '1px solid #2A2A2A', background: 'transparent', color: '#F5F5F5', fontSize: '0.95rem',
              }}>Back</button>
              <button type="submit" style={{
                flex: 1, padding: '14px', borderRadius: '12px', fontWeight: 700, cursor: 'pointer',
                border: 'none', background: 'linear-gradient(135deg, #627EEA, #DC1FFF)', color: 'white', fontSize: '0.95rem',
              }}>Continue</button>
            </div>
          </form>
        )}

        {/* Step 3 */}
        {step === 3 && (
          <form onSubmit={handleSubmit}>
            <div style={{ background: '#1A1A1A', border: '1px solid #2A2A2A', borderRadius: '16px', padding: '24px', marginBottom: '24px' }}>
              <h2 style={{ fontWeight: 700, color: 'white', marginBottom: '16px', fontSize: '1rem' }}>Review your submission</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {[
                  { label: 'Category', value: selectedCat?.name },
                  { label: 'Licence', value: selectedCat?.licence },
                  { label: 'Title', value: title },
                                    year ? { label: 'Year', value: year } : null,
                  files.length > 0 ? { label: 'Images', value: `${files.length} selected` } : null,
                ].filter(Boolean).map((item: any) => (
                  <div key={item.label} style={{ display: 'flex', gap: '8px', fontSize: '0.9rem' }}>
                    <span style={{ color: '#999', minWidth: '80px' }}>{item.label}:</span>
                    <span style={{ color: '#F5F5F5', fontWeight: 500 }}>{item.value}</span>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ background: '#1A1A1A', border: '1px solid #2A2A2A', borderRadius: '16px', padding: '20px', marginBottom: '24px' }}>
              <p style={{ fontSize: '0.9rem', color: '#999', lineHeight: 1.7, marginBottom: '12px' }}>
                By submitting you confirm that you have the right to share this content and agree to the{' '}
                <Link href="/terms" target="_blank" rel="noopener noreferrer" style={{ color: '#627EEA' }}>Terms of Service</Link>.
                This artefact will be published under{' '}
                <span style={{ fontWeight: 600, color: '#F5F5F5' }}>{selectedCat?.licence}</span>
                {selectedCat?.licence === 'CC0'
                  ? <span style={{ color: '#666' }}> — no rights reserved, free for anyone to use</span>
                  : <span style={{ color: '#666' }}> — free to share with attribution to you</span>}.
              </p>
              <p style={{ fontSize: '0.8rem', color: '#999', lineHeight: 1.6, marginBottom: '16px' }}>
                Once approved, your artefact will be stored on IPFS and may remain accessible even if later removed from this site. This is a feature, not a bug — it is how the archive ensures long-term preservation.
              </p>
                          </div>

            {error && <p style={{ color: '#FF4444', fontSize: '0.9rem', marginBottom: '16px' }}>{error}</p>}

            <div style={{ display: 'flex', gap: '12px' }}>
              <button type="button" onClick={() => goToStep(2)} style={{
                flex: 1, padding: '14px', borderRadius: '12px', fontWeight: 600, cursor: 'pointer',
                border: '1px solid #2A2A2A', background: 'transparent', color: '#F5F5F5', fontSize: '0.95rem',
              }}>Back</button>
                            <button type="submit" disabled={submitting} style={{
                flex: 1, padding: '14px', borderRadius: '12px', fontWeight: 700,
                border: 'none', fontSize: '0.95rem', color: 'white',
                background: 'linear-gradient(135deg, #627EEA, #DC1FFF)',
                cursor: submitting ? 'not-allowed' : 'pointer',
                opacity: submitting ? 0.4 : 1,
              }}>
                {submitting ? 'Submitting...' : 'Submit to archive'}
              </button>
            </div>
          </form>
        )}

      </div>
    </main>
  )
}
