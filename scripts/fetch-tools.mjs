// Lädt yt-dlp für YouTube-Links. Es kommt mit in die Installationsdateien.
// node scripts/fetch-tools.mjs [mac] [win]   ohne Angabe für beide
// node scripts/fetch-tools.mjs --update      stellt vorher auf die neueste Version um
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const LIST = 'scripts/tools.json'
const TARGET = 'resources/bin'
const RELEASES = 'https://github.com/yt-dlp/yt-dlp/releases/download'
// Windows bringt dasselbe tar mit wie macOS. Das aus Git kann keine ZIP-Dateien.
const TAR =
  process.platform === 'win32' ? join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar'

async function download(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

async function useNewest(list) {
  const latest = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest'
  const { tag_name, assets } = JSON.parse(await download(latest))
  list.version = tag_name
  for (const archive of Object.values(list.archives)) {
    const { digest } = assets.find(({ name }) => name === archive.name)
    archive.sha256 = digest.replace('sha256:', '')
  }
  await writeFile(LIST, JSON.stringify(list, null, 2) + '\n')
}

/** Lädt nur, was noch fehlt. Eine falsche Prüfsumme bricht den Build ab. */
async function fetchArchive(system, version, { name, sha256 }) {
  const folder = join(TARGET, system)
  const stamp = `${folder}.sha256`
  if ((await readFile(stamp, 'utf8').catch(() => '')) === sha256) return
  const data = await download(`${RELEASES}/${version}/${name}`)
  if (createHash('sha256').update(data).digest('hex') !== sha256) {
    throw new Error(`Falsche Prüfsumme: ${name}`)
  }
  await rm(folder, { recursive: true, force: true })
  await mkdir(folder, { recursive: true })
  const archive = `${folder}.zip`
  await writeFile(archive, data)
  execFileSync(TAR, ['-xf', archive, '-C', folder])
  await rm(archive)
  await writeFile(stamp, sha256)
  console.log(`yt-dlp ${version} für ${system}`)
}

const args = process.argv.slice(2)
const list = JSON.parse(await readFile(LIST, 'utf8'))
if (args.includes('--update')) await useNewest(list)
const systems = args.filter((arg) => !arg.startsWith('--'))
for (const system of systems.length ? systems : Object.keys(list.archives)) {
  await fetchArchive(system, list.version, list.archives[system])
}
