import { deferred } from '@tests/support/deferred'
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'

import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { changePassword } from '@/api/endpoints'
import type { User } from '@/api/types'

import PasswordScreen from '@/pages/PasswordPage'

vi.mock('@/api/endpoints', () => ({
  changePassword: vi.fn(),
}))

vi.mock('@/components/layout/BrandMark', () => ({
  default: () => null,
}))

const employee: User = {
  id: 1,
  username: '1001',
  first_name: '',
  last_name: '',
  is_active: true,
  is_superuser: false,
  must_change_password: false,
  roles: ['Employee'],
  permissions: [],
}


function openForm(newPassword = 'new-password-123') {
  const onSuccess = vi.fn()

  const view = render(
    <PasswordScreen
      onRequest={changePassword}
      onSuccess={onSuccess}
    />,
  )

  const oldInput =
    screen.getByLabelText('رمز فعلی')

  const newInput =
    screen.getByLabelText('رمز جدید', { exact: true })

  const confirmInput =
    screen.getByLabelText('تکرار رمز جدید')

  fireEvent.change(oldInput, {
    target: { value: 'old-password' },
  })

  fireEvent.change(newInput, {
    target: { value: newPassword },
  })

  fireEvent.change(confirmInput, {
    target: { value: newPassword },
  })

  const button = screen.getByRole('button', {
    name: 'ذخیرهٔ رمز جدید',
  })

  const form = button.closest('form')

  if (!form) {
    throw new Error('Password form not found')
  }

  return {
    ...view,
    onSuccess,
    form,
    button,
    oldInput,
    newInput,
    confirmInput,
  }
}

describe('Mandatory password form safety', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('blocks two synchronous submissions', async () => {
    const response = deferred<User>()

    vi.mocked(changePassword)
      .mockReturnValue(response.promise)

    const view = openForm()

    act(() => {
      fireEvent.submit(view.form)
      fireEvent.submit(view.form)
    })

    await act(async () => {
      response.resolve(employee)
      await response.promise
    })

    expect(changePassword).toHaveBeenCalledTimes(1)
    expect(view.onSuccess).toHaveBeenCalledTimes(1)

    console.info('PASSWORD_FORM_DUPLICATE_BLOCKED=SUCCESS')
  })

  it('does not invoke completion after unmount', async () => {
    const response = deferred<User>()

    vi.mocked(changePassword)
      .mockReturnValue(response.promise)

    const view = openForm()

    fireEvent.submit(view.form)

    expect(changePassword).toHaveBeenCalledTimes(1)

    view.unmount()

    await act(async () => {
      response.resolve(employee)
      await response.promise
    })

    expect(view.onSuccess).not.toHaveBeenCalled()

    console.info('PASSWORD_FORM_UNMOUNT_SAFE=SUCCESS')
  })

  it('locks all password fields during submission', async () => {
    const response = deferred<User>()

    vi.mocked(changePassword)
      .mockReturnValue(response.promise)

    const view = openForm()

    fireEvent.submit(view.form)

    const locked = [
      view.oldInput,
      view.newInput,
      view.confirmInput,
      view.button,
    ].every((element) => element.matches(':disabled'))

    const ariaBusy = view.form.getAttribute('aria-busy')

    await act(async () => {
      response.resolve(employee)
      await response.promise
    })

    expect(locked).toBe(true)
    expect(ariaBusy).toBe('true')

    console.info('PASSWORD_FORM_PENDING_FIELDS_LOCKED=SUCCESS')
  })

  it('allows retry after a failed password change', async () => {
    vi.mocked(changePassword)
      .mockRejectedValueOnce(new Error('Password change failed'))
      .mockResolvedValueOnce(employee)

    const view = openForm()

    fireEvent.submit(view.form)

    expect(await screen.findByRole('alert'))
      .not.toBeEmptyDOMElement()

    expect(view.button).toBeEnabled()
    expect(view.onSuccess).not.toHaveBeenCalled()

    fireEvent.submit(view.form)

    await waitFor(() => {
      expect(view.onSuccess).toHaveBeenCalledTimes(1)
    })

    expect(changePassword).toHaveBeenCalledTimes(2)
    expect(view.onSuccess).toHaveBeenCalledWith(employee)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    console.info('PASSWORD_FORM_RETRY_RECOVERY=SUCCESS')
  })

  it('rejects numeric-only passwords before calling the API', () => {
    const view = openForm('123456789')

    fireEvent.submit(view.form)

    expect(screen.getByRole('alert')).toHaveTextContent(
      'رمز عبور نباید فقط شامل عدد باشد',
    )

    expect(changePassword).not.toHaveBeenCalled()
    expect(view.onSuccess).not.toHaveBeenCalled()

    console.info('PASSWORD_FORM_NUMERIC_VALIDATION=SUCCESS')
  })

  it('preserves the exact password submission arguments', async () => {
    vi.mocked(changePassword).mockResolvedValue(employee)

    const view = openForm()

    fireEvent.submit(view.form)

    await waitFor(() => {
      expect(view.onSuccess).toHaveBeenCalledTimes(1)
    })

    expect(changePassword).toHaveBeenCalledExactlyOnceWith(
      'old-password',
      'new-password-123',
      'new-password-123',
    )

    expect(view.onSuccess).toHaveBeenCalledWith(employee)

    console.info('PASSWORD_FORM_API_CONTRACT=SUCCESS')
  })
})
