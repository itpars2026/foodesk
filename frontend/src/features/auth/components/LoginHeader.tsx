import BrandMark from '@/components/layout/BrandMark'

export default function LoginHeader() {
  return (
    <header className="mb-8 flex w-full flex-col items-center text-center">
      <div className="mb-7 flex w-full justify-center">
        <BrandMark variant="login" />
      </div>

      <h1
        id="login-title"
        className="m-0 w-full text-center text-[30px] font-bold leading-[1.5] text-[#172b4d] dark:text-white"
      >
        ورود به حساب
      </h1>

      <p className="mx-auto mt-2 w-full max-w-[340px] text-center text-sm leading-7 text-[#64748b] dark:text-slate-400">
        برای ادامه، کد پرسنلی و رمز عبور خود را وارد کنید.
      </p>
    </header>
  )
}
