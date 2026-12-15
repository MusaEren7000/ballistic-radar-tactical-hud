// ============================================================================
// INTERACTIVE TACTICAL ONBOARDING TUTORIAL — BALLISTIC RADAR // TACTICAL HUD
// 7-step spotlight tour that highlights live HUD panels, explains ballistics,
// miss diagnostics, scope holdovers, and all 4 game modes, and lets first-time
// players test SYNC DOPE live inside the briefing.
// ============================================================================

const STORAGE_KEY = 'br_hud_tutorial_done_v1';

export class TacticalTutorial {
  constructor({ onSyncDope, onPlayClick, onFinish } = {}) {
    this.onSyncDope = onSyncDope;
    this.onPlayClick = onPlayClick;
    this.onFinish = onFinish;

    this.active = false;
    this.stepIdx = 0;

    // Build DOM overlay dynamically so index.html stays clean
    this.root = document.createElement('div');
    this.root.id = 'tutorialRoot';
    this.root.className = 'tut-root hidden';
    this.root.innerHTML = `
      <div class="tut-backdrop"></div>
      <div class="tut-spotlight" id="tutSpotlight"></div>
      <div class="tut-card corner-box" id="tutCard" role="dialog" aria-modal="true" aria-label="Tactical Tutorial">
        <div class="tut-head">
          <div>
            <div class="tut-eyebrow mono" id="tutStepCounter">BRIEFING // STEP 01 OF 07</div>
            <h3 class="tut-title" id="tutTitle">WELCOME</h3>
          </div>
          <button class="tut-skip mono" id="tutSkip" title="Skip tutorial [ESC]">SKIP [ESC]</button>
        </div>
        <div class="tut-progress"><div class="tut-progress-fill" id="tutProgressFill"></div></div>
        <div class="tut-body mono" id="tutBody"></div>
        <div class="tut-action-slot hidden" id="tutActionSlot"></div>
        <div class="tut-foot">
          <button class="tac-btn ghost" id="tutPrev">← BACK</button>
          <div class="tut-dots" id="tutDots"></div>
          <button class="tac-btn primary" id="tutNext">NEXT →</button>
        </div>
      </div>
    `;
    document.body.appendChild(this.root);

    this.spotlight = this.root.querySelector('#tutSpotlight');
    this.card = this.root.querySelector('#tutCard');
    this.stepCounter = this.root.querySelector('#tutStepCounter');
    this.titleEl = this.root.querySelector('#tutTitle');
    this.bodyEl = this.root.querySelector('#tutBody');
    this.actionSlot = this.root.querySelector('#tutActionSlot');
    this.progressFill = this.root.querySelector('#tutProgressFill');
    this.dotsEl = this.root.querySelector('#tutDots');
    this.btnPrev = this.root.querySelector('#tutPrev');
    this.btnNext = this.root.querySelector('#tutNext');
    this.btnSkip = this.root.querySelector('#tutSkip');

    this.steps = [
      {
        title: 'WELCOME TO BALLISTIC RADAR',
        selector: null,
        placement: 'center',
        body: `
          <p>This is a <strong>real 3D ballistic fire-control HUD</strong> across a <b>100m–1200m</b> tactical range.</p>
          <p>Unlike arcade shooters, bullets obey <b>gravity, air drag, and live crosswind</b>. Firing at a 500m target with your scope at <code>0.0 MIL</code> will drop nearly <b>2 meters low</b> and drift sideways.</p>
          <p class="tut-tip">Follow this 60-second briefing to master DOPE dialing, reading misses, the FFP Sniper Scope, and all 4 combat modes.</p>
        `,
      },
      {
        title: 'TOP-DOWN RADAR & TARGET LOCKING',
        selector: '#radarStage',
        placement: 'left',
        body: `
          <p>The central radar maps <b>topographic terrain</b>, <b>100m–1200m rings</b>, and animated <b>wind flags</b> across three target classes: <b>Steel</b>, reactive <b>Pop-Ups</b>, and <b>Moving Vehicles</b>.</p>
          <ul>
            <li><b>Left-Click</b> a target (or press <code>SPACE</code>) to lock &amp; fire.</li>
            <li><b>Right-Click</b> a target to lock it for DOPE without firing.</li>
            <li>Watch the bottom-right <b>SPOTTER</b> bar — it tells you what to dial before shooting, and gives exact <code>LO / HI / L / R</code> corrections if you miss.</li>
          </ul>
        `,
      },
      {
        title: 'CALIBERS & TACTICAL AMMUNITION',
        selector: '.panel-left .module:nth-child(1)',
        placement: 'right',
        body: `
          <p>Choose from 5 ballistic platforms — from heavy ELR <b>.338 Lapua</b> (905 m/s) to subsonic-arc <b>9×19mm</b> (355 m/s).</p>
          <ul>
            <li><b>MATCH:</b> Tightest precision (lowest MOA spread).</li>
            <li><b>AP-I:</b> +5% velocity &amp; <b>2× armor penetration</b> (1-shots APCs).</li>
            <li><b>HE-T:</b> <b>18m explosive blast splash</b> + detonation shockwave.</li>
            <li><b>SUB:</b> 315 m/s stealth round with dramatic high-arc drop.</li>
          </ul>
        `,
      },
      {
        title: 'DIALING TURRETS & DOPE SOLUTION',
        selector: '.panel-left',
        placement: 'right',
        interactiveAction: {
          label: 'TRY IT LIVE: SYNC DOPE FOR 500M TARGET [Q]',
          doneLabel: '✓ TURRETS DIALED ON DOPE! (GREEN = READY TO HIT)',
          run: () => {
            if (this.onSyncDope) this.onSyncDope();
          },
        },
        body: `
          <p>Read your locked target's solution under <b>BALLISTIEK // DOPE</b>:</p>
          <ul>
            <li><b>DOPE ELEV:</b> Dial Elevation up with <code>W / S</code> (or <code>Shift+W/S</code> for coarse clicks, or scroll wheel).</li>
            <li><b>DOPE WIND + MOVING LEAD:</b> Dial Windage with <code>A / D</code> to beat crosswind and lead moving vehicles.</li>
            <li><b>Quick Shortcut:</b> Press <code>Q</code> (<b>SYNC DOPE</b>) in Free Range to auto-dial turrets — they glow <b class="green">GREEN</b> when on target!</li>
          </ul>
        `,
      },
      {
        title: 'FFP SNIPER SCOPE [TAB] & OPTIC MODES [V]',
        selector: '#btnScopeView',
        placement: 'top-left',
        body: `
          <p>Press <code>TAB</code> (or click the bottom-left <b>Optic PiP</b> circle / <b>SCOPE [TAB]</b>) to zoom into a full <b>6x / 12x / 24x First-Focal-Plane Sniper Scope</b>:</p>
          <ul>
            <li><b>Scroll Wheel:</b> Variable zoom (reticle scales proportionally).</li>
            <li><b>Move Mouse:</b> Aim directly off the MIL Christmas-tree holdovers without touching turrets!</li>
            <li><b>Hold <code>SHIFT</code>:</b> Steady your breathing sway while watching live <b>wind mirage</b> &amp; bullet <b>vapor trace</b>.</li>
            <li><b>Press <code>V</code></b> (or click <code>HUD</code> in header): Cycle <b>HUD</b>, <b>NVG</b> (night vision), and <b>FLIR</b> (thermal!).</li>
          </ul>
        `,
      },
      {
        title: 'WEATHER, SHOT GROUP & READING MISSES',
        selector: '.panel-right',
        placement: 'left',
        body: `
          <p>Drag the <b>360° Wind Compass</b> or adjust Wind Speed, Gusts, Temp, Pressure, and Humidity — air density updates your kogelbaan in real time.</p>
          <ul>
            <li><b>Shot Group / MOA Dispersion:</b> Plots every impact on the target silhouette so you instantly see if shots land low, high, left, or right.</li>
            <li><b>Impact Telemetry &amp; Log:</b> Displays exact <code>DROP</code>, <code>DRIFT</code>, <code>TOF</code>, remaining <code>ENERGY (J)</code>, and <code>X/Y</code> cm miss error.</li>
          </ul>
        `,
      },
      {
        title: '4 COMBAT MODES — READY TO DEPLOY',
        selector: '.mode-switch',
        placement: 'bottom',
        body: `
          <ul>
            <li><b>FREE RANGE:</b> Open sandbox with all targets, <code>[Q]</code> Sync DOPE, and live Optic PiP POI helper.</li>
            <li><b>CHALLENGE:</b> 75s speed trial — manual turret dialing only! First-round hits award bonus score &amp; +2s.</li>
            <li><b>CONVOY:</b> Overwatch wave defense against Scouts, Armored APCs &amp; EW Jammers — use <code>[E] DRONE</code> &amp; <code>[F] EMP</code>!</li>
            <li><b>SNIPER DUEL:</b> Hunt a hidden AI sniper via ridge <b>Scope Glints</b>, <b>Acoustic Cones</b>, <code>[V] FLIR</code> thermal &amp; <code>[G] FLARE</code> before they zero in on you!</li>
          </ul>
          <p class="tut-tip">You can replay this tutorial anytime from <b>[?] OPS</b> in the top-right header.</p>
        `,
      },
    ];

    this.bindEvents();
  }

