/** Gibt einem frisch geöffneten, leeren Fenster die Gestaltung der App. */
export async function copyStyles(page: Document): Promise<void> {
  page.documentElement.lang = document.documentElement.lang
  const loading = [...document.querySelectorAll('link[rel="stylesheet"], style')].map((source) => {
    const sheet = page.importNode(source, true)
    if (!(source instanceof HTMLLinkElement)) {
      page.head.append(sheet)
      return null
    }
    // Das leere Fenster hat keine eigene Adresse, von der aus ein relativer Pfad gelten könnte.
    sheet.setAttribute('href', source.href)
    return new Promise<void>((resolve) => {
      sheet.addEventListener('load', () => resolve())
      sheet.addEventListener('error', () => resolve())
      page.head.append(sheet)
    })
  })
  await Promise.all(loading)
}

export function setTitle(page: Document, title: string): void {
  page.title = title
}
