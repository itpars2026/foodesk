import { useBranding } from '@/app/branding'
import LoginHeader from '@/features/auth/components/LoginHeader'
import LoginForm from '@/features/auth/components/LoginForm'
import LoginBackground from '@/features/auth/components/LoginBackground'

type LoginScreenProps = {
  initialError: string
  onSubmit: (username: string, password: string) => Promise<void>
}

export default function LoginScreen({
  initialError,
  onSubmit,
}: LoginScreenProps) {
  const branding = useBranding()

  return (
    <main
      dir="rtl"
      className="
        relative isolate flex min-h-svh min-h-dvh
        w-full items-center justify-center
        overflow-x-hidden
        bg-[#f1f7fb] px-4 py-8
        text-[#172b4d]
        dark:bg-[#091720] dark:text-slate-100
        sm:px-6 sm:py-12
      "
    >
      {/* Background */}
      <LoginBackground />

      {/* Login Card */}
      <section
        aria-labelledby="login-title"
        className="
          relative w-full max-w-[460px]
          rounded-[28px]
          border border-white/80
          bg-white/80
          px-6 py-8
          shadow-[0_24px_80px_-30px_rgba(36,84,132,0.22)]
          backdrop-blur-xl
          dark:border-white/10
          dark:bg-[#142632]/90
          dark:shadow-[0_24px_80px_-30px_rgba(0,0,0,0.65)]
          sm:px-10 sm:py-10
        "
      >
        {/* Header */}
        <LoginHeader />

        {/* Login Form */}
        <LoginForm
          initialError={initialError}
          onSubmit={onSubmit}
        />

        {/* Footer */}
        <footer className="mt-7 text-center">
          <p
            className="
              text-[10px] leading-5
              sm:text-xs sm:leading-7
              text-[#7890a8]
              dark:text-slate-400
            "
          >
            جهت حفظ امنیت حساب کاربری، رمز عبور خود را در اولین ورود تغییر دهید.
          </p>
        </footer>
      </section>

      {/* Brand accessibility */}
      <span className="sr-only">
        {branding.site_name} - {branding.site_description}
      </span>
    </main>
  )
}
