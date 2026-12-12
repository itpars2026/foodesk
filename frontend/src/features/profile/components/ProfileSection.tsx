import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

type ProfileSectionProps = {
  id: string
  title: string
  expanded: boolean
  onToggle: () => void
  compact?: boolean
  disabled?: boolean
  icon?: ReactNode
  children: ReactNode
}

export default function ProfileSection({
  id,
  title,
  expanded,
  onToggle,
  compact = false,
  disabled = false,
  icon,
  children,
}: ProfileSectionProps) {
  const triggerId = `profile-${id}-trigger`
  const panelId = `profile-${id}-panel`

  const Heading = compact ? 'h3' : 'h2'

  return (
    <article className="overflow-hidden rounded-xl border border-line bg-surface">
      <Heading className="m-0">
        <button
          type="button"
          id={triggerId}
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={onToggle}
          disabled={disabled}
          className={`flex w-full cursor-pointer items-center justify-between gap-3 bg-accent-soft text-right text-accent transition-colors hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-accent dark:hover:brightness-110 ${compact ? 'min-h-11 px-3 py-2' : 'min-h-14 px-4 py-3 sm:px-5'}`}
        >
          <span className={`flex items-center gap-2 text-sm font-bold ${compact ? '' : 'sm:text-base'}`}>
            <ChevronDown
              aria-hidden="true"
              size={18}
              className={`transition-transform duration-200 motion-reduce:transition-none ${expanded ? '' : '-rotate-90'}`}
            />
            {icon}
            {title}
          </span>
        </button>
      </Heading>

      {expanded && (
        <div
          id={panelId}
          role="region"
          aria-labelledby={triggerId}
          className={compact ? 'bg-raised/50 p-3' : 'bg-raised/50 p-3 sm:p-4'}
        >
          {children}
        </div>
      )}
    </article>
  )
}
