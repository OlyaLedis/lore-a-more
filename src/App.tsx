import { lazy, Suspense, type ReactNode } from 'react'
import { Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { RequireAdmin, RequireAuth } from './components/RequireAuth'
import Account from './pages/Account'
import { AdminIllustrator, AdminIllustrators } from './pages/AdminIllustrators'
import { GlossaryPage, TranslationEditor, TranslationsOverview } from './pages/AdminTranslations'
import IllustratorPage from './pages/IllustratorPage'
import ListenPage from './pages/ListenPage'
import MyRecordings from './pages/MyRecordings'
import RecordPage from './pages/RecordPage'
import StoryVoices from './pages/StoryVoices'
import IllustratorsPage from './pages/IllustratorsPage'
import Feed from './pages/Feed'
import Home from './pages/Home'
import Library from './pages/Library'
import FeltMapPage from './pages/FeltMapPage'
import MapPage from './pages/MapPage'
import MyStories from './pages/MyStories'
import PlaceAll from './pages/PlaceAll'
import ReadPage from './pages/ReadPage'
import Review from './pages/Review'
import Search from './pages/Search'
import SignIn from './pages/SignIn'
import StoryPage from './pages/StoryPage'
import Submit, { EditStory } from './pages/Submit'

// Reading and form pages keep a comfortable line length inside the wider discovery layout.
function Narrow({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-2xl">{children}</div>
}

// The postcard builder brings the PDF and QR code libraries, so it loads only when opened.
const PostcardBuilder = lazy(() => import('./pages/PostcardBuilder'))

export default function App() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/new" element={<Feed />} />
        <Route path="/place/:category" element={<PlaceAll />} />
        <Route path="/library" element={<Library />} />
        <Route path="/search" element={<Search />} />
        <Route path="/map" element={<MapPage />} />
        {/* The Felt version of the map, kept alongside ours to compare. */}
        <Route path="/map2" element={<FeltMapPage />} />
        <Route path="/signin" element={<Narrow><SignIn /></Narrow>} />
        <Route path="/story/:id" element={<Narrow><StoryPage /></Narrow>} />
        {/* /story/<code>/<title>: the title part is only for people (see storyLinks.ts). */}
        <Route path="/story/:id/:slug" element={<Narrow><StoryPage /></Narrow>} />
        {/* Full-screen; drawn above the app's bars. */}
        <Route path="/story/:id/read" element={<ReadPage />} />
        <Route path="/story/:id/voices" element={<Narrow><StoryVoices /></Narrow>} />
        <Route
          path="/story/:id/record"
          element={
            <RequireAuth>
              <Narrow>
                <RecordPage />
              </Narrow>
            </RequireAuth>
          }
        />
        <Route
          path="/recordings"
          element={
            <RequireAuth>
              <Narrow>
                <MyRecordings />
              </Narrow>
            </RequireAuth>
          }
        />
        <Route
          path="/recordings/:id/postcard"
          element={
            <RequireAuth>
              <Narrow>
                <Suspense fallback={<p className="text-stone-500">Loading…</p>}>
                  <PostcardBuilder />
                </Suspense>
              </Narrow>
            </RequireAuth>
          }
        />
        <Route
          path="/admin/translations"
          element={
            <RequireAuth>
              <RequireAdmin>
                <Narrow>
                  <TranslationsOverview />
                </Narrow>
              </RequireAdmin>
            </RequireAuth>
          }
        />
        <Route
          path="/admin/translations/:id/:lang"
          element={
            <RequireAuth>
              <RequireAdmin>
                <div className="mx-auto max-w-5xl">
                  <TranslationEditor />
                </div>
              </RequireAdmin>
            </RequireAuth>
          }
        />
        <Route
          path="/admin/glossary"
          element={
            <RequireAuth>
              <RequireAdmin>
                <Narrow>
                  <GlossaryPage />
                </Narrow>
              </RequireAdmin>
            </RequireAuth>
          }
        />
        <Route path="/listen/:slug" element={<ListenPage />} />
        <Route
          path="/write"
          element={
            <RequireAuth>
              <Narrow>
                <Submit />
              </Narrow>
            </RequireAuth>
          }
        />
        <Route
          path="/story/:id/edit"
          element={
            <RequireAuth>
              <Narrow>
                <EditStory />
              </Narrow>
            </RequireAuth>
          }
        />
        <Route
          path="/account"
          element={
            <RequireAuth>
              <Account />
            </RequireAuth>
          }
        />
        <Route
          path="/mine"
          element={
            <RequireAuth>
              <Narrow>
                <MyStories />
              </Narrow>
            </RequireAuth>
          }
        />
        <Route
          path="/review"
          element={
            <RequireAuth>
              <RequireAdmin>
                <Narrow>
                  <Review />
                </Narrow>
              </RequireAdmin>
            </RequireAuth>
          }
        />
        <Route path="/illustrator/:slug" element={<IllustratorPage />} />
        <Route path="/illustrators" element={<IllustratorsPage />} />
        <Route
          path="/admin/illustrators"
          element={
            <RequireAuth>
              <RequireAdmin>
                <Narrow>
                  <AdminIllustrators />
                </Narrow>
              </RequireAdmin>
            </RequireAuth>
          }
        />
        <Route
          path="/admin/illustrators/:id"
          element={
            <RequireAuth>
              <RequireAdmin>
                <AdminIllustrator />
              </RequireAdmin>
            </RequireAuth>
          }
        />
        <Route path="*" element={<p className="text-stone-500">Page not found.</p>} />
      </Routes>
    </AppShell>
  )
}
