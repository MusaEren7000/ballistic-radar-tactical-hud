// ============================================================================
// MAIN APPLICATION CONTROLLER — BALLISTIC RADAR // TACTICAL HUD
// Orchestrates simulation loop, ballistic DOPE computation, scope turrets,
// environmental physics, delayed TOF impact pipeline, shot group analytics,
// WebAudio effects, and Tactical Challenge Mode.
// ============================================================================

import {
  PLATFORMS,
  AMMO_TYPES,
  getEffectivePlatform,
  MIL_TO_MOA,
  MOA_TO_MIL,
  computeAtmosphere,
  computeWindComponents,
  computeFiringSolution,
  simulateFiredShot,
  formatScopeValue,
} from './ballistics.js';
import { audio } from './audio.js';
import {
  createDefaultTargets,
  createWindFlags,
  updateTargets,
  getTargetCrossSpeedMs,
  evaluateShotImpact,
  TacticalChallenge,
  worldToPolar,
} from './targets.js';
import { ConvoyInterceptMode } from './convoy.js';
import { CounterSniperDuel } from './duel.js';
import { RadarRenderer } from './radarCanvas.js';
import { ScopeOverlayRenderer } from './scopeOverlay.js';
import { TacticalTutorial } from './tutorial.js';
import {
  ShotGroupRenderer,
  TrajectoryProfileRenderer,
  WindCompassRenderer,
  computeShotGroupStats,
} from './analyticsCanvas.js';

// ============================================================================
// STATE
// ============================================================================
const state = {
  platformId: '308win',
  ammoId: 'match',
  opticTheme: 'hud', // 'hud' | 'nvg' | 'flir'
  zeroRangeM: 100,
  scopeUnit: 'MIL', // 'MIL' | 'MOA'
  dialedElevMil: 0, // internal storage in MIL
  dialedWindMil: 0, // positive = Right, negative = Left

  // Environment
  windSpeedMs: 4.5,
  windDirDeg: 270, // Wind blowing FROM West (9 o'clock -> pushing right)
  gustsEnabled: true,
  effectiveWindSpeed: 4.5,
  effectiveWindDir: 270,
  tempC: 15,
  pressureHPa: 1013,
  humidityPct: 50,
  atmo: computeAtmosphere(15, 1013, 50),

  // Range & Targets
  targets: createDefaultTargets(),
  windFlags: createWindFlags(),
  lockedTargetId: 'ST-03', // Default lock on 500m steel so HUD starts rich
  hoveredTargetId: null,
  activeRefTarget: null,

  // Cursor state
  cursorInCanvas: false,
  cursorScreenX: 0,
  cursorScreenY: 0,
  cursorWorld: { wx: 0, wz: 500 },
  cursorPolar: { rangeM: 500, azimuthDeg: 0 },

  // Live Ballistics
  currentSolution: null,
  showScopePip: true,

  // Projectiles, Impacts & Shot Group
  activeShots: [],
  impactMarkers: [],
  shockwaves: [],
  shotGroup: [], // recent target-plane impacts for MOA dispersion
  shotCounter: 0,

  // Challenge, Convoy Intercept & Counter-Sniper Duel Modes
  challenge: new TacticalChallenge(),
  challengeActive: false,
  convoy: new ConvoyInterceptMode(),
  convoyActive: false,
  duel: new CounterSniperDuel(),
  duelActive: false,
  lastAarMode: 'challenge',

  // Expandable FFP Sniper Scope View
  scopeOpen: false,
  lastHeartbeatAt: 0,

  // Simulation time & perf throttles
  simTime: 0,
  lastFrameTs: performance.now(),
  lastRenderTs: 0,
  lastDopeComputeTs: 0,
  lastEnvUiTs: 0,
  lastAtmoKey: '',
  spotterOverrideUntil: 0,
};

// ============================================================================
// DOM REFERENCES
// ============================================================================
const el = {
  hudClock: document.getElementById('hudClock'),
  btnModeFree: document.getElementById('btnModeFree'),
  btnModeChallenge: document.getElementById('btnModeChallenge'),
  btnModeConvoy: document.getElementById('btnModeConvoy'),
  btnModeDuel: document.getElementById('btnModeDuel'),
  btnOpticTheme: document.getElementById('btnOpticTheme'),
  opticThemeLabel: document.getElementById('opticThemeLabel'),
  btnAudio: document.getElementById('btnAudio'),
  audioIcon: document.getElementById('audioIcon'),
  btnHelp: document.getElementById('btnHelp'),
  helpModal: document.getElementById('helpModal'),
  btnHelpClose: document.getElementById('btnHelpClose'),
  btnReplayTutorial: document.getElementById('btnReplayTutorial'),

  // Left panel
  caliberGrid: document.getElementById('caliberGrid'),
  ammoStrip: document.getElementById('ammoStrip'),
  btnAmmoHet: document.getElementById('btnAmmoHet'),
  platformBadge: document.getElementById('platformBadge'),
  platformSpecs: document.getElementById('platformSpecs'),
  unitToggle: document.getElementById('unitToggle'),
  zeroGroup: document.getElementById('zeroGroup'),
  valElev: document.getElementById('valElev'),
  valWind: document.getElementById('valWind'),
  barElev: document.getElementById('barElev'),
  barWind: document.getElementById('barWind'),
  meterElev: document.getElementById('meterElev'),
  meterWind: document.getElementById('meterWind'),
  btnSyncDope: document.getElementById('btnSyncDope'),
  btnZeroScope: document.getElementById('btnZeroScope'),
  dopeTargetBadge: document.getElementById('dopeTargetBadge'),
  solElev: document.getElementById('solElev'),
  solWind: document.getElementById('solWind'),
  solDrop: document.getElementById('solDrop'),
  solDrift: document.getElementById('solDrift'),
  solTof: document.getElementById('solTof'),
  solEnergy: document.getElementById('solEnergy'),
  solVel: document.getElementById('solVel'),
  solLead: document.getElementById('solLead'),

  // Center radar stage
  radarStage: document.getElementById('radarStage'),
  radarCanvas: document.getElementById('radarCanvas'),
  spotterBar: document.getElementById('spotterBar'),
  spotterMsg: document.getElementById('spotterMsg'),
  hudAimRange: document.getElementById('hudAimRange'),
  hudAimAz: document.getElementById('hudAimAz'),
  hudLockedTgt: document.getElementById('hudLockedTgt'),
  btnScopeView: document.getElementById('btnScopeView'),
  btnTogglePip: document.getElementById('btnTogglePip'),
  btnClearMarkers: document.getElementById('btnClearMarkers'),
  btnFireMain: document.getElementById('btnFireMain'),
  scopeOverlay: document.getElementById('scopeOverlay'),
  scopeCanvas: document.getElementById('scopeCanvas'),
  btnExitScope: document.getElementById('btnExitScope'),

  // Challenge, Convoy & Duel HUD & AAR
  challengeBanner: document.getElementById('challengeBanner'),
  chTime: document.getElementById('chTime'),
  chTargetCallout: document.getElementById('chTargetCallout'),
  chScore: document.getElementById('chScore'),
  chStreak: document.getElementById('chStreak'),
  btnStopChallenge: document.getElementById('btnStopChallenge'),
  convoyBanner: document.getElementById('convoyBanner'),
  cvWave: document.getElementById('cvWave'),
  cvIntegrityTxt: document.getElementById('cvIntegrityTxt'),
  cvIntegrityBar: document.getElementById('cvIntegrityBar'),
  cvKills: document.getElementById('cvKills'),
  cvScore: document.getElementById('cvScore'),
  btnDrone: document.getElementById('btnDrone'),
  btnEmp: document.getElementById('btnEmp'),
  btnStopConvoy: document.getElementById('btnStopConvoy'),
  duelBanner: document.getElementById('duelBanner'),
  dlRound: document.getElementById('dlRound'),
  dlHpTxt: document.getElementById('dlHpTxt'),
  dlHpBar: document.getElementById('dlHpBar'),
  dlEnemyStatus: document.getElementById('dlEnemyStatus'),
  dlKills: document.getElementById('dlKills'),
  btnFlare: document.getElementById('btnFlare'),
  btnStopDuel: document.getElementById('btnStopDuel'),
  aarModal: document.getElementById('aarModal'),
  aarRank: document.getElementById('aarRank'),
  aarRecord: document.getElementById('aarRecord'),
  aarScore: document.getElementById('aarScore'),
  aarHighScore: document.getElementById('aarHighScore'),
  aarAcc: document.getElementById('aarAcc'),
  aarHits: document.getElementById('aarHits'),
  aarStreak: document.getElementById('aarStreak'),
  aarEngage: document.getElementById('aarEngage'),
  btnAarRetry: document.getElementById('btnAarRetry'),
  btnAarClose: document.getElementById('btnAarClose'),

  // Right panel: Environment
  btnGusts: document.getElementById('btnGusts'),
  windCompassCanvas: document.getElementById('windCompassCanvas'),
  inpWindSpeed: document.getElementById('inpWindSpeed'),
  valWindSpeed: document.getElementById('valWindSpeed'),
  inpWindDir: document.getElementById('inpWindDir'),
  valWindDir: document.getElementById('valWindDir'),
  valCrosswind: document.getElementById('valCrosswind'),
  valHeadwind: document.getElementById('valHeadwind'),
  inpTemp: document.getElementById('inpTemp'),
  valTemp: document.getElementById('valTemp'),
  inpPressure: document.getElementById('inpPressure'),
  valPressure: document.getElementById('valPressure'),
  inpHumidity: document.getElementById('inpHumidity'),
  valHumidity: document.getElementById('valHumidity'),
  valDensity: document.getElementById('valDensity'),
  valDA: document.getElementById('valDA'),
  valSos: document.getElementById('valSos'),

  // Right panel: Shot Group & Log
  shotGroupCanvas: document.getElementById('shotGroupCanvas'),
  trajectoryCanvas: document.getElementById('trajectoryCanvas'),
  btnClearGroup: document.getElementById('btnClearGroup'),
  grpHits: document.getElementById('grpHits'),
  grpEs: document.getElementById('grpEs'),
  grpEsCm: document.getElementById('grpEsCm'),
  grpMr: document.getElementById('grpMr'),
  grpPoi: document.getElementById('grpPoi'),
  lastShotBadge: document.getElementById('lastShotBadge'),
  lsDrop: document.getElementById('lsDrop'),
  lsDrift: document.getElementById('lsDrift'),
  lsTof: document.getElementById('lsTof'),
  lsEnergy: document.getElementById('lsEnergy'),
  shotLog: document.getElementById('shotLog'),
};

