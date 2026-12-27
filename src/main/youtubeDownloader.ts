/**
 * ytDownloader.ts – YouTube -> MP4 / MP3 für den Videoschnitt (Node.js / Electron)
 *
 * Startet yt-dlp als Kindprozess. Für den reinen Ton als M4A genügt das. ffmpeg brauchen nur
 * downloadMp4, downloadMp3 und convertToMp3. Als JavaScript-Runtime für YouTube geht Deno oder
 * Node >= 22, auch das in Electron.
 */

import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";

export interface DownloaderConfig {
  /** Pfad zum yt-dlp-Programm (Standard: "yt-dlp" aus dem PATH) */
  ytDlpPath?: string;
  /** Pfad zum ffmpeg-Programm (Standard: "ffmpeg" aus dem PATH) */
  ffmpegPath?: string;
  /**
   * JS-Runtime für yt-dlp, z. B. "deno:/pfad/zu/deno" oder "node:/pfad/zu/node".
   * Leer lassen = yt-dlp sucht selbst nach deno im PATH.
   */
  jsRuntime?: string;
  /** Umgebungsvariablen für yt-dlp und die JS-Runtime */
  env?: NodeJS.ProcessEnv;
}

export interface DownloadOptions {
  outDir: string;
  /** Maximale Videohöhe, z. B. 1080 oder 720 */
  maxHeight?: number;
  /** Fortschritt in Prozent (0–100) */
  onProgress?: (percent: number) => void;
}

export interface DownloadResult {
  mp4?: string;
  mp3?: string;
}

const PROGRESS_PREFIX = "__PROGRESS__";
const FILE_PREFIX = "__FILE__";

export class YouTubeDownloader {
  private ytDlp: string;
  private ffmpeg?: string;
  private jsRuntime?: string;
  private env?: NodeJS.ProcessEnv;

  constructor(config: DownloaderConfig = {}) {
    this.ytDlp = config.ytDlpPath ?? "yt-dlp";
    this.ffmpeg = config.ffmpegPath;
    this.jsRuntime = config.jsRuntime;
    this.env = config.env;
  }

  /** Lädt das Video als MP4 und erzeugt optional eine MP3 daraus (nur ein Download). */
  async download(url: string, opts: DownloadOptions & { mp3?: boolean }): Promise<DownloadResult> {
    const mp4 = await this.downloadMp4(url, opts);
    const result: DownloadResult = { mp4 };
    if (opts.mp3) result.mp3 = await this.convertToMp3(mp4);
    return result;
  }

  /** Lädt ein Video als schnittfreundliche MP4 (H.264 + AAC). Gibt den Dateipfad zurück. */
  async downloadMp4(url: string, opts: DownloadOptions): Promise<string> {
    const h = opts.maxHeight ? `[height<=${opts.maxHeight}]` : "";
    const format = [
      `bv*${h}[vcodec^=avc1]+ba[acodec^=mp4a]`, // H.264/AAC: läuft in jedem Schnittprogramm
      `b${h}[ext=mp4]`,
      `bv*${h}+ba/b${h}`, // Fallback: bestes verfügbares Format
    ].join("/");

    return this.runYtDlp(url, opts, [
      "-f", format,
      "--merge-output-format", "mp4",
      "--remux-video", "mp4",
    ]);
  }

  /** Lädt nur den Ton als M4A, so wie YouTube ihn anbietet. Kommt ohne ffmpeg aus. */
  async downloadAudio(url: string, opts: DownloadOptions): Promise<string> {
    return this.runYtDlp(url, opts, ["-f", "bestaudio[ext=m4a]", "--fixup", "never"]);
  }

  /** Lädt nur den Ton als MP3 (320 kbit/s). Gibt den Dateipfad zurück. */
  async downloadMp3(url: string, opts: DownloadOptions): Promise<string> {
    return this.runYtDlp(url, opts, [
      "-f", "bestaudio/best",
      "-x", "--audio-format", "mp3", "--audio-quality", "320K",
    ]);
  }

