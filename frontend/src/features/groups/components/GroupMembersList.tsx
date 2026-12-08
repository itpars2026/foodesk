import type { GroupMember } from '@/features/groups/api'

type Props = {
  members: GroupMember[]
  isSystem: boolean
  busy: boolean
  membersReady: boolean
  handleRemove: (userId: number) => Promise<void>
}

export default function GroupMembersList({
  members,
  isSystem,
  busy,
  membersReady,
  handleRemove,
}: Props) {
  return (
    <div className="grid gap-2">
      {members.length === 0 ? (
        <p className="text-sm text-muted">
          این گروه عضوی ندارد.
        </p>
      ) : (
        members.map((member) => (
          <div
            key={member.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3"
          >
            <div className="grid gap-1">
              <span className="text-sm font-semibold text-ink">
                {[member.first_name, member.last_name]
                  .filter(Boolean)
                  .join(' ') || member.username}
              </span>
              <span className="text-xs text-muted" dir="ltr">
                {member.username}
              </span>
            </div>

            {!isSystem && (
              <button
                type="button"
                disabled={busy || !membersReady}
                className="min-h-10 rounded-lg border border-negative px-3 text-sm text-negative disabled:opacity-50"
                onClick={() => void handleRemove(member.id)}
              >
                حذف عضویت
              </button>
            )}
          </div>
        ))
      )}
    </div>
  )
}
