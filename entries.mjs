// SFXMint for OhMyGame: 12,400+ CC0 1.0 sound effects, 532 seamless looping BGM tracks, 38 curated game sound sets,
// and optional AI generation for custom SFX, looping ambience, instrumental BGM, and locked character voiceover.
//
// Searching and in-panel auditioning work with zero configuration. Downloading files into a project and generating
// custom AI audio use the person's SFXMint API key, sent strictly to sfxmint.com via {{secret:apiKey}}.

const ORIGIN = "https://sfxmint.com";
const AUTH_HEADERS = { Authorization: "Bearer {{secret:apiKey}}" };
const MAX_BYTES = 100 * 1024 * 1024;
const POLL_INTERVAL_MS = 1800;
const POLL_TIMEOUT_MS = 120_000;

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,119}$/;
const ORDER_ID_RE = /^ord_[a-f0-9]{24}$/;

const SFX_CATEGORIES = [
  "all",
  "ui",
  "retro-game",
  "impact",
  "weapon",
  "magic",
  "scifi",
  "footsteps",
  "door",
  "nature",
  "water",
  "animal",
  "mechanical",
  "vehicle",
  "glass",
  "paper-fabric",
  "household",
  "office",
  "ambience",
  "voice",
];

const MUSIC_COLLECTIONS = [
  "all",
  "8-bit-chiptune",
  "boss-battle",
  "horror-dark",
  "game-menu-lobby",
  "fantasy-rpg",
  "sci-fi-cyberpunk",
  "casual-puzzle",
  "lofi-chill",
  "cinematic-epic",
  "action-arcade",
  "ambient-exploration",
  "vlog-youtube",
];

const VOICE_PRESETS = [
  "narrator",
  "companion",
  "announcer",
  "hero",
  "heroine",
  "villain",
  "commander",
  "elder",
  "whisper",
  "youth",
];

const VOICE_EMOTIONS = [
  "neutral",
  "calm",
  "excited",
  "urgent",
  "whisper",
  "angry",
  "sad",
  "laugh",
  "shout",
];

const object = (properties, required) => ({
  type: "object",
  properties,
  ...(required?.length ? { required } : {}),
});

const textField = (description, maxLength = 400) => ({
  type: "string",
  minLength: 1,
  maxLength,
  description,
});

const cleanText = (value, max = 300) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;

const httpsUrl = (value) =>
  typeof value === "string" && value.startsWith("https://") && value.length <= 2000 ? value : undefined;

function slugToFile(slug, ext, suffix = "") {
  const safe = String(slug ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${safe || "sfxmint-audio"}${suffix}.${ext}`;
}

function promptToFile(prompt, ext, prefix = "sfx") {
  const safe = String(prompt ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const stamp = Date.now().toString(36).slice(-5);
  return `${prefix}-${safe || "audio"}-${stamp}.${ext}`;
}

function normalizeFolder(folder, fallback) {
  const raw = cleanText(folder, 180) ?? fallback;
  const cleaned = raw.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  if (!cleaned || cleaned.split("/").some((part) => part === "" || part === "." || part === "..")) {
    throw new Error(`Invalid project folder path: ${raw}`);
  }
  return cleaned;
}

function hasAudioHeader(bytes, ext) {
  if (!bytes || bytes.length < 12) return false;
  if (ext === "wav") {
    return bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WAVE";
  }
  if (ext === "ogg") {
    return bytes.subarray(0, 4).toString("latin1") === "OggS";
  }
  if (ext === "mp3") {
    const id3 = bytes.subarray(0, 3).toString("latin1") === "ID3";
    const sync = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
    return id3 || sync;
  }
  return true;
}

function formatApiError(status, body, needsAuth = false) {
  const message = cleanText(body?.message ?? body?.error_description ?? body?.detail, 500);
  const links = [
    ["pay", httpsUrl(body?.pay_url)],
    ["buy", httpsUrl(body?.buy_url)],
    ["connect", httpsUrl(body?.connect_url)],
    ["website", httpsUrl(body?.website_url)],
  ].filter(([, url]) => Boolean(url));

  const linkTail = links.length ? ` (${links.map(([, url]) => url).join(" | ")})` : "";

  if (status === 401 || (needsAuth && status === 403)) {
    if (message && links.length) return `${message}${linkTail}`;
    return (
      message ||
      "SFXMint API key is missing or invalid. Create a free key at https://sfxmint.com/dashboard/keys and set it in Plugins -> SFXMint (omg plugin config sfxmint apiKey <key>)."
    );
  }
  if (status === 402 || status === 429) {
    if (message) return `${message}${linkTail}`;
    return status === 402
      ? `SFXMint credits or download allowance needed. Visit https://sfxmint.com/pricing${linkTail}`
      : `SFXMint rate or daily download limit reached. Visit https://sfxmint.com/dashboard/keys${linkTail}`;
  }
  return `SFXMint answered HTTP ${status}${message ? `: ${message}` : ""}${linkTail}`;
}

