import { useRef, useState, type MouseEvent } from 'react'
import flag from '../../assets/flag_clean.png'
import { FLAG_TEXT, HOLES } from './flagShotsText'
import type { InsertProps } from './registry'

// The weathervane flag from "The Nine in the Weathervane": each tap shoots one hole, in the order of
// assets/holes.json, until the holes make a 9; then "Again" clears it. A short "bang" sound (made in the
// browser, no sound file) and a small shake; no animation for readers who turn motion off. Its words
// follow the story's language (flagShotsText.ts).

const holeFiles = import.meta.glob<string>('../../assets/hole*.png', { eager: true, import: 'default' })
const holeUrl = (file: string) => holeFiles[`../../assets/${file}`]

let audio: AudioContext | null = null
function bang() {
  try {
    audio ??= new AudioContext()
    const length = audio.sampleRate * 0.25
    const buffer = audio.createBuffer(1, length, audio.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 4)
    const source = audio.createBufferSource()
    const filter = audio.createBiquadFilter()
    const gain = audio.createGain()
    filter.type = 'lowpass'
    filter.frequency.value = 900
    gain.gain.value = 0.9
    source.buffer = buffer
    source.connect(filter).connect(gain).connect(audio.destination)
    source.start()
  } catch {
    // No sound on this device.
  }
  navigator.vibrate?.(30)
}

type Bang = { id: number; x: number; y: number }

export function FlagShots({ language, dark = false }: InsertProps) {
  const text = FLAG_TEXT[language]
  const [shots, setShots] = useState(0)
  const [bangs, setBangs] = useState<Bang[]>([])
  const [shake, setShake] = useState(0)
  const flagRef = useRef<HTMLButtonElement>(null)
  const done = shots >= HOLES.length

  function shoot(e: MouseEvent<HTMLButtonElement>) {
    if (done) return
    const box = e.currentTarget.getBoundingClientRect()
    // A keyboard press has no pointer position: the bang shows in the middle.
    const x = e.detail === 0 ? box.width / 2 : e.clientX - box.left
    const y = e.detail === 0 ? box.height / 2 : e.clientY - box.top
    const id = Date.now() + Math.random()
    setBangs((list) => [...list, { id, x, y }])
    setTimeout(() => setBangs((list) => list.filter((b) => b.id !== id)), 650)
    setShots((n) => n + 1)
    setShake((n) => n + 1)
    bang()
  }

  function again() {
    setShots(0)
    setBangs([])
    flagRef.current?.focus()
  }

  return (
    <div lang={language} className={`flex flex-col items-center gap-3 font-serif ${dark ? 'text-stone-200' : 'text-[#5a2e17]'}`}>
      <p aria-hidden={shots > 0} className="min-h-7 text-xl tracking-widest">
        {shots === 0 ? text.tap : '●'.repeat(shots) + '○'.repeat(HOLES.length - shots)}
      </p>
      <button
        ref={flagRef}
        type="button"
        onClick={shoot}
        aria-label={text.tap}
        aria-disabled={done}
        className={`relative aspect-square w-full max-w-[420px] touch-manipulation select-none rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 ${
          dark ? 'focus-visible:outline-stone-100' : 'focus-visible:outline-stone-900'
        } ${done ? 'cursor-default' : 'cursor-crosshair'}`}
      >
        <span key={shake} className={`absolute inset-0 block ${shake ? 'flag-shake' : ''}`}>
          <img src={flag} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" />
          {HOLES.slice(0, shots).map((hole, i) => (
            <img
              key={i}
              src={holeUrl(hole.f)}
              alt=""
              draggable={false}
              className="flag-hole pointer-events-none absolute"
              style={{ left: `${hole.x}%`, top: `${hole.y}%`, width: `${hole.w}%` }}
            />
          ))}
        </span>
        {bangs.map((b) => (
          <span
            key={b.id}
            aria-hidden
            className={`flag-bang pointer-events-none absolute whitespace-nowrap text-[28px] font-bold ${dark ? 'text-stone-100' : 'text-[#2b1408]'}`}
            style={{ left: b.x, top: b.y }}
          >
            {text.bam}
          </span>
        ))}
      </button>
      {done && (
        <button
          type="button"
          onClick={again}
          className={`min-h-11 rounded-full border-2 px-6 text-lg ${
            dark ? 'border-stone-300 text-stone-100 hover:bg-stone-800' : 'border-[#b24d1f] bg-[#fff8ee] text-[#b24d1f] hover:bg-white'
          }`}
        >
          {text.again}
        </button>
      )}
    </div>
  )
}
