// Start the write during the click. An async function also rejects if the
// clipboard is missing or writeText throws before it returns a promise.
export async function writeClipboardText(text: string): Promise<void> {
  return navigator.clipboard.writeText(text)
}
