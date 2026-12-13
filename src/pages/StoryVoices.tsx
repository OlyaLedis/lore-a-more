import { useQuery } from 'convex/react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../../convex/_generated/api'
import { useBackLink } from '../backLink'
import { AudioPlayer } from '../components/AudioPlayer'
import { BackLink } from '../components/BackLink'
import { VoiceAvatar } from '../components/Voices'
import { durationText, LANGUAGES, languageLabel, languageName, voiceText as t, type Locale } from '../i18n/voice'
import { storyKey, storyPath } from '../storyLinks'

// S2: every approved public recording of a story, filtered by language.
export default function StoryVoices() {
  const { id = '' } = useParams()
  const story = useQuery(api.stories.get, { id })
  const back = useBackLink(story ? { to: storyPath(story), label: story.title } : null)
  const [language, setLanguage] = useState<Locale | 'all'>('all')
  const voices = useQuery(api.recordings.forStory, story && story.status === 'approved' ? { storyId: story._id } : 'skip')

  if (story === undefined) return <p className="text-stone-500">{t('loading')}</p>
  if (story === null) return <p className="text-stone-500">{t('storyGone')}</p>
  const shown = (voices ?? []).filter((v) => language === 'all' || v.language === language)
  const chip = (on: boolean) =>
    `rounded-full border px-3 py-1 text-sm font-semibold ${on ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-700 hover:border-stone-500'}`

  return (
    <div>
      <BackLink back={back} />
      <h1 className="mt-3 text-2xl font-semibold leading-tight tracking-tight text-stone-700 sm:text-3xl">{t('allVoices')}</h1>
      <p className="mt-1 font-serif text-lg italic text-stone-600">{story.title}</p>
      <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label={t('language')}>
        <button type="button" onClick={() => setLanguage('all')} aria-pressed={language === 'all'} className={chip(language === 'all')}>
          {t('allLanguages')}
        </button>
        {LANGUAGES.map((l) => (
          <button key={l} type="button" onClick={() => setLanguage(l)} aria-pressed={language === l} aria-label={languageName(l)} className={chip(language === l)}>
            {languageLabel(l)}
          </button>
        ))}
      </div>
      {voices === undefined ? (
        <p className="mt-6 text-stone-500">{t('loading')}</p>
      ) : shown.length === 0 ? (
        <p className="mt-6 text-stone-600">{voices.length === 0 ? t('noVoices') : t('noVoicesInLanguage')}</p>
      ) : (
        <ul className="mt-6 space-y-3">
          {shown.map((v) => (
            <li key={v._id} className="rounded-2xl border border-stone-200 bg-white p-4">
              <div className="flex items-center gap-3">
                <VoiceAvatar name={v.narratorName} className="ring-0" />
                <div className="min-w-0">
                  <p className="font-semibold text-stone-800">{v.narratorName}</p>
                  <p className="text-sm text-stone-500">
                    {languageName(v.language)} · {durationText(v.durationSec)}
                  </p>
                </div>
              </div>
              <div className="mt-3">
                <AudioPlayer parts={v.parts} label={t('playRecordingBy', { name: v.narratorName })} />
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
                  {v.parts.some((p) => p.sceneIndex !== null) && (
                    <Link to={`/listen/${v.shareSlug}`} className="inline-block py-1 text-sm font-medium text-stone-600 underline underline-offset-2 hover:text-stone-900">
                      {t('listenAlong')}
                    </Link>
                  )}
                  <Link to={`/recordings/${v._id}/postcard`} className="inline-block py-1 text-sm font-medium text-stone-600 underline underline-offset-2 hover:text-stone-900">
                    {t('makePostcard')}
                  </Link>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Link to={`/story/${storyKey(story)}/record`} className="mt-8 inline-block font-semibold text-orange-700 hover:underline">
        {t('recordOwn')}
      </Link>
    </div>
  )
}
