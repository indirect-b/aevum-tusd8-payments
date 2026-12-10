/**
 * The site's sound — two phases, procedural Web Audio only. No audio files,
 * no downloads. One AudioContext, built once. Sound is ON by default (with a
 * visible mute toggle); browsers block audio before a user gesture, so we
 * attempt to start on load and, if blocked, start on the first interaction
 * — never a blocking "click to enter" gate.
 *
 * Phase 1 — LOADING: ocean waves. Filtered white noise through a low-pass
 * filter, swelled by a slow 0.1 Hz LFO driving both the gain and the filter
 * frequency (the wave rolls in bright and loud, recedes dark and quiet —
 * that is what makes it a wave, not a hum). A faint high "spray" band rides
 * the same swell. Wave volume ramps with the loader's real progress.
 *
 * Phase 2 — INSIDE: an instrumental (no vocals) ambient bed on the same 8s
 * breath cycle as the visuals. Four layers: a deep low drone (55 Hz under
 * the 110 Hz root); the swell (root + fifth + soft octave shimmer, through
 * a low-pass filter that opens and closes with the breath); a slow, sparse
 * melodic motif (one note every 5–8s from a 5-note A-minor pentatonic line,
 * soft fundamental + quiet octave harmonic); "air" (filtered noise in two
 * bands, the low one slowly wandering via a 0.03 Hz LFO). When loading
 * finishes, crossfadeToBed() fades the waves out and the bed in over ~2s,
 * then stops the wave nodes.
 *
 * Alive responses, not a static loop: bloom() (soft major chord, Permit
 * reveals), chime() (vault balance updates), confirm() (transaction
 * succeeds), dull() (transaction fails), setBreath() (bed swells with
 * the breath).
 *
 * Performance: the graph is a fixed set of oscillators/noise sources built
 * once — no per-frame work. setBreath is throttled to 90ms, setLoadProgress
 * to 100ms, and both no-op when sound is off. The motif runs on one
 * setTimeout (one note every 5–8s), never a rAF loop, so nothing fights the
 * scroll handler. When sound is off the AudioContext is suspended, so
 * nothing runs at all.
 */

type Bed = {
  master: GainNode;
  bedGain: GainNode;
  breathGain: GainNode;
  bedBus: GainNode;
  motifGain: GainNode;
  filter: BiquadFilterNode;
  waveBus: GainNode;
  waveNoise: AudioBufferSourceNode;
  waveSpray: AudioBufferSourceNode;
  waveLfo: OscillatorNode;
  oscs: OscillatorNode[];
  noise: AudioBufferSourceNode;
};

let ctx: AudioContext | null = null;
let bed: Bed | null = null;
let enabled = false;
let booted = false;
let loadProgress = 0;
let lastBreathApply = 0;
let lastProgressApply = 0;
let wavesStopped = false;
let gestureArmed = false;

// Motif: a slow, sparse A-minor pentatonic line (Hz).
const MOTIF: number[] = [440, 523.25, 659.25, 587.33, 392];
let motifIndex = 0;
let motifTimer: ReturnType<typeof setTimeout> | null = null;

const MASTER_BASE = 0.05;

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function ensureContext(): AudioContext {
  if (!ctx) {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) throw new Error('Web Audio is not supported in this browser.');
    ctx = new AC();
  }
  return ctx;
}

