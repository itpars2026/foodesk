import { Navigate } from 'react-router'

import { normalizePath } from './app/routePaths'
import { useAppSession } from './app/useAppSession'
import AuthenticatedApp from './app/AuthenticatedApp'

import LoginScreen from './pages/LoginPage'
import PasswordScreen from './pages/PasswordPage'

export default function App() {
  const {
    location,
    navigate,
    user,
    booting,
    loginError,
    logoutError,
    pendingPath,
    handleLogin,
    requestPasswordChange,
    handlePasswordChanged,
    handleLogout,
  } = useAppSession()

  if (booting) {
    return (
      <div
        className="grid min-h-svh place-items-center text-muted"
        aria-live="polite"
      >
        در حال بررسی نشست کاربری…
      </div>
    )
  }

  if (!user) {
    const path = normalizePath(location.pathname)

    if (path !== '/login') {
      return (
        <Navigate
          to="/login"
          replace
          state={{ from: path }}
        />
      )
    }

    return (
      <LoginScreen
        initialError={loginError}
        onSubmit={handleLogin}
      />
    )
  }

  if (user.must_change_password) {
    return <PasswordScreen
        onRequest={requestPasswordChange}
        onSuccess={handlePasswordChanged}
      />
  }

  return (
    <AuthenticatedApp
      user={user}
      location={location}
      navigate={navigate}
      pendingPath={pendingPath}
      logoutError={logoutError}
      handleLogout={handleLogout}
    />
  )
}
