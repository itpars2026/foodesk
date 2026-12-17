# دیتابیس و Migration

فقط برای دیتابیس کاملاً جدید و خالی، رمزهای مدیر و دو نقش را آماده کنید، db و redis را اجرا کنید و ایمیج Backend را بسازید/دریافت کنید (Migrator دارای pull_policy: never است). در نشست خصوصی psql دو نقش LOGIN بدون Superuser/CREATEDB/CREATEROLE/REPLICATION/BYPASSRLS ایجاد و رمزها را با `\password` تعاملی تنظیم کنید؛ با فایل Secrets باید برابر باشند. دسترسی PUBLIC به دیتابیس و schema را لغو، CONNECT را به هر دو، USAGE schema به Runtime و USAGE/CREATE به Migrator بدهید. Default privileges برای Migrator شامل CRUD جدول و USAGE/SELECT sequence برای Runtime است. Migration با Migrator و سپس لغو INSERT/UPDATE/DELETE روی django_migrations برای Runtime. مالکیت و مجوزها را بررسی کنید. اسکریپت harden-production.sql برای دیتابیس قدیمی دارای django_migrations است، نه نصب خالی یا Staging. [SQL نمونه نصب تازه](../../deploy/database/fresh-roles.sql) را ببینید. رمز در SQL یا history ثبت نشود.

دیتابیس موجود: Runner تأییدشده، Backup و Restore معتبر، migrate --plan، توقف Writerها از جمله Celery، Guard بازیابی و SHA تأییدشده الزامی است. Runtime نباید Migration اجرا کند. بازگردانی دیتابیس خودکار ممنوع. [راهنمای نقش‌ها](../database-security.md).
## نمونه دستور فقط نصب تازه تولید

```sh
docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -U food_reservation -d food_reservation < deploy/database/fresh-roles.sql
docker compose exec db psql -X -U food_reservation -d food_reservation
```

در psql خصوصی `SET password_encryption='scram-sha-256';` سپس `\password foodesk_runtime` و `\password foodesk_migrator` با رمز متناظر Secret، سپس `ALTER ROLE foodesk_runtime LOGIN; ALTER ROLE foodesk_migrator LOGIN;` و `\q`. برای Staging مسیر مستقل و `-U foodesk_staging -d food_staging` و مسیر SQL بازبینی‌شده را استفاده کنید. پس از Migration دستور `REVOKE INSERT,UPDATE,DELETE ON public.django_migrations FROM foodesk_runtime;` را در psql مدیر اجرا کنید. مالکیت، نقش، دسترسی Runtime و Migration را بررسی کنید. روی DB موجود تکرار نشود.