// ============================================================================
// RENDERERS
// ============================================================================
const radarRenderer = new RadarRenderer(el.radarCanvas);
const scopeRenderer = new ScopeOverlayRenderer(el.scopeCanvas);
const shotGroupRenderer = new ShotGroupRenderer(el.shotGroupCanvas);
const trajectoryRenderer = new TrajectoryProfileRenderer(el.trajectoryCanvas);
const windCompassRenderer = new WindCompassRenderer(el.windCompassCanvas);

const tutorial = new TacticalTutorial({
  onSyncDope: () => {
    if (state.challengeActive) stopChallengeMode(false);
    if (state.convoyActive) stopConvoyMode(false);
    if (state.duelActive) stopDuelMode(false);
    state.lockedTargetId = 'ST-03';
    recomputeBallistics(true);
    syncDopeToTurrets();
  },
  onPlayClick: (freq) => audio.playUiTick(freq),
});

// ============================================================================
// HELPERS
// ============================================================================
function getPlatform() {
  return getEffectivePlatform(state.platformId, state.ammoId);
}

function getActiveTargets() {
  if (state.convoyActive) return state.convoy.units;
  if (state.duelActive) return state.duel.enemy ? [state.duel.enemy] : [];
  return state.targets;
}

function compassLabel(deg) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

function getReferenceTarget() {
  const pool = getActiveTargets();
  if (state.duelActive) {
    // Only expose duel enemy to DOPE calculator once exposed or detected via FLIR
    if (state.duel.enemy && state.duel.isEnemyVisible(state.simTime, state.opticTheme)) {
      return state.duel.enemy;
    }
    return null;
  }
  if (state.hoveredTargetId) {
    const t = pool.find((x) => x.id === state.hoveredTargetId);
    if (t) return t;
  }
  if (state.lockedTargetId) {
    const t = pool.find((x) => x.id === state.lockedTargetId);
    if (t) return t;
  }
  if (state.convoyActive) {
    return state.convoy.getPrimaryUnit();
  }
  return null;
}

function findTargetNearScreen(sx, sy, maxPx = 22) {
  let best = null;
  let bestDist = maxPx;
  for (const t of getActiveTargets()) {
    // In Duel mode, do not allow radar snap-locking onto an undetected concealed sniper
    if (state.duelActive && !state.duel.isEnemyVisible(state.simTime, state.opticTheme)) continue;
    const pos = radarRenderer.worldToScreen(t.wx, t.wz);
    const d = Math.hypot(pos.x - sx, pos.y - sy);
    if (d < bestDist) {
      bestDist = d;
      best = t;
    }
  }
  return best;
}

// ============================================================================
// UI BUILD & UPDATES
// ============================================================================
function buildCaliberButtons() {
  el.caliberGrid.innerHTML = '';
  Object.values(PLATFORMS).forEach((p) => {
    const btn = document.createElement('button');
    btn.className = `caliber-btn${p.id === state.platformId ? ' active' : ''}`;
    btn.dataset.id = p.id;
    btn.innerHTML = `
      <span class="cal-name">${p.name}</span>
      <span class="cal-sub">${p.muzzleVelocity} m/s · ${p.grain}gr</span>
    `;
    btn.addEventListener('click', () => {
      state.platformId = p.id;
      audio.playUiTick(840);
      updatePlatformUI();
      recomputeBallistics(true);
    });
    el.caliberGrid.appendChild(btn);
  });
}

function updatePlatformUI() {
  const p = getPlatform();
  const ammoTag = p.ammo && p.ammo.id !== 'match' ? ` · ${p.ammo.short}` : '';
  el.platformBadge.textContent = `${p.shortLabel}${ammoTag}`;
  el.platformSpecs.innerHTML = `
    <span>MV: <b>${p.muzzleVelocity} m/s</b></span>
    <span>BC: <b>${p.bc.toFixed(3)} ${p.dragModel}</b></span>
    <span>MOA: <b>${p.inherentMoa.toFixed(2)}</b></span>
  `;
  el.caliberGrid.querySelectorAll('.caliber-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.id === state.platformId);
  });
  updateAmmoUI();
}

function updateAmmoUI() {
  el.ammoStrip.querySelectorAll('.ammo-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.ammo === state.ammoId);
  });
  if (state.convoyActive) {
    el.btnAmmoHet.textContent = `HE-T (${state.convoy.hetAmmo})`;
    el.btnAmmoHet.disabled = state.convoy.hetAmmo <= 0;
    if (state.ammoId === 'het' && state.convoy.hetAmmo <= 0) {
      state.ammoId = 'api';
      updatePlatformUI();
    }
  } else {
    el.btnAmmoHet.textContent = 'HE-T';
    el.btnAmmoHet.disabled = false;
  }
}

function updateTurretButtonsLabels() {
  const isMoa = state.scopeUnit === 'MOA';
  const fineLbl = isMoa ? '0.25' : '0.1';
  const coarseLbl = isMoa ? '2.5' : '1.0';
  document.querySelectorAll('.click-btn').forEach((btn) => {
    const t = btn.dataset.turret;
    const d = Number(btn.dataset.delta);
    const mag = Math.abs(d) >= 10 ? coarseLbl : fineLbl;
    if (t === 'elev') {
      btn.textContent = `${d > 0 ? '+' : '-'}${mag}`;
    } else {
      btn.textContent = `${d > 0 ? 'R' : 'L'} ${mag}`;
    }
  });
}

function updateTurretUI() {
  el.valElev.textContent = formatScopeValue(state.dialedElevMil, state.scopeUnit, 'elev');
  el.valWind.textContent = formatScopeValue(state.dialedWindMil, state.scopeUnit, 'wind');

  // Highlight turrets green when dialed onto current target DOPE (Free Range)
  if (state.currentSolution && !state.challengeActive) {
    const sol = state.currentSolution;
    const totalWindMil = sol.reqWindMil + sol.leadMil;
    const elevOk = Math.abs(state.dialedElevMil - sol.reqElevMil) <= 0.25;
    const windOk = Math.abs(state.dialedWindMil - totalWindMil) <= 0.25;
    el.valElev.classList.toggle('on-dope', elevOk);
    el.valWind.classList.toggle('on-dope', windOk);
  } else {
    el.valElev.classList.remove('on-dope');
    el.valWind.classList.remove('on-dope');
  }

  // Elevation meter: 0..25 MIL typical full travel
  const elevPct = Math.max(0, Math.min(100, (state.dialedElevMil / 22) * 100));
  el.barElev.style.width = `${elevPct}%`;

  // Windage meter: centered at 50%, ±10 MIL
  const windNorm = Math.max(-1, Math.min(1, state.dialedWindMil / 8));
  if (windNorm >= 0) {
    el.barWind.style.left = '50%';
    el.barWind.style.width = `${windNorm * 50}%`;
  } else {
    el.barWind.style.left = `${50 + windNorm * 50}%`;
    el.barWind.style.width = `${Math.abs(windNorm) * 50}%`;
  }
}

