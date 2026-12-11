import { useId, useRef, useState } from 'react'

// A story picture with a short animation of it (a picture's `video`). The still picture is shown exactly
// as any other picture (same size, same blending into the page), with a quiet line under it in the
// picture's own words: "Tap the picture to see the giant’s shadow". Tapping the picture fades the video
// in over the still; it plays once, silently, and fades back to the still at the end, when the line says
// "Tap the picture to see it again". No autoplay, no browser controls, nothing drawn over the picture.
// The video sits on top of the still at the still's size, so nothing on the page moves; it should have
// the still's shape and begin with the same view. (A tap plays it, so this picture doesn't open larger
// on a tap; reading mode's "View larger" button still does.)
//
// Use it for any picture with an animation: give the still as `poster`, the video as `video`, and the
// words after "Tap the picture to" as `label`.

// How long the video fades in over the still, and back out at the end.
const FADE_MS = 400

type State = 'still' | 'loading' | 'playing' | 'ended'

export function AnimatedIllustration({
  poster,
  video,
  alt,
  maxHeight,
  label = 'see it move',
  multiply = true,
  dark = false,
  className = '',
}: {
  // The still picture: shown until play, and again after the end.
  poster: string
  // The animation: a silent video of the same shape as the still.
  video: string
  // Describes the picture for readers who can't see it.
  alt: string
  // The tallest the picture may be, as a CSS length ("28rem", "60vh").
  maxHeight: string
  // What a tap shows, written for each picture: "see the giant’s shadow".
  label?: string
  // Multiplies the picture onto the page (see Illustration); off on a dark page.
  multiply?: boolean
  // Reading mode's dark page: the line under the picture in its dark colour.
  dark?: boolean
  // For the button that is the picture (its focus ring).
  className?: string
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const hintId = useId()
  const [state, setState] = useState<State>('still')
  const blend = multiply ? 'mix-blend-multiply' : ''

  const play = () => {
    const el = ref.current
    if (!el || state === 'loading' || state === 'playing') return
    el.currentTime = 0
    setState('loading')
    // Muted and inline, so phones allow it to play on a tap.
    el.play().catch(() => setState('still'))
  }

  const hint = `Tap the picture to ${state === 'ended' ? 'see it again' : label}`

  return (
    // As wide as the picture, so the line under it starts at the picture's left edge.
    <div className="mx-auto w-fit max-w-full">
      <button
        type="button"
        onClick={play}
        aria-label={alt}
        aria-describedby={hintId}
        className={`block w-full overflow-hidden rounded-2xl ${state === 'loading' ? 'cursor-wait' : ''} ${className}`}
      >
        {/* The still exactly as a plain picture shows it; the video lies over it at the same size. */}
        <span className="relative inline-block align-top">
          <img src={poster} alt="" draggable={false} className={`block w-auto ${blend}`} style={{ maxHeight }} />
          <video
            ref={ref}
            src={video}
            poster={poster}
            muted
            playsInline
            preload="none"
            disablePictureInPicture
            aria-hidden
            tabIndex={-1}
            onPlaying={() => setState('playing')}
            onEnded={() => setState('ended')}
            className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity ease-out motion-reduce:transition-none ${blend} ${
              state === 'playing' ? 'opacity-100' : 'opacity-0'
            }`}
            style={{ transitionDuration: `${FADE_MS}ms` }}
          />
        </span>
      </button>
      {/* Stays in place while the video plays, so the text below never moves. */}
      <p id={hintId} className={`mt-2.5 text-[0.9375rem] ${dark ? 'text-stone-400' : 'text-stone-600'}`}>
        {hint}
      </p>
    </div>
  )
}
