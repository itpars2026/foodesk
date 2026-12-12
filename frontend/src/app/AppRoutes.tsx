import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router'

import type { User } from '@/api/types'

const WeekPage = lazy(() => import('@/pages/WeekPage'))

const HistoryPage = lazy(() => import('@/pages/HistoryPage'))

const ReportPage = lazy(() => import('@/pages/ReportPage'))

const CatalogPage = lazy(() => import('@/pages/CatalogPage'))
const ProfilePage = lazy(() => import('@/pages/ProfilePage'))
const GroupsPage = lazy(() => import('@/pages/GroupsPage'))

export default function AppRoutes({
  user,
}: {
  user: User
}) {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          aria-live="polite"
          className="grid min-h-[220px] place-items-center rounded-xl border border-line bg-surface p-6 text-sm text-muted"
        >
          در حال بارگذاری صفحه…
        </div>
      }
    >
      <Routes>
      <Route path="/reservations" element={<WeekPage user={user} />} />
      <Route path="/history" element={<HistoryPage />} />
      <Route path="/profile" element={<ProfilePage user={user} />} />
      <Route path="/management/groups" element={<GroupsPage />} />
      <Route
        path="/reports"
        element={<ReportPage />}
      />
      <Route
        path="/catalog"
        element={<CatalogPage user={user} />}
      />
      <Route
        path="/menus"
        element={<Navigate to="/catalog" replace />}
      />
      <Route
        path="*"
        element={<Navigate to="/reservations" replace />}
      />
      </Routes>
    </Suspense>
  )
}
