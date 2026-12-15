// ============================================================================
// TOP-DOWN RANGE & RADAR MAP RENDERER — BALLISTIC RADAR // TACTICAL HUD
// HiDPI Canvas renderer with cached topographic terrain contours, 100m-1200m
// range rings, phosphor radar sweep, animated wind vanes, targets, airborne
// tracers, shockwave ripples, impact markers, and optional Scope PiP sight.
// ============================================================================

import { polarToWorld, worldToPolar } from './targets.js';
import { RAD_TO_MIL, RAD_TO_MOA, MIL_TO_RAD } from './ballistics.js';

export class RadarRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = 800;
    this.height = 600;

    // World projection parameters
    this.maxRangeM = 1240;
    this.originX = 400;
    this.originY = 560;
    this.pxPerMeter = 0.42;

    // Offscreen static backdrop cache (terrain contours + grid + range rings)
    this.bgCanvas = document.createElement('canvas');
    this.bgCtx = this.bgCanvas.getContext('2d');
    this.bgDirty = true;

    // Radar sweep state (oscillating sector scan -32° .. +32° + radial pulse)
    this.sweepAngleDeg = -32;
    this.sweepDir = 1;
    this.pulseRadiusM = 0;

    // Optic color theme ('hud' | 'nvg' | 'flir')
    this.theme = 'hud';

    this.resize();
  }

  setTheme(theme) {
    if (this.theme !== theme) {
      this.theme = theme;
      this.bgDirty = true;
    }
  }

  accentRgb() {
    if (this.theme === 'nvg') return '50, 215, 75';
    if (this.theme === 'flir') return '255, 176, 32';
    return '0, 240, 255';
  }

  accentHex() {
    if (this.theme === 'nvg') return '#32D74B';
    if (this.theme === 'flir') return '#FFB020';
    return '#00F0FF';
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    // Cap DPR at 1.5 to cut HiDPI GPU pixel fill-rate by ~44% with crisp lines
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);

    this.bgCanvas.width = this.canvas.width;
    this.bgCanvas.height = this.canvas.height;

    // Fit 0..1240m vertically with clean margins (room for top HUD + Challenge bar)
    // and generous side padding so 1200M edge labels never clip
    const topPad = 86;
    const bottomPad = 42;
    const usableH = Math.max(120, this.height - topPad - bottomPad);
    const usableW = Math.max(120, this.width - 104);

    const scaleY = usableH / this.maxRangeM;
    const scaleX = usableW / 1220; // ±610m at 1200m (~±30° sector)
    this.pxPerMeter = Math.min(scaleY, scaleX);

    this.originX = this.width * 0.5;
    this.originY = this.height - bottomPad;
    this.bgDirty = true;
  }

  worldToScreen(wx, wz) {
    return {
      x: this.originX + wx * this.pxPerMeter,
      y: this.originY - wz * this.pxPerMeter,
    };
  }

  screenToWorld(sx, sy) {
    const wx = (sx - this.originX) / this.pxPerMeter;
    const wz = (this.originY - sy) / this.pxPerMeter;
    return { wx, wz };
  }

  /**
   * Procedural terrain elevation (meters) for tactical topographic isolines.
   */
  terrainHeight(wx, wz) {
    const nx = wx * 0.0038;
    const nz = wz * 0.0034;
    let h =
      18 * Math.sin(nx * 1.4 + 0.6) * Math.cos(nz * 1.2 - 0.4) +
      11 * Math.cos(nx * 2.5 - nz * 1.9 + 1.1) +
      6 * Math.sin(nx * 4.1 + nz * 3.6);
    // Gentle upward slope downrange toward the backstop berm
    h += (wz / 1200) * 34;
    // Slight ridge on flanks
    h += Math.min(18, (Math.abs(wx) / 550) * 14);
    return h;
  }

  /**
   * Pre-render static background: dark grid, topographic contour lines,
   * azimuth sector spokes, and 100m–1200m range rings.
   */
  renderStaticBackground() {
    const ctx = this.bgCtx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Base fill (#070A0E)
    ctx.fillStyle = '#070A0E';
    ctx.fillRect(0, 0, this.width, this.height);

    // Subtle radial tactical glow centered near mid-range
    const rgb = this.accentRgb();
    const grad = ctx.createRadialGradient(
      this.originX,
      this.originY - 520 * this.pxPerMeter,
      20,
      this.originX,
      this.originY - 520 * this.pxPerMeter,
      Math.max(this.width, this.height) * 0.72
    );
    grad.addColorStop(0, `rgba(${rgb}, 0.065)`);
    grad.addColorStop(0.55, 'rgba(15, 22, 32, 0.25)');
    grad.addColorStop(1, 'rgba(7, 10, 14, 0.92)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);

    // 1. Subtle 100m Cartesian tactical grid
    ctx.lineWidth = 1;
    for (let gx = -900; gx <= 900; gx += 100) {
      const pTop = this.worldToScreen(gx, 1400);
      const pBot = this.worldToScreen(gx, -100);
      ctx.strokeStyle = gx === 0 ? 'rgba(0, 240, 255, 0.14)' : 'rgba(0, 240, 255, 0.04)';
      ctx.beginPath();
      ctx.moveTo(pTop.x, 0);
      ctx.lineTo(pBot.x, this.height);
      ctx.stroke();
    }
    for (let gz = 0; gz <= 1300; gz += 100) {
      const p = this.worldToScreen(0, gz);
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.038)';
      ctx.beginPath();
      ctx.moveTo(0, p.y);
      ctx.lineTo(this.width, p.y);
      ctx.stroke();
    }

    // 2. Topographic elevation contour lines via Marching Squares on coarse screen grid
    this.drawTerrainContours(ctx);

    // 3. Tactical firing sector fan (-30° to +30°)
    const maxArcR = 1220 * this.pxPerMeter;
    const minAz = -30;
    const maxAz = 30;
    const startRad = -Math.PI / 2 + (minAz * Math.PI) / 180;
    const endRad = -Math.PI / 2 + (maxAz * Math.PI) / 180;

    // Subtle shaded firing corridor
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(this.originX, this.originY);
    ctx.arc(this.originX, this.originY, maxArcR, startRad, endRad);
    ctx.closePath();
    ctx.fillStyle = 'rgba(0, 240, 255, 0.018)';
    ctx.fill();
    ctx.restore();

    // Azimuth radial spokes (-30°, -20°, -10°, 0°, +10°, +20°, +30°)
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let az = -30; az <= 30; az += 5) {
      const isMajor = az % 10 === 0;
      const isEdge = Math.abs(az) === 30;
      const pEnd = polarToWorld(1220, az);
      const sEnd = this.worldToScreen(pEnd.wx, pEnd.wz);

      ctx.beginPath();
      ctx.moveTo(this.originX, this.originY);
      ctx.lineTo(sEnd.x, sEnd.y);
      ctx.strokeStyle = isEdge
        ? 'rgba(0, 240, 255, 0.34)'
        : isMajor
        ? 'rgba(0, 240, 255, 0.14)'
        : 'rgba(0, 240, 255, 0.05)';
      ctx.lineWidth = isEdge ? 1.2 : 1;
      if (!isEdge && isMajor) ctx.setLineDash([4, 6]);
      else ctx.setLineDash([]);
      ctx.stroke();

      if (isMajor) {
        const pLbl = polarToWorld(1252, az);
        const sLbl = this.worldToScreen(pLbl.wx, pLbl.wz);
        ctx.fillStyle = 'rgba(0, 240, 255, 0.55)';
        const sign = az > 0 ? '+' : '';
        ctx.fillText(`${sign}${az}°`, sLbl.x, Math.max(14, sLbl.y));
      }
    }
    ctx.setLineDash([]);

    // 4. Distance Range Rings (100m to 1200m)
    for (let r = 100; r <= 1200; r += 100) {
      const isMajor = r % 300 === 0;
      const radPx = r * this.pxPerMeter;

      ctx.beginPath();
      ctx.arc(this.originX, this.originY, radPx, startRad, endRad);
      ctx.strokeStyle = isMajor ? 'rgba(0, 240, 255, 0.34)' : 'rgba(0, 240, 255, 0.14)';
      ctx.lineWidth = isMajor ? 1.3 : 0.9;
      ctx.stroke();

      // Faint outer extension outside sector for radar continuity
      ctx.beginPath();
      ctx.arc(this.originX, this.originY, radPx, endRad, endRad + 0.25);
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.05)';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(this.originX, this.originY, radPx, startRad - 0.25, startRad);
      ctx.stroke();

      // Range ring labels along right sector edge and center line for major rings
      const pRight = polarToWorld(r, 30.8);
      const sRight = this.worldToScreen(pRight.wx, pRight.wz);
      ctx.fillStyle = isMajor ? 'rgba(0, 240, 255, 0.85)' : 'rgba(0, 240, 255, 0.45)';
      ctx.font = isMajor ? '600 10px "JetBrains Mono", monospace' : '9px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`${r}M`, sRight.x + 5, sRight.y + 3);

      // Left edge label for major rings
      if (isMajor || r === 100) {
        const pLeft = polarToWorld(r, -30.8);
        const sLeft = this.worldToScreen(pLeft.wx, pLeft.wz);
        ctx.textAlign = 'right';
        ctx.fillText(`${r}M`, sLeft.x - 5, sLeft.y + 3);
      }
    }

    // 5. Firing Position Origin Marker (0m)
    ctx.fillStyle = '#00F0FF';
    ctx.beginPath();
    ctx.arc(this.originX, this.originY, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(0, 240, 255, 0.65)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(this.originX, this.originY, 10, 0, Math.PI * 2);
    ctx.stroke();

    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0, 240, 255, 0.78)';
    ctx.fillText('POS 000M', this.originX, this.originY + 22);

    ctx.restore();
    this.bgDirty = false;
  }

  /**
   * Draw clean topographic isolines using marching squares.
   */
  drawTerrainContours(ctx) {
    const step = 18;
    const cols = Math.ceil(this.width / step) + 1;
    const rows = Math.ceil(this.height / step) + 1;
    const grid = new Float32Array(cols * rows);

    for (let r = 0; r < rows; r++) {
      const sy = r * step;
      for (let c = 0; c < cols; c++) {
        const sx = c * step;
        const { wx, wz } = this.screenToWorld(sx, sy);
        grid[r * cols + c] = this.terrainHeight(wx, wz);
      }
    }

    const levels = [-8, 0, 8, 16, 24, 32, 40, 48, 56];

    for (let li = 0; li < levels.length; li++) {
      const lvl = levels[li];
      const isMajor = li % 2 === 0;
      ctx.beginPath();
      ctx.strokeStyle = isMajor ? 'rgba(0, 240, 255, 0.085)' : 'rgba(130, 175, 200, 0.045)';
      ctx.lineWidth = isMajor ? 1.1 : 0.75;

      for (let r = 0; r < rows - 1; r++) {
        const y0 = r * step;
        const y1 = y0 + step;
        for (let c = 0; c < cols - 1; c++) {
          const x0 = c * step;
          const x1 = x0 + step;

          const v0 = grid[r * cols + c];
          const v1 = grid[r * cols + (c + 1)];
          const v2 = grid[(r + 1) * cols + (c + 1)];
          const v3 = grid[(r + 1) * cols + c];

          const pts = [];
          if ((v0 < lvl) !== (v1 < lvl)) {
            const t = (lvl - v0) / (v1 - v0);
            pts.push([x0 + t * step, y0]);
          }
          if ((v1 < lvl) !== (v2 < lvl)) {
            const t = (lvl - v1) / (v2 - v1);
            pts.push([x1, y0 + t * step]);
          }
          if ((v2 < lvl) !== (v3 < lvl)) {
            const t = (lvl - v3) / (v2 - v3);
            pts.push([x0 + t * step, y1]);
          }
          if ((v3 < lvl) !== (v0 < lvl)) {
            const t = (lvl - v0) / (v3 - v0);
            pts.push([x0, y0 + t * step]);
          }

          if (pts.length === 2) {
            ctx.moveTo(pts[0][0], pts[0][1]);
            ctx.lineTo(pts[1][0], pts[1][1]);
          } else if (pts.length === 4) {
            ctx.moveTo(pts[0][0], pts[0][1]);
            ctx.lineTo(pts[1][0], pts[1][1]);
            ctx.moveTo(pts[2][0], pts[2][1]);
            ctx.lineTo(pts[3][0], pts[3][1]);
          }
        }
      }
      ctx.stroke();
    }

    // Subtle elevation tags on terrain ridges
    const elevMarkers = [
      { wx: -310, wz: 340 },
      { wx: 290, wz: 590 },
      { wx: -260, wz: 860 },
      { wx: 210, wz: 1050 },
    ];
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(0, 240, 255, 0.25)';
    ctx.textAlign = 'left';
    for (const m of elevMarkers) {
      const s = this.worldToScreen(m.wx, m.wz);
      const h = Math.round(this.terrainHeight(m.wx, m.wz));
      ctx.fillText(`ELEV ${h >= 0 ? '+' : ''}${h}m`, s.x, s.y);
    }
  }

  /**
   * Main frame render.
   */
  render(state, dt) {
    if (this.bgDirty) this.renderStaticBackground();

    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Blit cached background
    ctx.drawImage(this.bgCanvas, 0, 0, this.width, this.height);

    // Advance radar sweep beam & radial range pulse
    const sweepSpeedDegPerSec = 22;
    this.sweepAngleDeg += this.sweepDir * sweepSpeedDegPerSec * dt;
    if (this.sweepAngleDeg >= 31) {
      this.sweepAngleDeg = 31;
      this.sweepDir = -1;
    } else if (this.sweepAngleDeg <= -31) {
      this.sweepAngleDeg = -31;
      this.sweepDir = 1;
    }

    this.pulseRadiusM = (this.pulseRadiusM + dt * 210) % 1240;

    // 1. Draw radar sweep cone & radial scan ring
    this.drawRadarSweep(ctx);

    // 1b. Draw EMP global pulse ring if recently fired in Convoy Intercept
    if (state.convoyActive && state.convoy.empWaveOrigin) {
      this.drawEmpWave(ctx, state.convoy.empWaveOrigin.time, state.simTime);
    }

    // 2. Draw wind flags downrange
    this.drawWindFlags(ctx, state.windFlags, state.effectiveWindSpeed, state.effectiveWindDir, state.simTime);

    // 3. Draw targets (Free Range / Challenge targets, Hostile Convoy, OR Counter-Sniper Duel)
    if (state.convoyActive) {
      this.drawConvoyUnits(ctx, state);
    } else if (state.duelActive) {
      this.drawDuelOverlay(ctx, state);
    } else {
      this.drawTargets(ctx, state.targets, state.lockedTargetId, state.hoveredTargetId, state.simTime);
    }

    // 4. Draw persistent impact markers & shockwave ripples
    this.drawImpactMarkers(ctx, state.impactMarkers, state.simTime);
    this.drawShockwaves(ctx, state.shockwaves, state.simTime);

    // 5. Draw active airborne projectiles & live TOF countdown indicators
    this.drawActiveShots(ctx, state.activeShots, state.simTime);

    // 6. Draw aiming reticle & ballistic trajectory preview line
    if (state.cursorInCanvas) {
      this.drawAimReticle(ctx, state);
    }

    // 7. Optional Scope Sight Picture PiP (top-right or bottom-left inside canvas)
    if (state.showScopePip) {
      this.drawScopePip(ctx, state);
    }

    ctx.restore();
  }

  drawRadarSweep(ctx) {
    const rgb = this.accentRgb();
    const maxArcR = 1220 * this.pxPerMeter;
    const sweepRad = -Math.PI / 2 + (this.sweepAngleDeg * Math.PI) / 180;
    const trailSpan = 0.24 * this.sweepDir; // ~14° trailing phosphor wake

    // Phosphor wake slices (6 clean slices for low GPU overhead)
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      const f0 = i / steps;
      const f1 = (i + 1) / steps;
      const a0 = sweepRad - trailSpan * f0;
      const a1 = sweepRad - trailSpan * f1;
      const alpha = (1 - f0) * 0.085;
      ctx.beginPath();
      ctx.moveTo(this.originX, this.originY);
      ctx.arc(this.originX, this.originY, maxArcR, Math.min(a0, a1), Math.max(a0, a1));
      ctx.closePath();
      ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(4)})`;
      ctx.fill();
    }

    // Crisp leading sweep ray
    const endX = this.originX + Math.cos(sweepRad) * maxArcR;
    const endY = this.originY + Math.sin(sweepRad) * maxArcR;
    ctx.beginPath();
    ctx.moveTo(this.originX, this.originY);
    ctx.lineTo(endX, endY);
    ctx.strokeStyle = `rgba(${rgb}, 0.52)`;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Subtle expanding radar pulse ring
    const startRad = -Math.PI / 2 - (30 * Math.PI) / 180;
    const endRad = -Math.PI / 2 + (30 * Math.PI) / 180;
    const pulseAlpha = Math.max(0, 1 - this.pulseRadiusM / 1240) * 0.16;
    ctx.beginPath();
    ctx.arc(this.originX, this.originY, this.pulseRadiusM * this.pxPerMeter, startRad, endRad);
    ctx.strokeStyle = `rgba(${rgb}, ${pulseAlpha.toFixed(3)})`;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  drawEmpWave(ctx, originTime, simTime) {
    const age = simTime - originTime;
    if (age < 0 || age > 1.35) return;
    const p = age / 1.35;
    const r = p * 1260 * this.pxPerMeter;
    const startRad = -Math.PI / 2 - (31 * Math.PI) / 180;
    const endRad = -Math.PI / 2 + (31 * Math.PI) / 180;

    ctx.save();
    ctx.beginPath();
    ctx.arc(this.originX, this.originY, r, startRad, endRad);
    ctx.strokeStyle = `rgba(0, 240, 255, ${(1 - p) * 0.35})`;
    ctx.lineWidth = 9 * (1 - p * 0.5);
    ctx.stroke();
    ctx.strokeStyle = `rgba(0, 240, 255, ${(1 - p) * 0.95})`;
    ctx.lineWidth = 3.2 * (1 - p * 0.5);
    ctx.stroke();
    ctx.restore();
  }

  drawConvoyUnits(ctx, state) {
    const units = state.convoy.units;
    const empFrozen = state.convoy.isEmpActive(state.simTime);
    const droneActive = state.convoy.isDroneActive(state.simTime);

    for (const u of units) {
      const s = this.worldToScreen(u.wx, u.wz);
      const isLocked = u.id === state.lockedTargetId;
      const isHovered = u.id === state.hoveredTargetId;
      const col = u.hitFlash > 0.2 ? '#32D74B' : empFrozen ? '#00F0FF' : u.color;

      ctx.save();

      // Convoy lane dashed track + extraction exit warning tick
      const exitS = this.worldToScreen(u.exitWx, u.wz);
      ctx.strokeStyle = 'rgba(255, 59, 48, 0.14)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(exitS.x, exitS.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // EW Jammer interference pulsing aura
      if (u.kind === 'jammer') {
        const pulse = (state.simTime * 1.4) % 1;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 12 + pulse * 26, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 59, 48, ${(1 - pulse) * 0.55})`;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // EMP freeze ring
      if (empFrozen) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, 15, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.85)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Forward velocity arrow (unless EMP stalled)
      if (!empFrozen) {
        const arrowStart = u.dir * 10;
        const arrowEnd = u.dir * 24;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(s.x + arrowStart, s.y);
        ctx.lineTo(s.x + arrowEnd, s.y);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(s.x + arrowEnd, s.y);
        ctx.lineTo(s.x + arrowEnd - u.dir * 4, s.y - 3);
        ctx.lineTo(s.x + arrowEnd - u.dir * 4, s.y + 3);
        ctx.closePath();
        ctx.fill();
      }

      // Unit class silhouette
      ctx.fillStyle = 'rgba(15, 22, 32, 0.94)';
      ctx.strokeStyle = col;
      ctx.lineWidth = isLocked ? 2.2 : 1.7;

      if (u.kind === 'scout') {
        // Fast tactical wedge
        ctx.beginPath();
        ctx.moveTo(s.x + u.dir * 9, s.y);
        ctx.lineTo(s.x - u.dir * 7, s.y - 5);
        ctx.lineTo(s.x - u.dir * 7, s.y + 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (u.kind === 'apc') {
        // Armored 6x6 APC
        ctx.beginPath();
        ctx.rect(s.x - 9, s.y - 4.5, 18, 9);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 2.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Heavy EW Jammer Truck
        ctx.beginPath();
        ctx.rect(s.x - 11, s.y - 5.5, 22, 11);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#FF3B30';
        ctx.beginPath();
        ctx.arc(s.x, s.y, 3.2, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Armor / HP Pips above vehicle
      if (u.maxHp > 1) {
        const pipW = 5;
        const gap = 2;
        const totalW = u.maxHp * pipW + (u.maxHp - 1) * gap;
        const startX = s.x - totalW / 2;
        for (let p = 0; p < u.maxHp; p++) {
          ctx.fillStyle = p < u.hp ? col : 'rgba(255, 255, 255, 0.14)';
          ctx.fillRect(startX + p * (pipW + gap), s.y - 12, pipW, 3);
        }
      }

      // Predicted lead point when locked, hovered, or Recon Drone active
      if ((isLocked || isHovered || droneActive) && !empFrozen) {
        const estTof = u.rangeM / 680;
        const leadWx = u.wx + u.vx * estTof;
        const leadS = this.worldToScreen(leadWx, u.wz);
        ctx.strokeStyle = droneActive ? '#00F0FF' : 'rgba(255, 184, 0, 0.78)';
        ctx.lineWidth = 1.1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(leadS.x, leadS.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(leadS.x, leadS.y, 3.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Lock / Drone brackets
      if (isLocked || isHovered || droneActive) {
        const b = 14;
        const c = 4.5;
        ctx.strokeStyle = isLocked ? '#00F0FF' : droneActive ? 'rgba(50, 215, 75, 0.7)' : 'rgba(0, 240, 255, 0.5)';
        ctx.lineWidth = isLocked ? 1.8 : 1.1;
        ctx.beginPath();
        ctx.moveTo(s.x - b, s.y - b + c); ctx.lineTo(s.x - b, s.y - b); ctx.lineTo(s.x - b + c, s.y - b);
        ctx.moveTo(s.x + b - c, s.y - b); ctx.lineTo(s.x + b, s.y - b); ctx.lineTo(s.x + b, s.y - b + c);
        ctx.moveTo(s.x + b, s.y + b - c); ctx.lineTo(s.x + b, s.y + b); ctx.lineTo(s.x + b - c, s.y + b);
        ctx.moveTo(s.x - b + c, s.y + b); ctx.lineTo(s.x - b, s.y + b); ctx.lineTo(s.x - b, s.y + b - c);
        ctx.stroke();
      }

      // Labels
      ctx.font = isLocked ? '700 9.5px "JetBrains Mono", monospace' : '9px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = isLocked ? '#00F0FF' : col;
      ctx.fillText(`${u.id} ${Math.round(u.rangeM)}M`, s.x + 15, s.y - 5);

      ctx.font = '8px "JetBrains Mono", monospace';
      ctx.fillStyle = empFrozen ? '#00F0FF' : 'rgba(220, 235, 245, 0.78)';
      const subTag = empFrozen
        ? 'EMP STALLED'
        : `${u.label} · ${u.speedMs.toFixed(0)}M/S`;
      ctx.fillText(subTag, s.x + 15, s.y + 6);

      ctx.restore();
    }
  }

  /**
   * Counter-Sniper Duel radar visuals: acoustic bearing triangulation cones,
   * Recon Flare illumination pools, incoming tracers, ridge glints, and FLIR heat!
   */
  drawDuelOverlay(ctx, state) {
    const duel = state.duel;
    const simTime = state.simTime;

    // 1. Recon Flare illumination pools
    for (const f of duel.flares) {
      const remain = Math.max(0, f.expiresAt - simTime);
      const fade = Math.min(1, remain / 1.5);
      const s = this.worldToScreen(f.wx, f.wz);
      const rPx = f.radiusM * this.pxPerMeter;

      const grad = ctx.createRadialGradient(s.x, s.y, 4, s.x, s.y, rPx);
      grad.addColorStop(0, `rgba(255, 220, 120, ${0.28 * fade})`);
      grad.addColorStop(0.65, `rgba(255, 176, 32, ${0.12 * fade})`);
      grad.addColorStop(1, 'rgba(255, 176, 32, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(s.x, s.y, rPx, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(255, 200, 75, ${0.55 * fade})`;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(s.x, s.y, rPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Flare core burn
      ctx.fillStyle = `rgba(255, 250, 210, ${fade})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Acoustic Bearing Triangulation Cones & Range Arcs
    for (const c of duel.acousticClues) {
      const age = simTime - c.createdAt;
      const alpha = Math.max(0.12, 1 - age / 18);
      const minR = Math.max(80, c.estRangeM - c.rngSpreadM) * this.pxPerMeter;
      const maxR = Math.min(1220, c.estRangeM + c.rngSpreadM) * this.pxPerMeter;
      const midR = c.estRangeM * this.pxPerMeter;
      const a0 = -Math.PI / 2 + ((c.azDeg - c.azSpreadDeg) * Math.PI) / 180;
      const a1 = -Math.PI / 2 + ((c.azDeg + c.azSpreadDeg) * Math.PI) / 180;

      // Shaded triangulation sector band
      ctx.save();
      ctx.beginPath();
      ctx.arc(this.originX, this.originY, maxR, a0, a1);
      ctx.arc(this.originX, this.originY, minR, a1, a0, true);
      ctx.closePath();
      ctx.fillStyle = `rgba(255, 59, 48, ${(0.12 * alpha).toFixed(3)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 59, 48, ${(0.52 * alpha).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 4]);
      ctx.stroke();

      // Center estimated range arc
      ctx.beginPath();
      ctx.arc(this.originX, this.originY, midR, a0, a1);
      ctx.strokeStyle = `rgba(255, 184, 0, ${(0.75 * alpha).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([]);
      ctx.stroke();

      const lblW = polarToWorld(c.estRangeM + c.rngSpreadM * 0.55, c.azDeg);
      const lblS = this.worldToScreen(lblW.wx, lblW.wz);
      ctx.font = '600 8.5px "JetBrains Mono", monospace';
      ctx.fillStyle = `rgba(255, 184, 0, ${(0.85 * alpha).toFixed(3)})`;
      ctx.textAlign = 'center';
      ctx.fillText(`ACOUSTIC #${c.shotNum} ~${Math.round(c.estRangeM)}M`, lblS.x, lblS.y);
      ctx.restore();
    }

    // 3. Incoming Enemy Sniper Tracers
    for (const tr of duel.incomingTracers) {
      const frac = Math.max(0, Math.min(1, (simTime - tr.fireTime) / Math.max(0.05, tr.tof)));
      const tailFrac = Math.max(0, frac - 0.28);
      const curWx = tr.startWx + (tr.endWx - tr.startWx) * frac;
      const curWz = tr.startWz + (tr.endWz - tr.startWz) * frac;
      const tailWx = tr.startWx + (tr.endWx - tr.startWx) * tailFrac;
      const tailWz = tr.startWz + (tr.endWz - tr.startWz) * tailFrac;

      const sCur = this.worldToScreen(curWx, curWz);
      const sTail = this.worldToScreen(tailWx, tailWz);
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 59, 48, 0.35)';
      ctx.lineWidth = 6.0;
      ctx.beginPath();
      ctx.moveTo(sTail.x, sTail.y);
      ctx.lineTo(sCur.x, sCur.y);
      ctx.stroke();
      ctx.strokeStyle = '#FF3B30';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }

    // 4. Concealed Enemy Sniper: Glint Flash, FLIR Thermal Signature, or Exposed Position
    const enemy = duel.enemy;
    if (!enemy) return;
    const es = this.worldToScreen(enemy.wx, enemy.wz);
    const exposed = simTime < duel.enemyExposedUntil;
    const flirDetected = !exposed && state.opticTheme === 'flir' && duel.acousticClues.length > 0;
    const glinting = duel.isGlinting(simTime);

    if (glinting) {
      // Sharp blinding white-amber specular glint on ridge!
      ctx.save();
      const grad = ctx.createRadialGradient(es.x, es.y, 1, es.x, es.y, 20);
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.35, 'rgba(255, 235, 160, 0.92)');
      grad.addColorStop(1, 'rgba(255, 180, 50, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(es.x, es.y, 20, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#FFFCE0';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(es.x - 16, es.y); ctx.lineTo(es.x + 16, es.y);
      ctx.moveTo(es.x, es.y - 14); ctx.lineTo(es.x, es.y + 14);
      ctx.stroke();

      ctx.font = '700 8.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#FFF5C0';
      ctx.textAlign = 'left';
      ctx.fillText('GLINT!', es.x + 14, es.y - 6);
      ctx.restore();
    }

    if (exposed) {
      ctx.save();
      const isLocked = state.lockedTargetId === enemy.id;
      const b = 13;
      const c = 4.5;
      ctx.strokeStyle = '#FF3B30';
      ctx.lineWidth = isLocked ? 2.0 : 1.5;
      ctx.beginPath();
      ctx.moveTo(es.x - b, es.y - b + c); ctx.lineTo(es.x - b, es.y - b); ctx.lineTo(es.x - b + c, es.y - b);
      ctx.moveTo(es.x + b - c, es.y - b); ctx.lineTo(es.x + b, es.y - b); ctx.lineTo(es.x + b, es.y - b + c);
      ctx.moveTo(es.x + b, es.y + b - c); ctx.lineTo(es.x + b, es.y + b); ctx.lineTo(es.x + b - c, es.y + b);
      ctx.moveTo(es.x - b + c, es.y + b); ctx.lineTo(es.x - b, es.y + b); ctx.lineTo(es.x - b, es.y + b - c);
      ctx.stroke();

      ctx.fillStyle = '#FF3B30';
      ctx.beginPath();
      ctx.arc(es.x, es.y, 4.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#FF3B30';
      ctx.textAlign = 'left';
      ctx.fillText(`${enemy.id} · ${Math.round(enemy.rangeM)}M`, es.x + 15, es.y - 5);
      ctx.font = '700 8px "JetBrains Mono", monospace';
      ctx.fillStyle = '#FFE08A';
      ctx.fillText('EXPOSED — ENGAGE!', es.x + 15, es.y + 6);
      ctx.restore();
    } else if (flirDetected) {
      // Faint pulsing FLIR thermal heat signature!
      ctx.save();
      const pulse = 0.55 + 0.45 * Math.sin(simTime * 5.2);
      const grad = ctx.createRadialGradient(es.x, es.y, 1, es.x, es.y, 12);
      grad.addColorStop(0, `rgba(255, 255, 230, ${(0.85 * pulse).toFixed(2)})`);
      grad.addColorStop(0.5, `rgba(255, 176, 32, ${(0.45 * pulse).toFixed(2)})`);
      grad.addColorStop(1, 'rgba(255, 176, 32, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(es.x, es.y, 12, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '600 8.5px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(255, 220, 120, 0.85)';
      ctx.textAlign = 'left';
      ctx.fillText(`THERMAL ~${Math.round(enemy.rangeM)}M`, es.x + 11, es.y + 3);
      ctx.restore();
    }
  }

  drawWindFlags(ctx, flags, windSpeed, windFromDeg, simTime) {
    // Wind blows TOWARD (windFromDeg + 180)
    // On screen: North (0°) is UP (-y), East (90°) is RIGHT (+x)
    const blowDeg = (windFromDeg + 180) % 360;
    const blowRad = ((blowDeg - 90) * Math.PI) / 180;

    for (const f of flags) {
      const s = this.worldToScreen(f.wx, f.wz);
      const localSpeed = windSpeed * f.gustScale;
      const flutter = Math.sin(simTime * (3.5 + localSpeed * 0.65) + f.phase) * (0.06 + Math.min(0.22, localSpeed * 0.014));
      const ang = blowRad + flutter;

      // Flag length scales with wind speed (minimum stub when calm)
      const len = 7 + Math.min(22, localSpeed * 1.45);
      const tipX = s.x + Math.cos(ang) * len;
      const tipY = s.y + Math.sin(ang) * len;

      // Subtle anchor post
      ctx.fillStyle = 'rgba(0, 240, 255, 0.55)';
      ctx.beginPath();
      ctx.arc(s.x, s.y, 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Pennant / wind streamer triangle
      const perpX = -Math.sin(ang);
      const perpY = Math.cos(ang);
      const baseHalf = 3.2;

      ctx.beginPath();
      ctx.moveTo(s.x + perpX * baseHalf, s.y + perpY * baseHalf);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(s.x - perpX * baseHalf, s.y - perpY * baseHalf);
      ctx.closePath();

      // Color shifts from calm cyan to strong wind amber/red
      const color =
        localSpeed >= 12
          ? 'rgba(255, 59, 48, 0.82)'
          : localSpeed >= 6
          ? 'rgba(255, 184, 0, 0.80)'
          : 'rgba(0, 240, 255, 0.72)';
      ctx.fillStyle = color;
      ctx.fill();

      // Tiny wind speed label beside flag
      ctx.font = '8px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(160, 195, 215, 0.58)';
      ctx.textAlign = 'center';
      ctx.fillText(`${localSpeed.toFixed(1)}m/s`, s.x, s.y + 13);
    }
  }

  drawTargets(ctx, targets, lockedTargetId, hoveredTargetId, simTime) {
    for (const t of targets) {
      const s = this.worldToScreen(t.wx, t.wz);
      const isLocked = t.id === lockedTargetId;
      const isHovered = t.id === hoveredTargetId;
      const isPriority = t.isChallengeTarget;

      // Radar sweep ping highlight when beam crosses target azimuth
      const sweepDiff = Math.abs(this.sweepAngleDeg - t.azimuthDeg);
      const sweepPing = Math.max(0, 1 - sweepDiff / 7);

      // Base visibility for dropped pop-up targets
      const alpha = t.type === 'popup' ? 0.25 + 0.75 * t.popState : 1.0;

      ctx.save();
      ctx.globalAlpha = alpha;

      // Priority Challenge Target beacon rings
      if (isPriority) {
        const pulse = (simTime * 1.8) % 1;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 12 + pulse * 18, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 59, 48, ${(1 - pulse) * 0.85})`;
        ctx.lineWidth = 1.8;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(s.x, s.y, 13, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 59, 48, 0.9)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Sweep echo ring
      if (sweepPing > 0.1 && t.active) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, 8 + (1 - sweepPing) * 10, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(0, 240, 255, ${sweepPing * 0.45})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // Hit flash green halo
      if (t.hitFlash > 0) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, 10 + (1 - t.hitFlash) * 14, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(50, 215, 75, ${t.hitFlash})`;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }

      // Draw type-specific icon
      const mainColor =
        t.hitFlash > 0.2
          ? '#32D74B'
          : isPriority
          ? '#FF3B30'
          : isLocked
          ? '#00F0FF'
          : t.type === 'vehicle'
          ? '#FFB800'
          : t.type === 'popup'
          ? '#7DE8FF'
          : '#D8F3FF';

      if (t.type === 'steel') {
        // Steel plate octagonal/square gong icon
        const sz = isLocked || isHovered ? 6.5 : 5.5;
        ctx.fillStyle = 'rgba(15, 22, 32, 0.9)';
        ctx.strokeStyle = mainColor;
        ctx.lineWidth = isLocked ? 2 : 1.5;
        ctx.beginPath();
        ctx.rect(s.x - sz, s.y - sz, sz * 2, sz * 2);
        ctx.fill();
        ctx.stroke();

        // Center bullseye dot
        ctx.fillStyle = mainColor;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (t.type === 'popup') {
        // Diamond tactical silhouette icon
        const sz = (isLocked || isHovered ? 7.5 : 6.5) * (0.65 + 0.35 * t.popState);
        ctx.fillStyle = t.active ? 'rgba(15, 22, 32, 0.9)' : 'rgba(15, 22, 32, 0.4)';
        ctx.strokeStyle = mainColor;
        ctx.lineWidth = isLocked ? 2 : 1.4;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y - sz);
        ctx.lineTo(s.x + sz, s.y);
        ctx.lineTo(s.x, s.y + sz);
        ctx.lineTo(s.x - sz, s.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        if (t.active) {
          ctx.fillStyle = mainColor;
          ctx.beginPath();
          ctx.arc(s.x, s.y, 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (t.type === 'vehicle') {
        // Moving armored vehicle hull + velocity lead vector
        const vLen = 14;
        const vH = 7;
        const dir = t.dir;

        // Patrol track faint dashed line
        const pMin = this.worldToScreen(t.wxMin, t.wz);
        const pMax = this.worldToScreen(t.wxMax, t.wz);
        ctx.strokeStyle = 'rgba(255, 184, 0, 0.14)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.moveTo(pMin.x, pMin.y);
        ctx.lineTo(pMax.x, pMax.y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Forward velocity arrow
        ctx.strokeStyle = mainColor;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(s.x + dir * (vLen * 0.6), s.y);
        ctx.lineTo(s.x + dir * (vLen * 0.6 + 14), s.y);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(s.x + dir * (vLen * 0.6 + 14), s.y);
        ctx.lineTo(s.x + dir * (vLen * 0.6 + 10), s.y - 3);
        ctx.lineTo(s.x + dir * (vLen * 0.6 + 10), s.y + 3);
        ctx.closePath();
        ctx.fillStyle = mainColor;
        ctx.fill();

        // Armored chassis box
        ctx.fillStyle = 'rgba(15, 22, 32, 0.92)';
        ctx.strokeStyle = mainColor;
        ctx.lineWidth = isLocked ? 2 : 1.6;
        ctx.beginPath();
        ctx.rect(s.x - vLen / 2, s.y - vH / 2, vLen, vH);
        ctx.fill();
        ctx.stroke();

        // Turret center dot
        ctx.fillStyle = mainColor;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 2.2, 0, Math.PI * 2);
        ctx.fill();

        // When locked/hovered, draw subtle predicted LEAD point ahead of moving vehicle
        if (isLocked || isHovered) {
          const estTof = t.rangeM / 680;
          const leadWx = t.wx + t.vx * estTof;
          const leadS = this.worldToScreen(leadWx, t.wz);
          ctx.strokeStyle = 'rgba(255, 184, 0, 0.75)';
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(s.x, s.y);
          ctx.lineTo(leadS.x, leadS.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(leadS.x, leadS.y, 3.5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Locked / Hovered tactical corner brackets
      if (isLocked || isHovered) {
        const b = 12;
        const c = 4.5;
        ctx.strokeStyle = isLocked ? '#00F0FF' : 'rgba(0, 240, 255, 0.55)';
        ctx.lineWidth = isLocked ? 1.6 : 1.1;
        ctx.beginPath();
        // Top-left
        ctx.moveTo(s.x - b, s.y - b + c);
        ctx.lineTo(s.x - b, s.y - b);
        ctx.lineTo(s.x - b + c, s.y - b);
        // Top-right
        ctx.moveTo(s.x + b - c, s.y - b);
        ctx.lineTo(s.x + b, s.y - b);
        ctx.lineTo(s.x + b, s.y - b + c);
        // Bottom-right
        ctx.moveTo(s.x + b, s.y + b - c);
        ctx.lineTo(s.x + b, s.y + b);
        ctx.lineTo(s.x + b - c, s.y + b);
        // Bottom-left
        ctx.moveTo(s.x - b + c, s.y + b);
        ctx.lineTo(s.x - b, s.y + b);
        ctx.lineTo(s.x - b, s.y + b - c);
        ctx.stroke();
      }

      // Target ID & live distance tag
      ctx.font = isPriority || isLocked ? '600 9.5px "JetBrains Mono", monospace' : '9px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = isPriority ? '#FF3B30' : isLocked ? '#00F0FF' : 'rgba(180, 215, 232, 0.72)';
      const tag = `${t.id} ${Math.round(t.rangeM)}M`;
      ctx.fillText(tag, s.x + 12, s.y - 6);

      if (t.type === 'vehicle') {
        ctx.font = '8px "JetBrains Mono", monospace';
        ctx.fillStyle = 'rgba(255, 184, 0, 0.78)';
        ctx.fillText(`${t.dir > 0 ? '→' : '←'} ${t.speedMs.toFixed(1)}M/S`, s.x + 12, s.y + 5);
      } else if (isPriority) {
        ctx.font = '700 8.5px "JetBrains Mono", monospace';
        ctx.fillStyle = '#FF3B30';
        ctx.fillText('PRIORITY', s.x + 12, s.y + 5);
      }

      ctx.restore();
    }
  }

  /**
   * Counter-Sniper Duel radar visuals: acoustic bearing triangulation cones,
   * Recon Flare illumination pools, incoming tracers, ridge glints, and FLIR heat!
   */
  drawDuelOverlay(ctx, state) {
    const duel = state.duel;
    const simTime = state.simTime;

    // 1. Recon Flare illumination pools
    for (const f of duel.flares) {
      const remain = Math.max(0, f.expiresAt - simTime);
      const fade = Math.min(1, remain / 1.5);
      const s = this.worldToScreen(f.wx, f.wz);
      const rPx = f.radiusM * this.pxPerMeter;

      const grad = ctx.createRadialGradient(s.x, s.y, 4, s.x, s.y, rPx);
      grad.addColorStop(0, `rgba(255, 220, 120, ${0.28 * fade})`);
      grad.addColorStop(0.65, `rgba(255, 176, 32, ${0.12 * fade})`);
      grad.addColorStop(1, 'rgba(255, 176, 32, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(s.x, s.y, rPx, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(255, 200, 75, ${0.55 * fade})`;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(s.x, s.y, rPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Flare core burn
      ctx.fillStyle = `rgba(255, 250, 210, ${fade})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Acoustic Bearing Triangulation Cones & Range Arcs
    for (const c of duel.acousticClues) {
      const age = simTime - c.createdAt;
      const alpha = Math.max(0.12, 1 - age / 18);
      const minR = Math.max(80, c.estRangeM - c.rngSpreadM) * this.pxPerMeter;
      const maxR = Math.min(1220, c.estRangeM + c.rngSpreadM) * this.pxPerMeter;
      const midR = c.estRangeM * this.pxPerMeter;
      const a0 = -Math.PI / 2 + ((c.azDeg - c.azSpreadDeg) * Math.PI) / 180;
      const a1 = -Math.PI / 2 + ((c.azDeg + c.azSpreadDeg) * Math.PI) / 180;

      // Shaded triangulation sector band
      ctx.save();
      ctx.beginPath();
      ctx.arc(this.originX, this.originY, maxR, a0, a1);
      ctx.arc(this.originX, this.originY, minR, a1, a0, true);
      ctx.closePath();
      ctx.fillStyle = `rgba(255, 59, 48, ${(0.12 * alpha).toFixed(3)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 59, 48, ${(0.52 * alpha).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 4]);
      ctx.stroke();

      // Center estimated range arc
      ctx.beginPath();
      ctx.arc(this.originX, this.originY, midR, a0, a1);
      ctx.strokeStyle = `rgba(255, 184, 0, ${(0.75 * alpha).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([]);
      ctx.stroke();

      const lblW = polarToWorld(c.estRangeM + c.rngSpreadM * 0.55, c.azDeg);
      const lblS = this.worldToScreen(lblW.wx, lblW.wz);
      ctx.font = '600 8.5px "JetBrains Mono", monospace';
      ctx.fillStyle = `rgba(255, 184, 0, ${(0.85 * alpha).toFixed(3)})`;
      ctx.textAlign = 'center';
      ctx.fillText(`ACOUSTIC #${c.shotNum} ~${Math.round(c.estRangeM)}M`, lblS.x, lblS.y);
      ctx.restore();
    }

    // 3. Incoming Enemy Sniper Tracers
    for (const tr of duel.incomingTracers) {
      const frac = Math.max(0, Math.min(1, (simTime - tr.fireTime) / Math.max(0.05, tr.tof)));
      const tailFrac = Math.max(0, frac - 0.28);
      const curWx = tr.startWx + (tr.endWx - tr.startWx) * frac;
      const curWz = tr.startWz + (tr.endWz - tr.startWz) * frac;
      const tailWx = tr.startWx + (tr.endWx - tr.startWx) * tailFrac;
      const tailWz = tr.startWz + (tr.endWz - tr.startWz) * tailFrac;

      const sCur = this.worldToScreen(curWx, curWz);
      const sTail = this.worldToScreen(tailWx, tailWz);
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 59, 48, 0.35)';
      ctx.lineWidth = 6.0;
      ctx.beginPath();
      ctx.moveTo(sTail.x, sTail.y);
      ctx.lineTo(sCur.x, sCur.y);
      ctx.stroke();
      ctx.strokeStyle = '#FF3B30';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }

    // 4. Concealed Enemy Sniper: Glint Flash, FLIR Thermal Signature, or Exposed Position
    const enemy = duel.enemy;
    if (!enemy) return;
    const es = this.worldToScreen(enemy.wx, enemy.wz);
    const exposed = simTime < duel.enemyExposedUntil;
    const flirDetected = !exposed && state.opticTheme === 'flir' && duel.acousticClues.length > 0;
    const glinting = duel.isGlinting(simTime);

    if (glinting) {
      // Sharp blinding white-amber specular glint on ridge!
      ctx.save();
      const grad = ctx.createRadialGradient(es.x, es.y, 1, es.x, es.y, 20);
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.35, 'rgba(255, 235, 160, 0.92)');
      grad.addColorStop(1, 'rgba(255, 180, 50, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(es.x, es.y, 20, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#FFFCE0';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(es.x - 16, es.y); ctx.lineTo(es.x + 16, es.y);
      ctx.moveTo(es.x, es.y - 14); ctx.lineTo(es.x, es.y + 14);
      ctx.stroke();

      ctx.font = '700 8.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#FFF5C0';
      ctx.textAlign = 'left';
      ctx.fillText('GLINT!', es.x + 14, es.y - 6);
      ctx.restore();
    }

    if (exposed) {
      ctx.save();
      const isLocked = state.lockedTargetId === enemy.id;
      const b = 13;
      const c = 4.5;
      ctx.strokeStyle = '#FF3B30';
      ctx.lineWidth = isLocked ? 2.0 : 1.5;
      ctx.beginPath();
      ctx.moveTo(es.x - b, es.y - b + c); ctx.lineTo(es.x - b, es.y - b); ctx.lineTo(es.x - b + c, es.y - b);
      ctx.moveTo(es.x + b - c, es.y - b); ctx.lineTo(es.x + b, es.y - b); ctx.lineTo(es.x + b, es.y - b + c);
      ctx.moveTo(es.x + b, es.y + b - c); ctx.lineTo(es.x + b, es.y + b); ctx.lineTo(es.x + b - c, es.y + b);
      ctx.moveTo(es.x - b + c, es.y + b); ctx.lineTo(es.x - b, es.y + b); ctx.lineTo(es.x - b, es.y + b - c);
      ctx.stroke();

      ctx.fillStyle = '#FF3B30';
      ctx.beginPath();
      ctx.arc(es.x, es.y, 4.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#FF3B30';
      ctx.textAlign = 'left';
      ctx.fillText(`${enemy.id} · ${Math.round(enemy.rangeM)}M`, es.x + 15, es.y - 5);
      ctx.font = '700 8px "JetBrains Mono", monospace';
      ctx.fillStyle = '#FFE08A';
      ctx.fillText('EXPOSED — ENGAGE!', es.x + 15, es.y + 6);
      ctx.restore();
    } else if (flirDetected) {
      // Faint pulsing FLIR thermal heat signature!
      ctx.save();
      const pulse = 0.55 + 0.45 * Math.sin(simTime * 5.2);
      const grad = ctx.createRadialGradient(es.x, es.y, 1, es.x, es.y, 12);
      grad.addColorStop(0, `rgba(255, 255, 230, ${(0.85 * pulse).toFixed(2)})`);
      grad.addColorStop(0.5, `rgba(255, 176, 32, ${(0.45 * pulse).toFixed(2)})`);
      grad.addColorStop(1, 'rgba(255, 176, 32, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(es.x, es.y, 12, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '600 8.5px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(255, 220, 120, 0.85)';
      ctx.textAlign = 'left';
      ctx.fillText(`THERMAL ~${Math.round(enemy.rangeM)}M`, es.x + 11, es.y + 3);
      ctx.restore();
    }
  }

  drawActiveShots(ctx, activeShots, simTime) {
    for (const shot of activeShots) {
      const elapsed = simTime - shot.fireTime;
      const frac = Math.max(0, Math.min(1, elapsed / shot.tof));
      const aimRad = (shot.aimAzimuthDeg * Math.PI) / 180;
      const fwdX = Math.sin(aimRad);
      const fwdZ = Math.cos(aimRad);
      const rightX = Math.cos(aimRad);
      const rightZ = -Math.sin(aimRad);

      // Build screen path from trajectory samples up to current flight time
      const samples = shot.samples;
      if (samples && samples.length > 1) {
        ctx.beginPath();
        let curScreen = this.worldToScreen(0, 0);
        ctx.moveTo(curScreen.x, curScreen.y);

        for (let i = 1; i < samples.length; i++) {
          const prev = samples[i - 1];
          const curr = samples[i];
          if (curr.t <= elapsed) {
            const wx = curr.z * fwdX + curr.x * rightX;
            const wz = curr.z * fwdZ + curr.x * rightZ;
            curScreen = this.worldToScreen(wx, wz);
            ctx.lineTo(curScreen.x, curScreen.y);
          } else {
            const sub = (elapsed - prev.t) / Math.max(0.0001, curr.t - prev.t);
            const iz = prev.z + sub * (curr.z - prev.z);
            const ix = prev.x + sub * (curr.x - prev.x);
            const wx = iz * fwdX + ix * rightX;
            const wz = iz * fwdZ + ix * rightZ;
            curScreen = this.worldToScreen(wx, wz);
            ctx.lineTo(curScreen.x, curScreen.y);
            break;
          }
        }

        // Glowing tracer tail (double-stroke halo avoids expensive GPU shadowBlur)
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.28)';
        ctx.lineWidth = 5.0;
        ctx.stroke();
        ctx.strokeStyle = shot.tracerColor || '#00F0FF';
        ctx.lineWidth = 2.0;
        ctx.stroke();

        // Bright projectile tip
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(curScreen.x, curScreen.y, 2.8, 0, Math.PI * 2);
        ctx.fill();

        // Live TOF countdown arc at aimed destination
        const destW = polarToWorld(shot.aimRangeM, shot.aimAzimuthDeg);
        const destS = this.worldToScreen(destW.wx, destW.wz);
        const remain = Math.max(0, shot.tof - elapsed);

        ctx.beginPath();
        ctx.arc(destS.x, destS.y, 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.78)';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.font = '600 9px "JetBrains Mono", monospace';
        ctx.fillStyle = '#00F0FF';
        ctx.textAlign = 'center';
        ctx.fillText(`TOF ${remain.toFixed(2)}s`, destS.x, destS.y - 19);
      }
    }
  }

  drawShockwaves(ctx, shockwaves, simTime) {
    for (const sw of shockwaves) {
      const age = simTime - sw.createdAt;
      const life = sw.explosion ? 1.45 : sw.hit ? 1.15 : 0.9;
      if (age > life) continue;
      const p = age / life;
      const s = this.worldToScreen(sw.wx, sw.wz);

      if (sw.explosion) {
        // Multi-layered fiery blast explosion (HE-T round or destroyed vehicle!)
        const maxR = sw.blastPx || 54;
        const coreR = Math.max(2, (1 - p) * 18);
        const blastR = 6 + p * maxR;

        // Fiery core flash
        if (p < 0.45) {
          ctx.fillStyle = `rgba(255, 240, 190, ${(1 - p / 0.45) * 0.85})`;
          ctx.beginPath();
          ctx.arc(s.x, s.y, coreR, 0, Math.PI * 2);
          ctx.fill();
        }

        // Expanding orange/red shockwave rings
        ctx.beginPath();
        ctx.arc(s.x, s.y, blastR, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 110, 35, ${(1 - p) * 0.16})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(255, 140, 40, ${(1 - p) * 0.95})`;
        ctx.lineWidth = 2.8 * (1 - p * 0.5);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(s.x, s.y, blastR * 0.62, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 59, 48, ${(1 - p) * 0.78})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        for (const sp of sw.sparks) {
          const sx = s.x + sp.vx * age * 58;
          const sy = s.y + sp.vy * age * 58;
          ctx.fillStyle = `rgba(255, 184, 60, ${Math.max(0, 1 - p * 1.15)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, 2.1 * (1 - p * 0.45), 0, Math.PI * 2);
          ctx.fill();
        }

        if (sw.label) {
          ctx.font = '700 10.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = `rgba(255, 200, 75, ${Math.min(1, (1 - p) * 1.8)})`;
          ctx.fillText(sw.label, s.x, s.y - 20 - p * 22);
        }
        continue;
      }

      const colorRgb = sw.hit ? '50, 215, 75' : '255, 59, 48';

      // Primary expanding shockwave ring
      const r1 = 4 + p * (sw.hit ? 38 : 26);
      ctx.beginPath();
      ctx.arc(s.x, s.y, r1, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${colorRgb}, ${(1 - p) * 0.95})`;
      ctx.lineWidth = 2.4 * (1 - p * 0.6);
      ctx.stroke();

      // Secondary inner acoustic ripple
      if (p > 0.12) {
        const p2 = (p - 0.12) / 0.88;
        const r2 = 3 + p2 * (sw.hit ? 22 : 14);
        ctx.beginPath();
        ctx.arc(s.x, s.y, r2, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${colorRgb}, ${(1 - p2) * 0.55})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // Impact sparks/splash particles
      for (const sp of sw.sparks) {
        const sx = s.x + sp.vx * age * 40;
        const sy = s.y + sp.vy * age * 40;
        ctx.fillStyle = `rgba(${colorRgb}, ${Math.max(0, 1 - p * 1.3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, 1.6 * (1 - p * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }

      // Floating impact callout badge
      if (sw.label) {
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = `rgba(${colorRgb}, ${Math.min(1, (1 - p) * 1.6)})`;
        ctx.fillText(sw.label, s.x, s.y - 16 - p * 18);
      }
    }
  }

  drawImpactMarkers(ctx, markers, simTime) {
    for (const m of markers) {
      const age = simTime - m.createdAt;
      const alpha = Math.max(0.28, 1 - age / 45);
      const s = this.worldToScreen(m.wx, m.wz);
      const col = m.hit ? `rgba(50, 215, 75, ${alpha})` : `rgba(255, 59, 48, ${alpha})`;

      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 1.4;

      if (m.hit) {
        // Confirmed hit crisp green cross + dot
        ctx.beginPath();
        ctx.arc(s.x, s.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Miss red X marker
        const d = 3.5;
        ctx.beginPath();
        ctx.moveTo(s.x - d, s.y - d);
        ctx.lineTo(s.x + d, s.y + d);
        ctx.moveTo(s.x + d, s.y - d);
        ctx.lineTo(s.x - d, s.y + d);
        ctx.stroke();
      }
    }
  }

  drawAimReticle(ctx, state) {
    const s = { x: state.cursorScreenX, y: state.cursorScreenY };

    // Faint sight line from firing position to cursor
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(this.originX, this.originY);
    ctx.lineTo(s.x, s.y);
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.18)';
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Outer tactical reticle circle
    const r = 16;
    ctx.strokeStyle = state.hoveredTargetId ? '#32D74B' : '#00F0FF';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
    ctx.stroke();

    // Crosshair stadia lines with center gap
    const gap = 5;
    const ext = 24;
    ctx.beginPath();
    ctx.moveTo(s.x - ext, s.y);
    ctx.lineTo(s.x - gap, s.y);
    ctx.moveTo(s.x + gap, s.y);
    ctx.lineTo(s.x + ext, s.y);
    ctx.moveTo(s.x, s.y - ext);
    ctx.lineTo(s.x, s.y - gap);
    ctx.moveTo(s.x, s.y + gap);
    ctx.lineTo(s.x, s.y + ext);
    ctx.stroke();

    // Precision center dot
    ctx.fillStyle = '#FF3B30';
    ctx.beginPath();
    ctx.arc(s.x, s.y, 1.8, 0, Math.PI * 2);
    ctx.fill();

    // Compact live coordinate tag beside reticle
    const rng = Math.round(state.cursorPolar.rangeM);
    const az = state.cursorPolar.azimuthDeg;
    const azStr = `${az >= 0 ? '+' : ''}${az.toFixed(1)}°`;
    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = '#00F0FF';
    ctx.textAlign = 'left';
    ctx.fillText(`${rng}M // ${azStr}`, s.x + 22, s.y - 10);

    ctx.restore();
  }

  /**
   * Tactical Optic Sight Picture (Picture-in-Picture) in bottom-left of radar canvas.
   * Visualizes target silhouette, MIL/MOA FFP stadia hashmarks, and where the
   * dialed Elevation & Windage puts your bullet point-of-impact relative to crosshair!
   */
  drawScopePip(ctx, state) {
    const radius = Math.min(76, Math.max(54, Math.min(this.width, this.height) * 0.115));
    const cx = radius + 18;
    const cy = this.height - radius - 18;

    ctx.save();

    // Outer tactical optic bezel
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(7, 10, 14, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Clip to scope lens
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    // Lens dark green-cyan night-optic tint
    const lensGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius);
    lensGrad.addColorStop(0, '#0D1924');
    lensGrad.addColorStop(0.85, '#081018');
    lensGrad.addColorStop(1, '#04070B');
    ctx.fillStyle = lensGrad;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

    // Scope angular scale: ±4 MIL across lens radius
    const fovMil = 4.0;
    const pxPerMil = radius / fovMil;

    // Draw target silhouette centered in scope (if a target is hovered/locked/priority)
    const refTarget = state.activeRefTarget;
    const rangeM = Math.max(50, refTarget ? refTarget.rangeM : state.cursorPolar.rangeM);

    if (refTarget) {
      const angW = (refTarget.widthM / rangeM) * RAD_TO_MIL;
      const angH = (refTarget.heightM / rangeM) * RAD_TO_MIL;
      const pixW = Math.max(8, Math.min(radius * 1.1, angW * pxPerMil));
      const pixH = Math.max(10, Math.min(radius * 1.1, angH * pxPerMil));

      ctx.fillStyle =
        refTarget.hitFlash > 0.15
          ? 'rgba(50, 215, 75, 0.55)'
          : refTarget.isChallengeTarget
          ? 'rgba(255, 59, 48, 0.35)'
          : 'rgba(0, 240, 255, 0.22)';
      ctx.strokeStyle =
        refTarget.hitFlash > 0.15
          ? '#32D74B'
          : refTarget.isChallengeTarget
          ? '#FF3B30'
          : '#00F0FF';
      ctx.lineWidth = 1.2;

      ctx.beginPath();
      ctx.rect(cx - pixW / 2, cy - pixH / 2, pixW, pixH);
      ctx.fill();
      ctx.stroke();
    }

    // FFP MIL Stadia Crosshair
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.58)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - radius, cy);
    ctx.lineTo(cx + radius, cy);
    ctx.moveTo(cx, cy - radius);
    ctx.lineTo(cx, cy + radius);
    ctx.stroke();

    // 1-MIL hash marks
    for (let m = -3; m <= 3; m++) {
      if (m === 0) continue;
      const off = m * pxPerMil;
      const tick = m % 2 === 0 ? 5 : 3;
      ctx.beginPath();
      ctx.moveTo(cx + off, cy - tick);
      ctx.lineTo(cx + off, cy + tick);
      ctx.moveTo(cx - tick, cy + off);
      ctx.lineTo(cx + tick, cy + off);
      ctx.stroke();
    }

    // Show predicted POI ghost dot in Free Range, OR in Convoy Intercept while Recon Drone is active!
    const showPoi =
      state.currentSolution &&
      (!state.challengeActive && (!state.convoyActive || state.convoy.isDroneActive(state.simTime)));
    if (showPoi) {
      const sol = state.currentSolution;
      // Difference between dialed turrets and required DOPE + moving lead solution (in MIL)
      const errElevMil = state.dialedElevMil - sol.reqElevMil;
      const errWindMil = state.dialedWindMil - (sol.reqWindMil + sol.leadMil);

      const poiX = cx + Math.max(-fovMil + 0.3, Math.min(fovMil - 0.3, errWindMil)) * pxPerMil;
      const poiY = cy - Math.max(-fovMil + 0.3, Math.min(fovMil - 0.3, errElevMil)) * pxPerMil;

      const isOnTarget = Math.hypot(errElevMil, errWindMil) < 0.38;
      ctx.fillStyle = isOnTarget ? '#32D74B' : 'rgba(255, 59, 48, 0.85)';
      ctx.beginPath();
      ctx.arc(poiX, poiY, 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = isOnTarget ? 'rgba(50, 215, 75, 0.6)' : 'rgba(255, 59, 48, 0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(poiX, poiY, 6.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Center illuminated dot
    ctx.fillStyle = '#FF3B30';
    ctx.beginPath();
    ctx.arc(cx, cy, 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Lens vignette
    ctx.restore();

    // Scope PiP label tag
    ctx.save();
    ctx.font = '600 9px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(0, 240, 255, 0.82)';
    ctx.textAlign = 'center';
    const tgtLbl = refTarget ? `${refTarget.id} · ${Math.round(refTarget.rangeM)}M` : `${Math.round(rangeM)}M OPTIC`;
    ctx.fillText(`FFP ${state.scopeUnit} // ${tgtLbl}`, cx, cy - radius - 8);
    ctx.restore();
  }
}
