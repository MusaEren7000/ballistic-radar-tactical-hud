// ============================================================================
// TARGETS & TACTICAL CHALLENGE SYSTEM — BALLISTIC RADAR // TACTICAL HUD
// Manages static steel plates, reactive pop-up targets, patrolling vehicles,
// downrange wind flags, hit evaluation, and timed Tactical Challenge rounds.
// ============================================================================

export function polarToWorld(rangeM, azimuthDeg) {
  const rad = (azimuthDeg * Math.PI) / 180;
  return {
    wx: rangeM * Math.sin(rad),
    wz: rangeM * Math.cos(rad),
  };
}

export function worldToPolar(wx, wz) {
  const rangeM = Math.hypot(wx, wz);
  const azimuthDeg = (Math.atan2(wx, wz) * 180) / Math.PI;
  return { rangeM, azimuthDeg };
}

/**
 * Downrange wind vane / wind flag positions distributed across the tactical range.
 */
export function createWindFlags() {
  return [
    { id: 'WF-200L', rangeM: 200, azimuthDeg: -22, phase: 0.2, gustScale: 0.94 },
    { id: 'WF-200R', rangeM: 200, azimuthDeg: 22, phase: 1.5, gustScale: 1.03 },
    { id: 'WF-500L', rangeM: 500, azimuthDeg: -24, phase: 2.3, gustScale: 1.08 },
    { id: 'WF-500R', rangeM: 500, azimuthDeg: 24, phase: 3.1, gustScale: 0.96 },
    { id: 'WF-800L', rangeM: 800, azimuthDeg: -23, phase: 0.9, gustScale: 1.12 },
    { id: 'WF-800R', rangeM: 800, azimuthDeg: 23, phase: 4.2, gustScale: 1.04 },
    { id: 'WF-1100C', rangeM: 1100, azimuthDeg: 0, phase: 5.0, gustScale: 1.15 },
  ].map((f) => ({ ...f, ...polarToWorld(f.rangeM, f.azimuthDeg) }));
}

/**
 * Create the default tactical range target layout (Free Range mode).
 * Target sizes (widthM, heightM) reflect realistic military steel plates,
 * IPSC/E-type pop-up silhouettes, and armored tactical vehicles.
 */
export function createDefaultTargets() {
  const specs = [
    // Static Steel Plates / Gongs
    { id: 'ST-01', type: 'steel', label: 'STEEL GONG', rangeM: 150, azimuthDeg: -10, widthM: 0.45, heightM: 0.55 },
    { id: 'ST-02', type: 'steel', label: 'IPSC STEEL', rangeM: 300, azimuthDeg: 8, widthM: 0.50, heightM: 0.85 },
    { id: 'ST-03', type: 'steel', label: 'TORSO STEEL', rangeM: 500, azimuthDeg: -13, widthM: 0.60, heightM: 1.00 },
    { id: 'ST-04', type: 'steel', label: 'HEAVY PLATE', rangeM: 750, azimuthDeg: 11, widthM: 0.78, heightM: 1.15 },
    { id: 'ST-05', type: 'steel', label: 'ELR GONG', rangeM: 1000, azimuthDeg: -6, widthM: 0.95, heightM: 1.25 },
    { id: 'ST-06', type: 'steel', label: 'EXTREME STEEL', rangeM: 1150, azimuthDeg: 5, widthM: 1.15, heightM: 1.40 },

    // Pop-Up Tactical Silhouettes
    { id: 'PU-01', type: 'popup', label: 'POP-UP ALPHA', rangeM: 220, azimuthDeg: 15, widthM: 0.55, heightM: 1.05, cycleSec: 9.5, phase: 0.0 },
    { id: 'PU-02', type: 'popup', label: 'POP-UP BRAVO', rangeM: 400, azimuthDeg: -3, widthM: 0.60, heightM: 1.10, cycleSec: 11.0, phase: 2.8 },
    { id: 'PU-03', type: 'popup', label: 'POP-UP CHARLIE', rangeM: 640, azimuthDeg: -16, widthM: 0.70, heightM: 1.20, cycleSec: 12.5, phase: 5.5 },
    { id: 'PU-04', type: 'popup', label: 'POP-UP DELTA', rangeM: 880, azimuthDeg: 14, widthM: 0.85, heightM: 1.30, cycleSec: 14.0, phase: 1.4 },

    // Moving Armored Vehicles (patrol laterally at fixed downrange depth)
    {
      id: 'MV-01',
      type: 'vehicle',
      label: 'PATROL SUV',
      wzFixed: 460,
      wxMin: -160,
      wxMax: 160,
      wx: -90,
      speedMs: 7.5, // ~27 km/h
      dir: 1,
      widthM: 3.4,
      heightM: 1.75,
    },
    {
      id: 'MV-02',
      type: 'vehicle',
      label: 'APC CONVOY',
      wzFixed: 830,
      wxMin: -260,
      wxMax: 260,
      wx: 120,
      speedMs: 10.5, // ~38 km/h
      dir: -1,
      widthM: 4.8,
      heightM: 2.25,
    },
  ];

  return specs.map((spec) => {
    if (spec.type === 'vehicle') {
      const polar = worldToPolar(spec.wx, spec.wzFixed);
      return {
        ...spec,
        wz: spec.wzFixed,
        rangeM: polar.rangeM,
        azimuthDeg: polar.azimuthDeg,
        vx: spec.speedMs * spec.dir,
        vz: 0,
        active: true,
        popState: 1, // 1 = up/exposed, 0 = down
        hitFlash: 0,
        hits: 0,
        respawnTimer: 0,
        isChallengeTarget: false,
      };
    }

    const pos = polarToWorld(spec.rangeM, spec.azimuthDeg);
    return {
      ...spec,
      wx: pos.wx,
      wz: pos.wz,
      vx: 0,
      vz: 0,
      active: true,
      popState: 1,
      hitFlash: 0,
      hits: 0,
      respawnTimer: 0,
      isChallengeTarget: false,
    };
  });
}

