// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it } from 'vitest';

const source = readFileSync(
  resolve(
    import.meta.dirname,
    '../../../../../backend/common/static/js/admin/jalali-datepicker.js',
  ),
  'utf8',
);

const instances: JSDOM[] = [];

function createCalendar({
  value = '',
  timeZone = 'Asia/Tehran',
  now = '2026-12-11T12:00:00Z',
  disabled = false,
}: {
  value?: string;
  timeZone?: string;
  now?: string;
  disabled?: boolean;
} = {}) {
  const dom = new JSDOM(
    '<!doctype html><html><body></body></html>',
    { runScripts: 'outside-only' },
  );

  instances.push(dom);

  const { window } = dom;
  const { document } = window;

  const OriginalDate = window.Date;

  window.Date = new Proxy(OriginalDate, {
    construct(target, args, newTarget) {
      return Reflect.construct(
        target,
        args.length === 0 ? [now] : args,
        newTarget,
      );
    },

    apply(target) {
      return new target(now).toString();
    },

    get(target, property, receiver) {
      if (property === 'now') {
        return () => target.parse(now);
      }

      return Reflect.get(target, property, receiver);
    },
  });

  const input = document.createElement('input');

  input.className = 'foodesk-jalali-date';
  input.dataset.jalaliTimeZone = timeZone;
  input.value = value;
  input.disabled = disabled;

  document.body.append(input);

  window.eval(source);

  document.dispatchEvent(
    new window.Event('DOMContentLoaded'),
  );

  function popup() {
    return document.querySelector(
      '.foodesk-jalali-popup',
    );
  }

  function days() {
    return Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        '.foodesk-jalali-day',
      ),
    );
  }

  function open() {
    input.click();
  }

  function selectDay(day: number) {
    const button = days()[day - 1];

    if (!button) {
      throw new Error(`Missing calendar day: ${day}`);
    }

    button.click();
  }

  return {
    window,
    document,
    input,
    popup,
    days,
    open,
    selectDay,
  };
}

afterEach(() => {
  for (const instance of instances.splice(0)) {
    instance.window.close();
  }
});

