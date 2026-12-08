import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'

import { getApiMessage } from '@/utils/errors'

type LoginSubmit = (
  username: string,
  password: string,
) => Promise<void>

export function useLoginForm(
  initialError: string,
  onSubmit: LoginSubmit,
) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const lifecycleRef = useRef({
    mounted: false,
    operation: null as symbol | null,
  })

  useEffect(() => {
    const lifecycle = lifecycleRef.current

    lifecycle.mounted = true

    return () => {
      lifecycle.mounted = false
      lifecycle.operation = null
    }
  }, [])

  function isCurrentOperation(token: symbol): boolean {
    const lifecycle = lifecycleRef.current

    return (
      lifecycle.mounted &&
      lifecycle.operation === token
    )
  }

  async function submit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault()

    const lifecycle = lifecycleRef.current

    if (
      !lifecycle.mounted ||
      lifecycle.operation !== null
    ) {
      return
    }

    const normalizedUsername = username.trim()

    if (!normalizedUsername || !password) {
      setError('کد پرسنلی و رمز عبور را وارد کنید.')
      return
    }

    const token = Symbol('login-form-submission')

    lifecycle.operation = token

    setBusy(true)
    setError('')

    try {
      await onSubmit(normalizedUsername, password)
    } catch (submitError) {
      if (!isCurrentOperation(token)) return

      setError(getApiMessage(submitError))
    } finally {
      if (isCurrentOperation(token)) {
        lifecycle.operation = null
        setBusy(false)
      }
    }
  }

  return {
    username,
    setUsername,
    password,
    setPassword,
    showPassword,
    setShowPassword,
    error,
    setError,
    displayedError: error || initialError,
    busy,
    submit,
  }
}
