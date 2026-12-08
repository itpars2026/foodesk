import { useState } from 'react'

import {
  act,
  fireEvent,
  screen,
} from '@testing-library/react'

import {
  describe,
  expect,
  it,
} from 'vitest'

import {
  renderWithQueryClient,
} from '@tests/support/queryClient'

import {
  useProfileSubmissionGuard,
} from '@/features/profile/hooks/useProfileSubmissionGuard'

function GuardProbe({
  name,
}: {
  name: string
}) {
  const {
    beginSubmission,
    canUpdateUI,
  } = useProfileSubmissionGuard()

  const [release, setRelease] =
    useState<(() => void) | null>(null)

  const [accepted, setAccepted] =
    useState(0)

  return (
    <>
      <button
        onClick={() => {
          const unlock = beginSubmission()

          if (!unlock) return

          setAccepted(value => value + 1)

          setRelease(() => unlock)
        }}
      >
        {name} begin
      </button>

      <button
        onClick={() => {
          release?.()
          setRelease(null)
        }}
      >
        {name} release
      </button>

      <span data-testid={`${name}-accepted`}>
        {accepted}
      </span>

      <button
        onClick={() => {
          if (canUpdateUI()) {
            setAccepted(value => value + 1)
          }
        }}
      >
        {name} publish
      </button>
    </>
  )
}

function begin(name: string) {
  fireEvent.click(
    screen.getByRole('button', {
      name: `${name} begin`,
    }),
  )
}

function release(name: string) {
  fireEvent.click(
    screen.getByRole('button', {
      name: `${name} release`,
    }),
  )
}

describe('Profile shared submission guard', () => {
  it('serializes operations across profile and subsidy consumers', () => {
    renderWithQueryClient(
      <>
        <GuardProbe name="profile" />
        <GuardProbe name="subsidy" />
      </>,
    )

    act(() => {
      begin('profile')
      begin('subsidy')
      begin('profile')
    })

    expect(
      screen.getByTestId('profile-accepted'),
    ).toHaveTextContent('1')

    expect(
      screen.getByTestId('subsidy-accepted'),
    ).toHaveTextContent('0')

    release('profile')

    begin('subsidy')

    expect(
      screen.getByTestId('subsidy-accepted'),
    ).toHaveTextContent('1')

    begin('profile')

    expect(
      screen.getByTestId('profile-accepted'),
    ).toHaveTextContent('1')

    release('subsidy')

    begin('profile')

    expect(
      screen.getByTestId('profile-accepted'),
    ).toHaveTextContent('2')

    release('profile')

    console.info(
      'PROFILE_SHARED_SUBMISSION_LOCK=SUCCESS',
    )
  })

  it('keeps independent query clients isolated', () => {
    renderWithQueryClient(
      <GuardProbe name="first" />,
    )

    renderWithQueryClient(
      <GuardProbe name="second" />,
    )

    begin('first')
    begin('second')

    expect(
      screen.getByTestId('first-accepted'),
    ).toHaveTextContent('1')

    expect(
      screen.getByTestId('second-accepted'),
    ).toHaveTextContent('1')

    release('first')
    release('second')

    console.info(
      'PROFILE_SUBMISSION_CLIENT_ISOLATION=SUCCESS',
    )
  })

  it('blocks new submissions and UI publication after session closure', () => {
    const { mutationScope } =
      renderWithQueryClient(
        <GuardProbe name="profile" />,
      )

    mutationScope.close()

    begin('profile')

    fireEvent.click(
      screen.getByRole('button', {
        name: 'profile publish',
      }),
    )

    expect(
      screen.getByTestId('profile-accepted'),
    ).toHaveTextContent('0')

    console.info(
      'PROFILE_GUARD_CLOSED_SESSION=SUCCESS',
    )
  })
})
