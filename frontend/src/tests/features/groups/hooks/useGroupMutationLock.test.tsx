import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { renderWithQueryClient } from '@tests/support/queryClient'
import { useGroupMutationLock } from '@/features/groups/hooks/useGroupMutationLock'

function LockProbe({ name }: { name: string }) {
  const lock = useGroupMutationLock()

  return (
    <div>
      <button
        type="button"
        onClick={() => {
          const acquired = lock.acquire()

          const output = document.getElementById(
            `result-${name}`,
          )

          if (output) {
            output.textContent = String(acquired)
          }
        }}
      >
        Acquire {name}
      </button>

      <button
        type="button"
        onClick={lock.release}
      >
        Release {name}
      </button>

      <span id={`result-${name}`} data-testid={`result-${name}`} />
    </div>
  )
}

describe('Group session mutation lock', () => {
  it('prevents another consumer from acquiring an existing lock', async () => {
    const user = userEvent.setup()

    renderWithQueryClient(
      <>
        <LockProbe name="A" />
        <LockProbe name="B" />
      </>,
    )

    await user.click(
      screen.getByRole('button', { name: 'Acquire A' }),
    )

    expect(
      screen.getByTestId('result-A'),
    ).toHaveTextContent('true')

    await user.click(
      screen.getByRole('button', { name: 'Acquire B' }),
    )

    expect(
      screen.getByTestId('result-B'),
    ).toHaveTextContent('false')
  })

  it('does not allow a different owner to release the lock', async () => {
    const user = userEvent.setup()

    renderWithQueryClient(
      <>
        <LockProbe name="A" />
        <LockProbe name="B" />
      </>,
    )

    await user.click(
      screen.getByRole('button', { name: 'Acquire A' }),
    )

    await user.click(
      screen.getByRole('button', { name: 'Release B' }),
    )

    await user.click(
      screen.getByRole('button', { name: 'Acquire B' }),
    )

    expect(
      screen.getByTestId('result-B'),
    ).toHaveTextContent('false')
  })

  it('allows another consumer to acquire after release', async () => {
    const user = userEvent.setup()

    renderWithQueryClient(
      <>
        <LockProbe name="A" />
        <LockProbe name="B" />
      </>,
    )

    await user.click(
      screen.getByRole('button', { name: 'Acquire A' }),
    )

    await user.click(
      screen.getByRole('button', { name: 'Release A' }),
    )

    await user.click(
      screen.getByRole('button', { name: 'Acquire B' }),
    )

    expect(
      screen.getByTestId('result-B'),
    ).toHaveTextContent('true')
  })

  it('isolates locks belonging to different query clients', async () => {
    const user = userEvent.setup()

    renderWithQueryClient(<LockProbe name="A" />)
    renderWithQueryClient(<LockProbe name="B" />)

    await user.click(
      screen.getByRole('button', { name: 'Acquire A' }),
    )

    await user.click(
      screen.getByRole('button', { name: 'Acquire B' }),
    )

    expect(
      screen.getByTestId('result-A'),
    ).toHaveTextContent('true')

    expect(
      screen.getByTestId('result-B'),
    ).toHaveTextContent('true')
  })
})
