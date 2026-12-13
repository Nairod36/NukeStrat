/** Synthèse locale. Aucun son ne participe au déroulement de la simulation. */
type Cue = 'click' | 'fail' | 'build' | 'complete' | 'trade' | 'sail' | 'launch' | 'launchH' | 'arc' | 'impactH' | 'alert'
  | 'response' | 'intercept' | 'impact' | 'win' | 'loss' | 'march' | 'arrival';
export const levels = { master: 56, effects: 80, alerts: 85, interface: 55, music: 24 };
export type Channel = keyof typeof levels;
const key = 'nukestrat.audio.v1';

function preferences() {
  const values = { ...levels, muted: false };
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    for (const k of Object.keys(levels) as Channel[]) {
      if (Number.isFinite(saved[k])) values[k] = Math.max(0, Math.min(100, saved[k]));
    }
    values.muted = saved.muted === true;
  } catch { /* Stockage privé ou ancien format. */ }
  return values;
}

function mixer(c: AudioContext) {
  const limit = c.createDynamicsCompressor();
  limit.threshold.value = -12;
  limit.connect(c.destination);
  const master = c.createGain();
  master.connect(limit);
  const bus = () => { const node = c.createGain(); node.connect(master); return node; };
  const noise = c.createBuffer(1, 2 * c.sampleRate, c.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return { c, master, effects: bus(), alerts: bus(), interface: bus(), music: bus(), noise };
}

class Sound {
  settings = preferences();
  private mix?: ReturnType<typeof mixer>;
  private last = new Map<Cue, number>();
  private listeners = new Set<() => void>();
  private nextBeat = 0;
  private bar = 0;
  private tension = false;
  private paused = false;
  private watchingTrailer = false;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  change(patch: Partial<typeof this.settings>) {
    this.settings = { ...this.settings, ...patch };
    try { localStorage.setItem(key, JSON.stringify(this.settings)); } catch { /* Facultatif. */ }
    this.unlock();
    this.sync();
    for (const fn of this.listeners) fn();
  }

  private sync() {
    const m = this.mix;
    if (!m) return;
    for (const k of Object.keys(levels) as Channel[]) {
      const silent = (k === 'master' && (this.settings.muted || document.hidden))
        || (k === 'music' && this.watchingTrailer);
      const volume = this.settings[k] / 100 * (k === 'music' && this.paused ? 0.18 : 1);
      m[k].gain.setTargetAtTime(silent ? 0 : volume, m.c.currentTime, 0.025);
    }
  }

  setTrailerActive(active: boolean) {
    this.watchingTrailer = active;
    this.sync();
  }

  scene(paused: boolean, tension: boolean) {
    this.tension = tension;
    if (paused !== this.paused) { this.paused = paused; this.sync(); }
  }

  private unlock = () => {
    if (this.settings.muted || !window.AudioContext) return;
    if (!this.mix) {
      try { this.mix = mixer(new AudioContext()); } catch { return; }
      this.sync();
    }
    if (this.mix.c.state === 'suspended') void this.mix.c.resume().catch(() => {});
  };

  mount() {
    const click = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest('button')) this.play('click');
    };
    const keydown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLInputElement && e.target.type !== 'range')) return;
      if (e.code === 'KeyV') this.change({ muted: !this.settings.muted });
      else this.unlock();
    };
    const visible = () => {
      this.sync();
      if (document.hidden) void this.mix?.c.suspend().catch(() => {});
      else if (this.mix) this.unlock();
    };
    const events = new AbortController();
    const opts = { signal: events.signal, capture: true };
    window.addEventListener('pointerdown', this.unlock, opts);
    window.addEventListener('keydown', keydown, opts);
    window.addEventListener('click', click, opts);
    document.addEventListener('visibilitychange', visible, opts);
    const timer = window.setInterval(() => this.score(), 250);
    return () => {
      events.abort();
      clearInterval(timer);
      void this.mix?.c.close().catch(() => {});
      this.last.clear();
      this.mix = undefined;
    };
  }

  private tone(bus: GainNode, f: number, end: number, length: number, volume: number, delay = 0, wave: OscillatorType | 'noise' = 'sine') {
    const { c, noise } = this.mix!;
    const start = c.currentTime + delay;
    const gain = c.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + Math.min(length * 0.15, 0.12));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    gain.connect(bus);
    let source: AudioScheduledSourceNode;
    let pitch: AudioParam;
    if (wave === 'noise') {
      const sample = c.createBufferSource();
      sample.buffer = noise;
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      sample.connect(filter).connect(gain);
      pitch = filter.frequency;
      source = sample;
    } else {
      const osc = c.createOscillator();
      osc.type = wave;
      osc.connect(gain);
      pitch = osc.frequency;
      source = osc;
    }
    pitch.setValueAtTime(f, start);
    pitch.exponentialRampToValueAtTime(end, start + length);
    source.start(start);
    source.stop(start + length + 0.01);
  }

  // Harmonie lente, une pulsation supplémentaire à l’approche d’un danger.
  private score() {
    const m = this.mix;
    if (!m || this.settings.muted || !this.settings.music || document.hidden || m.c.state !== 'running') return;
    if (m.c.currentTime < this.nextBeat) return;
    const note = [110, 82.41, 98, 73.42, 110, 130.81, 98, 82.41][this.bar++ % 8];
    this.nextBeat = m.c.currentTime + 3.5;
    this.tone(m.music, note, note * 1.002, 5, 0.16);
    this.tone(m.music, note * 1.5, note * 1.5, 4, 0.09, 0.12, 'triangle');
    this.tone(m.music, note * (this.bar % 3 ? 3 : 4), note * 3, 2.4, 0.06, 1.3);
    if (this.tension && !this.paused) for (let i = 0; i < 6; i++)
      this.tone(m.music, 105, 47, 0.33, 0.22, i * 0.56);
  }

  play(cue: Cue) {
    const m = this.mix;
    if (!m || this.settings.muted || document.hidden || m.c.state === 'closed') return;
    const now = m.c.currentTime;
    if (now - (this.last.get(cue) ?? -Infinity) < (cue === 'click' ? 0.04 : cue === 'alert' ? 1.65 : 0.18)) return;
    this.last.set(cue, now);
    const fx = m.effects;
    const notes = (seq: number[], time = 0.09) => seq.forEach((f, i) =>
      this.tone(fx, f, f, 0.52, 0.135, time * i, 'triangle'));
    switch (cue) {
      case 'click': this.tone(m.interface, 740, 410, 0.09, 0.14); break;
      case 'fail': this.tone(m.interface, 245, 100, 0.24, 0.22, 0, 'triangle'); break;
      case 'trade': notes([880, 1175]); break;
      case 'complete': notes([392, 587, 784]); break;
      case 'build': this.tone(fx, 240, 66, 0.25, 0.3); notes([330, 494]); break;
      case 'march': this.tone(fx, 156, 58, 0.3, 0.33); break;
      case 'sail': this.tone(fx, 3800, 170, 1.3, 0.18, 0, 'noise'); notes([196, 293.66], 0.18); break;
      case 'arrival': notes([293.66, 440, 587]); break;
      case 'launch': this.tone(fx, 380, 4100, 1.24, 0.38, 0, 'noise'); this.tone(fx, 74, 378, 1.1, 0.3); break;
      case 'arc': this.tone(m.interface, 540, 940, 0.16, 0.16, 0, 'triangle'); break;
      case 'launchH':
        this.tone(fx, 93, 39, 0.66, 0.55);
        this.tone(fx, 100, 520, 1.35, 0.22, 0.07, 'triangle');
        this.tone(fx, 520, 3600, 1.6, 0.48, 0.09, 'noise');
        break;
      case 'alert':
        // Un motif montant puis descendant par salve, sur son propre canal.
        for (const t of [0, 0.78]) {
          this.tone(m.alerts, 405, 846, 0.58, 0.32, t, 'triangle');
          this.tone(m.alerts, 835, 394, 0.46, 0.23, t + 0.37, 'triangle');
          this.tone(m.alerts, 207, 412, 0.52, 0.17, t);
        }
        break;
      case 'impactH':
        this.tone(fx, 3700, 180, 0.46, 0.38, 0, 'noise');
        this.tone(fx, 124, 32, 2.45, 0.62, 0.06);
        this.tone(fx, 1800, 96, 1.95, 0.62, 0.11, 'noise');
        this.tone(fx, 95, 37, 1.65, 0.42, 0.62, 'triangle');
        this.tone(fx, 820, 40, 1.92, 0.48, 0.84, 'noise');
        break;
      case 'response': this.tone(fx, 350, 1400, 0.46, 0.15, 0, 'triangle'); break;
      case 'intercept': this.tone(fx, 5100, 220, 0.56, 0.37, 0, 'noise'); notes([987, 659]); break;
      case 'impact': this.tone(fx, 153, 32, 1.65, 0.52); this.tone(fx, 2700, 70, 1.95, 0.58, 0, 'noise'); break;
      case 'win': notes([294, 370, 440, 587, 740, 880], 0.15); break;
      case 'loss': notes([330, 294, 247, 165, 110], 0.26); break;
    }
  }
}

export const sound = new Sound();
