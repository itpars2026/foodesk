from django.core.exceptions import ImproperlyConfigured

import os
from pathlib import Path
from urllib.parse import quote

from config.env import get_csv, get_secret
from core.branding import (
    admin_site_favicon,
    admin_site_header,
    admin_site_icon,
    admin_site_logo,
    admin_site_title,
)

BASE_DIR = Path(__file__).resolve().parents[2]
REPOSITORY_DIR = BASE_DIR.parent

SECRET_KEY = get_secret(
    'DJANGO_SECRET_KEY',
    default_file=REPOSITORY_DIR / 'secrets' / 'django_secret_key.txt',
)

DEBUG = False
ALLOWED_HOSTS = get_csv('DJANGO_ALLOWED_HOSTS', default='localhost,127.0.0.1')
CSRF_TRUSTED_ORIGINS = get_csv('DJANGO_CSRF_TRUSTED_ORIGINS')

INSTALLED_APPS = [
    'unfold',
    'unfold.contrib.filters',
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    # 3rd party apps
    'rest_framework',
    'drf_spectacular',
    # local apps
    'common',
    'core',
    'food',
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [BASE_DIR / 'common' / 'templates'],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'
ASGI_APPLICATION = 'config.asgi.application'

DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.postgresql',
        'NAME': os.getenv('POSTGRES_DB', 'food_reservation'),
        'USER': os.getenv('POSTGRES_USER', 'food_reservation'),
        'PASSWORD': get_secret(
            'POSTGRES_PASSWORD',
            default_file=REPOSITORY_DIR / 'secrets' / 'postgres_password.txt',
        ),
        'HOST': os.getenv('POSTGRES_HOST', 'localhost'),
        'PORT': os.getenv('POSTGRES_PORT', '5432'),
        'CONN_MAX_AGE': 60,
        'CONN_HEALTH_CHECKS': True,
    }
}

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

LANGUAGE_CODE = 'fa-ir'
TIME_ZONE = 'Asia/Tehran'

# Reservation deadline: specified hour on the day before the menu date.
_cutoff_raw = os.getenv('RESERVATION_CUTOFF_HOUR', '10')
try:
    RESERVATION_CUTOFF_HOUR = int(_cutoff_raw)
except (TypeError, ValueError) as exc:
    raise ImproperlyConfigured('RESERVATION_CUTOFF_HOUR must be an integer between 0 and 23.') from exc

if not 0 <= RESERVATION_CUTOFF_HOUR <= 23:
    raise ImproperlyConfigured('RESERVATION_CUTOFF_HOUR must be between 0 and 23.')
# Monthly subsidy is opt-in at the deployment level.
# Missing, empty, or false-like values disable the feature.
MONTHLY_SUBSIDY_ENABLED = os.getenv('MONTHLY_SUBSIDY_ENABLED', '').strip().lower() in {'1', 'true', 'yes', 'on'}

_subsidy_cutoff_raw = os.getenv('MONTHLY_SUBSIDY_CUTOFF_DAY', '20')
try:
    MONTHLY_SUBSIDY_CUTOFF_DAY = int(_subsidy_cutoff_raw)
except (TypeError, ValueError) as exc:
    raise ImproperlyConfigured('MONTHLY_SUBSIDY_CUTOFF_DAY must be an integer between 1 and 29.') from exc

if not 1 <= MONTHLY_SUBSIDY_CUTOFF_DAY <= 29:
    raise ImproperlyConfigured('MONTHLY_SUBSIDY_CUTOFF_DAY must be between 1 and 29.')

USE_I18N = True
USE_TZ = True

STATIC_URL = 'static/'
STATICFILES_DIRS = [
    BASE_DIR / 'static',
]
STATIC_ROOT = BASE_DIR / 'staticfiles'

MEDIA_URL = '/media/'
MEDIA_ROOT = BASE_DIR / 'media'

