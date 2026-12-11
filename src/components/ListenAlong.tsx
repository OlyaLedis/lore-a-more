import { useEffect, useRef, type ReactNode } from 'react'
import { voiceText as t } from '../i18n/voice'
import { usePartsPlayer, type Part } from '../playback'
import { PlayerBar } from './AudioPlayer'

// Playback that follows the text (like song lyrics): while a scene is read, its picture fades in at the
// top, its text is lit and the others dimmed, and the page scrolls to keep it in view. Tapping a scene
// plays from there. A mini-player stays at the bottom with the progress across all the scenes.

type Scene = { sceneIndex: number; text: string; picture: { url: string; alt: string } | null }

export function ListenAlong({ parts, scenes, label, footer }: { parts: Part[]; scenes: Scene[]; label: string; footer?: ReactNode }) {
  const player = usePartsPlayer(parts)
  const current = player.sceneIndex ?? scenes[0]?.sceneIndex
  const refs = useRef(new Map<number, HTMLElement>())
  // The picture showing now: the current scene's, or the last one before it.
  const picture = scenes.find((s) => s.sceneIndex === current)?.picture ?? scenes.find((s) => s.picture)?.picture ?? null
  const pictures = [...new Map(scenes.filter((s) => s.picture).map((s) => [s.picture!.url, s.picture!])).values()]

  useEffect(() => {
    if (!player.started || current === undefined) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    refs.current.get(current)?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
  }, [current, player.started])

  return (
    <div>
      {/* The pictures, stacked, crossfading as the scenes change. */}
      {pictures.length > 0 && (
        <div className="sticky top-14 z-10 -mx-4 bg-[#fafaf9]/95 px-4 pb-3 pt-2 backdrop-blur">
          <div className="relative mx-auto aspect-[4/3] max-h-[36dvh] w-full">
            {pictures.map((p) => (
              <img
                key={p.url}
                src={p.url}
                alt={p.url === picture?.url ? p.alt : ''}
                aria-hidden={p.url !== picture?.url}
                className={`absolute inset-0 h-full w-full object-contain mix-blend-multiply transition-opacity duration-700 ease-in-out motion-reduce:transition-none ${
                  p.url === picture?.url ? 'opacity-100' : 'opacity-0'
                }`}
              />
            ))}
          </div>
        </div>
      )}

      <div className="mt-4 space-y-6">
        {scenes.map((s) => {
          const on = s.sceneIndex === current
          return (
            <button
              key={s.sceneIndex}
              ref={(el) => {
                if (el) refs.current.set(s.sceneIndex, el)
              }}
              type="button"
              onClick={() => void player.jumpToScene(s.sceneIndex)}
              aria-current={on && player.started ? 'true' : undefined}
              className={`block w-full scroll-mt-[calc(36dvh+6rem)] whitespace-pre-line text-left font-serif text-xl leading-relaxed transition-opacity duration-500 motion-reduce:transition-none ${
                !player.started || on ? 'text-stone-900 opacity-100' : 'text-stone-900 opacity-30 hover:opacity-60'
              }`}
            >
              {s.text}
            </button>
          )
        })}
      </div>
      {/* Room to scroll the last scene up under the picture, above the mini-player. */}
      <div className="pb-[45dvh]">{footer}</div>

      {/* The mini-player, above the phone's tab bar. */}
      <div className="fixed inset-x-0 bottom-[5.25rem] z-20 px-4 md:bottom-4">
        <div className="mx-auto max-w-2xl rounded-2xl border border-stone-200 bg-white/95 p-3 shadow-[0_4px_20px_rgba(0,0,0,0.12)] backdrop-blur">
          <PlayerBar player={player} label={label} />
        </div>
      </div>
      <span className="sr-only" aria-live="polite">
        {player.started && current !== undefined ? `${t('nowReading')}: ${t('sceneDot', { n: scenes.findIndex((s) => s.sceneIndex === current) + 1 })}` : ''}
      </span>
    </div>
  )
}
