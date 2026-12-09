/** Save a Blob to the user's device by clicking a temporary link. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  // Revoke later: some browsers cancel the download if the URL dies immediately
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
