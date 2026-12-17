# Documentation overlay | بسته مستندات

Base: 38e4642558ab4b6f35d26155a1f62e58386391a6. Apply to a clean feature branch, not directly to main or Production. Extract into a temporary directory, inspect, then copy files into checkout. Only README.md and README-fa.md replace existing tracked files; other files are new. Existing docs and code remain. Review `git status --short`, `git diff -- README.md README-fa.md`, inspect new files and run CI. Never deploy from the ZIP. Staging Compose is reconstructed; compare live sanitized Compose before use. Backup engine source absent. No live Docker/Nginx/DB test or deployment performed. Templates are examples.

مبنای بسته SHA بالا است. ابتدا در پوشه موقت و شاخه جدا استخراج و بازبینی کنید؛ فقط دو README موجود جایگزین می‌شوند و سایر فایل‌ها جدیدند. Compose استیجینگ نمونه بازسازی‌شده است. موتور Backup در سورس نیست. تست عملی محیط سرور انجام نشده؛ بسته Deploy نمی‌کند.
