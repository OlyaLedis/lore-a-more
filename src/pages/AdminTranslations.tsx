import { useMutation, useQuery } from 'convex/react'
import { ConvexError } from 'convex/values'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../../convex/_generated/api'
import type { Id } from '../../convex/_generated/dataModel'
import { useBackLink } from '../backLink'
import { BackLink } from '../components/BackLink'
import { StoryCover } from '../components/StoryCard'
import { formatDate } from '../format'
import { NAMES, type StoryLanguage } from '../storyLanguage'

// Admin screens for stored translations (convex/translations.ts): every published story with the state
// of each language, and a side-by-side editor per story and language.

const errorText = (err: unknown) => (err instanceof ConvexError ? String(err.data) : 'Something went wrong.')

const STATE: Record<string, { text: string; className: string }> = {
  original: { text: 'Original', className: 'bg-stone-100 text-stone-600' },
  missing: { text: 'Missing', className: 'bg-white text-stone-500 border border-dashed border-stone-300' },
  auto: { text: 'Automatic', className: 'bg-amber-100 text-amber-900' },
  reviewed: { text: 'Reviewed', className: 'bg-emerald-100 text-emerald-900' },
  needs_update: { text: 'Needs update', className: 'bg-red-100 text-red-900' },
}

export function TranslationsOverview() {
  const rows = useQuery(api.translations.overview)
  const translate = useMutation(api.translations.translateNow)
  const back = useBackLink({ to: '/review', label: 'Review' })
  const [filter, setFilter] = useState<'all' | 'todo'>('todo')
  const [started, setStarted] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)

  const shown = (rows ?? []).filter((r) => filter === 'all' || r.languages.some((l) => l.state !== 'original' && l.state !== 'reviewed'))

  return (
    <div>
      <BackLink back={back} />
      <h1 className="mt-3 text-2xl font-semibold leading-tight tracking-tight text-stone-700 sm:text-3xl">Translations</h1>
      <p className="mt-2 text-stone-500">
        Stories are translated once and stored; readers always get the stored text.{' '}
        <Link to="/admin/glossary" className="underline underline-offset-4 hover:text-stone-900">
          Glossary
        </Link>
      </p>
      <div className="mt-4 flex gap-2">
        {(['todo', 'all'] as const).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={`rounded-full border px-3 py-1 text-sm font-semibold ${filter === f ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white'}`}
          >
            {f === 'todo' ? 'To do' : 'All stories'}
          </button>
        ))}
      </div>
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
      {rows === undefined ? (
        <p className="mt-6 text-stone-500">Loading…</p>
      ) : shown.length === 0 ? (
        <p className="mt-6 text-stone-500">Nothing to do.</p>
      ) : (
        <ul className="mt-5 divide-y divide-stone-200 rounded-2xl border border-stone-200 bg-white">
          {shown.map(({ story, languages }) => {
            const missing = languages.some((l) => l.state === 'missing' || l.state === 'needs_update')
            return (
              <li key={story._id} className="flex items-center gap-3 p-3">
                <div className="w-12 shrink-0">
                  <StoryCover category={story.category} cover={story.cover} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-serif font-semibold">{story.title}</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {languages.map((l) =>
                      l.state === 'original' ? (
                        <span key={l.language} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATE.original.className}`}>
                          {l.language.toUpperCase()} · {STATE.original.text}
                        </span>
                      ) : (
                        <Link
                          key={l.language}
                          to={`/admin/translations/${story.code ?? story._id}/${l.language}`}
                          title={l.error ?? undefined}
                          className={`rounded-full px-2 py-0.5 text-xs font-semibold hover:underline ${STATE[l.state].className}`}
                        >
                          {l.language.toUpperCase()} · {l.error ? 'Failed' : STATE[l.state].text}
                        </Link>
                      ),
                    )}
                  </div>
                </div>
                {missing && (
                  <button
                    type="button"
                    disabled={started.has(story._id)}
                    onClick={() => {
                      setStarted(new Set([...started, story._id]))
                      translate({ storyId: story._id }).catch((err) => setError(errorText(err)))
                    }}
                    className="shrink-0 rounded-full border border-stone-300 px-3 py-1 text-sm font-semibold hover:border-stone-500 disabled:opacity-50"
                  >
                    {started.has(story._id) ? 'Translating…' : 'Translate'}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

// The editor: the original and the translation side by side, scene by scene.
export function TranslationEditor() {
  const { id = '', lang = 'de' } = useParams()
  const story = useQuery(api.stories.get, { id })
  const language = (['en', 'de', 'ru'].includes(lang) ? lang : 'de') as StoryLanguage
  const data = useQuery(api.translations.editor, story ? { storyId: story._id, language } : 'skip')
  const translate = useMutation(api.translations.translateNow)
  const markReviewed = useMutation(api.translations.markReviewed)
  const editTitle = useMutation(api.translations.editTitle)
  const back = useBackLink({ to: '/admin/translations', label: 'Translations' })
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)

  if (story === undefined || (story && data === undefined)) return <p className="text-stone-500">Loading…</p>
  if (!story || !data) return <p className="text-stone-500">Story not found.</p>
  const t = data.translation

  async function run(action: () => Promise<unknown>) {
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(errorText(err))
    }
  }

  return (
    <div>
      <BackLink back={back} />
      <h1 className="mt-3 font-serif text-2xl font-bold sm:text-3xl">{data.story.title}</h1>
      <p className="mt-1 text-stone-600">
        {NAMES[data.story.original]} → <strong>{NAMES[language]}</strong>
        {t && (
          <>
            {' · '}
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATE[t.needsUpdate ? 'needs_update' : t.status].className}`}>
              {STATE[t.needsUpdate ? 'needs_update' : t.status].text}
            </span>
            {t.translatedAt && <span className="text-sm text-stone-500"> · translated {formatDate(t.translatedAt)}{t.model ? ` by ${t.model}` : ''}</span>}
          </>
        )}
      </p>
      {t?.lastError && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">Last translation failed: {t.lastError}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={working}
          onClick={() => {
            setWorking(true)
            void run(() => translate({ storyId: story._id, language })).finally(() => setTimeout(() => setWorking(false), 4000))
          }}
          className="rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-semibold hover:border-stone-500 disabled:opacity-50"
        >
          {working ? 'Translating…' : t ? 'Translate missing and changed scenes' : 'Translate this story'}
        </button>
        {t && t.status !== 'reviewed' && (
          <button type="button" onClick={() => void run(() => markReviewed({ storyId: story._id, language }))} className="rounded-full bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700">
            Mark as reviewed
          </button>
        )}
      </div>
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}

      {t && (
        <TitleRow
          original={data.story.title}
          title={t.title}
          edited={t.titleEdited}
          stale={t.titleStale}
          onSave={(title) => run(() => editTitle({ storyId: story._id, language, title }))}
        />
      )}

      <ol className="mt-6 space-y-6">
        {data.scenes.map((scene, i) => (
          <SceneRow key={scene.sceneId} storyId={story._id} language={language} index={i} scene={scene} onError={setError} />
        ))}
      </ol>
    </div>
  )
}

function TitleRow({ original, title, edited, stale, onSave }: { original: string; title: string; edited: boolean; stale: boolean; onSave: (title: string) => Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <div className="mt-6 grid gap-3 rounded-2xl border border-stone-200 bg-white p-4 md:grid-cols-2">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Title</p>
        <p className="mt-1 font-serif text-lg">{original}</p>
      </div>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
          Translation {edited && '· edited'} {stale && <span className="text-red-700">· original changed</span>}
        </p>
        <input value={draft ?? title} onChange={(e) => setDraft(e.target.value)} className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-serif text-lg" />
        {draft !== null && draft !== title && (
          <button type="button" onClick={() => void onSave(draft).then(() => setDraft(null))} className="mt-2 rounded-full bg-stone-900 px-4 py-1.5 text-sm font-semibold text-white">
            Save title
          </button>
        )}
      </div>
    </div>
  )
}

type Scene = { sceneId: string; original: string; text: string | null; edited: boolean; stale: boolean; previousOriginal: string | null }

function SceneRow({ storyId, language, index, scene, onError }: { storyId: Id<'stories'>; language: StoryLanguage; index: number; scene: Scene; onError: (e: string | null) => void }) {
  const editScene = useMutation(api.translations.editScene)
  const translate = useMutation(api.translations.translateNow)
  const [draft, setDraft] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [retranslating, setRetranslating] = useState(false)
  const changed = draft !== null && draft !== (scene.text ?? '')

  async function save() {
    onError(null)
    try {
      await editScene({ storyId, language, sceneId: scene.sceneId, text: draft ?? '' })
      setDraft(null)
    } catch (err) {
      onError(errorText(err))
    }
  }

  async function retranslate(overwriteEdits: boolean) {
    onError(null)
    setConfirming(false)
    setRetranslating(true)
    try {
      await translate({ storyId, language, sceneId: scene.sceneId, overwriteEdits })
      setDraft(null)
    } catch (err) {
      onError(errorText(err))
    }
    setTimeout(() => setRetranslating(false), 4000)
  }

  return (
    <li className={`rounded-2xl border bg-white p-4 ${scene.stale ? 'border-red-300' : 'border-stone-200'}`}>
      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wide text-stone-500">
        <span>Scene {index + 1}</span>
        {scene.edited && <span className="rounded-full bg-sky-100 px-2 py-0.5 normal-case text-sky-900">Edited by hand</span>}
        {scene.stale && <span className="rounded-full bg-red-100 px-2 py-0.5 normal-case text-red-900">Original changed</span>}
        {scene.text === null && <span className="rounded-full border border-dashed border-stone-300 px-2 py-0.5 normal-case">Not translated</span>}
      </div>
      <div className="mt-2 grid gap-4 md:grid-cols-2">
        <div>
          <p className="whitespace-pre-line font-serif leading-relaxed text-stone-800">{scene.original}</p>
          {scene.previousOriginal && (
            <details className="mt-2 text-sm text-stone-500">
              <summary className="cursor-pointer">What it said when translated</summary>
              <p className="mt-1 whitespace-pre-line font-serif">{scene.previousOriginal}</p>
            </details>
          )}
        </div>
        <div>
          <textarea
            value={draft ?? scene.text ?? ''}
            onChange={(e) => setDraft(e.target.value)}
            rows={Math.max(5, Math.ceil((scene.text ?? scene.original).length / 55))}
            aria-label={`Scene ${index + 1} translation`}
            className="w-full rounded-lg border border-stone-300 px-3 py-2 font-serif leading-relaxed"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {changed && (
              <button type="button" onClick={() => void save()} className="rounded-full bg-stone-900 px-4 py-1.5 text-sm font-semibold text-white hover:bg-stone-700">
                Save
              </button>
            )}
            {confirming ? (
              <span className="flex flex-wrap items-center gap-2 text-sm text-red-900">
                This replaces your edits.
                <button type="button" onClick={() => void retranslate(true)} className="rounded-full bg-red-700 px-3 py-1 font-semibold text-white">
                  Re-translate anyway
                </button>
                <button type="button" onClick={() => setConfirming(false)} className="underline">
                  Cancel
                </button>
              </span>
            ) : (
              <button
                type="button"
                disabled={retranslating}
                onClick={() => (scene.edited || changed ? setConfirming(true) : void retranslate(false))}
                className="rounded-full border border-stone-300 px-3 py-1.5 text-sm font-semibold hover:border-stone-500 disabled:opacity-50"
              >
                {retranslating ? 'Translating…' : 'Re-translate this scene'}
              </button>
            )}
          </div>
        </div>
      </div>
    </li>
  )
}

// The glossary: names with a fixed spelling in each language, given to every translation.
export function GlossaryPage() {
  const entries = useQuery(api.translations.glossary)
  const save = useMutation(api.translations.saveGlossaryEntry)
  const remove = useMutation(api.translations.removeGlossaryEntry)
  const back = useBackLink({ to: '/admin/translations', label: 'Translations' })
  const empty = { kind: 'person' as const, en: '', de: '', ru: '', note: '' }
  const [form, setForm] = useState<{ id?: Id<'glossary'>; kind: 'person' | 'place' | 'creature' | 'object'; en: string; de: string; ru: string; note: string }>(empty)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setError(null)
    try {
      await save({ id: form.id, kind: form.kind, en: form.en, de: form.de, ru: form.ru, note: form.note || undefined })
      setForm(empty)
    } catch (err) {
      setError(errorText(err))
    }
  }

  const input = 'w-full rounded-lg border border-stone-300 px-3 py-2'
  return (
    <div>
      <BackLink back={back} />
      <h1 className="mt-3 text-2xl font-semibold leading-tight tracking-tight text-stone-700 sm:text-3xl">Glossary</h1>
      <p className="mt-2 text-stone-500">Names with a fixed spelling in each language. Every translation uses them exactly.</p>

      <div className="mt-5 grid gap-3 rounded-2xl border border-stone-200 bg-white p-4 sm:grid-cols-2">
        <label className="text-sm font-medium">
          Kind
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as typeof form.kind })} className={`mt-1 ${input}`}>
            <option value="person">Person</option>
            <option value="place">Place</option>
            <option value="creature">Creature</option>
            <option value="object">Object</option>
          </select>
        </label>
        {(['en', 'de', 'ru'] as const).map((l) => (
          <label key={l} className="text-sm font-medium">
            {NAMES[l]}
            <input lang={l} value={form[l]} onChange={(e) => setForm({ ...form, [l]: e.target.value })} className={`mt-1 ${input}`} />
          </label>
        ))}
        <label className="text-sm font-medium sm:col-span-2">
          Note for the translator <span className="font-normal text-stone-500">(optional)</span>
          <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={`mt-1 ${input}`} />
        </label>
        <div className="flex gap-2 sm:col-span-2">
          <button type="button" onClick={() => void submit()} className="rounded-full bg-stone-900 px-5 py-2 text-sm font-semibold text-white">
            {form.id ? 'Save changes' : 'Add name'}
          </button>
          {form.id && (
            <button type="button" onClick={() => setForm(empty)} className="rounded-full border border-stone-300 px-4 py-2 text-sm font-semibold">
              Cancel
            </button>
          )}
        </div>
        {error && <p className="text-sm text-red-700 sm:col-span-2">{error}</p>}
      </div>

      {entries === undefined ? (
        <p className="mt-6 text-stone-500">Loading…</p>
      ) : entries.length === 0 ? (
        <p className="mt-6 text-stone-500">No names yet.</p>
      ) : (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-stone-500">
              <tr>
                <th className="py-2 pr-3">English</th>
                <th className="py-2 pr-3">Deutsch</th>
                <th className="py-2 pr-3">Русский</th>
                <th className="py-2 pr-3">Kind</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {entries.map((e) => (
                <tr key={e._id}>
                  <td className="py-2 pr-3 font-medium">{e.en}</td>
                  <td className="py-2 pr-3" lang="de">{e.de}</td>
                  <td className="py-2 pr-3" lang="ru">{e.ru}</td>
                  <td className="py-2 pr-3 text-stone-500">{e.kind}{e.note && ` · ${e.note}`}</td>
                  <td className="whitespace-nowrap py-2 text-right">
                    <button type="button" onClick={() => setForm({ id: e._id, kind: e.kind, en: e.en, de: e.de, ru: e.ru, note: e.note ?? '' })} className="mr-3 underline">
                      Edit
                    </button>
                    <button type="button" onClick={() => void remove({ id: e._id })} className="text-red-700 underline">
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
