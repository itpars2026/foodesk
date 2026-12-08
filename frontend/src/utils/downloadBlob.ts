export function downloadBlob(
  blob: Blob,
  filename: string | (() => string),
  revokeDelayMs = 0,
): void {
  const anchor = document.createElement('a')
  const url = URL.createObjectURL(blob)

  try {
    anchor.href = url

    anchor.download =
      typeof filename === 'function'
        ? filename()
        : filename

    document.body.appendChild(anchor)

    anchor.click()
  } finally {
    anchor.remove()

    if (revokeDelayMs > 0) {
      window.setTimeout(
        () => URL.revokeObjectURL(url),
        revokeDelayMs,
      )
    } else {
      URL.revokeObjectURL(url)
    }
  }
}
