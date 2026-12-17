# نصب Production روی سرور تازه و به‌روزرسانی

مسیر مرجع `/opt/food` برای برنامه، `/opt/nginx` برای پروکسی، `/opt/food-staging` اختیاری و `/opt/foodesk-releases` آرشیو است. Docker/Compose v2، Git، OpenSSL، Python 3 و ابزار صدور TLS را نصب کنید. DNS، فایروال ۸۰/۴۴۳ و SSH کنترل‌شده. مخزن خود را در SHA تأییدشده Clone کنید؛ ابتدا مسیر مرجع را حفظ کنید چون اسکریپت و Media ثابت‌اند. فقط برای نصب تازه env نمونه تولید را کپی، [Secrets](configuration.md) را بسازید، `/opt/food/media` و `/opt/food/backups` و شبکه `shared_net` را آماده و مالکیت Media را بررسی کنید. فقط نصب جدید:

```sh
docker compose config --quiet
docker compose up -d db redis
docker compose build backend frontend
# ابتدا مراحل ساخت نقش در database.md
docker compose --profile migration run --rm migrator python manage.py migrate --plan
docker compose --profile migration run --rm migrator python manage.py migrate
# ابتدا بررسی و لغو مجوزهای پس از Migration
docker compose up -d --no-build backend celery frontend
docker compose ps
docker compose exec -T backend python manage.py migrate --check
```

برای GHCR به‌جای Build، ایمیج SHA دقیق و متغیرهای Image را تنظیم کنید. در نصب موجود latest قابل تغییر استفاده نشود. [Nginx](nginx.md)، سلامت HTTPS/API، redirect ادمین، Login/CSRF، Worker و Backup را بررسی کنید. ایجاد Superuser تعاملی فقط نصب تازه. برای Release تولید موجود از CI/CD با تأیید دستی استفاده کنید؛ Guard و Lock دور زده نشوند. [Runbook قبلی](../production-deployment.md) و [انتقال‌پذیری](portability.md).
