// Startet eine fertig gebaute App mit leeren Testdaten und prüft, ob das Wichtigste geht:
// node scripts/smoke.mjs <Pfad zum Programm>
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const executablePath = resolve(process.argv[2])
const picture = resolve('build/icon.png')
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const folder = await mkdtemp(join(tmpdir(), 'diashow-probe-'))

const app = await _electron.launch({
  executablePath,
  args: [`--user-data-dir=${folder}`, '--mute-audio'],
  timeout: 60000
})
try {
  const [found, data] = await app.evaluate(({ app }) => [app.getVersion(), app.getPath('userData')])
  assert.equal(found, version)
  // Nur der Name, weil Windows und macOS den Ordner davor verschieden schreiben.
  assert.equal(basename(data), basename(folder))

  const editor = await app.firstWindow()
  await editor.getByRole('button', { name: 'Neue Diashow' }).click()
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, picture)
  await editor.getByRole('button', { name: 'Fotos und Videos auswählen' }).click()
  // Ein einzelnes Foto öffnet sich gleich zum Bearbeiten.
  await editor.getByRole('button', { name: 'Abbrechen' }).click()
  await editor.waitForFunction(() => document.querySelector('.mount img')?.naturalWidth > 0)

  const opened = app.waitForEvent('window')
  await editor.getByRole('button', { name: 'Abspielen', exact: true }).click()
  await (await opened).waitForSelector('.stage .slide')
  console.log(`Diashow ${version} startet, zeigt ein Foto an und spielt es ab.`)

  // Das mitgelieferte yt-dlp muss starten und die App als JavaScript-Laufzeit erkennen.
  const [resources, program] = await app.evaluate(() => [process.resourcesPath, process.execPath])
  const ytDlp = join(resources, 'bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp_macos')
  const options = {
    encoding: 'utf8',
    timeout: 60000,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  }
  const runtime = ['--ignore-config', '--no-js-runtimes', '--js-runtimes', `node:${program}`]
  const { stderr, error } = spawnSync(ytDlp, ['-v', ...runtime], options)
  assert.ifError(error)
  assert.match(stderr, /JS runtimes: node-\d+/)
  const script = spawnSync(program, ['-'], { ...options, input: 'console.log(6 * 7)' })
  assert.equal(script.stdout.trim(), '42')
  console.log('yt-dlp ist enthalten und einsatzbereit.')
} finally {
  await app.close()
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
