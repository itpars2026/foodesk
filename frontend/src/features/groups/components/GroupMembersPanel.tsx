import { useGroupMembers } from '@/features/groups/hooks/useGroupMembers'
import GroupMembersList from './GroupMembersList'
import GroupMemberSearch from './GroupMemberSearch'
import type { ManagedGroup } from '@/features/groups/api'

type Props = {
  group: ManagedGroup
}

export default function GroupMembersPanel({ group }: Props) {
  return (
    <GroupMembersContent
      key={`${group.id}:${group.is_system}`}
      group={group}
    />
  )
}

function GroupMembersContent({ group }: Props) {
  const {
    members,
    membersLoaded,
    loading,
    membersReady,
    employeesReady,
    queryError,
    search,
    setSearch,
    selectedUserId,
    setSelectedUserId,
    saving,
    busy,
    error,
    normalizedSearch,
    searchPending,
    visibleCandidates,
    handleAdd,
    handleRemove,
  } = useGroupMembers({ group })

  return (
    <section className="grid gap-4 rounded-xl border border-line bg-surface p-4">
      <h3 className="m-0 text-base font-bold text-ink">
        اعضای گروه {group.name}
      </h3>

      {(error || queryError) && (
        <p role="alert" className="text-sm text-negative">
          {error || queryError}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-muted">در حال دریافت اعضا…</p>
      ) : (
        <>
          <GroupMembersList
            members={members}
            isSystem={group.is_system}
            busy={busy}
            membersReady={membersReady}
            handleRemove={handleRemove}
          />

          {!membersLoaded ? (
            <p className="text-sm text-muted">
              دریافت اعضای گروه ناموفق بود. تغییر عضویت امکان‌پذیر نیست.
            </p>
          ) : group.is_system ? (
            <p className="text-xs text-muted">
              عضویت در گروه‌های سیستمی از این بخش قابل تغییر نیست.
            </p>
          ) : (
            <GroupMemberSearch
              search={search}
              setSearch={setSearch}
              normalizedSearch={normalizedSearch}
              searchPending={searchPending}
              visibleCandidates={visibleCandidates}
              selectedUserId={selectedUserId}
              setSelectedUserId={setSelectedUserId}
              busy={busy}
              saving={saving}
              membersReady={membersReady}
              employeesReady={employeesReady}
              handleAdd={handleAdd}
            />
          )}
        </>
      )}
    </section>
  )
}
