import { voiceText as t } from '../i18n/voice'
import { clock } from '../listen'
import { usePartsPlayer, type Part, type PartsPlayer } from '../playback'

// A small player for a recording: play/pause, a progress bar across all its scenes that you can drag,
// the time, and speed 1× / 1.25×. Loads nothing until played.
export function AudioPlayer({ parts, label, large = false }: { parts: Part[]; label: string; large?: boolean }) {
  const player = usePartsPlayer(parts)
  return <PlayerBar player={player} label={label} large={large} />
}

// The controls alone, for a player made elsewhere (the listen-along view shares its player with the text).
export function PlayerBar({ player, label, large = false }: { player: PartsPlayer; label: string; large?: boolean }) {
  return (
    <div className={`flex items-center gap-3 ${large ? 'text-base' : 'text-sm'}`}>
      <button
        type="button"
        onClick={player.toggle}
        aria-label={player.playing ? t('pause') : label}
        className={`grid shrink-0 place-items-center rounded-full bg-stone-900 text-white hover:bg-stone-700 ${large ? 'h-14 w-14' : 'h-10 w-10'}`}
      >
        {player.playing ? (
          <svg viewBox="0 0 24 24" aria-hidden className={large ? 'h-6 w-6' : 'h-4 w-4'} fill="currentColor">
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden className={`${large ? 'h-6 w-6' : 'h-4 w-4'} translate-x-px`} fill="currentColor">
            <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
          </svg>
        )}
      </button>
      <input
        type="range"
        min={0}
        max={Math.max(1, player.total)}
        step={0.1}
        value={Math.min(player.position, player.total)}
        onChange={(e) => void player.seek(Number(e.target.value))}
        aria-label={label}
        className="min-w-0 flex-1 accent-stone-900"
      />
      <span className="shrink-0 tabular-nums text-stone-500">
        {clock(player.position)} / {clock(player.total)}
      </span>
      <button
        type="button"
        onClick={() => player.setRate(player.rate === 1 ? 1.25 : 1)}
        aria-label={`${t('speed')} ${player.rate}×`}
        className="shrink-0 rounded-full border border-stone-300 px-2 py-0.5 text-xs font-semibold tabular-nums text-stone-700 hover:border-stone-500"
      >
        {player.rate}×
      </button>
    </div>
  )
}
