export function isYouTubeUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim())
    return u.protocol === 'https:' &&
      (/(^|\.)youtube\.com$/.test(u.hostname) || u.hostname === 'youtu.be')
  } catch {
    return false
  }
}