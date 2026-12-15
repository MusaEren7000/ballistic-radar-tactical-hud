// ============================================================================
// BALLISTIC PHYSICS ENGINE — BALLISTIC RADAR // TACTICAL HUD
// Realistic 3D point-mass trajectory integrator with atmospheric modeling,
// Mach-dependent G1/G7 drag curves, zeroing solver, and moving-target lead.
// ============================================================================

export const GRAVITY = 9.80665; // m/s^2
export const MIL_TO_RAD = 0.001; // 1 mrad = 0.001 rad
export const MOA_TO_RAD = (Math.PI / 180) / 60; // 1 arcminute in radians
export const RAD_TO_MIL = 1000;
export const RAD_TO_MOA = 1 / MOA_TO_RAD;
export const MIL_TO_MOA = RAD_TO_MOA / RAD_TO_MIL; // ~3.43775 MOA per MIL
export const MOA_TO_MIL = 1 / MIL_TO_MOA;

// Scope height over bore in meters (typical tactical rifle optic mount ~4.5 cm)
export const SIGHT_HEIGHT_M = 0.045;

export const PLATFORMS = {
  '308win': {
    id: '308win',
    name: '.308 Win',
    designation: '7.62×51mm NATO // M118LR 175gr',
    shortLabel: '.308 WIN',
    muzzleVelocity: 792, // m/s
    massKg: 0.01134, // 175 grain
    grain: 175,
    bc: 0.243, // G7 BC
    dragModel: 'G7',
    inherentMoa: 0.72, // realistic precision bolt/DMR rifle dispersion
    effectiveRange: 1000,
    caliberMm: 7.62,
    audioProfile: 'rifle308',
    recoilImpulse: 1.0,
    tracerColor: '#00F0FF',
  },
  '338lm': {
    id: '338lm',
    name: '.338 Lapua',
    designation: '8.6×70mm // 250gr Scenar ELR',
    shortLabel: '.338 LM',
    muzzleVelocity: 905, // m/s
    massKg: 0.0162, // 250 grain
    grain: 250,
    bc: 0.330, // G7 BC
    dragModel: 'G7',
    inherentMoa: 0.48,
    effectiveRange: 1200,
    caliberMm: 8.58,
    audioProfile: 'magnum338',
    recoilImpulse: 1.45,
    tracerColor: '#7DF9FF',
  },
  '65cm': {
    id: '65cm',
    name: '6.5 Creedmoor',
    designation: '6.5×48mm // 140gr ELD-M',
    shortLabel: '6.5 CM',
    muzzleVelocity: 826, // m/s
    massKg: 0.00907, // 140 grain
    grain: 140,
    bc: 0.326, // G7 BC
    dragModel: 'G7',
    inherentMoa: 0.55,
    effectiveRange: 1150,
    caliberMm: 6.72,
    audioProfile: 'rifle65',
    recoilImpulse: 0.85,
    tracerColor: '#00F0FF',
  },
  '556nato': {
    id: '556nato',
    name: '5.56×45mm',
    designation: '5.56 NATO // Mk262 Mod1 77gr',
    shortLabel: '5.56 NATO',
    muzzleVelocity: 838, // m/s
    massKg: 0.00499, // 77 grain
    grain: 77,
    bc: 0.190, // G7 BC
    dragModel: 'G7',
    inherentMoa: 1.15,
    effectiveRange: 700,
    caliberMm: 5.56,
    audioProfile: 'carbine556',
    recoilImpulse: 0.55,
    tracerColor: '#4DFFFF',
  },
  '9mm': {
    id: '9mm',
    name: '9×19mm',
    designation: '9mm Para // 124gr NATO FMJ',
    shortLabel: '9MM PARA',
    muzzleVelocity: 355, // m/s
    massKg: 0.00804, // 124 grain
    grain: 124,
    bc: 0.145, // G1 BC
    dragModel: 'G1',
    inherentMoa: 3.2,
    effectiveRange: 250,
    caliberMm: 9.0,
    audioProfile: 'pistol9mm',
    recoilImpulse: 0.35,
    tracerColor: '#FFB020',
  },
};

