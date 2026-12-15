import ProfileSection from '@/features/profile/components/ProfileSection'
import { useProfileDetailsForm } from '@/features/profile/hooks/useProfileDetailsForm'
import { usePasswordChange } from '@/features/profile/hooks/usePasswordChange'
import { useEmployeeCreation } from '@/features/profile/hooks/useEmployeeCreation'

import { hasPermission, canCreateOrganizationReference, canImportEmployees, canCreateEmployee as hasEmployeeCreatePermission } from '@/app/permissions'
import { useEmployeeImports } from '@/features/employees/hooks/useEmployeeImports'
import { useState } from 'react'
import { useProfileSubmissionGuard } from '@/features/profile/hooks/useProfileSubmissionGuard'
import { KeyRound, UserRound, UserRoundPlus, Users } from 'lucide-react'

import ProfileDetailsForm from '@/features/profile/components/ProfileDetailsForm'
import PasswordChangeForm from '@/features/profile/components/PasswordChangeForm'
import EmployeeCreationPanel from '@/features/profile/components/EmployeeCreationPanel'
import type { User } from '@/api/types'
import { useBranding } from '@/app/branding'
import SubsidyPreferencesPanel from '@/features/subsidy/components/SubsidyPreferencesPanel'
import { getApiMessage } from '@/utils/errors'
import LazyEmployeeManagementPanel from '@/features/employees/components/LazyEmployeeManagementPanel'

export default function ProfilePage({ user }: { user: User }) {
  const guard = useProfileSubmissionGuard()
  const detailsForm = useProfileDetailsForm(guard)

  const {
    profile,
    options,
    profileQuery,
    optionsQuery,
  } = detailsForm

  const { features } = useBranding()
  const subsidyEnabled = features.monthly_subsidy_enabled
  const canCreateEmployee = hasEmployeeCreatePermission(user)
  const canImport = canImportEmployees(user)
  const [importVisited, setImportVisited] = useState(false)
  const importQuery = useEmployeeImports(user.id, canImport && importVisited)
  const canSearchEmployees = !user.must_change_password && hasPermission(user, 'core.view_customuser')

  const passwordForm = usePasswordChange(guard)


  const employeeForm = useEmployeeCreation(
    guard,
    canCreateEmployee,
    options,
  )


  const loading = profileQuery.isPending || optionsQuery.isPending
  const queryError = profileQuery.error ?? optionsQuery.error
  const loadError = queryError ? getApiMessage(queryError) : ''


  const [expandedSection, setExpandedSection] = useState<'details' | 'subsidy' | 'password' | 'create-employee' | 'manage-employees' | null>(null)






  if (loading) {
    return (
      <div role="status" className="py-16 text-center text-sm text-muted">
        در حال دریافت اطلاعات پروفایل…
      </div>
    )
  }

  if (loadError || !profile || !options) {
    return (
      <section className="rounded-xl border border-line bg-surface p-6">
        <h1 className="mb-3 text-xl font-bold">پروفایل</h1>
        <p role="alert" className="text-sm text-negative">
          {loadError || 'دریافت اطلاعات پروفایل امکان‌پذیر نیست.'}
        </p>
        <button
          type="button"
          onClick={() => {
            if (profileQuery.isError || !profile) {
              void profileQuery.refetch()
            }

            if (optionsQuery.isError || !options) {
              void optionsQuery.refetch()
            }
          }}
          disabled={profileQuery.isFetching || optionsQuery.isFetching}
          className="mt-4 min-h-10 cursor-pointer rounded-lg border border-line px-4 text-sm"
        >
          تلاش مجدد
        </button>
      </section>
    )
  }

  return (
    <section className="mx-auto flex w-full max-w-[800px] flex-col gap-4" aria-labelledby="profile-title">
      <header className="mb-2 flex items-center gap-3">
        <div className="flex size-12 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <UserRound aria-hidden="true" size={24} />
        </div>
        <div>
          <h1 id="profile-title" className="m-0 text-2xl font-bold text-ink">پروفایل</h1>
          <p className="mt-1 text-sm text-muted">اطلاعات و تنظیمات حساب کاربری</p>
        </div>
      </header>

      <ProfileSection
        id="details"
        title="اطلاعات پروفایل"
        expanded={expandedSection === 'details'}
        onToggle={() => setExpandedSection((section) => section === 'details' ? null : 'details')}
      >
        <ProfileDetailsForm form={detailsForm} profile={profile} options={options} />
      </ProfileSection>

      {subsidyEnabled && (
      <ProfileSection
        id="subsidy"
        title="تنظیمات یارانه غذا"
        expanded={expandedSection === 'subsidy'}
        onToggle={() => setExpandedSection((section) => section === 'subsidy' ? null : 'subsidy')}
      >
        <SubsidyPreferencesPanel enabled={subsidyEnabled} />
      </ProfileSection>

      )}

      <ProfileSection
        id="password"
        title="تغییر رمز عبور"
        expanded={expandedSection === 'password'}
        onToggle={() => setExpandedSection((section) => section === 'password' ? null : 'password')}
        icon={<KeyRound aria-hidden="true" size={18} />}
      >
        <PasswordChangeForm form={passwordForm} />
      </ProfileSection>

      {canCreateEmployee && (
        <ProfileSection
          id="create-employee"
          title="افزودن"
          expanded={expandedSection === 'create-employee'}
          onToggle={() => setExpandedSection((section) => section === 'create-employee' ? null : 'create-employee')}
          icon={<UserRoundPlus aria-hidden="true" size={18} />}
        >
          <EmployeeCreationPanel
            form={employeeForm}
            options={options}
            guard={guard}
            canCreateReferences={canCreateOrganizationReference(user)}
            canImport={canImport}
            userId={user.id}
            importQuery={importQuery}
            onOpenImport={() => setImportVisited(true)}
          />
        </ProfileSection>
      )}

      {canSearchEmployees && (
        <ProfileSection
          id="manage-employees"
          title="مدیریت کاربران"
          expanded={expandedSection === 'manage-employees'}
          onToggle={() => setExpandedSection((section) => section === 'manage-employees' ? null : 'manage-employees')}
          icon={<Users aria-hidden="true" size={18} />}
        >
          <LazyEmployeeManagementPanel currentUserId={user.id} />
        </ProfileSection>
      )}

    </section>
  )
}
