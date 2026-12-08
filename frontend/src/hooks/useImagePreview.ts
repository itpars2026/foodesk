import { useEffect, useRef, useState } from 'react'

type ImageSelection = {
  file: File | null
  preview: string | null
}

const EMPTY_SELECTION: ImageSelection = {
  file: null,
  preview: null,
}

export function useImagePreview() {
  const [selection, setSelection] =
    useState<ImageSelection>(EMPTY_SELECTION)

  const ownedUrl = useRef<string | null>(null)

  useEffect(() => {
    return () => {
      if (ownedUrl.current) {
        URL.revokeObjectURL(ownedUrl.current)
        ownedUrl.current = null
      }
    }
  }, [])

  function selectImage(file: File | null) {
    const nextUrl = file
      ? URL.createObjectURL(file)
      : null

    const previousUrl = ownedUrl.current

    ownedUrl.current = nextUrl

    if (previousUrl) {
      URL.revokeObjectURL(previousUrl)
    }

    setSelection({
      file,
      preview: nextUrl,
    })
  }

  function clearImage() {
    selectImage(null)
  }

  return {
    file: selection.file,
    preview: selection.preview,
    selectImage,
    clearImage,
  }
}
