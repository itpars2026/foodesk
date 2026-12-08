import { useState } from 'react'
import {
  fireEvent,
  render,
  screen,
} from '@testing-library/react'

import {
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import ProfileSection from '@/features/profile/components/ProfileSection'

describe('Profile section composition', () => {
  it('preserves the trigger and region accessibility contract', () => {
    render(
      <ProfileSection
        id="details"
        title="اطلاعات پروفایل"
        expanded
        onToggle={() => {}}
      >
        <span>Profile content</span>
      </ProfileSection>,
    )

    const trigger = screen.getByRole('button', {
      name: 'اطلاعات پروفایل',
    })

    expect(trigger).toHaveAttribute(
      'id',
      'profile-details-trigger',
    )

    expect(trigger).toHaveAttribute(
      'aria-expanded',
      'true',
    )

    expect(trigger).toHaveAttribute(
      'aria-controls',
      'profile-details-panel',
    )

    const region = screen.getByRole('region', {
      name: 'اطلاعات پروفایل',
    })

    expect(region).toHaveAttribute(
      'id',
      'profile-details-panel',
    )

    expect(region).toHaveAttribute(
      'aria-labelledby',
      'profile-details-trigger',
    )

    console.info('PROFILE_SECTION_ACCESSIBILITY=SUCCESS')
  })

  it('does not render collapsed content and delegates toggling', () => {
    const onToggle = vi.fn()

    render(
      <ProfileSection
        id="password"
        title="تغییر رمز عبور"
        expanded={false}
        onToggle={onToggle}
      >
        <span>Private form content</span>
      </ProfileSection>,
    )

    const trigger = screen.getByRole('button')

    expect(trigger).toHaveAttribute(
      'aria-expanded',
      'false',
    )

    expect(screen.queryByRole('region')).toBeNull()

    expect(
      screen.queryByText('Private form content'),
    ).toBeNull()

    fireEvent.click(trigger)

    expect(onToggle).toHaveBeenCalledTimes(1)

    console.info('PROFILE_SECTION_COLLAPSED=SUCCESS')
  })

  it('preserves parent-owned form drafts across collapse and reopen', () => {
    function Harness() {
      const [expanded, setExpanded] = useState(true)
      const [draft, setDraft] = useState('')

      return (
        <ProfileSection
          id="details"
          title="اطلاعات پروفایل"
          expanded={expanded}
          onToggle={() => setExpanded(value => !value)}
        >
          <label htmlFor="draft">Draft</label>
          <input
            id="draft"
            value={draft}
            onChange={event => setDraft(event.target.value)}
          />
        </ProfileSection>
      )
    }

    render(<Harness />)

    fireEvent.change(
      screen.getByRole('textbox'),
      { target: { value: '00123' } },
    )

    const trigger = screen.getByRole('button')

    fireEvent.click(trigger)

    expect(
      screen.queryByRole('textbox'),
    ).toBeNull()

    fireEvent.click(trigger)

    expect(
      screen.getByRole('textbox'),
    ).toHaveValue('00123')

    console.info('PROFILE_SECTION_PARENT_DRAFT=SUCCESS')
  })
})