describe('Common Jalali admin datepicker', () => {
  it('initializes the date input', () => {
    const { input } = createCalendar();

    expect(input.dataset.jalaliReady).toBe('true');
    expect(input.getAttribute('aria-haspopup')).toBe('dialog');
  });

  it('opens the calendar', () => {
    const calendar = createCalendar();

    calendar.open();

    expect(calendar.popup()).not.toBeNull();
    expect(calendar.input.getAttribute('aria-expanded')).toBe('true');
  });

  it('closes the calendar on a second click', () => {
    const calendar = createCalendar();

    calendar.open();
    calendar.open();

    expect(calendar.popup()).toBeNull();
  });

  it('uses the existing Jalali date', () => {
    const calendar = createCalendar({
      value: '1405/01/01',
    });

    calendar.open();

    expect(calendar.days()).toHaveLength(31);

    expect(
      calendar.document.querySelector('.is-selected'),
    ).toBe(calendar.days()[0]);
  });

  it('accepts Persian digits in the initial date', () => {
    const calendar = createCalendar({
      value: '۱۴۰۵/۰۱/۰۱',
    });

    calendar.open();

    expect(
      calendar.document.querySelector('.is-selected'),
    ).toBe(calendar.days()[0]);
  });

  it('accepts Arabic digits in the initial date', () => {
    const calendar = createCalendar({
      value: '١٤٠٥/٠١/٠١',
    });

    calendar.open();

    expect(
      calendar.document.querySelector('.is-selected'),
    ).toBe(calendar.days()[0]);
  });

  it('selects a date in normalized Jalali format', () => {
    const calendar = createCalendar({
      value: '1405/01/01',
    });

    calendar.open();
    calendar.selectDay(15);

    expect(calendar.input.value).toBe('1405/01/15');
    expect(calendar.popup()).toBeNull();
  });

  it('dispatches input and change events', () => {
    const calendar = createCalendar();

    const events: string[] = [];

    calendar.input.addEventListener(
      'input',
      () => events.push('input'),
    );

    calendar.input.addEventListener(
      'change',
      () => events.push('change'),
    );

    calendar.open();
    calendar.selectDay(15);

    expect(events).toEqual(['input', 'change']);
  });

  it('uses Tehran date after local midnight', () => {
    const calendar = createCalendar({
      now: '2026-12-10T21:00:00Z',
      timeZone: 'Asia/Tehran',
    });

    calendar.open();

    expect(
      calendar.document.querySelector('.is-today'),
    ).toBe(calendar.days()[19]);
  });

  it('respects UTC when configured explicitly', () => {
    const calendar = createCalendar({
      now: '2026-12-10T21:00:00Z',
      timeZone: 'UTC',
    });

    calendar.open();

    expect(
      calendar.document.querySelector('.is-today'),
    ).toBe(calendar.days()[18]);
  });

  it('opens the correct month across the Tehran month boundary', () => {
    const calendar = createCalendar({
      now: '2026-12-21T21:00:00Z',
      timeZone: 'Asia/Tehran',
    });

    calendar.open();
    calendar.selectDay(1);

    expect(calendar.input.value).toBe('1405/10/01');
  });

  it('handles a 31-day Jalali month', () => {
    const calendar = createCalendar({
      value: '1405/01/01',
    });

    calendar.open();

    expect(calendar.days()).toHaveLength(31);
  });

  it('handles a 30-day Jalali month', () => {
    const calendar = createCalendar({
      value: '1405/09/01',
    });

    calendar.open();

    expect(calendar.days()).toHaveLength(30);
  });

  it('handles leap-year Esfand', () => {
    const calendar = createCalendar({
      value: '1403/12/01',
    });

    calendar.open();

    expect(calendar.days()).toHaveLength(30);
  });

  it('handles non-leap-year Esfand', () => {
    const calendar = createCalendar({
      value: '1404/12/01',
    });

    calendar.open();

    expect(calendar.days()).toHaveLength(29);
  });

  it('navigates from Esfand to Farvardin', () => {
    const calendar = createCalendar({
      value: '1404/12/01',
    });

    calendar.open();

    calendar.document
      .querySelector<HTMLButtonElement>(
        '.foodesk-jalali-nav[aria-label="ماه بعد"]',
      )!
      .click();

    calendar.selectDay(1);

    expect(calendar.input.value).toBe('1405/01/01');
  });

  it('navigates from Farvardin to Esfand', () => {
    const calendar = createCalendar({
      value: '1405/01/01',
    });

    calendar.open();

    calendar.document
      .querySelector<HTMLButtonElement>(
        '.foodesk-jalali-nav[aria-label="ماه قبل"]',
      )!
      .click();

    calendar.selectDay(1);

    expect(calendar.input.value).toBe('1404/12/01');
  });

  it('closes the calendar on Escape', () => {
    const calendar = createCalendar();

    calendar.open();

    calendar.document.dispatchEvent(
      new calendar.window.KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
      }),
    );

    expect(calendar.popup()).toBeNull();
  });

  it('opens the calendar using ArrowDown', () => {
    const calendar = createCalendar();

    calendar.input.dispatchEvent(
      new calendar.window.KeyboardEvent('keydown', {
        key: 'ArrowDown',
        bubbles: true,
      }),
    );

    expect(calendar.popup()).not.toBeNull();
  });

  it('does not open a disabled input', () => {
    const calendar = createCalendar({
      disabled: true,
    });

    calendar.open();

    expect(calendar.popup()).toBeNull();
  });

  it('does not overwrite an invalid initial value', () => {
    const calendar = createCalendar({
      value: '1404/12/30',
    });

    calendar.open();

    expect(calendar.input.value).toBe('1404/12/30');

    expect(
      calendar.document.querySelector('.is-selected'),
    ).toBeNull();
  });
});
