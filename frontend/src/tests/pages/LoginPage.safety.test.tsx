import { deferred } from '@tests/support/deferred'
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'

import {
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import LoginScreen from '@/pages/LoginPage'

vi.mock('@/app/branding', () => ({
  useBranding: () => ({
    site_name: 'Test Organization',
    site_description: 'Test Food Reservation',
  }),
}))

vi.mock('@/components/layout/BrandMark', () => ({
  default: () => null,
}))


function openLogin(initialError = '') {
  const onSubmit = vi.fn<
    (username: string, password: string) => Promise<void>
  >().mockResolvedValue(undefined)

  const view = render(
    <LoginScreen
      initialError={initialError}
      onSubmit={onSubmit}
    />,
  )

  const username = screen.getByLabelText('کد پرسنلی')
  const password = screen.getByLabelText('رمز عبور', {
    exact: true,
  })

  const submitButton = screen.getByRole('button', {
    name: 'ورود به حساب',
  })

  const form = submitButton.closest('form')

  if (!form) {
    throw new Error('Login form not found')
  }

  return {
    ...view,
    onSubmit,
    username,
    password,
    submitButton,
    form,
  }
}

function fillCredentials(
  view: ReturnType<typeof openLogin>,
  username = '1001',
  password = 'test-password',
) {
  fireEvent.change(view.username, {
    target: { value: username },
  })

  fireEvent.change(view.password, {
    target: { value: password },
  })
}

describe('Login page DOM and accessibility', () => {
  it('preserves labels, heading and autocomplete contracts', () => {
    const view = openLogin()

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'ورود به حساب',
      }),
    ).toHaveAttribute('id', 'login-title')

    expect(
      screen.getByRole('region', {
        name: 'ورود به حساب',
      }),
    ).toBeInTheDocument()

    expect(
      screen.getByRole('main'),
    ).toHaveAttribute('dir', 'rtl')

    expect(view.username).toHaveAttribute(
      'autocomplete',
      'username',
    )

    expect(view.username).toHaveAttribute(
      'inputmode',
      'numeric',
    )

    expect(view.username).toHaveAttribute(
      'maxlength',
      '32',
    )

    expect(view.password).toHaveAttribute(
      'autocomplete',
      'current-password',
    )

    expect(view.username).toBeRequired()
    expect(view.password).toBeRequired()

    expect(
      screen.getByText(
        'Test Organization - Test Food Reservation',
      ),
    ).toBeInTheDocument()

    console.info('LOGIN_DOM_ACCESSIBILITY=SUCCESS')
  })

  it('toggles password visibility without modifying its value', () => {
    const view = openLogin()

    fillCredentials(view)

    expect(view.password).toHaveAttribute(
      'type',
      'password',
    )

    const toggle = screen.getByRole('button', {
      name: 'نمایش رمز عبور',
    })

    expect(toggle).toHaveAttribute(
      'aria-pressed',
      'false',
    )

    fireEvent.click(toggle)

    expect(view.password).toHaveAttribute('type', 'text')

    expect(
      screen.getByRole('button', {
        name: 'مخفی کردن رمز عبور',
      }),
    ).toHaveAttribute('aria-pressed', 'true')

    expect(view.password).toHaveValue('test-password')

    fireEvent.click(
      screen.getByRole('button', {
        name: 'مخفی کردن رمز عبور',
      }),
    )

    expect(view.password).toHaveAttribute(
      'type',
      'password',
    )

    expect(view.onSubmit).not.toHaveBeenCalled()

    console.info('LOGIN_DOM_PASSWORD_VISIBILITY=SUCCESS')
  })

  it('locks all controls during submission and unlocks after completion', async () => {
    const response = deferred()
    const view = openLogin()

    view.onSubmit.mockReturnValueOnce(response.promise)

    fillCredentials(view)

    fireEvent.submit(view.form)

    expect(view.form).toHaveAttribute(
      'aria-busy',
      'true',
    )

    expect(view.username).toBeDisabled()
    expect(view.password).toBeDisabled()
    expect(view.submitButton).toBeDisabled()

    expect(
      screen.getByRole('button', {
        name: 'نمایش رمز عبور',
      }),
    ).toBeDisabled()

    expect(
      screen.getByRole('button', {
        name: 'در حال ورود…',
      }),
    ).toBeDisabled()

    await act(async () => {
      response.resolve()
      await response.promise
    })

    expect(view.form).toHaveAttribute(
      'aria-busy',
      'false',
    )

    expect(view.username).toBeEnabled()
    expect(view.password).toBeEnabled()
    expect(view.submitButton).toBeEnabled()

    expect(
      screen.getByRole('button', {
        name: 'نمایش رمز عبور',
      }),
    ).toBeEnabled()

    console.info('LOGIN_DOM_PENDING_CONTROLS=SUCCESS')
  })

  it('blocks duplicate form submissions before rerender', async () => {
    const response = deferred()
    const view = openLogin()

    view.onSubmit.mockReturnValueOnce(response.promise)

    fillCredentials(view)

    act(() => {
      fireEvent.submit(view.form)
      fireEvent.submit(view.form)
    })

    expect(view.onSubmit).toHaveBeenCalledTimes(1)

    await act(async () => {
      response.resolve()
      await response.promise
    })

    expect(view.onSubmit).toHaveBeenCalledTimes(1)

    console.info('LOGIN_DOM_DUPLICATE_BLOCKED=SUCCESS')
  })

  it('clears local submission errors after username editing', async () => {
    const view = openLogin()

    view.onSubmit.mockRejectedValueOnce(
      new Error('Login rejected'),
    )

    fillCredentials(view)

    fireEvent.submit(view.form)

    expect(
      await screen.findByRole('alert'),
    ).not.toBeEmptyDOMElement()

    fireEvent.change(view.username, {
      target: { value: '1002' },
    })

    expect(
      screen.queryByRole('alert'),
    ).not.toBeInTheDocument()

    expect(view.password).toHaveValue('test-password')
    expect(view.onSubmit).toHaveBeenCalledTimes(1)

    console.info('LOGIN_DOM_USERNAME_ERROR_CLEARED=SUCCESS')
  })

  it('clears local submission errors after password editing', async () => {
    const view = openLogin()

    view.onSubmit.mockRejectedValueOnce(
      new Error('Login rejected'),
    )

    fillCredentials(view)

    fireEvent.submit(view.form)

    expect(
      await screen.findByRole('alert'),
    ).not.toBeEmptyDOMElement()

    fireEvent.change(view.password, {
      target: { value: 'another-password' },
    })

    expect(
      screen.queryByRole('alert'),
    ).not.toBeInTheDocument()

    expect(view.username).toHaveValue('1001')
    expect(view.onSubmit).toHaveBeenCalledTimes(1)

    console.info('LOGIN_DOM_PASSWORD_ERROR_CLEARED=SUCCESS')
  })

  it('renders updated authentication errors from App', () => {
    const view = openLogin('خطای اولیه')

    fillCredentials(view)

    expect(screen.getByRole('alert')).toHaveTextContent(
      'خطای اولیه',
    )

    view.rerender(
      <LoginScreen
        initialError="نشست شما منقضی شده است"
        onSubmit={view.onSubmit}
      />,
    )

    expect(screen.getByRole('alert')).toHaveTextContent(
      'نشست شما منقضی شده است',
    )

    expect(view.username).toHaveValue('1001')
    expect(view.password).toHaveValue('test-password')

    view.rerender(
      <LoginScreen
        initialError=""
        onSubmit={view.onSubmit}
      />,
    )

    expect(
      screen.queryByRole('alert'),
    ).not.toBeInTheDocument()

    console.info('LOGIN_DOM_PARENT_ERROR_UPDATED=SUCCESS')
  })

  it('submits the exact password and normalized username', async () => {
    const view = openLogin()

    fillCredentials(
      view,
      '  1001  ',
      '  secret-password  ',
    )

    fireEvent.submit(view.form)

    await waitFor(() => {
      expect(view.onSubmit)
        .toHaveBeenCalledExactlyOnceWith(
          '1001',
          '  secret-password  ',
        )
    })

    await waitFor(() => {
      expect(view.submitButton).toBeEnabled()
    })

    console.info('LOGIN_DOM_CREDENTIAL_CONTRACT=SUCCESS')
  })
})
