import { LANGUAGES } from "./rose/data/languages";
import { esc, getScriptGroup } from "./utils.js";

const $ = (id) => document.getElementById(id);
const pad = (s, n) => (s.length >= n ? s.slice(0, n) : s + " ".repeat(n - s.length));

// ---------- terminal script: [time, html] ----------
let LOG = [];
export function buildLog(spots, spotStart, spotDur, finalAt) {
  const L = [
    [0.05, `<span class="d">▸</span> loading noto scripts ············· <span class="ok">ok</span>`],
    [0.3, `<span class="d">▸</span> packing glyph atlas 4096² ········· <span class="ok">ok</span>`],
  ];
  // stream every language as it lands in the bud
  const t0 = 0.55, t1 = 5.2;
  LANGUAGES.forEach((l, i) => {
    const t = t0 + ((t1 - t0) * i) / LANGUAGES.length;
    L.push([t, `<span class="ok">+</span> ${esc(pad(l.name.toLowerCase(), 16))} <span class="n">${esc(l.phrase)}</span>`]);
  });
  L.push([3.0, `<span class="k">stem</span>  growing 1,236 words downward`]);
  L.push([5.5, `<span class="k">bloom</span> unfurling 19,200 petal words`]);
  L.push([8.0, `<span class="d">▸</span> petals open · outer → inner`]);
  L.push([10.5, `<span class="d">▸</span> macro pass · depth focus on`]);
  L.push([14.5, `<span class="d">▸</span> underside · sepals + calyx`]);
  L.push([17.0, `<span class="d">▸</span> orbit · hero portrait`]);
  spots.forEach((s, i) => {
    L.push([spotStart + i * spotDur, `<span class="k">read</span>  ${esc(pad(s.name.toLowerCase(), 10))} → <span class="n">${esc(s.phrase)}</span>`]);
  });
  L.push([finalAt, `<span class="ok">✓</span> 22,186 phrases · ${LANGUAGES.length} languages · 1 rose`]);
  L.push([finalAt + 0.9, `<span class="k">love</span>  no translation needed`]);
  LOG = L.sort((a, b) => a[0] - b[0]);
}

export function setQuoteContent({ to, from, msg } = {}) {
  const el = $("quote");
  if (!el) return;
  const cleanMsg = (msg || "").trim();
  const cleanTo = (to || "").trim();
  const cleanFrom = (from || "").trim();

  if (!cleanMsg && !cleanTo && !cleanFrom) {
    el.innerHTML = `Love has no language,<br />yet every language knows how to express it.`;
    return;
  }

  const lines = [];
  if (cleanTo) lines.push(`<span class="quote-to">For ${esc(cleanTo)}</span>`);
  lines.push(
    cleanMsg
      ? esc(cleanMsg)
      : `Love has no language,<br />yet every language knows how to express it.`
  );
  if (cleanFrom) lines.push(`<span class="quote-from">— ${esc(cleanFrom)}</span>`);
  el.innerHTML = lines.join("<br />");
}

const VISIBLE_LINES = 9;
let lastLogKey = "";

export function updateUI(t, snap, duration, extra) {
  $("sent").textContent = snap.sentenceCount.toLocaleString("en-US");
  $("langs").textContent = String(snap.languageCount);

  // phase chips: reached = on, latest reached = now
  const chips = [...document.querySelectorAll("#chips span")];
  let cur = -1;
  chips.forEach((c, i) => {
    const on = t >= parseFloat(c.dataset.from);
    c.classList.toggle("on", on);
    if (on) cur = i;
  });
  chips.forEach((c, i) => c.classList.toggle("now", i === cur));

  const clamped = Math.max(0, Math.min(t, duration));
  const s = Math.floor(clamped);
  const pct = (clamped / duration) * 100;
  $("timer").textContent = `00:${String(s).padStart(2, "0")}`;
  $("progress").style.width = `${pct}%`;
  const thumb = $("thumb");
  if (thumb) thumb.style.left = `${pct}%`;
  const track = $("track");
  if (track) track.setAttribute("aria-valuenow", s.toString());

  // quote
  const q = extra.quote;
  $("quote").style.opacity = q.toFixed(3);
  $("quote").style.transform = `translateY(${(1 - q) * 10}px)`;

  // language spotlight card
  const spot = $("spot");
  if (extra.spot && extra.spot.alpha > 0.001) {
    if ($("spotLang").textContent !== extra.spot.name) {
      $("spotLang").textContent = extra.spot.name;
      $("spotNative").textContent = extra.spot.phrase;
      $("spotNative").style.fontFamily = extra.spot.fontFamily;
      $("spotNative").dir = extra.spot.rtl ? "rtl" : "ltr";
      const meta = $("spotMeta");
      if (meta) {
        const group = getScriptGroup(extra.spot);
        meta.textContent = `#${extra.spot.id} · ${group}${extra.spot.rtl ? " · RTL" : ""}`;
      }
    }
    spot.style.opacity = extra.spot.alpha.toFixed(3);
    spot.style.transform = `translateY(${(1 - extra.spot.alpha) * 12}px)`;
    spot.classList.toggle("interactive", Boolean(extra.interactive));
  } else {
    spot.style.opacity = "0";
    spot.classList.remove("interactive");
  }

  // terminal
  let n = 0;
  while (n < LOG.length && LOG[n][0] <= t) n++;
  const blink = Math.floor(t * 2) % 2 === 0;
  const key = n + ":" + blink;
  if (key !== lastLogKey) {
    lastLogKey = key;
    const lines = LOG.slice(Math.max(0, n - VISIBLE_LINES), n).map((l) => `<div>${l[1]}</div>`);
    lines.push(`<div><span class="d">›</span>${blink ? '<span class="caret"></span>' : ""}</div>`);
    $("log").innerHTML = lines.join("");
  }
}