function updateSpotterBar() {
  if (state.simTime < state.spotterOverrideUntil) return;

  // In Convoy Intercept or Counter-Sniper Duel, prioritize live radio comms announcements!
  if (state.convoyActive && state.simTime < state.convoy.commsUntil) {
    const isBreach = state.convoy.commsText.startsWith('BREACH');
    el.spotterBar.className = `spotter-bar mono ${isBreach ? 'miss-alert' : 'ready'}`;
    el.spotterMsg.textContent = state.convoy.commsText;
    return;
  }
  if (state.duelActive && state.simTime < state.duel.commsUntil) {
    const isAlert = state.duel.commsText.startsWith('WARNING') || state.duel.commsText.startsWith('INCOMING');
    el.spotterBar.className = `spotter-bar mono ${isAlert ? 'miss-alert' : 'ready'}`;
    el.spotterMsg.textContent = state.duel.commsText;
    return;
  }

  const sol = state.currentSolution;
  const ref = state.activeRefTarget;
  if (!sol || !ref) {
    el.spotterBar.className = 'spotter-bar mono';
    el.spotterMsg.textContent = state.duelActive
      ? 'SNIPER VERBORGEN — LET OP GLINT, GEBRUIK [V] FLIR OF LANCEER [G] RECON FLARE!'
      : state.convoyActive
      ? 'OVERWATCH READY — WACHT OP INKOMEND KONVOOI...'
      : 'KLIK OP EEN DOELWIT OM TE LOCKEN EN VUREN';
    return;
  }

  const totalWindMil = sol.reqWindMil + sol.leadMil;
  const elevErr = Math.abs(state.dialedElevMil - sol.reqElevMil);
  const windErr = Math.abs(state.dialedWindMil - totalWindMil);
  const elevTxt = formatScopeValue(sol.reqElevMil, state.scopeUnit, 'elev');
  const windTxt = formatScopeValue(totalWindMil, state.scopeUnit, 'wind');

  if (state.challengeActive) {
    el.spotterBar.className = 'spotter-bar mono';
    el.spotterMsg.textContent = `LOCKED ${ref.id} (${Math.round(ref.rangeM)}M) · DIAL ELEV ${elevTxt} · WIND ${windTxt} [W/S & A/D] -> [SPACE]`;
    return;
  }

  if (state.duelActive) {
    if (elevErr <= 0.3 && windErr <= 0.3) {
      el.spotterBar.className = 'spotter-bar mono ready';
      el.spotterMsg.textContent = `TARGET ACQUIRED // ${ref.id} (${Math.round(ref.rangeM)}M) — NEUTRALISEER [SPACE] OF [TAB] SCOPE!`;
    } else {
      el.spotterBar.className = 'spotter-bar mono';
      el.spotterMsg.textContent = `SPOTTED ${ref.id} (${Math.round(ref.rangeM)}M) · ELEV ${elevTxt} · WIND ${windTxt} [Q]`;
    }
    return;
  }

  if (state.convoyActive) {
    const jammed = state.convoy.hasActiveJammer() && !state.convoy.isDroneActive(state.simTime);
    if (jammed) {
      el.spotterBar.className = 'spotter-bar mono miss-alert';
      el.spotterMsg.textContent = `EW JAMMER ACTIEF! SYNC DOPE VERSTOORD — GEBRUIK [E] DRONE OF SCHAKEL EW UIT!`;
      return;
    }
    if (elevErr <= 0.3 && windErr <= 0.3) {
      el.spotterBar.className = 'spotter-bar mono ready';
      el.spotterMsg.textContent = `ON DOPE // ${ref.id} ${ref.label} (${Math.round(ref.rangeM)}M) — VUUR [SPACE]`;
    } else {
      el.spotterBar.className = 'spotter-bar mono';
      el.spotterMsg.textContent = `INTERCEPT ${ref.id} (${Math.round(ref.rangeM)}M) · ELEV ${elevTxt} · WIND+LEAD ${windTxt} [Q]`;
    }
    return;
  }

  if (elevErr <= 0.25 && windErr <= 0.25) {
    el.spotterBar.className = 'spotter-bar mono ready';
    el.spotterMsg.textContent = `ON DOPE // ${ref.id} (${Math.round(ref.rangeM)}M) — KLIK DOELWIT OF DRUK [SPACE] OM TE VUREN`;
  } else {
    el.spotterBar.className = 'spotter-bar mono';
    el.spotterMsg.textContent = `DIAL ELEV ${elevTxt} · WIND ${windTxt} (OF DRUK [Q] SYNC DOPE) VOOR ${ref.id}`;
  }
}

function adjustTurret(turret, clicks) {
  // 1 click = 0.1 MIL or 0.25 MOA
  const stepMil = state.scopeUnit === 'MOA' ? 0.25 * MOA_TO_MIL : 0.1;
  if (turret === 'elev') {
    state.dialedElevMil = Math.max(-5, Math.min(35, state.dialedElevMil + clicks * stepMil));
    audio.playTurretClick(clicks > 0 ? 1.08 : 0.92);
  } else {
    state.dialedWindMil = Math.max(-15, Math.min(15, state.dialedWindMil + clicks * stepMil));
    audio.playTurretClick(clicks > 0 ? 1.04 : 0.96);
  }
  updateTurretUI();
}

function updateEnvironmentUI(force = true) {
  const now = performance.now();
  if (!force && now - state.lastEnvUiTs < 250) return;
  state.lastEnvUiTs = now;

  const atmoKey = `${state.tempC}_${state.pressureHPa}_${state.humidityPct}`;
  if (atmoKey !== state.lastAtmoKey) {
    state.lastAtmoKey = atmoKey;
    state.atmo = computeAtmosphere(state.tempC, state.pressureHPa, state.humidityPct);
    el.valTemp.textContent = `${state.tempC}°C`;
    el.valPressure.textContent = `${state.pressureHPa} hPa`;
    el.valHumidity.textContent = `${state.humidityPct}%`;
    el.valDensity.textContent = state.atmo.airDensity.toFixed(3);
    el.valDA.textContent = Math.round(state.atmo.densityAltitudeM);
    el.valSos.textContent = Math.round(state.atmo.speedOfSound);
  }

  el.valWindSpeed.textContent = `${state.effectiveWindSpeed.toFixed(1)} m/s`;
  el.valWindDir.textContent = `${Math.round(state.windDirDeg)}° (${compassLabel(state.windDirDeg)})`;

  const refAz = state.activeRefTarget ? state.activeRefTarget.azimuthDeg : state.cursorPolar.azimuthDeg;
  const comps = computeWindComponents(state.effectiveWindSpeed, state.effectiveWindDir, refAz);
  el.valCrosswind.textContent = `${comps.crosswind >= 0 ? '+' : ''}${comps.crosswind.toFixed(1)}`;
  el.valHeadwind.textContent = `${comps.headwind >= 0 ? '+' : ''}${comps.headwind.toFixed(1)}`;
}

function recomputeBallistics(force = false) {
  const now = performance.now();
  if (!force && now - state.lastDopeComputeTs < 250) return;
  state.lastDopeComputeTs = now;

  const refTarget = getReferenceTarget();
  state.activeRefTarget = refTarget;

  const rangeM = refTarget ? refTarget.rangeM : Math.max(50, Math.min(1220, state.cursorPolar.rangeM));
  const azDeg = refTarget ? refTarget.azimuthDeg : state.cursorPolar.azimuthDeg;
  const crossSpeed = refTarget ? getTargetCrossSpeedMs(refTarget) : 0;

  const sol = computeFiringSolution({
    platform: getPlatform(),
    zeroRangeM: state.zeroRangeM,
    atmo: state.atmo,
    windSpeedMs: state.effectiveWindSpeed,
    windFromDeg: state.effectiveWindDir,
    rangeM,
    azimuthDeg: azDeg,
    targetCrossSpeedMs: crossSpeed,
  });

  state.currentSolution = sol;

  // Update DOPE HUD readouts
  el.dopeTargetBadge.textContent = refTarget ? `${refTarget.id} · ${Math.round(rangeM)}M` : `${Math.round(rangeM)}M`;
  el.solElev.textContent = formatScopeValue(sol.reqElevMil, state.scopeUnit, 'elev');
  el.solWind.textContent = formatScopeValue(sol.reqWindMil, state.scopeUnit, 'wind');
  el.solDrop.textContent = `${(sol.rawDropM * 100).toFixed(0)} cm`;
  el.solDrift.textContent = `${sol.rawWindDriftM >= 0 ? 'R ' : 'L '}${Math.abs(sol.rawWindDriftM * 100).toFixed(0)} cm`;
  el.solTof.textContent = `${sol.tof.toFixed(2)} s`;
  el.solEnergy.textContent = `${Math.round(sol.energyJoules)} J`;
  el.solVel.textContent = `${Math.round(sol.velocity)} m/s (M${sol.mach.toFixed(2)})`;
  el.solLead.textContent =
    Math.abs(sol.leadMil) > 0.05
      ? formatScopeValue(sol.leadMil, state.scopeUnit, 'wind')
      : `0.0 ${state.scopeUnit}`;

  // Update top-left radar chips
  el.hudLockedTgt.textContent = refTarget ? `${refTarget.id} (${Math.round(refTarget.rangeM)}M)` : 'NONE';

  // Refresh turret on-DOPE indicators and live spotter banner
  updateTurretUI();
  updateSpotterBar();

  // Render trajectory side profile
  trajectoryRenderer.render(sol, state.dialedElevMil, state.zeroRangeM);
}

function updateShotGroupUI() {
  const stats = computeShotGroupStats(state.shotGroup);
  el.grpHits.textContent = `${stats.count} / ${stats.hits} (${Math.round(stats.hitRate)}%)`;
  el.grpEs.textContent = `${stats.esMoa.toFixed(2)} MOA`;
  el.grpEsCm.textContent = `${stats.esCm.toFixed(1)} cm`;
  el.grpMr.textContent = `${stats.mrMoa.toFixed(2)} MOA`;
  el.grpPoi.textContent = `${stats.meanXCm >= 0 ? '+' : ''}${stats.meanXCm.toFixed(0)} / ${
    stats.meanYCm >= 0 ? '+' : ''
  }${stats.meanYCm.toFixed(0)} cm`;

  shotGroupRenderer.render(state.shotGroup, state.activeRefTarget);
}

