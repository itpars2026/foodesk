# توسعه ایزوله

از Docker Engine جدا استفاده کنید؛ نام پروژه و کانتینرها با Production تداخل دارد. Git، Docker/Compose v2 و OpenSSL لازم‌اند؛ ابزار محلی Python 3.13/uv و Node 22/corepack/pnpm است. `.env.example` را به `.env` کپی کنید، چهار Secret توسعه را مطابق [تنظیمات](configuration.md) بسازید و شبکه `shared_net` و مسیر `/opt/food/media` را ایجاد کنید یا Bind توسعه را تغییر دهید. به‌ترتیب دستورات زیر را در محیط جدا اجرا کنید:

```sh
docker compose -f docker-compose.dev.yml up -d db redis
docker compose -f docker-compose.dev.yml build backend frontend
docker compose -f docker-compose.dev.yml run --rm backend python manage.py migrate
docker compose -f docker-compose.dev.yml up -d
docker compose -f docker-compose.dev.yml ps
```

فرانت localhost:5173 و بک‌اند localhost:8000. تست‌ها مطابق [CI/CD](ci-cd.md) فقط روی دیتابیس مستقل؛ حساب مدیر آزمایشی فقط در توسعه ایجاد شود.