/**
 * Update dynamic target positions, pop-up animations, and hit-flash decay.
 */
export function updateTargets(targets, dt, simTime, challengeActive) {
  for (const t of targets) {
    if (t.hitFlash > 0) {
      t.hitFlash = Math.max(0, t.hitFlash - dt * 1.9);
    }

    if (t.type === 'vehicle') {
      t.wx += t.vx * dt;
      if (t.wx >= t.wxMax) {
        t.wx = t.wxMax;
        t.dir = -1;
        t.vx = -t.speedMs;
      } else if (t.wx <= t.wxMin) {
        t.wx = t.wxMin;
        t.dir = 1;
        t.vx = t.speedMs;
      }
      const polar = worldToPolar(t.wx, t.wz);
      t.rangeM = polar.rangeM;
      t.azimuthDeg = polar.azimuthDeg;
    }

    if (t.type === 'popup') {
      if (t.respawnTimer > 0) {
        // Knocked down after hit; smoothly stay down until reset
        t.respawnTimer -= dt;
        t.popState = Math.max(0, t.popState - dt * 5.0);
        t.active = false;
        if (t.respawnTimer <= 0) {
          t.active = true;
        }
      } else if (challengeActive) {
        // In Challenge mode, only the assigned challenge target stays raised
        const wantUp = t.isChallengeTarget ? 1 : 0.18;
        t.popState += (wantUp - t.popState) * Math.min(1, dt * 6);
        t.active = t.isChallengeTarget;
      } else {
        // Free Range mode: periodic realistic pop-up cycle (up 72% of cycle)
        const cyclePos = ((simTime + t.phase) % t.cycleSec) / t.cycleSec;
        const isUp = cyclePos < 0.72;
        const targetState = isUp ? 1 : 0;
        t.popState += (targetState - t.popState) * Math.min(1, dt * 5.5);
        t.active = t.popState > 0.45;
      }
    }
  }
}

/**
 * Compute target's cross-range velocity (m/s, positive = moving right from shooter's view)
 * for accurate moving-target lead computation.
 */
export function getTargetCrossSpeedMs(target) {
  if (!target || (target.type !== 'vehicle' && target.type !== 'convoy')) return 0;
  // Unit vector perpendicular-right to shooter-to-target line
  const rad = (target.azimuthDeg * Math.PI) / 180;
  const rx = Math.cos(rad);
  const rz = -Math.sin(rad);
  return target.vx * rx + target.vz * rz;
}

/**
 * Evaluate whether a projectile arriving at (impactWx, impactWz) with vertical offset `impactY`
 * relative to aimpoint hits any active target!
 * We evaluate against the intended target first (if shot was aimed near it), then scan all targets.
 */
