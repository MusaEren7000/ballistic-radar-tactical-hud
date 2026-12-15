// ============================================================================
// CONVOY INTERCEPT MODE — BALLISTIC RADAR // TACTICAL HUD
// Tactical long-range Overwatch defense mode: intercept escalating waves of
// hostile armored vehicles crossing the 350m–1150m sector under shifting winds,
// using AP-I / HE-T ordnance and Recon Drone / EMP support abilities.
// ============================================================================

import { worldToPolar } from './targets.js';

export const CONVOY_UNIT_TYPES = {
  scout: {
    kind: 'scout',
    label: 'RECON SCOUT',
    prefix: 'SC',
    hp: 1,
    armor: 0,
    speedMin: 12.5,
    speedMax: 16.5,
    widthM: 3.2,
    heightM: 1.6,
    points: 220,
    breachDmg: 15,
    color: '#FFB800',
  },
  apc: {
    kind: 'apc',
    label: 'ARMORED APC',
    prefix: 'AP',
    hp: 2,
    armor: 1, // AP-I deals 2 dmg (1-shot kill); standard MATCH deals 1 dmg
    speedMin: 8.2,
    speedMax: 11.2,
    widthM: 4.8,
    heightM: 2.2,
    points: 380,
    breachDmg: 22,
    color: '#FF7A2F',
  },
  jammer: {
    kind: 'jammer',
    label: 'EW JAMMER',
    prefix: 'EW',
    hp: 3,
    armor: 1,
    speedMin: 6.2,
    speedMax: 8.4,
    widthM: 5.8,
    heightM: 2.6,
    points: 600,
    breachDmg: 30,
    color: '#FF3B30',
  },
};

export class ConvoyInterceptMode {
  constructor() {
    this.active = false;
    this.wave = 1;
    this.integrity = 100;
    this.score = 0;
    this.kills = 0;
    this.shots = 0;
    this.hits = 0;
    this.escaped = 0;
    this.streak = 0;
    this.bestStreak = 0;

    this.units = [];
    this.unitSeq = 0;
    this.waveQueue = [];
    this.nextSpawnAt = 0;
    this.waveBannerUntil = 0;
    this.waveClearPauseUntil = 0;
    this.waitingNextWave = false;

    // Tactical ordnance & support abilities
    this.hetAmmo = 4; // Recharged every wave
    this.droneActiveUntil = 0;
    this.droneCooldownUntil = 0;
    this.empActiveUntil = 0;
    this.empCooldownUntil = 0;
    this.empWaveOrigin = null; // { time } for expanding EMP shockwave visual

    // Dynamic weather shift announcement
    this.commsText = '';
    this.commsUntil = 0;

    this.highScore = Number(localStorage.getItem('br_hud_convoy_highscore') || '0');
  }

  start(simTime) {
    this.active = true;
    this.wave = 1;
    this.integrity = 100;
    this.score = 0;
    this.kills = 0;
    this.shots = 0;
    this.hits = 0;
    this.escaped = 0;
    this.streak = 0;
    this.bestStreak = 0;

    this.units = [];
    this.unitSeq = 0;
    this.hetAmmo = 4;
    this.droneActiveUntil = 0;
    this.droneCooldownUntil = 0;
    this.empActiveUntil = 0;
    this.empCooldownUntil = 0;
    this.empWaveOrigin = null;
    this.waitingNextWave = false;

    this.setupWave(1, simTime);
    return this.getPrimaryUnit();
  }

  stop() {
    this.active = false;
    this.units = [];
    this.waveQueue = [];
  }

  setupWave(waveNum, simTime) {
    this.wave = waveNum;
    this.waveQueue = [];
    this.waitingNextWave = false;
    this.waveBannerUntil = simTime + 2.8;

    // Replenish +2 HE-T explosive rounds on new wave (cap 6)
    if (waveNum > 1) {
      this.hetAmmo = Math.min(6, this.hetAmmo + 2);
    }

    // Build wave composition
    const totalCount = Math.min(10, 3 + waveNum);
    for (let i = 0; i < totalCount; i++) {
      let kind = 'scout';
      if (waveNum >= 3 && i === totalCount - 1) {
        kind = 'jammer';
      } else if (waveNum >= 2 && i % 2 === 1) {
        kind = 'apc';
      } else if (waveNum >= 4 && Math.random() < 0.35) {
        kind = 'apc';
      }
      this.waveQueue.push(kind);
    }

    // Spawn first unit almost immediately
    this.nextSpawnAt = simTime + 0.6;
    this.setComms(`WAVE ${String(waveNum).padStart(2, '0')} INBOUND — ${totalCount} HOSTILE VEHICLES DETECTED`, simTime, 4.0);
  }

  setComms(text, simTime, duration = 3.5) {
    this.commsText = text;
    this.commsUntil = simTime + duration;
  }

