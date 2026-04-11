import path from "path";
import fs from "fs";
import os from "os";
import { execSync, execFile } from "child_process";
import { FORMAT_DIMENSIONS } from "./compositions/index";

const FFMPEG_PATH = (() => {
  try {
    return execSync("which ffmpeg", { encoding: "utf-8" }).trim();
  } catch {
    return "ffmpeg";
  }
})();

const FFPROBE_PATH = FFMPEG_PATH.replace(/ffmpeg$/, "ffprobe");

export function getFormatDimensions(format: string): { width: number; height: number } {
  return FORMAT_DIMENSIONS[format] || FORMAT_DIMENSIONS["9:16"];
}

function runFFmpeg(args: string[], timeoutMs: number = 120000): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(FFMPEG_PATH, args, { timeout: timeoutMs }, (error, _stdout, stderr) => {
      if (error) {
        console.error("FFmpeg error:", stderr);
        reject(new Error(`FFmpeg failed: ${error.message}`));
      } else {
        resolve();
      }
    });
  });
}

function runFFprobe(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(FFPROBE_PATH, args, { timeout: 30000 }, (error, stdout) => {
      if (error) {
        reject(new Error("Could not get video info"));
      } else {
        resolve(stdout);
      }
    });
  });
}

export async function renderKenBurnsVideo(opts: {
  imagePath: string;
  outputPath: string;
  durationSec: number;
  format: string;
  headline?: string;
  hookText?: string;
  ctaText?: string;
  zoomDirection?: "in" | "out";
}): Promise<string> {
  const { imagePath, outputPath, durationSec, format, zoomDirection = "in" } = opts;
  const { width, height } = getFormatDimensions(format);

  const fps = 30;
  const totalFrames = durationSec * fps;

  const zoomFilter =
    zoomDirection === "in"
      ? `zoompan=z='min(zoom+0.0015,1.3)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${width}x${height}:fps=${fps}`
      : `zoompan=z='if(eq(on,1),1.3,max(zoom-0.0015,1))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;

  const filters: string[] = [zoomFilter];

  if (opts.hookText) {
    const fontSize = Math.round(width * 0.04);
    const fadeInStart = 1.5;
    const fadeInEnd = 2.0;
    filters.push(
      `drawtext=text='${escapeFFmpegText(opts.hookText)}':fontsize=${fontSize}:fontcolor=0xC4956A:x=(w-text_w)/2:y=h*0.7:enable='between(t,${fadeInStart},${durationSec})':alpha='if(lt(t,${fadeInEnd}),(t-${fadeInStart})/(${fadeInEnd - fadeInStart}),1)'`
    );
  }

  if (opts.headline) {
    const fontSize = Math.round(width * 0.06);
    const fadeInStart = 0.5;
    const fadeInEnd = 1.0;
    filters.push(
      `drawtext=text='${escapeFFmpegText(opts.headline)}':fontsize=${fontSize}:fontcolor=white:x=(w-text_w)/2:y=h*0.78:enable='between(t,${fadeInStart},${durationSec})':alpha='if(lt(t,${fadeInEnd}),(t-${fadeInStart})/(${fadeInEnd - fadeInStart}),1)'`
    );
  }

  if (opts.ctaText) {
    const fontSize = Math.round(width * 0.04);
    const fadeInStart = durationSec * 0.6;
    const fadeInEnd = fadeInStart + 0.5;
    filters.push(
      `drawtext=text='${escapeFFmpegText(opts.ctaText)}':fontsize=${fontSize}:fontcolor=white:box=1:boxcolor=0xC4956A@0.8:boxborderw=15:x=(w-text_w)/2:y=h*0.88:enable='between(t,${fadeInStart},${durationSec})':alpha='if(lt(t,${fadeInEnd}),(t-${fadeInStart})/(${fadeInEnd - fadeInStart}),1)'`
    );
  }

  const filterComplex = filters.join(",");

  const args = [
    "-y",
    "-loop", "1",
    "-i", imagePath,
    "-vf", filterComplex,
    "-t", String(durationSec),
    "-c:v", "libx264",
    "-pix_fmt", "yuv420p",
    "-preset", "fast",
    "-crf", "23",
    "-movflags", "+faststart",
    outputPath,
  ];

  await runFFmpeg(args);
  return outputPath;
}

export async function trimVideo(opts: {
  inputPath: string;
  outputPath: string;
  startSec: number;
  endSec: number;
}): Promise<string> {
  const { inputPath, outputPath, startSec, endSec } = opts;
  const duration = endSec - startSec;

  const args = [
    "-y",
    "-i", inputPath,
    "-ss", String(startSec),
    "-t", String(duration),
    "-c:v", "libx264",
    "-preset", "fast",
    "-crf", "23",
    "-c:a", "aac",
    "-movflags", "+faststart",
    outputPath,
  ];

  await runFFmpeg(args);
  return outputPath;
}

export async function mergeVideos(opts: {
  inputPaths: string[];
  outputPath: string;
  transitionType?: "none" | "fade" | "slide";
  transitionDurationSec?: number;
}): Promise<string> {
  const { inputPaths, outputPath, transitionType = "none", transitionDurationSec = 0.5 } = opts;

  if (inputPaths.length === 0) {
    throw new Error("No input videos provided");
  }

  if (inputPaths.length === 1) {
    fs.copyFileSync(inputPaths[0], outputPath);
    return outputPath;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "merge-"));

  try {
    if (transitionType === "none") {
      const listFile = path.join(tmpDir, "list.txt");
      const listContent = inputPaths.map((p) => `file '${p}'`).join("\n");
      fs.writeFileSync(listFile, listContent);

      const args = [
        "-y",
        "-f", "concat",
        "-safe", "0",
        "-i", listFile,
        "-c:v", "libx264",
        "-preset", "fast",
        "-crf", "23",
        "-movflags", "+faststart",
        outputPath,
      ];

      await runFFmpeg(args);
      return outputPath;
    }

    const durations: number[] = [];
    for (const inputPath of inputPaths) {
      const info = await getVideoInfo(inputPath).catch(() => ({ duration: 5, width: 0, height: 0 }));
      durations.push(info.duration);
    }

    const td = transitionDurationSec;
    const transitionName = transitionType === "slide" ? "slideleft" : "fade";

    const segments: string[] = [];
    for (let i = 0; i < inputPaths.length; i++) {
      segments.push(`[${i}:v]format=yuv420p,setpts=PTS-STARTPTS[v${i}]`);
    }
    let filterComplex = segments.join(";");

    let lastOutput = "v0";
    let cumulativeOffset = 0;
    for (let i = 1; i < inputPaths.length; i++) {
      cumulativeOffset += durations[i - 1] - td;
      const offsetLabel = `xf${i}`;
      filterComplex += `;[${lastOutput}][v${i}]xfade=transition=${transitionName}:duration=${td}:offset=${cumulativeOffset.toFixed(2)}[${offsetLabel}]`;
      lastOutput = offsetLabel;
    }

    const args: string[] = ["-y"];
    for (const inputPath of inputPaths) {
      args.push("-i", inputPath);
    }
    args.push(
      "-filter_complex", filterComplex,
      "-map", `[${lastOutput}]`,
      "-c:v", "libx264",
      "-preset", "fast",
      "-crf", "23",
      "-movflags", "+faststart",
      outputPath
    );

    await runFFmpeg(args, 180000);
    return outputPath;
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

export function getVideoInfo(videoPath: string): Promise<{ duration: number; width: number; height: number }> {
  return new Promise(async (resolve, reject) => {
    try {
      const stdout = await runFFprobe([
        "-v", "quiet",
        "-print_format", "json",
        "-show_format",
        "-show_streams",
        videoPath,
      ]);
      const info = JSON.parse(stdout);
      const videoStream = info.streams?.find((s: any) => s.codec_type === "video");
      resolve({
        duration: parseFloat(info.format?.duration || "0"),
        width: videoStream?.width || 0,
        height: videoStream?.height || 0,
      });
    } catch {
      reject(new Error("Could not parse video info"));
    }
  });
}

function escapeFFmpegText(text: string): string {
  return text
    .replace(/\\/g, "\\\\\\\\")
    .replace(/'/g, "'\\\\\\''")
    .replace(/:/g, "\\\\:")
    .replace(/%/g, "%%");
}
