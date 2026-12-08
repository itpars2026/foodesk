import { StrictMode } from 'react'
import { act, cleanup, renderHook } from '@testing-library/react'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { useImagePreview } from '@/hooks/useImagePreview'

describe('Shared image preview lifecycle', () => {
  let sequence = 0

  const createObjectURL = vi.fn(
    () => `blob:test-image-${++sequence}`,
  )

  const revokeObjectURL = vi.fn()

  const firstFile = new File(
    ['first-image'],
    'first.png',
    { type: 'image/png' },
  )

  const secondFile = new File(
    ['second-image'],
    'second.webp',
    { type: 'image/webp' },
  )

  let previousCreate:
    PropertyDescriptor | undefined

  let previousRevoke:
    PropertyDescriptor | undefined

  beforeEach(() => {
    sequence = 0
    createObjectURL.mockClear()
    revokeObjectURL.mockClear()

    previousCreate = Object.getOwnPropertyDescriptor(
      URL,
      'createObjectURL',
    )

    previousRevoke = Object.getOwnPropertyDescriptor(
      URL,
      'revokeObjectURL',
    )

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    })

    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    })
  })

  afterEach(() => {
    // Unmount React before restoring the URL mocks.
    cleanup()

    if (previousCreate) {
      Object.defineProperty(
        URL,
        'createObjectURL',
        previousCreate,
      )
    } else {
      Reflect.deleteProperty(URL, 'createObjectURL')
    }

    if (previousRevoke) {
      Object.defineProperty(
        URL,
        'revokeObjectURL',
        previousRevoke,
      )
    } else {
      Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it('starts without an image or object URL', () => {
    const { result } = renderHook(useImagePreview)

    expect(result.current.file).toBeNull()
    expect(result.current.preview).toBeNull()

    expect(createObjectURL).not.toHaveBeenCalled()
  })

  it('preserves the selected file and creates its preview', () => {
    const { result } = renderHook(useImagePreview)

    act(() => {
      result.current.selectImage(firstFile)
    })

    expect(result.current.file).toBe(firstFile)

    expect(result.current.preview).toBe(
      'blob:test-image-1',
    )

    expect(createObjectURL).toHaveBeenCalledWith(
      firstFile,
    )

    console.info('IMAGE_PREVIEW_FILE_PRESERVED=SUCCESS')
  })

  it('releases the previous URL when replacing an image', () => {
    const { result } = renderHook(useImagePreview)

    act(() => {
      result.current.selectImage(firstFile)
    })

    act(() => {
      result.current.selectImage(secondFile)
    })

    expect(result.current.file).toBe(secondFile)

    expect(result.current.preview).toBe(
      'blob:test-image-2',
    )

    expect(revokeObjectURL).toHaveBeenCalledTimes(1)

    expect(revokeObjectURL).toHaveBeenCalledWith(
      'blob:test-image-1',
    )

    console.info('IMAGE_PREVIEW_REPLACEMENT_CLEANUP=SUCCESS')
  })

  it('releases intermediate URLs before React rerenders', () => {
    const { result } = renderHook(useImagePreview)

    act(() => {
      result.current.selectImage(firstFile)
      result.current.selectImage(secondFile)
      result.current.selectImage(firstFile)
    })

    expect(result.current.preview).toBe(
      'blob:test-image-3',
    )

    expect(revokeObjectURL.mock.calls).toEqual([
      ['blob:test-image-1'],
      ['blob:test-image-2'],
    ])

    console.info('IMAGE_PREVIEW_BATCHED_SELECTION_SAFE=SUCCESS')
  })

  it('clears the file and preview without duplicate cleanup', () => {
    const { result, unmount } =
      renderHook(useImagePreview)

    act(() => {
      result.current.selectImage(firstFile)
    })

    act(() => {
      result.current.clearImage()
      result.current.clearImage()
    })

    expect(result.current.file).toBeNull()
    expect(result.current.preview).toBeNull()

    unmount()

    expect(revokeObjectURL.mock.calls).toEqual([
      ['blob:test-image-1'],
    ])

    console.info('IMAGE_PREVIEW_CLEAR_IDEMPOTENT=SUCCESS')
  })

  it('releases the current URL on unmount', () => {
    const { result, unmount } =
      renderHook(useImagePreview)

    act(() => {
      result.current.selectImage(firstFile)
    })

    unmount()

    expect(revokeObjectURL.mock.calls).toEqual([
      ['blob:test-image-1'],
    ])

    console.info('IMAGE_PREVIEW_UNMOUNT_CLEANUP=SUCCESS')
  })

  it('keeps independent image selections isolated', () => {
    const first = renderHook(useImagePreview)
    const second = renderHook(useImagePreview)

    act(() => {
      first.result.current.selectImage(firstFile)
      second.result.current.selectImage(secondFile)
    })

    act(() => {
      first.result.current.clearImage()
    })

    expect(first.result.current.file).toBeNull()

    expect(second.result.current.file).toBe(
      secondFile,
    )

    expect(second.result.current.preview).toBe(
      'blob:test-image-2',
    )

    expect(revokeObjectURL.mock.calls).toEqual([
      ['blob:test-image-1'],
    ])

    console.info('IMAGE_PREVIEW_INSTANCE_ISOLATION=SUCCESS')
  })

  it('supports StrictMode lifecycle cleanup', () => {
    const { result, unmount } = renderHook(
      useImagePreview,
      { wrapper: StrictMode },
    )

    act(() => {
      result.current.selectImage(firstFile)
    })

    expect(result.current.preview).toBe(
      'blob:test-image-1',
    )

    expect(revokeObjectURL).not.toHaveBeenCalled()

    unmount()

    expect(revokeObjectURL.mock.calls).toEqual([
      ['blob:test-image-1'],
    ])

    console.info('IMAGE_PREVIEW_STRICT_MODE_SAFE=SUCCESS')
  })
})