  spawnUnit(kind, simTime) {
    const spec = CONVOY_UNIT_TYPES[kind] || CONVOY_UNIT_TYPES.scout;
    this.unitSeq += 1;

    // Choose range lane between 360m and 1060m (avoiding stacking right on existing units)
    let wz = 420 + Math.random() * 620;
    for (let attempt = 0; attempt < 6; attempt++) {
      const candidate = 360 + Math.random() * 700;
      const tooClose = this.units.some((u) => Math.abs(u.wz - candidate) < 65);
      if (!tooClose) {
        wz = candidate;
        break;
      }
    }

    // Sector half-width at depth wz (~±30° cone)
    const halfSectorX = wz * Math.tan((28.5 * Math.PI) / 180);
    const dir = Math.random() < 0.5 ? 1 : -1;
    const startWx = -dir * (halfSectorX + 12);
    const exitWx = dir * (halfSectorX + 18);

    // Slight wave speed scaling
    const waveBoost = 1 + Math.min(0.35, (this.wave - 1) * 0.06);
    const baseSpeed = (spec.speedMin + Math.random() * (spec.speedMax - spec.speedMin)) * waveBoost;
    const polar = worldToPolar(startWx, wz);

    const unit = {
      id: `${spec.prefix}-${String(this.unitSeq).padStart(2, '0')}`,
      type: 'convoy',
      kind: spec.kind,
      label: spec.label,
      wx: startWx,
      wz,
      exitWx,
      dir,
      baseSpeedMs: baseSpeed,
      speedMs: baseSpeed,
      vx: baseSpeed * dir,
      vz: 0,
      rangeM: polar.rangeM,
      azimuthDeg: polar.azimuthDeg,
      widthM: spec.widthM,
      heightM: spec.heightM,
      hp: spec.hp,
      maxHp: spec.hp,
      armor: spec.armor,
      points: spec.points,
      breachDmg: spec.breachDmg,
      color: spec.color,
      active: true,
      popState: 1,
      hitFlash: 0,
      hits: 0,
      isChallengeTarget: false,
      spawnedAt: simTime,
    };

    this.units.push(unit);
    return unit;
  }

  getPrimaryUnit() {
    if (this.units.length === 0) return null;
    // Prefer closest to escaping!
    let urgent = this.units[0];
    let bestProg = -1;
    for (const u of this.units) {
      const span = Math.abs(u.exitWx) * 2;
      const prog = Math.abs(u.wx - -u.exitWx) / Math.max(1, span);
      if (prog > bestProg) {
        bestProg = prog;
        urgent = u;
      }
    }
    return urgent;
  }

  hasActiveJammer() {
    return this.units.some((u) => u.kind === 'jammer' && u.active);
  }

  isDroneActive(simTime) {
    return simTime < this.droneActiveUntil;
  }

  isEmpActive(simTime) {
    return simTime < this.empActiveUntil;
  }

  triggerDrone(simTime) {
    if (!this.active || simTime < this.droneCooldownUntil) return false;
    this.droneActiveUntil = simTime + 9.0;
    this.droneCooldownUntil = simTime + 22.0;
    this.setComms('RECON DRONE ONLINE — LIVE DOPE & LEAD TAGGING ACTIVE (9s)', simTime, 3.8);
    return true;
  }

  triggerEmp(simTime) {
    if (!this.active || simTime < this.empCooldownUntil) return false;
    this.empActiveUntil = simTime + 4.5;
    this.empCooldownUntil = simTime + 26.0;
    this.empWaveOrigin = { time: simTime };
    this.setComms('EMP PULSE DETONATED — ALL HOSTILE VEHICLES IMMOBILIZED (4.5s)', simTime, 3.8);
    return true;
  }

  registerShot() {
    if (!this.active) return;
    this.shots += 1;
  }

  /**
   * Apply impact / damage (including AP-I armor penetration and HE-T blast splash).
   * Returns { killedUnits: [], damagedUnits: [], scoreAdded, hitAny }
   */
  applyImpact(impactResult, impactWx, impactWz, ammoSpec, simTime) {
    const killedUnits = [];
    const damagedUnits = [];
    let scoreAdded = 0;

    // 1. Direct hit damage
    const directTarget =
      impactResult.hit && impactResult.target && impactResult.target.type === 'convoy'
        ? impactResult.target
        : null;

    if (directTarget) {
      const dmg = ammoSpec.armorDmg || 1;
      directTarget.hp -= dmg;
      directTarget.hitFlash = 1.0;
      directTarget.hits += 1;
      damagedUnits.push(directTarget);
    }

    // 2. HE-T Blast Splash Radius (damages any unit within blastRadiusM of impact point!)
    if (ammoSpec.blastRadiusM > 0) {
      for (const u of this.units) {
        if (u === directTarget || !u.active) continue;
        const dist = Math.hypot(u.wx - impactWx, u.wz - impactWz);
        if (dist <= ammoSpec.blastRadiusM + u.widthM * 0.5) {
          u.hp -= 1;
          u.hitFlash = 1.0;
          u.hits += 1;
          damagedUnits.push(u);
        }
      }
    }

    // Evaluate kills
    if (damagedUnits.length > 0) {
      this.hits += 1;
      for (let i = this.units.length - 1; i >= 0; i--) {
        const u = this.units[i];
        if (u.hp <= 0) {
          this.units.splice(i, 1);
          this.kills += 1;
          this.streak += 1;
          this.bestStreak = Math.max(this.bestStreak, this.streak);
          const rangeBonus = Math.round(u.rangeM * 0.25);
          const streakMult = 1 + Math.min(1.0, (this.streak - 1) * 0.15);
          const pts = Math.round((u.points + rangeBonus) * streakMult);
          this.score += pts;
          scoreAdded += pts;
          killedUnits.push({ unit: u, pts });
        }
      }
    } else {
      this.streak = 0;
    }

    return {
      hitAny: damagedUnits.length > 0,
      killedUnits,
      damagedUnits,
      scoreAdded,
    };
  }

