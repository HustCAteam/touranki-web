import { useSyncExternalStore } from "react";

const samples = [
  "open", "deal", "turn", "grab", "shake", "die", "move", "land", "slide",
  "flip", "fan", "equip", "discard", "attack", "hit", "heavy", "guard",
] as const;

// Original plucked intervals: note length and spacing (ms), pitches (Hz).
const tones = {
  confirm: [108, 0, 660],
  heal: [325, 90, 587, 880],
  skill: [185, 58, 440, 659, 988],
  reveal: [290, 48, 587, 740, 880],
  out: [350, 126, 294, 220],
  pass: [94, 44, 494, 370],
  error: [105, 78, 330, 294],
  reconnect: [155, 66, 440, 587],
  end: [515, 152, 440, 659, 587],
} as const;
export type Cue = typeof samples[number] | keyof typeof tones;

const key = "touranki.audio.v1";
let volume = 0.75;
let muted = false;
try {
  const saved = JSON.parse(localStorage.getItem(key) ?? "null");
  if (Number.isFinite(saved?.volume)) volume = Math.max(0, Math.min(1, saved.volume));
  if (typeof saved?.muted === "boolean") muted = saved.muted;
} catch {
  // Storage may be unavailable or contain an incomplete preference.
}

const subscribers = new Set<() => void>();
function subscribe(listener: () => void) {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}

function updatePreferences() {
  if (muted || volume === 0) stopSounds();
  if (engine) {
    engine.master.gain.value = muted ? 0 : volume * 0.5;
    preload(engine);
  }
  try {
    localStorage.setItem(key, JSON.stringify({ volume, muted }));
  } catch {
    // Keep the current tab's settings even without persistent storage.
  }
  for (const listener of subscribers) listener();
}

function setVolume(value: number) {
  if (!Number.isFinite(value)) return;
  const next = Math.max(0, Math.min(1, value));
  if (volume === next) return;
  volume = next;
  updatePreferences();
}

function setMuted(value: boolean) {
  if (muted === value) return;
  muted = value;
  updatePreferences();
}

export function useVolume(): [number, (volume: number) => void] {
  return [useSyncExternalStore(subscribe, () => volume), setVolume];
}

export function useMuted(): [boolean, (mute: boolean) => void] {
  return [useSyncExternalStore(subscribe, () => muted), setMuted];
}

interface Engine {
  context: AudioContext;
  master: GainNode;
  buffers: Map<Cue, AudioBuffer>;
  loading?: AbortController;
}

let engine: Engine | undefined;
const voices = new Map<AudioBufferSourceNode, number>();
const priority: Partial<Record<Cue, number>> = {
  grab: 1, shake: 1, guard: 1, die: 2, hit: 2, heavy: 2, end: 2,
};

function preload(audio: Engine) {
  if (muted || !volume || audio.loading) return;
  audio.loading = new AbortController();
  const { signal } = audio.loading;
  // Missing files and unsupported decoders silence only the affected cue.
  // A completed fetch only fills the cache; it never replays a missed beat.
  void Promise.allSettled(samples.map(async cue => {
    const response = await fetch(`/audio/${cue}.wav`, { signal, mode: "same-origin", credentials: "omit" });
    if (!response.ok) return;
    const buffer = await audio.context.decodeAudioData(await response.arrayBuffer());
    if (!signal.aborted) audio.buffers.set(cue, buffer);
  }));
}

function pluck(audio: Engine, cue: keyof typeof tones): AudioBuffer {
  const [duration, spacing, ...notes] = tones[cue];
  const length = duration * 24;
  const buffer = audio.context.createBuffer(1, length + spacing * 24 * (notes.length - 1), 24000);
  const pcm = buffer.getChannelData(0);
  const decay = Math.exp(-5 / length);
  for (const [index, hz] of notes.entries()) {
    const start = index * spacing * 24;
    const step = 2 * Math.PI * hz / 24000;
    let amplitude = 0.105;
    for (let i = 0; i < length; i++) {
      const edge = Math.min(1, i / 96, (length - i) / 96);
      pcm[start + i] = pcm[start + i]! + Math.sin(i * step) * amplitude * edge;
      amplitude *= decay;
    }
  }
  audio.buffers.set(cue, buffer);
  return buffer;
}

function stop(source: AudioBufferSourceNode) {
  voices.delete(source);
  source.onended = null;
  source.stop();
  source.disconnect();
}

export function stopSounds(): void {
  for (const source of voices.keys()) stop(source);
}

export function play(cue: Cue, delayMs = 0): void {
  if (!engine || muted || !volume || document.hidden || engine.context.state !== "running") return;
  const audio = engine;
  let buffer = audio.buffers.get(cue);
  if (!buffer && cue in tones) buffer = pluck(audio, cue as keyof typeof tones);
  if (!buffer) return;

  const rank = priority[cue] ?? 0;
  if (voices.size >= 6) {
    // In insertion order, evict the oldest of the lowest-priority voices.
    let victim: AudioBufferSourceNode | undefined;
    let lowest = rank;
    for (const [source, value] of voices) {
      if (value < lowest || (!victim && value === lowest)) {
        victim = source;
        lowest = value;
      }
    }
    if (!victim) return;
    stop(victim);
  }

  const source = audio.context.createBufferSource();
  source.buffer = buffer;
  source.connect(audio.master);
  source.onended = () => {
    voices.delete(source);
    source.disconnect();
  };
  source.start(audio.context.currentTime + Math.max(0, delayMs) / 1000);
  voices.set(source, rank);
}

function unlock(event: Event) {
  if (!event.isTrusted || document.hidden || !window.AudioContext) return;
  if (!engine) {
    let context: AudioContext;
    try {
      context = new AudioContext({ latencyHint: "interactive" });
    } catch {
      // A denied audio device must not block this gesture's game action.
      return;
    }
    const master = context.createGain();
    // Six voices, each limited to 0.32 peak, stay below full scale together.
    master.gain.value = muted ? 0 : volume * 0.5;
    master.connect(context.destination);
    context.onstatechange = () => {
      if (context.state !== "running") stopSounds();
    };
    engine = { context, master, buffers: new Map() };
    preload(engine);
  }
  const { context } = engine;
  if (context.state !== "running") {
    // Retry only on a later trusted gesture, never enqueue gameplay sounds.
    void context.resume().catch(() => {});
  }
}

function visibilityChanged() {
  if (document.hidden) stopSounds();
}

let users = 0;
export function enableAudio(): () => void {
  const events = ["pointerdown", "touchend", "keydown", "click"];
  if (++users === 1) {
    for (const event of events) document.addEventListener(event, unlock, { capture: true, passive: true });
    document.addEventListener("visibilitychange", visibilityChanged);
    window.addEventListener("pagehide", stopSounds);
  }
  return () => {
    if (--users) return;
    for (const event of events) document.removeEventListener(event, unlock, true);
    document.removeEventListener("visibilitychange", visibilityChanged);
    window.removeEventListener("pagehide", stopSounds);
    stopSounds();
    if (engine) {
      engine.loading?.abort();
      engine.context.onstatechange = null;
      void engine.context.close();
      engine = undefined;
    }
  };
}
