// ============================================================================
// COUNTER-SNIPER DUEL MODE — BALLISTIC RADAR // TACTICAL HUD
// Stealth cat-and-mouse duel against a concealed AI sniper (420m–1120m).
// Hunt via brief ridge scope glints, acoustic gunshot triangulation cones,
// FLIR thermal heat signatures, and Recon Flares before the enemy zeros in!
// ============================================================================

import { polarToWorld } from './targets.js';

const ENEMY_CALLSIGNS = [
  'GHOST-01',
  'VIPER-02',
  'SPECTRE-03',
  'WRAITH-04',
  'PHANTOM-05',
  'ZERO-06',
  'REAPER-07',
];

export class CounterSniperDuel {
  constructor() {
    this.active = false;
    this.round = 1;
    this.playerHp = 100;
    this.score = 0;
    this.kills = 0;
    this.shots = 0;
    this.hits = 0;
    this.streak = 0;
    this.bestStreak = 0;

    // Concealed enemy sniper state
    this.enemy = null;
    this.enemyShotCount = 0; // Each shot walks closer to zeroing on player!
    this.nextGlintAt = 0;
    this.glintUntil = 0;
    this.nextEnemyShotAt = 0;
    this.enemyExposedUntil = 0; // Exposed when flared or hit/spotted

    // Acoustic triangulation clues (fading bearing cones + range rings)
    this.acousticClues = [];
    // Active Recon Flares illuminating terrain zones
    this.flares = [];
    this.flareCooldownUntil = 0;
    // Incoming enemy tracers flying toward player (0, 0)
    this.incomingTracers = [];

    // Comms banner
    this.commsText = '';
    this.commsUntil = 0;

    this.highScore = Number(localStorage.getItem('br_hud_duel_highscore') || '0');
  }

  start(simTime) {
    this.active = true;
    this.round = 1;
    this.playerHp = 100;
    this.score = 0;
    this.kills = 0;
    this.shots = 0;
    this.hits = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.acousticClues = [];
    this.flares = [];
    this.incomingTracers = [];
    this.flareCooldownUntil = 0;

    this.spawnEnemy(1, simTime);
    return this.enemy;
  }

  stop() {
    this.active = false;
    this.enemy = null;
    this.acousticClues = [];
    this.flares = [];
    this.incomingTracers = [];
  }

  setComms(text, simTime, duration = 3.8) {
    this.commsText = text;
    this.commsUntil = simTime + duration;
  }

  spawnEnemy(roundNum, simTime) {
    this.round = roundNum;
    this.enemyShotCount = 0;
    this.acousticClues = [];
    this.enemyExposedUntil = 0;

    // Enemy hides deeper and wider as rounds escalate
    const minRng = Math.min(680, 420 + (roundNum - 1) * 55);
    const maxRng = Math.min(1140, 780 + (roundNum - 1) * 85);
    const rangeM = Math.round(minRng + Math.random() * (maxRng - minRng));
    const azimuthDeg = Number((-25 + Math.random() * 50).toFixed(1));
    const pos = polarToWorld(rangeM, azimuthDeg);

    const callsign = ENEMY_CALLSIGNS[(roundNum - 1) % ENEMY_CALLSIGNS.length];

    this.enemy = {
      id: callsign,
      type: 'sniper',
      label: 'HOSTILE SNIPER',
      rangeM,
      azimuthDeg,
      wx: pos.wx,
      wz: pos.wz,
      vx: 0,
      vz: 0,
      widthM: 0.72,
      heightM: 0.95,
      active: true,
      popState: 1,
      hitFlash: 0,
      hits: 0,
      isChallengeTarget: false,
      spotted: false,
      relocatedCount: 0,
    };

    // Schedule first glint quickly so player has an immediate visual hook
    this.nextGlintAt = simTime + 1.4;
    this.glintUntil = 0;
    // First enemy ranging shot arrives ~6.5–8.5s after start
    this.nextEnemyShotAt = simTime + Math.max(4.8, 7.8 - roundNum * 0.45);

    this.setComms(
      `DUEL RND ${String(roundNum).padStart(2, '0')} — ${callsign} CONCEALED IN SECTOR. WATCH FOR GLINT, USE [V] FLIR OR [G] FLARE!`,
      simTime,
      4.8
    );
  }

