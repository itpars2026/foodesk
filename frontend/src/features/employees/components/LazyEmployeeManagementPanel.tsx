import { Component, lazy, Suspense } from 'react'
import type { ReactNode } from 'react'

const EmployeeManagementPanel = lazy(() => import('./EmployeeManagementPanel'))

class EmployeeManagementErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
          <p role="alert" className="text-sm text-negative">
            بارگذاری بخش مدیریت کاربران امکان‌پذیر نیست. پیش از بارگذاری مجدد، تغییرات ذخیره‌نشده سایر بخش‌ها را ذخیره کنید.
          </p>
          <button type="button" className="min-h-10 rounded-lg border border-line px-3 text-sm" onClick={() => window.location.reload()}>
            بارگذاری مجدد صفحه
          </button>
        </div>
      )
    }

    return this.props.children
  }
}

export default function LazyEmployeeManagementPanel({ currentUserId }: { currentUserId: number }) {
  return (
    <EmployeeManagementErrorBoundary>
      <Suspense fallback={<p role="status" aria-live="polite" className="py-4 text-center text-sm text-muted">در حال بارگذاری مدیریت کاربران…</p>}>
        <EmployeeManagementPanel currentUserId={currentUserId} />
      </Suspense>
    </EmployeeManagementErrorBoundary>
  )
}
