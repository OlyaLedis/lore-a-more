import { useQuery } from 'convex/react'
import { Link } from 'react-router-dom'
import { api } from '../../convex/_generated/api'
import { storyPath } from '../storyLinks'

// For admins (Review): of the finished closing rituals, the share where the third apple fell, meaning the
// listener asked a question or talked about the story. From anonymous records only (convex/rituals.ts).
// Readers never see any of these numbers.
export function RitualStats() {
  const stats = useQuery(api.rituals.shareOfYes)
  if (!stats) return null
  const percent = (share: number) => `${Math.round(share * 100)}%`
  return (
    <section aria-labelledby="ritual-stats">
      <h2 id="ritual-stats" className="mt-10 text-lg font-semibold">
        The third apple
      </h2>
      <p className="mt-1 text-sm text-stone-500">
        Of the closing rituals finished, how often the teller answered “Yes, we talked”. Anonymous: no reader, device, or
        place is recorded.
      </p>
      {stats.overall.rituals === 0 ? (
        <p className="mt-3 text-stone-600">No rituals finished yet.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[22rem] text-left text-sm">
            <thead className="text-stone-500">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Story</th>
                <th className="py-1.5 pr-3 text-right font-medium">Talked</th>
                <th className="py-1.5 text-right font-medium">Rituals</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              <tr className="font-semibold">
                <td className="py-2 pr-3">All stories</td>
                <td className="py-2 pr-3 text-right tabular-nums">{percent(stats.overall.share)}</td>
                <td className="py-2 text-right tabular-nums">{stats.overall.rituals}</td>
              </tr>
              {stats.stories.map((s) => (
                <tr key={s.storyId}>
                  <td className="py-2 pr-3">
                    <Link to={storyPath({ _id: s.storyId, code: s.code, title: s.title })} className="font-serif hover:underline">
                      {s.title}
                    </Link>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{percent(s.share)}</td>
                  <td className="py-2 text-right tabular-nums">{s.rituals}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
