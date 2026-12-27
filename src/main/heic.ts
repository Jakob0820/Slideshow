import { createHash } from 'crypto'
import { mkdir, readdir, rm, stat } from 'fs/promises'
import { join } from 'path'
import type { Worker } from 'worker_threads'
import { fileExists, isHeic } from './files'
import createWorker from './heicWorker?nodeWorker'

/** Wandelt HEIC-Fotos einmalig in JPG um, weil Chromium das Format nicht anzeigen kann. */
export class HeicConverter {
  private worker: Worker | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private readonly running = new Map<string, Promise<string>>()

  constructor(private readonly folder: string) {}

  /** Liefert den Pfad zur JPG-Fassung. */
  async toJpeg(source: string): Promise<string> {
    const target = join(this.folder, await this.cacheName(source))
    let job = this.running.get(target)
    if (!job) {
      job = this.queue.then(() => this.convert(source, target))
      this.queue = job.catch(() => {})
      this.running.set(target, job)
      const done = (): boolean => this.running.delete(target)
      job.then(done, done)
    }
    return job
  }

  /** Entfernt umgewandelte Fotos, die in keiner Diashow mehr vorkommen. */
  async prune(usedPaths: string[]): Promise<void> {
    const keep = new Set<string>()
    for (const path of usedPaths.filter(isHeic)) {
      const name = await this.cacheName(path).catch(() => null)
      // Laufwerk gerade nicht angeschlossen? Dann lieber nichts wegwerfen.
      if (!name) return
      keep.add(name)
    }
    for (const name of await readdir(this.folder).catch(() => [])) {
      if (!keep.has(name)) await rm(join(this.folder, name), { force: true })
    }
  }

  private async cacheName(source: string): Promise<string> {
    const { mtimeMs, size } = await stat(source)
    return createHash('sha256').update(`${source}|${mtimeMs}|${size}`).digest('hex') + '.jpg'
  }

  private async convert(source: string, target: string): Promise<string> {
    if (await fileExists(target)) return target
    await mkdir(this.folder, { recursive: true })
    const worker = (this.worker ??= this.startWorker())
    await new Promise<void>((resolve, reject) => {
      const cleanUp = (): void => {
        worker.off('message', onMessage)
        worker.off('error', onError)
      }
      const onMessage = (error: string | null): void => {
        cleanUp()
        if (error) reject(new Error(error))
        else resolve()
      }
      const onError = (error: Error): void => {
        cleanUp()
        this.worker = null
        reject(error)
      }
      worker.on('message', onMessage)
      worker.on('error', onError)
      worker.postMessage({ source, target })
    })
    return target
  }

  private startWorker(): Worker {
    const worker = createWorker({})
    worker.unref()
    return worker
  }
}