# Employee workbooks must never use public media storage.
EMPLOYEE_IMPORT_ROOT = Path(os.getenv('EMPLOYEE_IMPORT_ROOT', str(Path.home() / '.foodesk' / 'employee-imports')))
EMPLOYEE_IMPORT_MAX_BYTES = 5 * 1024 * 1024
EMPLOYEE_IMPORT_MAX_ROWS = 2000
EMPLOYEE_IMPORT_HASH_THREADS = os.getenv('EMPLOYEE_IMPORT_HASH_THREADS', '1').strip().lower()
if EMPLOYEE_IMPORT_HASH_THREADS not in {'auto', '1', '2', '3', '4'}:
    raise ImproperlyConfigured('EMPLOYEE_IMPORT_HASH_THREADS must be auto or an integer from 1 to 4.')

try:
    EMPLOYEE_IMPORT_SOFT_TIMEOUT = int(os.getenv('EMPLOYEE_IMPORT_SOFT_TIMEOUT', '5400'))
    EMPLOYEE_IMPORT_HARD_TIMEOUT = int(os.getenv('EMPLOYEE_IMPORT_HARD_TIMEOUT', '5700'))
    EMPLOYEE_IMPORT_RECOVERY_TIMEOUT = int(os.getenv('EMPLOYEE_IMPORT_RECOVERY_TIMEOUT', '7200'))
except ValueError as exc:
    raise ImproperlyConfigured('Employee import timeouts must be integer seconds.') from exc

if not (
    0 < EMPLOYEE_IMPORT_SOFT_TIMEOUT < EMPLOYEE_IMPORT_HARD_TIMEOUT
    and EMPLOYEE_IMPORT_HARD_TIMEOUT + 300 <= EMPLOYEE_IMPORT_RECOVERY_TIMEOUT < 86400
):
    raise ImproperlyConfigured(
        'Employee import requires 0 < soft < hard, recovery at least 300 seconds after hard, '
        'and recovery below 86400 seconds.'
    )

STORAGES = {
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
    'employee_imports': {
        'BACKEND': 'core.storage.PrivateEmployeeImportStorage',
        'OPTIONS': {
            'location': EMPLOYEE_IMPORT_ROOT,
            'file_permissions_mode': 0o600,
            'directory_permissions_mode': 0o700,
        },
    },
}
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
AUTH_USER_MODEL = 'core.CustomUser'

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'rest_framework.authentication.SessionAuthentication',
    ],
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticated',
        'core.permissions.HasChangedInitialPassword',
    ],
    'DEFAULT_SCHEMA_CLASS': 'drf_spectacular.openapi.AutoSchema',
}

SPECTACULAR_SETTINGS = {
    'TITLE': 'Food Reservation API',
    'DESCRIPTION': 'API for employee food reservations and food management.',
    'VERSION': '0.1.0',
    'SERVE_INCLUDE_SCHEMA': False,
}

UNFOLD = {
    'SITE_TITLE': admin_site_title,
    'SITE_HEADER': admin_site_header,
    'SITE_LOGO': admin_site_logo,
    'SITE_ICON': admin_site_icon,
    'SITE_SYMBOL': 'restaurant',
    'SITE_FAVICONS': [
        {'rel': 'icon', 'href': admin_site_favicon},
    ],
}


# Background task processing.
CELERY_BROKER_URL = os.getenv(
    'CELERY_BROKER_URL',
    'redis://127.0.0.1:6379/0',
)

if os.getenv('REDIS_PASSWORD_FILE'):
    redis_password = quote(get_secret('REDIS_PASSWORD'), safe='')
    CELERY_BROKER_URL = f'redis://:{redis_password}@redis:6379/0'

CELERY_BROKER_CONNECTION_RETRY_ON_STARTUP = True
CELERY_BROKER_CONNECTION_TIMEOUT = 5
# Late-acknowledged imports must not be redelivered while a valid worker runs.
CELERY_BROKER_TRANSPORT_OPTIONS = {'visibility_timeout': EMPLOYEE_IMPORT_RECOVERY_TIMEOUT + 300}

CELERY_ACCEPT_CONTENT = ['json']
CELERY_TASK_SERIALIZER = 'json'

CELERY_RESULT_BACKEND = None
CELERY_TASK_IGNORE_RESULT = True

CELERY_TIMEZONE = TIME_ZONE
CELERY_ENABLE_UTC = True

CELERY_WORKER_CONCURRENCY = 1
CELERY_WORKER_PREFETCH_MULTIPLIER = 1

CELERY_TASK_DEFAULT_QUEUE = 'food'
CELERY_TASK_PUBLISH_RETRY = False
