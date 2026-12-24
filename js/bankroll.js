// SportIQ 24/7 v9 APEX — Personal Bankroll & ROI Tracker + 24/7 Smart Sound/Push Alerts

const BANKROLL_STORAGE_KEY = 'sportiq247_bankroll_v1';
const ALERTS_STORAGE_KEY = 'sportiq247_alerts_enabled_v1';

const isLocalApiHost = () =>
  location.protocol !== 'file:' &&
  (location.hostname === '127.0.0.1' || location.hostname === 'localhost');

export class BankrollManager {
  constructor() {
    this.initialBankroll = 100;
    this.bets = [];
    this.loaded = false;
  }

  async init() {
    let fromServer = null;
    if (isLocalApiHost()) {
      try {
        const r = await fetch('/api/bankroll', { cache: 'no-store' });
        if (r.ok) fromServer = await r.json();
      } catch {
        // Fallback to localStorage
      }
    }

    let fromLocal = null;
    try {
      const raw = localStorage.getItem(BANKROLL_STORAGE_KEY);
      if (raw) fromLocal = JSON.parse(raw);
    } catch {
      fromLocal = null;
    }

    const src = (fromServer?.bets?.length || 0) >= (fromLocal?.bets?.length || 0)
      ? (fromServer || fromLocal)
      : (fromLocal || fromServer);

    if (src) {
      if (Number.isFinite(Number(src.initialBankroll)) && Number(src.initialBankroll) > 0) {
        this.initialBankroll = Number(src.initialBankroll);
      }
      if (Array.isArray(src.bets)) this.bets = src.bets;
    }
    this.loaded = true;
    await this.save();
  }

