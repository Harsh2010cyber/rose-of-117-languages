import "@fontsource/space-grotesk/600.css";
import "@fontsource/space-grotesk/700.css";
import "./style.css";

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

import { LANGUAGES } from "./rose/data/languages";
import { createLanguageTextAtlas } from "./rose/graphics/textAtlas";
import { buildRoseGeometryBuffers, PART_PETAL } from "./rose/graphics/roseGeometry";
import { createRoseMaterial } from "./rose/graphics/roseShaders";
import { evaluateTimeline, sampleCameraCurve } from "./rose/graphics/timeline";
import { updateUI, buildLog, setQuoteContent } from "./ui.js";
import {
  esc,
  SCRIPT_GROUPS,
  getScriptGroup,
  getSpeechLang,
  rankLanguageMatch,
  findLanguageIndex,
  buildShareUrl,
  formatLanguagesJSON,
  formatLanguagesCSV,
  triggerDownload,
  slugify,
} from "./utils.js";

// ---------------------------------------------------------------- timeline
// 0 → 20s    bud, stem, bloom, macro and orbit
// 20 → 29.7  "read": the camera zooms onto real words on the petals, one language at a time
// 29.7 → 35  pull back to the full rose, quote, hold
// then (live page only) explore mode: orbit, zoom, search any language
const SPOT_LANGS = ["Tamil", "Hindi", "Korean", "Arabic", "French"];
const SPOT_START = 20.2;
const SPOT_DUR = 1.9;
const SPOT_END = SPOT_START + SPOT_LANGS.length * SPOT_DUR;
const ROSE_END = 20.0; // rose animation is fully settled by here
const DURATION = 35.0;

const QS = new URLSearchParams(location.search);
const RENDER_MODE = QS.has("render");
const FULL = !RENDER_MODE && !QS.has("reel");
if (RENDER_MODE) document.body.classList.add("render");
if (FULL) document.body.classList.add("full");

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const k = clamp01((x - a) / (b - a)); return k * k * (3 - 2 * k); };

const dedication = {
  to: QS.get("to") || "",
  from: QS.get("from") || "",
  msg: QS.get("msg") || "",
};
setQuoteContent(dedication);