function prependShotLog(entryHtml, typeClass) {
  const empty = el.shotLog.querySelector('.log-empty');
  if (empty) empty.remove();

  const div = document.createElement('div');
  div.className = `log-entry ${typeClass}`;
  div.innerHTML = entryHtml;
  el.shotLog.prepend(div);

  // Keep last 30 entries
  while (el.shotLog.children.length > 30) {
    el.shotLog.removeChild(el.shotLog.lastChild);
  }
}

// ============================================================================
// FIRING & DELAYED IMPACT PIPELINE
// ============================================================================
function fireShot({ fromCanvasClick = false } = {}) {
  const platform = getPlatform();

  let aimRangeM = 500;
  let aimAzDeg = 0;
  let engagedTarget = null;

  if (fromCanvasClick) {
    // Clicking near a target locks & snaps cleanly onto it (human pixels are ~1.8m wide on a 1200m map)
    const near = findTargetNearScreen(state.cursorScreenX, state.cursorScreenY, 28);
    if (near) {
      engagedTarget = near;
      if (!state.challengeActive) {
        state.lockedTargetId = near.id;
      }
      aimRangeM = near.rangeM;
      aimAzDeg = near.azimuthDeg;
      recomputeBallistics(true);
    } else {
      aimRangeM = Math.max(40, Math.min(1230, state.cursorPolar.rangeM));
      aimAzDeg = state.cursorPolar.azimuthDeg;
    }
  } else {
    // SPACE or FIRE button: prioritize hovered target, then locked target!
    const ref = getReferenceTarget();
    if (ref) {
      engagedTarget = ref;
      aimRangeM = ref.rangeM;
      aimAzDeg = ref.azimuthDeg;
    } else if (state.cursorInCanvas) {
      aimRangeM = Math.max(40, Math.min(1230, state.cursorPolar.rangeM));
      aimAzDeg = state.cursorPolar.azimuthDeg;
    }
  }

  // Add Scope View reticle holdover + breathing sway when firing inside the FFP Sniper Scope!
  const scopeHold = state.scopeOpen ? scopeRenderer.getTotalHoldoverMil() : { elevMil: 0, windMil: 0 };

  // Run true ballistic physics integration
  const sim = simulateFiredShot({
    platform,
    zeroRangeM: state.zeroRangeM,
    atmo: state.atmo,
    windSpeedMs: state.effectiveWindSpeed,
    windFromDeg: state.effectiveWindDir,
    aimRangeM,
    aimAzimuthDeg: aimAzDeg,
    dialedElevMil: state.dialedElevMil + scopeHold.elevMil,
    dialedWindMil: state.dialedWindMil + scopeHold.windMil,
  });

  state.shotCounter += 1;

  // Consume HE-T round in Convoy Intercept mode
  if (state.convoyActive && platform.ammo && platform.ammo.id === 'het') {
    if (state.convoy.hetAmmo <= 0) {
      state.ammoId = 'api';
      updatePlatformUI();
    } else {
      state.convoy.hetAmmo -= 1;
      updateAmmoUI();
    }
  }

  // Trigger synthesized gunshot + subtle recoil kick
  audio.playGunshot(platform.audioProfile);
  el.radarStage.classList.remove('recoil');
  void el.radarStage.offsetWidth;
  el.radarStage.classList.add('recoil');

  // Register shot with active game mode
  if (state.challengeActive) {
    state.challenge.registerShot();
  } else if (state.convoyActive) {
    state.convoy.registerShot();
  } else if (state.duelActive) {
    state.duel.registerShot();
  }

  // Update telemetry status to FLIGHT
  el.lastShotBadge.textContent = `FLIGHT ${sim.tof.toFixed(2)}s`;
  el.lastShotBadge.className = 'impact-status mono flight';

  const shotObj = {
    id: state.shotCounter,
    fireTime: state.simTime,
    platform,
    ammo: platform.ammo || AMMO_TYPES.match,
    tracerColor: platform.tracerColor,
    lockedTargetId: engagedTarget ? engagedTarget.id : state.lockedTargetId,
    ...sim,
  };
  state.activeShots.push(shotObj);

  if (state.scopeOpen) {
    scopeRenderer.addScopeShot(shotObj, state.simTime);
  }
}

function resolveImpact(shot) {
  const pool = getActiveTargets();
  const result = evaluateShotImpact(shot, pool);
  const ammo = shot.ammo || AMMO_TYPES.match;
  const isHet = ammo.blastRadiusM > 0;

  let calloutLabel = '';
  let isHit = result.hit;
  let triggerExplosion = isHet;
  let blastPx = isHet ? Math.max(36, ammo.blastRadiusM * radarRenderer.pxPerMeter * 2.2) : 54;

  if (state.duelActive) {
    const dlRes = state.duel.registerImpact(result, result.impactWx, result.impactWz, state.simTime);
    if (dlRes.killed) {
      isHit = true;
      triggerExplosion = isHet;
      audio.playSteelPing(shot.aimRangeM);
      audio.playChallengeCue('newTarget');
      calloutLabel = `NEUTRALIZED ${dlRes.killedEnemy.id} +${dlRes.pts}`;
      state.lockedTargetId = null;
      updateDuelBanner();
      recomputeBallistics(true);
    } else if (dlRes.flushed) {
      if (isHet) audio.playExplosion(shot.aimRangeM);
      else audio.playMissImpact(shot.aimRangeM);
      calloutLabel = `SUPPRESSED! SNIPER EXPOSED`;
      state.lockedTargetId = state.duel.enemy ? state.duel.enemy.id : null;
      updateDuelBanner();
      recomputeBallistics(true);
    } else {
      if (isHet) audio.playExplosion(shot.aimRangeM);
      else audio.playMissImpact(shot.aimRangeM);
      const vDir = result.verticalErrM >= 0 ? 'HI' : 'LO';
      calloutLabel = `MISS // ${vDir} ${Math.abs(result.verticalErrM).toFixed(1)}M`;
      updateDuelBanner();
    }
  } else if (state.convoyActive) {
    const cvRes = state.convoy.applyImpact(result, result.impactWx, result.impactWz, ammo, state.simTime);
    isHit = cvRes.hitAny;

    if (cvRes.killedUnits.length > 0) {
      triggerExplosion = true;
      blastPx = 62;
      audio.playExplosion(shot.aimRangeM);
      const names = cvRes.killedUnits.map((k) => k.unit.id).join('+');
      calloutLabel = `DESTROYED ${names} +${cvRes.scoreAdded}`;
      // Auto-lock next urgent hostile vehicle
      const next = state.convoy.getPrimaryUnit();
      state.lockedTargetId = next ? next.id : null;
      updateConvoyBanner();
      recomputeBallistics(true);
    } else if (cvRes.damagedUnits.length > 0) {
      if (isHet) audio.playExplosion(shot.aimRangeM);
      else audio.playVehicleHit(shot.aimRangeM);
      const u = cvRes.damagedUnits[0];
      calloutLabel = `ARMOR HIT ${u.id} (${u.hp}/${u.maxHp} HP)`;
      updateConvoyBanner();
    } else {
      if (isHet) audio.playExplosion(shot.aimRangeM);
      else audio.playMissImpact(shot.aimRangeM);
      const vDir = result.verticalErrM >= 0 ? 'HI' : 'LO';
      calloutLabel = isHet ? `HE-T DETONATION` : `MISS // ${vDir} ${Math.abs(result.verticalErrM).toFixed(1)}M`;
      updateConvoyBanner();
    }
  } else if (result.hit && result.target) {
    const t = result.target;
    t.hitFlash = 1.0;
    t.hits += 1;

    if (isHet) {
      audio.playExplosion(t.rangeM);
    } else if (t.type === 'steel') {
      audio.playSteelPing(t.rangeM);
    } else if (t.type === 'popup') {
      audio.playPopupHit(t.rangeM);
      if (!state.challengeActive) {
        t.respawnTimer = 4.0;
      }
    } else if (t.type === 'vehicle') {
      audio.playVehicleHit(t.rangeM);
    }

    calloutLabel = isHet ? `HE-T HIT // ${t.id}` : `HIT // ${t.id}`;

    // Challenge mode evaluation
    if (state.challengeActive) {
      const chRes = state.challenge.registerImpact(result, state.targets, state.simTime, getPlatform());
      if (chRes && chRes.type === 'priority_hit') {
        calloutLabel = `CONFIRMED +${chRes.awarded} PTS`;
        state.lockedTargetId = chRes.nextTarget.id;
        audio.playChallengeCue('newTarget');
        updateChallengeBanner();
        recomputeBallistics(true);
      }
    }
  } else {
    if (isHet) audio.playExplosion(shot.aimRangeM);
    else audio.playMissImpact(shot.aimRangeM);
    const vDir = result.verticalErrM >= 0 ? 'HI' : 'LO';
    const hDir = result.lateralErrM >= 0 ? 'R' : 'L';
    calloutLabel = isHet ? `HE-T BLAST` : `MISS // ${vDir} ${Math.abs(result.verticalErrM).toFixed(1)}M`;

    // Give immediate actionable Spotter correction in HUD bar!
    const corrElevMil = (-result.verticalErrM / Math.max(50, shot.aimRangeM)) * 1000;
    const corrWindMil = (-result.lateralErrM / Math.max(50, shot.aimRangeM)) * 1000;
    el.spotterBar.className = 'spotter-bar mono miss-alert';
    el.spotterMsg.textContent = `MISS ${vDir} ${Math.abs(result.verticalErrM).toFixed(1)}M / ${hDir} ${Math.abs(
      result.lateralErrM
    ).toFixed(1)}M → CORRIGEER ELEV ${formatScopeValue(corrElevMil, state.scopeUnit, 'elev')}, WIND ${formatScopeValue(
      corrWindMil,
      state.scopeUnit,
      'wind'
    )}${state.challengeActive ? '' : ' (OF [Q])'}`;
    state.spotterOverrideUntil = state.simTime + 3.2;

    if (state.challengeActive) {
      state.challenge.registerImpact(result, state.targets, state.simTime, getPlatform());
      updateChallengeBanner();
    }
  }

  // Spawn shockwave ripple / fiery explosion + spark particles on radar map
  const sparkCount = triggerExplosion ? 24 : isHit ? 14 : 8;
  const sparks = [];
  for (let i = 0; i < sparkCount; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 0.4 + Math.random() * (triggerExplosion ? 2.1 : isHit ? 1.5 : 0.9);
    sparks.push({ vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd });
  }

  state.shockwaves.push({
    wx: result.impactWx,
    wz: result.impactWz,
    hit: isHit,
    explosion: triggerExplosion,
    blastPx,
    createdAt: state.simTime,
    label: calloutLabel,
    sparks,
  });

  state.impactMarkers.push({
    wx: result.impactWx,
    wz: result.impactWz,
    hit: isHit,
    createdAt: state.simTime,
  });
  if (state.impactMarkers.length > 60) {
    state.impactMarkers.shift();
  }

  // Record in Shot Group analyzer (keep latest 15 rounds)
  state.shotGroup.push({
    xM: result.lateralErrM,
    yM: result.verticalErrM,
    rangeM: result.target ? result.target.rangeM : shot.aimRangeM,
    hit: isHit,
  });
  if (state.shotGroup.length > 15) {
    state.shotGroup.shift();
  }
  updateShotGroupUI();

  // Also plot impact hole / explosion flash inside the FFP Sniper Scope glass
  scopeRenderer.addScopeImpact(
    result.lateralErrM,
    result.verticalErrM,
    result.target ? result.target.rangeM : shot.aimRangeM,
    isHit,
    triggerExplosion,
    state.simTime
  );

  // Update Last Shot Telemetry Strip
  el.lastShotBadge.textContent = isHit
    ? `HIT · ${result.target ? result.target.id : 'SPLASH'}`
    : 'MISS · IMPACT';
  el.lastShotBadge.className = `impact-status mono ${isHit ? 'hit' : 'miss'}`;
  el.lsDrop.textContent = `${(shot.rawDropM * 100).toFixed(0)}cm`;
  el.lsDrift.textContent = `${shot.rawWindDriftM >= 0 ? 'R' : 'L'}${Math.abs(shot.rawWindDriftM * 100).toFixed(0)}cm`;
  el.lsTof.textContent = `${shot.tof.toFixed(2)}s`;
  el.lsEnergy.textContent = `${Math.round(shot.energyJoules)}J`;

  // Prepend to Live Shot Log
  const tgtName = result.target ? result.target.id : `${Math.round(shot.aimRangeM)}M`;
  const statusStr = isHit ? `HIT ${tgtName}` : `MISS (${Math.round(shot.aimRangeM)}M)`;
  const errStr = `X:${result.lateralErrM >= 0 ? '+' : ''}${(result.lateralErrM * 100).toFixed(0)} Y:${
    result.verticalErrM >= 0 ? '+' : ''
  }${(result.verticalErrM * 100).toFixed(0)}cm`;
  const ammoLabel = ammo.id !== 'match' ? ` ${ammo.short}` : '';

  prependShotLog(
    `<div><span class="log-tag">#${String(shot.id).padStart(2, '0')} ${statusStr}</span> <span class="log-meta">${shot.platform.shortLabel}${ammoLabel}</span></div>
     <div class="log-meta">${shot.tof.toFixed(2)}s · ${Math.round(shot.energyJoules)}J · ${errStr}</div>`,
    isHit ? 'hit' : 'miss'
  );
}

