// ============================================================================
// TACTICAL WEBAUDIO SYNTHESIZER — BALLISTIC RADAR // TACTICAL HUD
// Procedural gunshot cracks, caliber thumps, delayed resonant steel pings,
// pop-up impacts, armor clangs, dirt thuds, and tactile HUD micro-clicks.
// ============================================================================

class TacticalAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.noiseBuffer = null;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(2.0);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  createNoiseBuffer(durationSec) {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  setMuted(muted) {
    this.muted = muted;
  }

  /**
   * Subtle mechanical click for UI buttons and scope turret detents.
   */
  playTurretClick(pitch = 1.0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1600 * pitch, now);
    osc.frequency.exponentialRampToValueAtTime(420 * pitch, now + 0.018);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.025);
  }

  /**
   * Subtle HUD interaction tick (hover/switch/lock).
   */
  playUiTick(freq = 920) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.25, now + 0.02);

    gain.gain.setValueAtTime(0.035, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.028);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  /**
   * Target lock-on dual chirp.
   */
  playTargetLock() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    [1180, 1580].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t0 = now + idx * 0.045;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t0);
      gain.gain.setValueAtTime(0.04, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.04);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.045);
    });
  }

  /**
   * Synthesized gunshot tailored to caliber profile.
   */
  playGunshot(profile = 'rifle308') {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const presets = {
      magnum338: { punchFreq: 135, endFreq: 28, decay: 0.52, crackGain: 0.55, boomGain: 0.72, tailCutoff: 950 },
      rifle308:  { punchFreq: 165, endFreq: 34, decay: 0.38, crackGain: 0.48, boomGain: 0.58, tailCutoff: 1200 },
      rifle65:   { punchFreq: 175, endFreq: 38, decay: 0.34, crackGain: 0.45, boomGain: 0.52, tailCutoff: 1300 },
      carbine556:{ punchFreq: 220, endFreq: 48, decay: 0.25, crackGain: 0.44, boomGain: 0.40, tailCutoff: 1800 },
      pistol9mm: { punchFreq: 250, endFreq: 65, decay: 0.16, crackGain: 0.34, boomGain: 0.30, tailCutoff: 2200 },
    };
    const p = presets[profile] || presets.rifle308;

    // 1. Muzzle blast low-end punch (pitch-dropping sine/triangle)
    const punchOsc = ctx.createOscillator();
    const punchGain = ctx.createGain();
    punchOsc.type = 'triangle';
    punchOsc.frequency.setValueAtTime(p.punchFreq, now);
    punchOsc.frequency.exponentialRampToValueAtTime(p.endFreq, now + 0.11);
    punchGain.gain.setValueAtTime(p.boomGain, now);
    punchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    punchOsc.connect(punchGain);
    punchGain.connect(ctx.destination);
    punchOsc.start(now);
    punchOsc.stop(now + 0.18);

    // 2. Sharp supersonic crack (high-pass transient noise burst)
    const crackSrc = ctx.createBufferSource();
    crackSrc.buffer = this.noiseBuffer;
    const crackFilter = ctx.createBiquadFilter();
    crackFilter.type = 'bandpass';
    crackFilter.frequency.setValueAtTime(2400, now);
    crackFilter.Q.setValueAtTime(0.7, now);

    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(p.crackGain, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    crackSrc.connect(crackFilter);
    crackFilter.connect(crackGain);
    crackGain.connect(ctx.destination);
    crackSrc.start(now);
    crackSrc.stop(now + 0.065);

    // 3. Open-range echo / blast tail (sweeping low-pass filtered noise)
    const tailSrc = ctx.createBufferSource();
    tailSrc.buffer = this.noiseBuffer;
    const tailFilter = ctx.createBiquadFilter();
    tailFilter.type = 'lowpass';
    tailFilter.frequency.setValueAtTime(p.tailCutoff, now);
    tailFilter.frequency.exponentialRampToValueAtTime(140, now + p.decay);

    const tailGain = ctx.createGain();
    tailGain.gain.setValueAtTime(0.32, now);
    tailGain.gain.exponentialRampToValueAtTime(0.001, now + p.decay);

    tailSrc.connect(tailFilter);
    tailFilter.connect(tailGain);
    tailGain.connect(ctx.destination);
    tailSrc.start(now);
    tailSrc.stop(now + p.decay + 0.05);
  }

  /**
   * Resonant metallic steel gong PING! Distance subtly attenuates & warms the sound.
   */
  playSteelPing(distanceM = 400) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const distFactor = Math.max(0.38, 1 - distanceM / 1800);

    // Inharmonic steel plate partials
    const partials = [
      { freq: 1185, amp: 0.24, decay: 0.65 },
      { freq: 2140, amp: 0.16, decay: 0.45 },
      { freq: 3180, amp: 0.10, decay: 0.28 },
      { freq: 4410, amp: 0.06, decay: 0.16 },
    ];

    partials.forEach((p) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      // Tiny pitch shimmer on impact
      osc.frequency.setValueAtTime(p.freq * 1.015, now);
      osc.frequency.exponentialRampToValueAtTime(p.freq, now + 0.03);

      gain.gain.setValueAtTime(p.amp * distFactor, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + p.decay);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + p.decay + 0.03);
    });

    // Crisp metallic strike transient
    if (this.noiseBuffer) {
      const strike = ctx.createBufferSource();
      strike.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'highpass';
      bp.frequency.setValueAtTime(3200, now);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.22 * distFactor, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
      strike.connect(bp);
      bp.connect(sg);
      sg.connect(ctx.destination);
      strike.start(now);
      strike.stop(now + 0.04);
    }
  }

  /**
   * Pop-up tactical target hit (crisp polymer/steel thwack + mechanism drop).
   */
  playPopupHit(distanceM = 400) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const distFactor = Math.max(0.45, 1 - distanceM / 1800);

    // Metallic snap + lower resonant plate
    [760, 1480].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.72, now + 0.14);
      gain.gain.setValueAtTime((i === 0 ? 0.22 : 0.15) * distFactor, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.25);
    });
  }

  /**
   * Armored vehicle hit (heavy clang + hull resonance).
   */
  playVehicleHit(distanceM = 600) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const distFactor = Math.max(0.45, 1 - distanceM / 1800);

    [410, 695, 1320].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i === 0 ? 'sawtooth' : 'triangle';
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(1900, now);

      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.88, now + 0.32);

      gain.gain.setValueAtTime((0.20 / (i + 1)) * distFactor, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

      osc.connect(filt);
      filt.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.38);
    });
  }

  /**
   * Muffled berm/dirt impact for missed shots.
   */
  playMissImpact(distanceM = 400) {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const distFactor = Math.max(0.3, 1 - distanceM / 1800);

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, now);
    lp.frequency.exponentialRampToValueAtTime(90, now + 0.14);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.24 * distFactor, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    src.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.18);
  }

  /**
   * Challenge Mode tone cues (start, target pop, warning beep, finish).
   */
  playChallengeCue(kind = 'newTarget') {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const seq =
      kind === 'start'
        ? [520, 780, 1040]
        : kind === 'end'
        ? [880, 660, 440]
        : kind === 'warning'
        ? [980]
        : [740, 1110];

    seq.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t0 = now + i * 0.08;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t0);
      gain.gain.setValueAtTime(0.06, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.09);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.1);
    });
  }

  /**
   * High-explosive / vehicle kill detonation synthesis.
   */
  playExplosion(distanceM = 500) {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const distFactor = Math.max(0.42, 1 - distanceM / 2200);

    // Sub-bass shockwave boom
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.55);
    og.gain.setValueAtTime(0.55 * distFactor, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    osc.connect(og);
    og.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.68);

    // Debris & fiery noise rumble
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1400, now);
    lp.frequency.exponentialRampToValueAtTime(110, now + 0.78);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.45 * distFactor, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.82);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.85);
  }

  /**
   * Tactical Recon Drone sonar sweep ping.
   */
  playDronePing() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [880, 1760].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t0 = now + i * 0.09;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t0);
      osc.frequency.exponentialRampToValueAtTime(f * 1.18, t0 + 0.24);
      gain.gain.setValueAtTime(0.08, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.3);
    });
  }

  /**
   * EMP electromagnetic bass drop pulse.
   */
  playEmpPulse() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2200, now);
    lp.frequency.exponentialRampToValueAtTime(85, now + 0.55);

    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.55);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.62);
  }

  /**
   * Urgent breach alert when hostile convoy escapes sector.
   */
  playBreachAlarm() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.16].forEach((off) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(280, now + off);
      osc.frequency.linearRampToValueAtTime(190, now + off + 0.12);
      gain.gain.setValueAtTime(0.09, now + off);
      gain.gain.exponentialRampToValueAtTime(0.001, now + off + 0.13);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + off);
      osc.stop(now + off + 0.14);
    });
  }

  /**
   * Counter-sniper incoming supersonic crack + whiz + delayed distant rifle thump!
   */
  playIncomingSnap(distanceM = 700) {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    // 1. Sharp supersonic whip-crack passing nearby
    const crack = ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(3400, now);
    hp.Q.setValueAtTime(1.1, now);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.42, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    crack.connect(hp);
    hp.connect(cg);
    cg.connect(ctx.destination);
    crack.start(now);
    crack.stop(now + 0.055);

    // 2. Delayed distant rifle muzzle report
    const delay = Math.min(0.65, Math.max(0.18, distanceM / 1600));
    const report = ctx.createBufferSource();
    report.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(480, now + delay);
    lp.frequency.exponentialRampToValueAtTime(95, now + delay + 0.34);
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.24, now + delay);
    rg.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.36);
    report.connect(lp);
    lp.connect(rg);
    rg.connect(ctx.destination);
    report.start(now + delay);
    report.stop(now + delay + 0.38);
  }

  /**
   * Recon Flare mortar pop + hiss.
   */
  playFlarePop() {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const pop = ctx.createOscillator();
    const pg = ctx.createGain();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(260, now);
    pop.frequency.exponentialRampToValueAtTime(70, now + 0.14);
    pg.gain.setValueAtTime(0.22, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    pop.connect(pg);
    pg.connect(ctx.destination);
    pop.start(now);
    pop.stop(now + 0.18);

    const hiss = ctx.createBufferSource();
    hiss.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(4200, now + 0.08);
    const hg = ctx.createGain();
    hg.gain.setValueAtTime(0.07, now + 0.08);
    hg.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    hiss.connect(bp);
    bp.connect(hg);
    hg.connect(ctx.destination);
    hiss.start(now + 0.08);
    hiss.stop(now + 0.75);
  }

  /**
   * Subtle crystalline shimmer when an enemy scope glint flashes on a ridge.
   */
  playGlintCue() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2480, now);
    osc.frequency.exponentialRampToValueAtTime(1920, now + 0.14);
    gain.gain.setValueAtTime(0.032, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  /**
   * Heavy impact thump when counter-sniper hits player position.
   */
  playPlayerHit() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.35);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  /**
   * Subtle low double-thump heartbeat while holding breath in Scope View.
   */
  playHeartbeat() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.18].forEach((off, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(idx === 0 ? 64 : 54, now + off);
      osc.frequency.exponentialRampToValueAtTime(34, now + off + 0.11);
      gain.gain.setValueAtTime(idx === 0 ? 0.1 : 0.065, now + off);
      gain.gain.exponentialRampToValueAtTime(0.001, now + off + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + off);
      osc.stop(now + off + 0.13);
    });
  }
}

export const audio = new TacticalAudio();
