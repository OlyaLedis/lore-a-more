// Link previews for recordings, /listen/<shareSlug> (see api/illustrator.ts for why this exists). Reads
// the recording from Convex and returns the app's page with its title, picture and sharing tags, plus
// `noindex` for link-only recordings and for recordings that are no longer available.

type Listen = {
  recording: { narratorName: string; linkOnly: boolean } | null
  story: { title: string; picture: { url: string } | null } | null
}

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

async function listenOf(convexUrl: string, shareSlug: string): Promise<Listen | null> {
  try {
    const response = await fetch(`${convexUrl}/api/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: 'recordings:listen', args: { shareSlug }, format: 'json' }),
    })
    const body = (await response.json()) as { status: string; value?: Listen }
    return body.status === 'success' ? (body.value ?? null) : null
  } catch {
    return null
  }
}

export function previewTags(page: Listen, pageUrl: string) {
  const { recording, story } = page
  const title = recording && story ? `${recording.narratorName} tells the story of ${story.title} · Lore-a-More` : 'Lore-a-More'
  const description = story ? `Listen to ${story.title}, a story tied to a real place, in Lore-a-More.` : 'Local legends tied to real places.'
  const image = story?.picture?.url ?? null
  return [
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}" />`,
    !recording || recording.linkOnly ? `<meta name="robots" content="noindex" />` : '',
    `<meta property="og:type" content="music.song" />`,
    `<meta property="og:site_name" content="Lore-a-More" />`,
    `<meta property="og:title" content="${escape(title)}" />`,
    `<meta property="og:description" content="${escape(description)}" />`,
    `<meta property="og:url" content="${escape(pageUrl)}" />`,
    image ? `<meta property="og:image" content="${escape(image)}" />` : '',
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}" />`,
  ]
    .filter(Boolean)
    .join('\n    ')
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const slug = (url.searchParams.get('slug') ?? '').toLowerCase()
  const page = await fetch(new URL('/index.html', url.origin))
  let html = await page.text()
  const convexUrl = html.match(/<meta name="convex-url" content="(https:\/\/[^"]+)"/)?.[1]
  const listen = convexUrl && /^[a-z0-9]{1,40}$/.test(slug) ? await listenOf(convexUrl, slug) : null
  const tags = previewTags(listen ?? { recording: null, story: null }, new URL(`/listen/${slug}`, url.origin).toString())
  html = html.replace(/<title>[^<]*<\/title>/, '').replace('</head>', `    ${tags}\n  </head>`)
  return new Response(html, {
    status: page.ok ? 200 : 502,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=0, s-maxage=60',
      ...(!listen?.recording || listen.recording.linkOnly ? { 'X-Robots-Tag': 'noindex' } : {}),
    },
  })
}
