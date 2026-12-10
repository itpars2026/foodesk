from django.contrib import admin
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings

from io import BytesIO
from tempfile import TemporaryDirectory

from PIL import Image

from food.forms import DrinkAdminForm, FoodAdminForm, SideAdminForm
from food.models import Drink, Food, Side
from food.serializers import DrinkSerializer, FoodSerializer, SideSerializer


def make_image(filename='test.png', image_format='PNG'):
    buffer = BytesIO()
    Image.new('RGB', (64, 64), '#397D8D').save(
        buffer,
        format=image_format,
    )
    return SimpleUploadedFile(
        filename,
        buffer.getvalue(),
        content_type='image/png' if image_format == 'PNG' else 'image/jpeg',
    )


class CatalogImageTests(TestCase):
    def setUp(self):
        self.media_directory = TemporaryDirectory()
        self.addCleanup(self.media_directory.cleanup)

        media_override = override_settings(
            MEDIA_ROOT=self.media_directory.name,
        )
        media_override.enable()
        self.addCleanup(media_override.disable)

    def test_api_serializers_convert_uploaded_images_to_webp(self):
        cases = (
            (
                FoodSerializer,
                Food,
                {'name': 'Test Food', 'price': 100_000, 'container_price': 10_000},
            ),
            (
                SideSerializer,
                Side,
                {'name': 'Test Side', 'price': 20_000},
            ),
            (
                DrinkSerializer,
                Drink,
                {'name': 'Test Drink', 'price': 15_000},
            ),
        )

        for serializer_class, model, fields in cases:
            with self.subTest(model=model.__name__):
                serializer = serializer_class(
                    data={
                        **fields,
                        'image': make_image(),
                    }
                )

                self.assertTrue(serializer.is_valid(), serializer.errors)
                instance = serializer.save()

                self.assertTrue(instance.image.name.endswith('.webp'))

                with instance.image.open('rb') as file, Image.open(file) as image:
                    self.assertEqual(image.format, 'WEBP')

    def test_invalid_image_is_rejected(self):
        image = SimpleUploadedFile(
            'fake.png',
            b'this is not a real image',
            content_type='image/png',
        )

        serializer = SideSerializer(
            data={
                'name': 'Invalid Image',
                'price': 20_000,
                'image': image,
            }
        )

        self.assertFalse(serializer.is_valid())
        self.assertIn('image', serializer.errors)
        self.assertFalse(Side.objects.filter(name='Invalid Image').exists())

    def test_updating_price_preserves_existing_image(self):
        serializer = FoodSerializer(
            data={
                'name': 'Original Food',
                'price': 100_000,
                'container_price': 10_000,
                'image': make_image(),
            }
        )
        self.assertTrue(serializer.is_valid(), serializer.errors)
        food = serializer.save()

        original_image = food.image.name

        updated = FoodSerializer(food, data={'price': 200_000}, partial=True)

        self.assertTrue(updated.is_valid(), updated.errors)
        updated.save()

        food.refresh_from_db()

        self.assertEqual(food.image.name, original_image)
        self.assertTrue(food.image.storage.exists(original_image))

    def test_admin_forms_use_shared_image_processing(self):
        cases = (
            (
                FoodAdminForm,
                Food,
                {'name': 'Admin Food', 'price': 100_000, 'container_price': 10_000},
            ),
            (
                SideAdminForm,
                Side,
                {'name': 'Admin Side', 'price': 20_000},
            ),
            (
                DrinkAdminForm,
                Drink,
                {'name': 'Admin Drink', 'price': 15_000},
            ),
        )

        for form_class, model, fields in cases:
            with self.subTest(model=model.__name__):
                form = form_class(data=fields, files={'image': make_image()})

                self.assertTrue(form.is_valid(), form.errors)
                instance = form.save()

                self.assertTrue(instance.image.name.endswith('.webp'))

                with instance.image.open('rb') as file, Image.open(file) as image:
                    self.assertEqual(image.format, 'WEBP')

                self.assertIs(admin.site._registry[model].form, form_class)

    def test_catalog_http_multipart_upload(self):
        from rest_framework.test import APIClient

        from django.contrib.auth import get_user_model
        from django.urls import reverse

        user_model = get_user_model()
        user = user_model.objects.create_superuser(
            username='catalog-image-admin',
            password='TestPassword_123!',
        )

        if hasattr(user, 'must_change_password'):
            user.must_change_password = False
            user.save(update_fields=['must_change_password'])

        client = APIClient()
        client.force_authenticate(user=user)

        cases = (
            (
                'food-list',
                Food,
                {
                    'name': 'HTTP Food',
                    'price': 100_000,
                    'container_price': 10_000,
                },
            ),
            (
                'side-list',
                Side,
                {
                    'name': 'HTTP Side',
                    'price': 20_000,
                },
            ),
            (
                'drink-list',
                Drink,
                {
                    'name': 'HTTP Drink',
                    'price': 15_000,
                },
            ),
        )

        for route, model, fields in cases:
            with self.subTest(route=route):
                response = client.post(
                    reverse(route),
                    {
                        **fields,
                        'image': make_image(),
                    },
                    format='multipart',
                )

                self.assertEqual(response.status_code, 201, response.content)

                instance = model.objects.get(pk=response.data['id'])

                self.assertTrue(instance.image.name.endswith('.webp'))

                self.assertTrue(instance.image.storage.exists(instance.image.name))

                self.assertIn('image_data', response.data)
                self.assertIn(instance.image.name, response.data['image_data']['url'])

                with instance.image.open('rb') as file, Image.open(file) as image:
                    self.assertEqual(image.format, 'WEBP')

    def test_image_only_patch_preserves_base_and_monthly_prices(self):
        from rest_framework.test import APIClient

        from django.contrib.auth import get_user_model
        from django.urls import reverse

        from food.models import PricingAuditLog
        from food.services.monthly_pricing import MonthlyPricingService

        actor = get_user_model().objects.create_user(
            username='image-pricing-admin',
            password='test-password',
            is_superuser=True,
            is_staff=True,
            must_change_password=False,
        )

        client = APIClient()
        client.force_authenticate(user=actor)

        food = Food.objects.create(
            name='Image test food',
            price=100000,
            container_price=10000,
        )

        side = Side.objects.create(
            name='Image test side',
            price=15000,
        )

        drink = Drink.objects.create(
            name='Image test drink',
            price=8000,
        )

        periods = []

        for month, increase in ((9, 0), (10, 30000)):
            period = MonthlyPricingService.create_period(
                year=1405,
                month=month,
                actor=actor,
            )

            MonthlyPricingService.set_prices(
                period_id=period.pk,
                actor=actor,
                foods=[
                    {
                        'food_id': food.pk,
                        'price': 180000 + increase,
                        'container_price': 20000,
                    }
                ],
                sides=[
                    {
                        'side_id': side.pk,
                        'price': 25000 + increase,
                    }
                ],
                drinks=[
                    {
                        'drink_id': drink.pk,
                        'price': 12000 + increase,
                    }
                ],
            )

            if month == 9:
                MonthlyPricingService.lock_period(
                    period_id=period.pk,
                    actor=actor,
                )

            period.refresh_from_db()
            periods.append(period)

        before = {period.pk: MonthlyPricingService.snapshot(period) for period in periods}

        audit_count = PricingAuditLog.objects.count()

        for route, item in (
            ('food-detail', food),
            ('side-detail', side),
            ('drink-detail', drink),
        ):
            with self.subTest(route=route):
                original_name = item.name
                original_price = item.price
                original_image = item.image.name

                original_container = getattr(
                    item,
                    'container_price',
                    None,
                )

                response = client.patch(
                    reverse(route, args=[item.pk]),
                    {'image': make_image()},
                    format='multipart',
                )

                self.assertEqual(
                    response.status_code,
                    200,
                    response.data,
                )

                item.refresh_from_db()

                self.assertEqual(item.name, original_name)
                self.assertEqual(item.price, original_price)

                self.assertEqual(
                    getattr(item, 'container_price', None),
                    original_container,
                )

                self.assertNotEqual(item.image.name, original_image)
                self.assertTrue(item.image.name.endswith('.webp'))
                self.assertTrue(item.image.storage.exists(item.image.name))

                with item.image.open('rb') as file, Image.open(file) as image:
                    self.assertEqual(image.format, 'WEBP')

                for period in periods:
                    period.refresh_from_db()

                    self.assertEqual(
                        MonthlyPricingService.snapshot(period),
                        before[period.pk],
                    )

                    self.assertEqual(
                        period.is_locked,
                        period.jalali_month == 9,
                    )

                self.assertEqual(
                    PricingAuditLog.objects.count(),
                    audit_count,
                )

    def test_image_only_patch_requires_catalog_change_permission(self):
        from rest_framework.test import APIClient

        from django.contrib.auth import get_user_model
        from django.contrib.auth.models import Permission
        from django.urls import reverse

        actor = get_user_model().objects.create_user(
            username='pricing-only-image-user',
            password='test-password',
            must_change_password=False,
        )

        actor.user_permissions.add(
            Permission.objects.get(
                content_type__app_label='food',
                codename='manage_monthly_pricing',
            ),
        )

        client = APIClient()
        client.force_authenticate(user=actor)

        food = Food.objects.create(
            name='Protected food',
            price=100000,
            container_price=10000,
        )

        original_image = food.image.name

        response = client.patch(
            reverse('food-detail', args=[food.pk]),
            {'image': make_image()},
            format='multipart',
        )

        self.assertEqual(response.status_code, 403)

        food.refresh_from_db()

        self.assertEqual(food.image.name, original_image)
        self.assertEqual(food.price, 100000)
        self.assertEqual(food.container_price, 10000)

    def test_invalid_image_patch_preserves_existing_product(self):
        from rest_framework.test import APIClient

        from django.contrib.auth import get_user_model
        from django.urls import reverse

        actor = get_user_model().objects.create_user(
            username='invalid-image-admin',
            password='test-password',
            is_superuser=True,
            is_staff=True,
            must_change_password=False,
        )

        client = APIClient()
        client.force_authenticate(user=actor)

        serializer = FoodSerializer(
            data={
                'name': 'Protected image',
                'price': 100000,
                'container_price': 10000,
                'image': make_image(),
            }
        )

        self.assertTrue(serializer.is_valid(), serializer.errors)

        food = serializer.save()
        original_image = food.image.name

        response = client.patch(
            reverse('food-detail', args=[food.pk]),
            {
                'image': SimpleUploadedFile(
                    'invalid.png',
                    b'invalid image content',
                    content_type='image/png',
                ),
            },
            format='multipart',
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn('image', response.data)

        food.refresh_from_db()

        self.assertEqual(food.image.name, original_image)
        self.assertEqual(food.price, 100000)
        self.assertEqual(food.container_price, 10000)
        self.assertTrue(food.image.storage.exists(original_image))