export const AMMO_TYPES = {
  match: {
    id: 'match',
    short: 'MATCH',
    name: 'FMJ Match',
    desc: 'Hoogste precisie · standaard ballistiek',
    velMult: 1.0,
    bcMult: 1.0,
    moaMult: 1.0,
    armorDmg: 1,
    blastRadiusM: 0,
    tracerColor: null, // use platform default
  },
  api: {
    id: 'api',
    short: 'AP-I',
    name: 'Armor-Piercing Incendiary',
    desc: '+5% MV · 2x pantserdoorboring (1-shot APC)',
    velMult: 1.05,
    bcMult: 0.98,
    moaMult: 1.25,
    armorDmg: 2,
    blastRadiusM: 0,
    tracerColor: '#FFFFFF',
  },
  het: {
    id: 'het',
    short: 'HE-T',
    name: 'High-Explosive Tracer',
    desc: 'Explosieve inslag (18m splash radius) · 2x schade',
    velMult: 0.94,
    bcMult: 0.92,
    moaMult: 1.45,
    armorDmg: 2,
    blastRadiusM: 18,
    tracerColor: '#FF6B2B',
  },
  sub: {
    id: 'sub',
    short: 'SUB',
    name: 'Subsonic Stealth',
    desc: 'Stil (315 m/s) · extreme kogelval',
    velMult: 1.0, // clamped directly to <= 315 m/s
    maxVelocity: 315,
    bcMult: 0.92,
    moaMult: 1.15,
    armorDmg: 1,
    blastRadiusM: 0,
    tracerColor: '#7B61FF',
  },
};

export function getEffectivePlatform(platformId, ammoId = 'match') {
  const base = PLATFORMS[platformId] || PLATFORMS['308win'];
  const ammo = AMMO_TYPES[ammoId] || AMMO_TYPES.match;
  if (ammo.id === 'match') return { ...base, ammo };

  const mv = ammo.maxVelocity
    ? Math.min(base.muzzleVelocity, ammo.maxVelocity)
    : Math.round(base.muzzleVelocity * ammo.velMult);

  return {
    ...base,
    id: `${base.id}_${ammo.id}`,
    baseId: base.id,
    muzzleVelocity: mv,
    bc: Number((base.bc * ammo.bcMult).toFixed(3)),
    inherentMoa: Number((base.inherentMoa * ammo.moaMult).toFixed(2)),
    tracerColor: ammo.tracerColor || base.tracerColor,
    ammo,
  };
}

// Standard ICAO sea-level atmosphere (15°C, 1013.25 hPa, 0% RH)
const STD_AIR_DENSITY = 1.225; // kg/m^3

// Mach-indexed G7 standard projectile drag function (Cd_G7 vs Mach)
const G7_TABLE = [
  [0.0, 0.1198],
  [0.4, 0.1197],
  [0.7, 0.1205],
  [0.85, 0.1306],
  [0.925, 0.1670],
  [0.975, 0.2850],
  [1.025, 0.3980],
  [1.10, 0.4050],
  [1.25, 0.3880],
  [1.50, 0.3500],
  [1.80, 0.3120],
  [2.20, 0.2740],
  [2.60, 0.2460],
  [3.00, 0.2240],
  [3.50, 0.2030],
];

// Mach-indexed G1 standard projectile drag function (Cd_G1 vs Mach)
const G1_TABLE = [
  [0.0, 0.2629],
  [0.4, 0.2558],
  [0.7, 0.2413],
  [0.85, 0.2555],
  [0.95, 0.3620],
  [1.025, 0.5620],
  [1.15, 0.6280],
  [1.35, 0.6120],
  [1.60, 0.5750],
  [2.00, 0.5200],
  [2.50, 0.4700],
  [3.20, 0.4200],
];

function interpolateTable(table, mach) {
  if (mach <= table[0][0]) return table[0][1];
  const last = table[table.length - 1];
  if (mach >= last[0]) return last[1];
  for (let i = 0; i < table.length - 1; i++) {
    const [m0, cd0] = table[i];
    const [m1, cd1] = table[i + 1];
    if (mach >= m0 && mach <= m1) {
      const t = (mach - m0) / (m1 - m0);
      return cd0 + t * (cd1 - cd0);
    }
  }
  return last[1];
}

/**
 * Compute moist air atmospheric properties from temperature (°C),
 * barometric pressure (hPa), and relative humidity (0..100%).
 */
