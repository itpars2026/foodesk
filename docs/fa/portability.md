# بررسی انتقال‌پذیری

نام Foodesk و هویت سرویس‌ها حفظ شده‌اند. دامنه با render.py، تنظیمات Django و DNS تغییر می‌کند. برای مخزن جدید GHCR، Workflow، بررسی Release، Git remote و دسترسی Registry بازبینی شود. برای مسیر متفاوت `/opt/food`، `/opt/food-staging`، `/opt/nginx`، `/opt/foodesk-releases`، مسیر Backup/Maintenance، Bind Media، ذخیره Release و IP SSH/Tailscale بررسی شود. نام کانتینر و پروژه، DB/Role SQL، Guard نام Volume، Health URL و Lock هم ثابت‌اند. با `git grep -nE '/opt/|ghcr.io/|foodesk\.ir|18080|foodesk-staging-v2'` به‌صورت خصوصی جستجو کنید. جایگزینی انبوه بدون تست ممنوع. مستندات تاریخی docs باقی می‌مانند؛ تاریخ و تعداد تست قدیمی تضمین وضعیت جاری نیست. بسته Workflow و کد برنامه را تغییر نمی‌دهد.

به‌خصوص scripts/production-maintenance.sh نام دامنه اصلی را در curl --resolve ثابت کرده؛ تغییر Nginx به‌تنهایی Runner را قابل انتقال نمی‌کند. deploy-ghcr.sh، deploy-staging-run.sh، deploy-staging.sh، scripts/release و Workflowها و تست‌های متناظر را با حفظ Guard بررسی کنید.
