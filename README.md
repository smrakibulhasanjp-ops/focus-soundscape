<p align="center">
  <img src="./assets/banner.svg" alt="Focus Soundscape — Procedural Web Audio Synthesizer" width="100%" />
</p>

<h1 align="center">focus-soundscape</h1>

<p align="center">
  <strong>0 KB audio-file procedural ambient sound mixer &amp; Pomodoro timer — synthesized 100% in real time via the Web Audio API.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/audio%20files-0%20KB-ff5e1a?style=flat-square" alt="0 KB Audio Files" />
  <img src="https://img.shields.io/badge/dependencies-0-22c55e?style=flat-square" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/offline-100%25-3b82f6?style=flat-square" alt="100% Offline" />
  <img src="https://img.shields.io/badge/license-MIT-a1a1aa?style=flat-square" alt="MIT License" />
</p>

---

Most ambient noise apps stream tens of megabytes of looped MP3s behind a login wall. **focus-soundscape** synthesizes every raindrop, ocean swell, fireplace crackle, pine gust, deep-space harmonic, binaural beat, and Tibetan singing bowl directly inside your browser's audio thread from pure mathematics.

- **0 KB of audio assets** — zero MP3s, zero WAVs, zero external CDNs, zero network requests.
- **Click-free gain staging** — every fader uses a perceptual curve ($g = x^{1.75} \cdot g_{\max}$) smoothed via `AudioParam.setTargetAtTime` (`τ = 45ms`) into a master bus `DynamicsCompressorNode`.
- **URL Hash Mix Sharing** — click **Share Mix** to encode all 8 faders, binaural frequency mode, and master volume into a compact `#mix=...` link.
- **Built-in Focus Chronometer** — 25m Focus / 5m Break / 50m Deep Work / Custom timer with an acoustic multi-partial **Tibetan Singing Bowl** chime.
- **Sleep Fade-Out** — 15 / 30 / 60 minute smooth equal-power cosine fade to silence.
- **Dieter Rams / Braun Tactile Console** — Matte Studio Charcoal & Braun Off-White hardware themes + live OLED oscilloscope / spectrum analyzer.

---

## The DSP & Web Audio Math

All 8 stereo channels are synthesized in [`audio-engine.js`](./audio-engine.js) and summed through a warm master limiter so no combination clips:

```text
[8 Stereo Procedural Channels]
       │
       ▼
[Channel VCA (x^1.75, τ=45ms)]
       │
       ▼
[Mix Bus] ─► [DynamicsCompressor] ─► [Master Gain] ─► [Sleep Fade] ─► [AnalyserNode] ─► Output
                                                                             ▲
[Tibetan Singing Bowl (5 acoustic partials)] ────────────────────────────────┘
```