export function evaluateShotImpact(shot, targets) {
  // Shot aimed at (aimRangeM, aimAzimuthDeg).
  // Lateral deviation `impactX` is perpendicular to the aim azimuth!
  const aimRad = (shot.aimAzimuthDeg * Math.PI) / 180;
  const fwdX = Math.sin(aimRad);
  const fwdZ = Math.cos(aimRad);
  const rightX = Math.cos(aimRad);
  const rightZ = -Math.sin(aimRad);

  // Target-plane crossing position in world coords
  const planeWx = shot.aimRangeM * fwdX + shot.impactX * rightX;
  const planeWz = shot.aimRangeM * fwdZ + shot.impactX * rightZ;

  // Ground-projected visual impact point for misses
  const visualWx = shot.visualRangeM * fwdX + shot.impactX * rightX;
  const visualWz = shot.visualRangeM * fwdZ + shot.impactX * rightZ;

  // Check every active target to see if the round intersects its silhouette hitbox
  let bestHit = null;
  let nearestTarget = null;
  let nearestDist = Infinity;

  for (const t of targets) {
    if (!t.active) continue;

    // Distance along aim line vs target depth
    const dx = planeWx - t.wx;
    const dz = planeWz - t.wz;
    const radialDist = Math.hypot(dx, dz);

    if (radialDist < nearestDist) {
      nearestDist = radialDist;
      nearestTarget = t;
    }

    // Check if the shot was aimed at approximately this target's range (within ±35m depth corridor)
    const rangeDiff = Math.abs(shot.aimRangeM - t.rangeM);
    if (rangeDiff > 45) continue;

    // Project lateral offset of the round relative to the target's CURRENT center at impact time!
    // Crucial for moving vehicles: if the vehicle moved while the bullet was in flight,
    // `planeWx - t.wx` naturally accounts for whether the shooter led the target properly!
    const tRad = (t.azimuthDeg * Math.PI) / 180;
    const tRightX = Math.cos(tRad);
    const tRightZ = -Math.sin(tRad);
    const lateralErrM = (planeWx - t.wx) * tRightX + (planeWz - t.wz) * tRightZ;
    const verticalErrM = shot.impactY;

    // Playable yet authentic tactical silhouette hitbox (rewards proper Elevation & Windage DOPE
    // while forgiving slight live wind-gust jitter during flight)
    const halfW = Math.max(0.45, t.widthM * 0.72);
    const halfH = Math.max(0.55, t.heightM * 0.72);

    // Elliptical/rectangular hybrid hit check
    const inBox = Math.abs(lateralErrM) <= halfW && Math.abs(verticalErrM) <= halfH;
    if (inBox) {
      const centerErrM = Math.hypot(lateralErrM, verticalErrM);
      if (!bestHit || centerErrM < bestHit.centerErrM) {
        bestHit = {
          target: t,
          lateralErrM,
          verticalErrM,
          centerErrM,
          impactWx: t.wx + lateralErrM * tRightX,
          impactWz: t.wz + lateralErrM * tRightZ,
        };
      }
    }
  }

  if (bestHit) {
    return {
      hit: true,
      target: bestHit.target,
      lateralErrM: bestHit.lateralErrM,
      verticalErrM: bestHit.verticalErrM,
      centerErrM: bestHit.centerErrM,
      impactWx: bestHit.impactWx,
      impactWz: bestHit.impactWz,
    };
  }

  // Miss: calculate error relative to locked/aimed target if available, else raw offset
  let refTarget = shot.lockedTargetId
    ? targets.find((t) => t.id === shot.lockedTargetId)
    : nearestTarget && nearestDist < 80
    ? nearestTarget
    : null;

  let lateralErrM = shot.impactX;
  let verticalErrM = shot.impactY;
  if (refTarget) {
    const tRad = (refTarget.azimuthDeg * Math.PI) / 180;
    const tRightX = Math.cos(tRad);
    const tRightZ = -Math.sin(tRad);
    lateralErrM = (planeWx - refTarget.wx) * tRightX + (planeWz - refTarget.wz) * tRightZ;
  }

  return {
    hit: false,
    target: refTarget,
    lateralErrM,
    verticalErrM,
    centerErrM: Math.hypot(lateralErrM, verticalErrM),
    impactWx: visualWx,
    impactWz: visualWz,
  };
}

// ============================================================================
// TACTICAL CHALLENGE MODE CONTROLLER
// ============================================================================
export class TacticalChallenge {
  constructor() {
    this.active = false;
    this.durationSec = 75;
    this.timeLeft = 75;
    this.score = 0;
    this.hits = 0;
    this.shots = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.currentTarget = null;
    this.targetSpawnTime = 0;
    this.shotsOnCurrentTarget = 0;
    this.engagementTimes = [];
    this.lastWarningSec = 11;
    this.highScore = Number(localStorage.getItem('br_hud_highscore') || '0');
  }

  start(targets, simTime, platform) {
    this.active = true;
    this.timeLeft = this.durationSec;
    this.score = 0;
    this.hits = 0;
    this.shots = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.engagementTimes = [];
    this.lastWarningSec = 11;

    // Clear challenge flags
    targets.forEach((t) => {
      t.isChallengeTarget = false;
      t.respawnTimer = 0;
      t.active = true;
      t.popState = 1;
    });

    return this.spawnNextTarget(targets, simTime, platform, null);
  }

