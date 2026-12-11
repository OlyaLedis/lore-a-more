import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

// Plays a recording's parts in order (convex/recordings.ts `PlaybackPart`): one clip per scene, each from
// its trimmed start to its trimmed end, with a short pause between clips; or one file cut at its marked
// scene changes, played straight through; or one file with no scenes. One <audio> element plays every
// part, so phones that only allow sound after a tap keep playing from clip to clip. Give the component
// using it a new `key` when the recording changes.

export type Part = { url: string; start: number; end: number; sceneIndex: number | null }

// The pause between two scene clips.
export const GAP_MS = 800

const length = (p: Part) => Math.max(0, p.end - p.start)

export function usePartsPlayer(parts: Part[]) {
  const [element] = useState(() => new Audio())
  const audio = useRef<HTMLAudioElement>(element)
  const [index, setIndex] = useState(0)
  const [position, setPosition] = useState(0) // seconds into the whole recording
  const [playing, setPlaying] = useState(false)
  const [rate, setRateState] = useState(1)
  // Between clips: playing, but in the pause.
  const gap = useRef<ReturnType<typeof setTimeout> | null>(null)
  const want = useRef(false)
  const indexRef = useRef(0)

  const offsets = useMemo(() => {
    const out: number[] = []
    let sum = 0
    for (const p of parts) {
      out.push(sum)
      sum += length(p)
    }
    return out
  }, [parts])
  const total = parts.reduce((sum, p) => sum + length(p), 0)

  // Puts part `i` in the player at `at` seconds into the part.
  const load = useCallback(
    (i: number, at = 0) =>
      new Promise<void>((resolve) => {
        const el = audio.current
        const part = parts[i]
        indexRef.current = i
        setIndex(i)
        const seek = () => {
          el.currentTime = part.start + at
          resolve()
        }
        if (el.src !== part.url) {
          el.src = part.url
          el.playbackRate = rate
          el.addEventListener('loadedmetadata', seek, { once: true })
          el.load()
        } else seek()
      }),
    [parts, rate],
  )

  const stop = useCallback(() => {
    want.current = false
    if (gap.current) clearTimeout(gap.current)
    gap.current = null
    audio.current?.pause()
    setPlaying(false)
  }, [])

  // Follows the playing part closely (a frame at a time), so each clip stops at its trimmed end.
  useEffect(() => {
    if (!playing) return
    let frame = 0
    const tick = () => {
      const el = audio.current
      const i = indexRef.current
      const part = parts[i]
      if (part && !gap.current) {
        const t = Math.min(el.currentTime, part.end)
        setPosition(offsets[i] + Math.max(0, t - part.start))
        const ended = el.ended || el.currentTime >= part.end - 0.02
        if (ended) {
          const next = parts[i + 1]
          if (!next) {
            stop()
            setPosition(0)
            void load(0)
            return
          }
          if (next.url === part.url && Math.abs(next.start - part.end) < 0.05) {
            // The same file goes on: only the scene changes.
            indexRef.current = i + 1
            setIndex(i + 1)
          } else {
            el.pause()
            gap.current = setTimeout(() => {
              gap.current = null
              if (!want.current) return
              void load(i + 1).then(() => {
                if (want.current) audio.current.play().catch(() => stop())
              })
            }, GAP_MS)
          }
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, parts, offsets, load, stop])

  useEffect(() => () => stop(), [stop])

  const play = useCallback(async () => {
    const el = audio.current
    if (!el || parts.length === 0) return
    want.current = true
    setPlaying(true)
    const i = indexRef.current
    if (el.src !== parts[i].url) await load(i, Math.max(0, position - offsets[i]))
    el.playbackRate = rate
    el.play().catch(() => stop())
  }, [parts, load, position, offsets, rate, stop])

  // Jumps to a moment in the whole recording, keeping it playing if it was.
  const seek = useCallback(
    async (t: number) => {
      if (parts.length === 0) return
      if (gap.current) clearTimeout(gap.current)
      gap.current = null
      let i = offsets.findIndex((o, n) => t < o + length(parts[n]))
      if (i < 0) i = parts.length - 1
      setPosition(t)
      await load(i, Math.max(0, t - offsets[i]))
      if (want.current) audio.current.play().catch(() => stop())
    },
    [parts, offsets, load, stop],
  )

  const jumpToScene = useCallback(
    async (sceneIndex: number) => {
      const i = parts.findIndex((p) => p.sceneIndex === sceneIndex)
      if (i < 0) return
      want.current = true
      setPlaying(true)
      await seek(offsets[i])
      audio.current.play().catch(() => stop())
    },
    [parts, offsets, seek, stop],
  )

  const setRate = (r: number) => {
    setRateState(r)
    if (audio.current) audio.current.playbackRate = r
  }

  return {
    playing,
    toggle: () => (playing ? stop() : void play()),
    position,
    total,
    seek,
    jumpToScene,
    // The scene being read now (null for recordings that don't follow the text).
    sceneIndex: parts[index]?.sceneIndex ?? null,
    started: playing || position > 0,
    rate,
    setRate,
  }
}

export type PartsPlayer = ReturnType<typeof usePartsPlayer>
