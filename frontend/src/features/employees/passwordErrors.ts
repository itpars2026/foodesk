import { ApiError } from '@/api/client'

const fallback = 'بازنشانی رمز تأیید نشد. وضعیت حساب را بررسی کنید و در صورت نیاز با رمز معتبر دیگری اقدام کنید.'

// Match only complete, known validation messages. Never render server text.
const knownMessages = new Map<string, string>([
  ['Password cannot equal personnel number.', 'رمز عبور نباید با کد پرسنلی یکسان باشد.'],
  ['New password must differ from current password.', 'رمز عبور جدید باید با رمز فعلی متفاوت باشد.'],
  ['Passwords do not match.', 'رمز عبور و تکرار آن یکسان نیستند.'],
  ['This password is too short. It must contain at least 8 characters.', 'رمز عبور باید حداقل ۸ کاراکتر باشد.'],
  ['این رمز عبور خیلی کوتاه است. رمز عبور می‌بایست حداقل از 8 حرف تشکیل شده باشد.', 'رمز عبور باید حداقل ۸ کاراکتر باشد.'],
  ['This password is too common.', 'رمز عبور انتخاب‌شده بیش از حد رایج است.'],
  ['این رمز عبور بسیار رایج است.', 'رمز عبور انتخاب‌شده بیش از حد رایج است.'],
  ['This password is entirely numeric.', 'رمز عبور نباید فقط شامل عدد باشد. لطفاً از ترکیب حروف و اعداد استفاده کنید.'],
  ['رمز شما کلا عدد است', 'رمز عبور نباید فقط شامل عدد باشد. لطفاً از ترکیب حروف و اعداد استفاده کنید.'],
])

for (const attribute of ['username', 'first name', 'last name', 'email address', 'نام کاربری', 'نام', 'نام خانوادگی', 'آدرس ایمیل']) {
  knownMessages.set(`The password is too similar to the ${attribute}.`, 'رمز عبور نباید مشابه اطلاعات شخصی کاربر باشد.')
  knownMessages.set(`این رمز عبور بسیار شبیه ${attribute} می‌باشد.`, 'رمز عبور نباید مشابه اطلاعات شخصی کاربر باشد.')
}

export function getEmployeePasswordError(error: unknown): string {
  if (!(error instanceof ApiError) || error.status !== 400) return fallback
  const details = error.details
  if (!details || typeof details !== 'object' || Array.isArray(details)) return fallback

  const messages = new Set<string>()
  let unknown = false
  for (const [field, values] of Object.entries(details)) {
    if (!['new_password', 'confirm_password'].includes(field) || !Array.isArray(values)) {
      unknown = true
      continue
    }
    for (const value of values) {
      const message = typeof value === 'string' ? knownMessages.get(value.replace(/\s+/g, ' ').trim()) : undefined
      if (message) messages.add(message)
      else unknown = true
    }
  }
  if (unknown || messages.size === 0) messages.add(fallback)
  return [...messages].join('\n')
}
