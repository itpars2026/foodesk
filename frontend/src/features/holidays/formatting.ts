export const formatNumber = (value: number) => value.toLocaleString('fa-IR')

export const formatHolidayDate = (value: string) =>
  new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    dateStyle: 'full',
    timeZone: 'Asia/Tehran',
  }).format(new Date(`${value}T12:00:00Z`))

export const getTehranToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