| Channel | Algorithm & Signal Path | Why It Sounds Natural |
| :--- | :--- | :--- |
| **01 · Brown Noise** | Leaky-integrated random walk: $y_n = \frac{y_{n-1} + 0.02 w_n}{1.02}$ → `Lowpass(420Hz, Q=0.5)` | $-6\text{ dB/octave}$ spectral roll-off produces warm, velvety bass rumble without ear fatigue. |
| **02 · Pink Noise** | Paul Kellet's accurate 7-stage IIR filter (`b0..b6`) → `HighShelf(-4.5dB @ 3.4kHz)` | $-3\text{ dB/octave}$ (equal energy per octave) with subtle studio air attenuation. |
| **03 · Rain on Glass** | Dual-layer: `HPF(340Hz) → BPF(1280Hz) → LPF(5400Hz)` pink wash + stochastic glass-tap chirp droplets (`1.65–4.55kHz`, 18ms exponential decay, random stereo pan) | Combines continuous steady rainfall with sparse, spatialized windowpane drops. |
| **04 · Ocean Surf** | Stereo pink/brown blend → `LPF(640Hz)` + VCA modulated by two incommensurate sine LFOs ($f_1 = 0.085\text{ Hz}$ ≈ 11.8s wave, $f_2 = 0.037\text{ Hz}$ ≈ 27s tidal swell) | Non-harmonic LFO ratios prevent the ear from ever detecting a repeating loop. |
| **05 · Fireplace Crackle** | 3-layer hearth: flickering `165Hz` brown rumble (`0.85Hz` LFO) + high-passed sparse exponential crackle impulses (`BPF 2.9kHz`) + stochastic cedar wood-snap bursts | Separates warm low-end ember glow from crisp spatialized pops. |
| **06 · Pine Wind** | Pink noise split across dual sweeping resonant bandpass filters (`420Hz Q=4.2` & `780Hz Q=3.4`) driven by drifting `0.062Hz` & `0.108Hz` LFOs + slow gust VCA | Mimics air resonance whistling organically through pine needles. |
| **07 · Deep Space Drone** | 5 detuned open-fifth harmonic oscillators (`D2 73.42Hz`, `D2+0.32Hz` triangle, `A2 110Hz`, `D3 146.58Hz`, `A3 220.22Hz`) → breathing `LPF(310Hz ± 95Hz)` | Subtle stereo detuning creates slow acoustic chorusing with zero harsh overtones. |
| **08 · Binaural Focus** | Hard-panned stereo sine carriers (`L = 200Hz`, `R = 240Hz` for **40Hz Gamma** or `R = 210Hz` for **10Hz Alpha**) | Calibrated to gentle headphone gain (`≤ 0.13`) for comfortable long-session entrainment. |
| **Singing Bowl Chime** | Additive synthesis of 5 acoustic bowl modes (`220Hz`, `221.35Hz` beating fundamental, `608.4Hz`, `1184Hz`, `1876Hz`) with `22ms` mallet attack & `2–6.2s` exponential decay | Reproduces the characteristic acoustic shimmer (`1.35Hz` beat) of a struck bronze bowl. |

> **Seamless Loop Engineering:** Shared 10-second procedural buffers are generated independently for Left and Right channels (true stereo decorrelation) and boundary-blended with an equal-power sine/cosine crossfade so loop points are mathematically inaudible.

---

## Built-In Presets

| Key | Preset | Vibe |
| :-: | :--- | :--- |
| `1` | **Deep Code** | Warm Brown Noise + soft Rain on Glass + subtle Pine Wind + 40Hz Gamma |
| `2` | **Rainy Library** | Steady Rain on Glass + cozy Fireplace Crackle + Brown/Pink bed |
| `3` | **Cabin Hearth** | Rich Fireplace Crackle + sweeping Pine Wind + distant rain |
| `4` | **40Hz Laser Focus** | Balanced Brown & Pink masking + 40Hz Gamma + subtle Space Drone |
| `5` | **Coastal Drift** | Rolling Dual-LFO Ocean Surf + Pine Wind + 10Hz Alpha |
| `6` | **Midnight Spaceship** | Lush D2–A2–D3 Deep Space Drone + engine-room Brown Noise + 10Hz Alpha |

Save unlimited custom mixes locally with **+ Save Mix** (`localStorage`), or click **Share Mix** to generate a link like:

```text
https://your-username.github.io/focus-soundscape/#mix=b58.p0.r32.o0.f0.w14.d0.n18.m40.v78
```

---

## Keyboard Shortcuts

| Key | Action |
| :---: | :--- |
| `Space` | Play / Pause master audio |
| `M` | Master Mute / Unmute |
| `1` – `6` | Load Built-in Presets 1–6 |
| `T` | Start / Pause Focus Timer |
| `R` | Zero all 8 faders |
| `D` | Toggle Matte Charcoal / Braun Light theme |

---

## Run Locally or Deploy to GitHub Pages

Zero build step required — just open `index.html` in any modern browser, or serve locally:

```bash
npx serve .
# or
python3 -m http.server 8080
```

### Deploy on GitHub Pages in 30 Seconds

1. Push this repository to GitHub.
2. Go to **Settings → Pages**.
3. Under **Build and deployment**, select **Deploy from a branch** → `main` → `/ (root)` → **Save**.
4. The included `.nojekyll` file ensures instant static serving with zero build overhead.

---

## License

MIT © 2026 Focus Soundscape Contributors. See [LICENSE](./LICENSE).
