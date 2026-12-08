import { StrictMode, useRef } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { useReservationDialogFocus } from '@/features/reservations/hooks/useReservationDialogFocus'

type HarnessProps = {
  onClose: () => void
  locked?: boolean
  empty?: boolean
}

function Harness({
  onClose,
  locked = false,
  empty = false,
}: HarnessProps) {
  const operationLock = useRef(locked)
  const dialogRef = useReservationDialogFocus(
    onClose,
    operationLock,
  )

  return (
    <section
      ref={dialogRef}
      role="dialog"
      aria-label="Reservation"
      aria-modal="true"
      tabIndex={-1}
    >
      {!empty && (
        <>
          <button type="button" aria-label="بستن">
            Close
          </button>

          <button type="button" disabled>
            Disabled
          </button>

          <input aria-label="Quantity" />

          <button type="button">
            Save
          </button>
        </>
      )}
    </section>
  )
}

let opener: HTMLButtonElement
let originalOverflow: string

beforeEach(() => {
  originalOverflow = document.body.style.overflow

  document.body.style.overflow = 'auto'

  opener = document.createElement('button')
  opener.textContent = 'Open reservation'
  document.body.appendChild(opener)
  opener.focus()

  // JSDOM does not calculate element layout.
  // Simulate visible elements for the focusable selector.
  vi.spyOn(
    HTMLElement.prototype,
    'getClientRects',
  ).mockImplementation(() =>
    [new DOMRect(0, 0, 100, 30)] as unknown as DOMRectList,
  )
})

afterEach(() => {
  cleanup()
  opener.remove()

  document.body.style.overflow = originalOverflow

  vi.restoreAllMocks()
})

function pressKey(key: string, shiftKey = false) {
  const event = new KeyboardEvent('keydown', {
    key,
    shiftKey,
    bubbles: true,
    cancelable: true,
  })

  fireEvent(
    document.activeElement ?? document,
    event,
  )

  return event
}

describe('Reservation dialog focus safety', () => {
  it('focuses the close control and locks background scrolling', () => {
    render(<Harness onClose={vi.fn()} />)

    expect(
      screen.getByRole('button', { name: 'بستن' }),
    ).toHaveFocus()

    expect(document.body.style.overflow).toBe('hidden')

    console.info('DIALOG_INITIAL_FOCUS=SUCCESS')
  })

  it('wraps forward Tab from the last focusable element', () => {
    render(<Harness onClose={vi.fn()} />)

    screen.getByRole('button', { name: 'Save' }).focus()

    const event = pressKey('Tab')

    expect(event.defaultPrevented).toBe(true)

    expect(
      screen.getByRole('button', { name: 'بستن' }),
    ).toHaveFocus()

    console.info('DIALOG_FORWARD_FOCUS_TRAP=SUCCESS')
  })

  it('wraps backward Shift+Tab from the first focusable element', () => {
    render(<Harness onClose={vi.fn()} />)

    screen.getByRole('button', { name: 'بستن' }).focus()

    const event = pressKey('Tab', true)

    expect(event.defaultPrevented).toBe(true)

    expect(
      screen.getByRole('button', { name: 'Save' }),
    ).toHaveFocus()

    console.info('DIALOG_BACKWARD_FOCUS_TRAP=SUCCESS')
  })

  it('redirects keyboard focus when focus is outside the dialog', () => {
    render(<Harness onClose={vi.fn()} />)

    opener.focus()

    expect(opener).toHaveFocus()

    expect(pressKey('Tab').defaultPrevented).toBe(true)

    expect(
      screen.getByRole('button', { name: 'بستن' }),
    ).toHaveFocus()

    opener.focus()

    expect(
      pressKey('Tab', true).defaultPrevented,
    ).toBe(true)

    expect(
      screen.getByRole('button', { name: 'Save' }),
    ).toHaveFocus()

    console.info('DIALOG_EXTERNAL_FOCUS_RECOVERY=SUCCESS')
  })

  it('uses the latest close callback when Escape is pressed', () => {
    const first = vi.fn()
    const latest = vi.fn()

    const view = render(<Harness onClose={first} />)

    view.rerender(<Harness onClose={latest} />)

    expect(
      pressKey('Escape').defaultPrevented,
    ).toBe(true)

    expect(first).not.toHaveBeenCalled()
    expect(latest).toHaveBeenCalledTimes(1)

    console.info('DIALOG_LATEST_ESCAPE_CALLBACK=SUCCESS')
  })

  it('blocks Escape while a reservation operation is locked', () => {
    const onClose = vi.fn()

    render(
      <Harness
        onClose={onClose}
        locked
      />,
    )

    expect(
      pressKey('Escape').defaultPrevented,
    ).toBe(true)

    expect(onClose).not.toHaveBeenCalled()

    console.info('DIALOG_ESCAPE_OPERATION_LOCK=SUCCESS')
  })

  it('keeps focus on the dialog without focusable controls', () => {
    render(
      <Harness
        onClose={vi.fn()}
        empty
      />,
    )

    const dialog = screen.getByRole('dialog')

    expect(dialog).toHaveFocus()

    expect(pressKey('Tab').defaultPrevented).toBe(true)
    expect(dialog).toHaveFocus()

    console.info('DIALOG_EMPTY_FOCUS_FALLBACK=SUCCESS')
  })

  it('restores focus, scrolling and removes the Escape listener on unmount', () => {
    const onClose = vi.fn()

    const view = render(
      <Harness onClose={onClose} />,
    )

    expect(document.body.style.overflow).toBe('hidden')

    view.unmount()

    expect(opener).toHaveFocus()
    expect(document.body.style.overflow).toBe('auto')

    pressKey('Escape')

    expect(onClose).not.toHaveBeenCalled()

    console.info('DIALOG_FOCUS_CLEANUP=SUCCESS')
  })

  it('preserves focus and cleanup through StrictMode effect replay', () => {
    const onClose = vi.fn()

    const view = render(
      <StrictMode>
        <Harness onClose={onClose} />
      </StrictMode>,
    )

    expect(
      screen.getByRole('button', { name: 'بستن' }),
    ).toHaveFocus()

    expect(document.body.style.overflow).toBe('hidden')

    pressKey('Escape')

    expect(onClose).toHaveBeenCalledTimes(1)

    view.unmount()

    expect(opener).toHaveFocus()
    expect(document.body.style.overflow).toBe('auto')

    pressKey('Escape')

    expect(onClose).toHaveBeenCalledTimes(1)

    console.info('DIALOG_STRICT_MODE_SAFETY=SUCCESS')
  })
})
