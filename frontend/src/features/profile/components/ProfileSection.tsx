import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

type ProfileSectionProps = {
  id: string
  title: string
  expanded: boolean
  onToggle: () => void
  icon?: ReactNode
  children: ReactNode
}

export default function ProfileSection({
  id,
  title,
  expanded,
  onToggle,
  icon,
  children,
}: ProfileSectionProps) {
  const triggerId = `profile-${id}-trigger`
  const panelId = `profile-${id}-panel`

  return (
    <article className="overflow-hidden rounded-xl border border-line bg-surface">
      <h2 className="m-0">
        <button
          type="button"
          id={triggerId}
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={onToggle}
          className="flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 bg-accent-soft px-4 py-3 text-right text-accent transition-colors hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-accent dark:hover:brightness-110 sm:px-5"
        >
          <span className="flex items-center gap-2 text-sm font-bold sm:text-base">
            <ChevronDown
              aria-hidden="true"
              size={18}
              className={`transition-transform duration-200 motion-reduce:transition-none ${expanded ? '' : '-rotate-90'}`}
            />
            {icon}
            {title}
          </span>
        </button>
      </h2>

      {expanded && (
        <div
          id={panelId}
          role="region"
          aria-labelledby={triggerId}
          className="bg-raised/50 p-3 sm:p-4"
        >
          {children}
        </div>
      )}
    </article>
  )
}