export function computeAtmosphere(tempC, pressureHPa, humidityPct) {
  const T = tempC + 273.15; // Kelvin
  const P = pressureHPa * 100; // Pascals
  const rh = Math.max(0, Math.min(100, humidityPct)) / 100;

  // Tetens formula for saturation vapor pressure (Pa)
  const es = 610.78 * Math.exp((17.27 * tempC) / (tempC + 237.3));
  const pv = rh * es;
  const pd = Math.max(1000, P - pv);

  // Ideal gas constants for dry air & water vapor
  const Rd = 287.058;
  const Rv = 461.495;
  const airDensity = pd / (Rd * T) + pv / (Rv * T);

  // Speed of sound in air (m/s) with minor humidity adjustment
  const speedOfSound = Math.sqrt(1.4 * Rd * T) * (1 + 0.0016 * rh * (es / P));

  // Approximate density altitude (meters) relative to ISA
  const densityRatio = airDensity / STD_AIR_DENSITY;
  const densityAltitudeM = 44330 * (1 - Math.pow(Math.max(0.2, densityRatio), 0.234969));

  return {
    airDensity,
    densityRatio,
    speedOfSound,
    densityAltitudeM,
  };
}

/**
 * Compute wind components relative to a shot azimuth (degrees, 0 = North / downrange,
 * clockwise positive; windDirDeg is the direction wind blows FROM, meteorological convention).
 * Returns:
 * - headwind: m/s pushing AGAINST bullet (positive = headwind, negative = tailwind)
 * - crosswind: m/s pushing bullet RIGHT (+X) (positive = wind from left pushing right)
 */
export function computeWindComponents(windSpeedMs, windFromDeg, shotAzimuthDeg = 0) {
  // Angle between wind source direction and downrange shot vector
  // If windFromDeg === shotAzimuthDeg -> pure headwind (+headwind)
  // If windFromDeg === shotAzimuthDeg - 90 (from left) -> blows right (+crosswind)
  const relRad = ((windFromDeg - shotAzimuthDeg) * Math.PI) / 180;
  const headwind = windSpeedMs * Math.cos(relRad);
  const crosswind = -windSpeedMs * Math.sin(relRad);
  return { headwind, crosswind };
}

/**
 * Compute aerodynamic retardation (m/s^2) along velocity vector.
 * Uses standard ballistic coefficient conversion:
 *   a_drag = (rho / rho_0) * Cd(M) * v_rel^2 / (BC * k_model)
 * Calibrated against JBM / Litz ballistic tables for G7 & G1.
 */
function dragDecelFactor(speedRel, platform, atmo) {
  const mach = speedRel / atmo.speedOfSound;
  const table = platform.dragModel === 'G7' ? G7_TABLE : G1_TABLE;
  const cd = interpolateTable(table, mach);
  // Empirical ballistic constant converting imperial lb/in^2 BC into SI drag deceleration
  // Calibrated so .308 175gr G7=0.243 @ 792m/s drops ~4.15 MIL @ 600m & ~10.8 MIL @ 1000m (zero 100m)
  // and .338 LM 250gr G7=0.330 @ 905m/s drops ~2.8 MIL @ 600m & ~7.1 MIL @ 1000m.
  const kModel = platform.dragModel === 'G7' ? 1820 : 1920;
  return (atmo.densityRatio * cd * speedRel) / (platform.bc * kModel);
}

/**
 * Integrate a 3D trajectory in target-aligned coordinates:
 *  z = downrange distance (m)
 *  y = vertical height above line-of-sight (m), starts at -SIGHT_HEIGHT_M
 *  x = lateral displacement (m, positive = right)
 *
 * Returns sampled trajectory points and final state at targetRangeM (or ground hit).
 */
