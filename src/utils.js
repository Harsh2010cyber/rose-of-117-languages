// Shared helpers for search, classification, speech, sharing, and data export.

export const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export const fold = (s) =>
  String(s)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

export const slugify = (s) =>
  fold(s)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const SCRIPT_GROUPS = [
  "All",
  "Latin",
  "Indic",
  "East Asian",
  "Arabic & RTL",
  "Cyrillic",
  "SE Asian",
  "Other Scripts",
];

export function getScriptGroup(lang) {
  const f = lang.fontFamily || "";
  if (lang.rtl || /Arabic|Hebrew/i.test(f)) return "Arabic & RTL";
  if (/Devanagari|Bengali|Tamil|Telugu|Malayalam|Kannada|Oriya|Gurmukhi|Gujarati|Sinhala/i.test(f)) {
    return "Indic";
  }
  if (/Noto Sans (JP|KR|SC|TC)/i.test(f)) return "East Asian";
  if (/Thai|Khmer|Lao|Myanmar/i.test(f)) return "SE Asian";
  if (/Georgian|Armenian|Ethiopic/i.test(f) || lang.name === "Greek") return "Other Scripts";
  if (/[\u0400-\u04FF]/.test(lang.phrase)) return "Cyrillic";
  return "Latin";
}

// Best-effort BCP-47 tags for browser Web Speech API pronunciation.
const SPEECH_LANG_MAP = {
  english: "en-US",
  hindi: "hi-IN",
  bengali: "bn-IN",
  korean: "ko-KR",
  japanese: "ja-JP",
  "chinese (simplified)": "zh-CN",
  "chinese (traditional)": "zh-TW",
  cantonese: "yue-HK",
  spanish: "es-ES",
  french: "fr-FR",
  german: "de-DE",
  italian: "it-IT",
  portuguese: "pt-BR",
  russian: "ru-RU",
  arabic: "ar-SA",
  urdu: "ur-PK",
  persian: "fa-IR",
  hebrew: "he-IL",
  turkish: "tr-TR",
  greek: "el-GR",
  dutch: "nl-NL",
  polish: "pl-PL",
  czech: "cs-CZ",
  romanian: "ro-RO",
  swedish: "sv-SE",
  norwegian: "nb-NO",
  danish: "da-DK",
  finnish: "fi-FI",
  icelandic: "is-IS",
  irish: "ga-IE",
  welsh: "cy-GB",
  catalan: "ca-ES",
  basque: "eu-ES",
  nepali: "ne-NP",
  tamil: "ta-IN",
  telugu: "te-IN",
  malayalam: "ml-IN",
  kannada: "kn-IN",
  punjabi: "pa-IN",
  gujarati: "gu-IN",
  marathi: "mr-IN",
  sinhala: "si-LK",
  thai: "th-TH",
  vietnamese: "vi-VN",
  indonesian: "id-ID",
  malay: "ms-MY",
  filipino: "fil-PH",
  swahili: "sw-KE",
  zulu: "zu-ZA",
  ukrainian: "uk-UA",
  bulgarian: "bg-BG",
  serbian: "sr-RS",
  croatian: "hr-HR",
  slovak: "sk-SK",
  slovenian: "sl-SI",
  hungarian: "hu-HU",
  estonian: "et-EE",
  latvian: "lv-LV",
  lithuanian: "lt-LT",
  albanian: "sq-AL",
  afrikaans: "af-ZA",
  galician: "gl-ES",
  georgian: "ka-GE",
  armenian: "hy-AM",
  amharic: "am-ET",
  khmer: "km-KH",
  lao: "lo-LA",
  burmese: "my-MM",
  azerbaijani: "az-AZ",
  kazakh: "kk-KZ",
  uzbek: "uz-UZ",
  mongolian: "mn-MN",
  maltese: "mt-MT",
  belarusian: "be-BY",
  macedonian: "mk-MK",
  somali: "so-SO",
};

export function getSpeechLang(lang) {
  return SPEECH_LANG_MAP[lang.name.toLowerCase()] || null;
}

/**
 * Ranks how well a language entry matches a folded query.
 * Higher score = better match. Returns -1 when there is no match.
 */
export function rankLanguageMatch(lang, rawQuery) {
  const q = fold(rawQuery.trim());
  if (!q) return 0;

  const name = fold(lang.name);
  const phrase = fold(lang.phrase);
  const group = fold(getScriptGroup(lang));
  const idStr = String(lang.id);

  if (name === q) return 100;
  if (name.startsWith(q)) return 85;
  if (name.includes(q)) return 70;
  if (phrase === q) return 95;
  if (phrase.startsWith(q)) return 65;
  if (phrase.includes(q)) return 55;
  if (idStr === q) return 45;
  if (group.includes(q)) return 30;
  if (lang.rtl && q === "rtl") return 30;
  return -1;
}

export function findLanguageIndex(languages, param) {
  if (!param) return -1;
  const targetSlug = slugify(param);
  const targetFold = fold(param.trim());
  const byExact = languages.findIndex(
    (l) => slugify(l.name) === targetSlug || fold(l.name) === targetFold || String(l.id) === param.trim()
  );
  if (byExact >= 0) return byExact;
  return languages.findIndex((l) => fold(l.name).includes(targetFold) || fold(l.phrase).includes(targetFold));
}

export function buildShareUrl(baseUrl, { lang, to, from, msg, reel } = {}) {
  const u = new URL(baseUrl);
  u.search = "";
  if (reel) u.searchParams.set("reel", "1");
  if (lang) u.searchParams.set("lang", slugify(lang));
  if (to && to.trim()) u.searchParams.set("to", to.trim());
  if (from && from.trim()) u.searchParams.set("from", from.trim());
  if (msg && msg.trim()) u.searchParams.set("msg", msg.trim());
  if (!reel && (lang || to || from || msg)) u.searchParams.set("explore", "1");
  return u.toString();
}

export function formatLanguagesJSON(languages) {
  const rows = languages.map((l) => ({
    id: l.id,
    name: l.name,
    phrase: l.phrase,
    scriptGroup: getScriptGroup(l),
    rtl: Boolean(l.rtl),
    speechTag: getSpeechLang(l),
  }));
  return JSON.stringify(rows, null, 2);
}

const csvCell = (v) => {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function formatLanguagesCSV(languages) {
  const header = ["id", "name", "phrase", "scriptGroup", "rtl", "speechTag"].join(",");
  const rows = languages.map((l) =>
    [l.id, l.name, l.phrase, getScriptGroup(l), Boolean(l.rtl), getSpeechLang(l) || ""].map(csvCell).join(",")
  );
  return [header, ...rows].join("\n");
}

export function triggerDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