  /** Zieht den Ton aus einer vorhandenen Videodatei als MP3. */
  convertToMp3(videoPath: string): Promise<string> {
    const mp3Path = videoPath.replace(/\.[^.]+$/, "") + ".mp3";
    const args = ["-y", "-loglevel", "error", "-i", videoPath, "-vn",
                  "-codec:a", "libmp3lame", "-b:a", "320k", mp3Path];
    return new Promise((resolve, reject) => {
      const proc = spawn(this.ffmpeg ?? "ffmpeg", args, { windowsHide: true });
      let stderr = "";
      proc.stderr.on("data", (d) => (stderr += d));
      proc.on("error", reject);
      proc.on("close", (code) =>
        code === 0 ? resolve(mp3Path) : reject(new Error(`ffmpeg Fehler (${code}): ${stderr.trim()}`)),
      );
    });
  }

  private async runYtDlp(url: string, opts: DownloadOptions, extraArgs: string[]): Promise<string> {
    await mkdir(opts.outDir, { recursive: true });

    const args = [
      "--ignore-config",
      ...extraArgs,
      // Windows gibt Umlaute im Dateipfad sonst in einer anderen Kodierung aus
      "--encoding", "utf-8",
      "--no-playlist",
      "--newline",
      "--progress",
      "--progress-template", `download:${PROGRESS_PREFIX}%(progress._percent_str)s`,
      // Endgültigen Pfad ausgeben, nachdem Zusammenführen/Umwandeln fertig ist
      "--print", `after_move:${FILE_PREFIX}%(filepath)s`,
      ...(this.ffmpeg ? ["--ffmpeg-location", this.ffmpeg] : []),
      ...(this.jsRuntime ? ["--no-js-runtimes", "--js-runtimes", this.jsRuntime] : []),
      "-o", path.join(opts.outDir, "%(title).100B [%(id)s].%(ext)s"), // Windows erlaubt nur kurze Pfade
      "--", url, // "--" verhindert, dass eine URL als Option gelesen wird
    ];

    return new Promise((resolve, reject) => {
      // Argumente als Array, keine Shell -> keine Probleme mit Sonderzeichen in URLs
      const proc = spawn(this.ytDlp, args, { windowsHide: true, env: this.env });
      let filePath: string | undefined;
      let stderr = "";
      let buffer = "";

      proc.stdout.setEncoding("utf8");
      proc.stdout.on("data", (chunk: string) => {
        buffer += chunk;
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (line.startsWith(PROGRESS_PREFIX)) {
            const pct = parseFloat(line.slice(PROGRESS_PREFIX.length));
            if (!Number.isNaN(pct)) opts.onProgress?.(pct);
          } else if (line.startsWith(FILE_PREFIX)) {
            filePath = line.slice(FILE_PREFIX.length).trim();
          }
        }
      });
      proc.stderr.on("data", (d) => (stderr += d));
      proc.on("error", (err) =>
        reject(new Error(`yt-dlp konnte nicht gestartet werden (${this.ytDlp}): ${err.message}`)),
      );
      proc.on("close", (code) => {
        if (code === 0 && filePath) resolve(filePath);
        else reject(new Error(`yt-dlp Fehler (${code}): ${stderr.trim() || "keine Datei erzeugt"}`));
      });
    });
  }
}

/* ---------- Beispiel ----------
import { YouTubeDownloader } from "./ytDownloader";

const dl = new YouTubeDownloader();
const files = await dl.download("https://www.youtube.com/watch?v=...", {
  outDir: "./downloads",
  maxHeight: 1080,
  mp3: true,
  onProgress: (p) => console.log(`${p.toFixed(1)} %`),
});
console.log(files); // { mp4: ".../Titel [id].mp4", mp3: ".../Titel [id].mp3" }
-------------------------------- */