function noiseBuffer(c: AudioContext): AudioBuffer {
  const len = c.sampleRate * 2;
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function buildBed(c: AudioContext): Bed {
  const master = c.createGain();
  master.gain.value = 0;
  master.connect(c.destination);

  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 700;
  filter.Q.value = 0.4;

  const bedGain = c.createGain();
  bedGain.gain.value = 0.9;
  bedGain.connect(filter);

  // Breath swell and crossfade bus are separate gains: the breath modulates
  // the swell, the bus gates the whole bed for the loading → inside transition.
  const breathGain = c.createGain();
  breathGain.gain.value = 1;
  filter.connect(breathGain);
  const bedBus = c.createGain();
  bedBus.gain.value = 0;
  breathGain.connect(bedBus);
  bedBus.connect(master);

  // The motif's own bus: notes ride the same breath as the bed, so the melody swells with the vault.
  const motifGain = c.createGain();
  motifGain.gain.value = 0.9;
  motifGain.connect(bedGain);

  const tones: Array<[number, number, number]> = [
    [55, 0.35, 0],
    [110, 0.5, 0],
    [164.81, 0.3, 4],
    [220, 0.14, -3],
  ];
  const oscs = tones.map(([freq, gain, detune]) => {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq;
    o.detune.value = detune;
    const g = c.createGain();
    g.gain.value = gain;
    o.connect(g);
    g.connect(bedGain);
    o.start();
    return o;
  });

  // "Air": very quiet filtered noise, looped. Two bands — the low one slowly
  // wanders (0.03 Hz LFO, ±250 Hz), the high one is a faint shimmer.
  const noise = c.createBufferSource();
  noise.buffer = noiseBuffer(c);
  noise.loop = true;
  const noiseFilter = c.createBiquadFilter();
  noiseFilter.type = 'bandpass';
  noiseFilter.frequency.value = 800;
  noiseFilter.Q.value = 0.5;
  const noiseGain = c.createGain();
  noiseGain.gain.value = 0.035;
  noise.connect(noiseFilter);
  noiseFilter.connect(noiseGain);
  noiseGain.connect(bedGain);
  noise.start();

  const airLfo = c.createOscillator();
  airLfo.type = 'sine';
  airLfo.frequency.value = 0.03;
  const airLfoDepth = c.createGain();
  airLfoDepth.gain.value = 250;
  airLfo.connect(airLfoDepth);
  airLfoDepth.connect(noiseFilter.frequency);
  airLfo.start();
  oscs.push(airLfo);

  const shimmer = c.createBufferSource();
  shimmer.buffer = noiseBuffer(c);
  shimmer.loop = true;
  const shimmerFilter = c.createBiquadFilter();
  shimmerFilter.type = 'bandpass';
  shimmerFilter.frequency.value = 2600;
  shimmerFilter.Q.value = 0.8;
  const shimmerGain = c.createGain();
  shimmerGain.gain.value = 0.012;
  shimmer.connect(shimmerFilter);
  shimmerFilter.connect(shimmerGain);
  shimmerGain.connect(bedGain);
  shimmer.start();

  // White noise → low-pass → swell gain → wave bus → master. One slow LFO
  // (0.1 Hz) drives both the swell gain and the filter frequency — that
  // paired movement is what makes it a wave.
  const waveBus = c.createGain();
  waveBus.gain.value = 0;
  waveBus.connect(master);

  const waveFilter = c.createBiquadFilter();
  waveFilter.type = 'lowpass';
  waveFilter.frequency.value = 500;
  waveFilter.Q.value = 0.5;

  const swellGain = c.createGain();
  swellGain.gain.value = 0.5;
  waveFilter.connect(swellGain);
  swellGain.connect(waveBus);

  const waveNoise = c.createBufferSource();
  waveNoise.buffer = noiseBuffer(c);
  waveNoise.loop = true;
  waveNoise.connect(waveFilter);
  waveNoise.start();

  // Spray: a faint high band riding the same swell — the bright edge of the wave as it crashes.
  const sprayFilter = c.createBiquadFilter();
  sprayFilter.type = 'bandpass';
  sprayFilter.frequency.value = 2800;
  sprayFilter.Q.value = 0.7;
  const sprayGain = c.createGain();
  sprayGain.gain.value = 0.008;
  const waveSpray = c.createBufferSource();
  waveSpray.buffer = noiseBuffer(c);
  waveSpray.loop = true;
  waveSpray.connect(sprayFilter);
  sprayFilter.connect(sprayGain);
  sprayGain.connect(swellGain);
  waveSpray.start();

  const waveLfo = c.createOscillator();
  waveLfo.type = 'sine';
  waveLfo.frequency.value = 0.1;
  const lfoGainDepth = c.createGain();
  lfoGainDepth.gain.value = 0.4;
  waveLfo.connect(lfoGainDepth);
  lfoGainDepth.connect(swellGain.gain);
  const lfoFilterDepth = c.createGain();
  lfoFilterDepth.gain.value = 300;
  waveLfo.connect(lfoFilterDepth);
  lfoFilterDepth.connect(waveFilter.frequency);
  waveLfo.start();

  return {
    master, bedGain, breathGain, bedBus, motifGain, filter,
    waveBus, waveNoise, waveSpray, waveLfo, oscs, noise,
  };
}

export function isEnabled(): boolean {
  return enabled;
}

/**
 * Debug state for QA (headless cannot hear audio): context state, bus gains
 * and loader progress. App attaches it to window in dev AND production —
 * the production build is what the user runs, so the audio path must be
 * verifiable there too.
 */
export function getAudioDebug(): {
  state: string | null;
  enabled: boolean;
  booted: boolean;
  loadProgress: number;
  masterGain: number | null;
  waveGain: number | null;
  bedGain: number | null;
  gestureArmed: boolean;
  visibilityArmed: boolean;
} {
  return {
    state: ctx ? ctx.state : null,
    enabled,
    booted,
    loadProgress,
    masterGain: bed ? bed.master.gain.value : null,
    waveGain: bed ? bed.waveBus.gain.value : null,
    bedGain: bed ? bed.bedBus.gain.value : null,
    gestureArmed,
    visibilityArmed,
  };
}

function applyPhaseGains(): void {
  if (!ctx || !bed) return;
  const t = ctx.currentTime;
  if (booted) {
    bed.waveBus.gain.setTargetAtTime(0, t, 0.8);
    bed.bedBus.gain.setTargetAtTime(1, t, 0.8);
  } else {
    bed.waveBus.gain.setTargetAtTime(loadProgress / 100, t, 0.15);
    bed.bedBus.gain.setTargetAtTime(0, t, 0.15);
  }
}

/**
 * Retry starting on a user gesture (autoplay policy). Listeners stay armed
 * until the context is actually running — the first gesture's resume can
 * still fail, and a one-shot listener would lose the retry. `wheel` is
 * included: scrolling is a first interaction too.
 */
function onGesture(): void {
  void tryStart();
}

function armGestureRetry(): void {
  if (gestureArmed) return;
  gestureArmed = true;
  window.addEventListener('pointerdown', onGesture);
  window.addEventListener('keydown', onGesture);
  window.addEventListener('touchstart', onGesture);
  window.addEventListener('wheel', onGesture, { passive: true });
}

function disarmGestureRetry(): void {
  if (!gestureArmed) return;
  gestureArmed = false;
  window.removeEventListener('pointerdown', onGesture);
  window.removeEventListener('keydown', onGesture);
  window.removeEventListener('touchstart', onGesture);
  window.removeEventListener('wheel', onGesture);
}

/** Re-attempt the start when the tab becomes visible / focused again — the browser may grant audio then. Same trigger set as the gesture retry: once running, off. */
let visibilityArmed = false;
function onVisibility(): void {
  if (document.visibilityState === 'visible') void tryStart();
}
function onFocus(): void {
  void tryStart();
}
function armVisibilityRetry(): void {
  if (visibilityArmed) return;
  visibilityArmed = true;
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('focus', onFocus);
}
function disarmVisibilityRetry(): void {
  if (!visibilityArmed) return;
  visibilityArmed = false;
  document.removeEventListener('visibilitychange', onVisibility);
  window.removeEventListener('focus', onFocus);
}

/**
 * The single "start" path: attempt to resume the context and, if it is
 * running, apply the gains and start the motif. Called on load, on the
 * first gesture, and when the tab becomes visible/focused. Gains are set
 * here AND in enable() (before any await), so they are in place even while
 * the context is still suspended — they are just numbers and take effect
 * the moment the context runs.
 *
 * RACE (the mute-button bug): a pointerdown fires BEFORE the click on the
 * mute button, so tryStart() can be awaiting resume() when the user mutes.
 * If it then set the gains, it would undo the mute. So `enabled` is
 * re-checked AFTER the await: muted while resume() was pending means abort
 * and set nothing.
 */
async function tryStart(): Promise<void> {
  if (!ctx || !bed || !enabled) return;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      /* autoplay blocked — the gesture/visibility retry handles it */
    }
  }
  // Re-check: a stale start must never undo a mute made while resume() was pending.
  if (!enabled || ctx.state !== 'running') return;
  disarmGestureRetry();
  disarmVisibilityRetry();
  const now = ctx.currentTime;
  bed.master.gain.cancelScheduledValues(now);
  bed.master.gain.setTargetAtTime(MASTER_BASE, now, 0.6);
  applyPhaseGains();
  scheduleMotif();
}