async function readErrorBody(response) {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return response.json().catch(() => undefined);
  }
  const raw = await response.text().catch(() => "");
  try {
    return JSON.parse(raw);
  } catch {
    return raw ? { message: raw.slice(0, 300) } : undefined;
  }
}

async function fetchJson(host, pathOrUrl, { method = "GET", body, auth = false, retries = 1 } = {}) {
  const url = pathOrUrl.startsWith("https://") ? pathOrUrl : `${ORIGIN}${pathOrUrl}`;
  const headers = {
    Accept: "application/json",
    ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    ...(auth ? AUTH_HEADERS : {}),
  };
  let response;
  try {
    response = await host.fetch(url, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: host.signal,
      timeoutMs: 30_000,
      ...(method === "GET" ? { retries } : {}),
    });
  } catch (cause) {
    if (host.signal?.aborted) throw cause;
    const msg = cause instanceof Error ? cause.message : String(cause);
    throw new Error(msg.startsWith("Couldn't reach ") ? msg : `Could not reach SFXMint (${msg})`);
  }
  if (!response.ok) {
    const errBody = await readErrorBody(response);
    throw new Error(formatApiError(response.status, errBody, auth));
  }
  return response.json();
}

async function fetchAudioBytes(host, url, ext, { auth = false } = {}) {
  let response;
  try {
    response = await host.fetch(url, {
      headers: auth ? AUTH_HEADERS : {},
      signal: host.signal,
      timeoutMs: 60_000,
      retries: 1,
    });
  } catch (cause) {
    if (host.signal?.aborted) throw cause;
    const msg = cause instanceof Error ? cause.message : String(cause);
    throw new Error(msg.startsWith("Couldn't reach ") ? msg : `Could not download audio from SFXMint (${msg})`);
  }
  if (!response.ok) {
    const errBody = await readErrorBody(response);
    throw new Error(formatApiError(response.status, errBody, auth));
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error("Downloaded audio file exceeds the 100 MB limit.");
  if (!hasAudioHeader(bytes, ext)) {
    throw new Error(`SFXMint did not return a valid .${ext} audio file.`);
  }
  return bytes;
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("Cancelled"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error("Cancelled"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function mapSoundItem(item) {
  const acoustics = item?.acoustics && typeof item.acoustics === "object" ? item.acoustics : null;
  const wavMeta = item?.format_metadata?.wav ?? null;
  const mp3Meta = item?.format_metadata?.mp3 ?? null;
  return {
    kind: "sfx",
    slug: String(item.slug ?? ""),
    title: cleanText(item.title, 180) ?? String(item.slug ?? ""),
    description: cleanText(item.description, 260) ?? "",
    category: cleanText(item.category, 60) ?? "",
    fit: item.fit ?? "full",
    durationMs: Number.isFinite(item.duration_ms) ? item.duration_ms : null,
    audibleMs: Number.isFinite(item.audible_ms) ? item.audible_ms : null,
    trimmedMs: Number.isFinite(item.trimmed_ms) ? item.trimmed_ms : null,
    loopable: Boolean(item.loopable),
    loopStatus: cleanText(item.loop_status, 40) ?? "not_requested",
    onsetMs: Number.isFinite(acoustics?.onset_ms) ? acoustics.onset_ms : null,
    peakMs: Number.isFinite(acoustics?.peak_ms) ? acoustics.peak_ms : null,
    peakDbfs: Number.isFinite(acoustics?.peak_dbfs) ? acoustics.peak_dbfs : (wavMeta?.peak_dbfs ?? null),
    rmsDbfs: Number.isFinite(acoustics?.rms_dbfs) ? acoustics.rms_dbfs : (wavMeta?.rms_dbfs ?? null),
    hasOgg: Boolean(item.ogg_url),
    hasTrimmed: Boolean(item.trimmed_wav_url || item.trimmed_mp3_url),
    license: "CC0 1.0",
    mp3Url: httpsUrl(item.mp3_url) ?? `${ORIGIN}/dl/${item.slug}.mp3`,
    wavUrl: httpsUrl(item.wav_url) ?? `${ORIGIN}/dl/${item.slug}.wav`,
    trimmedMp3Url: httpsUrl(item.trimmed_mp3_url) ?? null,
    trimmedWavUrl: httpsUrl(item.trimmed_wav_url) ?? null,
    oggUrl: httpsUrl(item.ogg_url) ?? null,
    pageUrl: httpsUrl(item.page_url) ?? `${ORIGIN}/sounds/${item.slug}`,
    sha256: cleanText(wavMeta?.sha256 ?? mp3Meta?.sha256, 80) ?? null,
  };
}

function mapMusicTrack(track) {
  return {
    kind: "music",
    slug: String(track.slug ?? track.id ?? ""),
    title: cleanText(track.title, 180) ?? String(track.slug ?? ""),
    description: cleanText(track.description, 260) ?? "",
    collection: cleanText(track.collection, 60) ?? "",
    audience: cleanText(track.audience, 20) ?? "game",
    moods: Array.isArray(track.moods) ? track.moods.slice(0, 6) : [],
    bpm: Number.isFinite(track.bpm) ? track.bpm : null,
    keyscale: cleanText(track.keyscale, 40) ?? null,
    durationMs: Number.isFinite(track.duration_ms) ? track.duration_ms : null,
    loopDurationMs: Number.isFinite(track.loop_duration_ms) ? track.loop_duration_ms : null,
    loopBars: Number.isFinite(track.loop_bars) ? track.loop_bars : null,
    hasLoop: Boolean(track.has_loop),
    lufs: Number.isFinite(track.lufs) ? track.lufs : null,
    license: "CC0 1.0",
    mp3Url: httpsUrl(track.mp3_url) ?? `${ORIGIN}/dl/music/mp3/${track.slug}.mp3`,
    loopWavUrl: httpsUrl(track.loop_wav_url) ?? (track.has_loop ? `${ORIGIN}/dl/music/loop/${track.slug}.wav` : null),
    fullWavUrl: httpsUrl(track.full_wav_url) ?? `${ORIGIN}/dl/music/full/${track.slug}.wav`,
    pageUrl: httpsUrl(track.collection_url) ?? `${ORIGIN}/free-music`,
  };
}

function formatMs(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "?";
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}

async function pollOrder(host, orderId, label) {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  let attempt = 0;
  while (Date.now() < deadline) {
    attempt++;
    const detail = await fetchJson(host, `/api/v1/orders/${encodeURIComponent(orderId)}`, { auth: true, retries: 1 });
    const status = detail?.order?.status;
    const files = Array.isArray(detail?.files) ? detail.files : [];
    const ready = files.filter((file) => file.status === "ready" && file.url);
    if (status === "done" || status === "partial" || ready.length > 0 && status !== "generating") {
      if (!ready.length) {
        const hint = cleanText(detail?.failure_hint ?? files[0]?.failure_hint, 300);
        throw new Error(hint ? `SFXMint generation failed: ${hint}` : "SFXMint generation finished with no downloadable takes.");
      }
      return { detail, ready };
    }
    if (status === "failed") {
      const hint = cleanText(detail?.failure_hint ?? files[0]?.failure_hint, 300);
      throw new Error(hint ? `SFXMint generation failed (credits refunded): ${hint}` : "SFXMint generation failed (credits refunded).");
    }
    const phase = files[0]?.progress?.phase ?? "making";
    const fraction = Math.min(0.9, 0.12 + attempt * 0.08);
    host.progress?.(`Generating ${label} (${phase})…`, fraction);
    await sleep(POLL_INTERVAL_MS, host.signal);
  }
  throw new Error(`Timed out waiting for SFXMint order ${orderId}. Check status in SFXMint or try again.`);
}

async function saveGeneratedTake(host, take, { saveAs, defaultFile, format = "wav", preferLoop = false, label }) {
  const rawUrl = preferLoop && take.loop_url ? take.loop_url : take.url;
  if (!rawUrl) throw new Error("SFXMint returned no download URL for the generated take.");
  const targetUrl = rawUrl.startsWith("https://") ? rawUrl : `${ORIGIN}${rawUrl}`;
  const actualExt = format === "ogg" && take.ogg ? "ogg" : take.filename?.endsWith(".mp3") ? "mp3" : "wav";
  const finalUrl = actualExt === "ogg" ? `${targetUrl}${targetUrl.includes("?") ? "&" : "?"}format=ogg` : targetUrl;
  host.progress?.(`Downloading ${label}…`, 0.94);
  const bytes = await fetchAudioBytes(host, finalUrl, actualExt, { auth: false });
  const options = {
    credit: {
      source: "SFXMint AI",
      license: "SFXMint Commercial",
      url: `${ORIGIN}/terms`,
    },
  };
  const file = saveAs
    ? await host.write(saveAs, bytes, options)
    : await host.save(defaultFile.replace(/\.[a-z0-9]+$/i, `.${actualExt}`), bytes, options);
  return { file, ext: actualExt, bytes: bytes.length };
}

export default [
  {
    name: "search",
    summary: "Search 12,400+ free CC0 1.0 sound effects on SFXMint",
    description:
      "Natural-language and keyword search across SFXMint's CC0 1.0 library. Needs no API key. Returns audition URLs, duration, silence-trimmed URLs, loop status, and measured acoustics. Add a pick to the project with omg sfxmint add <slug>.",
    risk: "read",
    positional: ["query"],
    input: object({
      query: {
        type: "string",
        maxLength: 200,
        default: "",
        description: "Describe what the sound is, e.g. 'coin pickup', 'sword slash', 'wooden door creak'",
      },
      category: {
        enum: SFX_CATEGORIES,
        default: "all",
        description: "Optional sound category filter",
      },
      maxDurationMs: {
        type: "integer",
        minimum: 50,
        maximum: 60000,
        description: "Optional maximum duration in milliseconds (e.g. 300 for crisp UI clicks)",
      },
      loop: {
        type: "boolean",
        description: "Only return loopable sounds when true",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 30,
        default: 15,
      },
    }),
    run: async (input, host) => {
      const q = cleanText(input.query, 200) ?? "";
      const category = input.category && input.category !== "all" ? input.category : undefined;
      const limit = Number.isInteger(input.limit) ? Math.min(30, Math.max(1, input.limit)) : 15;
      const params = new URLSearchParams({
        response: "structured",
        limit: String(limit),
        via: "ohmygame",
      });
      if (q) params.set("q", q);
      else if (category) params.set("category", category);
      else params.set("category", "retro-game");
      if (q && category) params.set("category", category);
      if (Number.isFinite(input.maxDurationMs)) params.set("max_duration_ms", String(Math.round(input.maxDurationMs)));
      if (input.loop === true) params.set("loop", "true");

      const body = await fetchJson(host, `/api/v1/search?${params}`);
      const primary = Array.isArray(body?.candidates) ? body.candidates : [];
      const closest = Array.isArray(body?.closest) ? body.closest : [];
      const items = [...primary, ...closest].slice(0, limit).map(mapSoundItem);
      const lines = items.map(
        (item) =>
          `${item.slug}  ${item.title} (${formatMs(item.trimmedMs ?? item.durationMs)}${item.loopable ? ", loop" : ""}${item.rmsDbfs != null ? `, ${item.rmsDbfs.toFixed(1)} dBFS` : ""}) — CC0`,
      );
      const musicHint = body?.music_hint?.message ? `\nNote: ${body.music_hint.message}` : "";
      return {
        text: (lines.join("\n") || "No matching sounds found.") + musicHint,
        data: {
          items,
          libraryFit: body?.library_fit ?? (items.length ? "full" : "none"),
          ...(body?.music_hint ? { musicHint: body.music_hint } : {}),
        },
      };
    },
  },
  {
    name: "music",
    summary: "Search 532 free CC0 1.0 seamless looping BGM tracks on SFXMint",
    description:
      "Browse or search SFXMint's CC0 instrumental game background music library by keywords, collection, BPM range, or loop support. Needs no API key. Add a track with omg sfxmint add <slug> --kind music.",
    risk: "read",
    positional: ["query"],
    input: object({
      query: {
        type: "string",
        maxLength: 120,
        default: "",
        description: "Keywords or mood, e.g. 'boss battle', 'calm forest', 'neon synth'",
      },
      collection: {
        enum: MUSIC_COLLECTIONS,
        default: "all",
      },
      bpmMin: { type: "number", minimum: 40, maximum: 240 },
      bpmMax: { type: "number", minimum: 40, maximum: 240 },
      loopOnly: { type: "boolean", default: true },
      limit: { type: "integer", minimum: 1, maximum: 30, default: 15 },
      offset: { type: "integer", minimum: 0, maximum: 500, default: 0 },
    }),
    run: async (input, host) => {
      const params = new URLSearchParams({
        limit: String(Number.isInteger(input.limit) ? Math.min(30, Math.max(1, input.limit)) : 15),
        offset: String(Number.isInteger(input.offset) ? Math.max(0, input.offset) : 0),
        via: "ohmygame",
      });
      const q = cleanText(input.query, 120);
      if (q) params.set("q", q);
      if (input.collection && input.collection !== "all") params.set("collection", input.collection);
      if (Number.isFinite(input.bpmMin)) params.set("bpm_min", String(input.bpmMin));
      if (Number.isFinite(input.bpmMax)) params.set("bpm_max", String(input.bpmMax));
      if (input.loopOnly !== false) params.set("loop_only", "true");

      const body = await fetchJson(host, `/api/v1/music?${params}`);
      const tracks = (Array.isArray(body?.tracks) ? body.tracks : []).map(mapMusicTrack);
      const lines = tracks.map(
        (track) =>
          `${track.slug}  ${track.title} (${track.collection}${track.bpm ? `, ${track.bpm} BPM` : ""}${track.hasLoop ? `, ${formatMs(track.loopDurationMs ?? track.durationMs)} loop` : ""}) — CC0`,
      );
      return {
        text: lines.join("\n") || "No matching BGM tracks found.",
        data: {
          total: Number.isFinite(body?.total) ? body.total : tracks.length,
          tracks,
        },
      };
    },
  },
  {
    name: "sets",
    summary: "List SFXMint's 38 curated game & app sound sets or inspect one set",
    description:
      "Needs no API key. Omit id to list all curated sets (platformer, rpg, shooter, cozy, ui-crisp, etc.). Pass id to inspect every role and sound pick inside that set.",
    risk: "read",
    positional: ["id"],
    input: object({
      id: {
        type: "string",
        pattern: "^[a-z0-9][a-z0-9-]{0,63}$",
        description: "Optional set id (e.g. 'platformer', 'ui-crisp') to inspect its roles and picks",
      },
      format: {
        enum: ["wav", "mp3", "ogg"],
        default: "wav",
      },
    }),
    run: async (input, host) => {
      if (!input.id) {
        const list = await fetchJson(host, "/api/v1/sets?via=ohmygame");
        const sets = (Array.isArray(list) ? list : []).map((set) => ({
          id: String(set.id ?? ""),
          name: cleanText(set.name, 120) ?? String(set.id ?? ""),
          tagline: cleanText(set.tagline, 240) ?? "",
          useFor: cleanText(set.use_for, 200) ?? "",
          style: cleanText(set.style, 40) ?? "",
          roles: Array.isArray(set.roles) ? set.roles : [],
          pageUrl: httpsUrl(set.page_url) ?? `${ORIGIN}/sets/${set.id}`,
        }));
        const lines = sets.map((set) => `${set.id}  ${set.name} (${set.roles.length} roles) — ${set.tagline}`);
        return { text: lines.join("\n") || "No sound sets found.", data: { sets } };
      }

      const format = input.format ?? "wav";
      const set = await fetchJson(host, `/api/v1/sets/${encodeURIComponent(input.id)}?format=${format}&via=ohmygame`);
      const downloadUrls = set?.download_urls && typeof set.download_urls === "object" ? set.download_urls : {};
      const sounds = set?.sounds && typeof set.sounds === "object" ? set.sounds : {};
      const items = Object.entries(downloadUrls).map(([role, url]) => {
        const m = String(url).match(/\/dl\/([a-z0-9-]+)\.(wav|mp3|ogg)/);
        const slug = m?.[1] ?? "";
        const info = sounds[role] ?? {};
        return {
          role,
          slug,
          url: httpsUrl(url) ?? String(url),
          mp3Url: slug ? `${ORIGIN}/dl/${slug}.mp3` : null,
          pageUrl: slug ? `${ORIGIN}/sounds/${slug}` : httpsUrl(set.page_url),
          license: "CC0 1.0",
          durationMs: info?.format_metadata?.[format]?.duration_ms ?? null,
        };
      });
      const lines = items.map((item) => `${item.role} -> ${item.slug} (${formatMs(item.durationMs)})`);
      return {
        text: `${set.name ?? input.id} (${items.length} roles, CC0 1.0)\n${lines.join("\n")}`,
        data: {
          id: set.id ?? input.id,
          name: set.name ?? input.id,
          tagline: set.tagline ?? "",
          useFor: set.use_for ?? "",
          pageUrl: httpsUrl(set.page_url) ?? `${ORIGIN}/sets/${input.id}`,
          items,
        },
      };
    },
  },
  {
    name: "add",
    summary: "Download a CC0 sound effect or looping BGM track from SFXMint into the project",
    description:
      "Needs an SFXMint API key (free at https://sfxmint.com/dashboard/keys; configure with omg plugin config sfxmint apiKey <key>). Downloads CC0 1.0 WAV/MP3/OGG (silence-trimmed by default for SFX, seamless loop WAV by default for BGM) directly into the project.",
    risk: "write",
    scope: "project",
    positional: ["slug"],
    input: object(
      {
        slug: {
          type: "string",
          pattern: "^[a-z0-9][a-z0-9-]{0,119}$",
          description: "Sound or music slug from omg sfxmint search / music",
        },
        kind: {
          enum: ["sfx", "music"],
          default: "sfx",
          description: "Use 'sfx' for sound effects or 'music' for CC0 BGM tracks",
        },
        format: {
          enum: ["wav", "mp3", "ogg"],
          default: "wav",
          description: "Audio format for SFX (wav, mp3, or ogg). For BGM, wav downloads the loop/full WAV and mp3 downloads MP3.",
        },
        trimmed: {
          type: "boolean",
          default: true,
          description: "For SFX WAV/MP3, fetch the silence-trimmed (?trim=1) version for tight game hit timing",
        },
        variant: {
          enum: ["loop", "full", "mp3"],
          default: "loop",
          description: "For BGM (kind='music'): 'loop' (seamless loop WAV), 'full' (full WAV), or 'mp3'",
        },
        saveAs: {
          type: "string",
          description: "Project-relative file path, e.g. assets/audio/coin.wav; saved to project assets when omitted",
        },
      },
      ["slug"],
    ),
    run: async (input, host) => {
      const slug = String(input.slug ?? "").trim().toLowerCase();
      if (!SLUG_RE.test(slug)) throw new Error(`Invalid SFXMint slug: ${input.slug}`);
      const kind = input.kind === "music" ? "music" : "sfx";

      let url;
      let ext;
      let defaultName;
      let pageUrl;
      if (kind === "music") {
        const variant = input.format === "mp3" ? "mp3" : (input.variant ?? "loop");
        ext = variant === "mp3" ? "mp3" : "wav";
        url = `${ORIGIN}/dl/music/${variant}/${slug}.${ext}?via=ohmygame`;
        defaultName = slugToFile(slug, ext, variant === "loop" ? "-loop" : "");
        pageUrl = `${ORIGIN}/free-music`;
      } else {
        ext = input.format === "mp3" || input.format === "ogg" ? input.format : "wav";
        const useTrim = input.trimmed !== false && ext !== "ogg";
        url = `${ORIGIN}/dl/${slug}.${ext}${useTrim ? "?trim=1&via=ohmygame" : "?via=ohmygame"}`;
        defaultName = slugToFile(slug, ext);
        pageUrl = `${ORIGIN}/sounds/${slug}`;
      }

      host.progress?.(`Downloading ${slug}.${ext} from SFXMint…`, 0.35);
      const bytes = await fetchAudioBytes(host, url, ext, { auth: true });
      const options = {
        credit: {
          source: "SFXMint",
          license: "CC0 1.0",
          url: pageUrl,
        },
      };
      const file = input.saveAs
        ? await host.write(input.saveAs, bytes, options)
        : await host.save(defaultName, bytes, options);

      return {
        text: `Added ${slug} (${ext.toUpperCase()}, CC0 1.0) at ${file}.`,
        data: {
          file,
          slug,
          kind,
          format: ext,
          bytes: bytes.length,
          license: "CC0 1.0",
          pageUrl,
        },
        files: [file],
      };
    },
  },
  {
    name: "add_set",
    summary: "Download a curated SFXMint game sound set and write sounds.json into the project",
    description:
      "Needs an SFXMint API key. Downloads all (or selected) roles of a curated CC0 1.0 game sound set into a project folder and writes a sounds.json manifest mapping each role to its local audio file.",
    risk: "write",
    scope: "project",
    positional: ["id"],
    input: object(
      {
        id: {
          type: "string",
          pattern: "^[a-z0-9][a-z0-9-]{0,63}$",
          description: "Set id from omg sfxmint sets (e.g. 'platformer', 'ui-crisp')",
        },
        roles: {
          type: "array",
          items: { type: "string", minLength: 1, maxLength: 40 },
          description: "Optional subset of role names to download (e.g. ['jump', 'coin', 'hit'])",
        },
        format: {
          enum: ["wav", "mp3", "ogg"],
          default: "wav",
        },
        trimmed: {
          type: "boolean",
          default: true,
        },
        folder: {
          type: "string",
          description: "Project-relative output folder, default assets/audio/<setId>",
        },
      },
      ["id"],
    ),
    run: async (input, host) => {
      const setId = String(input.id ?? "").trim().toLowerCase();
      if (!SLUG_RE.test(setId)) throw new Error(`Invalid SFXMint set id: ${input.id}`);
      const ext = input.format === "mp3" || input.format === "ogg" ? input.format : "wav";
      const useTrim = input.trimmed !== false && ext !== "ogg";
      const folder = normalizeFolder(input.folder, `assets/audio/${setId}`);

      const set = await fetchJson(host, `/api/v1/sets/${encodeURIComponent(setId)}?format=${ext}&via=ohmygame`);
      const downloadUrls = set?.download_urls && typeof set.download_urls === "object" ? set.download_urls : {};
      const wantedRoles = Array.isArray(input.roles) && input.roles.length
        ? input.roles.map((r) => String(r).trim().toLowerCase())
        : Object.keys(downloadUrls);

      const entries = wantedRoles
        .filter((role) => Object.hasOwn(downloadUrls, role))
        .map((role) => {
          const match = String(downloadUrls[role]).match(/\/dl\/([a-z0-9-]+)\.(wav|mp3|ogg)/);
          return { role, slug: match?.[1] ?? "" };
        })
        .filter((entry) => SLUG_RE.test(entry.slug));

      if (!entries.length) {
        throw new Error(`No matching roles found in set "${setId}". Available roles: ${Object.keys(downloadUrls).join(", ")}`);
      }

      const downloaded = [];
      const manifest = {
        set: setId,
        name: set.name ?? setId,
        license: "CC0 1.0",
        source: httpsUrl(set.page_url) ?? `${ORIGIN}/sets/${setId}`,
        sounds: {},
      };
      let stoppedError = null;

      for (let i = 0; i < entries.length; i++) {
        const { role, slug } = entries[i];
        host.progress?.(`Downloading ${role} (${i + 1}/${entries.length})…`, (i + 0.5) / entries.length);
        const url = `${ORIGIN}/dl/${slug}.${ext}${useTrim ? "?trim=1&via=ohmygame" : "?via=ohmygame"}`;
        try {
          const bytes = await fetchAudioBytes(host, url, ext, { auth: true });
          const relPath = `${folder}/${role}.${ext}`;
          const file = await host.write(relPath, bytes, {
            credit: {
              source: "SFXMint",
              license: "CC0 1.0",
              url: `${ORIGIN}/sounds/${slug}`,
            },
          });
          downloaded.push({ role, slug, file, bytes: bytes.length });
          manifest.sounds[role] = {
            file: `${role}.${ext}`,
            slug,
            pageUrl: `${ORIGIN}/sounds/${slug}`,
            license: "CC0 1.0",
          };
        } catch (error) {
          stoppedError = error instanceof Error ? error.message : String(error);
          break;
        }
      }

      if (!downloaded.length && stoppedError) {
        throw new Error(stoppedError);
      }

      const manifestFile = await host.write(
        `${folder}/sounds.json`,
        Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf8"),
      );
      const files = [...downloaded.map((item) => item.file), manifestFile];
      const summaryLines = [
        `Added ${downloaded.length}/${entries.length} sounds from "${set.name ?? setId}" into ${folder}/ (manifest: ${manifestFile}).`,
        ...downloaded.map((item) => `- ${item.role}: ${item.file} (${item.slug})`),
      ];
      if (stoppedError) {
        summaryLines.push(`Stopped early: ${stoppedError}`);
      }
      return {
        text: summaryLines.join("\n"),
        data: {
          setId,
          folder,
          manifestFile,
          downloaded,
          ...(stoppedError ? { stoppedError, remainingRoles: entries.slice(downloaded.length).map((e) => e.role) } : {}),
        },
        files,
      };
    },
  },
  {
    name: "sound",
    summary: "Generate a custom AI sound effect or looping ambience bed with SFXMint",
    description:
      "Paid credit action (ask the user before calling). Uses your SFXMint API key to generate custom game SFX or a seamless looping ambience bed (48 kHz WAV/OGG) when the free CC0 library does not have what you need.",
    risk: "paid",
    scope: "project",
    provides: "audio",
    positional: ["prompt"],
    input: object(
      {
        prompt: textField("Describe the sound effect or ambience, e.g. 'heavy plasma rifle shot with metallic cooldown'"),
        kind: {
          enum: ["sound", "ambience"],
          default: "sound",
          description: "'sound' for one-shot/looping SFX, 'ambience' for continuous atmospheric beds",
        },
        seconds: {
          type: "number",
          minimum: 0.5,
          maximum: 30,
          description: "Target length in seconds (omit for automatic SFX duration; 5-30s for ambience)",
        },
        loop: {
          type: "boolean",
          description: "Generate as a seamless loop (defaults to true for ambience, false for sound)",
        },
        format: {
          enum: ["wav", "ogg"],
          default: "wav",
        },
        saveAs: {
          type: "string",
          description: "Project-relative file path, e.g. assets/audio/plasma-shot.wav",
        },
      },
      ["prompt"],
    ),
    run: async (input, host) => {
      const kind = input.kind === "ambience" ? "ambience" : "sound";
      const payload = {
        prompt: input.prompt,
        kind,
        variations: 1,
        sample_rate: 48000,
        source: "api",
        ...(input.seconds !== undefined ? { duration_s: input.seconds } : {}),
        ...(input.loop !== undefined ? { loop: input.loop } : {}),
      };
      host.progress?.(`Submitting SFXMint AI ${kind} generation…`, 0.08);
      const created = await fetchJson(host, "/api/v1/orders", { method: "POST", body: payload, auth: true });
      const orderId = created?.order_id;
      if (!orderId || !ORDER_ID_RE.test(orderId)) {
        throw new Error("SFXMint did not return a valid order id.");
      }
      const { ready } = await pollOrder(host, orderId, kind);
      const take = ready[0];
      const saved = await saveGeneratedTake(host, take, {
        saveAs: input.saveAs,
        defaultFile: promptToFile(input.prompt, input.format ?? "wav", kind === "ambience" ? "ambience" : "sfx"),
        format: input.format ?? "wav",
        preferLoop: false,
        label: kind,
      });
      return {
        text: `Generated ${kind} (${saved.ext.toUpperCase()}, 48 kHz) at ${saved.file}. Order: ${orderId}.`,
        data: {
          orderId,
          file: saved.file,
          kind,
          format: saved.ext,
          durationS: take.duration_s ?? null,
          lufs: take.lufs ?? null,
          aiSoundsCharged: created.ai_sounds_charged ?? null,
          aiSoundsLeft: created.ai_sounds_left ?? null,
        },
        files: [saved.file],
      };
    },
  },
  {
    name: "compose",
    summary: "Generate custom 30s 48 kHz seamless looping instrumental BGM with SFXMint",
    description:
      "Paid credit action (ask the user before calling). Uses your SFXMint API key to compose a custom instrumental game music track with a bar-aligned seamless loop.",
    risk: "paid",
    scope: "project",
    provides: "audio",
    positional: ["prompt"],
    input: object(
      {
        prompt: textField("Describe the instrumental music, e.g. 'tense 130 BPM cyberpunk stealth synth bass and percussion'"),
        variant: {
          enum: ["loop", "full"],
          default: "loop",
          description: "'loop' saves the seamless bar-aligned loop WAV when available; 'full' saves the full 30s WAV",
        },
        format: {
          enum: ["wav", "ogg"],
          default: "wav",
        },
        saveAs: {
          type: "string",
          description: "Project-relative file path, e.g. assets/audio/boss-theme.wav",
        },
      },
      ["prompt"],
    ),
    run: async (input, host) => {
      const payload = {
        prompt: input.prompt,
        kind: "music",
        duration_s: 30,
        variations: 1,
        loop: true,
        sample_rate: 48000,
        source: "api",
      };
      host.progress?.("Submitting SFXMint AI BGM composition…", 0.08);
      const created = await fetchJson(host, "/api/v1/orders", { method: "POST", body: payload, auth: true });
      const orderId = created?.order_id;
      if (!orderId || !ORDER_ID_RE.test(orderId)) {
        throw new Error("SFXMint did not return a valid music order id.");
      }
      const { ready } = await pollOrder(host, orderId, "BGM");
      const take = ready[0];
      const saved = await saveGeneratedTake(host, take, {
        saveAs: input.saveAs,
        defaultFile: promptToFile(input.prompt, input.format ?? "wav", "bgm"),
        format: input.format ?? "wav",
        preferLoop: input.variant !== "full",
        label: "BGM",
      });
      return {
        text: `Composed instrumental BGM (${saved.ext.toUpperCase()}, 48 kHz${take.loop_cut ? `, ${take.loop_cut.bars} bars @ ${take.loop_cut.bpm} BPM` : ""}) at ${saved.file}. Order: ${orderId}.`,
        data: {
          orderId,
          file: saved.file,
          format: saved.ext,
          loopCut: take.loop_cut ?? null,
          aiSoundsCharged: created.ai_sounds_charged ?? null,
          aiSoundsLeft: created.ai_sounds_left ?? null,
        },
        files: [saved.file],
      };
    },
  },
  {
    name: "speak",
    summary: "Generate game character voice lines or narration with SFXMint (supports locked voices)",
    description:
      "Paid credit action (ask the user before calling). Supports 10 built-in presets, custom natural-language voice design (voiceDescription), and consistent multi-line character voices by passing a previous order's orderId as referenceOrderId.",
    risk: "paid",
    scope: "project",
    positional: ["text"],
    input: object(
      {
        text: textField("Dialogue or narration line to speak (1-800 characters)", 800),
        voice: {
          enum: VOICE_PRESETS,
          default: "narrator",
          description: "Preset voice (ignored when voiceDescription or referenceOrderId is provided)",
        },
        voiceDescription: {
          type: "string",
          minLength: 3,
          maxLength: 240,
          description: "Optional custom character voice description, e.g. 'deep gravelly dark fantasy boss'",
        },
        referenceOrderId: {
          type: "string",
          pattern: "^ord_[a-f0-9]{24}$",
          description: "Reuse a previous SFXMint voice orderId to keep the exact same character voice across lines",
        },
        emotion: {
          enum: VOICE_EMOTIONS,
          default: "neutral",
        },
        language: {
          type: "string",
          maxLength: 20,
          default: "auto",
          description: "'auto' or ISO code such as 'en', 'zh', 'ja', 'ko', 'es', 'fr', 'de'",
        },
        format: {
          enum: ["wav", "ogg"],
          default: "wav",
        },
        saveAs: {
          type: "string",
          description: "Project-relative file path, e.g. assets/audio/boss-intro.wav",
        },
      },
      ["text"],
    ),
    run: async (input, host) => {
      const payload = {
        kind: "voice",
        text: input.text,
        voice: input.voice ?? "narrator",
        emotion: input.emotion ?? "neutral",
        language: input.language ?? "auto",
        variations: 1,
        sample_rate: 48000,
        source: "api",
        ...(input.voiceDescription ? { voice_description: input.voiceDescription } : {}),
        ...(input.referenceOrderId ? { reference_order_id: input.referenceOrderId } : {}),
      };
      host.progress?.("Submitting SFXMint AI voice line…", 0.08);
      const created = await fetchJson(host, "/api/v1/orders", { method: "POST", body: payload, auth: true });
      const orderId = created?.order_id;
      if (!orderId || !ORDER_ID_RE.test(orderId)) {
        throw new Error("SFXMint did not return a valid voice order id.");
      }
      const { ready } = await pollOrder(host, orderId, "voice");
      const take = ready[0];
      const saved = await saveGeneratedTake(host, take, {
        saveAs: input.saveAs,
        defaultFile: promptToFile(input.text, input.format ?? "wav", "voice"),
        format: input.format ?? "wav",
        preferLoop: false,
        label: "voice line",
      });
      return {
        text: `Generated voice line (${created.voice_mode ?? "preset"}, ${saved.ext.toUpperCase()}) at ${saved.file}. Reuse referenceOrderId "${orderId}" for matching character lines.`,
        data: {
          orderId,
          referenceOrderId: orderId,
          voiceMode: created.voice_mode ?? "preset",
          file: saved.file,
          format: saved.ext,
          durationS: take.duration_s ?? null,
          aiSoundsCharged: created.ai_sounds_charged ?? null,
          aiSoundsLeft: created.ai_sounds_left ?? null,
        },
        files: [saved.file],
      };
    },
  },
];
