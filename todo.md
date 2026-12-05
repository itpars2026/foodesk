# نقشه راه سامانه Foodesk

آخرین به‌روزرسانی: ۱۴ آذر ۱۴۰۵

## معماری فعلی

- Backend: Django و Django REST Framework
- Frontend: React، TypeScript، Vite و PWA
- Database: PostgreSQL 17
- Infrastructure: Docker Compose و Nginx
- Authentication: Django Session و CSRF
- CI/CD: GitHub Actions و GHCR

## قواعد قطعی کسب‌وکار

- نام کاربری کارکنان برابر کد پرسنلی است.
- رمز اولیه برابر کد ملی است.
- تغییر رمز در اولین ورود اجباری است.
- Import مجدد کارکنان نباید رمز فعلی را بازنشانی کند.
- تمام مبالغ به تومان هستند.
- قیمت تاریخی رزروها باید حفظ شود.
- پنجشنبه روز کاری است.
- جمعه و تعطیلی‌های تعریف‌شده روز غیرکاری هستند.
- مهلت رزرو ساعت تنظیم‌شده در آخرین روز کاری قبل است.
- مهلت پیش‌فرض رزرو ساعت ۱۰ صبح به وقت تهران است.
- مهلت سوبسید به‌صورت پیش‌فرض روز بیستم ماه شمسی است.
- تعطیلی سازمانی برای امروز و گذشته قابل ثبت است.
- لغو تعطیلی فقط برای تاریخ گذشته مجاز است.
- لغو دستی رزرو نباید با لغو تعطیلی بازگردانده شود.

## قابلیت‌های پیاده‌سازی‌شده

- [x] احراز هویت و تغییر اجباری رمز اولیه
- [x] مدیریت کارکنان و ورود اطلاعات Excel
- [x] مدیریت کاتالوگ غذا
- [x] دسته‌بندی منو
- [x] رزرو هفتگی و تاریخچه رزروها
- [x] ثبت چند انتخاب از اقلام اختیاری
- [x] حفظ Snapshot قیمت و تاریخچه رزرو
- [x] گزارش‌های مدیریتی و خروجی Excel
- [x] گزارش تحویل براساس ساختمان
- [x] سوبسید ماهانه و Feature Flag مستقل
- [x] مدیریت اعلان‌ها
- [x] مدیریت گروه‌ها و مجوزها
- [x] رابط فارسی و RTL
- [x] Dark Mode و Light Mode
- [x] Branding پویا
- [x] Robots و Open Graph
- [x] محدودسازی مستندات API
- [x] مدیریت تعطیلی سازمانی
- [x] لغو خودکار رزروهای روز تعطیل
- [x] بازیابی رزروهای مشمول با قیمت اولیه
- [x] امکان ثبت مجدد تعطیلی لغوشده
- [x] حفاظت تاریخچه تعطیلی در PostgreSQL
- [x] هماهنگ‌سازی اعلان‌های تعطیلی

## زیرساخت و امنیت