  /**
   * Tick convoy unit movement, spawning, breach detection, and wave progression.
   */
  tick(dt, simTime) {
    if (!this.active) return { breached: [], waveStarted: null, weatherShift: null, gameOver: false };

    const empFrozen = this.isEmpActive(simTime);
    const droneSlow = this.isDroneActive(simTime) ? 0.72 : 1.0;
    const speedFactor = empFrozen ? 0.0 : droneSlow;

    // 1. Spawn queued vehicles with staggered intervals
    if (this.waveQueue.length > 0 && simTime >= this.nextSpawnAt && this.units.length < 4) {
      const nextKind = this.waveQueue.shift();
      this.spawnUnit(nextKind, simTime);
      const interval = Math.max(2.6, 5.2 - this.wave * 0.35);
      this.nextSpawnAt = simTime + interval;
    }

    // 2. Move active units & detect sector breaches
    const breached = [];
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      if (u.hitFlash > 0) u.hitFlash = Math.max(0, u.hitFlash - dt * 2.0);

      u.speedMs = u.baseSpeedMs * speedFactor;
      u.vx = u.speedMs * u.dir;
      u.wx += u.vx * dt;

      const polar = worldToPolar(u.wx, u.wz);
      u.rangeM = polar.rangeM;
      u.azimuthDeg = polar.azimuthDeg;

      // Did unit cross the far extraction flank?
      const escapedFlank = (u.dir > 0 && u.wx >= u.exitWx) || (u.dir < 0 && u.wx <= u.exitWx);
      if (escapedFlank) {
        this.units.splice(i, 1);
        this.escaped += 1;
        this.streak = 0;
        this.integrity = Math.max(0, this.integrity - u.breachDmg);
        breached.push(u);
        this.setComms(`BREACH! ${u.id} (${u.label}) ESCAPED SECTOR (-${u.breachDmg}% INTEGRITY)`, simTime, 3.6);
      }
    }

    // 3. Check defeat
    if (this.integrity <= 0) {
      this.active = false;
      const isNewRecord = this.score > this.highScore;
      if (isNewRecord) {
        this.highScore = this.score;
        localStorage.setItem('br_hud_convoy_highscore', String(this.highScore));
      }
      return {
        breached,
        waveStarted: null,
        weatherShift: null,
        gameOver: true,
        summary: this.getSummary(isNewRecord),
      };
    }

    // 4. Wave progression & dynamic weather shift between waves
    let waveStarted = null;
    let weatherShift = null;
    if (this.waveQueue.length === 0 && this.units.length === 0) {
      if (!this.waitingNextWave) {
        this.waitingNextWave = true;
        this.waveClearPauseUntil = simTime + 2.8;
        const clearBonus = this.wave * 250;
        this.score += clearBonus;
        this.setComms(`WAVE ${String(this.wave).padStart(2, '0')} CLEARED! +${clearBonus} PTS · +2 HE-T ROUNDS`, simTime, 2.8);
      } else if (simTime >= this.waveClearPauseUntil) {
        const nextWave = this.wave + 1;
        this.setupWave(nextWave, simTime);
        waveStarted = nextWave;
        // Shift wind dynamically each wave!
        weatherShift = {
          windSpeedMs: Math.round((3 + Math.random() * 11) * 2) / 2,
          windDirDeg: Math.floor(Math.random() * 72) * 5,
        };
      }
    }

    return { breached, waveStarted, weatherShift, gameOver: false };
  }

  getSummary(isNewRecord = false) {
    const accuracy = this.shots > 0 ? (this.hits / this.shots) * 100 : 0;
    let rank = 'OVERWATCH ROOKIE';
    if (this.score >= 7500) rank = 'PHANTOM OVERLORD';
    else if (this.score >= 4800) rank = 'APEX INTERCEPTOR';
    else if (this.score >= 2600) rank = 'CONVOY HUNTER';
    else if (this.score >= 1200) rank = 'SECTOR GUARDIAN';

    return {
      mode: 'convoy',
      wave: this.wave,
      score: this.score,
      highScore: this.highScore,
      isNewRecord,
      hits: this.hits,
      kills: this.kills,
      escaped: this.escaped,
      shots: this.shots,
      accuracy,
      bestStreak: this.bestStreak,
      rank,
    };
  }
}