  async save() {
    const payload = JSON.stringify({
      updatedAt: new Date().toISOString(),
      initialBankroll: this.initialBankroll,
      bets: this.bets,
    });
    try {
      localStorage.setItem(BANKROLL_STORAGE_KEY, payload);
    } catch {
      // Ignore quota
    }
    if (isLocalApiHost()) {
      try {
        await fetch('/api/bankroll', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
        });
      } catch {
        // Static hosting fallback
      }
    }
  }

  async setInitialBankroll(amount) {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) return;
    this.initialBankroll = +n.toFixed(2);
    await this.save();
  }

  async addBet({ title, sport = 'mixto', stake, odds, legsCount = 1, notes = '' }) {
    const s = Math.max(1, Number(stake) || 10);
    const o = Math.max(1.01, Number(odds) || 1.5);
    const bet = {
      id: `bet_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAtISO: new Date().toISOString(),
      title: String(title || 'Ticket Guardado').slice(0, 120),
      sport: String(sport || 'mixto').toLowerCase(),
      stake: +s.toFixed(2),
      odds: +o.toFixed(2),
      potentialPayout: +(s * o).toFixed(2),
      legsCount: Math.max(1, Number(legsCount) || 1),
      status: 'pending', // pending | won | lost | push
      notes: String(notes || '').slice(0, 160),
    };
    this.bets.unshift(bet);
    await this.save();
    return bet;
  }

  async setBetStatus(id, status) {
    const b = this.bets.find((x) => x.id === id);
    if (!b || !['pending', 'won', 'lost', 'push'].includes(status)) return;
    b.status = status;
    b.settledAtISO = status === 'pending' ? null : new Date().toISOString();
    await this.save();
  }

  async removeBet(id) {
    this.bets = this.bets.filter((x) => x.id !== id);
    await this.save();
  }

  exportData() {
    return {
      initialBankroll: this.initialBankroll,
      bets: this.bets,
    };
  }

  async importMergeData(incoming) {
    if (!incoming || typeof incoming !== 'object') return { added: 0, updated: 0, total: this.bets.length };
    if (Number.isFinite(Number(incoming.initialBankroll)) && Number(incoming.initialBankroll) > 0 && this.bets.length === 0) {
      this.initialBankroll = +Number(incoming.initialBankroll).toFixed(2);
    }
    const byId = new Map(this.bets.map((b) => [b.id, b]));
    let added = 0;
    let updated = 0;
    for (const b of incoming.bets || []) {
      if (!b || !b.id) continue;
      if (!byId.has(b.id)) {
        byId.set(b.id, b);
        added++;
      } else {
        const cur = byId.get(b.id);
        if (cur.status === 'pending' && b.status && b.status !== 'pending') {
          cur.status = b.status;
          cur.settledAtISO = b.settledAtISO || new Date().toISOString();
          updated++;
        }
      }
    }
    this.bets = Array.from(byId.values()).sort(
      (a, b) => new Date(b.createdAtISO || 0) - new Date(a.createdAtISO || 0)
    );
    await this.save();
    return { added, updated, total: this.bets.length };
  }

  getSummary() {
    let wonCount = 0;
    let lostCount = 0;
    let pushCount = 0;
    let pendingCount = 0;
    let settledStaked = 0;
    let pendingExposure = 0;
    let netProfit = 0;

    const bySportMap = new Map();
    const chrono = [...this.bets].reverse();
    const curvePoints = [{ idx: 0, balance: this.initialBankroll }];
    let runningBal = this.initialBankroll;

    for (const b of chrono) {
      const sp = b.sport || 'mixto';
      if (!bySportMap.has(sp)) {
        bySportMap.set(sp, { sport: sp, bets: 0, won: 0, lost: 0, staked: 0, net: 0 });
      }
      const spRec = bySportMap.get(sp);

      if (b.status === 'pending') {
        pendingCount++;
        pendingExposure += b.stake;
      } else if (b.status === 'won') {
        wonCount++;
        settledStaked += b.stake;
        const prof = +(b.stake * (b.odds - 1)).toFixed(2);
        netProfit += prof;
        runningBal += prof;
        spRec.bets++; spRec.won++; spRec.staked += b.stake; spRec.net += prof;
        curvePoints.push({ idx: curvePoints.length, balance: +runningBal.toFixed(2) });
      } else if (b.status === 'lost') {
        lostCount++;
        settledStaked += b.stake;
        netProfit -= b.stake;
        runningBal -= b.stake;
        spRec.bets++; spRec.lost++; spRec.staked += b.stake; spRec.net -= b.stake;
        curvePoints.push({ idx: curvePoints.length, balance: +runningBal.toFixed(2) });
      } else if (b.status === 'push') {
        pushCount++;
      }
    }

    const decided = wonCount + lostCount;
    const roiPct = settledStaked > 0 ? +((netProfit / settledStaked) * 100).toFixed(1) : 0;
    const winRatePct = decided > 0 ? +((wonCount / decided) * 100).toFixed(1) : 0;
    const currentBankroll = +(this.initialBankroll + netProfit).toFixed(2);

    const bySport = Array.from(bySportMap.values())
      .filter((s) => s.bets > 0)
      .map((s) => ({
        ...s,
        net: +s.net.toFixed(2),
        roiPct: s.staked > 0 ? +((s.net / s.staked) * 100).toFixed(1) : 0,
      }))
      .sort((a, b) => b.net - a.net);

    return {
      initialBankroll: this.initialBankroll,
      currentBankroll,
      netProfit: +netProfit.toFixed(2),
      settledStaked: +settledStaked.toFixed(2),
      pendingExposure: +pendingExposure.toFixed(2),
      roiPct,
      winRatePct,
      wonCount,
      lostCount,
      pushCount,
      pendingCount,
      bySport,
      curvePoints,
    };
  }

  buildEquityCurveSvg() {
    const { curvePoints } = this.getSummary();
    if (curvePoints.length < 2) {
      return `<div style="font-size:12px;color:#64748b;padding:14px;text-align:center">Guarda y liquida (✅ Ganado / ❌ Perdido) al menos 1 ticket para ver tu curva real de ganancia en MXN.</div>`;
    }
    const w = 520;
    const h = 110;
    const pad = 14;
    const vals = curvePoints.map((p) => p.balance);
    const minV = Math.min(...vals, this.initialBankroll) * 0.96;
    const maxV = Math.max(...vals, this.initialBankroll) * 1.04;
    const span = Math.max(1, maxV - minV);

    const pts = curvePoints
      .map((p, i) => {
        const x = pad + (i / Math.max(1, curvePoints.length - 1)) * (w - pad * 2);
        const y = h - pad - ((p.balance - minV) / span) * (h - pad * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    const baseY = h - pad - ((this.initialBankroll - minV) / span) * (h - pad * 2);
    const lastBal = vals[vals.length - 1];
    const stroke = lastBal >= this.initialBankroll ? '#10b981' : '#ef4444';

    return `
      <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:110px;display:block">
        <line x1="${pad}" y1="${baseY.toFixed(1)}" x2="${w - pad}" y2="${baseY.toFixed(1)}" stroke="rgba(148,163,184,0.35)" stroke-dasharray="4 4" stroke-width="1" />
        <polyline fill="none" stroke="${stroke}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" points="${pts}" />
      </svg>`;
  }
}

// =========================================================================
// 24/7 SMART ALERTS ENGINE (Web Audio Chime + Optional Browser Notification)
// =========================================================================
export class AlertEngine {
  constructor() {
    this.enabled = false;
    this.notifiedKeys = new Set();
    try {
      this.enabled = localStorage.getItem(ALERTS_STORAGE_KEY) === '1';
    } catch {
      this.enabled = false;
    }
  }

  async toggle() {
    this.enabled = !this.enabled;
    try {
      localStorage.setItem(ALERTS_STORAGE_KEY, this.enabled ? '1' : '0');
    } catch {
      // Ignore
    }
    if (this.enabled) {
      if ('Notification' in window && Notification.permission === 'default') {
        try { await Notification.requestPermission(); } catch { /* ignore */ }
      }
      this.playChime();
    }
    return this.enabled;
  }

  playChime() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(990, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    } catch {
      // Audio autoplay restricted until user interacts
    }
  }

  evaluateScanForAlerts(matches, activeParlayUids = new Set()) {
    if (!this.enabled || !matches?.length) return [];
    const triggered = [];

    for (const m of matches) {
      if (m.state === 'post') continue;
      const an = m.analysis;

      // Alert 1: Elite Rock >=85% with Positive EV or Sharp Steam Pro!
      if (m.state === 'pre' && an.probPct >= 85 && (an.ev?.isPositiveEV || an.steamSignal?.type === 'for')) {
        const k = `rock:${m.uid}`;
        if (!this.notifiedKeys.has(k)) {
          this.notifiedKeys.add(k);
          triggered.push({
            title: `💎 Roca ${an.probPct}% + Señal Pro`,
            body: `${m.emoji} ${an.recAction} (${m.home.name} vs ${m.away.name}) · ${an.steamSignal?.label || `+${an.ev?.evPct}% EV`}`,
          });
        }
      }

      // Alert 2: Trap/Star Injury warning on a match currently in user's active ticket!
      if (activeParlayUids.has(m.uid) && (an.steamSignal?.type === 'against' || an.starInjuryAlert?.length)) {
        const k = `trap:${m.uid}`;
        if (!this.notifiedKeys.has(k)) {
          this.notifiedKeys.add(k);
          triggered.push({
            title: `🚨 Alerta en tu Ticket (${m.home.name} vs ${m.away.name})`,
            body: an.starInjuryAlert?.length
              ? `Baja estrella confirmada: ${an.starInjuryAlert.join(', ')}`
              : `Dinero profesional entró en contra (${an.steamSignal?.label})`,
          });
        }
      }
    }

    if (triggered.length) {
      this.playChime();
      const first = triggered[0];
      if ('Notification' in window && Notification.permission === 'granted') {
        try { new Notification(first.title, { body: first.body }); } catch { /* ignore */ }
      }
    }
    return triggered;
  }
}
