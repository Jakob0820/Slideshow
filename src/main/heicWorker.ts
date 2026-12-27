import { readFile, rename, writeFile } from 'fs/promises'
import { parentPort } from 'worker_threads'
import convert from 'heic-convert'

export interface HeicJob {
  source: string
  target: string
}

// Eigener Thread, weil das Umwandeln rechenintensiv ist und sonst die App stockt.
parentPort?.on('message', async ({ source, target }: HeicJob) => {
  try {
    const jpeg = await convert({ buffer: await readFile(source), format: 'JPEG', quality: 0.92 })
    await writeFile(`${target}.tmp`, new Uint8Array(jpeg))
    await rename(`${target}.tmp`, target)
    parentPort?.postMessage(null)
  } catch (error) {
    parentPort?.postMessage(String(error))
  }
})