/** One motif note: a soft fundamental + a quiet octave harmonic. */
function playMotifNote(freq: number): void {
  if (!enabled || !booted || !ctx || !bed || ctx.state !== 'running') return;
  const c = ctx;
  const t0 = c.currentTime;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(0.35, t0 + 0.8);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.8 + 4);
  g.connect(bed.motifGain);
  const o = c.createOscillator();
  o.type = 'sine';
  o.frequency.value = freq;
  o.connect(g);
  o.start(t0);
  o.stop(t0 + 0.8 + 4 + 0.1);
  const g2 = c.createGain();
  g2.gain.setValueAtTime(0, t0);
  g2.gain.linearRampToValueAtTime(0.12, t0 + 0.8);
  g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.8 + 3.5);
  g2.connect(bed.motifGain);
  const o2 = c.createOscillator();
  o2.type = 'sine';
  o2.frequency.value = freq * 2;
  o2.connect(g2);
  o2.start(t0);
  o2.stop(t0 + 0.8 + 3.5 + 0.1);
}

/** Schedule the next motif note (one every 5–8s, sparse by design). */
function scheduleMotif(): void {
  if (!enabled || !booted) return;
  if (motifTimer !== null) return; // already scheduled — never double up
  motifTimer = setTimeout(() => {
    motifTimer = null;
    if (!enabled || !booted) return;
    // Never schedule notes while suspended (autoplay blocked) — they would all burst out at once on resume.
    if (ctx && ctx.state === 'running') {
      playMotifNote(MOTIF[motifIndex % MOTIF.length]);
      motifIndex += 1;
    }
    scheduleMotif();
  }, 5000 + Math.random() * 3000);
}

