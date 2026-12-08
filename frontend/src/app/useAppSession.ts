import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'

import {
  ApiError,
  SESSION_EXPIRED_EVENT,
  advanceApiSessionGeneration,
} from '@/api/client'
import {
  changePassword,
  getSession,
  login,
  logout,
} from '@/api/endpoints'
import type { User } from '@/api/types'
import { getApiMessage } from '@/utils/errors'

import { normalizePath, permittedPath } from './routePaths'
import {
  validDestination,
  saveDestination,
  requestedDestination,
  clearDestination,
} from './loginDestination'

export function useAppSession() {
  const location = useLocation()
  const navigate = useNavigate()

  const lifecycleRef = useRef({
    mounted: false,
    generation: 0,
    handlerGeneration: 0,
    operation: null as symbol | null,
    operationGeneration: 0,
    user: null as User | null,
  })

  const bootstrapRef = useRef<
    ReturnType<typeof getSession> | null
  >(null)

  useEffect(() => {
    const lifecycle = lifecycleRef.current

    lifecycle.mounted = true

    return () => {
      lifecycle.mounted = false
      lifecycle.generation += 1
      lifecycle.operation = null
    }
  }, [])

  function beginOperation(): symbol | null {
    const lifecycle = lifecycleRef.current

    if (!lifecycle.mounted || lifecycle.operation !== null) {
      return null
    }

    const token = Symbol('authentication-operation')

    lifecycle.operation = token
    lifecycle.operationGeneration = lifecycle.handlerGeneration

    return token
  }

  function isCurrentOperation(token: symbol): boolean {
    const lifecycle = lifecycleRef.current

    return (
      lifecycle.mounted &&
      lifecycle.operation === token &&
      lifecycle.operationGeneration === lifecycle.handlerGeneration
    )
  }

  function finishOperation(token: symbol): void {
    const lifecycle = lifecycleRef.current

    if (lifecycle.operation === token) {
      lifecycle.operation = null
    }
  }

  const [user, setUser] = useState<User | null>(null)
  const [handlerGeneration, setHandlerGeneration] = useState(0)

  function isCurrentHandler(): boolean {
    const lifecycle = lifecycleRef.current

    return (
      lifecycle.mounted &&
      lifecycle.handlerGeneration === handlerGeneration &&
      lifecycle.user === user
    )
  }
  const [booting, setBooting] = useState(true)
  const [loginError, setLoginError] = useState('')
  const [logoutError, setLogoutError] = useState('')

  const [pendingPath, setPendingPath] = useState(() => {
    const path = normalizePath(location.pathname)
    const state = location.state as { from?: unknown } | null

    return (
      (path !== '/login' && validDestination(path)) ||
      validDestination(state?.from) ||
      requestedDestination('/reservations')
    )
  })

  useEffect(() => {
    let alive = true

    const lifecycle = lifecycleRef.current
    const generation = lifecycle.generation

    function canApplyBootstrap(): boolean {
      return (
        alive &&
        lifecycle.mounted &&
        lifecycle.generation === generation
      )
    }

    bootstrapRef.current ??= getSession()

    bootstrapRef.current
      .then((session) => {
        if (!canApplyBootstrap()) return

        if ('authenticated' in session) {
          lifecycleRef.current.user = null
          setUser(null)
          return
        }

        const authenticatedUser = { ...session }
        lifecycleRef.current.user = authenticatedUser
        setUser(authenticatedUser)
      })
      .catch((error: unknown) => {
        if (!canApplyBootstrap()) return

        lifecycleRef.current.user = null
        setUser(null)

        if (
          error instanceof ApiError &&
          error.status !== 401 &&
          error.status !== 403
        ) {
          setLoginError(error.message)
        }
      })
      .finally(() => {
        if (canApplyBootstrap()) setBooting(false)
      })

    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    function handleSessionExpired() {
      const lifecycle = lifecycleRef.current

      if (!lifecycle.mounted) return

      lifecycle.generation += 1

      // Invalidate the response without releasing the HTTP lock.
      lifecycle.handlerGeneration += 1
      setHandlerGeneration(lifecycle.handlerGeneration)

      advanceApiSessionGeneration()
      setBooting(false)

      const path = normalizePath(window.location.pathname)

      const destination =
        path === '/login'
          ? requestedDestination('/reservations')
          : validDestination(path) ?? '/reservations'

      saveDestination(destination)
      setPendingPath(destination)
      setLoginError('نشست شما منقضی شده است. دوباره وارد شوید.')
      lifecycleRef.current.user = null
      setUser(null)
    }

    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired)

    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired)
    }
  }, [])

  useEffect(() => {
    if (
      booting ||
      user ||
      normalizePath(location.pathname) !== '/login'
    ) {
      return
    }

    const state = location.state as { from?: unknown } | null
    const destination = validDestination(state?.from)

    if (destination) {
      saveDestination(destination)
    }

    // Remove legacy query parameters without using them as redirects.
    if (location.search) {
      navigate('/login', {
        replace: true,
        state: location.state,
      })
    }
  }, [
    booting,
    user,
    location.pathname,
    location.search,
    location.state,
    navigate,
  ])

  async function handleLogin(username: string, password: string) {
    if (booting || user || !isCurrentHandler()) return

    const lifecycle = lifecycleRef.current

    if (
      lifecycle.operation !== null &&
      lifecycle.operationGeneration !== lifecycle.handlerGeneration
    ) {
      setLoginError(
        'عملیات قبلی حساب هنوز پایان نیافته است. دوباره تلاش کنید.',
      )
      return
    }

    const token = beginOperation()

    if (token === null) return

    setLoginError('')

    try {
      const session = await login(username, password)

      if (!isCurrentOperation(token)) return

      lifecycleRef.current.handlerGeneration += 1
      setHandlerGeneration(lifecycleRef.current.handlerGeneration)

      advanceApiSessionGeneration()
      const authenticatedUser = { ...session }
      lifecycleRef.current.user = authenticatedUser
      setUser(authenticatedUser)

      if (session.must_change_password) {
        return
      }

      const destination = requestedDestination(pendingPath)
      clearDestination()

      navigate(
        permittedPath(destination, session),
        { replace: true }
      )
    } catch (error) {
      if (!isCurrentOperation(token)) return

      setLoginError(getApiMessage(error))
    } finally {
      finishOperation(token)
    }
  }

  async function requestPasswordChange(
    oldPassword: string,
    newPassword: string,
    confirm: string,
  ): Promise<User | null> {
    if (
      booting ||
      !user?.must_change_password ||
      !isCurrentHandler()
    ) {
      return null
    }

    const token = beginOperation()

    if (token === null) return null

    try {
      const session = await changePassword(
        oldPassword,
        newPassword,
        confirm,
      )

      if (!isCurrentOperation(token)) return null

      if (
        session.id !== user.id ||
        session.must_change_password
      ) {
        throw new Error(
          'تکمیل تغییر رمز عبور تأیید نشد.',
        )
      }

      return session
    } catch (error) {
      if (!isCurrentOperation(token)) return null

      throw error
    } finally {
      finishOperation(token)
    }
  }

  async function handlePasswordChanged(session: User) {
    const lifecycle = lifecycleRef.current

    if (
      !isCurrentHandler() ||
      lifecycle.operation !== null ||
      !user?.must_change_password ||
      lifecycle.user !== user ||
      session.id !== user.id ||
      session.must_change_password
    ) {
      return
    }

    const destination = requestedDestination(pendingPath)

    lifecycle.handlerGeneration += 1
    setHandlerGeneration(lifecycle.handlerGeneration)

    advanceApiSessionGeneration()
    const authenticatedUser = { ...session }
    lifecycleRef.current.user = authenticatedUser
    setUser(authenticatedUser)
    clearDestination()

    navigate(
      permittedPath(destination, session),
      { replace: true }
    )
  }

  async function handleLogout() {
    if (booting || !user || !isCurrentHandler()) return

    const token = beginOperation()

    if (token === null) return

    setLogoutError('')

    try {
      try {
        await logout()

        if (!isCurrentOperation(token)) return

        lifecycleRef.current.handlerGeneration += 1
        setHandlerGeneration(lifecycleRef.current.handlerGeneration)

        advanceApiSessionGeneration()
      } catch (error) {
        if (!isCurrentOperation(token)) return

        setLogoutError(
          `خروج از حساب انجام نشد. ${getApiMessage(error)}`
        )
        return
      }

      const path = normalizePath(location.pathname)
      const destination = path === '/login' ? pendingPath : path

      saveDestination(destination)
      setPendingPath(destination)
      lifecycleRef.current.user = null
      setUser(null)
      setLoginError('')
      navigate('/login', { replace: true })
    } finally {
      finishOperation(token)
    }
  }

  return {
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
  }
}
