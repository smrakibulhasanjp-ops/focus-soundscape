/**
 * Focus Soundscape — Procedural Web Audio DSP Engine
 * 0 KB audio files. 100% real-time Web Audio API synthesis.
 *
 * Signal Chain:
 *   [8 Stereo Procedural Channels]
 *        │
 *        ▼
 *   [Channel Gain (perceptual curve + setTargetAtTime smoothing)]
 *        │
 *        ▼
 *   [Mix Bus] ──► [Warm Master Limiter (DynamicsCompressor)]
 *                      │
 *                      ▼
 *                 [Master Gain] ──► [Sleep Fade Gain] ──► [AnalyserNode] ──► [Destination]
 *
 *   [Tibetan Singing Bowl Chime] ────────────────────────► [AnalyserNode] ──► [Destination]
 */

(function (global) {
  'use strict';

  const CHANNELS = [
    {
      id: 'brown',
      code: 'CH01',
      short: 'BRN',
      name: 'Brown Noise',
      tag: '1/f² · 420Hz LPF',
      desc: 'Integrated random walk through a warm lowpass filter',
      maxGain: 0.55,
      defaultLevel: 0.55,
    },
    {
      id: 'pink',
      code: 'CH02',
      short: 'PNK',
      name: 'Pink Noise',
      tag: 'Kellet 7-Stage',
      desc: 'Equal energy per octave with gentle high-shelf warmth',
      maxGain: 0.34,
      defaultLevel: 0,
    },
    {
      id: 'rain',
      code: 'CH03',
      short: 'RAN',
      name: 'Rain on Glass',
      tag: 'Wash + Droplets',
      desc: 'Bandpass rainfall bed layered with stochastic glass taps',
      maxGain: 0.48,
      defaultLevel: 0.32,
    },
    {
      id: 'ocean',
      code: 'CH04',
      short: 'OCN',
      name: 'Ocean Surf',
      tag: 'Dual-LFO Swell',
      desc: 'Pink/brown surf sculpted by incommensurate tidal LFOs',
      maxGain: 0.52,
      defaultLevel: 0,
    },
    {
      id: 'fire',
      code: 'CH05',
      short: 'FIR',
      name: 'Fireplace Crackle',
      tag: 'Hearth + Pops',
      desc: 'Low flickering ember rumble with sparse wood-snap bursts',
      maxGain: 0.52,
      defaultLevel: 0,
    },
    {
      id: 'wind',
      code: 'CH06',
      short: 'WND',
      name: 'Pine Wind',
      tag: 'Dual BPF Q4.2',
      desc: 'Parallel resonant bandpass filters drifting slowly in stereo',
      maxGain: 0.44,
      defaultLevel: 0.14,
    },
    {
      id: 'drone',
      code: 'CH07',
      short: 'DRN',
      name: 'Deep Space Drone',
      tag: 'D2·A2·D3 Pad',
      desc: 'Detuned open-fifth harmonic oscillators with breathing LPF',
      maxGain: 0.24,
      defaultLevel: 0,
    },
    {
      id: 'binaural',
      code: 'CH08',
      short: 'BIN',
      name: 'Binaural Focus',
      tag: '40Hz γ / 10Hz α',
      desc: 'Hard-panned L/R sine carriers for headphone entrainment',
      maxGain: 0.13,
      defaultLevel: 0.18,
      headphonesRecommended: true,
    },
  ];

  const RAMP_TC = 0.045; // 45ms exponential time constant — click-free smoothing

  /**
   * Apply equal-power crossfade at the seam of a procedural buffer so looping is inaudible.
   */
  function crossfadeBuffer(data, fadeSamples) {
    const len = data.length;
    const n = Math.min(fadeSamples, Math.floor(len / 4));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const fadeIn = Math.sin(t * Math.PI * 0.5);
      const fadeOut = Math.cos(t * Math.PI * 0.5);
      const tailIdx = len - n + i;
      data[i] = data[i] * fadeIn + data[tailIdx] * fadeOut;
    }
    // Trim tail by returning a clean view? Instead, smoothly blend end back toward start:
    // Actually we already blended tail into head; copy head fade region seamlessly into a new array of length (len - n).
    const trimmed = new Float32Array(len - n);
    trimmed.set(data.subarray(0, len - n));
    return trimmed;
  }

  /**
   * Perceptual fader curve (0..1 -> 0..maxGain)
   */
  function faderToGain(level, maxGain) {
    const clamped = Math.max(0, Math.min(1, Number(level) || 0));
    if (clamped <= 0.001) return 0;
    return Math.pow(clamped, 1.75) * maxGain;
  }

  class SoundscapeEngine {
    constructor() {
      this.ctx = null;
      this.isInitialized = false;
      this.isPlaying = false;
      this.isMuted = false;

      this.masterVolume = 0.78;
      this.sleepFadeFactor = 1.0;
      this.binauralHz = 40; // 40 (Gamma) or 10 (Alpha)
      this.binauralBaseHz = 200;

      this.levels = {};
      CHANNELS.forEach((ch) => {
        this.levels[ch.id] = ch.defaultLevel;
      });

      this.nodes = {};
      this.channelGains = {};
      this.schedulers = [];
      this.buffers = {};
    }

    /**
     * Lazy-initialize AudioContext and build the entire DSP graph on first user gesture.
     */
    init() {
      if (this.isInitialized) return;
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) {
        throw new Error('Web Audio API is not supported in this browser.');
      }

      this.ctx = new AudioCtx();
      const ctx = this.ctx;
      const now = ctx.currentTime;

      // Master signal path: mixBus -> compressor -> masterGain -> sleepFadeGain -> analyser -> destination
      this.mixBus = ctx.createGain();
      this.mixBus.gain.setValueAtTime(1.0, now);

      this.compressor = ctx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-10, now);
      this.compressor.knee.setValueAtTime(18, now);
      this.compressor.ratio.setValueAtTime(3.2, now);
      this.compressor.attack.setValueAtTime(0.015, now);
      this.compressor.release.setValueAtTime(0.22, now);

      this.masterGain = ctx.createGain();
      this.masterGain.gain.setValueAtTime(0, now);

      this.sleepFadeGain = ctx.createGain();
      this.sleepFadeGain.gain.setValueAtTime(this.sleepFadeFactor, now);

      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.82;

      this.mixBus.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.sleepFadeGain);
      this.sleepFadeGain.connect(this.analyser);
      this.analyser.connect(ctx.destination);

      // Pre-synthesize shared stereo noise buffers (10 seconds each, seamlessly crossfaded)
      this.buffers.brown = this._createBrownBuffer(10);
      this.buffers.pink = this._createPinkBuffer(10);
      this.buffers.crackle = this._createCrackleBuffer(8);

      // Build all 8 DSP channels
      this._buildBrownChannel();
      this._buildPinkChannel();
      this._buildRainChannel();
      this._buildOceanChannel();
      this._buildFireChannel();
      this._buildWindChannel();
      this._buildDroneChannel();
      this._buildBinauralChannel();

      // Apply initial levels
      CHANNELS.forEach((ch) => {
        this._applyChannelGain(ch.id, true);
      });

      this.isInitialized = true;
    }

    /**
     * Stereo Brown Noise Buffer: leaky integrator random walk.
     */
    _createBrownBuffer(seconds) {
      const sr = this.ctx.sampleRate;
      const fadeSamples = Math.floor(sr * 0.4);
      const rawLen = Math.floor(sr * seconds) + fadeSamples;
      const buf = this.ctx.createBuffer(2, Math.floor(sr * seconds), sr);

      for (let c = 0; c < 2; c++) {
        const raw = new Float32Array(rawLen);
        let lastOut = 0;
        let maxAbs = 0.0001;
        for (let i = 0; i < rawLen; i++) {
          const white = Math.random() * 2 - 1;
          lastOut = (lastOut + 0.02 * white) / 1.02;
          raw[i] = lastOut;
          const a = Math.abs(lastOut);
          if (a > maxAbs) maxAbs = a;
        }
        // Normalize gently to 0.72 peak
        const norm = 0.72 / maxAbs;
        for (let i = 0; i < rawLen; i++) raw[i] *= norm;
        buf.copyToChannel(crossfadeBuffer(raw, fadeSamples), c);
      }
      return buf;
    }

    /**
     * Stereo Pink Noise Buffer: Paul Kellet's accurate 7-stage IIR filter (-3 dB/octave).
     */
    _createPinkBuffer(seconds) {
      const sr = this.ctx.sampleRate;
      const fadeSamples = Math.floor(sr * 0.4);
      const rawLen = Math.floor(sr * seconds) + fadeSamples;
      const buf = this.ctx.createBuffer(2, Math.floor(sr * seconds), sr);

      for (let c = 0; c < 2; c++) {
        const raw = new Float32Array(rawLen);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        let maxAbs = 0.0001;
        for (let i = 0; i < rawLen; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          const out = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
          b6 = white * 0.115926;
          raw[i] = out;
          const a = Math.abs(out);
          if (a > maxAbs) maxAbs = a;
        }
        const norm = 0.68 / maxAbs;
        for (let i = 0; i < rawLen; i++) raw[i] *= norm;
        buf.copyToChannel(crossfadeBuffer(raw, fadeSamples), c);
      }
      return buf;
    }

    /**
     * Stereo Sparse Crackle Buffer: delicate fireplace micro-pops with rapid exponential decay.
     */
    _createCrackleBuffer(seconds) {
      const sr = this.ctx.sampleRate;
      const len = Math.floor(sr * seconds);
      const buf = this.ctx.createBuffer(2, len, sr);

      for (let c = 0; c < 2; c++) {
        const data = buf.getChannelData(c);
        // Place ~14–22 micro-crackles per second with varying amplitude & crisp decay
        const popCount = Math.floor(seconds * 16);
        for (let p = 0; p < popCount; p++) {
          const start = Math.floor(Math.random() * (len - 260));
          const amp = (0.15 + Math.pow(Math.random(), 2.4) * 0.85) * (Math.random() < 0.5 ? 1 : -1);
          const decayLen = 40 + Math.floor(Math.random() * 140);
          for (let i = 0; i < decayLen; i++) {
            const env = Math.exp(-i / (decayLen * 0.18));
            const noise = Math.random() * 2 - 1;
            data[start + i] += noise * amp * env * 0.45;
          }
        }
      }
      return buf;
    }

    _loopSource(buffer, playbackRate = 1.0) {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.playbackRate.value = playbackRate;
      src.start(0, Math.random() * Math.max(0.1, buffer.duration - 0.5));
      return src;
    }

    // 1. BROWN NOISE
    _buildBrownChannel() {
      const ctx = this.ctx;
      const src = this._loopSource(this.buffers.brown);
      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 420;
      lpf.Q.value = 0.5;

      const gain = ctx.createGain();
      gain.gain.value = 0;

      src.connect(lpf);
      lpf.connect(gain);
      gain.connect(this.mixBus);

      this.channelGains.brown = gain;
      this.nodes.brown = { src, lpf, gain };
    }

    // 2. PINK NOISE
    _buildPinkChannel() {
      const ctx = this.ctx;
      const src = this._loopSource(this.buffers.pink);
      const shelf = ctx.createBiquadFilter();
      shelf.type = 'highshelf';
      shelf.frequency.value = 3400;
      shelf.gain.value = -4.5;

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 9000;

      const gain = ctx.createGain();
      gain.gain.value = 0;

      src.connect(shelf);
      shelf.connect(lpf);
      lpf.connect(gain);
      gain.connect(this.mixBus);

      this.channelGains.pink = gain;
      this.nodes.pink = { src, shelf, lpf, gain };
    }

    // 3. RAIN ON GLASS (continuous rainfall wash + stochastic windowpane droplets)
    _buildRainChannel() {
      const ctx = this.ctx;
      const src = this._loopSource(this.buffers.pink, 1.05);

      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = 340;
      hpf.Q.value = 0.6;

      const bpf = ctx.createBiquadFilter();
      bpf.type = 'bandpass';
      bpf.frequency.value = 1280;
      bpf.Q.value = 0.55;

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 5400;

      const bedGain = ctx.createGain();
      bedGain.gain.value = 0.72;

      const channelGain = ctx.createGain();
      channelGain.gain.value = 0;

      src.connect(hpf);
      hpf.connect(bpf);
      bpf.connect(lpf);
      lpf.connect(bedGain);
      bedGain.connect(channelGain);
      channelGain.connect(this.mixBus);

      // Stochastic glass droplet generator
      const dropletLoop = () => {
        if (this.isPlaying && !this.isMuted && this.levels.rain > 0.02 && this.ctx.state === 'running') {
          this._spawnRainDroplet(channelGain);
        }
        const density = 0.35 + (this.levels.rain || 0) * 0.65;
        const nextMs = (55 + Math.random() * 195) / density;
        const id = setTimeout(dropletLoop, nextMs);
        this.schedulers[0] = id;
      };
      this.schedulers.push(setTimeout(dropletLoop, 180));

      this.channelGains.rain = channelGain;
      this.nodes.rain = { src, hpf, bpf, lpf, bedGain, gain: channelGain };
    }

    _spawnRainDroplet(destNode) {
      const ctx = this.ctx;
      const now = ctx.currentTime;

      // Tiny resonant sine-chirp + micro noise tap simulating a drop hitting glass
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;

      const baseFreq = 1650 + Math.random() * 2900;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq * 0.85, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.18, now + 0.014);

      const amp = 0.014 + Math.random() * 0.032;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(amp, now + 0.0025);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.018 + Math.random() * 0.016);

      if (panner) {
        panner.pan.value = (Math.random() * 2 - 1) * 0.72;
        osc.connect(env);
        env.connect(panner);
        panner.connect(destNode);
      } else {
        osc.connect(env);
        env.connect(destNode);
      }

      osc.start(now);
      osc.stop(now + 0.045);
    }

    // 4. OCEAN SURF (Dual incommensurate LFO swell modulating filter cutoff + VCA)
    _buildOceanChannel() {
      const ctx = this.ctx;
      const pinkSrc = this._loopSource(this.buffers.pink, 0.94);
      const brownSrc = this._loopSource(this.buffers.brown, 0.98);

      const mix = ctx.createGain();
      const pinkMix = ctx.createGain();
      pinkMix.gain.value = 0.58;
      const brownMix = ctx.createGain();
      brownMix.gain.value = 0.52;

      pinkSrc.connect(pinkMix);
      brownSrc.connect(brownMix);
      pinkMix.connect(mix);
      brownMix.connect(mix);

      const swellFilter = ctx.createBiquadFilter();
      swellFilter.type = 'lowpass';
      swellFilter.frequency.value = 640;
      swellFilter.Q.value = 0.85;

      const swellVca = ctx.createGain();
      swellVca.gain.value = 0.55;

      // Primary wave LFO (~11.8s cycle)
      const lfo1 = ctx.createOscillator();
      lfo1.type = 'sine';
      lfo1.frequency.value = 0.085;
      const lfo1FreqDepth = ctx.createGain();
      lfo1FreqDepth.gain.value = 390;
      const lfo1GainDepth = ctx.createGain();
      lfo1GainDepth.gain.value = 0.28;

      // Secondary tidal LFO (~27s cycle) for organic non-repeating surf
      const lfo2 = ctx.createOscillator();
      lfo2.type = 'sine';
      lfo2.frequency.value = 0.037;
      const lfo2FreqDepth = ctx.createGain();
      lfo2FreqDepth.gain.value = 180;
      const lfo2GainDepth = ctx.createGain();
      lfo2GainDepth.gain.value = 0.14;

      lfo1.connect(lfo1FreqDepth);
      lfo1FreqDepth.connect(swellFilter.frequency);
      lfo1.connect(lfo1GainDepth);
      lfo1GainDepth.connect(swellVca.gain);

      lfo2.connect(lfo2FreqDepth);
      lfo2FreqDepth.connect(swellFilter.frequency);
      lfo2.connect(lfo2GainDepth);
      lfo2GainDepth.connect(swellVca.gain);

      lfo1.start();
      lfo2.start();

      const channelGain = ctx.createGain();
      channelGain.gain.value = 0;

      mix.connect(swellFilter);
      swellFilter.connect(swellVca);
      swellVca.connect(channelGain);
      channelGain.connect(this.mixBus);

      this.channelGains.ocean = channelGain;
      this.nodes.ocean = { pinkSrc, brownSrc, swellFilter, swellVca, lfo1, lfo2, gain: channelGain };
    }

    // 5. FIREPLACE CRACKLE (Warm low hearth rumble + high-passed crackle + wood snaps)
    _buildFireChannel() {
      const ctx = this.ctx;
      const channelGain = ctx.createGain();
      channelGain.gain.value = 0;

      // Layer A: Deep flickering hearth rumble
      const rumbleSrc = this._loopSource(this.buffers.brown, 0.85);
      const rumbleLpf = ctx.createBiquadFilter();
      rumbleLpf.type = 'lowpass';
      rumbleLpf.frequency.value = 165;
      rumbleLpf.Q.value = 1.1;

      const rumbleVca = ctx.createGain();
      rumbleVca.gain.value = 0.72;

      const flickerLfo = ctx.createOscillator();
      flickerLfo.type = 'sine';
      flickerLfo.frequency.value = 0.85;
      const flickerDepth = ctx.createGain();
      flickerDepth.gain.value = 0.16;
      flickerLfo.connect(flickerDepth);
      flickerDepth.connect(rumbleVca.gain);
      flickerLfo.start();

      rumbleSrc.connect(rumbleLpf);
      rumbleLpf.connect(rumbleVca);
      rumbleVca.connect(channelGain);

      // Layer B: Continuous sparse crackle bed
      const crackleSrc = this._loopSource(this.buffers.crackle);
      const crackleHpf = ctx.createBiquadFilter();
      crackleHpf.type = 'highpass';
      crackleHpf.frequency.value = 1350;

      const crackleBpf = ctx.createBiquadFilter();
      crackleBpf.type = 'bandpass';
      crackleBpf.frequency.value = 2900;
      crackleBpf.Q.value = 0.7;

      const crackleGain = ctx.createGain();
      crackleGain.gain.value = 0.58;

      crackleSrc.connect(crackleHpf);
      crackleHpf.connect(crackleBpf);
      crackleBpf.connect(crackleGain);
      crackleGain.connect(channelGain);

      // Layer C: Occasional warm cedar wood snap transient
      const snapLoop = () => {
        if (this.isPlaying && !this.isMuted && this.levels.fire > 0.02 && this.ctx.state === 'running') {
          this._spawnWoodSnap(channelGain);
        }
        const nextMs = 340 + Math.random() * 1450;
        this.schedulers[1] = setTimeout(snapLoop, nextMs);
      };
      this.schedulers.push(setTimeout(snapLoop, 600));

      channelGain.connect(this.mixBus);
      this.channelGains.fire = channelGain;
      this.nodes.fire = { rumbleSrc, crackleSrc, flickerLfo, gain: channelGain };
    }

    _spawnWoodSnap(destNode) {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      // Short filtered noise burst
      const dur = 0.012 + Math.random() * 0.018;
      const bufLen = Math.max(64, Math.floor(ctx.sampleRate * dur));
      const snapBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const ch = snapBuf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) {
        ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.22));
      }

      const src = ctx.createBufferSource();
      src.buffer = snapBuf;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1800 + Math.random() * 2400;
      bp.Q.value = 1.6;

      const g = ctx.createGain();
      g.gain.value = 0.14 + Math.random() * 0.24;

      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (pan) {
        pan.pan.value = (Math.random() * 2 - 1) * 0.55;
        src.connect(bp);
        bp.connect(g);
        g.connect(pan);
        pan.connect(destNode);
      } else {
        src.connect(bp);
        bp.connect(g);
        g.connect(destNode);
      }

      src.start(now);
    }

    // 6. PINE WIND (Parallel sweeping resonant bandpass filters modulated by slow LFOs)
    _buildWindChannel() {
      const ctx = this.ctx;
      const src = this._loopSource(this.buffers.pink, 0.92);
      const channelGain = ctx.createGain();
      channelGain.gain.value = 0;

      // Branch 1: Warm lower whistle (~420 Hz)
      const bpf1 = ctx.createBiquadFilter();
      bpf1.type = 'bandpass';
      bpf1.frequency.value = 420;
      bpf1.Q.value = 4.2;

      const lfo1 = ctx.createOscillator();
      lfo1.type = 'sine';
      lfo1.frequency.value = 0.062;
      const depth1 = ctx.createGain();
      depth1.gain.value = 155;
      lfo1.connect(depth1);
      depth1.connect(bpf1.frequency);
      lfo1.start();

      // Branch 2: Airy pine needle shimmer (~780 Hz)
      const bpf2 = ctx.createBiquadFilter();
      bpf2.type = 'bandpass';
      bpf2.frequency.value = 780;
      bpf2.Q.value = 3.4;

      const lfo2 = ctx.createOscillator();
      lfo2.type = 'sine';
      lfo2.frequency.value = 0.108;
      const depth2 = ctx.createGain();
      depth2.gain.value = 210;
      lfo2.connect(depth2);
      depth2.connect(bpf2.frequency);
      lfo2.start();

      const g1 = ctx.createGain();
      g1.gain.value = 0.65;
      const g2 = ctx.createGain();
      g2.gain.value = 0.35;

      // Gentle gust envelope LFO
      const gustVca = ctx.createGain();
      gustVca.gain.value = 0.72;
      const gustLfo = ctx.createOscillator();
      gustLfo.frequency.value = 0.048;
      const gustDepth = ctx.createGain();
      gustDepth.gain.value = 0.24;
      gustLfo.connect(gustDepth);
      gustDepth.connect(gustVca.gain);
      gustLfo.start();

      src.connect(bpf1);
      src.connect(bpf2);
      bpf1.connect(g1);
      bpf2.connect(g2);
      g1.connect(gustVca);
      g2.connect(gustVca);
      gustVca.connect(channelGain);
      channelGain.connect(this.mixBus);

      this.channelGains.wind = channelGain;
      this.nodes.wind = { src, bpf1, bpf2, lfo1, lfo2, gustLfo, gain: channelGain };
    }

    // 7. DEEP SPACE DRONE (Detuned warm D2-A2-D3 fifth harmonics through breathing LPF)
    _buildDroneChannel() {
      const ctx = this.ctx;
      const channelGain = ctx.createGain();
      channelGain.gain.value = 0;

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 310;
      lpf.Q.value = 0.9;

      const breathLfo = ctx.createOscillator();
      breathLfo.type = 'sine';
      breathLfo.frequency.value = 0.045;
      const breathDepth = ctx.createGain();
      breathDepth.gain.value = 95;
      breathLfo.connect(breathDepth);
      breathDepth.connect(lpf.frequency);
      breathLfo.start();

      // Open fifth harmonic voices (D2 = 73.42, A2 = 110.00, D3 = 146.83)
      const voices = [
        { type: 'sine', freq: 73.42, gain: 0.42, pan: -0.18 },
        { type: 'triangle', freq: 73.74, gain: 0.16, pan: 0.18 },
        { type: 'sine', freq: 110.00, gain: 0.26, pan: -0.35 },
        { type: 'sine', freq: 146.58, gain: 0.15, pan: 0.35 },
        { type: 'sine', freq: 220.22, gain: 0.06, pan: 0.0 },
      ];

      const oscs = voices.map((v) => {
        const osc = ctx.createOscillator();
        osc.type = v.type;
        osc.frequency.value = v.freq;
        const g = ctx.createGain();
        g.gain.value = v.gain;
        const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        if (pan) {
          pan.pan.value = v.pan;
          osc.connect(g);
          g.connect(pan);
          pan.connect(lpf);
        } else {
          osc.connect(g);
          g.connect(lpf);
        }
        osc.start();
        return osc;
      });

      lpf.connect(channelGain);
      channelGain.connect(this.mixBus);

      this.channelGains.drone = channelGain;
      this.nodes.drone = { oscs, lpf, breathLfo, gain: channelGain };
    }

    // 8. BINAURAL FOCUS (Stereo L/R carrier with 40Hz Gamma or 10Hz Alpha offset)
    _buildBinauralChannel() {
      const ctx = this.ctx;
      const channelGain = ctx.createGain();
      channelGain.gain.value = 0;

      const oscL = ctx.createOscillator();
      const oscR = ctx.createOscillator();
      oscL.type = 'sine';
      oscR.type = 'sine';
      oscL.frequency.value = this.binauralBaseHz;
      oscR.frequency.value = this.binauralBaseHz + this.binauralHz;

      if (ctx.createStereoPanner) {
        const panL = ctx.createStereoPanner();
        const panR = ctx.createStereoPanner();
        panL.pan.value = -1;
        panR.pan.value = 1;
        oscL.connect(panL);
        oscR.connect(panR);
        panL.connect(channelGain);
        panR.connect(channelGain);
      } else {
        const merger = ctx.createChannelMerger(2);
        oscL.connect(merger, 0, 0);
        oscR.connect(merger, 0, 1);
        merger.connect(channelGain);
      }

      oscL.start();
      oscR.start();
      channelGain.connect(this.mixBus);

      this.channelGains.binaural = channelGain;
      this.nodes.binaural = { oscL, oscR, gain: channelGain };
    }

    /**
     * Start or resume playback smoothly without clicks.
     */
    async play() {
      this.init();
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      this.isPlaying = true;
      this._applyMasterGain();
    }

    /**
     * Smoothly ramp master gain to 0 and pause.
     */
    pause() {
      this.isPlaying = false;
      if (!this.isInitialized) return;
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0, now, 0.04);
    }

    async togglePlay() {
      if (this.isPlaying) {
        this.pause();
        return false;
      }
      await this.play();
      return true;
    }

    setMuted(muted) {
      this.isMuted = Boolean(muted);
      if (this.isInitialized) {
        this._applyMasterGain();
      }
    }

    toggleMute() {
      this.setMuted(!this.isMuted);
      return this.isMuted;
    }

    setMasterVolume(vol) {
      this.masterVolume = Math.max(0, Math.min(1, Number(vol) || 0));
      if (this.isInitialized) {
        this._applyMasterGain();
      }
    }

    _applyMasterGain() {
      if (!this.isInitialized) return;
      const now = this.ctx.currentTime;
      const target = this.isPlaying && !this.isMuted ? Math.pow(this.masterVolume, 1.35) : 0;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(target, now, RAMP_TC);
    }

    setChannelLevel(id, level) {
      const clamped = Math.max(0, Math.min(1, Number(level) || 0));
      this.levels[id] = clamped;
      if (this.isInitialized) {
        this._applyChannelGain(id, false);
      }
    }

    _applyChannelGain(id, immediate) {
      const ch = CHANNELS.find((c) => c.id === id);
      const node = this.channelGains[id];
      if (!ch || !node || !this.ctx) return;
      const target = faderToGain(this.levels[id], ch.maxGain);
      const now = this.ctx.currentTime;
      node.gain.cancelScheduledValues(now);
      if (immediate) {
        node.gain.setValueAtTime(target, now);
      } else {
        node.gain.setTargetAtTime(target, now, RAMP_TC);
      }
    }

    setBinauralMode(hz) {
      const nextHz = hz === 10 ? 10 : 40;
      this.binauralHz = nextHz;
      if (this.isInitialized && this.nodes.binaural) {
        const now = this.ctx.currentTime;
        this.nodes.binaural.oscR.frequency.cancelScheduledValues(now);
        this.nodes.binaural.oscR.frequency.setTargetAtTime(
          this.binauralBaseHz + nextHz,
          now,
          0.08
        );
      }
    }

    setSleepFadeFactor(factor) {
      this.sleepFadeFactor = Math.max(0, Math.min(1, Number(factor)));
      if (this.isInitialized && this.sleepFadeGain) {
        const now = this.ctx.currentTime;
        this.sleepFadeGain.gain.cancelScheduledValues(now);
        this.sleepFadeGain.gain.setTargetAtTime(this.sleepFadeFactor, now, 0.12);
      }
    }

    /**
     * Synthesize a warm, realistic Tibetan Singing Bowl bell chime for Pomodoro completion.
     * Uses 5 acoustic inharmonic partials with natural beating and exponential decay.
     */
    async playSingingBowl() {
      this.init();
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      const ctx = this.ctx;
      const now = ctx.currentTime + 0.02;

      const bowlBus = ctx.createGain();
      bowlBus.gain.setValueAtTime(0.36 * Math.max(0.35, this.masterVolume), now);
      bowlBus.connect(this.analyser);

      // Authentic singing bowl partial ratios with subtle beating pair on fundamental
      const partials = [
        { freq: 220.0, amp: 0.42, decay: 6.2 },
        { freq: 221.35, amp: 0.34, decay: 5.8 }, // Acoustic shimmer/beat (~1.35 Hz)
        { freq: 608.4, amp: 0.22, decay: 4.4 },  // ~2.765x rim mode
        { freq: 1184.0, amp: 0.11, decay: 3.1 }, // ~5.38x upper harmonic
        { freq: 1876.0, amp: 0.05, decay: 2.0 }, // Soft metallic bloom
      ];

      partials.forEach((p) => {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(p.freq, now);

        env.gain.setValueAtTime(0.0001, now);
        // Gentle felt-mallet strike attack
        env.gain.linearRampToValueAtTime(p.amp, now + 0.022);
        env.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);

        osc.connect(env);
        env.connect(bowlBus);

        osc.start(now);
        osc.stop(now + p.decay + 0.1);
      });
    }

    getTimeDomainData(targetArray) {
      if (!this.isInitialized || !this.analyser) return false;
      this.analyser.getByteTimeDomainData(targetArray);
      return true;
    }

    getFrequencyData(targetArray) {
      if (!this.isInitialized || !this.analyser) return false;
      this.analyser.getByteFrequencyData(targetArray);
      return true;
    }

    getActiveChannelCount() {
      return CHANNELS.reduce((acc, ch) => acc + (this.levels[ch.id] > 0.01 ? 1 : 0), 0);
    }
  }

  SoundscapeEngine.CHANNELS = CHANNELS;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = SoundscapeEngine;
  } else {
    global.SoundscapeEngine = SoundscapeEngine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
