import { useState } from 'react'
import type { FormEvent } from 'react'

import {
  api,
  advanceApiSessionGeneration,
} from '@/api/client'

import type { User } from '@/api/types'
import { getApiMessage } from '@/utils/errors'
import { isNumericOnlyPassword } from '@/utils/password'

import type {
  useProfileSubmissionGuard,
} from './useProfileSubmissionGuard'

type SubmissionGuard = ReturnType<typeof useProfileSubmissionGuard>

export function usePasswordChange(
  guard: SubmissionGuard,
) {
  const { scope, canUpdateUI, beginSubmission } = guard

  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [passwordError, setPasswordError] = useState('')
  const [passwordSuccess, setPasswordSuccess] = useState('')

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (passwordBusy) return

    if (isNumericOnlyPassword(newPassword)) {
      setPasswordError('رمز عبور نباید فقط شامل عدد باشد. لطفاً از ترکیب حروف و اعداد استفاده کنید.')
      setPasswordSuccess('')
      return
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('رمز جدید و تکرار آن یکسان نیستند.')
      setPasswordSuccess('')
      return
    }

    const release = beginSubmission()
    if (!release) return

    setPasswordBusy(true)
    setPasswordError('')
    setPasswordSuccess('')

    try {
      await scope.run(signal =>
        api<User>('/auth/change-password', {
          method: 'POST',
          body: JSON.stringify({
            old_password: oldPassword,
            new_password: newPassword,
            new_password_confirm: confirmPassword,
          }),
          signal,
        }),
      )

      if (!scope.isActive()) return

      advanceApiSessionGeneration()

      if (!canUpdateUI()) return

      setOldPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPasswordSuccess('رمز عبور با موفقیت تغییر کرد.')
    } catch (error) {
      if (canUpdateUI()) {
        setPasswordError(getApiMessage(error))
      }
    } finally {
      release()

      if (canUpdateUI()) {
        setPasswordBusy(false)
      }
    }
  }


  return {
    oldPassword,
    newPassword,
    confirmPassword,
    setOldPassword,
    setNewPassword,
    setConfirmPassword,
    passwordBusy,
    passwordError,
    passwordSuccess,
    setPasswordError,
    setPasswordSuccess,
    savePassword,
  }
}
