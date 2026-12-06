#!/usr/bin/env python3

"""Real Chromium smoke tests against deployed Foodesk staging."""

import os
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright, expect


BASE_URL = os.environ.get(
    "STAGING_BASE_URL",
    "http://127.0.0.1:18080",
).rstrip("/")

parsed = urlparse(BASE_URL)

assert parsed.scheme == "http"
assert parsed.hostname == "127.0.0.1"
assert parsed.port == 18080
assert not parsed.username
assert not parsed.password

TIMEOUT = 30000


def verify_browser(browser, name, viewport):
    context = browser.new_context(
        viewport=viewport,
        service_workers="block",
        locale="fa-IR",
    )

    page = context.new_page()
    page.set_default_timeout(TIMEOUT)

    page_errors = []
    failed_requests = []
    server_errors = []
    loaded_assets = set()

    def on_failed(request):
        if request.resource_type in (
            "document",
            "script",
            "stylesheet",
            "xhr",
            "fetch",
        ):
            failed_requests.append(
                f"{request.resource_type}: {request.url}"
            )

    def on_response(response):
        request = response.request
        resource = request.resource_type

        if response.status >= 500:
            server_errors.append(
                f"{response.status}: {response.url}"
            )

        if resource in ("script", "stylesheet"):
            if 200 <= response.status < 300:
                loaded_assets.add(resource)
            elif response.status >= 400:
                failed_requests.append(
                    f"{response.status}: {response.url}"
                )

    page.on("pageerror", lambda error: page_errors.append(str(error)))
    page.on("requestfailed", on_failed)
    page.on("response", on_response)

    try:
        health = context.request.get(
            BASE_URL + "/api/v1/health",
            timeout=TIMEOUT,
        )

        assert health.status == 200
        assert health.json().get("status") == "ok"

        print(f"{name}: API_HEALTH=PASS")

        response = page.goto(
            BASE_URL + "/",
            wait_until="networkidle",
            timeout=TIMEOUT,
        )

        assert response is not None
        assert response.status == 200

        heading = page.locator("#login-title")
        username = page.locator("#personnel-number")
        password = page.locator("#password")
        submit = page.locator('form button[type="submit"]')

        expect(heading).to_be_visible()
        expect(heading).to_have_text("ورود به حساب")
        expect(username).to_be_visible()
        expect(password).to_be_visible()
        expect(submit).to_be_visible()
        expect(submit).to_be_enabled()

        expect(username).to_have_attribute("name", "username")
        expect(password).to_have_attribute("type", "password")

        assert username.evaluate("(el) => el.required")
        assert password.evaluate("(el) => el.required")

        print(f"{name}: LOGIN_RENDER=PASS")

        assert "script" in loaded_assets
        assert "stylesheet" in loaded_assets

        print(f"{name}: JS_CSS_ASSETS=PASS")

        password.fill("browser-smoke-test")

        page.get_by_role(
            "button",
            name="نمایش رمز عبور",
            exact=True,
        ).click()

        expect(password).to_have_attribute("type", "text")

        page.get_by_role(
            "button",
            name="مخفی کردن رمز عبور",
            exact=True,
        ).click()

        expect(password).to_have_attribute("type", "password")
        password.clear()

        print(f"{name}: PASSWORD_TOGGLE=PASS")

        submit.click()

        assert username.evaluate(
            "(el) => el.validity.valueMissing"
        )

        print(f"{name}: REQUIRED_FIELD_VALIDATION=PASS")

        assert page.evaluate(
            """() => document.documentElement.scrollWidth
                  <= window.innerWidth + 2"""
        )

        print(f"{name}: RESPONSIVE_LAYOUT=PASS")

        for route in (
            "/reservations",
            "/history",
            "/profile",
            "/management/groups",
        ):
            response = page.goto(
                BASE_URL + route,
                wait_until="networkidle",
                timeout=TIMEOUT,
            )

            assert response is not None
            assert response.status == 200

            expect(page.locator("#login-title")).to_be_visible()
            expect(page.locator("#personnel-number")).to_be_visible()

            print(f"{name}: AUTH_GUARD {route}=PASS")

        assert not page_errors, page_errors
        assert not failed_requests, failed_requests
        assert not server_errors, server_errors

        print(f"{name}: NO_JAVASCRIPT_ERRORS=PASS")
        print(f"{name}: NO_CRITICAL_NETWORK_ERRORS=PASS")
        print(f"{name}: NO_SERVER_ERRORS=PASS")
        print(f"{name}: BROWSER_SMOKE=SUCCESS")

    finally:
        context.close()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True)

    try:
        verify_browser(
            browser,
            "DESKTOP",
            {"width": 1440, "height": 900},
        )

        verify_browser(
            browser,
            "MOBILE",
            {"width": 390, "height": 844},
        )
    finally:
        browser.close()

print("STAGING_BROWSER_SMOKE=SUCCESS")
