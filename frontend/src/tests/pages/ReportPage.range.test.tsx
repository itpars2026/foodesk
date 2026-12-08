import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react'

import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'

import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

import {
  saveReportExcel,
} from '@/features/reports/export'

import ReportPage from '@/pages/ReportPage'

vi.mock(
  '@/components/ui/JalaliDatePicker',
  async (importOriginal) => {
    const original = await importOriginal<
      typeof import('@/components/ui/JalaliDatePicker')
    >()

    return {
      ...original,

      default: ({
        value,
        onChange,
        required,
      }: {
        value: string
        onChange: (value: string) => void
        required?: boolean
      }) => (
        <input
          type="date"
          aria-label="تاریخ"
          value={value}
          required={required}
          onChange={(event) =>
            onChange(event.target.value)
          }
        />
      ),
    }
  },
)

vi.mock(
  '@/features/reports/export',
  async (importOriginal) => {
    const original = await importOriginal<
      typeof import('@/features/reports/export')
    >()

    return {
      ...original,
      saveReportExcel: vi.fn(),
    }
  },
)

const base = '*/api/v1'

type Range = {
  from: string | null
  to: string | null
}

function requestRange(request: Request): Range {
  const url = new URL(request.url)

  return {
    from: url.searchParams.get('from'),
    to: url.searchParams.get('to'),
  }
}

function report(building: string) {
  return {
    buildings: [
      {
        building_number: building,
        reserved_count: 5,
        days: [],
      },
    ],
  }
}

function setupReports() {
  const reportRanges: Range[] = []
  const excelRanges: Range[] = []

  server.use(
    http.get(
      `${base}/reports/daily/buildings`,
      ({ request }) => {
        reportRanges.push(requestRange(request))

        return HttpResponse.json(
          report('21001'),
        )
      },
    ),

    http.get(
      `${base}/reports/daily/export`,
      ({ request }) => {
        excelRanges.push(requestRange(request))

        return new HttpResponse(
          new Uint8Array([80, 75, 3, 4]),
          {
            headers: {
              'Content-Type':
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            },
          },
        )
      },
    ),
  )

  return {
    reportRanges,
    excelRanges,
  }
}

function dateInput(
  field: 'از تاریخ' | 'تا تاریخ',
) {
  return within(
    screen.getByRole('group', {
      name: field,
    }),
  ).getByLabelText('تاریخ')
}

function setRange(from: string, to: string) {
  fireEvent.change(
    dateInput('از تاریخ'),
    { target: { value: from } },
  )

  fireEvent.change(
    dateInput('تا تاریخ'),
    { target: { value: to } },
  )
}

async function openReport() {
  const mock = setupReports()
  const user = userEvent.setup()

  const view = renderWithQueryClient(
    <ReportPage />,
  )

  await screen.findByRole('button', {
    name: /ساختمان 21001/,
  })

  return {
    ...mock,
    ...view,
    user,
  }
}