  stop(targets) {
    this.active = false;
    this.currentTarget = null;
    targets.forEach((t) => {
      t.isChallengeTarget = false;
      t.active = true;
      t.popState = 1;
    });
  }

  spawnNextTarget(targets, simTime, platform, previousId) {
    // Filter targets within sensible range for selected caliber (e.g., 9mm <= 320m)
    const maxCap = Math.max(320, Math.min(1200, (platform?.effectiveRange || 1000) + 150));
    let pool = targets.filter((t) => t.rangeM <= maxCap && t.id !== previousId);
    if (pool.length === 0) pool = targets.filter((t) => t.id !== previousId);
    if (pool.length === 0) pool = targets;

    const chosen = pool[Math.floor(Math.random() * pool.length)];

    targets.forEach((t) => {
      t.isChallengeTarget = t.id === chosen.id;
      if (t.type === 'popup') {
        t.respawnTimer = 0;
        t.active = t.isChallengeTarget;
      }
    });

    this.currentTarget = chosen;
    this.targetSpawnTime = simTime;
    this.shotsOnCurrentTarget = 0;
    return chosen;
  }

  registerShot() {
    if (!this.active) return;
    this.shots += 1;
    this.shotsOnCurrentTarget += 1;
  }

  registerImpact(impactResult, targets, simTime, platform) {
    if (!this.active || !this.currentTarget) return null;

    if (impactResult.hit && impactResult.target && impactResult.target.id === this.currentTarget.id) {
      const engageSec = Math.max(0.2, simTime - this.targetSpawnTime);
      this.engagementTimes.push(engageSec);
      this.hits += 1;
      this.streak += 1;
      this.bestStreak = Math.max(this.bestStreak, this.streak);

      // Score formula: base + range difficulty + speed bonus + first-round hit + moving vehicle bonus + streak multiplier
      const basePts = 100;
      const rangePts = Math.round(this.currentTarget.rangeM * 0.35);
      const speedPts = Math.max(0, Math.round((12 - engageSec) * 18));
      const firstRoundBonus = this.shotsOnCurrentTarget === 1 ? 120 : 0;
      const movingBonus = this.currentTarget.type === 'vehicle' ? 160 : 0;
      const streakMult = 1 + Math.min(1.0, (this.streak - 1) * 0.15);

      const awarded = Math.round((basePts + rangePts + speedPts + firstRoundBonus + movingBonus) * streakMult);
      this.score += awarded;

      // Small time reward for rapid hits (+2s on first-round hit)
      if (firstRoundBonus > 0) {
        this.timeLeft = Math.min(this.durationSec, this.timeLeft + 2.0);
      }

      const prevId = this.currentTarget.id;
      const nextTarget = this.spawnNextTarget(targets, simTime, platform, prevId);

      return {
        type: 'priority_hit',
        awarded,
        engageSec,
        firstRound: firstRoundBonus > 0,
        nextTarget,
      };
    }

    // Missed priority target resets streak
    if (!impactResult.hit || impactResult.target?.id !== this.currentTarget.id) {
      this.streak = 0;
    }
    return { type: 'miss' };
  }

  tick(dt) {
    if (!this.active) return { finished: false, warningBeep: false };
    this.timeLeft = Math.max(0, this.timeLeft - dt);

    let warningBeep = false;
    const secCeil = Math.ceil(this.timeLeft);
    if (secCeil <= 10 && secCeil > 0 && secCeil < this.lastWarningSec) {
      this.lastWarningSec = secCeil;
      warningBeep = true;
    }

    if (this.timeLeft <= 0) {
      this.active = false;
      const isNewRecord = this.score > this.highScore;
      if (isNewRecord) {
        this.highScore = this.score;
        localStorage.setItem('br_hud_highscore', String(this.highScore));
      }
      return { finished: true, warningBeep: false, summary: this.getSummary(isNewRecord) };
    }
    return { finished: false, warningBeep };
  }

  getSummary(isNewRecord = false) {
    const accuracy = this.shots > 0 ? (this.hits / this.shots) * 100 : 0;
    const avgEngage =
      this.engagementTimes.length > 0
        ? this.engagementTimes.reduce((a, b) => a + b, 0) / this.engagementTimes.length
        : 0;

    let rank = 'RECRUIT';
    if (this.score >= 3800) rank = 'TIER-1 SNIPER';
    else if (this.score >= 2500) rank = 'MASTER MARKSMAN';
    else if (this.score >= 1500) rank = 'SHARPSHOOTER';
    else if (this.score >= 700) rank = 'QUALIFIED DM';

    return {
      score: this.score,
      highScore: this.highScore,
      isNewRecord,
      hits: this.hits,
      shots: this.shots,
      accuracy,
      bestStreak: this.bestStreak,
      avgEngage,
      rank,
    };
  }
}
