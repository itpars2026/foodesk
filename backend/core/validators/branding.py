from django.core.exceptions import ValidationError

from PIL import Image, UnidentifiedImageError

MAX_BRAND_IMAGE_SIZE = 2 * 1024 * 1024
MAX_BRAND_IMAGE_PIXELS = 4_000_000
ALLOWED_BRAND_IMAGE_FORMATS = frozenset({'PNG', 'JPEG', 'WEBP'})


def validate_brand_image(uploaded_file):
    if uploaded_file.size <= 0 or uploaded_file.size > MAX_BRAND_IMAGE_SIZE:
        raise ValidationError('حجم تصویر باید بین 1 بایت و 2 مگابایت باشد.')

    original_position = uploaded_file.tell()

    try:
        uploaded_file.seek(0)

        with Image.open(uploaded_file) as image:
            if image.format not in ALLOWED_BRAND_IMAGE_FORMATS:
                raise ValidationError('فقط PNG، JPEG و WebP مجاز هستند.')

            width, height = image.size

            if width <= 0 or height <= 0 or width * height > MAX_BRAND_IMAGE_PIXELS:
                raise ValidationError('ابعاد تصویر مجاز نیست.')

            image.verify()

    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as exc:
        raise ValidationError('فایل تصویر معتبر نیست.') from exc

    finally:
        uploaded_file.seek(original_position)
