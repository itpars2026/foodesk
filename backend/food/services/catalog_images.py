from rest_framework.exceptions import ValidationError

from django.core.files.base import ContentFile

from io import BytesIO
from uuid import uuid4

from PIL import Image, ImageOps, UnidentifiedImageError

from food.validators import validate_catalog_image


def prepare_catalog_image(uploaded_file) -> ContentFile:
    """Validate and convert a catalog image to WebP."""

    validate_catalog_image(uploaded_file)

    try:
        uploaded_file.seek(0)

        with Image.open(uploaded_file) as image:
            image.load()
            processed = ImageOps.exif_transpose(image)

            if processed.mode not in ('RGB', 'RGBA'):
                processed = processed.convert('RGBA')

            output = BytesIO()
            processed.save(output, format='WEBP', quality=85, method=6)

        return ContentFile(output.getvalue(), name=f'{uuid4().hex}.webp')

    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as exc:
        raise ValidationError({'image': 'فایل تصویر معتبر یا قابل پردازش نیست.'}) from exc