export function simulateTrajectory({
  platform,
  atmo,
  windSpeedMs,
  windFromDeg,
  shotAzimuthDeg = 0,
  boreElevRad = 0,
  boreWindRad = 0,
  maxRangeM = 1250,
  stopAtRangeM = null,
  dt = 0.004,
  recordSamples = false,
}) {
  const { headwind, crosswind } = computeWindComponents(windSpeedMs, windFromDeg, shotAzimuthDeg);

  // Air velocity vector in projectile frame:
  // Headwind flows in -z; crosswind pushing right flows in +x
  const wZ = -headwind;
  const wX = crosswind;
  const wY = 0;

  let z = 0;
  let y = -SIGHT_HEIGHT_M;
  let x = 0;

  const v0 = platform.muzzleVelocity;
  const cosE = Math.cos(boreElevRad);
  let vz = v0 * cosE * Math.cos(boreWindRad);
  let vx = v0 * cosE * Math.sin(boreWindRad);
  let vy = v0 * Math.sin(boreElevRad);
  let t = 0;

  const samples = recordSamples ? [{ t, x, y, z, v: v0 }] : null;
  let nextSampleZ = 20;

  const targetZ = stopAtRangeM !== null ? stopAtRangeM : maxRangeM;
  const maxTime = 6.0;

  function deriv(svx, svy, svz) {
    const rvx = svx - wX;
    const rvy = svy - wY;
    const rvz = svz - wZ;
    const vRel = Math.sqrt(rvx * rvx + rvy * rvy + rvz * rvz);
    const k = dragDecelFactor(vRel, platform, atmo);
    return {
      ax: -k * rvx,
      ay: -k * rvy - GRAVITY,
      az: -k * rvz,
    };
  }

  let prev = { t, x, y, z, vx, vy, vz };

  while (z < targetZ && t < maxTime && vz > 5 && y > -180) {
    prev = { t, x, y, z, vx, vy, vz };

    // RK4 integration step
    const k1 = deriv(vx, vy, vz);
    const k2 = deriv(vx + 0.5 * dt * k1.ax, vy + 0.5 * dt * k1.ay, vz + 0.5 * dt * k1.az);
    const k3 = deriv(vx + 0.5 * dt * k2.ax, vy + 0.5 * dt * k2.ay, vz + 0.5 * dt * k2.az);
    const k4 = deriv(vx + dt * k3.ax, vy + dt * k3.ay, vz + dt * k3.az);

    const dvx = (dt / 6) * (k1.ax + 2 * k2.ax + 2 * k3.ax + k4.ax);
    const dvy = (dt / 6) * (k1.ay + 2 * k2.ay + 2 * k3.ay + k4.ay);
    const dvz = (dt / 6) * (k1.az + 2 * k2.az + 2 * k3.az + k4.az);

    const midVx = vx + 0.5 * dvx;
    const midVy = vy + 0.5 * dvy;
    const midVz = vz + 0.5 * dvz;

    x += midVx * dt;
    y += midVy * dt;
    z += midVz * dt;
    vx += dvx;
    vy += dvy;
    vz += dvz;
    t += dt;

    if (recordSamples && z >= nextSampleZ) {
      const v = Math.sqrt(vx * vx + vy * vy + vz * vz);
      samples.push({ t, x, y, z, v });
      nextSampleZ += 20;
    }
  }

  // Linearly interpolate exact crossing at targetZ if we stepped past it
  let finalState = { t, x, y, z, vx, vy, vz };
  if (z >= targetZ && prev.z < targetZ && z !== prev.z) {
    const frac = (targetZ - prev.z) / (z - prev.z);
    finalState = {
      t: prev.t + frac * (t - prev.t),
      x: prev.x + frac * (x - prev.x),
      y: prev.y + frac * (y - prev.y),
      z: targetZ,
      vx: prev.vx + frac * (vx - prev.vx),
      vy: prev.vy + frac * (vy - prev.vy),
      vz: prev.vz + frac * (vz - prev.vz),
    };
  }

  const speed = Math.sqrt(
    finalState.vx * finalState.vx +
    finalState.vy * finalState.vy +
    finalState.vz * finalState.vz
  );
  const energyJoules = 0.5 * platform.massKg * speed * speed;
  const mach = speed / atmo.speedOfSound;

  if (recordSamples) {
    samples.push({
      t: finalState.t,
      x: finalState.x,
      y: finalState.y,
      z: finalState.z,
      v: speed,
    });
  }

  return {
    ...finalState,
    velocity: speed,
    energyJoules,
    mach,
    headwind,
    crosswind,
    samples,
  };
}

// Cache zero angles by platform + zeroRange (zeroed at standard sea-level conditions)
const zeroAngleCache = new Map();

