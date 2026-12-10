export function formatDate(date: string, options: Intl.DateTimeFormatOptions = {}) {
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...options,
  }).format(new Date(`${date}T12:00:00`))
}

export function dateToIso(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function getWeekStart(date: Date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  start.setDate(start.getDate() - ((start.getDay() + 1) % 7))
  return start
}

export function addDays(date: Date, count: number) {
  const result = new Date(date)
  result.setDate(result.getDate() + count)
  return result
}


export function formatWeekday(date: string) {
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    weekday: 'long',
  }).format(new Date(`${date}T12:00:00`))
}


const jalaliMonthFormatter = new Intl.DateTimeFormat(
  'en-US-u-ca-persian-nu-latn',
  {
    year: 'numeric',
    month: 'numeric',
    timeZone: 'UTC',
  },
)

export function getJalaliYearMonth(date: string): {
  year: number
  month: number
} {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Invalid ISO date.')
  }

  const parsed = new Date(`${date}T00:00:00Z`)

  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date
  ) {
    throw new Error('Invalid ISO date.')
  }

  const parts = jalaliMonthFormatter.formatToParts(parsed)

  const year = Number(
    parts.find(part => part.type === 'year')?.value,
  )

  const month = Number(
    parts.find(part => part.type === 'month')?.value,
  )

  if (
    !Number.isSafeInteger(year) ||
    year < 1 ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    throw new Error('Invalid Jalali month.')
  }

  return { year, month }
}

export function jalaliMonthKey(date: string): string {
  const { year, month } = getJalaliYearMonth(date)

  return `${year}-${String(month).padStart(2, '0')}`
}
