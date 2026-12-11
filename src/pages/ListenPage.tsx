import { useQuery } from 'convex/react'
import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../../convex/_generated/api'
import { AudioPlayer } from '../components/AudioPlayer'
import { ListenAlong } from '../components/ListenAlong'
import { durationText, languageName, voiceText as t } from '../i18n/voice'
import { storyKey, storyPath } from '../storyLinks'

// S6, /listen/<shareSlug>: where a share link and a postcard's QR code lead. Open to everyone, no sign-in.
// A recording that's gone (deleted, unpublished, never approved, or an unknown link) shows a friendly
// "no longer available" page with the story, never an error, because printed QR codes can't be changed.
// Link previews and `noindex` for link-only recordings come from api/listen.ts on Vercel; the tags set
// here are for the browser tab.
export default function ListenPage() {
  const { slug = '' } = useParams()
  const page = useQuery(api.recordings.listen, { shareSlug: slug })
  const recording = page?.recording
  const story = page?.story

  useEffect(() => {
    if (!page) return
    document.title = recording && story ? `${t('tellsLegend', { name: recording.narratorName, title: story.title })} · Lore-a-More` : 'Lore-a-More'
    // Link-only recordings stay out of search engines.
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex'
    if (!recording || recording.linkOnly) document.head.appendChild(robots)
    return () => robots.remove()
  }, [page, recording, story])

  if (page === undefined) return <p className="text-stone-500">{t('loading')}</p>

  const picture = story?.picture && (
    <figure className="mx-auto max-w-md">
      <img src={story.picture.url} alt={story.picture.alt} className="aspect-square w-full rounded-3xl bg-paper object-cover mix-blend-multiply" />
      {story.illustrators.length > 0 && (
        <figcaption className="mt-2 text-center text-sm text-stone-500">
          {t('illustratedBy', { names: '' }).trim()}{' '}
          {story.illustrators.map((i, n) => (
            <span key={i.slug}>
              {n > 0 && ', '}
              <Link to={`/illustrator/${i.slug}`} className="underline underline-offset-2 hover:text-stone-800">
                {i.name}
              </Link>
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  )

  if (!recording || !story) {
    return (
      <div className="mx-auto max-w-md py-4 text-center">
        {picture}
        <h1 className="mt-6 text-2xl font-semibold text-stone-700">{t('noLongerAvailable')}</h1>
        <p className="mt-2 text-stone-600">{t(story ? 'noLongerAvailableText' : 'noLongerAvailableNoStory')}</p>
        {story ? (
          <Link to={storyPath(story)} className="mt-6 inline-block rounded-full bg-stone-900 px-6 py-3 font-semibold text-white hover:bg-stone-700">
            {t('readStory')}
          </Link>
        ) : (
          <Link to="/" className="mt-6 inline-block rounded-full bg-stone-900 px-6 py-3 font-semibold text-white hover:bg-stone-700">
            {t('discoverStories')}
          </Link>
        )}
      </div>
    )
  }

  const label = t('playRecordingBy', { name: recording.narratorName })
  const links = (
    <div className="mt-8 text-center">
      <Link to={storyPath(story)} className="inline-block rounded-full bg-stone-900 px-6 py-3 font-semibold text-white hover:bg-stone-700">
        {t('readInApp')}
      </Link>
      <p className="mt-4">
        <Link to={`/story/${storyKey(story)}/record`} className="text-sm text-stone-500 underline underline-offset-2 hover:text-stone-800">
          {t('recordOwn')}
        </Link>
      </p>
    </div>
  )

  // Recorded scene by scene, or marked by scene: the text follows the voice.
  if (recording.parts.some((p) => p.sceneIndex !== null)) {
    return (
      <div className="mx-auto max-w-2xl">
        <h1 className="font-serif text-3xl font-bold leading-tight text-stone-900">{story.title}</h1>
        <p className="mt-1 text-stone-600">{t('tellsLegend', { name: recording.narratorName, title: story.title })}</p>
        <p className="text-sm text-stone-500">
          {languageName(recording.language)} · {durationText(recording.durationSec)}
          {story.illustrators.length > 0 && ` · ${t('illustratedBy', { names: story.illustrators.map((i) => i.name).join(', ') })}`}
        </p>
        <ListenAlong parts={recording.parts} scenes={story.scenes} label={label} footer={links} />
      </div>
    )
  }

  // Recorded in one piece (before scenes): the picture and a big player.
  return (
    <div className="mx-auto max-w-md py-2">
      {picture}
      <h1 className="mt-6 text-center font-serif text-3xl font-bold leading-tight text-stone-900">{story.title}</h1>
      <p className="mt-2 text-center text-stone-600">{t('tellsLegend', { name: recording.narratorName, title: story.title })}</p>
      <p className="mt-1 text-center text-sm text-stone-500">
        {languageName(recording.language)} · {durationText(recording.durationSec)}
      </p>
      <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-4">
        <AudioPlayer parts={recording.parts} label={label} large />
      </div>
      {links}
    </div>
  )
}