// ============================================================================
// CHALLENGE & CONVOY INTERCEPT MODE FLOWS
// ============================================================================
function startChallengeMode() {
  if (state.convoyActive) stopConvoyMode(false);
  if (state.duelActive) stopDuelMode(false);
  state.challengeActive = true;
  state.lastAarMode = 'challenge';
  el.btnModeFree.classList.remove('active');
  el.btnModeConvoy.classList.remove('active');
  el.btnModeDuel.classList.remove('active');
  el.btnModeChallenge.classList.add('active');
  el.challengeBanner.classList.remove('hidden');
  el.convoyBanner.classList.add('hidden');
  el.duelBanner.classList.add('hidden');
  el.aarModal.classList.add('hidden');
  el.btnSyncDope.disabled = true;
  el.btnSyncDope.title = 'Uitgeschakeld in Tactical Challenge Mode — draai handmatig aan je turrets!';

  state.impactMarkers = [];
  state.shotGroup = [];
  scopeRenderer.clearImpacts();
  updateShotGroupUI();
  updateAmmoUI();

  const firstTgt = state.challenge.start(state.targets, state.simTime, getPlatform());
  state.lockedTargetId = firstTgt.id;
  audio.playChallengeCue('start');
  updateChallengeBanner();
  recomputeBallistics(true);
}

function stopChallengeMode(showAar = false, summary = null) {
  state.challengeActive = false;
  state.challenge.stop(state.targets);
  el.btnModeChallenge.classList.remove('active');
  if (!state.convoyActive && !state.duelActive) el.btnModeFree.classList.add('active');
  el.challengeBanner.classList.add('hidden');
  el.btnSyncDope.disabled = false;
  el.btnSyncDope.title = 'Zet vizier direct op berekende DOPE [Q]';

  if (showAar && summary) {
    showAarModal(summary, 'TACTICAL CHALLENGE // AFTER-ACTION REPORT');
  }
}

function startConvoyMode() {
  if (state.challengeActive) stopChallengeMode(false);
  if (state.duelActive) stopDuelMode(false);
  state.convoyActive = true;
  state.lastAarMode = 'convoy';
  el.btnModeFree.classList.remove('active');
  el.btnModeChallenge.classList.remove('active');
  el.btnModeDuel.classList.remove('active');
  el.btnModeConvoy.classList.add('active');
  el.challengeBanner.classList.add('hidden');
  el.duelBanner.classList.add('hidden');
  el.convoyBanner.classList.remove('hidden');
  el.aarModal.classList.add('hidden');
  el.btnSyncDope.disabled = false;

  state.impactMarkers = [];
  state.shotGroup = [];
  scopeRenderer.clearImpacts();
  state.lockedTargetId = null;
  updateShotGroupUI();

  state.convoy.start(state.simTime);
  updateAmmoUI();
  audio.playChallengeCue('start');
  updateConvoyBanner();
  recomputeBallistics(true);
}

function stopConvoyMode(showAar = false, summary = null) {
  state.convoyActive = false;
  state.convoy.stop();
  el.btnModeConvoy.classList.remove('active');
  if (!state.challengeActive && !state.duelActive) el.btnModeFree.classList.add('active');
  el.convoyBanner.classList.add('hidden');
  el.btnSyncDope.disabled = false;
  state.lockedTargetId = 'ST-03';
  updateAmmoUI();
  recomputeBallistics(true);

  if (showAar && summary) {
    showAarModal(summary, `CONVOY INTERCEPT // WAVE ${String(summary.wave).padStart(2, '0')} REPORT`);
  }
}

function startDuelMode() {
  if (state.challengeActive) stopChallengeMode(false);
  if (state.convoyActive) stopConvoyMode(false);
  state.duelActive = true;
  state.lastAarMode = 'duel';
  el.btnModeFree.classList.remove('active');
  el.btnModeChallenge.classList.remove('active');
  el.btnModeConvoy.classList.remove('active');
  el.btnModeDuel.classList.add('active');
  el.challengeBanner.classList.add('hidden');
  el.convoyBanner.classList.add('hidden');
  el.duelBanner.classList.remove('hidden');
  el.aarModal.classList.add('hidden');
  el.btnSyncDope.disabled = false;

  state.impactMarkers = [];
  state.shotGroup = [];
  scopeRenderer.clearImpacts();
  state.lockedTargetId = null;
  updateShotGroupUI();
  updateAmmoUI();

  state.duel.start(state.simTime);
  audio.playChallengeCue('start');
  updateDuelBanner();
  recomputeBallistics(true);
}

function stopDuelMode(showAar = false, summary = null) {
  state.duelActive = false;
  state.duel.stop();
  el.btnModeDuel.classList.remove('active');
  if (!state.challengeActive && !state.convoyActive) el.btnModeFree.classList.add('active');
  el.duelBanner.classList.add('hidden');
  el.btnSyncDope.disabled = false;
  state.lockedTargetId = 'ST-03';
  recomputeBallistics(true);

  if (showAar && summary) {
    showAarModal(summary, `COUNTER-SNIPER DUEL // ROUND ${String(summary.round).padStart(2, '0')} REPORT`);
  }
}

