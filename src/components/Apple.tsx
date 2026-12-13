// One apple picture, empty or fallen. The pictures are two files, so hand-drawn artwork can replace them
// without touching any code: public/apples/apple-empty.svg and public/apples/apple-full.svg (any size;
// they're drawn square, so a square drawing fits best).
//
// The fallen apple fades in over the empty one, gently, and not at all for readers who turn motion off.

export const APPLE_EMPTY = '/apples/apple-empty.svg'
export const APPLE_FULL = '/apples/apple-full.svg'

export function Apple({ full, size = 64, className = '' }: { full: boolean; size?: number; className?: string }) {
  return (
    <span aria-hidden className={`relative inline-block shrink-0 ${className}`} style={{ width: size, height: size }}>
      <img src={APPLE_EMPTY} alt="" draggable={false} className="absolute inset-0 h-full w-full object-contain" />
      <img
        src={APPLE_FULL}
        alt=""
        draggable={false}
        className={`absolute inset-0 h-full w-full object-contain transition duration-500 ease-out motion-reduce:transition-none ${
          full ? 'scale-100 opacity-100' : 'scale-90 opacity-0'
        }`}
      />
    </span>
  )
}
