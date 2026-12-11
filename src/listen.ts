// Small helpers for recordings (convex/recordings.ts).

// The public page a recording's share link and postcard QR code open (S6).
export const listenUrl = (shareSlug: string) => `${window.location.origin}/listen/${shareSlug}`

// 125 seconds → "2:05".
export function clock(sec: number) {
  const s = Math.max(0, Math.floor(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
