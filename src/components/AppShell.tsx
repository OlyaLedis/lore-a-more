import { useQuery } from 'convex/react'
import { useBasketMigration } from '../useBasketMigration'
import type { ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import logoMark from '../assets/logo-mark.svg'
import { useRecordPages } from '../backLink'
import { api } from '../../convex/_generated/api'
import { useSelectedPlace } from '../selectedPlace'
import { HomeIcon, LibraryIcon, MapIcon, PlusIcon, SearchIcon } from './Icons'
import { MapStatusBar, MapStatusProvider } from './MapStatusBar'

const tabs = [
  { to: '/', label: 'Home', Icon: HomeIcon, end: true },
  { to: '/map', label: 'Map', Icon: MapIcon, end: false },
  { to: '/library', label: 'Library', Icon: LibraryIcon, end: false },
]

// Until a place is chosen, Home is a clean opening screen: the logo, the place search, and the header's
// account controls (Sign In, or Add a Story and the avatar), with no tabs and no bottom bar. Choosing a
// place, by search or Use My Location, opens the app. Signing in is separate and never required.
function useOpeningScreen() {
  const { place } = useSelectedPlace()
  const { pathname } = useLocation()
  return pathname === '/' && !place
}

export function AppShell({ children }: { children: ReactNode }) {
  useRecordPages()
  // Saved stories from before the basket move into "To tell" on this phone, once.
  useBasketMigration()
  const opening = useOpeningScreen()
  // The Map tab gives the map as much of the screen as it can: little padding, and on phones the map
  // runs under the floating tab bar instead of stopping above it.
  const onMap = useLocation().pathname === '/map'
  const padding = onMap ? 'pt-3 pb-0 md:pb-4 md:pt-4' : `pt-4 md:pb-16 md:pt-10 ${opening ? 'pb-8' : 'pb-32'}`
  return (
    <MapStatusProvider>
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <TopBar opening={opening} />
      {/* Bottom padding keeps content clear of the floating tab bar on phones. */}
      <main className={`mx-auto max-w-5xl px-4 sm:px-6 ${padding}`}>{children}</main>
      {!opening && <BottomBar onMap={onMap} />}
    </div>
    </MapStatusProvider>
  )
}

function TopBar({ opening }: { opening: boolean }) {
  const me = useQuery(api.users.me)
  // Admins only: recordings waiting for review, as a small badge linking to the moderation screen.
  const pending = useQuery(api.recordings.pendingCount, me?.isAdmin ? {} : 'skip')
  const location = useLocation()
  // Signing in returns here, including any query string.
  const here = location.pathname + location.search
  return (
    <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-stone-50/85 backdrop-blur">
      {/* Coordinates of whatever place is on screen; empty (hidden) on pages without one. */}
      <MapStatusBar />
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
        {/* The logo's boot-shaped "L" alone (src/assets/logo-mark.svg: its shapes copied from logo.svg), linking
            Home. The opening screen shows the whole logo large instead, so here it keeps its place but isn't shown. */}
        <Link
          to="/"
          aria-hidden={opening || undefined}
          tabIndex={opening ? -1 : undefined}
          className={`-my-1 shrink-0 ${opening ? 'invisible' : ''} rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-orange-600`}
        >
          <img src={logoMark} alt="Lore-a-More, home" className="h-11 w-auto" />
        </Link>

        <nav aria-label="Main" className={opening ? 'hidden' : 'hidden items-center gap-1 md:flex'}>
          {[...tabs, { to: '/search', label: 'Search', Icon: SearchIcon, end: false }].map(({ to, label, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `rounded-full px-4 py-2 text-sm font-medium transition ${
                  isActive ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-200/60 hover:text-stone-900'
                }`
              }
            >
              {label}
            </NavLink>
          ))}
          {me?.isAdmin && (
            <NavLink
              to="/review"
              className={({ isActive }) =>
                `rounded-full px-4 py-2 text-sm font-medium ${
                  isActive ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-200/60'
                }`
              }
            >
              Review
            </NavLink>
          )}
        </nav>

        <div className="flex items-center gap-3">
          {pending ? (
            <Link
              to="/review#recordings"
              aria-label={pending === 1 ? '1 recording waiting for review' : `${pending} recordings waiting for review`}
              title="Recordings waiting for review"
              className="inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-full bg-amber-400 px-2.5 text-sm font-bold text-stone-900 hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
            >
              {pending}
              <span className="hidden font-semibold sm:inline">to review</span>
            </Link>
          ) : null}
          {/* Signed in only: a quiet secondary action, since visitors mainly come to read. */}
          {me && (
            <Link
              to="/write"
              className="flex items-center gap-1 rounded-full border border-stone-300 bg-white px-3 py-1.5 text-[13px] font-medium text-stone-700 hover:border-stone-500 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900 sm:text-sm"
            >
              <PlusIcon className="h-3.5 w-3.5" />
              Add a Story
            </Link>
          )}
          {me === undefined ? (
            <span className="h-9 w-9" />
          ) : me === null ? (
            location.pathname === '/signin' ? null : (
              <Link
                to="/signin"
                state={{ from: here }}
                className="inline-flex h-10 items-center rounded-full border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-800 hover:border-stone-500 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
              >
                Sign In
              </Link>
            )
          ) : (
            <NavLink
              to="/account"
              aria-label={`Account (${me.email ?? 'signed in'})`}
              title={me.email}
              className={({ isActive }) =>
                `flex h-9 w-9 items-center justify-center rounded-full text-sm font-semibold text-white ring-offset-2 ring-offset-stone-50 ${
                  isActive ? 'bg-stone-900 ring-2 ring-stone-900' : 'bg-stone-700 hover:bg-stone-900'
                }`
              }
            >
              {initials(me.email)}
            </NavLink>
          )}
        </div>
      </div>
    </header>
  )
}

// Phone navigation: Home, Map, and Library in one slim bar, and Search in its own circle beside it.
// On the Map tab the circle is left out: the map has its own search.
function BottomBar({ onMap }: { onMap: boolean }) {
  const surface = 'border border-stone-200/80 bg-white/90 shadow-md shadow-stone-900/5 backdrop-blur'
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden">
      <div className={`mx-auto flex items-center gap-2 ${onMap ? 'max-w-[17rem]' : 'max-w-sm'}`}>
        <nav aria-label="Main" className={`grid flex-1 grid-cols-3 rounded-full p-1 ${surface}`}>
          {tabs.map(({ to, label, Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex flex-col items-center gap-px rounded-full py-1 text-[10px] font-medium transition ${
                  isActive ? 'bg-orange-50 text-orange-700' : 'text-stone-500 hover:text-stone-900'
                }`
              }
            >
              <Icon className="h-5 w-5" />
              {label}
            </NavLink>
          ))}
        </nav>
        {!onMap && (
        <NavLink
          to="/search"
          aria-label="Search"
          className={({ isActive }) =>
            `flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${surface} ${
              isActive ? 'text-orange-700 ring-2 ring-orange-600' : 'text-stone-600'
            }`
          }
        >
          <SearchIcon className="h-5 w-5" />
        </NavLink>
        )}
      </div>
    </div>
  )
}

// "olga.ledis@…" → "OL", "sam@…" → "SA". Accounts only have an email, so initials come from it.
function initials(email: string | undefined) {
  const name = (email ?? '?').split('@')[0]
  const parts = name.split(/[._\-+]+/).filter(Boolean)
  const letters = parts.length >= 2 ? parts[0][0] + parts[1][0] : name.slice(0, 2)
  return letters.toUpperCase() || '?'
}
