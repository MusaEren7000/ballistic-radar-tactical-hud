// ============================================================================
// ANALYTICS & TELEMETRY CANVAS RENDERERS — BALLISTIC RADAR // TACTICAL HUD
// 1) Live Shot Group / MOA Dispersion Analyzer (target-face impact plot)
// 2) Side-View Ballistic Trajectory Profile (elevation arc + zero + target)
// 3) Interactive 360° Wind Compass Dial
// ============================================================================

import { RAD_TO_MOA } from './ballistics.js';

/**
 * Compute Shot Group statistics (Extreme Spread, Mean Radius, Mean POI)
 * from recorded target-plane impacts: [{ xM, yM, rangeM, hit }].
 */
export function computeShotGroupStats(groupShots) {
  const n = groupShots.length;
  if (n === 0) {
    return {
      count: 0,
      hits: 0,
      hitRate: 0,
      esCm: 0,
      esMoa: 0,
      mrCm: 0,
      mrMoa: 0,
      meanXCm: 0,
      meanYCm: 0,
    };
  }

  let hits = 0;
  let sumX = 0;
  let sumY = 0;
  let sumRange = 0;

  for (const s of groupShots) {
    if (s.hit) hits++;
    sumX += s.xM;
    sumY += s.yM;
    sumRange += s.rangeM;
  }

  const meanX = sumX / n;
  const meanY = sumY / n;
  const avgRange = Math.max(50, sumRange / n);

  // Mean Radius (average distance from group center)
  let sumR = 0;
  for (const s of groupShots) {
    sumR += Math.hypot(s.xM - meanX, s.yM - meanY);
  }
  const meanRadiusM = sumR / n;

  // Extreme Spread (maximum pairwise center-to-center distance)
  let maxDistM = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = Math.hypot(groupShots[i].xM - groupShots[j].xM, groupShots[i].yM - groupShots[j].yM);
      if (d > maxDistM) maxDistM = d;
    }
  }

  // Convert meters at avgRange to MOA
  const esMoa = (maxDistM / avgRange) * RAD_TO_MOA;
  const mrMoa = (meanRadiusM / avgRange) * RAD_TO_MOA;

  return {
    count: n,
    hits,
    hitRate: (hits / n) * 100,
    esCm: maxDistM * 100,
    esMoa,
    mrCm: meanRadiusM * 100,
    mrMoa,
    meanXCm: meanX * 100,
    meanYCm: meanY * 100,
    meanXM: meanX,
    meanYM: meanY,
    esM: maxDistM,
    avgRange,
  };
}

// ============================================================================
// 1. SHOT GROUP / MOA DISPERSION PLOTTER
// ============================================================================
export class ShotGroupRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 128;
    this.height = 128;
    this.dpr = 1;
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

  render(groupShots, refTarget) {
    if (this.width < 10 || this.height < 10) this.resize();
    const dpr = this.dpr;
    const w = this.width;
    const h = this.height;

    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background
    ctx.fillStyle = '#070A0E';
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.5;
    const radius = Math.min(w, h) * 0.44;

    // Auto-scale meters-to-pixels so all recent impacts (or at least ±0.8m) stay visible
    let maxExtentM = refTarget ? Math.max(0.75, refTarget.widthM * 0.9, refTarget.heightM * 0.85) : 0.85;
    for (const s of groupShots) {
      const m = Math.max(Math.abs(s.xM), Math.abs(s.yM));
      if (m * 1.18 > maxExtentM) maxExtentM = Math.min(6.0, m * 1.18);
    }
    const pxPerM = radius / maxExtentM;

    // Concentric tactical dispersion rings
    const ringCount = 4;
    for (let i = 1; i <= ringCount; i++) {
      const r = (radius / ringCount) * i;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = i === 2 ? 'rgba(0, 240, 255, 0.25)' : 'rgba(0, 240, 255, 0.11)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Crosshair axes
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.20)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - radius - 8, cy);
    ctx.lineTo(cx + radius + 8, cy);
    ctx.moveTo(cx, cy - radius - 8);
    ctx.lineTo(cx, cy + radius + 8);
    ctx.stroke();

    // Silhouette hitbox outline for reference target
    if (refTarget) {
      const rw = refTarget.widthM * pxPerM;
      const rh = refTarget.heightM * pxPerM;
      ctx.fillStyle = 'rgba(0, 240, 255, 0.05)';
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.42)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(cx - rw / 2, cy - rh / 2, rw, rh);
      ctx.fillRect(cx - rw / 2, cy - rh / 2, rw, rh);
      ctx.setLineDash([]);
    }

    // Scale label
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(0, 240, 255, 0.55)';
    ctx.textAlign = 'left';
    ctx.fillText(`SCALE ±${Math.round(maxExtentM * 100)}CM`, 8, 13);

    // Draw group bounding circle + Mean POI if >= 2 shots
    const stats = computeShotGroupStats(groupShots);
    if (stats.count >= 2) {
      const mx = cx + stats.meanXM * pxPerM;
      const my = cy - stats.meanYM * pxPerM;
      const esRad = Math.max(4, (stats.esM * 0.5) * pxPerM);

      ctx.beginPath();
      ctx.arc(mx, my, esRad, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(50, 215, 75, 0.45)';
      ctx.fillStyle = 'rgba(50, 215, 75, 0.06)';
      ctx.lineWidth = 1.2;
      ctx.fill();
      ctx.stroke();

      // Mean POI diamond crosshair
      ctx.strokeStyle = '#00F0FF';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(mx - 6, my);
      ctx.lineTo(mx + 6, my);
      ctx.moveTo(mx, my - 6);
      ctx.lineTo(mx, my + 6);
      ctx.stroke();
    }

    // Draw individual shot impact holes
    groupShots.forEach((s, idx) => {
      const clampedX = Math.max(-maxExtentM, Math.min(maxExtentM, s.xM));
      const clampedY = Math.max(-maxExtentM, Math.min(maxExtentM, s.yM));
      const px = cx + clampedX * pxPerM;
      const py = cy - clampedY * pxPerM;
      const isLatest = idx === groupShots.length - 1;

      const col = s.hit ? '#32D74B' : '#FF3B30';
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px, py, isLatest ? 4.2 : 3.0, 0, Math.PI * 2);
      ctx.fill();

      if (isLatest) {
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(px, py, 6.8, 0, Math.PI * 2);
        ctx.stroke();
      }
    });

    if (groupShots.length === 0) {
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(130, 165, 190, 0.45)';
      ctx.textAlign = 'center';
      ctx.fillText('AWAITING TELEMETRY...', cx, cy + radius + 12 > h - 4 ? h - 10 : cy + 4);
    }

    ctx.restore();
  }
}