  /**
   * Launch a Recon Illumination Flare at world coordinates (wx, wz).
   * Reveals the concealed enemy sniper if within flare radius (210m)!
   */
  deployFlare(wx, wz, simTime) {
    if (!this.active || simTime < this.flareCooldownUntil) return { deployed: false, revealed: false };

    const radiusM = 215;
    this.flareCooldownUntil = simTime + 10.5;
    this.flares.push({
      wx,
      wz,
      radiusM,
      createdAt: simTime,
      expiresAt: simTime + 8.0,
    });

    let revealed = false;
    if (this.enemy) {
      const dist = Math.hypot(this.enemy.wx - wx, this.enemy.wz - wz);
      if (dist <= radiusM) {
        revealed = true;
        this.enemy.spotted = true;
        this.enemyExposedUntil = Math.max(this.enemyExposedUntil, simTime + 8.5);
        this.setComms(
          `FLARE ILLUMINATION! ${this.enemy.id} EXPOSED AT ${Math.round(this.enemy.rangeM)}M — LOCK & ENGAGE!`,
          simTime,
          4.5
        );
      } else {
        this.setComms('FLARE DEPLOYED — NO HOSTILE HEAT IN ZONE. CHECK ACOUSTIC BEARING!', simTime, 3.2);
      }
    }

    return { deployed: true, revealed };
  }

  isEnemyVisible(simTime, opticTheme) {
    if (!this.enemy) return false;
    if (simTime < this.enemyExposedUntil) return true;
    // In FLIR thermal mode, enemy is faintly detectable if player already has at least 1 acoustic clue
    if (opticTheme === 'flir' && this.acousticClues.length > 0) return true;
    return false;
  }

  isGlinting(simTime) {
    return simTime < this.glintUntil;
  }

  registerShot() {
    if (!this.active) return;
    this.shots += 1;
  }

  /**
   * Evaluate player's shot against the concealed enemy sniper.
   * Near-misses (<25m) flush the sniper briefly (exposing them for 3.5s) or cause relocation!
   */
  registerImpact(impactResult, impactWx, impactWz, simTime) {
    if (!this.active || !this.enemy) return { killed: false, flushed: false };

    if (impactResult.hit && impactResult.target && impactResult.target.id === this.enemy.id) {
      this.hits += 1;
      this.kills += 1;
      this.streak += 1;
      this.bestStreak = Math.max(this.bestStreak, this.streak);

      // Bonus for eliminating enemy before they zero in + range bonus
      const stealthBonus = Math.max(0, (4 - this.enemyShotCount) * 140);
      const rangePts = Math.round(this.enemy.rangeM * 0.55);
      const pts = Math.round((350 + rangePts + stealthBonus) * (1 + (this.round - 1) * 0.2));
      this.score += pts;

      // Small medkit patch on clean kill
      this.playerHp = Math.min(100, this.playerHp + 15);

      const killedEnemy = this.enemy;
      this.spawnEnemy(this.round + 1, simTime);
      return { killed: true, killedEnemy, pts, nextEnemy: this.enemy };
    }

    // Check if shot landed close enough to suppress/expose the sniper!
    const distToEnemy = Math.hypot(impactWx - this.enemy.wx, impactWz - this.enemy.wz);
    if (distToEnemy <= 42) {
      this.enemyExposedUntil = Math.max(this.enemyExposedUntil, simTime + 4.0);
      this.enemy.spotted = true;
      // Delay enemy's next shot (suppressed!)
      this.nextEnemyShotAt = Math.max(this.nextEnemyShotAt, simTime + 4.2);
      this.setComms(
        `SUPPRESSION! ${this.enemy.id} FLUSHED AT ${Math.round(this.enemy.rangeM)}M — ADJUST DOPE & FINISH!`,
        simTime,
        3.5
      );
      return { killed: false, flushed: true };
    }

    this.streak = 0;
    return { killed: false, flushed: false };
  }