function stopMotif(): void {
  if (motifTimer !== null) {
    clearTimeout(motifTimer);
    motifTimer = null;
  }
}

/**
 * Turn the sound on. Called on load (sound is ON by default) and from the
 * mute toggle. The sound must start WHEN THE SITE OPENS, so this attempts
 * to start on load, not on the first click: the context is created and
 * resumed immediately (the browser's Media Engagement Index may allow it —
 * do not assume it is blocked), and the gains are set NOW so the moment the
 * context runs, the sound is audible. If the browser blocks autoplay, the
 * gesture + visibility retries start it the instant the user interacts or
 * the tab is focused again.
 *
 * Order matters — the old code awaited resume() FIRST and only then armed
 * the gesture retry and set the gains. If resume() hung (autoplay blocked),
 * the listeners were never armed, no click could start the sound, and the
 * master gain stayed 0, so even a later resume was silent. Only the mute
 * toggle ever started it. That is the bug the user found: "mute once, play
 * again, then the sound starts".
 */
export async function enable(): Promise<void> {
  const c = ensureContext();
  if (!bed) bed = buildBed(c);
  enabled = true;
  // 1. Set the gains NOW, regardless of state — they take effect the moment
  //    the context runs. Never leave the master gain at 0 while enabled.
  const now = c.currentTime;
  bed.master.gain.cancelScheduledValues(now);
  bed.master.gain.setTargetAtTime(MASTER_BASE, now, 0.6);
  applyPhaseGains();
  // 2. Arm the fallbacks FIRST, before any await — so a hanging resume()
  //    can never leave the audio with no way to start.
  if (c.state !== 'running') {
    armGestureRetry();
    armVisibilityRetry();
  }
  await tryStart();
}