// ============================================================================
// 2. SIDE-VIEW BALLISTIC TRAJECTORY PROFILE
// ============================================================================
export class TrajectoryProfileRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 280;
    this.height = 80;
    this.dpr = 1;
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

  render(solution, dialedElevMil, zeroRangeM) {
    if (this.width < 10 || this.height < 10) this.resize();
    const dpr = this.dpr;
    const w = this.width;
    const h = this.height;

    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#070A0E';
    ctx.fillRect(0, 0, w, h);

    if (!solution || !solution.rawSamples || solution.rawSamples.length < 2) {
      ctx.restore();
      return;
    }

    const padL = 10;
    const padR = 14;
    const padT = 16;
    const padB = 18;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const maxZ = Math.max(100, solution.rangeM);

    // Determine Y bounds covering both undialed drop curve and dialed/solved arc
    let minY = -0.6;
    let maxY = 0.6;
    for (const p of solution.rawSamples) {
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    for (const p of solution.solvedSamples) {
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const spanY = Math.max(1.2, (maxY - minY) * 1.18);
    const midY = (maxY + minY) * 0.5;

    const toX = (z) => padL + (z / maxZ) * plotW;
    const toY = (y) => padT + plotH * 0.5 - ((y - midY) / spanY) * plotH;

    // Horizontal Line-Of-Sight (y = 0)
    const losY = toY(0);
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.28)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(padL, losY);
    ctx.lineTo(w - padR, losY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Zero range vertical tick
    if (zeroRangeM <= maxZ) {
      const zx = toX(zeroRangeM);
      ctx.strokeStyle = 'rgba(50, 215, 75, 0.35)';
      ctx.beginPath();
      ctx.moveTo(zx, losY - 5);
      ctx.lineTo(zx, losY + 5);
      ctx.stroke();
      ctx.font = '8px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(50, 215, 75, 0.72)';
      ctx.textAlign = 'center';
      ctx.fillText(`Z${zeroRangeM}`, zx, Math.min(h - 4, losY + 14));
    }

    // Raw undialed bullet drop curve (dim red dashed)
    ctx.beginPath();
    solution.rawSamples.forEach((pt, idx) => {
      const px = toX(pt.z);
      const py = toY(pt.y);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = 'rgba(255, 59, 48, 0.48)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Ideal solved trajectory curve (cyan glow)
    ctx.beginPath();
    solution.solvedSamples.forEach((pt, idx) => {
      const px = toX(pt.z);
      const py = toY(pt.y);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = '#00F0FF';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Target vertical bar at maxZ
    const tx = toX(maxZ);
    ctx.fillStyle = '#32D74B';
    ctx.fillRect(tx - 2, losY - 7, 4, 14);

    // Labels
    ctx.font = '8.5px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(0, 240, 255, 0.78)';
    ctx.textAlign = 'left';
    ctx.fillText(`ARC // DROP ${(solution.rawDropM * 100).toFixed(0)}cm`, 6, 11);

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(155, 195, 215, 0.75)';
    ctx.fillText(`${Math.round(maxZ)}M`, w - 6, 11);

    ctx.restore();
  }
}

// ============================================================================
// 3. INTERACTIVE 360° WIND COMPASS DIAL
// ============================================================================
export class WindCompassRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 94;
    this.height = 94;
    this.dpr = 1;
    this.lastRenderKey = '';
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
    this.lastRenderKey = '';
  }

  render(windFromDeg, windSpeedMs, effectiveSpeed, effectiveDir) {
    const key = `${Math.round(windFromDeg)}_${effectiveSpeed.toFixed(1)}_${Math.round(effectiveDir)}`;
    if (key === this.lastRenderKey) return;
    this.lastRenderKey = key;

    if (this.width < 10 || this.height < 10) this.resize();
    const dpr = this.dpr;
    const w = this.width;
    const h = this.height;

    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.clearRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.min(w, h) * 0.42;

    // Compass ring fill
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#070A0E';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.35)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Inner ring
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.12)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Degree tick marks every 15°
    for (let d = 0; d < 360; d += 15) {
      const rad = ((d - 90) * Math.PI) / 180;
      const major = d % 45 === 0;
      const rIn = r - (major ? 6 : 3);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(rad) * rIn, cy + Math.sin(rad) * rIn);
      ctx.lineTo(cx + Math.cos(rad) * r, cy + Math.sin(rad) * r);
      ctx.strokeStyle = major ? 'rgba(0, 240, 255, 0.55)' : 'rgba(0, 240, 255, 0.2)';
      ctx.lineWidth = major ? 1.2 : 0.8;
      ctx.stroke();
    }

    // Cardinal labels (N = Downrange 12 o'clock)
    ctx.font = '700 9px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0, 240, 255, 0.8)';
    ctx.fillText('12', cx, cy - r - 8);
    ctx.fillStyle = 'rgba(150, 185, 205, 0.65)';
    ctx.fillText('3', cx + r + 8, cy);
    ctx.fillText('6', cx, cy + r + 8);
    ctx.fillText('9', cx - r - 8, cy);

    // Wind vector arrow (shows wind coming FROM effectiveDir, blowing across center)
    const fromRad = ((effectiveDir - 90) * Math.PI) / 180;
    const toRad = fromRad + Math.PI;
    const speedRatio = Math.min(1, effectiveSpeed / 18);
    const arrowCol =
      effectiveSpeed >= 12 ? '#FF3B30' : effectiveSpeed >= 6 ? '#FFB800' : '#00F0FF';

    // Tail at wind source edge -> head pointing through center
    const sx = cx + Math.cos(fromRad) * (r * 0.88);
    const sy = cy + Math.sin(fromRad) * (r * 0.88);
    const ex = cx + Math.cos(toRad) * (r * (0.28 + 0.52 * speedRatio));
    const ey = cy + Math.sin(toRad) * (r * (0.28 + 0.52 * speedRatio));

    ctx.strokeStyle = arrowCol;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    // Arrowhead
    const headLen = 7;
    ctx.fillStyle = arrowCol;
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - Math.cos(toRad - 0.45) * headLen, ey - Math.sin(toRad - 0.45) * headLen);
    ctx.lineTo(ex - Math.cos(toRad + 0.45) * headLen, ey - Math.sin(toRad + 0.45) * headLen);
    ctx.closePath();
    ctx.fill();

    // Draggable wind source handle knob on perimeter
    const baseFromRad = ((windFromDeg - 90) * Math.PI) / 180;
    const hx = cx + Math.cos(baseFromRad) * r;
    const hy = cy + Math.sin(baseFromRad) * r;
    ctx.fillStyle = '#0F1620';
    ctx.strokeStyle = '#00F0FF';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Center readout pill so text stays razor-sharp over wind arrow
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.44, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(7, 10, 14, 0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = '700 10.5px "JetBrains Mono", monospace';
    ctx.fillStyle = '#E6F4F9';
    ctx.fillText(`${effectiveSpeed.toFixed(1)}`, cx, cy - 3);
    ctx.font = '7.5px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(0, 240, 255, 0.78)';
    ctx.fillText('M/S', cx, cy + 8);

    ctx.restore();
  }
}
