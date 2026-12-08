import { Navigate } from 'react-router'

import type { User } from '@/api/types'
import MainShell from '@/components/layout/MainShell'

import { SessionQueryProvider } from './sessionQueryProvider'
import { canSeeReport, canAccessCatalog } from './permissions'
import {
  normalizePath,
  pageFromPath,
  routeFor,
  permittedPath,
} from './routePaths'
import { requestedDestination } from './loginDestination'
import type { useAppSession } from './useAppSession'
import AppRoutes from './AppRoutes'

type AuthenticatedAppProps = Pick<
  ReturnType<typeof useAppSession>,
  | 'location'
  | 'navigate'
  | 'pendingPath'
  | 'logoutError'
  | 'handleLogout'
> & {
  user: User
}

export default function AuthenticatedApp({
  user,
  location,
  navigate,
  pendingPath,
  logoutError,
  handleLogout,
}: AuthenticatedAppProps) {
  const pathname = normalizePath(location.pathname)
  const currentPage = pageFromPath(pathname)

  if (pathname === '/login') {
    return (
      <Navigate
        to={permittedPath(requestedDestination(pendingPath), user)}
        replace
      />
    )
  }

  if (pathname === '/') {
    return <Navigate to="/reservations" replace />
  }

  if (
    pathname === '/management/groups' &&
    !user.is_superuser
  ) {
    return <Navigate to="/reservations" replace />
  }

  if (
    pathname === '/reports' &&
    !canSeeReport(user)
  ) {
    return <Navigate to="/reservations" replace />
  }

  if (
    (pathname === '/catalog' || pathname === '/menus') &&
    !canAccessCatalog(user)
  ) {
    return <Navigate to="/reservations" replace />
  }

  return (
    <SessionQueryProvider userId={user.id}>
      <MainShell
        user={user}
        page={currentPage}
        onNavigate={(page) => navigate(routeFor(page))}
        onLogout={handleLogout}
      >
        {logoutError && (
          <p
            role="alert"
            className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            {logoutError}
          </p>
        )}
        <AppRoutes user={user} />
      </MainShell>
    </SessionQueryProvider>
  )
}