/** Turn the sound off (the mute toggle): fade out and suspend. */
export async function disable(): Promise<void> {
  enabled = false;
  stopMotif();
  // An explicit mute must never be undone by a later gesture or by the tab
  // becoming visible — the retry listeners come off (the toggle click itself re-enables).
  disarmGestureRetry();
  disarmVisibilityRetry();
  if (!ctx || !bed) return;
  const now = ctx.currentTime;
  bed.master.gain.cancelScheduledValues(now);
  bed.master.gain.setTargetAtTime(0, now, 0.25);
  await new Promise((r) => setTimeout(r, 450));
  if (!enabled && ctx.state === 'running') await ctx.suspend();
}

/** Feed the loader's progress (0–100) into the waves: 0% = quiet, 100% = full. Throttled — the Loader ticks every frame. */
export function setLoadProgress(p: number): void {
  loadProgress = Math.max(0, Math.min(100, p));
  if (!enabled || booted || !ctx || !bed) return;
  const now = performance.now();
  if (now - lastProgressApply < 100) return;
  lastProgressApply = now;
  bed.waveBus.gain.setTargetAtTime(loadProgress / 100, ctx.currentTime, 0.15);
}

/**
 * Loading finished: crossfade waves → ambient bed over ~2s, then stop the
 * wave nodes (never needed again). If audio never started (autoplay
 * blocked), just record the phase — enable() on the first gesture will
 * start the bed directly.
 */
export function crossfadeToBed(): void {
  booted = true;
  stopMotif();
  if (!enabled || !ctx || !bed) return;
  applyPhaseGains();
  scheduleMotif();
  if (wavesStopped) return;
  wavesStopped = true;
  window.setTimeout(() => {
    try {
      bed?.waveNoise.stop();
      bed?.waveSpray.stop();
      bed?.waveLfo.stop();
    } catch {
      /* already stopped — ignore */
    }
  }, 2500);
}

/** Feed the breath into the bed. Called by the driver every frame; throttled internally. Under reduced motion the velocity term is ignored and the bed holds steady. */
export function setBreath(breath: number, velocity: number): void {
  if (!enabled || !ctx || !bed) return;
  const now = performance.now();
  if (now - lastBreathApply < 90) return;
  lastBreathApply = now;
  const calm = reducedMotion();
  const vel = calm ? 0 : Math.min(velocity, 1);
  const t = ctx.currentTime;
  const gain = 0.55 + breath * 0.9;
  bed.breathGain.gain.setTargetAtTime(gain * (1 + vel * 0.25), t, 0.4);
  bed.filter.frequency.setTargetAtTime(420 + breath * 640, t, 0.4);
}

/** One soft tone with an attack/decay envelope. */
function tone(
  freq: number,
  peak: number,
  attack: number,
  decay: number,
  delay = 0,
): void {
  if (!enabled || !ctx) return;
  const c = ctx;
  const t0 = c.currentTime + delay;
  const o = c.createOscillator();
  o.type = 'sine';
  o.frequency.value = freq;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(peak, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  o.connect(g);
  g.connect(c.destination);
  o.start(t0);
  o.stop(t0 + attack + decay + 0.1);
}

/** A soft major chord blooming — the Permit revealing. */
export function bloom(): void {
  // A major, warm voicing: A3, C#4, E4.
  tone(220, 0.05, 1.5, 3);
  tone(277.18, 0.04, 1.5, 3, 0.08);
  tone(329.63, 0.035, 1.5, 3, 0.16);
}

/** A single soft note — the vault balance updating. */
export function chime(): void {
  tone(660, 0.045, 0.01, 0.8);
}

/** A warm two-note confirmation — a transaction succeeding. */
export function confirm(): void {
  tone(523.25, 0.05, 0.02, 0.55);
  tone(659.25, 0.05, 0.02, 0.7, 0.22);
}

/** One low, soft, dull tone — a transaction failing. Not alarming. */
export function dull(): void {
  tone(110, 0.055, 0.02, 0.6);
}