/**
 * Solve bore elevation angle (radians) so bullet crosses y = 0 at zeroRangeM
 * under standard zeroing conditions (15°C, 1013 hPa, 50% RH, 0 wind).
 */
export function getZeroElevationRad(platform, zeroRangeM) {
  const key = `${platform.id}_${zeroRangeM}`;
  if (zeroAngleCache.has(key)) return zeroAngleCache.get(key);

  const stdAtmo = computeAtmosphere(15, 1013, 50);
  let angle = 0.002; // initial guess (~2 MIL)

  for (let iter = 0; iter < 8; iter++) {
    const res = simulateTrajectory({
      platform,
      atmo: stdAtmo,
      windSpeedMs: 0,
      windFromDeg: 0,
      boreElevRad: angle,
      boreWindRad: 0,
      stopAtRangeM: zeroRangeM,
      dt: 0.003,
    });
    if (Math.abs(res.y) < 0.0002) break;
    angle -= res.y / zeroRangeM;
  }

  zeroAngleCache.set(key, angle);
  return angle;
}

/**
 * Compute full Ballistic Firing Solution (DOPE) for a target at `rangeM` & `azimuthDeg`.
 * Optionally takes target lateral velocity (`targetCrossSpeedMs`, positive = moving right)
 * to compute moving-target lead!
 */
export function computeFiringSolution({
  platform,
  zeroRangeM,
  atmo,
  windSpeedMs,
  windFromDeg,
  rangeM,
  azimuthDeg = 0,
  targetCrossSpeedMs = 0,
}) {
  const safeRange = Math.max(25, rangeM);
  const zeroAngle = getZeroElevationRad(platform, zeroRangeM);

  // First simulate with 0 dialed turrets (raw drop & wind drift relative to zero)
  const raw = simulateTrajectory({
    platform,
    atmo,
    windSpeedMs,
    windFromDeg,
    shotAzimuthDeg: azimuthDeg,
    boreElevRad: zeroAngle,
    boreWindRad: 0,
    stopAtRangeM: safeRange,
    dt: 0.005,
    recordSamples: true,
  });

  // Refine exact elevation & windage turret angles (radians) needed to hit dead center (x=0, y=0)
  let reqElevRad = -raw.y / safeRange;
  let reqWindRad = -raw.x / safeRange;

  // 2 quick Newton refinement steps for high accuracy at long ranges (800-1200m)
  for (let i = 0; i < 2; i++) {
    const check = simulateTrajectory({
      platform,
      atmo,
      windSpeedMs,
      windFromDeg,
      shotAzimuthDeg: azimuthDeg,
      boreElevRad: zeroAngle + reqElevRad,
      boreWindRad: reqWindRad,
      stopAtRangeM: safeRange,
      dt: 0.006,
    });
    reqElevRad -= check.y / safeRange;
    reqWindRad -= check.x / safeRange;
  }

  // Simulate refined trajectory for accurate TOF, impact velocity, energy, and curve
  const solved = simulateTrajectory({
    platform,
    atmo,
    windSpeedMs,
    windFromDeg,
    shotAzimuthDeg: azimuthDeg,
    boreElevRad: zeroAngle + reqElevRad,
    boreWindRad: reqWindRad,
    stopAtRangeM: safeRange,
    dt: 0.006,
    recordSamples: true,
  });

  // Moving target lead in meters and radians (positive = aim right)
  const leadMeters = targetCrossSpeedMs * solved.t;
  const leadRad = Math.atan2(leadMeters, safeRange);

  return {
    rangeM: safeRange,
    azimuthDeg,
    zeroAngleRad: zeroAngle,
    rawDropM: raw.y, // negative means drops below LOS
    rawWindDriftM: raw.x, // positive means pushed right
    reqElevRad,
    reqWindRad,
    reqElevMil: reqElevRad * RAD_TO_MIL,
    reqElevMoa: reqElevRad * RAD_TO_MOA,
    reqWindMil: reqWindRad * RAD_TO_MIL, // positive = dial RIGHT, negative = dial LEFT
    reqWindMoa: reqWindRad * RAD_TO_MOA,
    leadMeters,
    leadMil: leadRad * RAD_TO_MIL,
    leadMoa: leadRad * RAD_TO_MOA,
    tof: solved.t,
    velocity: solved.velocity,
    mach: solved.mach,
    energyJoules: solved.energyJoules,
    headwind: solved.headwind,
    crosswind: solved.crosswind,
    rawSamples: raw.samples,
    solvedSamples: solved.samples,
  };
}