  /**
   * Tick enemy glint timing, acoustic triangulation shots, flare decay, and player hit check.
   */
  tick(dt, simTime) {
    if (!this.active || !this.enemy) {
      return { enemyFired: false, playerHit: false, glintStarted: false, gameOver: false };
    }

    let glintStarted = false;
    let enemyFired = false;
    let playerHit = false;
    let playerDmg = 0;

    if (this.enemy.hitFlash > 0) {
      this.enemy.hitFlash = Math.max(0, this.enemy.hitFlash - dt * 2);
    }

    // Expire old flares & acoustic clues
    this.flares = this.flares.filter((f) => simTime < f.expiresAt);
    this.acousticClues = this.acousticClues.filter((c) => simTime - c.createdAt < 18);

    // 1. Periodic optic glint flash on ridge (brief 0.55s specular flash)
    if (simTime >= this.nextGlintAt) {
      glintStarted = true;
      this.glintUntil = simTime + 0.65;
      this.nextGlintAt = simTime + 4.2 + Math.random() * 3.5;
    }

    // 2. Enemy sniper fires a ranging / lethal shot at player
    if (simTime >= this.nextEnemyShotAt) {
      enemyFired = true;
      this.enemyShotCount += 1;

      // Narrow acoustic triangulation cone with each enemy shot!
      const azSpreadDeg = Math.max(2.5, 11.5 - this.enemyShotCount * 2.6);
      const rngSpreadM = Math.max(45, 175 - this.enemyShotCount * 38);
      const noisyAz = this.enemy.azimuthDeg + (Math.random() - 0.5) * azSpreadDeg * 0.7;
      const noisyRng = Math.max(250, Math.min(1180, this.enemy.rangeM + (Math.random() - 0.5) * rngSpreadM * 0.7));

      this.acousticClues.push({
        createdAt: simTime,
        azDeg: noisyAz,
        azSpreadDeg,
        estRangeM: noisyRng,
        rngSpreadM,
        shotNum: this.enemyShotCount,
      });

      // Spawn incoming enemy tracer toward player origin (0, 0)
      const tof = this.enemy.rangeM / 780;
      // Lateral miss narrows with each shot: Shot 1 (~45m), Shot 2 (~16m), Shot 3+ -> DANGER!
      const isDirectThreat = this.enemyShotCount >= 3 || (this.enemyShotCount === 2 && this.round >= 3);
      const missX = isDirectThreat ? (Math.random() - 0.5) * 6 : (Math.random() < 0.5 ? -1 : 1) * (16 + Math.random() * 32);

      this.incomingTracers.push({
        startWx: this.enemy.wx,
        startWz: this.enemy.wz,
        endWx: missX,
        endWz: 0,
        fireTime: simTime,
        tof,
        lethal: isDirectThreat,
      });

      const nextInterval = Math.max(5.0, 9.2 - this.round * 0.5);
      this.nextEnemyShotAt = simTime + nextInterval;

      this.setComms(
        `INCOMING FIRE! ACOUSTIC BEARING ${noisyAz >= 0 ? '+' : ''}${noisyAz.toFixed(0)}° // EST ${Math.round(noisyRng)}M (±${Math.round(
          rngSpreadM
        )}M)`,
        simTime,
        3.8
      );
    }

    // 3. Resolve incoming tracers reaching player firing position
    for (let i = this.incomingTracers.length - 1; i >= 0; i--) {
      const tr = this.incomingTracers[i];
      if (simTime - tr.fireTime >= tr.tof) {
        this.incomingTracers.splice(i, 1);
        if (tr.lethal) {
          playerHit = true;
          playerDmg = 34;
          this.playerHp = Math.max(0, this.playerHp - playerDmg);
          this.setComms(`WARNING! COUNTER-SNIPER HIT OUR POSITION (-${playerDmg}% HP)!`, simTime, 3.2);
        }
      }
    }

    // 4. Check defeat
    if (this.playerHp <= 0) {
      this.active = false;
      const isNewRecord = this.score > this.highScore;
      if (isNewRecord) {
        this.highScore = this.score;
        localStorage.setItem('br_hud_duel_highscore', String(this.highScore));
      }
      return {
        enemyFired,
        playerHit,
        playerDmg,
        glintStarted,
        gameOver: true,
        summary: this.getSummary(isNewRecord),
      };
    }

    return { enemyFired, playerHit, playerDmg, glintStarted, gameOver: false };
  }

  getSummary(isNewRecord = false) {
    const accuracy = this.shots > 0 ? (this.hits / this.shots) * 100 : 0;
    let rank = 'COUNTER-SNIPER';
    if (this.score >= 5200) rank = 'WHITE FEATHER';
    else if (this.score >= 3200) rank = 'GHOST HUNTER';
    else if (this.score >= 1600) rank = 'SHADOW RECON';
    else if (this.score >= 600) rank = 'FIELD SPOTTER';

    return {
      mode: 'duel',
      round: this.round,
      score: this.score,
      highScore: this.highScore,
      isNewRecord,
      hits: this.hits,
      kills: this.kills,
      shots: this.shots,
      accuracy,
      bestStreak: this.bestStreak,
      rank,
    };
  }
}