function updateDuelBanner() {
  const dl = state.duel;
  el.dlRound.textContent = String(dl.round).padStart(2, '0');
  el.dlHpTxt.textContent = `${dl.playerHp}%`;
  el.dlHpBar.style.width = `${dl.playerHp}%`;
  el.dlHpBar.className = `cv-int-fill${dl.playerHp <= 34 ? ' crit' : dl.playerHp <= 67 ? ' warn' : ''}`;
  el.dlKills.textContent = dl.kills;

  if (dl.enemy) {
    const exposed = state.simTime < dl.enemyExposedUntil;
    const flir = !exposed && state.opticTheme === 'flir' && dl.acousticClues.length > 0;
    el.dlEnemyStatus.textContent = exposed
      ? `${dl.enemy.id} · EXPOSED ${Math.round(dl.enemy.rangeM)}M`
      : flir
      ? `${dl.enemy.id} · THERMAL ~${Math.round(dl.enemy.rangeM)}M`
      : `${dl.enemy.id} · CONCEALED`;
  }

  const flareCd = Math.max(0, dl.flareCooldownUntil - state.simTime);
  el.btnFlare.disabled = flareCd > 0;
  el.btnFlare.textContent = flareCd > 0 ? `FLARE ${Math.ceil(flareCd)}s` : '[G] FLARE';
}

function deployFlareAbility() {
  if (!state.duelActive) return;
  let wx = 0;
  let wz = 650;
  if (state.cursorInCanvas) {
    wx = state.cursorWorld.wx;
    wz = Math.max(150, Math.min(1180, state.cursorWorld.wz));
  } else if (state.duel.acousticClues.length > 0) {
    const last = state.duel.acousticClues[state.duel.acousticClues.length - 1];
    const rad = (last.azDeg * Math.PI) / 180;
    wx = last.estRangeM * Math.sin(rad);
    wz = last.estRangeM * Math.cos(rad);
  }
  const res = state.duel.deployFlare(wx, wz, state.simTime);
  if (res.deployed) {
    audio.playFlarePop();
    if (res.revealed && state.duel.enemy) {
      state.lockedTargetId = state.duel.enemy.id;
      audio.playTargetLock();
      recomputeBallistics(true);
    }
    updateDuelBanner();
    updateSpotterBar();
  }
}

function toggleScopeOverlay(forceState = null) {
  const next = forceState !== null ? forceState : !state.scopeOpen;
  state.scopeOpen = next;
  el.scopeOverlay.classList.toggle('hidden', !next);
  el.btnScopeView.classList.toggle('active', next);
  if (next) {
    scopeRenderer.resize();
    scopeRenderer.resetPan();
    audio.playUiTick(1080);
  } else {
    scopeRenderer.holdingBreath = false;
    audio.playUiTick(740);
  }
}

function showAarModal(summary, eyebrowText) {
  const eyebrow = el.aarModal.querySelector('.modal-eyebrow');
  if (eyebrow) eyebrow.textContent = eyebrowText;
  el.aarRank.textContent = summary.rank;
  el.aarRecord.classList.toggle('hidden', !summary.isNewRecord);
  el.aarScore.textContent = summary.score;
  el.aarHighScore.textContent = summary.highScore;
  el.aarAcc.textContent = `${Math.round(summary.accuracy)}%`;
  el.aarHits.textContent =
    summary.mode === 'convoy'
      ? `${summary.kills} KILLS (${summary.escaped} ESC)`
      : summary.mode === 'duel'
      ? `${summary.kills} SNIPERS`
      : `${summary.hits} / ${summary.shots}`;
  el.aarStreak.textContent = `x${summary.bestStreak}`;
  el.aarEngage.textContent =
    summary.mode === 'convoy'
      ? `WAVE ${summary.wave}`
      : summary.mode === 'duel'
      ? `ROUND ${summary.round}`
      : `${summary.avgEngage.toFixed(1)}s`;
  el.aarModal.classList.remove('hidden');
  audio.playChallengeCue('end');
}

function updateConvoyBanner() {
  const cv = state.convoy;
  el.cvWave.textContent = String(cv.wave).padStart(2, '0');
  el.cvIntegrityTxt.textContent = `${cv.integrity}%`;
  el.cvIntegrityBar.style.width = `${cv.integrity}%`;
  el.cvIntegrityBar.className = `cv-int-fill${
    cv.integrity <= 30 ? ' crit' : cv.integrity <= 60 ? ' warn' : ''
  }`;
  el.cvKills.textContent = cv.kills;
  el.cvScore.textContent = cv.score;

  // Update Recon Drone & EMP cooldown buttons
  const droneActive = cv.isDroneActive(state.simTime);
  const droneCd = Math.max(0, cv.droneCooldownUntil - state.simTime);
  el.btnDrone.disabled = !droneActive && droneCd > 0;
  el.btnDrone.classList.toggle('active-ability', droneActive);
  el.btnDrone.textContent = droneActive
    ? `DRONE ${(cv.droneActiveUntil - state.simTime).toFixed(0)}s`
    : droneCd > 0
    ? `DRONE ${Math.ceil(droneCd)}s`
    : '[E] DRONE';

  const empActive = cv.isEmpActive(state.simTime);
  const empCd = Math.max(0, cv.empCooldownUntil - state.simTime);
  el.btnEmp.disabled = !empActive && empCd > 0;
  el.btnEmp.classList.toggle('active-ability', empActive);
  el.btnEmp.textContent = empActive
    ? `EMP ${(cv.empActiveUntil - state.simTime).toFixed(1)}s`
    : empCd > 0
    ? `EMP ${Math.ceil(empCd)}s`
    : '[F] EMP';

  // EW Jammer disables SYNC DOPE unless Recon Drone is active
  const jammed = cv.hasActiveJammer() && !droneActive;
  el.btnSyncDope.disabled = jammed;
  el.btnSyncDope.title = jammed
    ? 'EW JAMMER VERSTOORT SYNC DOPE! Schakel EW uit of activeer [E] DRONE'
    : 'Zet vizier direct op berekende DOPE + Moving Lead [Q]';
}

function triggerDroneAbility() {
  if (!state.convoyActive) return;
  if (state.convoy.triggerDrone(state.simTime)) {
    audio.playDronePing();
    updateConvoyBanner();
    updateSpotterBar();
  }
}

function triggerEmpAbility() {
  if (!state.convoyActive) return;
  if (state.convoy.triggerEmp(state.simTime)) {
    audio.playEmpPulse();
    updateConvoyBanner();
    updateSpotterBar();
  }
}

function cycleOpticTheme() {
  const order = ['hud', 'nvg', 'flir'];
  const next = order[(order.indexOf(state.opticTheme) + 1) % order.length];
  state.opticTheme = next;
  document.body.classList.remove('theme-nvg', 'theme-flir');
  if (next === 'nvg') document.body.classList.add('theme-nvg');
  if (next === 'flir') document.body.classList.add('theme-flir');
  el.opticThemeLabel.textContent = next.toUpperCase();
  radarRenderer.setTheme(next);
  audio.playUiTick(next === 'nvg' ? 1050 : next === 'flir' ? 760 : 900);
}

function updateChallengeBanner() {
  const ch = state.challenge;
  el.chTime.textContent = `${ch.timeLeft.toFixed(1)}s`;
  el.chTime.classList.toggle('low-time', ch.timeLeft <= 10);
  el.chScore.textContent = ch.score;
  el.chStreak.textContent = `x${ch.streak}`;
  if (ch.currentTarget) {
    const t = ch.currentTarget;
    el.chTargetCallout.textContent = `${t.id} ${t.label} // ${Math.round(t.rangeM)}M`;
  }
}