// ---------------------------------------------------------------- spotlight phrases
function phraseTexture(lang) {
  const fs = 150;
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d");
  ctx.font = `500 ${fs}px ${lang.fontFamily}`;
  const textW = Math.ceil(ctx.measureText(lang.phrase).width);
  const padX = 260, H = Math.round(fs * 3.0);
  c.width = textW + padX * 2;
  c.height = H;
  // soft dark backing so the phrase reads over bright petals
  ctx.filter = "blur(46px)";
  ctx.fillStyle = "rgba(6, 1, 4, 0.9)";
  ctx.fillRect(padX * 0.55, H * 0.2, c.width - padX * 1.1, H * 0.6);
  ctx.filter = "none";
  ctx.font = `500 ${fs}px ${lang.fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.direction = lang.rtl ? "rtl" : "ltr";
  ctx.shadowColor = "rgba(255, 70, 135, 1)";
  ctx.shadowBlur = 34;
  ctx.fillStyle = "#fff";
  ctx.fillText(lang.phrase, c.width / 2, H * 0.53);
  ctx.shadowBlur = 0;
  ctx.fillText(lang.phrase, c.width / 2, H * 0.53);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return { tex, aspect: c.width / H, textFrac: textW / c.width, textH: (fs * 1.25) / H };
}

// Builds a glowing phrase on a real word of `langIndex`, preferring petals near azimuth `wantAz` (rose-local).
function makeSpot(metadata, roseGroup, langIndex, wantAz) {
  const lang = LANGUAGES[langIndex];
  const pick = (strict) => {
    let best = null, bestScore = -Infinity;
    for (const m of metadata) {
      if (m.languageIndex !== langIndex) continue;
      if (strict && m.partType !== PART_PETAL) continue;
      const p = m.bloomPos;
      const rh = Math.hypot(p.x, p.z);
      if (strict && (p.y < -0.1 || rh < 0.6)) continue;
      let d = Math.abs(Math.atan2(p.z, p.x) - wantAz) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      const score = rh * 0.8 + p.y * 0.3 - d * 0.7;
      if (score > bestScore) { bestScore = score; best = p; }
    }
    return best;
  };
  const best = pick(true) || pick(false) || new THREE.Vector3(1, 0.5, 0);
  const normal = new THREE.Vector3(best.x, 0, best.z);
  if (normal.lengthSq() < 1e-6) normal.set(1, 0, 0);
  normal.normalize();
  normal.y = 0.45;
  normal.normalize();
  const { tex, aspect, textFrac, textH } = phraseTexture(lang);
  // text spans 0.5 units wide, unless it is short and would get too tall
  let tw = 0.5;
  const th = (tw / textFrac / aspect) * textH;
  if (th > 0.15) tw *= 0.15 / th;
  const w = tw / textFrac, h = w / aspect;
  const frame = tw / 0.43; // camera distance that fills ~70% of the width
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      color: new THREE.Color("#ffe3ec"),
      opacity: 0,
    }),
  );
  mesh.position.copy(best).addScaledVector(normal, 0.05);
  mesh.lookAt(mesh.position.clone().add(normal));
  mesh.renderOrder = 10;
  mesh.visible = false;
  roseGroup.add(mesh);
  return { lang, langIndex, mesh, normal, frame };
}

// ---------------------------------------------------------------- scene
async function init() {
  const vp = document.getElementById("viewport");
  const size = () => [vp.clientWidth, vp.clientHeight];
  let [W, H] = size();
  const canvas = document.getElementById("gl");

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#030305");
  const camera = new THREE.PerspectiveCamera(42, W / H, 0.02, 80);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    preserveDrawingBuffer: RENDER_MODE,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(W, H, false);
  renderer.setClearColor(new THREE.Color("#030305"), 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(W, H), 0.24, 0.45, 0.62);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  const drawFrame = () => {
    bloomPass.enabled = !window.__noBloom;
    composer.render();
  };

  const roseGroup = new THREE.Group();
  scene.add(roseGroup);

  const atlas = await createLanguageTextAtlas(renderer);
  const data = buildRoseGeometryBuffers(atlas.entries);
  const plane = new THREE.PlaneGeometry(1, 1);
  const mkGeom = (buf) => {
    const g = new THREE.InstancedBufferGeometry();
    g.index = plane.index;
    g.setAttribute("position", plane.getAttribute("position"));
    g.setAttribute("uv", plane.getAttribute("uv"));
    g.instanceCount = buf.count;
    const set = (n, a, k) => g.setAttribute(n, new THREE.InstancedBufferAttribute(a, k));
    set("aUvRect", buf.uvRect, 4);
    set("aScatterPosScale", buf.scatterPosScale, 4);
    set("aBudPosAspect", buf.budPosAspect, 4);
    set("aBudRot", buf.budRot, 4);
    set("aBloomPosLayer", buf.bloomPosLayer, 4);
    set("aBloomRot", buf.bloomRot, 4);
    set("aColorPart", buf.colorPart, 4);
    set("aBudColorSeed", buf.budColorSeed, 4);
    set("aTiming", buf.timing, 2);
    return g;
  };
  const material = createRoseMaterial(atlas.texture);
  const baseMesh = new THREE.Mesh(mkGeom(data.base), material);
  const petalMesh = new THREE.Mesh(mkGeom(data.petals), material);
  baseMesh.frustumCulled = petalMesh.frustumCulled = false;
  baseMesh.renderOrder = 0;
  petalMesh.renderOrder = 1;
  roseGroup.add(baseMesh, petalMesh);

  const spots = SPOT_LANGS.map((name, i) => {
    const s = makeSpot(data.metadata, roseGroup, LANGUAGES.findIndex((l) => l.name === name), 0.9 + i * 1.25);
    s.start = SPOT_START + i * SPOT_DUR;
    return s;
  });
  buildLog(spots.map((s) => s.lang), SPOT_START, SPOT_DUR, SPOT_END + 0.3);

  const desiredPos = new THREE.Vector3(), desiredTarget = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const wp = new THREE.Vector3(), wn = new THREE.Vector3();
  let lastT = null;

  const setFov = (fov) => { if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); } };
  const fovAt = (t) => 30 + 12 * smooth(6.0, 9.0, t) - 8 * smooth(SPOT_END, SPOT_END + 2.5, t) + (FULL ? 4 : 0);
  const roseRotAt = (t) => (t >= 16.5 ? (t - 16.5) * 0.068 : Math.sin(t * 0.25) * 0.03);

  function setUniforms(t, snap) {
    const u = material.uniforms;
    u.uTime.value = t;
    u.uGatherProgress.value = snap.gatherProgress;
    u.uStemProgress.value = snap.stemProgress;
    u.uBloomProgress.value = snap.bloomProgress;
    u.uMacroDim.value = snap.macroDim;
  }

  // ---- the scripted reel (also used frame by frame for the MP4 export)
  function renderAt(t) {
    const snap = evaluateTimeline(Math.min(t, ROSE_END));
    setUniforms(t, snap);
    roseGroup.rotation.y = roseRotAt(t);
    roseGroup.updateMatrixWorld(true);

    let follow = 5.8; // damping rate
    let spotInfo = null;
    if (t < ROSE_END) {
      sampleCameraCurve(t, desiredPos, desiredTarget);
    } else if (t < SPOT_END) {
      const i = Math.min(spots.length - 1, Math.floor((t - SPOT_START) / SPOT_DUR));
      const s = spots[Math.max(0, i)];
      const local = clamp01((t - s.start) / SPOT_DUR);
      s.mesh.getWorldPosition(wp);
      wn.copy(s.normal).transformDirection(roseGroup.matrixWorld);
      const dist = s.frame * (1.12 - 0.2 * smooth(0, 1, local));
      desiredPos.copy(wp).addScaledVector(wn, dist).add(new THREE.Vector3(0, 0.04, 0));
      desiredTarget.copy(wp);
      follow = 3.6;
    } else {
      sampleCameraCurve(25, desiredPos, desiredTarget);
      follow = 1.7;
    }

    for (const s of spots) {
      const a = smooth(s.start - 0.15, s.start + 0.45, t) * (1 - smooth(s.start + SPOT_DUR - 0.35, s.start + SPOT_DUR + 0.05, t));
      s.mesh.visible = a > 0.001;
      s.mesh.material.opacity = a;
      s.mesh.scale.setScalar(0.85 + 0.15 * a);
      if (a > 0.001 && (!spotInfo || a > spotInfo.alpha)) spotInfo = { ...s.lang, alpha: a };
    }

    const dt = lastT === null ? -1 : t - lastT;
    if (dt <= 0 || dt > 0.25) {
      camera.position.copy(desiredPos);
      lookAt.copy(desiredTarget);
    } else {
      const k = 1.0 - Math.exp(-dt * follow);
      camera.position.lerp(desiredPos, k);
      lookAt.lerp(desiredTarget, k);
    }
    lastT = t;
    setFov(fovAt(t));
    camera.lookAt(lookAt);

    drawFrame();
    updateUI(t, snap, DURATION, {
      spot: spotInfo,
      quote: smooth(SPOT_END + 1.0, SPOT_END + 2.4, t),
      interactive: false,
    });
  }

  window.renderAt = renderAt;
  window.DURATION = DURATION;

  if (RENDER_MODE) {
    renderAt(0);
    window.__ready = true;
    return;
  }

  // ================================================================ live page
  const toastEl = document.getElementById("toast");
  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2200);
  }

  async function copyText(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); showToast(successMsg); }
      catch { showToast("Could not copy automatically"); }
      ta.remove();
    }
  }

  function speakPhrase(lang) {
    if (!("speechSynthesis" in window)) {
      showToast("Speech synthesis not supported in this browser");
      return;
    }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(lang.phrase);
    const tag = getSpeechLang(lang);
    if (tag) u.lang = tag;
    u.rate = 0.9;
    window.speechSynthesis.speak(u);
    showToast(`Pronouncing ${lang.name}`);
  }

  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    showToast("WebGL context lost — reload page to restore");
  });

  let mode = "intro"; // intro | explore
  let paused = false;
  let pausedAt = 0;
  let pausedRendered = false;
  let start = performance.now();

  const fit = () => {
    if (FULL) {
      [W, H] = size();
      if (W > 0 && H > 0) {
        camera.aspect = W / H;
        camera.updateProjectionMatrix();
        renderer.setSize(W, H, false);
        composer.setSize(W, H);
        bloomPass.setSize(W, H);
      }
    } else {
      const s = Math.min(window.innerWidth / 720, window.innerHeight / 1280);
      document.getElementById("stage").style.transform = `scale(${s})`;
    }
    pausedRendered = false;
  };
  fit();
  window.addEventListener("resize", fit);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 0.35;
  controls.maxDistance = 16;
  controls.autoRotateSpeed = 0.9;
  controls.enabled = false;

  let quoteFade = 1;
  const settledSnap = evaluateTimeline(ROSE_END);
  let focus = null;        // spot currently focused in explore mode
  let focusIndex = -1;
  let flying = false;
  let autoOrbit = false;
  const flyPos = new THREE.Vector3(), flyTarget = new THREE.Vector3();
  const searchCache = new Map();

  const ui = {
    skip: document.getElementById("skip"),
    pause: document.getElementById("pause"),
    overview: document.getElementById("overview"),
    orbit: document.getElementById("orbit"),
    browse: document.getElementById("browse"),
    dedicateBtn: document.getElementById("dedicateBtn"),
    shot: document.getElementById("shot"),
    layout: document.getElementById("layout"),
    replay: document.getElementById("replay"),
    helpBtn: document.getElementById("helpBtn"),
    fs: document.getElementById("fs"),
    explore: document.getElementById("explore"),
    q: document.getElementById("q"),
    qClear: document.getElementById("qClear"),
    results: document.getElementById("results"),
    track: document.getElementById("track"),
    spotPrev: document.getElementById("spotPrev"),
    spotNext: document.getElementById("spotNext"),
    spotRand: document.getElementById("spotRand"),
    spotSpeak: document.getElementById("spotSpeak"),
    spotCopy: document.getElementById("spotCopy"),
    spotShare: document.getElementById("spotShare"),
    drawer: document.getElementById("drawer"),
    drawerClose: document.getElementById("drawerClose"),
    drawerSearch: document.getElementById("drawerSearch"),
    drawerChips: document.getElementById("drawerChips"),
    drawerList: document.getElementById("drawerList"),
    drawerCount: document.getElementById("drawerCount"),
    exportJson: document.getElementById("exportJson"),
    exportCsv: document.getElementById("exportCsv"),
    dedicateModal: document.getElementById("dedicateModal"),
    dedicateForm: document.getElementById("dedicateForm"),
    dedTo: document.getElementById("dedTo"),
    dedFrom: document.getElementById("dedFrom"),
    dedMsg: document.getElementById("dedMsg"),
    dedLang: document.getElementById("dedLang"),
    dedReset: document.getElementById("dedReset"),
    helpModal: document.getElementById("helpModal"),
  };

  ui.layout.textContent = FULL ? "9:16" : "full";

  const isTouch = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;

  function setPaused(next) {
    if (mode !== "intro") return;
    if (next === paused) return;
    paused = next;
    if (paused) {
      pausedAt = Math.min(DURATION, Math.max(0, (performance.now() - start) / 1000));
      pausedRendered = false;
    } else {
      start = performance.now() - pausedAt * 1000;
    }
    ui.pause.setAttribute("aria-pressed", String(paused));
    ui.pause.textContent = paused ? "▶ play" : "⏸ pause";
  }

  function setAutoOrbit(next) {
    autoOrbit = next;
    controls.autoRotate = autoOrbit;
    ui.orbit.setAttribute("aria-pressed", String(autoOrbit));
  }

  function enterExplore({ autoFocusSearch = !isTouch, instant = false } = {}) {
    if (mode === "explore") return;
    mode = "explore";
    paused = false;
    ui.pause.setAttribute("aria-pressed", "false");
    ui.pause.textContent = "⏸ pause";
    const p0 = camera.position.clone(), l0 = lookAt.clone();
    renderAt(DURATION);
    for (const s of spots) s.mesh.visible = false;
    sampleCameraCurve(25, desiredPos, desiredTarget);
    if (instant) {
      camera.position.copy(desiredPos);
      controls.target.copy(desiredTarget);
      camera.lookAt(desiredTarget);
      controls.enabled = true;
      flying = false;
    } else {
      camera.position.copy(p0);
      controls.target.copy(l0);
      camera.lookAt(l0);
      flyTo(desiredPos, desiredTarget);
    }
    document.body.classList.add("exploring");
    if (autoFocusSearch) ui.q.focus({ preventScroll: true });
  }

  function replay() {
    if (focus) { focus.mesh.visible = false; focus = null; focusIndex = -1; }
    closeDrawer();
    mode = "intro";
    paused = false;
    ui.pause.setAttribute("aria-pressed", "false");
    ui.pause.textContent = "⏸ pause";
    flying = false;
    controls.enabled = false;
    setAutoOrbit(false);
    document.body.classList.remove("exploring");
    start = performance.now();
    lastT = null;
    quoteFade = 1;
    renderDrawerList();
  }

  function flyTo(pos, target) {
    flyPos.copy(pos);
    flyTarget.copy(target);
    flying = true;
    controls.enabled = false;
  }

  function overview() {
    if (focus) { focus.mesh.visible = false; focus = null; focusIndex = -1; }
    if (mode !== "explore") enterExplore({ autoFocusSearch: false });
    sampleCameraCurve(25, desiredPos, desiredTarget);
    flyTo(desiredPos, desiredTarget);
    renderDrawerList();
  }

  function syncUrlLanguage(lang) {
    const u = new URL(location.href);
    if (lang) {
      u.searchParams.set("lang", slugify(lang.name));
      u.searchParams.set("explore", "1");
    } else {
      u.searchParams.delete("lang");
    }
    history.replaceState(null, "", u.toString());
  }

  function focusLanguage(langIndex, { updateUrl = true } = {}) {
    if (langIndex < 0 || langIndex >= LANGUAGES.length) return;
    if (mode !== "explore") enterExplore({ autoFocusSearch: false });
    if (focus) focus.mesh.visible = false;
    // choose a word on the side of the rose currently facing the camera, for a short flight
    const local = roseGroup.worldToLocal(camera.position.clone());
    const wantAz = Math.atan2(local.z, local.x);
    const key = `${langIndex}:${Math.round(wantAz * 2)}`;
    let s = searchCache.get(key);
    if (!s) {
      s = makeSpot(data.metadata, roseGroup, langIndex, wantAz);
      searchCache.set(key, s);
    }
    focus = s;
    focusIndex = langIndex;
    s.mesh.visible = true;
    s.mesh.material.opacity = 0;
    s.mesh.getWorldPosition(wp);
    wn.copy(s.normal).transformDirection(roseGroup.matrixWorld);
    flyTo(wp.clone().addScaledVector(wn, s.frame * 1.05).add(new THREE.Vector3(0, 0.04, 0)), wp.clone());
    ui.results.innerHTML = "";
    ui.q.value = s.lang.name;
    ui.qClear.hidden = false;
    ui.q.blur();
    if (updateUrl) syncUrlLanguage(s.lang);
    renderDrawerList();
  }

  function cycleLanguage(delta) {
    const base = focusIndex >= 0 ? focusIndex : 0;
    const next = (base + delta + LANGUAGES.length) % LANGUAGES.length;
    focusLanguage(next);
  }

  function randomLanguage() {
    let idx = Math.floor(Math.random() * LANGUAGES.length);
    if (LANGUAGES.length > 1 && idx === focusIndex) idx = (idx + 1) % LANGUAGES.length;
    focusLanguage(idx);
  }

  // ---- screenshot capture (renders synchronously right before readback)
  function capturePng() {
    drawFrame();
    const label = focus ? slugify(focus.lang.name) : mode;
    const a = document.createElement("a");
    a.download = `rose-117-${label}.png`;
    a.href = canvas.toDataURL("image/png");
    a.click();
    showToast(`Saved ${a.download}`);
  }

  // ---- interactive timeline scrubber
  let scrubbing = false;
  function scrubToClientX(clientX) {
    const rect = ui.track.getBoundingClientRect();
    const frac = clamp01((clientX - rect.left) / Math.max(1, rect.width));
    const t = frac * DURATION;
    if (mode === "explore") {
      if (focus) { focus.mesh.visible = false; focus = null; focusIndex = -1; }
      mode = "intro";
      controls.enabled = false;
      setAutoOrbit(false);
      document.body.classList.remove("exploring");
    }
    paused = true;
    pausedAt = t;
    pausedRendered = true;
    ui.pause.setAttribute("aria-pressed", "true");
    ui.pause.textContent = "▶ play";
    lastT = null;
    renderAt(t);
  }
  ui.track.addEventListener("pointerdown", (e) => {
    scrubbing = true;
    ui.track.classList.add("dragging");
    ui.track.setPointerCapture(e.pointerId);
    scrubToClientX(e.clientX);
  });
  ui.track.addEventListener("pointermove", (e) => {
    if (scrubbing) scrubToClientX(e.clientX);
  });
  const endScrub = () => {
    if (!scrubbing) return;
    scrubbing = false;
    ui.track.classList.remove("dragging");
  };
  ui.track.addEventListener("pointerup", endScrub);
  ui.track.addEventListener("pointercancel", endScrub);
  ui.track.addEventListener("keydown", (e) => {
    const cur = mode === "explore" ? DURATION : paused ? pausedAt : (performance.now() - start) / 1000;
    if (e.key === "ArrowRight") { e.preventDefault(); scrubToClientX(ui.track.getBoundingClientRect().left + clamp01((cur + 1) / DURATION) * ui.track.getBoundingClientRect().width); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); scrubToClientX(ui.track.getBoundingClientRect().left + clamp01((cur - 1) / DURATION) * ui.track.getBoundingClientRect().width); }
  });

  // ---- search
  let active = 0;
  function renderResults() {
    const raw = ui.q.value.trim();
    ui.qClear.hidden = !raw;
    if (!raw) { ui.results.innerHTML = ""; return; }
    const hits = LANGUAGES.map((l, i) => ({ l, i, score: rankLanguageMatch(l, raw) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.l.id - b.l.id)
      .slice(0, 8);
    active = Math.min(active, Math.max(0, hits.length - 1));
    ui.results.innerHTML = hits.length
      ? hits.map(({ l, i }, k) => {
          const group = getScriptGroup(l);
          return `<button role="option" aria-selected="${k === active}" data-i="${i}" class="${k === active ? "act" : ""}">
            <span class="r-left"><span class="r-name">${esc(l.name)}</span><span class="r-tag">${esc(group)}</span></span>
            <em style="font-family:${esc(l.fontFamily)}" dir="${l.rtl ? "rtl" : "ltr"}">${esc(l.phrase)}</em>
          </button>`;
        }).join("")
      : `<div class="none">no language found for “${esc(raw)}”</div>`;
  }
  ui.q.addEventListener("input", () => { active = 0; renderResults(); });
  ui.q.addEventListener("focus", renderResults);
  ui.qClear.addEventListener("click", () => {
    ui.q.value = "";
    ui.qClear.hidden = true;
    ui.results.innerHTML = "";
    ui.q.focus();
  });
  ui.q.addEventListener("keydown", (e) => {
    const btns = [...ui.results.querySelectorAll("button")];
    if (e.key === "ArrowDown") { active = Math.min(btns.length - 1, active + 1); renderResults(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { active = Math.max(0, active - 1); renderResults(); e.preventDefault(); }
    else if (e.key === "Enter" && btns[active]) focusLanguage(+btns[active].dataset.i);
    else if (e.key === "Escape") { ui.q.value = ""; ui.qClear.hidden = true; ui.results.innerHTML = ""; ui.q.blur(); overview(); }
    e.stopPropagation();
  });
  ui.results.addEventListener("mousedown", (e) => {
    const b = e.target.closest("button");
    if (b) { e.preventDefault(); focusLanguage(+b.dataset.i); }
  });

  // ---- language directory drawer
  let activeGroup = "All";
  function renderGroupChips() {
    ui.drawerChips.innerHTML = SCRIPT_GROUPS.map((g) => {
      const count = g === "All" ? LANGUAGES.length : LANGUAGES.filter((l) => getScriptGroup(l) === g).length;
      return `<button type="button" data-group="${esc(g)}" class="${g === activeGroup ? "active" : ""}">${esc(g)} (${count})</button>`;
    }).join("");
  }

  function renderDrawerList() {
    const raw = ui.drawerSearch.value.trim();
    const list = LANGUAGES.map((l, i) => ({ l, i, score: raw ? rankLanguageMatch(l, raw) : 1 }))
      .filter((x) => x.score > 0 && (activeGroup === "All" || getScriptGroup(x.l) === activeGroup))
      .sort((a, b) => (raw ? b.score - a.score : 0) || a.l.id - b.l.id);

    ui.drawerCount.textContent = `${list.length} of ${LANGUAGES.length} shown`;
    ui.drawerList.innerHTML = list.length
      ? list.map(({ l, i }) => `<div class="drawer-row ${i === focusIndex ? "active" : ""}">
          <button type="button" class="drawer-row-main" data-focus="${i}">
            <div class="drawer-row-title"><span class="idx">#${l.id}</span><span>${esc(l.name)}</span></div>
            <span class="drawer-row-phrase" style="font-family:${esc(l.fontFamily)}" dir="${l.rtl ? "rtl" : "ltr"}">${esc(l.phrase)}</span>
          </button>
          <div class="drawer-row-btns">
            <button type="button" data-speak="${i}" title="Pronounce">🔊</button>
            <button type="button" data-copy="${i}" title="Copy phrase">📋</button>
          </div>
        </div>`).join("")
      : `<div class="none">No matching languages</div>`;
  }

  function openDrawer() {
    ui.drawer.hidden = false;
    ui.browse.setAttribute("aria-expanded", "true");
    renderGroupChips();
    renderDrawerList();
  }
  function closeDrawer() {
    ui.drawer.hidden = true;
    ui.browse.setAttribute("aria-expanded", "false");
  }
  function toggleDrawer() {
    if (ui.drawer.hidden) openDrawer(); else closeDrawer();
  }

  ui.browse.addEventListener("click", toggleDrawer);
  ui.drawerClose.addEventListener("click", closeDrawer);
  ui.drawerSearch.addEventListener("input", renderDrawerList);
  ui.drawerSearch.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeDrawer(); }
    e.stopPropagation();
  });
  ui.drawerChips.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-group]");
    if (!btn) return;
    activeGroup = btn.dataset.group;
    renderGroupChips();
    renderDrawerList();
  });
  ui.drawerList.addEventListener("click", (e) => {
    const focusBtn = e.target.closest("[data-focus]");
    if (focusBtn) { focusLanguage(+focusBtn.dataset.focus); return; }
    const speakBtn = e.target.closest("[data-speak]");
    if (speakBtn) { speakPhrase(LANGUAGES[+speakBtn.dataset.speak]); return; }
    const copyBtn = e.target.closest("[data-copy]");
    if (copyBtn) {
      const lang = LANGUAGES[+copyBtn.dataset.copy];
      copyText(lang.phrase, `Copied “${lang.phrase}” (${lang.name})`);
    }
  });
  ui.exportJson.addEventListener("click", () => {
    triggerDownload("rose-117-languages.json", formatLanguagesJSON(LANGUAGES), "application/json;charset=utf-8");
    showToast("Downloaded rose-117-languages.json");
  });
  ui.exportCsv.addEventListener("click", () => {
    triggerDownload("rose-117-languages.csv", formatLanguagesCSV(LANGUAGES), "text/csv;charset=utf-8");
    showToast("Downloaded rose-117-languages.csv");
  });

  // ---- spotlight card actions
  ui.spotPrev.addEventListener("click", () => cycleLanguage(-1));
  ui.spotNext.addEventListener("click", () => cycleLanguage(1));
  ui.spotRand.addEventListener("click", randomLanguage);
  ui.spotSpeak.addEventListener("click", () => { if (focus) speakPhrase(focus.lang); });
  ui.spotCopy.addEventListener("click", () => {
    if (focus) copyText(focus.lang.phrase, `Copied “${focus.lang.phrase}” (${focus.lang.name})`);
  });
  ui.spotShare.addEventListener("click", () => {
    if (!focus) return;
    const url = buildShareUrl(location.href, {
      lang: focus.lang.name,
      to: dedication.to,
      from: dedication.from,
      msg: dedication.msg,
      reel: !FULL,
    });
    copyText(url, `Copied link for ${focus.lang.name}`);
  });

  // ---- dedication modal
  ui.dedLang.innerHTML = `<option value="">— None (full rose) —</option>` +
    LANGUAGES.map((l) => `<option value="${esc(l.name)}">#${l.id} ${esc(l.name)} — ${esc(l.phrase)}</option>`).join("");

  function openDedicateModal() {
    ui.dedTo.value = dedication.to;
    ui.dedFrom.value = dedication.from;
    ui.dedMsg.value = dedication.msg;
    ui.dedLang.value = focus ? focus.lang.name : "";
    ui.dedicateModal.hidden = false;
    ui.dedTo.focus();
  }
  ui.dedicateBtn.addEventListener("click", openDedicateModal);
  ui.dedReset.addEventListener("click", () => {
    dedication.to = "";
    dedication.from = "";
    dedication.msg = "";
    setQuoteContent(dedication);
    ui.dedTo.value = "";
    ui.dedFrom.value = "";
    ui.dedMsg.value = "";
    ui.dedLang.value = "";
    const u = new URL(location.href);
    ["to", "from", "msg", "lang"].forEach((k) => u.searchParams.delete(k));
    history.replaceState(null, "", u.toString());
    showToast("Dedication reset");
  });
  ui.dedicateForm.addEventListener("submit", (e) => {
    e.preventDefault();
    dedication.to = ui.dedTo.value.trim();
    dedication.from = ui.dedFrom.value.trim();
    dedication.msg = ui.dedMsg.value.trim();
    setQuoteContent(dedication);
    const pickedLang = ui.dedLang.value;
    const shareUrl = buildShareUrl(location.href, {
      lang: pickedLang,
      to: dedication.to,
      from: dedication.from,
      msg: dedication.msg,
      reel: !FULL,
    });
    history.replaceState(null, "", shareUrl);
    if (pickedLang) {
      const idx = findLanguageIndex(LANGUAGES, pickedLang);
      if (idx >= 0) focusLanguage(idx, { updateUrl: false });
    } else if (mode === "explore" && focus) {
      overview();
    }
    quoteFade = 1;
    ui.dedicateModal.hidden = true;
    copyText(shareUrl, "Dedication applied & link copied!");
  });

  // ---- modals close
  const closeModal = (id) => { const el = document.getElementById(id); if (el) el.hidden = true; };
  document.querySelectorAll(".modal-close").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.close));
  });
  document.querySelectorAll(".modal-backdrop").forEach((bd) => {
    bd.addEventListener("click", (e) => { if (e.target === bd) bd.hidden = true; });
  });
  ui.helpBtn.addEventListener("click", () => {
    ui.helpModal.hidden = !ui.helpModal.hidden;
  });

  // ---- top controls
  ui.skip.addEventListener("click", () => enterExplore());
  ui.pause.addEventListener("click", () => setPaused(!paused));
  ui.orbit.addEventListener("click", () => setAutoOrbit(!autoOrbit));
  ui.shot.addEventListener("click", capturePng);
  ui.layout.addEventListener("click", () => {
    const u = new URL(location.href);
    if (FULL) u.searchParams.set("reel", "1");
    else u.searchParams.delete("reel");
    if (mode === "explore") u.searchParams.set("explore", "1");
    location.href = u.toString();
  });
  ui.replay.addEventListener("click", replay);
  ui.overview.addEventListener("click", overview);
  ui.fs.addEventListener("click", () => {
    const p = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    if (p && typeof p.catch === "function") p.catch(() => showToast("Fullscreen unavailable"));
  });

  window.addEventListener("keydown", (e) => {
    const inField = e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT";
    if (inField) return;

    if (e.key === "Escape") {
      if (!ui.dedicateModal.hidden) { ui.dedicateModal.hidden = true; return; }
      if (!ui.helpModal.hidden) { ui.helpModal.hidden = true; return; }
      if (!ui.drawer.hidden) { closeDrawer(); return; }
      overview();
      return;
    }
    if (e.key === "?") {
      ui.helpModal.hidden = !ui.helpModal.hidden;
      return;
    }
    if (e.code === "Space") { e.preventDefault(); replay(); return; }

    // Single-letter shortcuts in intro, or specific shortcuts in explore (avoid stealing search typing).
    if (e.key === "l" || e.key === "L") {
      if (mode !== "explore" || e.altKey || e.ctrlKey || e.metaKey) { e.preventDefault(); toggleDrawer(); return; }
    }
    if (mode === "explore") {
      if (e.key === "ArrowRight") { e.preventDefault(); cycleLanguage(1); return; }
      if (e.key === "ArrowLeft") { e.preventDefault(); cycleLanguage(-1); return; }
      if (e.key === "r" || e.key === "R") { randomLanguage(); return; }
      if (e.key === "o" || e.key === "O") { setAutoOrbit(!autoOrbit); showToast(autoOrbit ? "Auto-orbit on" : "Auto-orbit off"); return; }
      if (e.key === "s" || e.key === "S") { capturePng(); return; }
      if (e.key === "l" || e.key === "L") { toggleDrawer(); return; }
      if (e.key === "/") { e.preventDefault(); ui.q.focus(); return; }
      // Start typing any other letter to jump straight into search (no clash with 'f' fullscreen!).
      if (e.key.length === 1 && /\p{L}/u.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        ui.q.focus();
      }
      return;
    }

    // Intro mode shortcuts
    if (e.key === "p" || e.key === "P") { setPaused(!paused); return; }
    if (e.key === "s" || e.key === "S") { capturePng(); return; }
    if (e.key === "f" || e.key === "F") { ui.fs.click(); return; }
    if (e.key === "/") { e.preventDefault(); enterExplore({ autoFocusSearch: true }); }
  });

  // ---- URL deep-link startup
  const initialLangParam = QS.get("lang");
  const startInExplore = QS.has("explore") || Boolean(initialLangParam);
  if (startInExplore) {
    enterExplore({ autoFocusSearch: false, instant: true });
    if (initialLangParam) {
      const idx = findLanguageIndex(LANGUAGES, initialLangParam);
      if (idx >= 0) focusLanguage(idx, { updateUrl: false });
      else showToast(`Language “${initialLangParam}” not found`);
    }
  }

  // ---- frame loop
  let prev = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.05, (now - prev) / 1000);
    prev = now;
    if (mode === "intro") {
      if (!paused) {
        const t = (now - start) / 1000;
        if (t >= DURATION) enterExplore({ autoFocusSearch: false });
        else renderAt(t);
      } else if (!pausedRendered) {
        pausedRendered = true;
        renderAt(pausedAt);
      }
    }
    if (mode === "explore") {
      const t = DURATION + (now - start) / 1000; // keeps the shader shimmer alive
      setUniforms(t, settledSnap);
      if (flying) {
        const k = 1 - Math.exp(-dt * 3.2);
        camera.position.lerp(flyPos, k);
        controls.target.lerp(flyTarget, k);
        camera.lookAt(controls.target);
        if (camera.position.distanceTo(flyPos) < 0.01 && controls.target.distanceTo(flyTarget) < 0.01) {
          flying = false;
          controls.enabled = true;
        }
      } else {
        controls.update();
      }

      if (focus) focus.mesh.material.opacity = Math.min(1, focus.mesh.material.opacity + dt * 2.5);
      const hasCustomQuote = Boolean(dedication.to || dedication.from || dedication.msg);
      if (focus) {
        quoteFade = Math.max(0, quoteFade - dt * 1.6);
      } else if (hasCustomQuote) {
        quoteFade = Math.min(1, quoteFade + dt * 0.9);
      } else {
        quoteFade = Math.max(0, quoteFade - dt * 0.8);
      }
      setFov(fovAt(DURATION));
      drawFrame();
      updateUI(DURATION, settledSnap, DURATION, {
        spot: focus ? { ...focus.lang, alpha: focus.mesh.material.opacity } : null,
        quote: focus ? 0 : quoteFade,
        interactive: Boolean(focus),
      });
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

init().catch((err) => {
  console.error("Rose init failed:", err);
  const toast = document.getElementById("toast");
  if (toast) {
    toast.textContent = `Init error: ${err?.message || err}`;
    toast.classList.add("show");
  }
});
