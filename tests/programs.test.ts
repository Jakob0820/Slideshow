import { chmod, mkdir, mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { findProgram, programFolders } from '../src/main/programs'

const suffix = process.platform === 'win32' ? '.exe' : ''
let first: string
let second: string
let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'diashow-'))
  first = join(root, 'a')
  second = join(root, 'b')
  await mkdir(first)
  await mkdir(second)
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(root, { recursive: true, force: true })
})

async function install(folder: string): Promise<string> {
  const path = join(folder, `werkzeug${suffix}`)
  await writeFile(path, '')
  await chmod(path, 0o755)
  return path
}

describe('findProgram', () => {
  it('nimmt den ersten Ordner, in dem das Programm liegt', async () => {
    const later = await install(second)
    expect(findProgram('werkzeug', [first, second])).toBe(later)
    const earlier = await install(first)
    expect(findProgram('werkzeug', [first, second])).toBe(earlier)
  })

  it('übergeht gleichnamige Ordner und liefert sonst null', async () => {
    await mkdir(join(first, `werkzeug${suffix}`))
    expect(findProgram('werkzeug', [first, second])).toBeNull()
  })
})

it.skipIf(process.platform === 'win32')('sucht auch ohne passenden PATH bei Homebrew', () => {
  vi.stubEnv('PATH', '/usr/bin:/bin')
  expect(programFolders()).toEqual(['/usr/bin', '/bin', '/opt/homebrew/bin', '/usr/local/bin'])
})