/**
 * Box-Muller Gaussian random number generator (mean 0, std 1)
 */
export function gaussianRandom() {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

/**
 * Execute an actual fired shot with current scope settings (in MIL internally)
 * plus realistic inherent platform precision (MOA dispersion).
 * Returns exact trajectory & target-plane impact offset (x, y in meters).
 */
export function simulateFiredShot({
  platform,
  zeroRangeM,
  atmo,
  windSpeedMs,
  windFromDeg,
  aimRangeM,
  aimAzimuthDeg,
  dialedElevMil,
  dialedWindMil,
}) {
  const safeRange = Math.max(25, aimRangeM);
  const zeroAngle = getZeroElevationRad(platform, zeroRangeM);

  // Convert platform inherent MOA (approx 95% extreme spread diameter) to 1-sigma angular std
  // 1-sigma ≈ inherentMoa / 3.2 in radians
  const sigmaRad = (platform.inherentMoa / 3.2) * MOA_TO_RAD;
  const dispersionElevRad = gaussianRandom() * sigmaRad;
  const dispersionWindRad = gaussianRandom() * sigmaRad;

  const boreElevRad = zeroAngle + dialedElevMil * MIL_TO_RAD + dispersionElevRad;
  const boreWindRad = dialedWindMil * MIL_TO_RAD + dispersionWindRad;

  // Baseline undialed trajectory for reporting pure ballistic drop & wind drift
  const undialed = simulateTrajectory({
    platform,
    atmo,
    windSpeedMs,
    windFromDeg,
    shotAzimuthDeg: aimAzimuthDeg,
    boreElevRad: zeroAngle,
    boreWindRad: 0,
    stopAtRangeM: safeRange,
    dt: 0.005,
  });

  // Actual bullet trajectory with user's dialed turrets & rifle dispersion
  const actual = simulateTrajectory({
    platform,
    atmo,
    windSpeedMs,
    windFromDeg,
    shotAzimuthDeg: aimAzimuthDeg,
    boreElevRad,
    boreWindRad,
    stopAtRangeM: safeRange,
    dt: 0.005,
    recordSamples: true,
  });

  // Compute physical ground-plane impact range shift for top-down visualization
  // If bullet is low (y < 0), it falls short on the range; if high (y > 0), it overshoots
  // Exaggerate vertical-to-range projection gracefully so short/over shots look intuitive on 2D map
  const impactAngleRad = Math.max(0.06, Math.abs(Math.atan2(actual.vy, actual.vz)));
  const rangeErrorM = Math.max(-safeRange * 0.45, Math.min(260, actual.y / Math.max(0.14, impactAngleRad)));

  return {
    aimRangeM: safeRange,
    aimAzimuthDeg,
    tof: actual.t,
    impactX: actual.x, // lateral offset at target plane (m, + right)
    impactY: actual.y, // vertical offset at target plane (m, + high)
    visualRangeM: Math.max(20, Math.min(1240, safeRange + rangeErrorM)),
    rawDropM: undialed.y,
    rawWindDriftM: undialed.x,
    velocity: actual.velocity,
    mach: actual.mach,
    energyJoules: actual.energyJoules,
    samples: actual.samples,
  };
}

/**
 * Format elevation or windage angle in user-selected scope unit (MIL or MOA).
 */
export function formatScopeValue(milVal, unit, type = 'elev') {
  const val = unit === 'MOA' ? milVal * MIL_TO_MOA : milVal;
  const abs = Math.abs(val);
  const str = unit === 'MOA' ? abs.toFixed(2) : abs.toFixed(1);
  if (type === 'wind') {
    if (abs < 0.05) return `0.0 ${unit}`;
    const dir = val > 0 ? 'R' : 'L';
    return `${dir} ${str} ${unit}`;
  }
  const sign = val >= -0.04 ? '+' : '-';
  return `${sign}${str} ${unit}`;
}
