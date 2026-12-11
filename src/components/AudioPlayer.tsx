import { useEffect, useRef, useState } from 'react'
import { voiceText as t } from '../i18n/voice'
import { clock } from '../listen'

// A small inline player for a recording: play/pause, a progress bar you can drag, the time, and speed
// 1× / 1.25×. Loads nothing until played (`preload="none"`), so a page with many voices stays light.
export function AudioPlayer({
  src,
  durationSec,
  label,
  autoPlay = false,
  large = false,
}: {
  src: string
  // Known length, shown before the file loads.
  durationSec: number
  // What the play button says to screen readers ("Play the recording by Olga").
  label: string
  autoPlay?: boolean
  large?: boolean
}) {
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [length, setLength] = useState(durationSec)
  const [rate, setRate] = useState(1)

  useEffect(() => {
    if (autoPlay) void audio.current?.play().catch(() => {})
  }, [autoPlay, src])

  const toggle = () => {
    const el = audio.current
    if (!el) return
    if (el.paused) void el.play().catch(() => {})
    else el.pause()
  }
  const changeRate = () => {
    const next = rate === 1 ? 1.25 : 1
    setRate(next)
    if (audio.current) audio.current.playbackRate = next
  }

  return (
    <div className={`flex items-center gap-3 ${large ? 'text-base' : 'text-sm'}`}>
      <audio
        ref={audio}
        src={src}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          e.currentTarget.playbackRate = rate
          if (Number.isFinite(e.currentTarget.duration)) setLength(e.currentTarget.duration)
        }}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? t('pause') : label}
        className={`grid shrink-0 place-items-center rounded-full bg-stone-900 text-white hover:bg-stone-700 ${large ? 'h-16 w-16' : 'h-10 w-10'}`}
      >
        {playing ? (
          <svg viewBox="0 0 24 24" aria-hidden className={large ? 'h-7 w-7' : 'h-4 w-4'} fill="currentColor">
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden className={`${large ? 'h-7 w-7' : 'h-4 w-4'} translate-x-px`} fill="currentColor">
            <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
          </svg>
        )}
      </button>
      <input
        type="range"
        min={0}
        max={Math.max(1, length)}
        step={0.1}
        value={Math.min(time, length)}
        onChange={(e) => {
          const el = audio.current
          if (el) el.currentTime = Number(e.target.value)
          setTime(Number(e.target.value))
        }}
        aria-label={label}
        className="min-w-0 flex-1 accent-stone-900"
      />
      <span className="shrink-0 tabular-nums text-stone-500">
        {clock(time)} / {clock(length)}
      </span>
      <button
        type="button"
        onClick={changeRate}
        aria-label={`${t('speed')} ${rate}×`}
        className="shrink-0 rounded-full border border-stone-300 px-2 py-0.5 text-xs font-semibold tabular-nums text-stone-700 hover:border-stone-500"
      >
        {rate}×
      </button>
    </div>
  )
}