// ============================================================================
// EVENT LISTENERS & MICRO-INTERACTIONS
// ============================================================================
function bindEvents() {
  // Resize handling
  window.addEventListener('resize', () => {
    radarRenderer.resize();
    windCompassRenderer.resize();
    shotGroupRenderer.resize();
    trajectoryRenderer.resize();
    if (state.scopeOpen) scopeRenderer.resize();
    shotGroupRenderer.render(state.shotGroup, state.activeRefTarget);
    trajectoryRenderer.render(state.currentSolution, state.dialedElevMil, state.zeroRangeM);
  });

  // Reset frame clock cleanly when returning to tab so physics doesn't jump
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      state.lastFrameTs = performance.now();
    }
  });

  // Mode buttons
  el.btnModeFree.addEventListener('click', () => {
    audio.playUiTick(780);
    if (state.challengeActive) stopChallengeMode(false);
    if (state.convoyActive) stopConvoyMode(false);
    if (state.duelActive) stopDuelMode(false);
  });
  el.btnModeChallenge.addEventListener('click', () => {
    audio.playUiTick(960);
    startChallengeMode();
  });
  el.btnModeConvoy.addEventListener('click', () => {
    audio.playUiTick(1040);
    startConvoyMode();
  });
  el.btnModeDuel.addEventListener('click', () => {
    audio.playUiTick(1120);
    startDuelMode();
  });
  el.btnStopChallenge.addEventListener('click', () => {
    audio.playUiTick(620);
    stopChallengeMode(false);
  });
  el.btnStopConvoy.addEventListener('click', () => {
    audio.playUiTick(620);
    stopConvoyMode(false);
  });
  el.btnStopDuel.addEventListener('click', () => {
    audio.playUiTick(620);
    stopDuelMode(false);
  });

  // Convoy & Duel Support Abilities
  el.btnDrone.addEventListener('click', triggerDroneAbility);
  el.btnEmp.addEventListener('click', triggerEmpAbility);
  el.btnFlare.addEventListener('click', deployFlareAbility);

  // Interactive FFP Sniper Scope View controls
  el.btnScopeView.addEventListener('click', () => toggleScopeOverlay());
  el.btnExitScope.addEventListener('click', () => toggleScopeOverlay(false));
  document.querySelectorAll('.scope-zoom-btn[data-mag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mag = Number(btn.dataset.mag);
      scopeRenderer.setZoomMag(mag);
      document.querySelectorAll('.scope-zoom-btn[data-mag]').forEach((b) => b.classList.toggle('active', b === btn));
      audio.playTurretClick(1.1);
    });
  });

  el.scopeCanvas.addEventListener('mousemove', (e) => {
    const rect = el.scopeCanvas.getBoundingClientRect();
    scopeRenderer.setPointerPan(e.clientX - rect.left, e.clientY - rect.top);
  });
  el.scopeCanvas.addEventListener('mousedown', (e) => {
    if (e.button === 0) fireShot();
  });
  el.scopeCanvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const mag = scopeRenderer.cycleZoom(e.deltaY < 0 ? 1 : -1);
      document
        .querySelectorAll('.scope-zoom-btn[data-mag]')
        .forEach((b) => b.classList.toggle('active', Number(b.dataset.mag) === mag));
      audio.playTurretClick(e.deltaY < 0 ? 1.18 : 0.88);
    },
    { passive: false }
  );

  // Optic Theme Switcher
  el.btnOpticTheme.addEventListener('click', cycleOpticTheme);

  // Ammo Selector Strip
  el.ammoStrip.querySelectorAll('.ammo-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      state.ammoId = btn.dataset.ammo;
      audio.playUiTick(940);
      updatePlatformUI();
      recomputeBallistics(true);
    });
  });

  // AAR Modal actions
  el.btnAarRetry.addEventListener('click', () => {
    audio.playUiTick(960);
    if (state.lastAarMode === 'convoy') startConvoyMode();
    else if (state.lastAarMode === 'duel') startDuelMode();
    else startChallengeMode();
  });
  el.btnAarClose.addEventListener('click', () => {
    audio.playUiTick(720);
    el.aarModal.classList.add('hidden');
  });

  // Audio Mute & Help Modal
  el.btnAudio.addEventListener('click', toggleAudio);
  el.btnHelp.addEventListener('click', () => {
    audio.playUiTick(880);
    el.helpModal.classList.remove('hidden');
  });
  el.btnHelpClose.addEventListener('click', () => {
    audio.playUiTick(720);
    el.helpModal.classList.add('hidden');
  });
  el.btnReplayTutorial.addEventListener('click', () => {
    audio.playUiTick(960);
    el.helpModal.classList.add('hidden');
    if (state.scopeOpen) toggleScopeOverlay(false);
    tutorial.start(0);
  });
  el.helpModal.addEventListener('click', (e) => {
    if (e.target === el.helpModal) el.helpModal.classList.add('hidden');
  });

  // Unit toggle (MIL / MOA)
  el.unitToggle.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.scopeUnit = btn.dataset.unit;
      el.unitToggle.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      audio.playUiTick(900);
      updateTurretButtonsLabels();
      updateTurretUI();
      recomputeBallistics(true);
    });
  });

  // Zero Distance buttons
  el.zeroGroup.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.zeroRangeM = Number(btn.dataset.zero);
      el.zeroGroup.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      audio.playUiTick(860);
      recomputeBallistics(true);
    });
  });

  // Scope Turret Click Buttons
  document.querySelectorAll('.click-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      adjustTurret(btn.dataset.turret, Number(btn.dataset.delta));
    });
  });

  // Scroll wheel fine adjustment on turret meters
  el.meterElev.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      adjustTurret('elev', e.deltaY < 0 ? 1 : -1);
    },
    { passive: false }
  );
  el.meterWind.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      adjustTurret('wind', e.deltaY < 0 ? 1 : -1);
    },
    { passive: false }
  );

  // Sync DOPE & Zero Reset
  el.btnSyncDope.addEventListener('click', syncDopeToTurrets);
  el.btnZeroScope.addEventListener('click', resetTurrets);

  // Radar Canvas Pointer Events
  el.radarCanvas.addEventListener('mousemove', (e) => {
    const rect = el.radarCanvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    state.cursorInCanvas = true;
    state.cursorScreenX = sx;
    state.cursorScreenY = sy;

    const wPos = radarRenderer.screenToWorld(sx, sy);
    state.cursorWorld = wPos;
    const polar = worldToPolar(wPos.wx, Math.max(10, wPos.wz));
    state.cursorPolar = {
      rangeM: Math.max(10, Math.min(1250, polar.rangeM)),
      azimuthDeg: Math.max(-45, Math.min(45, polar.azimuthDeg)),
    };

    const near = findTargetNearScreen(sx, sy, 22);
    const prevHover = state.hoveredTargetId;
    state.hoveredTargetId = near ? near.id : null;
    if (state.hoveredTargetId && state.hoveredTargetId !== prevHover) {
      audio.playUiTick(1120);
    }

    el.hudAimRange.textContent = `${Math.round(state.cursorPolar.rangeM)} M`;
    el.hudAimAz.textContent = `${state.cursorPolar.azimuthDeg >= 0 ? '+' : ''}${state.cursorPolar.azimuthDeg.toFixed(1)}°`;
  });

  el.radarCanvas.addEventListener('mouseleave', () => {
    state.cursorInCanvas = false;
    state.hoveredTargetId = null;
  });

  // Left-click locks target under cursor & fires (or expands Optic PiP if clicked inside PiP circle!)
  el.radarCanvas.addEventListener('mousedown', (e) => {
    const rect = el.radarCanvas.getBoundingClientRect();
    state.cursorScreenX = e.clientX - rect.left;
    state.cursorScreenY = e.clientY - rect.top;
    if (e.button === 0) {
      if (state.showScopePip) {
        const pipR = Math.min(76, Math.max(54, Math.min(rect.width, rect.height) * 0.115));
        const pipCx = pipR + 18;
        const pipCy = rect.height - pipR - 18;
        if (Math.hypot(state.cursorScreenX - pipCx, state.cursorScreenY - pipCy) <= pipR + 6) {
          toggleScopeOverlay(true);
          return;
        }
      }
      fireShot({ fromCanvasClick: true });
    } else if (e.button === 2) {
      const near = findTargetNearScreen(state.cursorScreenX, state.cursorScreenY, 28);
      if (near) {
        state.lockedTargetId = near.id;
        audio.playTargetLock();
        recomputeBallistics(true);
      } else {
        state.lockedTargetId = null;
        audio.playUiTick(600);
        recomputeBallistics(true);
      }
    }
  });
  el.radarCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // Radar HUD buttons
  el.btnFireMain.addEventListener('click', () => fireShot());
  el.btnClearMarkers.addEventListener('click', () => {
    state.impactMarkers = [];
    audio.playUiTick(700);
  });
  el.btnTogglePip.addEventListener('click', () => {
    state.showScopePip = !state.showScopePip;
    el.btnTogglePip.classList.toggle('active', state.showScopePip);
    audio.playUiTick(840);
  });

  // Shot Group reset
  el.btnClearGroup.addEventListener('click', () => {
    state.shotGroup = [];
    audio.playUiTick(700);
    updateShotGroupUI();
  });

  // Environment Sliders & Gusts Toggle
  el.btnGusts.addEventListener('click', () => {
    state.gustsEnabled = !state.gustsEnabled;
    el.btnGusts.classList.toggle('active', state.gustsEnabled);
    el.btnGusts.textContent = `GUSTS: ${state.gustsEnabled ? 'ON' : 'OFF'}`;
    audio.playUiTick(840);
  });

  el.inpWindSpeed.addEventListener('input', (e) => {
    state.windSpeedMs = Number(e.target.value);
    state.effectiveWindSpeed = state.windSpeedMs;
    updateEnvironmentUI();
    recomputeBallistics(true);
  });

  el.inpWindDir.addEventListener('input', (e) => {
    state.windDirDeg = Number(e.target.value);
    state.effectiveWindDir = state.windDirDeg;
    updateEnvironmentUI();
    recomputeBallistics(true);
  });

  el.inpTemp.addEventListener('input', (e) => {
    state.tempC = Number(e.target.value);
    updateEnvironmentUI();
    recomputeBallistics(true);
  });

  el.inpPressure.addEventListener('input', (e) => {
    state.pressureHPa = Number(e.target.value);
    updateEnvironmentUI();
    recomputeBallistics(true);
  });

  el.inpHumidity.addEventListener('input', (e) => {
    state.humidityPct = Number(e.target.value);
    updateEnvironmentUI();
    recomputeBallistics(true);
  });

  // Interactive draggable Wind Compass Canvas
  let draggingCompass = false;
  const updateCompassFromPointer = (clientX, clientY) => {
    const rect = el.windCompassCanvas.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width * 0.5);
    const dy = clientY - (rect.top + rect.height * 0.5);
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    deg = ((deg % 360) + 360) % 360;
    const snapped = Math.round(deg / 5) * 5 % 360;
    if (snapped !== state.windDirDeg) {
      state.windDirDeg = snapped;
      state.effectiveWindDir = snapped;
      el.inpWindDir.value = String(snapped);
      updateEnvironmentUI();
      recomputeBallistics(true);
    }
  };

  el.windCompassCanvas.addEventListener('mousedown', (e) => {
    draggingCompass = true;
    updateCompassFromPointer(e.clientX, e.clientY);
  });
  window.addEventListener('mousemove', (e) => {
    if (draggingCompass) updateCompassFromPointer(e.clientX, e.clientY);
  });
  window.addEventListener('mouseup', () => {
    draggingCompass = false;
  });

  // Tactical Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    if (tutorial.active) return;
    if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
    const step = e.shiftKey ? 10 : 1;

    switch (e.code) {
      case 'Space':
        e.preventDefault();
        fireShot();
        break;
      case 'KeyW':
      case 'ArrowUp':
        e.preventDefault();
        adjustTurret('elev', step);
        break;
      case 'KeyS':
      case 'ArrowDown':
        e.preventDefault();
        adjustTurret('elev', -step);
        break;
      case 'KeyD':
      case 'ArrowRight':
        e.preventDefault();
        adjustTurret('wind', step);
        break;
      case 'KeyA':
      case 'ArrowLeft':
        e.preventDefault();
        adjustTurret('wind', -step);
        break;
      case 'KeyQ':
        if (!state.challengeActive && !el.btnSyncDope.disabled) syncDopeToTurrets();
        break;
      case 'KeyE':
        triggerDroneAbility();
        break;
      case 'KeyF':
        triggerEmpAbility();
        break;
      case 'KeyG':
        deployFlareAbility();
        break;
      case 'Tab':
        e.preventDefault();
        toggleScopeOverlay();
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        if (state.scopeOpen) scopeRenderer.holdingBreath = true;
        break;
      case 'KeyV':
        cycleOpticTheme();
        break;
      case 'KeyR':
        resetTurrets();
        break;
      case 'KeyM':
        toggleAudio();
        break;
      case 'Escape':
        if (state.scopeOpen) toggleScopeOverlay(false);
        el.helpModal.classList.add('hidden');
        break;
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      scopeRenderer.holdingBreath = false;
    }
  });
}

