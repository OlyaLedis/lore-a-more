import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Id } from '../../convex/_generated/dataModel'
import { editPath } from '../storyLinks'
import { IllustratorPicker } from './IllustratorPicker'
import { SeasonalToggle } from './ReaderActions'

// The admin's tools for one story, together in one amber panel (the colour of the "to review" badge), folded
// away until opened so the page reads like a reader's. Open or closed is remembered in this browser.
const KEY = 'storyplace.adminPanelOpen'

function remembered() {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function AdminPanel({ story }: { story: { _id: Id<'stories'>; code?: string; title: string; status: string } }) {
  const [open, setOpen] = useState(remembered)
  const toggle = () => {
    setOpen(!open)
    try {
      localStorage.setItem(KEY, open ? '0' : '1')
    } catch {
      // Not remembered.
    }
  }
  return (
    <section className="mt-4 rounded-xl border border-amber-300 bg-amber-50">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center gap-2 rounded-xl px-4 text-left text-sm font-semibold text-amber-950 hover:bg-amber-100"
      >
        <span aria-hidden className={`inline-block transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}>
          ▸
        </span>
        Admin
      </button>
      {open && (
        <div className="space-y-5 border-t border-amber-200 px-4 pb-4 pt-3">
          <Link
            to={editPath(story)}
            className="inline-flex min-h-10 items-center rounded-full bg-amber-400 px-4 text-sm font-semibold text-stone-900 hover:bg-amber-300"
          >
            Edit story
          </Link>
          <IllustratorPicker storyId={story._id} />
          {story.status === 'approved' && (
            <div>
              <h3 className="text-sm font-semibold text-amber-950">Seasonal Stories</h3>
              <div className="mt-2">
                <SeasonalToggle storyId={story._id} />
              </div>
            </div>
          )}
          <Link to="/admin/illustrators" className="block text-sm text-amber-900 underline underline-offset-4 hover:text-amber-950">
            Manage illustrators
          </Link>
        </div>
      )}
    </section>
  )
}