- [x] تفکیک شبکه‌های Backend و Database
- [x] HTTPS و Reverse Proxy
- [x] Docker Secrets
- [x] Healthcheck سرویس‌ها
- [x] GitHub Actions
- [x] انتشار Image در GHCR
- [x] محیط مستقل Staging
- [x] تفکیک نقش‌های PostgreSQL در Staging
- [x] تفکیک Secretهای PostgreSQL در Staging
- [x] سرویس مستقل Migrator در Staging
- [x] اصلاح اسکریپت استقرار برای Migrator
- [x] اعتبارسنجی سخت‌گیرانه OpenAPI در محیط تست
- [x] افزودن OpenAPI Validation به Workflow
- [x] تأیید اجرای Workflow جدید در GitHub Actions
- [x] بازیابی کامل Backup دیتابیس Staging در محیط مستقل
- [x] استقرار نسخه جدید در Staging
- [x] آزمایش Migrationهای جدید با Migrator محدود در Recovery
- [x] اجرای Migrationهای جدید در Staging
- [x] تست عملیاتی نسخه جدید در Staging
- [x] دو آزمایش بازیابی دیتابیس واقعی Production
- [x] اعتبارسنجی یکپارچگی داده‌های مالی در Recovery
- [x] پیاده‌سازی Maintenance Mode
- [x] پیاده‌سازی Bootstrap دیتابیس Production
- [x] مجوز مستقل Bootstrap و Migration
- [x] محافظ Rollback و Recovery Guard
- [x] ذخیره پایدار SHA نسخه مستقر
- [x] تفکیک Secretهای Runtime و Migrator در سورس
- [x] تست ۳۶ سناریوی شبیه‌سازی‌شده Production
- [x] تفکیک نقش‌های PostgreSQL در Production
- [x] انتشار کنترل‌شده نسخه جدید در Production
- [x] پاک‌سازی محیط‌های موقت Recovery
- [ ] آزمایش بازیابی کامل زیرساخت Production


## وضعیت تست‌ها

آخرین نتایج ثبت‌شده محلی:

- Backend: 288 passed (latest verified application release)
- Frontend: 163 passed
- Deployment safety: 28 Python tests passed
- Production deployment: 36 simulated scenarios passed
- Shell deployment guards: 3 passed
- Ruff: passed
- ESLint: passed
- TypeScript: passed
- Production build: passed
- Strict OpenAPI validation: passed

این نتایج جایگزین تست عملیاتی Staging نیستند.

## Backlog

- [ ] بررسی جست‌وجوی Debounce اعضای گروه‌ها
- [ ] بررسی تکمیل مدیریت دسته‌بندی کاتالوگ
- [ ] آزمایش کامل نصب PWA روی Android و iOS
- [ ] بررسی رفتار Service Worker و Offline
- [ ] بررسی Transactional Outbox برای تحویل پایدار اعلان‌ها
- [ ] تست هم‌زمانی واقعی Callbackهای اعلان
- [ ] محدودسازی دقیق‌تر دسترسی Runtime به جدول‌های حساس
- [ ] مستندسازی قابل بازتولید زیرساخت Staging
- [ ] پیاده‌سازی Blue/Green Deployment
- [ ] بررسی فرایند ساخت اپلیکیشن Android و iOS

## مستندات

- [README English](README.md)
- [README فارسی](README-fa.md)
- [Database Security](docs/database-security.md)
- [Staging Deployment](docs/staging-deployment.md)
- [Production Deployment](docs/production-deployment.md)
- [Backup and Recovery](docs/backup-restore.md)
- [Holiday Management](docs/holiday-management.md)

## قواعد انتشار

- تست‌های دیتابیس فقط در محیط مستقل اجرا شوند.
- Secretها و Backupها وارد Git نشوند.
- Migration بدون Backup معتبر انجام نشود.
- Rollback ایمیج با Rollback دیتابیس یکسان نیست.
- استقرار Production نیازمند تأیید صریح است.
- قابلیت‌های جدید ابتدا در Staging اعتبارسنجی شوند.

## نتیجه استقرار Production ـ ۱۴ آذر ۱۴۰۵

- [x] استقرار نسخه 685300c
- [x] تأیید سلامت هر شش کانتینر
- [x] اعمال تمام ۵۴ Migration
- [x] تفکیک Runtime و Migrator
- [x] تأیید SCRAM و مالکیت جداول
- [x] بازیابی Backup نهایی Production
- [x] تأیید یکپارچگی تاریخچه رزروها
- [x] عدم اختلاف مالی در حسابرسی قبل و بعد
- [x] حذف مجوزهای موقت استقرار
- [x] فعال‌سازی مجدد CI/CD
- [x] غیرفعال‌سازی Maintenance
- [x] پاک‌سازی محیط‌های آزمایشی Recovery