describe('Report applied date range safety', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('does not request new reports until the draft range is applied', async () => {
    const {
      user,
      reportRanges,
      excelRanges,
    } = await openReport()

    setRange(
      '2026-11-01',
      '2026-11-15',
    )

    expect(reportRanges).toHaveLength(1)

    expect(
      screen.getByRole('button', {
        name: /ساختمان 21001/,
      }),
    ).toBeInTheDocument()

    const excel = screen.getByRole(
      'button',
      { name: 'خروجی Excel' },
    )

    expect(excel).toBeDisabled()

    await user.click(excel)

    expect(excelRanges).toHaveLength(0)

    console.info(
      'REPORT_DRAFT_RANGE_NOT_APPLIED=SUCCESS',
    )
  })

  it('uses the exact applied report range for Excel export', async () => {
    const {
      user,
      reportRanges,
      excelRanges,
    } = await openReport()

    const expected = {
      from: '2026-11-01',
      to: '2026-11-15',
    }

    setRange(expected.from, expected.to)

    await user.click(
      screen.getByRole('button', {
        name: 'نمایش گزارش',
      }),
    )

    await waitFor(() => {
      expect(reportRanges).toHaveLength(2)

      expect(
        screen.getByRole('button', {
          name: 'خروجی Excel',
        }),
      ).toBeEnabled()
    })

    expect(reportRanges[1]).toEqual(expected)

    await user.click(
      screen.getByRole('button', {
        name: 'خروجی Excel',
      }),
    )

    await waitFor(() => {
      expect(
        saveReportExcel,
      ).toHaveBeenCalledTimes(1)
    })

    expect(excelRanges).toEqual([
      expected,
    ])

    console.info(
      'REPORT_EXCEL_APPLIED_RANGE_MATCH=SUCCESS',
    )
  })

  it('blocks invalid ranges and hides previous report data', async () => {
    const {
      reportRanges,
      excelRanges,
    } = await openReport()

    setRange(
      '2026-12-07',
      '2026-11-01',
    )

    expect(
      screen.getByRole('button', {
        name: 'نمایش گزارش',
      }),
    ).toBeDisabled()

    expect(
      screen.getByRole('button', {
        name: 'خروجی Excel',
      }),
    ).toBeDisabled()

    expect(
      screen.queryByRole('button', {
        name: /ساختمان 21001/,
      }),
    ).not.toBeInTheDocument()

    expect(reportRanges).toHaveLength(1)
    expect(excelRanges).toHaveLength(0)

    console.info(
      'REPORT_INVALID_RANGE_BLOCKED=SUCCESS',
    )
  })

  it('rejects a late response from a previously applied range', async () => {
    const {
      user,
      reportRanges,
    } = await openReport()

    let release!: () => void

    const pending = new Promise<void>(
      (resolve) => {
        release = resolve
      },
    )

    server.use(
      http.get(
        `${base}/reports/daily/buildings`,
        async ({ request }) => {
          const range = requestRange(request)

          reportRanges.push(range)

          if (range.from === '2026-10-01') {
            await pending

            return HttpResponse.json(
              report('OLD-RANGE'),
            )
          }

          return HttpResponse.json(
            report('NEW-RANGE'),
          )
        },
      ),
    )

    try {
      setRange(
        '2026-10-01',
        '2026-10-15',
      )

      await user.click(
        screen.getByRole('button', {
          name: 'نمایش گزارش',
        }),
      )

      await waitFor(() => {
        expect(reportRanges).toHaveLength(2)
      })

      setRange(
        '2026-11-01',
        '2026-11-15',
      )

      const form = screen.getByRole(
        'button',
        { name: 'در حال دریافت…' },
      ).closest('form')

      expect(form).not.toBeNull()

      fireEvent.submit(form!)

      expect(
        await screen.findByRole('button', {
          name: /ساختمان NEW-RANGE/,
        }),
      ).toBeInTheDocument()

      await act(async () => {
        release()

        await new Promise<void>((resolve) => {
          setTimeout(resolve, 100)
        })
      })

      expect(
        screen.queryByRole('button', {
          name: /ساختمان OLD-RANGE/,
        }),
      ).not.toBeInTheDocument()

      expect(
        screen.getByRole('button', {
          name: /ساختمان NEW-RANGE/,
        }),
      ).toBeInTheDocument()

      expect(reportRanges).toHaveLength(3)

      console.info(
        'REPORT_CROSS_RANGE_RACE_REJECTED=SUCCESS',
      )
    } finally {
      release()
    }
  })
})


describe('Report pending Excel range safety', () => {
  it('preserves the applied export range while draft dates change', async () => {
    vi.clearAllMocks()

    const {
      user,
      reportRanges,
      excelRanges,
    } = await openReport()

    const expected = {
      from: '2026-11-01',
      to: '2026-11-15',
    }

    setRange(expected.from, expected.to)

    await user.click(
      screen.getByRole('button', {
        name: 'نمایش گزارش',
      }),
    )

    await waitFor(() => {
      expect(reportRanges).toHaveLength(2)

      expect(
        screen.getByRole('button', {
          name: 'خروجی Excel',
        }),
      ).toBeEnabled()
    })

    let release!: () => void

    const gate = new Promise<void>((resolve) => {
      release = resolve
    })

    server.use(
      http.get(
        `${base}/reports/daily/export`,
        async ({ request }) => {
          excelRanges.push(requestRange(request))

          await gate

          return new HttpResponse(
            new Uint8Array([80, 75, 3, 4]),
            {
              headers: {
                'Content-Type':
                  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              },
            },
          )
        },
      ),
    )

    try {
      await user.click(
        screen.getByRole('button', {
          name: 'خروجی Excel',
        }),
      )

      await waitFor(() => {
        expect(excelRanges).toEqual([expected])
      })

      setRange(
        '2026-10-01',
        '2026-10-15',
      )

      expect(
        screen.getByRole('button', {
          name: 'نمایش گزارش',
        }),
      ).toBeDisabled()

      expect(reportRanges).toHaveLength(2)

      await act(async () => {
        release()
      })

      await waitFor(() => {
        expect(saveReportExcel)
          .toHaveBeenCalledTimes(1)

        expect(
          screen.getByRole('button', {
            name: 'نمایش گزارش',
          }),
        ).toBeEnabled()
      })

      expect(excelRanges).toEqual([expected])

      expect(
        screen.getByRole('button', {
          name: 'خروجی Excel',
        }),
      ).toBeDisabled()

      await user.click(
        screen.getByRole('button', {
          name: 'نمایش گزارش',
        }),
      )

      await waitFor(() => {
        expect(reportRanges).toHaveLength(3)

        expect(
          screen.getByRole('button', {
            name: 'خروجی Excel',
          }),
        ).toBeEnabled()
      })

      expect(reportRanges[2]).toEqual({
        from: '2026-10-01',
        to: '2026-10-15',
      })

      expect(excelRanges).toHaveLength(1)

      console.info('REPORT_PENDING_EXPORT_RANGE=SUCCESS')
    } finally {
      release()
    }
  })
})
