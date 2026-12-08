import type { ProfileOption } from '@/api/types'

export default function ProfileSelect({
  id,
  label,
  value,
  currentNumber,
  options,
  disabled,
  onChange,
}: {
  id: string
  label: string
  value: string
  currentNumber: string | null
  options: ProfileOption[]
  disabled: boolean
  onChange: (value: string) => void
}) {
  const currentIsUnavailable =
    value !== '' && !options.some((option) => String(option.id) === value)

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={id} className="text-sm font-semibold text-ink">
        {label}
      </label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-12 lg:min-h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
      >
        <option value="" disabled>
          انتخاب {label}
        </option>
        {currentIsUnavailable && (
          <option value={value} disabled>
            {currentNumber ?? value} (غیرفعال)
          </option>
        )}
        {options.map((option) => (
          <option key={option.id} value={String(option.id)}>
            {option.number}
          </option>
        ))}
      </select>
    </div>
  )
}
