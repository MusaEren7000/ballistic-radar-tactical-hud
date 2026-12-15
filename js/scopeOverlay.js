// ============================================================================
// INTERACTIVE FFP SNIPER SCOPE VIEW — BALLISTIC RADAR // TACTICAL HUD
// Expandable First-Focal-Plane variable zoom (6x / 12x / 24x) tactical optic:
// - Animated downrange wind mirage waves
// - Horus/Christmas-tree MIL/MOA reticle with direct holdover aiming
// - Organic breathing sway + [SHIFT] hold-breath stabilizer & stamina meter
// - True angular-scale target rendering (steel, pop-up, convoy, enemy sniper)
// - Live supersonic bullet vapor trace & impact splash inside the glass
// - Full HUD / NVG / FLIR thermal palette support
// ============================================================================

import { RAD_TO_MIL, MIL_TO_MOA } from './ballistics.js';

export class ScopeOverlayRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = 760;
    this.height = 600;

    // Magnifications & corresponding half-FOV in MILs
    this.zoomLevels = [
      { mag: 6, fovMil: 9.0 },
      { mag: 12, fovMil: 5.0 },
      { mag: 24, fovMil: 2.6 },
    ];
    this.zoomIdx = 1; // Default 12x

    // Direct reticle holdover pan (in MILs):
    // Positive panElevMil = aiming HIGHER above target (adds elevation holdover!)
    // Positive panWindMil = aiming RIGHT of target (adds right windage/lead holdover!)
    this.panElevMil = 0;
    this.panWindMil = 0;

    // Breathing sway & hold-breath stamina (0..1)
    this.holdingBreath = false;
    this.stamina = 1.0;
    this.exhausted = false;
    this.swayElevMil = 0;
    this.swayWindMil = 0;

    // Recoil kick impulse in scope glass
    this.recoilOffsetY = 0;

    // Visual bullet traces fired in scope view
    this.traces = [];
    this.impacts = [];

    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
  }

  getZoom() {
    return this.zoomLevels[this.zoomIdx];
  }

  cycleZoom(delta = 1) {
    this.zoomIdx = Math.max(0, Math.min(this.zoomLevels.length - 1, this.zoomIdx + delta));
    return this.getZoom().mag;
  }

  setZoomMag(mag) {
    const idx = this.zoomLevels.findIndex((z) => z.mag === mag);
    if (idx >= 0) this.zoomIdx = idx;
  }

  resetPan() {
    this.panElevMil = 0;
    this.panWindMil = 0;
  }

  /**
   * Update mouse-driven holdover pan from pointer coords on the scope canvas.
   * Moving mouse UP pans crosshair UP (aiming higher above target -> +panElevMil).
   */
  setPointerPan(sx, sy) {
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const radius = Math.min(this.width, this.height) * 0.43;
    const { fovMil } = this.getZoom();

    // Normalized -1..+1 within scope lens
    const nx = Math.max(-1.15, Math.min(1.15, (sx - cx) / radius));
    const ny = Math.max(-1.15, Math.min(1.15, (cy - sy) / radius)); // +up

    // Pan smoothly up to ±0.85 * fovMil so user can hold off on any Christmas-tree hashmark
    this.panWindMil = nx * fovMil * 0.85;
    this.panElevMil = ny * fovMil * 0.85;
  }

  /**
   * Total instantaneous angular holdover (manual reticle pan + breathing sway) in MILs.
   */
  getTotalHoldoverMil() {
    return {
      elevMil: this.panElevMil + this.swayElevMil,
      windMil: this.panWindMil + this.swayWindMil,
    };
  }

  addScopeShot(shot, simTime) {
    this.recoilOffsetY = Math.min(48, 22 * (shot.platform?.recoilImpulse || 1));
    this.traces.push({
      fireTime: simTime,
      tof: shot.tof,
      rangeM: shot.aimRangeM,
      // Target-plane impact coordinates in MILs relative to target center
      impactXMil: (shot.impactX / Math.max(25, shot.aimRangeM)) * RAD_TO_MIL,
      impactYMil: (shot.impactY / Math.max(25, shot.aimRangeM)) * RAD_TO_MIL,
      peakYMil: Math.max(0.6, (Math.abs(shot.rawDropM) * 0.35 / Math.max(25, shot.aimRangeM)) * RAD_TO_MIL),
      tracerColor: shot.tracerColor || '#00F0FF',
      isHet: (shot.ammo?.blastRadiusM || 0) > 0,
    });
  }

  addScopeImpact(lateralErrM, verticalErrM, rangeM, hit, explosion, simTime) {
    this.impacts.push({
      xMil: (lateralErrM / Math.max(25, rangeM)) * RAD_TO_MIL,
      yMil: (verticalErrM / Math.max(25, rangeM)) * RAD_TO_MIL,
      hit,
      explosion,
      createdAt: simTime,
    });
    if (this.impacts.length > 18) this.impacts.shift();
  }

  clearImpacts() {
    this.impacts = [];
    this.traces = [];
  }

  /**
   * Update breathing sway, stamina, and recoil recovery.
   */
  update(dt, simTime) {
    // Hold-breath stamina logic
    if (this.holdingBreath && !this.exhausted) {
      this.stamina = Math.max(0, this.stamina - dt * 0.24);
      if (this.stamina <= 0.01) {
        this.exhausted = true;
      }
    } else {
      this.stamina = Math.min(1, this.stamina + dt * 0.22);
      if (this.exhausted && this.stamina >= 0.35) {
        this.exhausted = false;
      }
    }

    const steady = this.holdingBreath && !this.exhausted;
    const amp = steady ? 0.018 : this.exhausted ? 0.28 : 0.14;
    this.swayWindMil = Math.sin(simTime * 1.15) * amp + Math.sin(simTime * 2.3 + 0.8) * amp * 0.35;
    this.swayElevMil = Math.sin(simTime * 1.65 + 0.4) * amp * 1.25;

    // Recoil spring decay
    this.recoilOffsetY *= Math.exp(-dt * 9.5);
    if (Math.abs(this.recoilOffsetY) < 0.2) this.recoilOffsetY = 0;

    // Prune finished traces
    this.traces = this.traces.filter((t) => simTime - t.fireTime < t.tof + 0.45);
  }

  getPalette(theme) {
    if (theme === 'nvg') {
      return {
        skyTop: '#041208',
        skyMid: '#0A2613',
        ground: '#071B0E',
        ridge: '#0F331B',
        reticle: '#32D74B',
        targetFill: 'rgba(130, 255, 155, 0.28)',
        targetStroke: '#7DFF9B',
        mirage: 'rgba(80, 255, 120, 0.09)',
      };
    }
    if (theme === 'flir') {
      return {
        skyTop: '#0A0B10',
        skyMid: '#141722',
        ground: '#11131B',
        ridge: '#1B1E2A',
        reticle: '#FFB020',
        targetFill: 'rgba(255, 245, 210, 0.85)', // Blazing white-hot thermal silhouette!
        targetStroke: '#FFFFFF',
        mirage: 'rgba(255, 176, 32, 0.07)',
      };
    }
    return {
      skyTop: '#060D15',
      skyMid: '#0D1C2B',
      ground: '#09121B',
      ridge: '#102030',
      reticle: '#00F0FF',
      targetFill: 'rgba(180, 225, 245, 0.24)',
      targetStroke: '#9BE9FF',
      mirage: 'rgba(0, 240, 255, 0.065)',
    };
  }

  render(state, dt) {
    this.update(dt, state.simTime);

    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Matte black surround behind optic housing
    ctx.fillStyle = 'rgba(4, 6, 9, 0.96)';
    ctx.fillRect(0, 0, this.width, this.height);

    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const radius = Math.min(this.width, this.height) * 0.43;
    const { mag, fovMil } = this.getZoom();
    const pxPerMil = radius / fovMil;
    const pal = this.getPalette(state.opticTheme);

    // Outer optical scope tube housing
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 12, 0, Math.PI * 2);
    ctx.fillStyle = '#0A0F16';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.32)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Clip to scope glass
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    // World shifts opposite to where crosshair is panned (+panWind -> crosshair right -> target shifts LEFT)
    const hold = this.getTotalHoldoverMil();
    const worldShiftX = -hold.windMil * pxPerMil;
    const worldShiftY = hold.elevMil * pxPerMil + this.recoilOffsetY;

    // 1. Sky & Terrain Horizon inside glass
    const horizonY = cy + worldShiftY - 12;
    const skyGrad = ctx.createLinearGradient(0, cy - radius, 0, horizonY);
    skyGrad.addColorStop(0, pal.skyTop);
    skyGrad.addColorStop(1, pal.skyMid);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, Math.max(0, horizonY - (cy - radius)));

    ctx.fillStyle = pal.ground;
    ctx.fillRect(cx - radius, horizonY, radius * 2, cy + radius - horizonY);

    // Procedural distant mountain ridges along horizon
    ctx.beginPath();
    ctx.moveTo(cx - radius - 20, horizonY + 18);
    for (let x = -radius - 20; x <= radius + 20; x += 22) {
      const rx = x - worldShiftX * 0.35;
      const ridgeH =
        16 + Math.sin(rx * 0.012 + 0.8) * 14 + Math.cos(rx * 0.029) * 8 + Math.sin(rx * 0.005) * 10;
      ctx.lineTo(cx + x, horizonY - ridgeH);
    }
    ctx.lineTo(cx + radius + 20, horizonY + 18);
    ctx.closePath();
    ctx.fillStyle = pal.ridge;
    ctx.fill();

    // 2. Target Silhouette at true angular size (MILs)
    const refTarget = state.activeRefTarget;
    const rangeM = Math.max(40, refTarget ? refTarget.rangeM : 500);
    const tgtCenterX = cx + worldShiftX;
    const tgtCenterY = cy + worldShiftY;

    if (refTarget) {
      const duelConcealed =
        state.duelActive &&
        refTarget.type === 'sniper' &&
        !state.duel.isEnemyVisible(state.simTime, state.opticTheme);

      if (!duelConcealed) {
        this.drawTargetInGlass(ctx, refTarget, tgtCenterX, tgtCenterY, rangeM, pxPerMil, pal, state);
      } else if (state.duel.isGlinting(state.simTime)) {
        // Blinding specular glint star on concealed ridge!
        this.drawGlintStar(ctx, tgtCenterX, tgtCenterY, 26);
      }
    }

    // 3. Persistent Impact Holes / Flashes in Glass
    for (const imp of this.impacts) {
      const age = state.simTime - imp.createdAt;
      if (age > 20) continue;
      const ix = tgtCenterX + imp.xMil * pxPerMil;
      const iy = tgtCenterY - imp.yMil * pxPerMil;
      const alpha = Math.max(0.25, 1 - age / 20);
      ctx.fillStyle = imp.hit ? `rgba(50, 215, 75, ${alpha})` : `rgba(255, 59, 48, ${alpha})`;
      ctx.beginPath();
      ctx.arc(ix, iy, imp.explosion ? 5 : 3, 0, Math.PI * 2);
      ctx.fill();

      if (age < 0.7) {
        const p = age / 0.7;
        ctx.strokeStyle = imp.explosion
          ? `rgba(255, 150, 45, ${1 - p})`
          : imp.hit
          ? `rgba(50, 215, 75, ${1 - p})`
          : `rgba(255, 59, 48, ${1 - p})`;
        ctx.lineWidth = imp.explosion ? 3 : 1.8;
        ctx.beginPath();
        ctx.arc(ix, iy, 5 + p * (imp.explosion ? 46 : 22), 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // 4. Supersonic Bullet Vapor Trace Arcs!
    for (const tr of this.traces) {
      const elapsed = state.simTime - tr.fireTime;
      const frac = Math.max(0, Math.min(1, elapsed / Math.max(0.05, tr.tof)));
      const endX = tgtCenterX + tr.impactXMil * pxPerMil;
      const endY = tgtCenterY - tr.impactYMil * pxPerMil;
      const startX = cx;
      const startY = cy + radius * 0.92;
      const ctrlX = (startX + endX) * 0.5;
      const ctrlY = Math.min(startY, endY) - Math.min(radius * 0.65, tr.peakYMil * pxPerMil * 2.2);

      // Draw quadratic Bezier trace up to current flight fraction `frac`
      const steps = 22;
      const maxStep = Math.max(1, Math.floor(frac * steps));
      const fade = elapsed > tr.tof ? Math.max(0, 1 - (elapsed - tr.tof) / 0.45) : 0.85;

      ctx.beginPath();
      let tipX = startX;
      let tipY = startY;
      for (let i = 0; i <= maxStep; i++) {
        const u = i / steps;
        const mu = 1 - u;
        const bx = mu * mu * startX + 2 * mu * u * ctrlX + u * u * endX;
        const by = mu * mu * startY + 2 * mu * u * ctrlY + u * u * endY;
        if (i === 0) ctx.moveTo(bx, by);
        else ctx.lineTo(bx, by);
        tipX = bx;
        tipY = by;
      }
      ctx.strokeStyle = `rgba(220, 248, 255, ${(fade * 0.55).toFixed(3)})`;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      if (elapsed < tr.tof) {
        ctx.fillStyle = tr.tracerColor;
        ctx.beginPath();
        ctx.arc(tipX, tipY, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 5. Live Animated Wind Mirage Shimmer Waves across the lens!
    this.drawWindMirage(ctx, cx, cy, radius, state, pal);

    // 6. Illuminated FFP Horus / Christmas-Tree MIL Reticle
    this.drawFfpReticle(ctx, cx, cy, radius, pxPerMil, fovMil, pal, state);

    // Subtle lens edge chromatic/dark vignette
    const vig = ctx.createRadialGradient(cx, cy, radius * 0.72, cx, cy, radius);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(0.86, 'rgba(0,0,0,0.28)');
    vig.addColorStop(1, 'rgba(0,0,0,0.88)');
    ctx.fillStyle = vig;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

    ctx.restore(); // end lens clip

    // 7. Outer Scope HUD Telemetry (Zoom, Stamina, Holdover, DOPE)
    this.drawScopeHudOverlay(ctx, cx, cy, radius, mag, hold, state);

    ctx.restore();
  }

  drawTargetInGlass(ctx, t, tx, ty, rangeM, pxPerMil, pal, state) {
    const angW = (t.widthM / rangeM) * RAD_TO_MIL;
    const angH = (t.heightM / rangeM) * RAD_TO_MIL;
    const pixW = Math.max(10, angW * pxPerMil);
    const pixH = Math.max(14, angH * pxPerMil);

    ctx.save();
    const hitGlow = t.hitFlash > 0.15;
    ctx.fillStyle = hitGlow ? 'rgba(50, 215, 75, 0.7)' : pal.targetFill;
    ctx.strokeStyle = hitGlow ? '#32D74B' : pal.targetStroke;
    ctx.lineWidth = 1.6;

    if (t.type === 'steel' || t.type === 'popup') {
      // Steel frame / IPSC tactical torso silhouette
      const headW = pixW * 0.42;
      const headH = pixH * 0.22;
      const torsoH = pixH - headH;

      // Ground stand posts for steel
      if (t.type === 'steel') {
        ctx.strokeStyle = 'rgba(140, 165, 185, 0.4)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(tx - pixW * 0.35, ty + pixH * 0.5);
        ctx.lineTo(tx - pixW * 0.5, ty + pixH * 0.85);
        ctx.moveTo(tx + pixW * 0.35, ty + pixH * 0.5);
        ctx.lineTo(tx + pixW * 0.5, ty + pixH * 0.85);
        ctx.stroke();
        ctx.strokeStyle = hitGlow ? '#32D74B' : pal.targetStroke;
        ctx.lineWidth = 1.6;
      }

      // Torso + Head
      ctx.beginPath();
      ctx.rect(tx - pixW / 2, ty - pixH / 2 + headH, pixW, torsoH);
      ctx.rect(tx - headW / 2, ty - pixH / 2, headW, headH);
      ctx.fill();
      ctx.stroke();

      // Center A-zone diamond
      ctx.strokeStyle = hitGlow ? '#FFFFFF' : 'rgba(255, 59, 48, 0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(tx - pixW * 0.22, ty - torsoH * 0.22, pixW * 0.44, torsoH * 0.44);
    } else if (t.type === 'vehicle' || t.type === 'convoy') {
      // Side profile armored vehicle silhouette
      const hullH = pixH * 0.62;
      const cabW = pixW * 0.48;
      const cabH = pixH * 0.38;
      ctx.beginPath();
      ctx.rect(tx - pixW / 2, ty - pixH / 2 + cabH, pixW, hullH);
      ctx.rect(tx - cabW / 2, ty - pixH / 2, cabW, cabH);
      ctx.fill();
      ctx.stroke();

      // Wheels
      const wheelR = Math.max(2.5, pixH * 0.16);
      [-0.32, 0, 0.32].forEach((f) => {
        ctx.beginPath();
        ctx.arc(tx + pixW * f, ty + pixH / 2, wheelR, 0, Math.PI * 2);
        ctx.fillStyle = '#070A0E';
        ctx.fill();
        ctx.stroke();
      });
    } else if (t.type === 'sniper') {
      // Concealed enemy sniper prone silhouette + warm thermal core
      ctx.beginPath();
      ctx.ellipse(tx, ty + pixH * 0.12, pixW * 0.55, pixH * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Scope glint if glinting
      if (state.duel.isGlinting(state.simTime)) {
        this.drawGlintStar(ctx, tx + pixW * 0.12, ty - pixH * 0.05, 22);
      }
    }

    ctx.restore();
  }

  drawGlintStar(ctx, gx, gy, size) {
    ctx.save();
    const grad = ctx.createRadialGradient(gx, gy, 1, gx, gy, size);
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(0.3, 'rgba(255, 235, 160, 0.9)');
    grad.addColorStop(1, 'rgba(255, 180, 50, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(gx, gy, size, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 230, 0.9)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(gx - size, gy);
    ctx.lineTo(gx + size, gy);
    ctx.moveTo(gx, gy - size * 0.8);
    ctx.lineTo(gx, gy + size * 0.8);
    ctx.stroke();
    ctx.restore();
  }

  drawWindMirage(ctx, cx, cy, radius, state, pal) {
    const sol = state.currentSolution;
    const cross = sol ? sol.crosswind : 0;
    const absCross = Math.abs(cross);
    const driftDir = cross >= 0 ? 1 : -1;
    const speedPx = 22 + absCross * 16;

    ctx.save();
    ctx.strokeStyle = pal.mirage;
    ctx.lineWidth = 1.3;

    const rows = 9;
    for (let r = 0; r < rows; r++) {
      const baseY = cy - radius * 0.65 + (r / (rows - 1)) * radius * 1.35;
      const offset = (state.simTime * speedPx * driftDir + r * 73) % (radius * 2.2);
      ctx.beginPath();
      for (let x = -radius; x <= radius; x += 18) {
        // Calm wind = tall boil; strong wind = flatter fast horizontal ripples
        const boilAmp = Math.max(1.2, 4.2 - absCross * 0.22);
        const waveY = baseY + Math.sin((x - offset) * 0.045 + r) * boilAmp;
        if (x === -radius) ctx.moveTo(cx + x, waveY);
        else ctx.lineTo(cx + x, waveY);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  drawFfpReticle(ctx, cx, cy, radius, pxPerMil, fovMil, pal, state) {
    ctx.save();
    ctx.strokeStyle = pal.reticle;
    ctx.fillStyle = pal.reticle;

    // Heavy outer duplex posts
    ctx.lineWidth = 2.6;
    const innerSpan = Math.min(radius * 0.72, 4.5 * pxPerMil);
    ctx.beginPath();
    ctx.moveTo(cx - radius, cy);
    ctx.lineTo(cx - innerSpan, cy);
    ctx.moveTo(cx + innerSpan, cy);
    ctx.lineTo(cx + radius, cy);
    ctx.moveTo(cx, cy + innerSpan);
    ctx.lineTo(cx, cy + radius);
    ctx.stroke();

    // Fine illuminated center stadia lines
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(cx - innerSpan, cy);
    ctx.lineTo(cx + innerSpan, cy);
    ctx.moveTo(cx, cy - radius * 0.65);
    ctx.lineTo(cx, cy + innerSpan);
    ctx.stroke();

    // MIL hash marks & Christmas-tree windage holdover grid below center!
    const maxMil = Math.floor(fovMil * 0.85);
    ctx.font = '600 9px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let m = 1; m <= maxMil; m++) {
      const off = m * pxPerMil;
      const tick = m % 2 === 0 ? 7 : 4.5;

      // Horizontal left/right windage ticks
      ctx.beginPath();
      ctx.moveTo(cx - off, cy - tick); ctx.lineTo(cx - off, cy + tick);
      ctx.moveTo(cx + off, cy - tick); ctx.lineTo(cx + off, cy + tick);
      // Vertical elevation ticks (below & above)
      ctx.moveTo(cx - tick, cy + off); ctx.lineTo(cx + tick, cy + off);
      if (m <= 3) {
        ctx.moveTo(cx - tick * 0.7, cy - off); ctx.lineTo(cx + tick * 0.7, cy - off);
      }
      ctx.stroke();

      // Numbered MIL callouts
      if (m % 2 === 0 || maxMil <= 3) {
        ctx.fillText(String(m), cx + off, cy - 12);
        ctx.fillText(String(m), cx - off, cy - 12);
        ctx.fillText(String(m), cx - 14, cy + off);
      }

      // Horus Christmas-tree windage dots below center (for combined drop + wind holdovers!)
      const treeSpan = Math.min(maxMil, m + 1);
      for (let w = 1; w <= treeSpan; w++) {
        const wx = w * pxPerMil;
        if (Math.hypot(wx, off) > radius * 0.88) continue;
        ctx.beginPath();
        ctx.arc(cx + wx, cy + off, 1.3, 0, Math.PI * 2);
        ctx.arc(cx - wx, cy + off, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Center illuminated dot
    ctx.fillStyle = '#FF3B30';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  drawScopeHudOverlay(ctx, cx, cy, radius, mag, hold, state) {
    ctx.save();
    ctx.font = '600 10px "JetBrains Mono", monospace';
    const isMoa = state.scopeUnit === 'MOA';
    const mult = isMoa ? MIL_TO_MOA : 1;

    // Top-left inside bezel area: Zoom & Reticle Unit
    ctx.textAlign = 'left';
    ctx.fillStyle = '#00F0FF';
    ctx.fillText(`FFP OPTIC // ${mag}X ZOOM [SCROLL]`, 16, 26);
    ctx.fillStyle = 'rgba(200, 225, 240, 0.78)';
    const hElev = (hold.elevMil * mult).toFixed(1);
    const hWind = (hold.windMil * mult).toFixed(1);
    ctx.fillText(`HOLDOVER: E ${hold.elevMil >= 0 ? '+' : ''}${hElev} / W ${hold.windMil >= 0 ? '+' : ''}${hWind} ${state.scopeUnit}`, 16, 42);

    // Bottom-left: Hold-Breath Stamina Bar
    const barX = 16;
    const barY = this.height - 28;
    const barW = 148;
    ctx.fillStyle = this.exhausted
      ? '#FF3B30'
      : this.holdingBreath
      ? '#32D74B'
      : 'rgba(180, 215, 232, 0.75)';
    ctx.fillText(
      this.exhausted ? 'BREATH EXHAUSTED' : this.holdingBreath ? 'HOLDING BREATH [STEADY]' : 'STEADY BREATH [HOLD SHIFT]',
      barX,
      barY - 8
    );
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.fillRect(barX, barY, barW, 6);
    ctx.fillStyle = this.exhausted ? '#FF3B30' : this.holdingBreath ? '#32D74B' : '#00F0FF';
    ctx.fillRect(barX, barY, barW * this.stamina, 6);

    // Top-right: Exit hint
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(0, 240, 255, 0.8)';
    ctx.fillText('[TAB / ESC] RETURN TO RADAR', this.width - 16, 26);
    ctx.fillStyle = 'rgba(200, 225, 240, 0.65)';
    ctx.fillText('LMB / SPACE: FIRE · MOVE MOUSE: HOLDOVER', this.width - 16, 42);

    ctx.restore();
  }
}