  hasCompletedBefore() {
    try {
      return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  markCompleted() {
    try {
      localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
  }

  start(startIndex = 0) {
    this.active = true;
    this.stepIdx = Math.max(0, Math.min(this.steps.length - 1, startIndex));
    this.root.classList.remove('hidden');
    this.renderStep();
  }

  close(markDone = true) {
    this.active = false;
    this.root.classList.add('hidden');
    if (markDone) this.markCompleted();
    if (this.onFinish) this.onFinish();
  }

  next() {
    if (this.stepIdx < this.steps.length - 1) {
      this.stepIdx += 1;
      if (this.onPlayClick) this.onPlayClick(920);
      this.renderStep();
    } else {
      if (this.onPlayClick) this.onPlayClick(1160);
      this.close(true);
    }
  }

  prev() {
    if (this.stepIdx > 0) {
      this.stepIdx -= 1;
      if (this.onPlayClick) this.onPlayClick(760);
      this.renderStep();
    }
  }

  renderStep() {
    const step = this.steps[this.stepIdx];
    const total = this.steps.length;

    this.stepCounter.textContent = `TACTICAL BRIEFING // STEP ${String(this.stepIdx + 1).padStart(2, '0')} OF ${String(
      total
    ).padStart(2, '0')}`;
    this.titleEl.textContent = step.title;
    this.bodyEl.innerHTML = step.body;
    this.progressFill.style.width = `${((this.stepIdx + 1) / total) * 100}%`;

    this.btnPrev.disabled = this.stepIdx === 0;
    this.btnNext.textContent = this.stepIdx === total - 1 ? 'DEPLOY TO RANGE ✓' : 'NEXT →';

    // Render step indicator dots
    this.dotsEl.innerHTML = '';
    for (let i = 0; i < total; i++) {
      const dot = document.createElement('button');
      dot.className = `tut-dot${i === this.stepIdx ? ' active' : i < this.stepIdx ? ' done' : ''}`;
      dot.setAttribute('aria-label', `Step ${i + 1}`);
      dot.addEventListener('click', () => {
        this.stepIdx = i;
        if (this.onPlayClick) this.onPlayClick(860);
        this.renderStep();
      });
      this.dotsEl.appendChild(dot);
    }

    // Optional interactive action button inside tutorial card
    if (step.interactiveAction) {
      this.actionSlot.classList.remove('hidden');
      this.actionSlot.innerHTML = `<button type="button" class="tut-try-btn mono" id="tutTryBtn">${step.interactiveAction.label}</button>`;
      const tryBtn = this.actionSlot.querySelector('#tutTryBtn');
      tryBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        step.interactiveAction.run();
        tryBtn.textContent = step.interactiveAction.doneLabel;
        tryBtn.classList.add('done');
        tryBtn.blur();
      });
    } else {
      this.actionSlot.classList.add('hidden');
      this.actionSlot.innerHTML = '';
    }

    this.positionSpotlightAndCard(step);
  }

  positionSpotlightAndCard(step) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const targetEl = step.selector ? document.querySelector(step.selector) : null;

    if (!targetEl) {
      // Centered full-screen welcome step (no spotlight cutout)
      this.root.classList.remove('has-spotlight');
      this.spotlight.style.opacity = '0';
      this.spotlight.style.width = '0px';
      this.spotlight.style.height = '0px';
      this.card.style.left = '50%';
      this.card.style.top = '50%';
      this.card.style.transform = 'translate(-50%, -50%)';
      return;
    }

    this.root.classList.add('has-spotlight');

    const r = targetEl.getBoundingClientRect();
    const pad = 6;
    const sx = Math.max(4, r.left - pad);
    const sy = Math.max(4, r.top - pad);
    const sw = Math.min(vw - sx - 4, r.width + pad * 2);
    const sh = Math.min(vh - sy - 4, r.height + pad * 2);

    this.spotlight.style.opacity = '1';
    this.spotlight.style.left = `${sx}px`;
    this.spotlight.style.top = `${sy}px`;
    this.spotlight.style.width = `${sw}px`;
    this.spotlight.style.height = `${sh}px`;

    // Measure card dimensions after content render
    this.card.style.transform = 'none';
    const cardW = Math.min(440, vw - 28);
    this.card.style.width = `${cardW}px`;
    const cardH = this.card.offsetHeight || 300;
    const gap = 16;

    let left = (vw - cardW) * 0.5;
    let top = (vh - cardH) * 0.5;

    if (step.placement === 'right' && r.right + gap + cardW < vw - 12) {
      left = r.right + gap;
      top = Math.max(64, Math.min(vh - cardH - 16, r.top + (r.height - cardH) * 0.35));
    } else if (step.placement === 'left' && r.left - gap - cardW > 12) {
      left = r.left - gap - cardW;
      top = Math.max(64, Math.min(vh - cardH - 16, r.top + (r.height - cardH) * 0.35));
    } else if (step.placement === 'bottom') {
      left = Math.max(14, Math.min(vw - cardW - 14, r.left + (r.width - cardW) * 0.5));
      top = Math.min(vh - cardH - 16, r.bottom + gap + 4);
    } else if (step.placement === 'top-left') {
      left = Math.max(14, Math.min(vw - cardW - 14, r.left - cardW * 0.45));
      top = Math.max(64, r.top - cardH - gap - 10);
    }

    this.card.style.left = `${Math.round(left)}px`;
    this.card.style.top = `${Math.round(top)}px`;
  }

  bindEvents() {
    this.btnNext.addEventListener('click', () => this.next());
    this.btnPrev.addEventListener('click', () => this.prev());
    this.btnSkip.addEventListener('click', () => {
      if (this.onPlayClick) this.onPlayClick(640);
      this.close(true);
    });

    window.addEventListener('resize', () => {
      if (this.active) this.positionSpotlightAndCard(this.steps[this.stepIdx]);
    });

    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (e.code === 'ArrowRight' || e.code === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        this.next();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        this.prev();
      } else if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close(true);
      }
    }, true);
  }
}
