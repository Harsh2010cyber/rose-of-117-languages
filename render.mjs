// Renders the reel to MP4 (default 1080x1920, 30fps) by stepping the page frame by frame.
//   node render.mjs                          -> out/rose-117-languages.mp4
//   node render.mjs --stills 2,8,14,21,25,34 -> out/still_<t>.png (quick checks)
//   node render.mjs --fps 60 --scale 1.5 --nobloom --out custom.mp4
//   CHROME_PATH=/path/to/chrome node render.mjs
import { createServer } from "vite";
import puppeteer from "puppeteer-core";
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, existsSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const flagValue = (name, fallback = null) => {
  const idx = args.indexOf(name);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
};

const FPS = Number(flagValue("--fps", "30"));
const SCALE = Number(flagValue("--scale", "1.5")); // 720x1280 CSS -> 1080x1920 pixels at 1.5
const OUT = "out";
const stillsArg = flagValue("--stills");
const outArg = flagValue("--out", `${OUT}/rose-117-languages.mp4`);
const noBloom = args.includes("--nobloom");

if (!Number.isFinite(FPS) || FPS <= 0) throw new Error(`Invalid --fps value: ${FPS}`);
if (!Number.isFinite(SCALE) || SCALE <= 0) throw new Error(`Invalid --scale value: ${SCALE}`);

mkdirSync(OUT, { recursive: true });
mkdirSync(path.dirname(outArg), { recursive: true });

function whichBinary(name) {
  try {
    const cmd = process.platform === "win32" ? "where" : "which";
    const out = execFileSync(cmd, [name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const first = out.split(/\r?\n/).find((l) => l.trim());
    return first ? first.trim() : null;
  } catch {
    return null;
  }
}

function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates = [
    // Windows
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    // macOS
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    // Linux
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/snap/bin/chromium",
  ];
  const found = candidates.find((p) => existsSync(p));
  if (found) return found;
  for (const bin of ["google-chrome", "chromium", "chromium-browser", "chrome", "msedge"]) {
    const p = whichBinary(bin);
    if (p) return p;
  }
  return null;
}

const CHROME = findChrome();
if (!CHROME) {
  console.error("Could not find Chrome/Chromium/Edge. Set CHROME_PATH=/path/to/browser and retry.");
  process.exit(1);
}

const launchArgs = [
  "--enable-gpu",
  "--ignore-gpu-blocklist",
  "--enable-webgl",
  "--hide-scrollbars",
];
if (process.platform === "win32") {
  launchArgs.push("--use-angle=d3d11");
} else if (process.platform === "linux") {
  launchArgs.push("--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage");
}

const server = await createServer({ server: { port: 5199, strictPort: false }, logLevel: "error" });
await server.listen();
const url = server.resolvedUrls.local[0] + "?render";

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: launchArgs,
});

try {
  const page = await browser.newPage();
  page.on("console", (m) => { if (m.type() === "error") console.log("[page]", m.text()); });
  page.on("pageerror", (e) => console.log("[page error]", e.message));
  await page.setViewport({ width: 720, height: 1280, deviceScaleFactor: SCALE });
  await page.goto(url, { waitUntil: "networkidle0" });
  await page.waitForFunction("window.__ready === true", { timeout: 120000 });
  if (noBloom) await page.evaluate(() => { window.__noBloom = true; });
  const renderer = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return "unavailable";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "unknown";
  });
  console.log("Browser:", CHROME);
  console.log("GPU:", renderer);

  const shot = async (t, opts) => {
    await page.evaluate((t) => new Promise((res) => { window.renderAt(t); requestAnimationFrame(() => res()); }), t);
    return page.screenshot(opts);
  };

  if (stillsArg) {
    for (const t of stillsArg.split(",").map(Number).filter((n) => Number.isFinite(n))) {
      const target = `${OUT}/still_${t}.png`;
      await shot(t, { path: target, type: "png" });
      console.log("still", target);
    }
  } else {
    const duration = await page.evaluate(() => window.DURATION);
    const total = Math.round(duration * FPS);
    const ff = spawn("ffmpeg", [
      "-y", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-",
      "-vf", "scale=out_range=tv:out_color_matrix=bt709,format=yuv420p", "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
      "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-maxrate", "20M", "-bufsize", "40M",
      "-profile:v", "high", "-level", "4.2", "-movflags", "+faststart",
      "-r", String(FPS), outArg,
    ], { stdio: ["pipe", "ignore", "inherit"] });

    const t0 = Date.now();
    for (let f = 0; f < total; f++) {
      const buf = await shot(f / FPS, { type: "jpeg", quality: 96 });
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
      if (f % FPS === 0) {
        const el = (Date.now() - t0) / 1000;
        const eta = (el / (f + 1)) * (total - f - 1);
        console.log(`frame ${f}/${total}  ${el.toFixed(0)}s elapsed, ~${eta.toFixed(0)}s left`);
      }
    }
    ff.stdin.end();
    await new Promise((resolve, reject) => {
      ff.on("error", reject);
      ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with code ${code}`))));
    });
    console.log("wrote", outArg);
  }
} finally {
  await browser.close();
  await server.close();
}