function syncDopeToTurrets() {
  if (state.challengeActive || !state.currentSolution) return;
  const sol = state.currentSolution;
  // Quantize nicely to scope click increments and include Moving Lead for vehicles!
  const clickMil = state.scopeUnit === 'MOA' ? 0.25 * MOA_TO_MIL : 0.1;
  state.dialedElevMil = Math.round(sol.reqElevMil / clickMil) * clickMil;
  state.dialedWindMil = Math.round((sol.reqWindMil + sol.leadMil) / clickMil) * clickMil;
  state.spotterOverrideUntil = 0;
  audio.playTargetLock();
  updateTurretUI();
  updateSpotterBar();
}

function resetTurrets() {
  state.dialedElevMil = 0;
  state.dialedWindMil = 0;
  audio.playTurretClick(0.75);
  updateTurretUI();
}

function toggleAudio() {
  const next = !audio.muted;
  audio.setMuted(next);
  el.audioIcon.textContent = next ? 'SFX: OFF' : 'SFX: ON';
  el.btnAudio.classList.toggle('muted', next);
  if (!next) audio.playUiTick(920);
}

// ============================================================================
// MAIN SIMULATION LOOP (60 FPS)
// ============================================================================
function updateClock() {
  const now = new Date();
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  const ss = String(now.getUTCSeconds()).padStart(2, '0');
  el.hudClock.textContent = `${hh}:${mm}:${ss}Z`;
}

function frame(ts) {
  // Pause completely when tab is hidden -> 0% background CPU/GPU load
  if (document.hidden) {
    state.lastFrameTs = ts;
    requestAnimationFrame(frame);
    return;
  }

  // Adaptive frame pacing: full 60fps during combat/aiming/scope, cool 30fps when idle
  const isActiveCombat =
    state.cursorInCanvas ||
    state.scopeOpen ||
    state.activeShots.length > 0 ||
    state.shockwaves.length > 0 ||
    state.convoyActive ||
    state.duelActive ||
    state.challengeActive;

  if (!isActiveCombat && ts - state.lastRenderTs < 32) {
    requestAnimationFrame(frame);
    return;
  }
  state.lastRenderTs = ts;

  const dt = Math.min(0.05, Math.max(0.001, (ts - state.lastFrameTs) / 1000));
  state.lastFrameTs = ts;
  state.simTime += dt;

  // 1. Live Wind Gust Modulation (organic multi-frequency wind breathing)
  if (state.gustsEnabled && state.windSpeedMs > 0.1) {
    const gustWave =
      Math.sin(state.simTime * 0.55) * 0.14 +
      Math.sin(state.simTime * 1.32 + 1.1) * 0.08;
    const dirWave = Math.sin(state.simTime * 0.37 + 0.5) * 7.5;
    state.effectiveWindSpeed = Math.max(0, state.windSpeedMs * (1 + gustWave));
    state.effectiveWindDir = ((state.windDirDeg + dirWave) % 360 + 360) % 360;
  } else {
    state.effectiveWindSpeed = state.windSpeedMs;
    state.effectiveWindDir = state.windDirDeg;
  }

  // 2. Update targets (Free Range/Challenge, Convoy Intercept, OR Counter-Sniper Duel)
  if (state.convoyActive) {
    const cvTick = state.convoy.tick(dt, state.simTime);
    if (cvTick.breached.length > 0) {
      audio.playBreachAlarm();
    }
    if (cvTick.weatherShift) {
      state.windSpeedMs = cvTick.weatherShift.windSpeedMs;
      state.windDirDeg = cvTick.weatherShift.windDirDeg;
      el.inpWindSpeed.value = String(state.windSpeedMs);
      el.inpWindDir.value = String(state.windDirDeg);
      updateEnvironmentUI();
    }
    if (cvTick.waveStarted) {
      audio.playChallengeCue('newTarget');
      updateAmmoUI();
    }
    if (!state.lockedTargetId || !state.convoy.units.some((u) => u.id === state.lockedTargetId)) {
      const next = state.convoy.getPrimaryUnit();
      state.lockedTargetId = next ? next.id : null;
    }
    updateConvoyBanner();
    if (cvTick.gameOver) {
      stopConvoyMode(true, cvTick.summary);
    }
  } else if (state.duelActive) {
    const dlTick = state.duel.tick(dt, state.simTime);
    if (dlTick.glintStarted) {
      audio.playGlintCue();
    }
    if (dlTick.enemyFired) {
      audio.playIncomingSnap(state.duel.enemy ? state.duel.enemy.rangeM : 700);
    }
    if (dlTick.playerHit) {
      audio.playPlayerHit();
      el.radarStage.classList.add('damage-flash');
      setTimeout(() => el.radarStage.classList.remove('damage-flash'), 420);
    }
    updateDuelBanner();
    if (dlTick.gameOver) {
      if (state.scopeOpen) toggleScopeOverlay(false);
      stopDuelMode(true, dlTick.summary);
    }
  } else {
    updateTargets(state.targets, dt, state.simTime, state.challengeActive);
  }

  // 3. Process airborne shots and trigger delayed impacts at exact TOF
  for (let i = state.activeShots.length - 1; i >= 0; i--) {
    const shot = state.activeShots[i];
    if (state.simTime - shot.fireTime >= shot.tof) {
      state.activeShots.splice(i, 1);
      resolveImpact(shot);
    }
  }

  // 4. Clean up expired shockwave ripples & explosions
  for (let i = state.shockwaves.length - 1; i >= 0; i--) {
    if (state.simTime - state.shockwaves[i].createdAt > 1.55) {
      state.shockwaves.splice(i, 1);
    }
  }

  // 5. Tick Challenge Mode timer
  if (state.challengeActive) {
    const tickRes = state.challenge.tick(dt);
    if (tickRes.warningBeep) {
      audio.playChallengeCue('warning');
    }
    updateChallengeBanner();
    if (tickRes.finished) {
      stopChallengeMode(true, tickRes.summary);
    }
  }

  // 6. Periodic live DOPE & atmospheric readout refresh (~4 Hz idle)
  recomputeBallistics(false);
  updateEnvironmentUI(false);

  // 7. Render Radar Map, Live Wind Compass & Expandable FFP Sniper Scope (if open)
  radarRenderer.render(state, dt);
  if (state.scopeOpen) {
    scopeRenderer.render(state, dt);
    if (scopeRenderer.holdingBreath && !scopeRenderer.exhausted && state.simTime - state.lastHeartbeatAt > 0.95) {
      state.lastHeartbeatAt = state.simTime;
      audio.playHeartbeat();
    }
  }
  windCompassRenderer.render(
    state.windDirDeg,
    state.windSpeedMs,
    state.effectiveWindSpeed,
    state.effectiveWindDir
  );

  requestAnimationFrame(frame);
}

// ============================================================================
// BOOTSTRAP
// ============================================================================
function init() {
  buildCaliberButtons();
  updatePlatformUI();
  updateTurretButtonsLabels();
  updateTurretUI();
  updateEnvironmentUI();
  recomputeBallistics(true);
  updateShotGroupUI();
  bindEvents();

  updateClock();
  setInterval(updateClock, 1000);

  // Auto-launch interactive tactical briefing on a player's very first visit
  if (!tutorial.hasCompletedBefore()) {
    setTimeout(() => tutorial.start(0), 220);
  }

  requestAnimationFrame((ts) => {
    state.lastFrameTs = ts;
    requestAnimationFrame(frame);
  });
}

init();
