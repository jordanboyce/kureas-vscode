/* JADES engine — JavaScript Authored Design Environment for SAPHIRE.
 * Event probabilities (SAPHIRE calculation types, compound and CCF events, SPAR-H), model types, change and flag sets,
 * process flags, fault tree and sequence cut set generation (truncation, size limit, delete term), linkage /
 * post-processing / partition rules, quantification (min cut upper bound, rare event, exact BDD by KUREAS-QUANT),
 * importance measures, Monte Carlo uncertainty, and event and condition assessments.
 * Plain ES2020, no DOM: runs in the page and in Node (tests). Data model: see newProject().
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const Q = node ? require('../vendor/kureas-quant.js') : root.KUREAS_QUANT;
  const R = node ? require('./rules.js') : root.JADES_RULES;
  const lib = factory(Q, R);
  if (node) module.exports = lib; else root.JADES_ENGINE = lib;
})(typeof self !== 'undefined' ? self : this, function (Q, RULES) {
'use strict';
const VERSION = '0.3.44'; // 0.3.44: end states valued by each sequence's own event table, by-initiator bound, out-of-service events solved at 1.0, tail share, end state groups; 0.3.43: Smart Page top down or bottom up; transfers to other trees name their figure; Very large boxes
// 0.3.42: // 0.3.42: Smart Page measures with the figure layout and merges pages back; stacked transfers in figures
// 0.3.41: // 0.3.41: event tree success branches as up branch (SAPHIRE, default) or straight across; fault tree figure size (Regular, Compact, Very compact) // 0.3.40: fault tree (Smart Page) and event tree figures in reports // 0.3.39: two-row header (Show, project, description and Find on the second row) // 0.3.38: system events in the Basic events list; reports cover chosen objects // 0.3.36: no network: fonts, JSZip and docx embedded

// ── Calculation types (SAPHIRE 8 Vol 7, B.3.10) ─────────────────────────────
const CALC_TYPES = {
  '1': 'Probability',
  '3': '1 - exp(-λ·T) (operating, no repair)',
  '5': 'Operating component with full repair',
  '7': 'Standby component, periodically tested',
  'V': 'Value (input to compound events)',
  'N': 'Initiating event frequency',
  'C': 'Compound event',
  'R': 'Common cause failure (RASP, rolled up)',
  'X': 'SPAR-H human reliability',
  'S': 'Fault tree result',
  'E': 'End state result',
  'T': 'House event: TRUE (failed)',
  'F': 'House event: FALSE (succeeded)',
  'I': 'House event: IGNORE',
  'G': 'Seismic: fragility at a screening g-level',
  'H': 'Seismic: fragility at the hazard curve\'s highest g-level',
  'A': 'Train-level common cause failure (RASP)',
  'Q': 'Initiating event common cause failure (frequency)',
  'O': 'Convolution correction factor',
  'U': 'Failed, cause unknown (TRUE; CCF member)',
  'Y': 'Failed independently (TRUE; CCF member)',
  'D': 'Failed by a dependent cause (TRUE; CCF member)',
};
const UNC_TYPES = {
  '': 'Point estimate', 'L': 'Lognormal (EF)', 'N': 'Normal (SD)', 'B': 'Beta (b)', 'G': 'Gamma (α)',
  'U': 'Uniform (upper; lower = 2·mean − upper)', 'O': 'Constrained non-informative', 'E': 'Exponential',
  'T': 'Triangular (mode, upper)', 'C': 'Chi-squared (degrees of freedom)', 'S': 'Seismic lognormal (βR, βU)',
};
const PROCESS_FLAGS = {
  '': 'Failure: system logic. Success: delete term (default)',
  'I': 'Failure: system logic. Success: complement of the logic',
  'W': 'Failure: system logic. Success: 1 − developed event',
  'X': 'Failure: developed event. Success: delete term',
  'Y': 'Failure: developed event. Success: 1 − developed event',
};
const HOUSE = new Set(['T', 'F', 'I']);
const TRUE_LIKE = new Set(['T', 'U', 'Y', 'D']);   // house events TRUE (U, Y, D also say how a CCF member failed)
const CCF_TYPES = new Set(['R', 'A', 'Q']);
const DERIVED = new Set(['C', 'R', 'A', 'Q', 'O']);   // values computed from other events
const ATTRS = [['typ', 'Component type'], ['sys', 'System'], ['fail', 'Failure mode'], ['loc', 'Location'], ['compId', 'Component ID'], ['train', 'Train']];

function newEvent(name) {
  return { name, desc: '', calc: '1', prob: 0, lambda: 0, tau: 0, mission: 0, udT: '', udV: 0, udV2: 0, udC: '',
           init: false, pf: '', ft: '', notes: '', attrs: {} };
}
// An initiating event (calculation type N, or the Init flag) carries a frequency, not a probability.
const isDerivedEv = e => !!e && (DERIVED.has(String(e.calc)) || !!e.ccfTerm);   // computed from other events (0.3.13: CCF terms too)
const isFreq = ev => !!ev && (String(ev.calc) === 'N' || String(ev.calc) === 'Q' || !!ev.init) && !HOUSE.has(String(ev.calc)) && !TRUE_LIKE.has(String(ev.calc));
// The quantity a distribution describes: λ for 3/5/7, the probability (or frequency) otherwise.
const describesLambda = ev => ['3', '5', '7'].includes(String(ev.calc));

// ── Compound events (SAPHIRE plug-in libraries) ─────────────────────────────
// ev.compound = { lib, proc, consts: [numbers], params: [event names] }
const COMPOUND_LIBS = {
  PLUGUTIL: ['ADD', 'SUBTRACT', 'MULTIPLY', 'DIVIDE', 'MIN_CUT', 'MINCUT', 'POWER', 'NATURAL LOG', 'EXP', 'MAX', 'MIN', 'AVERAGE'],
  PLUGCCFBETA: ['TwoEventGroup', 'ThreeEventGroup', 'FourEventGroup', 'FiveEventGroup', 'SixEventGroup'],
  PLUGCCFMGL: ['TwoEventGroup', 'ThreeEventGroup', 'FourEventGroup', 'FiveEventGroup', 'SixEventGroup'],
  PLUGCCFSTAG: ['TwoEventGroup', 'ThreeEventGroup', 'FourEventGroup', 'FiveEventGroup', 'SixEventGroup'],
  PLUGCCFNSTAG: ['TwoEventGroup', 'ThreeEventGroup', 'FourEventGroup', 'FiveEventGroup', 'SixEventGroup'],
  PLUG_4GROUPLOOP: ['NREC_4G_WEIGHTED_AVE'],
  PLUG_LOOPREC: ['DG_RECOVERY'],
};
const GROUP_SIZE = { TWOEVENTGROUP: 2, THREEEVENTGROUP: 3, FOUREVENTGROUP: 4, FIVEEVENTGROUP: 5, SIXEVENTGROUP: 6, SEVENEVENTGROUP: 7, EIGHTEVENTGROUP: 8 };
function binom(n, r) { let c = 1; for (let i = 1; i <= r; i++) c = c * (n - r + i) / i; return c; }
// Probability of one specific group of k failing together from a common cause (m in the group, Qt the total failure
// probability of a component). model: BETA, MGL (factors beta, gamma, delta…), ALPHA (factors alpha1..alpham).
function ccfQk(model, staggered, m, k, Qt, f) {
  if (model === 'BETA') { const b = f[0] || 0; return k === 1 ? (1 - b) * Qt : k === m ? b * Qt : 0; }
  if (model === 'MGL') { const rho = [1, 1].concat(f); rho[m + 1] = 0; let p = 1; for (let i = 1; i <= k; i++) p *= (rho[i] === undefined ? 0 : rho[i]); return p * (1 - (rho[k + 1] === undefined ? 0 : rho[k + 1])) * Qt / binom(m - 1, k - 1); }
  const a = f.slice(0, m).map(x => +x || 0); const at = a.reduce((s, x, i) => s + (i + 1) * x, 0);
  if (staggered) return a[k - 1] * Qt / binom(m - 1, k - 1);
  return at > 0 ? k / binom(m - 1, k - 1) * a[k - 1] / at * Qt : 0;
}
// Rolled-up common cause probability of "at least `need` of the m components fail", conditional on how members are set
// (SAPHIRE 8 Vol. 2, App. B, Table B-1): TRUE or U = failed, cause unknown (condition on A_T); probability 1 or Y =
// failed independently (A_I; CCF terms holding A drop out); D = failed by a dependent cause (condition on the CCF terms
// that hold every D member); FALSE = not failed (condition on /A_T); probability 0 = test and maintenance (A_I removed,
// CCF terms kept, no division); IGNORE = removed, the group mapped down by one (the two highest alpha factors merged).
// Qt is the smallest probability of the members not so set. The value is P(S | conditions) less the probability of S
// from the members' own (independent) values, so that it adds to the independent cut sets.
// evOf(name) gives a member's event (for its calculation type); without it, members at 1 count as unknown failures.
function memberState(ev, q) {
  const c = ev ? String(ev.calc || '1').toUpperCase() : '';
  if (ev && ev.asTrue) return 'unknown';
  if (c === 'I') return 'ignore';
  if (c === 'T' || c === 'U') return 'unknown';
  if (c === 'Y') return 'indep';
  if (c === 'D') return 'dep';
  if (c === 'F') return 'notfailed';
  if (!ev) return q >= 1 ? 'unknown' : 'normal';
  if (q >= 1) return 'indep';
  if (q <= 0) return 'tm';
  return 'normal';
}
function ccfRolled(spec, val, evOf) {
  let members = (spec.members || []).slice();
  if (members.length < 2 || members.length > 8) return { p: 0, error: 'A CCF group needs 2 to 8 members.' };
  const model = String(spec.model || 'ALPHA').toUpperCase(), stag = !!spec.staggered;
  let f = (spec.factors || []).map(n => { const v = val(n); return v === null || v === undefined ? 0 : v; });
  const qOf = n => { const v = val(n); return v === null || v === undefined ? 0 : v; };
  let st = members.map(n => memberState(evOf ? evOf(n) : null, qOf(n)));
  const notes = [];
  // IGNORE: map the group down
  const ign = st.filter(x => x === 'ignore').length;
  if (ign) {
    members = members.filter((n, i) => st[i] !== 'ignore'); st = st.filter(x => x !== 'ignore');
    for (let r = 0; r < ign; r++) { if (model === 'ALPHA' && f.length >= 2) { const a = f.slice(); const last = a.pop(); a[a.length - 1] += last; f = a; } else if (model === 'MGL' && f.length) f = f.slice(0, -1); }
    notes.push(`${ign} member${ign > 1 ? 's' : ''} ignored: the group is treated as ${members.length} components.`);
    if (members.length < 2) return { p: 0, Qt: 0, Q1: 0, notes };
  }
  const m = members.length, need = Math.max(1, Math.min(m, +spec.k || (spec.members || []).length));
  const own = members.map(qOf);
  const freeQ = own.filter((q, i) => st[i] === 'normal' && q > 0 && q < 1);
  const anyQ = own.filter(q => q > 0 && q < 1);
  const Qt = freeQ.length ? Math.min(...freeQ) : anyQ.length ? Math.min(...anyQ) : 0;
  const Q1 = ccfQk(model, stag, m, 1, Qt, f);
  const has = (mask, i) => (mask >> i) & 1;
  // nominal (no member failed or removed): SAPHIRE's rolled value, the rare-event sum of the group's minimal cut sets that
  // hold at least one CCF term (the independent-only cut sets are in the logic already). E.g. two of two: Q2 = α2·Qt.
  if (st.every(x => x === 'normal')) { const r = ccfRareSum(model, stag, m, need, Qt, f, Q1); if (r !== null) return { p: r, Qt, Q1, notes, m, need }; }
  const D = st.reduce((a, x, i) => x === 'dep' ? a | (1 << i) : a, 0);
  // distribution over failed-component sets, with one more bit telling whether a CCF term holding every D member occurred
  const W = 1 << (m + 1), FLAG = 1 << m;
  let d = new Float64Array(W); d[0] = 1;
  const apply = (mask, p, sets) => { if (!(p > 0)) return; const nd = new Float64Array(W); for (let s = 0; s < W; s++) { if (!d[s]) continue; nd[s | mask | (sets ? FLAG : 0)] += d[s] * p; nd[s] += d[s] * (1 - p); } d = nd; };
  for (let i = 0; i < m; i++) apply(1 << i, st[i] === 'indep' ? 1 : st[i] === 'tm' ? 0 : Q1, false);
  for (let mask = 1; mask < (1 << m); mask++) {
    const k = popcount(mask); if (k < 2) continue;
    if (st.some((x, i) => x === 'indep' && has(mask, i))) continue;   // independent failure: CCF terms holding it drop out
    apply(mask, ccfQk(model, stag, m, k, Qt, f), D && (mask & D) === D);
  }
  const cond = s => st.every((x, i) => x === 'unknown' || x === 'dep' ? (x === 'dep' ? true : has(s, i)) : x === 'notfailed' ? !has(s, i) : true) && (!D || (s & FLAG));
  let pc = 0, psc = 0;
  for (let s = 0; s < W; s++) { if (!d[s] || !cond(s)) continue; pc += d[s]; if (popcount(s & (FLAG - 1)) >= need) psc += d[s]; }
  const pCond = pc > 0 ? psc / pc : 0;
  // the members' own values, as the independent cut sets see them
  let e = new Float64Array(1 << m); e[0] = 1;
  for (let i = 0; i < m; i++) { const q = st[i] === 'unknown' || st[i] === 'indep' || st[i] === 'dep' ? 1 : st[i] === 'notfailed' || st[i] === 'tm' ? 0 : own[i]; const ne = new Float64Array(e.length); for (let s = 0; s < e.length; s++) { if (!e[s]) continue; ne[s | (1 << i)] += e[s] * q; ne[s] += e[s] * (1 - q); } e = ne; }
  let pInd = 0; for (let s = 0; s < e.length; s++) if (popcount(s) >= need) pInd += e[s];
  const conds = st.filter(x => x !== 'normal');
  if (conds.length) notes.push('Conditional on ' + members.map((n, i) => st[i] === 'normal' ? null : `${n} (${{ unknown: 'failed, cause unknown', indep: 'failed independently', dep: 'failed by a dependent cause', notfailed: 'not failed', tm: 'out for test or maintenance' }[st[i]]})`).filter(Boolean).join(', ') + '.');
  return { p: Math.max(0, pCond - pInd), Qt, Q1, notes, m, need };
}
function ccfRareSum(model, stag, m, need, Qt, f, Q1) {
  const terms = [];   // [mask, q]
  for (let i = 0; i < m; i++) terms.push([1 << i, Q1]);
  for (let mask = 1; mask < (1 << m); mask++) { const k = popcount(mask); if (k >= 2) terms.push([mask, ccfQk(model, stag, m, k, Qt, f)]); }
  let sum = 0, count = 0; const chosen = [];
  // combinations of terms (in index order) whose union first reaches `need` members with every term needed (minimal)
  const rec = (start, union, prod, hasCcf) => {
    if (++count > 400000) throw new Error('too many');
    for (let t = start; t < terms.length; t++) {
      const [mask, q] = terms[t]; if (!(q > 0) || (union & mask) === mask) continue;
      const u = union | mask, pr = prod * q, cc = hasCcf || popcount(mask) > 1;
      chosen.push(mask);
      if (popcount(u) >= need) { if (cc && chosen.every((mk, i) => popcount(chosen.reduce((a, x, j) => j === i ? a : a | x, 0)) < need)) sum += pr; }
      else rec(t + 1, u, pr, cc);
      chosen.pop();
    }
  };
  try { rec(0, 0, 1, false); } catch (e) { return null; }
  return sum;
}
// Initiating event CCF (type Q): the members carry frequencies; the frequency of a common cause failing at least
// two or more of them is the sum of the group's CCF terms, ΣC(m,k)·Qk for k ≥ 2, with Qt the smallest member frequency.
function ccfFrequency(spec, val) {
  const members = spec.members || [], m = members.length; if (m < 2 || m > 8) return { p: 0, error: 'A CCF group needs 2 to 8 members.' };
  const own = members.map(n => { const v = val(n); return v === null || v === undefined ? 0 : v; }).filter(v => v > 0);
  const Qt = own.length ? Math.min(...own) : 0, need = 2;   // every CCF term of order 2 or more (GPWR IE-CCW-MDP-CF-FR: 3·Q2 + Q3 with failure criterion 3)
  const f = (spec.factors || []).map(n => { const v = val(n); return v === null || v === undefined ? 0 : v; });
  const model = String(spec.model || 'ALPHA').toUpperCase(), stag = !!spec.staggered;
  let p = 0; const terms = [];
  for (let k = need; k <= m; k++) { const t = binom(m, k) * ccfQk(model, stag, m, k, Qt, f); terms.push({ k, n: binom(m, k), qk: ccfQk(model, stag, m, k, Qt, f) }); p += t; }
  return { p, Qt, terms, need, m };
}
// ── Seismic fragility (types G and H): P = Φ(ln(g/a)/βR), a the median failure acceleration, βR the randomness
// (SAPHIRE 8 Vol. 2, Eq. 10-3). JADES reads a from the probability field, the screening g-level (type G) from the
// lambda field, and βR, βU from a seismic lognormal (S) uncertainty: udV = βR, udV2 = βU.
const normCdf = x => Q ? Q.normCdf(x) : 0.5 * (1 + Math.sign(x) * Math.sqrt(1 - Math.exp(-2 * x * x / Math.PI)));
function seismicParts(ev, ctx) {
  const c = String(ev.calc).toUpperCase(), a = +ev.prob || 0, betaR = String(ev.udT || '').toUpperCase() === 'S' ? +ev.udV || 0 : 0, betaU = String(ev.udT || '').toUpperCase() === 'S' ? +ev.udV2 || 0 : 0;
  const g = c === 'H' ? (ctx && ctx.hazardG) || 0 : +ev.lambda || 0;
  let p = 0, error = null;
  if (!(a > 0)) error = 'The median failure acceleration (probability field) is not set.';
  else if (!(betaR > 0)) error = 'βR is not set: give the event a seismic lognormal (S) uncertainty with βR and βU.';
  else if (!(g > 0)) error = c === 'H' ? 'The project has no seismic hazard curve with a g-level above 0.' : 'The screening g-level (lambda field) is not set.';
  else p = normCdf(Math.log(g / a) / betaR);
  return { p: Math.max(0, Math.min(1, p)), a, g, betaR, betaU, error };
}
// The project's seismic hazard curve: its highest g-level (type H). P.hazard names a histogram of type H.
function hazardG(project) {
  const hs = (project && project.histograms) || {}; const h = hs[project && project.hazard] || Object.values(hs).find(x => String(x.type).toUpperCase() === 'H');
  if (!h || !h.bins || !h.bins.length) return 0;
  return Math.max(...h.bins.map(b => +b[0] || 0));
}
// ── Convolution (type O): the SPAR time-dependent station blackout correction. The failure time of the convolved
// events (k of them failing, each 1 − exp(−λt)) is convolved with the non-recovery of a recovery item over the mission:
//   P_conv = ∫₀^T dF_k(t) · NR(t + tc),   static = F_k(T) · NR(tc),   correction factor = P_conv / static.
// ev.conv = { events: [names], k, recovery: { dist: 'WEIBULL'|'LOGNORMAL'|'EXPONENTIAL', shape, scale }, tc }.
// Weibull: NR(x) = exp(−(x/scale)^shape); lognormal: 1 − Φ(ln(x/scale)/shape), scale the median; exponential:
// exp(−x/scale). Without a recovery item the factor is 1.
function nonRecovery(rec, x) {
  if (!rec || !rec.dist) return 1; const d = String(rec.dist).toUpperCase(), a = +rec.shape || 0, b = +rec.scale || 0; if (!(b > 0)) return 1; x = Math.max(0, x);
  if (d === 'WEIBULL') return a > 0 ? Math.exp(-Math.pow(x / b, a)) : 1;
  if (d === 'LOGNORMAL') return a > 0 ? (x <= 0 ? 1 : 1 - normCdf(Math.log(x / b) / a)) : 1;
  if (d === 'EXPONENTIAL') return Math.exp(-x / b);
  return 1;
}
function convolution(ev, ctx, lamOf) {
  const c = ev.conv || {}, T = +ev.mission > 0 ? +ev.mission : (ctx && +ctx.mission > 0 ? +ctx.mission : 24), tc = +c.tc || 0;
  const names = (c.events || []).filter(Boolean);
  const lams = names.map(n => { const v = lamOf ? lamOf(n) : 0; return v > 0 ? v : 0; });
  if (!names.length) return { p: 1, error: 'No events to convolve.', T, tc, lams };
  const k = Math.max(1, Math.min(names.length, +c.k || names.length));
  const Fk = t => { let d = [1]; for (const l of lams) { const q = -Math.expm1(-l * t), nd = new Array(d.length + 1).fill(0); d.forEach((x, j) => { nd[j] += x * (1 - q); nd[j + 1] += x * q; }); d = nd; } let s = 0; for (let j = k; j < d.length; j++) s += d[j]; return s; };
  const N = 2000; let conv = 0, prev = 0;
  for (let i = 1; i <= N; i++) { const t = T * i / N, F = Fk(t); conv += (F - prev) * nonRecovery(c.recovery, T * (i - 0.5) / N + tc); prev = F; }
  const stat = Fk(T) * nonRecovery(c.recovery, tc);
  return { p: stat > 0 ? Math.min(1, conv / stat) : 1, conv, stat, T, tc, k, lams };
}
const popcount = x => { let c = 0; while (x) { c += x & 1; x >>>= 1; } return c; };
function compoundValue(ev, val) {
  const c = ev.compound || {}; const lib = String(c.lib || '').toUpperCase(), proc = String(c.proc || '').toUpperCase();
  const ps = (c.params || []).filter(Boolean).map(n => { const v = val(n); return v === null || v === undefined ? 0 : v; });
  const ks = (c.consts || []).map(Number).filter(x => !isNaN(x));
  if (lib === 'PLUGUTIL') {
    const all = ks.concat(ps);
    switch (proc) {
      case 'ADD': return { p: all.reduce((s, x) => s + x, 0) };
      case 'SUBTRACT': return { p: all.length ? all.slice(1).reduce((s, x) => s - x, all[0]) : 0 };
      case 'MULTIPLY': return { p: all.reduce((s, x) => s * x, 1) };
      case 'DIVIDE': return { p: all.length > 1 && all[1] ? all[0] / all[1] : 0 };
      case 'MIN_CUT': case 'MINCUT': return { p: 1 - ps.reduce((s, x) => s * (1 - Math.min(1, x)), 1) };
      case 'POWER': return { p: all.length > 1 ? Math.pow(all[0], all[1]) : 0 };
      case 'NATURAL LOG': case 'LN': return { p: all[0] > 0 ? Math.log(all[0]) : 0 };
      case 'EXP': return { p: Math.exp(all[0] || 0) };
      case 'MAX': return { p: Math.max(...all) };
      case 'MIN': return { p: Math.min(...all) };
      case 'AVERAGE': return { p: all.length ? all.reduce((s, x) => s + x, 0) / all.length : 0 };
      default: return { p: ev.cprob !== undefined ? +ev.cprob : +ev.prob || 0, error: `PLUGUTIL procedure ${c.proc} is not in JADES; SAPHIRE's calculated probability is used.` };
    }
  }
  const ccf = { PLUGCCFBETA: 'BETA', PLUGCCFMGL: 'MGL', PLUGCCFSTAG: 'ALPHA', PLUGCCFNSTAG: 'ALPHA', PLUGCCFNONSTAG: 'ALPHA' }[lib];
  if (ccf) {
    const m = GROUP_SIZE[proc.replace(/\s+/g, '')] || 0, names = (c.params || []).filter(Boolean);
    if (!m || names.length < m) return { p: +ev.prob || 0, error: `${c.lib} ${c.proc}: the group needs ${m || '?'} component events.` };
    return ccfRolled({ model: ccf, staggered: lib === 'PLUGCCFSTAG', members: names.slice(0, m), factors: names.slice(m), k: ks[0] || m }, val);
  }
  // SPAR loss-of-offsite-power recovery plug-ins (checked against SAPHIRE 8.2.12 on GPWR, 0.3.6)
  if (lib === 'PLUG_4GROUPLOOP' && proc === 'NREC_4G_WEIGHTED_AVE') {
    // offsite power not recovered by time t, averaged over the four LOOP groups (plant, grid, switchyard, weather)
    // weighted by their frequencies λ: Σ λi/Σλ · (1 − Φ(ln(t/mediani)/σi)), σi = ln(EFi)/1.645 (lognormal recovery)
    const t = ks[0] || 0, lam = ps.slice(0, 4), med = ps.slice(4, 8), ef = ps.slice(8, 12), S = lam.reduce((a, x) => a + x, 0);
    if (!(S > 0) || !(t > 0)) return { p: S > 0 ? 1 : 0 };
    let p = 0; for (let i = 0; i < 4; i++) { if (!(lam[i] > 0)) continue; const sg = ef[i] > 1 ? Math.log(ef[i]) / 1.6448536269514722 : 0; p += lam[i] / S * (sg > 0 && med[i] > 0 ? 1 - normCdf(Math.log(t / med[i]) / sg) : (t >= med[i] ? 0 : 1)); }
    return { p, note: `Weighted LOOP non-recovery at ${t} h` };
  }
  if (lib === 'PLUG_LOOPREC' && proc === 'DG_RECOVERY') {
    // diesel generator not repaired by time t: Weibull exp(−(t/scale)^shape), parameters (shape, scale)
    const t = ks[0] || 0, a = ps[0], b = ps[1];
    return { p: a > 0 && b > 0 ? Math.exp(-Math.pow(t / b, a)) : 1, note: `DG non-recovery at ${t} h` };
  }
  const stored = ev.cprob !== undefined ? +ev.cprob : +ev.prob || 0;
  return { p: stored, error: `Compound library ${c.lib || '(none)'} ${c.proc || ''} is not in JADES; SAPHIRE's calculated probability (${stored}) is used.` };
}

// Point probability of one event. ctx: { mission, events, val(name), ftValue(name), esValue(name), depth }.
const evOfCtx = ctx => n => (ctx && ctx.events && ctx.events[n]) || null;
// λ of a convolved event: its failure rate when it has one, else −ln(1 − q)/T from its probability over its mission time.
const lamOfFor = (ctx, val) => n => {
  const e = ctx && ctx.events && ctx.events[n]; const q = val(n);
  if (e && ['3', '5'].includes(String(e.calc)) && +e.lambda > 0 && !ctx.val) return +e.lambda;
  const T = e && +e.mission > 0 ? +e.mission : (+ctx.mission > 0 ? +ctx.mission : 24);
  return q > 0 && q < 1 ? -Math.log(1 - q) / T : 0;
};
function eventProb(ev, ctx) {
  if (!ev) return null;
  ctx = ctx || {};
  const c = String(ev.calc || '1').toUpperCase();
  const T = +ev.mission > 0 ? +ev.mission : (+ctx.mission > 0 ? +ctx.mission : 24);
  const lam = +ev.lambda || 0, tau = +ev.tau || 0;
  const sub = () => { const d = (ctx.depth || 0) + 1; if (d > 20) return () => 0; const ctx2 = Object.assign({}, ctx, { depth: d }); return n => ctx.val ? ctx.val(n) : (ctx.events && ctx.events[n] ? eventProb(ctx.events[n], ctx2) : null); };
  if (ev.ccfTerm && (ctx.events || ctx.val)) {   // a RASP CCF term (Full detail): Q_k from the group's current members and factors
    const t = ev.ccfTerm, v = sub(), qs = t.members.map(x => +v(x) || 0).filter(q => q > 0 && (t.isQ || q < 1));
    return ccfQk(t.model, t.stag, t.m, t.k, qs.length ? Math.min(...qs) : 0, t.factors.map(x => +v(x) || 0));
  }
  switch (c) {
    case 'T': case 'U': case 'Y': case 'D': return 1;
    case 'F': return 0;
    case 'I': return 1;
    case 'G': case 'H': { const r = seismicParts(ev, ctx); return r.error ? 0 : r.p; }
    // a convolution read from SAPHIRE (inputs in .BEC, no JADES recovery curve): SAPHIRE's calculated value is used
    case 'O': if (!ev.conv && ev.cprob !== undefined) return +ev.cprob; return (ctx.events || ctx.val) ? convolution(ev, ctx, lamOfFor(ctx, sub())).p : (+ev.prob || 1);
    case '3': return lam > 0 ? -Math.expm1(-lam * T) : 0;
    case '5': { if (!(lam > 0) || !(tau > 0)) return 0; const lt = lam * tau; return (lt / (1 + lt)) * -Math.expm1(-(lam + 1 / tau) * T); }
    case '7': { if (!(lam > 0) || !(tau > 0)) return 0; const x = lam * tau; return x < 1e-4 ? x / 2 - x * x / 6 + x * x * x / 24 : 1 + Math.expm1(-x) / x; }
    case 'S': { const f = ctx.ftValue ? ctx.ftValue(ev.ft || ev.name) : null; return f === null || f === undefined ? (+ev.prob || 0) : f; }
    case 'E': { const f = ctx.esValue ? ctx.esValue(ev.ft || ev.name) : null; return f === null || f === undefined ? (+ev.prob || 0) : f; }
    case 'C': return (ctx.events || ctx.val) ? Math.max(0, compoundValue(ev, sub()).p) : (+ev.prob || 0);
    case 'R': case 'A': {
      if (!(ctx.events || ctx.val) || !ev.ccf) return +ev.prob || 0;
      const evs = ctx.events;
      if (evs && !ctx.raspFlags && (ev.ccf.members || []).some(m => evs[m] && evs[m]._flagOrig)) {   // flag sets leave the group nominal
        const orig = n => evs[n] && evs[n]._flagOrig ? evs[n]._flagOrig : evs[n]; const ctx2 = Object.assign({}, ctx, { depth: (ctx.depth || 0) + 1 });
        return Math.min(1, ccfRolled(ev.ccf, n => ctx.val ? ctx.val(n) : (orig(n) ? eventProb(orig(n), ctx2) : null), n => orig(n) || null).p);
      }
      return Math.min(1, ccfRolled(ev.ccf, sub(), evOfCtx(ctx)).p);
    }
    case 'Q': return (ctx.events || ctx.val) && ev.ccf ? ccfFrequency(ev.ccf, sub()).p : (+ev.prob || 0);
    case 'X': return ev.sparh && Q ? Q.sparhCalc(ev.sparh).total : (+ev.prob || 0);
    case 'N': case 'V': return +ev.prob || 0;
    default: return ev.init ? Math.max(0, +ev.prob || 0) : Math.max(0, Math.min(1, +ev.prob || 0));   // an initiating event's frequency can exceed 1
  }
}

// ── Change sets, flag sets, model types ──────────────────────────────────────
// changeSet: { name, desc, type: 'C'|'F', marked, order, singles: [{ event, ...fields }],
//              classes: [{ mask, typ, sys, fail, loc, compId, train, initFilter, calcFilter, ...fields }] }
const CHANGE_FIELDS = ['calc', 'prob', 'lambda', 'tau', 'mission', 'udT', 'udV', 'udV2', 'pf'];
function maskRegex(mask) {
  const m = String(mask || '*').toUpperCase().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp('^' + m + '$');
}
function applyFields(ev, ch) {
  const out = Object.assign({}, ev);
  for (const f of CHANGE_FIELDS) {
    if (ch[f] === undefined || ch[f] === null || ch[f] === '') continue;
    out[f] = (f === 'calc' || f === 'udT') ? String(ch[f]).toUpperCase() : f === 'pf' ? (ch[f] === '-' ? '' : String(ch[f]).toUpperCase()) : +ch[f];
  }
  if (ch.asTrue) out.asTrue = true; else if (ch.calc !== undefined && out.asTrue) delete out.asTrue;   // SDP multi-pass: TRUE solved at 1.0
  return out;
}
// Returns { events, affected: { name: [changeSetName...] } }. Classes apply before singles within a set (SAPHIRE).
// A single whose name is a gate (and no basic event) becomes a gate house flag (T, F, I) or process flag.
function applyChangeSets(events, sets, gates) {
  const out = Object.assign({}, events), affected = {};
  const touch = (n, s) => { (affected[n] = affected[n] || []).push(s); };
  for (const cs of sets) {
    for (const cl of cs.classes || []) {
      const re = maskRegex(cl.mask);
      const am = ATTRS.map(([k]) => cl[k] && cl[k] !== '*' ? [k, maskRegex(cl[k])] : null).filter(Boolean);
      for (const n of Object.keys(out)) {
        if (!re.test(n)) continue;
        const e = out[n];
        if (cl.calcFilter && String(e.calc) !== String(cl.calcFilter)) continue;
        if (cl.initFilter === 'Y' && !e.init) continue;
        if (cl.initFilter === 'N' && e.init) continue;
        if (am.some(([k, r]) => !r.test(String((e.attrs || {})[k] || '').toUpperCase()))) continue;
        out[n] = applyFields(e, cl); touch(n, cs.name);
      }
    }
    for (const s of cs.singles || []) {
      const n = String(s.event || '').toUpperCase(); if (!n) continue;
      if (!out[n]) { if (gates && gates[n]) { out[n] = Object.assign(newEvent(n), { calc: '', gate: true }); } else continue; }
      out[n] = applyFields(out[n], s); touch(n, cs.name);
    }
  }
  return { events: out, affected };
}
function markedSets(project) {
  return Object.values(project.changeSets || {}).filter(c => c.marked && c.type !== 'F')
    .sort((a, b) => (+a.order || 0) - (+b.order || 0) || a.name.localeCompare(b.name));
}
// A model type's own data for an event (from .BEI lines of that model type) replaces the RANDOM data.
function modelTypeEvents(events, mt) {
  if (!mt || mt === 'RANDOM') return events;
  const out = {};
  for (const [n, e] of Object.entries(events)) out[n] = e.mt && e.mt[mt] ? Object.assign({}, e, e.mt[mt]) : e;
  return out;
}
// The events of a case: 'base' (as entered) or 'current' (marked change sets applied), then extra sets (an assessment),
// then flag sets. opts: { modelType, extra: [changeSet], flagSets: [names], flags: { event: 'T'|'F'|'I' } }
// RASP CCF "Full" detail (SAPHIRE Vol. 7 B.3.16, Detail Lev = Full; 0.3.13): in cut sets the CCF event is replaced by
// its terms, events named EVENT<sep><member letters> (CCW-MDP-CF-FTR-ABC) each with the basic parameter value Q_k of
// its size. For a component (R) or train (A) group with failure criterion `need`, the CCF event becomes the cut sets
// {one term of `need` or more members} and {one smaller term + independent failures of members outside it, `need` in
// all}; cut sets with two CCF terms are left out (second order in Q). A member set TRUE drops out of a cut set, one set
// FALSE removes the cut set. For an initiating event group (Q) the terms of every size from 2 are initiators, as in the
// rolled value. The terms use nominal values; conditioning on members' states is done in Rolled detail.
function expandCcf(project, events) {
  let out = events;
  for (const [n, e] of Object.entries(events)) {
    if (!e || !e.ccf || !CCF_TYPES.has(String(e.calc)) || !/^F/i.test(e.ccf.detail || '')) continue;
    const c = e.ccf, members = (c.members || []).filter(Boolean), m = members.length; if (m < 2 || m > 8) continue;
    const ctx = { mission: project.mission, hazardG: hazardG(project), events };
    const val = x => events[x] ? eventProb(events[x], ctx) : 0;
    const isQ = String(e.calc) === 'Q', model = String(c.model || 'ALPHA').toUpperCase(), stag = !!c.staggered, sep = c.sep && c.sep !== ' ' ? c.sep : '-';
    const qs = members.map(val).filter(v => v > 0 && v < (isQ ? Infinity : 1)), Qt = qs.length ? Math.min(...qs) : 0;
    const f = (c.factors || []).map(x => val(x) || 0), need = isQ ? 2 : Math.max(1, Math.min(m, +c.k || m));
    const L = 'ABCDEFGH', termName = mask => n + sep + [...L.slice(0, m)].filter((_, i) => mask & (1 << i)).join('');
    if (out === events) out = Object.assign({}, events);
    const terms = new Map();
    for (let mask = 1; mask < (1 << m); mask++) { const k = popcount(mask); if (k < 2) continue; const tn = termName(mask); terms.set(mask, tn);
      out[tn] = Object.assign(newEvent(tn), { calc: '1', prob: ccfQk(model, stag, m, k, Qt, f), init: isQ, desc: `CCF term of ${n}: ${[...L.slice(0, m)].filter((_, i) => mask & (1 << i)).join('')} (Q${k})`, ccfTerm: { of: n, model, stag, m, k, isQ, members, factors: c.factors || [] }, grade: 'S' }); }
    const state = x => { const ev = events[x]; const cc = ev ? String(ev.calc).toUpperCase() : '1'; return TRUE_LIKE.has(cc) ? 'T' : cc === 'F' ? 'F' : cc === 'I' ? 'I' : ''; };
    const sets = [];
    const choose = (pool, r, start, acc, res) => { if (acc.length === r) { res.push(acc.slice()); return; } for (let i = start; i < pool.length; i++) { acc.push(pool[i]); choose(pool, r, i + 1, acc, res); acc.pop(); } };
    for (const [mask, tn] of terms) {
      const k = popcount(mask);
      if (isQ || k >= need) { sets.push([tn]); continue; }
      const outside = members.filter((_, i) => !(mask & (1 << i))), combos = []; choose(outside, need - k, 0, [], combos);
      for (const cmb of combos) { if (cmb.some(x => state(x) === 'F' || state(x) === 'I')) continue; sets.push([tn, ...cmb.filter(x => state(x) !== 'T')].sort()); }
    }
    out[n] = Object.assign({}, e, { ccfExp: minimize(sets) });
  }
  return out;
}
// Flag sets in the order they are applied, hierarchical flag sets (subtype U, SAPHIRE Vol. 7 B.9.3 ^HIERARCHY) expanded
// into their members (0.3.13). A later flag set overrides an earlier one, so a hierarchy's members are applied last to
// first: the first listed takes precedence, as the sequence's own (rule) flag set comes first in SAPHIRE's
// HFS-<rule flag set>-<tree flag set> names. A member that is itself hierarchical is expanded the same way; loops stop.
function flatFlagSets(project, names, seen) {
  const out = []; seen = seen || new Set();
  for (const n of names) {
    const set = project.changeSets && project.changeSets[n]; if (!set || seen.has(n)) continue;
    if ((set.hier || []).length) { seen.add(n); out.push(...flatFlagSets(project, set.hier.slice().reverse(), seen)); seen.delete(n); }
    if ((set.singles || []).length || (set.classes || []).length || !(set.hier || []).length) out.push(set);
  }
  return out;
}
function caseEvents(project, which, flagSetName, opts) {
  opts = opts || {};
  const gm = gateMap(project);
  let ev = modelTypeEvents(project.events, opts.modelType);
  if (which === 'current') ev = applyChangeSets(ev, markedSets(project), gm).events;
  if (opts.extra && opts.extra.length) ev = applyChangeSets(ev, opts.extra, gm).events;
  const fs = [].concat(flagSetName ? [flagSetName] : [], opts.flagSets || []);
  // flag-set changes keep the event as it was (_flagOrig): a RASP CCF group is adjusted for them only when the
  // project asks (SAPHIRE's "RASP CCF" user setting; off, the group keeps its nominal value, as SAPHIRE gave for GPWR)
  const flag = sets => { const r = applyChangeSets(ev, sets, gm); for (const n of Object.keys(r.affected)) if (ev[n] && r.events[n] !== ev[n]) r.events[n] = Object.assign({}, r.events[n], { _flagOrig: ev[n]._flagOrig || ev[n] }); ev = r.events; };
  for (const f of flatFlagSets(project, fs)) flag([f]);
  if (opts.flags && Object.keys(opts.flags).length) flag([{ name: 'dynamic', singles: Object.entries(opts.flags).map(([event, calc]) => ({ event, calc })) }]);
  return expandCcf(project, ev);
}

// ── Logic model ────────────────────────────────────────────────────────────
// Fault tree: { name, desc, gates: { G: { type, inputs:[...], k, desc } }, flagSet, post } — the top gate has the tree's name.
// All gates of all trees form one name space (as SAPHIRE); a TRAN gate X refers to fault tree X.
function gateMap(project) {
  const g = Object.create(null);
  for (const ft of Object.values(project.faultTrees || {})) {
    for (const [n, d] of Object.entries(ft.gates || {})) {
      if (d.type === 'TRAN') { if (!g[n]) g[n] = { type: 'TRAN', inputs: [], tree: ft.name }; continue; }
      g[n] = Object.assign({ tree: ft.name }, d);
    }
  }
  return g;
}

// ── Cut set generation ─────────────────────────────────────────────────────
// Literals: 'NAME' (event fails) or '/NAME' (complement). A result is an array of cut sets (sorted literal arrays);
// [] = FALSE, [[]] = TRUE. An input '\u0002NAME' is the developed event NAME even when a gate has that name.
const neg = l => l[0] === '/' ? l.slice(1) : '/' + l;
const base = l => l[0] === '/' ? l.slice(1) : l;
const SEP = '\u0001', DEV = '\u0002';

function minimize(sets) {
  if (sets.length <= 1) return sets;
  const seen = new Set(), uniq = [];
  for (const s of sets) { const k = s.join(SEP); if (!seen.has(k)) { seen.add(k); uniq.push(s); } }
  uniq.sort((a, b) => a.length - b.length);
  if (uniq[0].length === 0) return [[]];
  const out = [], idx = new Map();
  for (const c of uniq) {
    const cs = new Set(c); let minimal = true;
    for (const l of c) { const b = idx.get(l); if (!b) continue; for (const k of b) { if (k.length >= c.length) continue; let sub = true; for (const x of k) if (!cs.has(x)) { sub = false; break; } if (sub) { minimal = false; break; } } if (!minimal) break; }
    if (minimal) { out.push(c); for (const l of c) { if (!idx.has(l)) idx.set(l, []); idx.get(l).push(c); } }
  }
  return out;
}

class Solver {
  constructor(project, events, opts) {
    this.opts = opts || {};
    this.gates = this.opts.gates || gateMap(project);
    this.events = events;
    this.trunc = +this.opts.truncation > 0 ? +this.opts.truncation : 0;
    this.maxSize = +this.opts.maxSize > 0 ? +this.opts.maxSize : 0;
    this.maxSets = +this.opts.maxSets > 0 ? +this.opts.maxSets : 200000;
    this.deadline = +this.opts.deadline > 0 ? +this.opts.deadline : 0;   // a time budget (truncation study, 0.3.18)
    this.ctx = this.opts.ctx || { mission: project.mission, hazardG: hazardG(project), events };
    this.prob = new Map(); this.memo = new Map(); this.warnings = []; this.free = this.opts.free || null; this.trueSet = this.opts.trueSet || null; this.shared = this.opts.shared || null;
    this.stats = { truncated: 0, sized: 0 };
  }
  p(lit) {
    if (this.free && this.free.has(base(lit))) return 1;   // events counted as 1 in the truncation test (bounds)
    let v = this.prob.get(lit); if (v !== undefined) return v;
    const ev = this.events[base(lit)];
    let q = ev && !ev.gate ? eventProb(ev, this.ctx) : 1;
    if (isFreq(ev)) q = Math.min(1, q);   // a frequency counts as at most 1 in the truncation test
    v = lit[0] === '/' ? 1 - q : q; this.prob.set(lit, v); return v;
  }
  bound(cs) { let p = 1; for (const l of cs) p *= this.p(l); return p; }
  keep(cs) {
    if (this.maxSize && cs.filter(l => l[0] !== '/').length > this.maxSize) { this.stats.sized++; return false; }
    if (this.trunc && cs.length && this.bound(cs) < this.trunc) { this.stats.truncated++; return false; }
    return true;
  }
  or(A, B) { if (!A.length) return B; if (!B.length) return A; return minimize(A.concat(B)); }
  and(A, B) {
    if (!A.length || !B.length) return [];
    if (A.length === 1 && !A[0].length) return B; if (B.length === 1 && !B[0].length) return A;
    const out = [], T = this.trunc, lim = this.maxSets * 4;
    // B's literals least likely first, so a pair falling below the truncation is dropped after a few products
    const Bs = B.map(b => b.length > 1 ? b.slice().sort((x, y) => this.p(x) - this.p(y)) : b);
    for (const a of A) {
      if (this.deadline && Date.now() > this.deadline) throw Object.assign(new Error('The time budget ran out.'), { budget: true });
      const as = new Set(a), an = new Set(a.map(neg)); const pa = T ? this.bound(a) : 1;
      if (T && a.length && pa < T) { this.stats.truncated++; continue; }
      for (const b of Bs) {
        let bad = false, pm = pa, extra = null;
        for (const l of b) {
          if (as.has(l)) continue; if (an.has(l)) { bad = true; break; }
          if (T) { pm *= this.p(l); if (pm < T) { bad = true; this.stats.truncated++; break; } }
          (extra || (extra = [])).push(l);
        }
        if (bad) continue;
        const m = extra ? a.concat(extra).sort() : a;
        if (this.maxSize && m.filter(l => l[0] !== '/').length > this.maxSize) { this.stats.sized++; continue; }
        out.push(m);
        if (out.length > lim) throw new Error(`More than ${lim.toLocaleString()} intermediate cut sets. Raise the truncation or set a cut set size limit.`);
      }
    }
    return minimize(out);
  }
  input(name, negate, stack) {
    let comp = name[0] === '/'; let n = comp ? name.slice(1) : name;
    const dev = n[0] === DEV; if (dev) n = n.slice(1);
    const ev = this.events[n];
    if (!dev && this.gates[n]) {
      if (ev && ev.gate && HOUSE.has(ev.calc)) {   // a gate set TRUE, FALSE or IGNORE by a flag set
        if (ev.calc === 'I') return 'IGNORE';
        let v = ev.calc === 'T'; if (comp !== negate) v = !v; return v ? [[]] : [];
      }
      return this.gate(n, comp !== negate, stack);
    }
    if (ev && ev.ccfExp && !(comp !== negate) && !dev) {   // RASP CCF, Full detail: its terms
      if (this.trueSet && (this.trueSet.has(n) || ev.ccfExp.some(cs => cs.every(l => this.trueSet.has(base(l)))))) return [[]];
      return ev.ccfExp.map(cs => this.trueSet ? cs.filter(l => !this.trueSet.has(base(l))) : cs).filter(cs => this.keep(cs));
    }
    if (this.trueSet && this.trueSet.has(n)) return [[]];   // bounds: events another input holds count as TRUE
    if (!ev) this.warnings.push(`"${n}" is neither a gate nor a basic event; treated as a basic event with probability 1.`);
    const c = ev ? String(ev.calc).toUpperCase() : '1';
    if (c === 'I') return 'IGNORE';
    if (TRUE_LIKE.has(c) || c === 'F') { let v = c !== 'F'; if (comp !== negate) v = !v; return v ? [[]] : []; }
    return [[(comp !== negate) ? '/' + n : n]];
  }
  gate(n, negate, stack) {
    const key = n + (negate ? '/1' : '/0');
    if (this.memo.has(key)) return this.memo.get(key);
    if (stack.has(n)) throw new Error(`Circular logic at gate ${n}.`);
    let sh = null;   // results shared between solvers at one truncation, for gates none of whose events are free
    if (this.shared) { sh = this.shared; if (this.free) { const su = this.support(n); for (const e of this.free) if (su.has(e)) { sh = null; break; } } if (sh && sh.has(key)) { const r = sh.get(key); this.memo.set(key, r); return r; } }
    let g = this.gates[n];
    if (g.type === 'TRAN') {   // gateMap keeps a TRAN only when no fault tree of that name defines the gate
      this.warnings.push(`Transfer ${n}: fault tree ${n} is not in the project; treated as FALSE.`); this.memo.set(key, []); return [];
    }
    stack.add(n);
    let type = String(g.type).toUpperCase(), childNeg = negate;
    if (type === 'NOR') { type = negate ? 'OR' : 'AND'; childNeg = !negate; }
    else if (type === 'NAND') { type = negate ? 'AND' : 'OR'; childNeg = !negate; }
    else if ((type === 'OR' || type === 'TBL') && negate) type = 'AND';
    else if (type === 'AND' && negate) type = 'OR';
    const kids = [];
    for (const c of g.inputs || []) { const r = this.input(c, childNeg, stack); if (r !== 'IGNORE') kids.push(r); }
    let res;
    if (!kids.length) res = [];
    else if (type === 'AND') { const pool = kids.slice().sort((a, b) => a.length - b.length); res = pool[0]; for (let i = 1; i < pool.length; i++) res = this.and(res, pool[i]); }
    else if (type === 'NM' || type === 'VOTE' || /^\d+\/\d+$/.test(type)) {
      let k = +g.k || +(type.split('/')[0]) || 1; const m = kids.length;
      if (negate) k = m - k + 1;   // NOT(k of m) = (m-k+1) of m of the complements
      const memo = new Map();
      const f = (i, need) => { if (need <= 0) return [[]]; if (m - i < need) return []; const kk = i + ':' + need; if (memo.has(kk)) return memo.get(kk); const r = this.or(this.and(kids[i], f(i + 1, need - 1)), f(i + 1, need)); memo.set(kk, r); return r; };
      res = k > m ? [] : f(0, k);
    } else { res = kids[0]; for (let i = 1; i < kids.length; i++) res = this.or(res, kids[i]); }
    res = res.filter(cs => this.keep(cs));
    stack.delete(n); this.memo.set(key, res); if (sh) sh.set(key, res); return res;
  }
  solveTop(top) { const r = this.input(top, false, new Set()); return r === 'IGNORE' ? [] : r; }
  // Whether some cut set of top lies inside the set of literals `have` — the delete-term test — found by evaluating
  // the logic with those literals TRUE, the same way input/gate expand it (house events, flag sets, N of M, negation).
  // Truncation cannot change the answer: a subset of a kept cut set is at least as likely.
  holds(top, have) {
    const memo = new Map();
    const inp = (name, negate, stack) => {
      let comp = name[0] === '/'; let n = comp ? name.slice(1) : name;
      const dev = n[0] === DEV; if (dev) n = n.slice(1);
      const ev = this.events[n], neg = comp !== negate;
      if (!dev && this.gates[n]) {
        if (ev && ev.gate && HOUSE.has(ev.calc)) { if (ev.calc === 'I') return null; return (ev.calc === 'T') !== neg; }
        return gat(n, neg, stack);
      }
      const c = ev ? String(ev.calc).toUpperCase() : '1';
      if (c === 'I') return null;
      if (TRUE_LIKE.has(c) || c === 'F') return (c !== 'F') !== neg;
      if (ev && ev.ccfExp && !neg && !dev) return have.has(n) || ev.ccfExp.some(cs => cs.every(l => have.has(l)));
      return have.has(neg ? '/' + n : n);
    };
    const gat = (n, negate, stack) => {
      const key = n + (negate ? '/1' : '/0'); if (memo.has(key)) return memo.get(key);
      if (stack.has(n)) throw new Error(`Circular logic at gate ${n}.`);
      const g = this.gates[n]; if (g.type === 'TRAN') { memo.set(key, false); return false; }
      stack.add(n);
      let type = String(g.type).toUpperCase(), childNeg = negate;
      if (type === 'NOR') { type = negate ? 'OR' : 'AND'; childNeg = !negate; }
      else if (type === 'NAND') { type = negate ? 'AND' : 'OR'; childNeg = !negate; }
      else if ((type === 'OR' || type === 'TBL') && negate) type = 'AND';
      else if (type === 'AND' && negate) type = 'OR';
      const kids = []; for (const c of g.inputs || []) { const r = inp(c, childNeg, stack); if (r !== null) kids.push(r); }
      let res;
      if (!kids.length) res = false;
      else if (type === 'AND') res = kids.every(Boolean);
      else if (type === 'NM' || type === 'VOTE' || /^\d+\/\d+$/.test(type)) { let k = +g.k || +(type.split('/')[0]) || 1; if (negate) k = kids.length - k + 1; res = kids.filter(Boolean).length >= k; }
      else res = kids.some(Boolean);
      stack.delete(n); memo.set(key, res); return res;
    };
    const r = inp(top, false, new Set()); return r === null ? false : r;
  }
  // Basic event names an input can reach (gates followed), for the bounds below.
  support(name) {
    this.sup = this.sup || new Map();
    let n = base(name); const dev = n[0] === DEV; if (dev) n = n.slice(1);
    if (dev || !this.gates[n]) { const e = this.events[n]; return e && e.ccfExp ? new Set([n, ...e.ccfExp.flat()]) : new Set([n]); }
    if (this.sup.has(n)) return this.sup.get(n);
    const out = new Set(); this.sup.set(n, out);
    for (const c of this.gates[n].inputs || []) for (const x of this.support(c)) out.add(x);
    return out;
  }
  // AND of a sequence's inputs at a deep truncation T without solving each fault tree alone at T. A final cut set
  // c = r ∪ k (r from the inputs done so far, k from the next one) has P(c) = P(r)·P(k \ r) ≥ T, so the next input
  // needs only the cut sets k with P(k), r's events counted as 1, at least T / P(r): it is solved once per group of
  // r with the same such events and the same power of ten of T / P(r). Basic events go first; the first fault tree is
  // truncated at T over a bound on the rest (each other tree's largest cut set with the first tree's events set
  // TRUE, multiplied over trees sharing no events). Each product is still truncated at T, so the cut sets are the
  // ones the plain AND gives.
  // evOf: input → { events, cache } for inputs solved with their own events (a fault tree's flag set); plain: no
  // bounds (each input solved at T, as solveAnd).
  solveAndBounded(project, inputs, drop, evOf, plain) {
    evOf = evOf || new Map();
    const T = this.trunc; const prune = cs => { if (!drop) return cs; const k = cs.filter(c => !drop(c)); this.stats.pruned = (this.stats.pruned || 0) + cs.length - k.length; return k; };
    inputs = inputs.filter(i => { let n = base(i); if (n[0] === DEV) n = n.slice(1); const ev = this.events[n]; return !(ev && String(ev.calc).toUpperCase() === 'I' && (ev.gate || !this.gates[n] || i.includes(DEV))); });
    const isGate = i => { let n = base(i); if (n[0] === DEV) return false; const ev = this.events[n]; return !!this.gates[n] && !(ev && ev.gate && HOUSE.has(ev.calc)); };
    const gates = inputs.filter(isGate);
    if (!gates.length || (!evOf.size && (!T || inputs.length < 2 || plain))) return prune(this.solveAnd(inputs));   // (0.3.12: no fault tree among the inputs, as GPWR's FRI-AB-LOOP 2-01)
    let res = prune(this.solveAnd(inputs.filter(i => !isGate(i)))); if (!res.length) return [];
    // gate results at one truncation are shared between the solvers here and, through opts.cache (one Map per run
    // of sequences with the same events), between sequences
    const pow10 = x => Math.min(1, Math.pow(10, Math.floor(Math.log10(x) + 1e-9)));
    const own = this.opts.cache || new Map(), sharedAt = (tr, g) => { const cache = (evOf.get(g) || {}).cache || (evOf.get(g) ? (evOf.get(g).cache = new Map()) : own); if (!cache.has(tr)) cache.set(tr, new Map()); return cache.get(tr); };
    const sub = (tr, g, extra) => { tr = pow10(tr); const sv = new Solver(project, (evOf.get(g) || {}).events || this.events, Object.assign({}, this.opts, { truncation: tr, ctx: this.ctx, gates: this.gates, free: null, trueSet: null, cache: null, shared: sharedAt(tr, g) }, extra)); sv.sup = this.sup; return sv; };
    const done = sv => { this.warnings.push(...sv.warnings); this.stats.truncated += sv.stats.truncated; this.stats.sized += sv.stats.sized; };
    if (!T || plain) {   // no truncation, or no bounds asked for: each input at T, its own events where it has them
      for (const g of gates) { const sv = sub(T || 1e-300, g, { truncation: T, shared: null }); const K = sv.solveTop(g); done(sv); res = prune(this.and(res, K)); if (!res.length) return []; }
      return res;
    }
    gates.sort((x, y) => this.support(x).size - this.support(y).size);
    // first fault tree
    const S1 = this.support(gates[0]);
    const maxTrue = g => { for (let tr = 0.1; tr >= T * 0.999; tr /= 100) { const sv = sub(tr, g, { trueSet: S1, shared: null }); const r = sv.solveTop(g); if (r.length) return Math.max(...r.map(c => sv.bound(c))); } return 0; };
    const parts = [{ b: Math.max(...res.map(r => r.reduce((p, l) => p * (S1.has(base(l)) ? 1 : this.p(l)), 1))), sup: new Set(res.flat().map(base).filter(e => !S1.has(e))) }];
    for (const g of gates.slice(1)) { const b = maxTrue(g); if (b === 0) return []; parts.push({ b, sup: new Set([...this.support(g)].filter(e => !S1.has(e))) }); }
    parts.sort((x, y) => x.b - y.b);
    let M = 1; const used = new Set();
    for (const x of parts) { let ok = true; for (const e of x.sup) if (used.has(e)) { ok = false; break; } if (!ok) continue; M *= x.b; x.sup.forEach(e => used.add(e)); }
    { const sv = sub(T / M, gates[0]); const K = sv.solveTop(gates[0]); done(sv); res = prune(this.and(res, K)); }
    // the others, conditioned on the cut sets so far
    for (const g of gates.slice(1)) {
      if (!res.length) return [];
      const Sg = this.support(g), groups = new Map();
      for (const r of res) {
        const tau = pow10(T / this.bound(r));
        const free = [...new Set(r.map(base).filter(e => Sg.has(e)))].sort(), key = tau + '|' + free.join(SEP);
        if (!groups.has(key)) groups.set(key, { tau, free: new Set(free), rs: [] }); groups.get(key).rs.push(r);
      }
      const out = [];
      const tg = Date.now();
      for (const G of groups.values()) { const sv = sub(G.tau, g, { free: G.free }); const K = sv.solveTop(g); done(sv); if (K.length) out.push(...this.and(G.rs, K)); }
      res = prune(minimize(out));
    }
    return res;
  }
  solveAnd(inputs) {
    let res = [[]];
    for (const i of inputs) { const r = this.input(i, false, new Set()); if (r === 'IGNORE') continue; res = this.and(res, r); if (!res.length) break; }
    return res;
  }
}

// ── Quantification ─────────────────────────────────────────────────────────
// Cut sets are grouped by the initiating event frequencies they hold (frequencies can exceed 1); each group is
// quantified as a probability and multiplied by its frequency. method: 'mcub' (SAPHIRE's min cut upper bound, the
// default), 'rare' (sum of cut sets), 'bdd' (exact union of the cut sets by KUREAS-QUANT's BDD; it falls back to
// KUREAS-QUANT's hybrid, then to MCUB, past its size limits).
function groupsOf(cutSets, look) {
  const groups = new Map(), csValues = []; let rare = 0;
  cutSets.forEach((cs, i) => {
    let p = 1, f = 1, key = ''; const rest = [];
    for (const l of cs) { const v = look(l); if (v.freq) { f *= v.value; key += l + '*'; } else { p *= v.value; rest.push(l); } }
    csValues.push(p * f); rare += p * f;
    if (!groups.has(key)) groups.set(key, { f, sets: [], idx: [] });
    const g = groups.get(key); g.sets.push(rest); g.idx.push(i);
  });
  return { groups: [...groups.values()], csValues, rare };
}
const toQ = sets => sets.map(c => c.map(l => ({ name: base(l), complement: l[0] === '/' })));
function quantify(cutSets, look, method) {
  if (!cutSets.length) return { value: 0, mcub: 0, rare: 0, csValues: [], method: method || 'mcub' };
  const { groups, csValues, rare } = groupsOf(cutSets, look);
  let mcub = 0; for (const g of groups) { let lg = 0; for (const c of g.sets) { let p = 1; for (const l of c) p *= look(l).value; lg += Math.log1p(-Math.min(1, p)); } mcub += g.f * -Math.expm1(lg); }
  let value = mcub, used = 'mcub', note = null;
  if (method === 'rare') { value = rare; used = 'rare'; }
  else if (method === 'bdd' && Q) {
    let v = 0, worst = 'bdd';
    for (const g of groups) {
      const r = Q.quantify(toQ(g.sets), n => { const x = look(n); return x.value; });
      if (r.value === null) { worst = 'mcub'; let lg = 0; for (const c of g.sets) { let p = 1; for (const l of c) p *= look(l).value; lg += Math.log1p(-Math.min(1, p)); } v += g.f * -Math.expm1(lg); continue; }
      if (r.method !== 'bdd' && worst === 'bdd') worst = r.method;
      v += g.f * r.value;
    }
    value = v; used = worst; if (worst !== 'bdd') note = worst === 'hybrid' ? 'Too many cut sets for an exact BDD; KUREAS-QUANT\'s hybrid (BDD of the largest cut sets, MCUB of the rest) was used.' : 'The BDD could not be built; MCUB was used.';
  }
  return { value, mcub, rare, csValues, method: used, note };
}
function probLookup(events, ctx) {
  const cache = new Map();
  return lit => {
    let v = cache.get(lit); if (v) return v;
    const ev = events[base(lit)]; const q = ev && !ev.gate ? eventProb(ev, ctx) : 1; const freq = isFreq(ev) && lit[0] !== '/';
    v = { value: lit[0] === '/' ? 1 - Math.min(1, q) : q, freq }; cache.set(lit, v); return v;
  };
}
// An evaluator re-quantifies the same cut sets for other event values, with the method used for the point value;
// a BDD is compiled once per frequency group. valueOf(name) -> { value, freq }.
function evaluator(cutSets, method) {
  const names = [...new Set(cutSets.flat().map(base))];
  if (method === 'bdd' && Q && cutSets.length <= Q.BDD_LIMITS.maxCutSets) {
    return valueOf => {
      const look = lit => { const v = valueOf(base(lit)); return lit[0] === '/' ? { value: 1 - Math.min(1, v.value), freq: false } : v; };
      const { groups } = groupsOf(cutSets, look);
      let s = 0; for (const g of groups) { try { const c = g._c || (g._c = Q.bddCompile(toQ(g.sets))); s += g.f * Q.bddEval(c, c.names.map(n => Math.min(1, valueOf(n).value))); } catch (e) { s += g.f * quantify(g.sets, look, 'mcub').value; } }
      return s;
    };
  }
  return valueOf => quantify(cutSets, lit => { const v = valueOf(base(lit)); return lit[0] === '/' ? { value: 1 - Math.min(1, v.value), freq: false } : v; }, method === 'rare' ? 'rare' : 'mcub').value;
}

// ── Importance (FV, RIR/RAW, RRR/RRW, Birnbaum) by re-quantifying with the event at 1 and at 0 ──
function importance(cutSets, events, ctx, method) {
  const look = probLookup(events, ctx);
  const ev = evaluator(cutSets, method);
  const base0 = n => look(n);
  const P = ev(base0); if (!(P > 0)) return [];
  const names = new Set(); cutSets.forEach(cs => cs.forEach(l => names.add(base(l))));
  const count = new Map(); cutSets.forEach(cs => cs.forEach(l => count.set(base(l), (count.get(base(l)) || 0) + 1)));
  const rows = [];
  for (const n of names) {
    const v = look(n);
    if (v.freq) { rows.push({ name: n, prob: v.value, fv: null, rir: null, rrr: null, birnbaum: null, count: count.get(n), freq: true }); continue; }
    const at = x => ev(m => m === n ? { value: x, freq: false } : look(m));
    const P1 = at(1), P0 = at(0);
    rows.push({ name: n, prob: v.value, fv: (P - P0) / P, rir: P1 / P, rrr: P0 > 0 ? P / P0 : Infinity, birnbaum: P1 - P0, count: count.get(n) });
  }
  rows.sort((a, b) => (b.fv ?? -1) - (a.fv ?? -1));
  return rows;
}

// ── Random numbers and distributions ───────────────────────────────────────
function rng(seed) { let a = (seed >>> 0) || 0x9E3779B9; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); const u = ((t ^ (t >>> 14)) >>> 0) / 4294967296; return u > 0 ? u : 1e-10; }; }
const normal = r => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
function gamma(r, a) { if (a < 1) return gamma(r, a + 1) * Math.pow(r(), 1 / a); const d = a - 1 / 3, c = 1 / Math.sqrt(9 * d); for (;;) { let x, v; do { x = normal(r); v = 1 + c * x; } while (v <= 0); v = v * v * v; const u = r(); if (u < 1 - 0.0331 * x ** 4) return d * v; if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v; } }
const beta = (r, a, b) => { const x = gamma(r, a), y = gamma(r, b); return x / (x + y); };
// A sampler for the described quantity, or null (point estimate). mean: the quantity's point value.
function sampler(ev, mean) {
  const t = String(ev.udT || '').toUpperCase(), v = +ev.udV, v2 = +ev.udV2;
  if (!t || !(mean > 0)) return null;
  switch (t) {
    case 'L': { if (!(v > 1)) return null; const s = Math.log(v) / 1.6448536269514722, mu = Math.log(mean) - s * s / 2; return r => Math.exp(mu + s * normal(r)); }
    case 'N': return v > 0 ? r => Math.max(0, mean + v * normal(r)) : null;
    case 'G': return v > 0 ? r => gamma(r, v) * mean / v : null;
    case 'C': return v > 0 ? r => gamma(r, v / 2) * mean / (v / 2) : null;   // chi-squared, scaled to the mean
    case 'B': { if (!(v > 0) || !(mean < 1)) return null; const b = v, a = b * mean / (1 - mean); return r => beta(r, a, b); }
    case 'O': { if (describesLambda(ev) || isFreq(ev)) return r => gamma(r, 0.5) * mean / 0.5; if (mean >= 1) return null; const b = 0.5 * (1 - mean) / mean; return r => beta(r, 0.5, b); }
    case 'E': return r => -Math.log(r()) * mean;
    case 'U': { const hi = v, lo = 2 * mean - hi; if (!(hi > lo) || lo < 0) return null; return r => lo + (hi - lo) * r(); }
    case 'T': { const c = v, hi = v2, lo = 3 * mean - c - hi; if (!(lo >= 0 && lo <= c && c <= hi && hi > lo)) return null; const fc = (c - lo) / (hi - lo); return r => { const u = r(); return u < fc ? lo + Math.sqrt(u * (hi - lo) * (c - lo)) : hi - Math.sqrt((1 - u) * (hi - lo) * (hi - c)); }; }
    default: return null;
  }
}
// Dirichlet uncertainty of alpha factors (0.3.11): an alpha-factor CCF event with ccf.dirichlet = [a1…am] (one parameter
// per factor) has its factors sampled jointly, α = (g1…gm)/Σg with gk ~ Gamma(ak, 1), so they always sum to 1; each
// factor's mean is ak/Σa. Groups that share a factor set are sampled once per trial. Returns [{ factors, a }].
function dirichletGroups(events, names) {
  const out = new Map();
  for (const n of names) {
    const c = events[n] && CCF_TYPES.has(String(events[n].calc)) && events[n].ccf;
    if (!c || String(c.model || 'ALPHA').toUpperCase() !== 'ALPHA' || !Array.isArray(c.dirichlet)) continue;
    const f = (c.factors || []).filter(Boolean), a = c.dirichlet.map(Number);
    if (f.length < 2 || a.length !== f.length || !a.every(x => x > 0)) continue;
    const key = f.join(SEP); if (!out.has(key)) out.set(key, { factors: f, a });
  }
  return [...out.values()];
}
const dirichletDraw = (r, a) => { const g = a.map(x => gamma(r, x)), t = g.reduce((x, y) => x + y, 0); return g.map(x => x / t); };
// The parameters for a Dirichlet with the factors' current values as its means and concentration A (= Σ ak)
const dirichletFromMeans = (means, A) => { const t = means.reduce((x, y) => x + y, 0); return t > 0 ? means.map(m => A * m / t) : null; };
// Inputs of compound, CCF and fault tree events, followed recursively.
function inputsOf(ev) { if (!ev) return []; if (ev.ccfTerm) return ev.ccfTerm.members.concat(ev.ccfTerm.factors); if (ev.calc === 'C' && ev.compound) return (ev.compound.params || []).filter(Boolean); if (CCF_TYPES.has(ev.calc) && ev.ccf) return (ev.ccf.members || []).concat(ev.ccf.factors || []); if (ev.calc === 'O' && ev.conv) return (ev.conv.events || []).filter(Boolean); return []; }
// Monte Carlo over cut sets. Events with the same correlation class (UdC) share one sample per trial (SAPHIRE);
// compound and CCF events are recomputed from their sampled inputs in each trial.
function uncertainty(cutSets, events, ctx, opts) {
  opts = opts || {};
  const N = Math.max(10, Math.min(1e6, opts.samples | 0 || 10000)), r = rng(opts.seed || 1234);
  const want = new Set(cutSets.flat().map(base)), stack = [...want];
  while (stack.length) { const n = stack.pop(); for (const i of inputsOf(events[n])) if (!want.has(i)) { want.add(i); stack.push(i); } }
  const names = [...want];
  const derived = names.filter(n => events[n] && isDerivedEv(events[n]));
  const plan = names.filter(n => !derived.includes(n)).map(n => {
    const ev = events[n]; if (!ev || ev.gate) return { n, fixed: 1 };
    const isLam = describesLambda(ev); const point = eventProb(ev, ctx); const mean = isLam ? +ev.lambda : point;
    if ((ev.calc === 'G' || ev.calc === 'H') && String(ev.udT).toUpperCase() === 'S') {   // seismic: the median capacity is uncertain (βU)
      const sp = seismicParts(ev, ctx); if (sp.error || !(sp.betaU > 0)) return { n, fixed: point };
      return { n, smp: r => sp.a * Math.exp(sp.betaU * normal(r)), toP: a => normCdf(Math.log(sp.g / a) / sp.betaR), cls: ev.udC ? 'C:' + ev.udC : null, freq: false };
    }
    const smp = HOUSE.has(String(ev.calc)) || TRUE_LIKE.has(String(ev.calc)) ? null : sampler(ev, mean);
    if (!smp) return { n, fixed: point, freq: isFreq(ev) };
    const cls = ev.udC ? 'C:' + ev.udC : null;
    const toP = isLam ? x => eventProb(Object.assign({}, ev, { lambda: x }), ctx) : x => (isFreq(ev) || ev.calc === 'V' ? x : Math.min(1, x));
    return { n, smp, toP, cls, freq: isFreq(ev) };
  });
  const evalr = evaluator(cutSets, opts.method), dirs = dirichletGroups(events, names);
  const out = new Float64Array(N), cur = new Map();
  for (let t = 0; t < N; t++) {
    const shared = new Map();
    for (const p of plan) {
      if (p.smp === undefined) { cur.set(p.n, { value: p.fixed, freq: !!p.freq }); continue; }
      let x; if (p.cls && shared.has(p.cls)) x = shared.get(p.cls); else { x = p.smp(r); if (p.cls) shared.set(p.cls, x); }
      cur.set(p.n, { value: p.toP(x), freq: !!p.freq });
    }
    for (const d of dirs) dirichletDraw(r, d.a).forEach((x, k) => cur.set(d.factors[k], { value: x, freq: false }));
    if (derived.length) { const c2 = Object.assign({}, ctx, { val: n => { const v = cur.get(n); return v ? v.value : (events[n] ? eventProb(events[n], c2) : null); } }); for (let pass = 0; pass < 2; pass++) for (const n of derived) cur.set(n, { value: eventProb(events[n], c2), freq: isFreq(events[n]) }); }
    out[t] = evalr(n => cur.get(n) || { value: 1, freq: false });
  }
  const s = Float64Array.from(out).sort(); const pct = q => s[Math.min(N - 1, Math.max(0, Math.round(q * (N - 1))))];
  let m = 0; for (const x of out) m += x; m /= N; let v = 0; for (const x of out) v += (x - m) ** 2;
  return { n: N, mean: m, sd: Math.sqrt(v / (N - 1)), p05: pct(0.05), p50: pct(0.5), p95: pct(0.95), samples: out };
}

// ── Event trees ────────────────────────────────────────────────────────────
// Event tree: { name, desc, ie, tops: [{name, desc}], root: node, transfer: bool, flagSet, text, link, post, part }
// node: { k: topIndex, up: node, down: node, subUp, subDown: fault tree substituted on that branch } (up = success)
//     | { leaf: true, es, xfer, name, comment, flagSet }
function sequencesOf(et) {
  const n = et.tops.length, out = [];
  const walk = (node, dec, subs) => {
    if (!node) return;
    if (node.leaf) { out.push({ decisions: dec.slice(), subs: Object.assign({}, subs), leaf: node }); return; }
    const k = node.k;
    const su = Object.assign({}, subs), sd = Object.assign({}, subs);
    if (node.subUp) su[k] = node.subUp; if (node.subDown) sd[k] = node.subDown;
    dec[k] = 1; walk(node.up, dec, su);
    dec[k] = -1; walk(node.down, dec, sd);
    dec[k] = 0;
  };
  walk(et.root, new Array(n).fill(0), {});
  return out;
}
// Build the branch structure from SAPHIRE's sequence rows (decisions per top: 1 success, -1 failure, 0 not asked).
function treeFromSequences(rows, nTop) {
  const build = (list, k) => {
    if (!list.length) return { leaf: true, es: '' };
    let j = k;
    while (j < nTop && list.every(r => r.decisions[j] === 0)) j++;
    if (j >= nTop || list.length === 1 && list[0].decisions.slice(j).every(d => d === 0)) return Object.assign({ leaf: true }, list[0].leafData || {});
    const up = list.filter(r => r.decisions[j] === 1), down = list.filter(r => r.decisions[j] !== 1);
    const node = { k: j, up: build(up, j + 1), down: build(down, j + 1) };
    const su = up.find(r => r.subs && r.subs[j]), sd = down.find(r => r.subs && r.subs[j]);
    if (su) node.subUp = su.subs[j]; if (sd) node.subDown = sd.subs[j];
    return node;
  };
  return build(rows, 0);
}
// Move a top one column (0.3.20): tops k and k + 1 change places, every sequence keeping its logic. Where the new
// column k is asked on some paths of a group and not on others (old top k + 1 asked only after some branches of old top
// k), a sequence that did not ask it is split into its success and failure branches, which keep that sequence's end
// state and data: the logic is unchanged (/A + A = 1). Returns { root, tops, split } (the number of sequences split).
function swapTops(et, k) {
  const n = et.tops.length; if (k < 0 || k + 1 >= n) throw new Error('No top to swap with.');
  const rows = sequencesOf(et).map(r => { const d = r.decisions.slice(); [d[k], d[k + 1]] = [d[k + 1], d[k]]; const su = Object.assign({}, r.subs); const a = su[k], b = su[k + 1]; delete su[k]; delete su[k + 1]; if (a !== undefined) su[k + 1] = a; if (b !== undefined) su[k] = b;
    const leaf = Object.assign({}, r.leaf); delete leaf.leaf; return { decisions: d, subs: su, leafData: leaf }; });
  let split = 0;
  const build = list => {
    const go = (list, j0) => {
      if (!list.length) return { leaf: true, es: '' };
      let j = j0; while (j < n && list.every(r => r.decisions[j] === 0)) j++;
      if (j >= n) { if (list.length > 1) split += 0; return Object.assign({ leaf: true }, JSON.parse(JSON.stringify(list[0].leafData))); }
      const zero = list.filter(r => r.decisions[j] === 0);
      if (zero.length) split += zero.length;
      const dup = (r, v) => { const d = r.decisions.slice(); d[j] = v; return Object.assign({}, r, { decisions: d }); };
      const up = list.filter(r => r.decisions[j] === 1).concat(zero.map(r => dup(r, 1))), down = list.filter(r => r.decisions[j] === -1).concat(zero.map(r => dup(r, -1)));
      const node = { k: j, up: go(up, j + 1), down: go(down, j + 1) };
      const su = up.find(r => r.subs && r.subs[j]), sd = down.find(r => r.subs && r.subs[j]);
      if (su) node.subUp = su.subs[j]; if (sd) node.subDown = sd.subs[j];
      return node;
    };
    return go(list, 0);
  };
  const root = build(rows), tops = et.tops.slice(); [tops[k], tops[k + 1]] = [tops[k + 1], tops[k]];
  return { root, tops, split };
}
// Compiled rules, cached by their text.
const ruleCache = new Map();
function compiled(text) { if (!text || !String(text).trim() || !RULES) return null; let c = ruleCache.get(text); if (!c) { c = RULES.compile(text); ruleCache.set(text, c); if (ruleCache.size > 500) ruleCache.clear(); } return c; }
// Sequence logic of an event tree, transfers followed. Names are SAPHIRE's: the index padded to the width of that
// tree's sequence count, transfers adding -k (e.g. 02-2-3); label is the ETL sequence-name column.
// (names like 3 or 3-2), linkage rules applied (event tree rules
// first, then the project's .FAL rules; the first substitution for a branch wins; a graphical substitution is kept).
// seqs: [{ tree, name, path, logic: [ie, FT, /FT...], tops: [{ top, ft, d }], es, flags, flagSets, warnings, lerf }]
// A linkage rule's end state does not apply to a sequence whose own end state is OK or starts with @ (0.3.22: SAPHIRE
// leaves GPWR HWD-96MPH 1-01 out although its rule sets ENDSTATE(CD-HWD) for the whole tree).
function linkEventTree(project, etName, opts) {
  const out = [], P = project; opts = opts || {};
  const projectLink = compiled(P.rules && P.rules.link);
  const go = (name, prefix, tops, path, depth, ie, seqFlagSets) => {
    const et = P.eventTrees[name]; if (!et) return;
    if (depth > 20) throw new Error('Event tree transfers nested more than 20 deep (loop?) at ' + name);
    const seqs = sequencesOf(et);
    const trees = path.concat(name);
    const ieHere = ie || et.ie || '';
    const rulesFor = () => trees.map(t => compiled((P.eventTrees[t] || {}).link)).filter(Boolean).reverse().concat(projectLink ? [projectLink] : []);
    seqs.forEach((s, i) => {
      const idx = String(i + 1).padStart(String(seqs.length).length, '0'), sname = prefix ? prefix + '-' + idx : idx;
      const tp = tops.slice();
      et.tops.forEach((t, k) => { const d = s.decisions[k]; if (!d) return; tp.push({ top: t.name, ft: s.subs[k] || null, d }); });
      const fs = seqFlagSets.concat(et.flagSet ? [et.flagSet] : [], s.leaf.flagSet ? [s.leaf.flagSet] : []);
      const ctxFor = () => ({ failed: new Set(tp.filter(x => x.d < 0).map(x => x.top)), success: new Set(tp.filter(x => x.d > 0).map(x => x.top)), ie: ieHere, trees: new Set(trees) });
      const rules = rulesFor();
      if (s.leaf.xfer) {
        let to = s.leaf.es;
        if (rules.length) { const L = RULES.linkSequence(rules, ctxFor()); const tr = L.transfers[to] || L.transfers[name]; if (tr && (L.transfers[to] || tr.seq)) to = tr.to; }
        go(to, sname, tp, trees, depth + 1, ieHere, fs);
        return;
      }
      let L = null; if (rules.length) L = RULES.linkSequence(rules, ctxFor());
      if (L && L.skip) return;
      const topsOut = tp.map(x => { let ft = x.ft || x.top; if (!x.ft && L) { const k = (x.d > 0 ? '/' : '') + x.top; if (L.subs[k]) ft = L.subs[k]; } return { top: x.top, ft, d: x.d }; });
      const logic = (ieHere ? [ieHere] : []).concat(topsOut.map(x => x.d > 0 ? '/' + x.ft : x.ft));
      out.push({ tree: etName, name: sname, label: s.leaf.name || '', path: sname, logic, tops: topsOut, es: (L && L.endState && !ignoredEnd(s.leaf.es) ? L.endState : s.leaf.es) || '', flagSets: fs.concat(L ? L.flagSets : []),
        flags: L ? L.flags : {}, comment: s.leaf.comment || '', lerf: L ? L.lerf : null, warnings: L ? L.warnings : [], ie: ieHere, trees });
    });
  };
  go(etName, '', [], [], 0, '', []);
  return out;
}

// ── Solving ────────────────────────────────────────────────────────────────
// opts: { truncation, maxSize, case: 'base'|'current', successMode: 'delete-term'|'ignore', method, modelType, extra }
function makeCtx(project, events, opts) {
  const ctx = { mission: project.mission, hazardG: hazardG(project), events, raspFlags: !!project.raspFlagCcf };
  const ftCache = new Map(), esCache = new Map();
  ctx.ftValue = name => {
    if (ftCache.has(name)) return ftCache.get(name);
    if (!project.faultTrees[name]) return null;
    ftCache.set(name, 0);   // a fault tree whose S event feeds itself counts 0 inside its own solve
    const s = new Solver(project, events, { truncation: opts.truncation, maxSize: opts.maxSize, ctx, deadline: opts.deadline });
    const v = quantify(s.solveTop(name), probLookup(events, ctx), opts.method).value;
    ftCache.set(name, v); return v;
  };
  ctx.esValue = name => {
    if (esCache.has(name)) return esCache.get(name);
    if (opts.noEs) return null;
    esCache.set(name, 0);
    let v = null; try { v = solveEndState(project, name, Object.assign({}, opts, { noEs: true })).quant.value; } catch (e) { v = null; }
    esCache.set(name, v); return v;
  };
  return ctx;
}
// SAPHIRE convolution events (type O read from .BEC: members, k, recovery event) for AddConvolEvent
const convols = events => Object.values(events).filter(e => e && e.sapConv && (e.sapConv.events || []).length && e.sapConv.recovery).map(e => ({ name: e.name, events: e.sapConv.events, k: +e.sapConv.k || 1, recovery: e.sapConv.recovery }));
const ruleCtxFT = (events, tree) => ({ convols: convols(events), isInit: n => isFreq(events[n]), systems: new Set([tree]) });
function solveFaultTree(project, name, opts) {
  opts = opts || {}; const t0 = Date.now();
  const ft = project.faultTrees[name] || Object.values(project.faultTrees).find(t => t.gates && t.gates[name]) || {};
  const events = caseEvents(project, opts.case || 'base', opts.flagSet || ft.flagSet, opts);
  const ctx = makeCtx(project, events, opts);
  const s = new Solver(project, events, Object.assign({}, opts, { ctx }));
  let cs = s.solveTop(name);
  const warnings = s.warnings.slice(); let post = null;
  const rules = [compiled(ft.post), compiled(project.rules && project.rules.ftPost)].filter(Boolean);
  let tmap = null;
  if (rules.length && !opts.noRules) { const labels = [ft.post && `Fault tree ${ft.name} post-processing (.FTY)`, project.rules && project.rules.ftPost && 'Project fault tree post-processing (.FAS)'].filter(Boolean); const r = RULES.postProcess(cs, rules, ruleCtxFT(events, ft.name || name), labels); cs = r.cutSets; warnings.push(...r.warnings); post = r.log; tmap = traceMap(r); cs = retruncate(cs, events, ctx, opts); }
  cs = sortCutSets(cs, events, ctx);
  const q = quantify(cs, probLookup(events, ctx), opts.method);
  if (q.note) warnings.push(q.note);
  return { kind: 'ft', name, cutSets: cs, quant: q, warnings, stats: Object.assign({ post }, s.stats), ms: Date.now() - t0, events, ctx, case: opts.case || 'base', method: opts.method || 'mcub',
    ruleTrace: tmap ? cs.map(c => tmap.get(c.join(SEP)) || []) : null, opts: Object.assign({}, opts, { flagSets: [opts.flagSet || ft.flagSet].filter(Boolean) }) };
}
const traceMap = r => { const m = new Map(); r.cutSets.forEach((c, i) => m.set(c.join(SEP), r.traces[i])); return m; };
// Cut sets that post-processing took below the truncation are dropped (as SAPHIRE: GPWR's AddConvolEvent).
function retruncate(cs, events, ctx, opts) {
  const T = +opts.truncation > 0 ? +opts.truncation : 0; if (!T) return cs;
  const look = probLookup(events, ctx);
  return cs.filter(c => c.reduce((p, l) => { const v = look(l); return p * (v.freq ? Math.min(1, v.value) : v.value); }, 1) >= T);
}
function sortCutSets(cs, events, ctx) {
  const look = probLookup(events, ctx);
  return cs.map(c => ({ c, p: c.reduce((a, l) => a * look(l).value, 1) })).sort((a, b) => b.p - a.p || a.c.length - b.c.length).map(o => o.c);
}
// Sequence: SAPHIRE's steps — failed tops (and the IE) ANDed with each top's process flag deciding system logic or
// developed event; success branches by delete term (default), complement of the logic (I), or 1 − the developed
// event (W, Y); flag sets (tree, sequence, linkage rules); post-processing rules (sequence .SQY, event tree .ETY,
// project .FAY); then partition rules (.SQP, .ETP, .FAP) give each cut set its end state.
function solveSequence(project, seq, opts) {
  opts = opts || {}; const t0 = Date.now();
  if (typeof opts.seqTrunc === 'function') opts = Object.assign({}, opts, { truncation: opts.seqTrunc(seq) });   // per event tree truncation (0.3.14)
  else if (opts.seqTruncBy && opts.seqTruncBy[seq.tree] !== undefined) opts = Object.assign({}, opts, { truncation: +opts.seqTruncBy[seq.tree] });   // the same as a plain map (0.3.19: sent to the worker)
  const events = caseEvents(project, opts.case || 'base', null, Object.assign({}, opts, { flagSets: seq.flagSets || [], flags: seq.flags || {} }));
  const ctx = makeCtx(project, events, opts);
  const gm = gateMap(project);
  const warnings = (seq.warnings || []).slice();
  const inputs = [], deleteTerm = [];
  // an initiating event of type S (its fault tree's value) stays one event, as in SAPHIRE (GPWR's IEFT-ISL-* events)
  if (seq.ie) inputs.push(events[seq.ie] && String(events[seq.ie].calc).toUpperCase() === 'S' && gm[seq.ie] ? DEV + seq.ie : seq.ie);
  const tops = seq.tops || seq.logic.filter(l => l !== seq.ie).map(l => ({ top: base(l), ft: base(l), d: l[0] === '/' ? 1 : -1 }));
  for (const t of tops) {
    const ft = t.ft, pf = String((events[ft] && events[ft].pf) || '').toUpperCase().trim();
    const hasLogic = !!gm[ft];
    if (t.d < 0) {
      if ((pf === 'X' || pf === 'Y') || !hasLogic) { if (!events[ft]) warnings.push(`Top ${ft} has neither fault tree logic nor a developed event; treated as probability 1.`); inputs.push(DEV + ft); }
      else inputs.push(ft);
    } else {
      if (opts.successMode === 'ignore') continue;
      if (pf === 'I' && hasLogic) inputs.push('/' + ft);
      else if (pf === 'W' || pf === 'Y' || !hasLogic) { if (events[ft]) inputs.push('/' + DEV + ft); }
      else deleteTerm.push(ft);
    }
  }
  // opts.seqCache (a Map kept across a run of sequences) shares fault tree results between sequences with the same
  // case, flag sets and flags
  const cacheFor = ff => { if (!opts.seqCache) return null; const sig = JSON.stringify([opts.case || 'base', opts.modelType || '', opts.extra || [], ff || '', seq.flagSets || [], seq.flags || {}, +opts.truncation || 0]); let c = opts.seqCache.get(sig); if (!c) opts.seqCache.set(sig, c = new Map()); return c; };
  const s = new Solver(project, events, Object.assign({}, opts, { ctx, cache: cacheFor('') }));
  // A top whose fault tree has a flag set (SAPHIRE's Default Flag Set) is solved with it, under the sequence's own
  // flag sets and flags (as SAPHIRE: GPWR's -L- trees set HE-LOOP-A and HE-LOOP-B TRUE through FTF-LOOP).
  const evOf = new Map(), byFlag = new Map();
  for (const t of tops) {
    const ff = (project.faultTrees[t.ft] || {}).flagSet; if (!ff || !gm[t.ft] || !(project.changeSets || {})[ff]) continue;
    if (!byFlag.has(ff)) { const ev = caseEvents(project, opts.case || 'base', ff, Object.assign({}, opts, { flagSets: seq.flagSets || [], flags: seq.flags || {} })); byFlag.set(ff, { events: ev, cache: cacheFor(ff), solver: new Solver(project, ev, Object.assign({}, opts, { ctx, gates: s.gates })) }); }
    evOf.set(t.ft, byFlag.get(ff)); evOf.set('/' + t.ft, byFlag.get(ff));
  }
  const holder = g => (evOf.get(g) || { solver: s }).solver;
  // a partial cut set already holding a cut set of a success branch's tree is deleted whatever is added to it
  const dropped = deleteTerm.length ? c => { const cc = new Set(c); return deleteTerm.some(g => holder(g).holds(g, cc)); } : null;
  let cs = s.solveAndBounded(project, inputs, dropped, evOf, !!opts.unbounded);
  let deleted = 0;
  if (deleteTerm.length && cs.length) {
    const before = cs.length;
    cs = cs.filter(c => !dropped(c));
    deleted = before - cs.length;
  }
  warnings.push(...s.warnings);
  const et = project.eventTrees[seq.tree] || {};
  const key = seq.tree + '|' + seq.name, sr = (project.seqRules || {})[key] || {};
  const rctx = { convols: convols(events), isInit: n => isFreq(events[n]), systems: new Set(tops.filter(t => t.d < 0).map(t => t.ft).concat(tops.filter(t => t.d < 0).map(t => t.top))) };
  // 0.3.44: cut sets holding an out-of-service event (solved at 1.0, asTrue) that the rules delete are counted
  const oosNames = opts.extra && opts.extra.length ? Object.keys(events).filter(n => events[n].asTrue) : []; if (oosNames.length) rctx.watch = new Set(oosNames);
  let post = null, tmap = null, oosDeleted = null;
  if (!opts.noRules) {
    const srcs = [[sr.post, `Sequence ${seq.tree} ${seq.name} post-processing (.SQY)`], [et.post, `Event tree ${seq.tree} post-processing (.ETY)`], [project.rules && project.rules.etPost, 'Project sequence post-processing (.FAY)']].filter(x => compiled(x[0]));
    if (srcs.length) { const r = RULES.postProcess(cs, srcs.map(x => compiled(x[0])), rctx, srcs.map(x => x[1])); cs = r.cutSets; warnings.push(...r.warnings); post = r.log; tmap = traceMap(r); cs = retruncate(cs, events, ctx, opts);
      if (r.watched.length) { const lk = probLookup(events, ctx); oosDeleted = { count: r.watched.length, value: r.watched.reduce((a, c) => a + c.reduce((p, l) => p * lk(l).value, 1), 0) }; } }
  }
  cs = sortCutSets(cs, events, ctx);
  const look = probLookup(events, ctx);
  const q = quantify(cs, look, opts.method);
  if (q.note) warnings.push(q.note);
  let partition = null, partTrace = null;
  if (!opts.noRules) {
    const psrc = [[sr.part, `Sequence ${seq.tree} ${seq.name} partition (.SQP)`], [et.part, `Event tree ${seq.tree} partition (.ETP)`], [project.rules && project.rules.part, 'Project partition (.FAP)']].filter(x => compiled(x[0]));
    if (psrc.length) { const p = RULES.partition(cs, psrc.map(x => compiled(x[0])), rctx, psrc.map(x => x[1])); warnings.push(...p.warnings); partition = p.names.map(n => n || seq.es); partTrace = p.traces; }
  }
  return { kind: 'seq', name: seq.tree + ' ' + seq.name, seq, cutSets: cs, quant: q, partition, partTrace, warnings: [...new Set(warnings)], stats: Object.assign({ post }, s.stats, { deleted: deleted + (s.stats.pruned || 0) }), ms: Date.now() - t0, events, ctx, case: opts.case || 'base', method: opts.method || 'mcub',
    ruleTrace: tmap ? cs.map(c => tmap.get(c.join(SEP)) || []) : null, deleteTerm, oosDeleted, opts: Object.assign({}, opts, { flagSets: seq.flagSets || [], flags: seq.flags || {} }) };
}
// Results from stored cut sets (.FTC, .SQC, .ESC read with the project; 0.3.32): each list is quantified with the event data
// as it is now (the case, flag sets and method in opts), not solved again. Sequences get their partition rules. An end
// state is gathered from its loaded sequences when there are any (as Analysis does), otherwise from its own stored list.
// Every result carries loaded: true. -> { ft: {}, seq: {}, es: {} }
function resultsFromStored(project, stored, opts) {
  opts = Object.assign({}, opts || {}); delete opts.seqTruncBy; delete opts.ftTruncBy;
  const out = { ft: {}, seq: {}, es: {} }, method = opts.method || 'mcub', cs0 = list => list.map(c => c.slice());
  const mk = (kind, name, list, events, ctx, extra) => { const cs = sortCutSets(cs0(list), events, ctx); const q = quantify(cs, probLookup(events, ctx), method);
    return Object.assign({ kind, name, cutSets: cs, quant: q, warnings: q.note ? [q.note] : [], events, ctx, case: opts.case || 'base', method, loaded: true, opts: Object.assign({}, opts) }, extra || {}); };
  const gm = gateMap(project); let seqs = null;
  (stored || []).forEach(s => {
    try {
      if (s.kind === 'ft') { const ft = project.faultTrees[s.name] || (gm[s.name] && project.faultTrees[gm[s.name].tree]); if (!ft) return;
        const events = caseEvents(project, opts.case || 'base', opts.flagSet || ft.flagSet, opts); out.ft[s.name] = mk('ft', s.name, s.cutSets, events, makeCtx(project, events, opts)); }
      else if (s.kind === 'seq') {
        if (!seqs) { seqs = new Map(); Object.values(project.eventTrees).forEach(et => { if (et.transfer) return; try { linkEventTree(project, et.name).forEach(q => seqs.set(q.tree + '|' + q.name, q)); } catch (e) { /* reported elsewhere */ } }); }
        const q = seqs.get(s.tree + '|' + s.seq); if (!q) return;
        const sop = Object.assign({}, opts, { flagSets: q.flagSets || [], flags: q.flags || {} }), events = caseEvents(project, opts.case || 'base', null, sop), ctx = makeCtx(project, events, sop);
        const r = mk('seq', q.tree + ' ' + q.name, s.cutSets, events, ctx, { seq: q, partition: null, opts: sop });
        const et = project.eventTrees[q.tree] || {}, sr = (project.seqRules || {})[q.tree + '|' + q.name] || {};
        const psrc = [sr.part, et.part, project.rules && project.rules.part].filter(x => x && String(x).trim());
        if (psrc.length && r.cutSets.length) { const tops = q.tops || q.logic.filter(l => l !== q.ie).map(l => ({ top: base(l), ft: base(l), d: l[0] === '/' ? 1 : -1 })); const p = RULES.partition(r.cutSets, psrc.map(x => compiled(x)), { convols: convols(events), isInit: n => isFreq(events[n]), systems: new Set(tops.filter(t => t.d < 0).map(t => t.ft).concat(tops.filter(t => t.d < 0).map(t => t.top))) }, psrc.map(() => '')); r.partition = p.names.map(n => n || q.es); }
        out.seq[q.tree + '|' + q.name] = r;
      }
    } catch (e) { /* a list that no longer fits the model is left out */ }
  });
  const loadedSeqs = Object.values(out.seq);
  (stored || []).filter(s => s.kind === 'es' && project.endStates[s.name]).forEach(s => {
    try {
      const from = loadedSeqs.filter(r => r.partition ? r.partition.includes(s.name) : r.seq.es === s.name);
      if (from.length) out.es[s.name] = Object.assign(solveEndState(project, s.name, opts, from), { loaded: true });
      else { const events = caseEvents(project, opts.case || 'base', null, opts); out.es[s.name] = mk('es', s.name, s.cutSets, events, makeCtx(project, events, opts), { sequences: [], from: new Map() }); }
    } catch (e) { /* left out */ }
  });
  return out;
}
// The value of the part of a sequence's cut sets assigned to one end state.
function seqShare(r, es) {
  if (!r.partition) return r.seq.es === es ? { value: r.quant.value, sets: r.cutSets } : { value: 0, sets: [] };
  const sets = r.cutSets.filter((c, i) => r.partition[i] === es);
  if (!sets.length) return { value: 0, sets };
  if (sets.length === r.cutSets.length) return { value: r.quant.value, sets };
  return { value: quantify(sets, probLookup(r.events, r.ctx), r.method).value, sets };
}
// Every sequence solved, fault tree results shared between them (opts.seqCache).
function solveAll(project, opts) { opts = Object.assign({}, opts); opts.seqCache = opts.seqCache || new Map(); return allSequences(project).map(s => solveSequence(project, s, opts)); }
// SAPHIRE does not solve sequences that end in OK, or in an end state whose name starts with @ (0.3.21); opts.all keeps them.
const ignoredEnd = es => /^OK$/i.test(String(es || '').trim()) || /^@/.test(String(es || '').trim());
function allSequences(project, opts) {
  const seqs = [];
  for (const et of Object.values(project.eventTrees)) { if (et.transfer) continue; seqs.push(...linkEventTree(project, et.name)); }
  return opts && opts.all ? seqs : seqs.filter(q => !ignoredEnd(q.es));
}
// The largest factor by which the project's post-processing rules raise a cut set (0.3.24): a DeleteEvent = X; AddEvent = Y
// pair in one rule, Y more likely than X (SPAR HFE dependency rules: HPI-XHE-XM-FAB 2E-2 → HPI-XHE-XM-FAB-H-HD 0.51).
// Returns { factor, from, to } or null. A cut set below the truncation before the rules is lost even if the rule would
// lift it above.
const raiseCache = new Map();
function ruleRaise(project, events) {
  const texts = [project.rules && project.rules.etPost, project.rules && project.rules.ftPost].concat(Object.values(project.eventTrees || {}).map(t => t.post), Object.values(project.faultTrees || {}).map(t => t.post)).filter(Boolean).join('\n');
  if (!texts) return null;
  const key = texts.length + '|' + texts.slice(0, 200); let pairs = raiseCache.get(key);
  if (!pairs) { pairs = []; const re = /DeleteEvent\s*=\s*([^;\s]+)\s*;\s*AddEvent\s*=\s*([^;\s]+)\s*;/gi; let m; while ((m = re.exec(texts))) pairs.push([m[1].toUpperCase(), m[2].toUpperCase()]); raiseCache.set(key, pairs); if (raiseCache.size > 20) raiseCache.clear(); }
  const ctx = { mission: project.mission, hazardG: hazardG(project), events }; let best = null;
  for (const [a, b] of pairs) { const ea = events[a], eb = events[b]; if (!ea || !eb) continue; const qa = eventProb(ea, ctx), qb = eventProb(eb, ctx); if (qa > 0 && qb / qa > 1.0001 && (!best || qb / qa > best.factor)) best = { factor: qb / qa, from: a, to: b }; }
  return best;
}
// End state: its sequences' cut sets together (duplicates once); its value the sum of its sequences' parts.
// es '*' (0.3.28): every given sequence's cut sets, whatever its end state (Analysis: all sequences, or one event tree's);
// opts.label names that result. es as a list of names (0.3.44): an end state group, the members' parts together.
// 0.3.44: every cut set is valued with the event table of the sequence it came from (flag sets differ between event
// trees); a cut set from several sequences has their values added. The result carries partList (the parts in the shape
// partEval takes: { cutSets, events, ctx, method }) for importance, uncertainty and sensitivity, and mixedEvents (an
// event of the cut sets has different values in the event tables of different sequences).
// opts.esQuant: 'sum-seq' (default: the sum of the sequences' values, as SAPHIRE) or 'by-initiator' (for each initiator,
// frequency × (1 − ∏(1 − p)) over its cut sets from all its sequences, which cannot exceed the frequency). Both values are
// kept (quant.sumSeq, quant.byInitiator). opts.ieRatioWarn (0.5): under sum-seq, warn when an initiator's sum of
// sequences exceeds this fraction of its frequency (not for an initiator that reaches the end state with probability 1 by the
// model's own data, such as a vessel rupture, unless its sequences add up to more than its frequency). tailShare: the share of the value held by cut sets between the
// sequence truncation T and 10T (a list still growing at the cutoff has a large share there).
function tableKey(project, ev) { const d = []; for (const n in ev) if (ev[n] !== project.events[n]) d.push(n); d.sort(); return d.length + ':' + d.map(n => n + SEP + JSON.stringify(ev[n])).join('\u0002'); }
function solveEndState(project, es, opts, solved) {
  opts = opts || {};
  const all = solved || solveAll(project, opts), any = es === '*', names = Array.isArray(es) ? es : null;
  const parts = names ? [].concat(...all.map(r => names.map(n => ({ r, n, s: seqShare(r, n) })).filter(x => x.s.sets.length)))
    : all.map(r => ({ r, s: any ? { sets: r.cutSets.slice(), value: r.quant.value } : seqShare(r, es) })).filter(x => x.s.sets.length || any || (!x.r.partition && x.r.seq.es === es));
  // End state truncation (0.3.14): gathered cut sets whose value (with the initiator frequency) is below it are dropped
  const esT = +opts.esTruncation > 0 ? +opts.esTruncation : 0; let esDropped = 0;
  if (esT) parts.forEach(x => { const look = probLookup(x.r.events, x.r.ctx), keep = x.s.sets.filter(c => { let v = 1; for (const l of c) v *= look(l).value; return v >= esT; });
    if (keep.length < x.s.sets.length) { esDropped += x.s.sets.length - keep.length; x.s = { sets: keep, value: keep.length ? quantify(keep, look, x.r.method).value : 0 }; } });
  const events = parts.length ? parts[0].r.events : caseEvents(project, opts.case || 'base', null, opts);
  const ctx = parts.length ? parts[0].r.ctx : { mission: project.mission, hazardG: hazardG(project), events };
  // sequences with the same event table share one table object (and one lookup)
  const tabOf = new Map(), tabKey = new Map();
  const tableFor = r => { let t = tabOf.get(r.events); if (t) return t; const k = r._tk || (r._tk = tableKey(project, r.events)); t = tabKey.get(k); if (!t) tabKey.set(k, t = { events: r.events, ctx: r.ctx, look: probLookup(r.events, r.ctx) }); tabOf.set(r.events, t); return t; };
  const val = new Map(), setOf = new Map(), inits = new Map(), litVal = new Map(), band = Math.pow(10, +opts.tailDecades > 0 ? +opts.tailDecades : 1); let tail = 0, anyT = false;
  const partList = parts.map(x => {
    const t = tableFor(x.r), look = t.look, T = +(x.r.opts || {}).truncation > 0 ? +x.r.opts.truncation : 0, own = new Map(); if (T) anyT = true;
    for (const c of x.s.sets) {
      let p = 1, f = 1, key = '';
      for (const l of c) { const v = look(l); if (v.freq) { f *= v.value; key += l + '*'; } else p *= v.value; litVal.set(l, v.value); }
      const v = p * f, k = c.join(SEP), lg = Math.log1p(-Math.min(1, p));
      if (T && v < band * T) tail += v;
      let g = inits.get(key); if (!g) inits.set(key, g = { key, f, lg: 0, sum: 0, direct: false }); if (p >= 1) g.direct = true;   // direct: a cut set of the initiator alone, or with events at 1.0 (it leads straight here)
      if (setOf.has(k)) val.set(k, val.get(k) + v); else { setOf.set(k, c); val.set(k, v); g.lg += lg; }   // by initiator: a cut set counts once
      const o = own.get(key); if (o) o.lg += lg; else own.set(key, { f, lg });
    }
    own.forEach((o, key) => { inits.get(key).sum += own.size === 1 ? x.s.value : o.f * -Math.expm1(o.lg); });
    return { cutSets: x.s.sets, events: t.events, ctx: t.ctx, method: x.r.method };
  });
  // mixed: an event of these cut sets has another value in another of the sequences' event tables
  let mixed = false; if (tabKey.size > 1) { const ts = [...tabKey.values()]; for (const [l, v] of litVal) { if (ts.some(t => t.look(l).value !== v)) { mixed = true; break; } } }
  const order = [...setOf.keys()].map(k => ({ c: setOf.get(k), p: val.get(k) })).sort((a, b) => b.p - a.p || a.c.length - b.c.length);
  const merged = order.map(o => o.c), csValues = order.map(o => o.p);
  const sumSeq = parts.reduce((a, x) => a + x.s.value, 0); let byInitiator = 0, rare = 0;
  for (const g of inits.values()) byInitiator += g.f * -Math.expm1(g.lg); for (const v of csValues) rare += v;
  const basis = opts.esQuant === 'by-initiator' ? 'by-initiator' : 'sum-seq', value = basis === 'by-initiator' ? byInitiator : sumSeq;
  const q = { value, mcub: byInitiator, rare, csValues, method: opts.method || 'mcub', note: null, sumSeq, byInitiator, basis };
  const from = new Map(); parts.forEach(x => x.s.sets.forEach(c => { const k = c.join(SEP); if (!from.has(k)) from.set(k, []); from.get(k).push(x.r); }));
  const raise = ruleRaise(project, events), T = +opts.truncation > 0 ? +opts.truncation : 0, rw = [];
  if (raise && T && !(esT >= T * raise.factor * 0.999)) rw.push(`Post-processing rules can raise a cut set, by up to ×${Number(raise.factor.toPrecision(3)).toLocaleString()} (${raise.from} → ${raise.to}). Cut sets below the sequence truncation (${fmtE(T)}) are dropped before the rules apply, as in SAPHIRE, so cut sets the rules would have raised above it may be missing. To keep them, solve the sequences at ${fmtE(T / raise.factor)} or lower and set the end state truncation to ${fmtE(T)}.`);
  // an initiator whose sequences add up to a large part of its frequency, or more than it (0.3.44)
  const thr = +opts.ieRatioWarn > 0 ? +opts.ieRatioWarn : 0.5;
  const ieRatios = [...inits.values()].filter(g => g.key && g.f > 0 && !(g.direct && g.sum <= g.f * (1 + 1e-9))).map(g => ({ ie: g.key.slice(0, -1).split('*').join(' * '), frequency: g.f, sum: g.sum, ratio: g.sum / g.f, bounded: g.f * -Math.expm1(g.lg) })).filter(x => x.ratio > thr).sort((a, b) => b.ratio - a.ratio);
  const iw = basis === 'sum-seq' ? ieRatios.slice(0, 8).map(x => `Sum of sequences is ${x.ratio.toFixed(2)} × initiator ${x.ie}: ${fmtE(x.sum)} against a frequency of ${fmtE(x.frequency)}${x.ratio > 1 ? ', which a frequency cannot exceed' : ''}. Bounded by the initiator it is ${fmtE(x.bounded)}.`) : [];
  if (iw.length) { if (ieRatios.length > 8) iw.push(`${ieRatios.length - 8} more initiators are above ${thr} × their frequency.`); iw.push(`Bounded by initiator, ${names || any ? 'this result' : 'the end state'} is ${fmtE(byInitiator)} (sum of sequences: ${fmtE(sumSeq)}). The solve option "End state quantification: by initiator" uses the bound.`); }
  const members = names ? names.map(n => ({ name: n, value: basis === 'by-initiator' ? solveEndState(project, n, opts, all).quant.value : parts.reduce((a, x) => a + (x.n === n ? x.s.value : 0), 0) })) : null;
  return { kind: 'es', name: any || names ? opts.label || (names ? names.join(' + ') : 'All sequences') : es, cutSets: merged, quant: q, esTruncation: esT, esDropped, sequences: parts.map(x => ({ name: x.r.name, value: x.s.value, count: x.s.sets.length })), events, ctx, case: opts.case || 'base', method: opts.method || 'mcub', warnings: [...new Set(iw.concat(...parts.map(x => x.r.warnings), rw))],
    parts: parts.map(x => ({ r: x.r, sets: x.s.sets })), from, opts, partList, mixedEvents: mixed, basis, ieRatios, tailShare: anyT && value > 0 ? Math.min(1, tail / value) : null, members, group: !!names, gather: any };
}
// End state names reached by sequences (their own, by linkage rules or by partition rules).
function endStatesOf(results) { const s = new Set(); results.forEach(r => { if (r.partition) r.partition.forEach(n => s.add(n)); else if (r.seq.es) s.add(r.seq.es); }); return [...s].sort(); }

// ── Event and condition assessments (SAPHIRE Workspaces, ECA) ───────────────
// changes: a change set { singles: [...] } describing the observed condition (failed events T, others changed).
// Condition: CCDP = CDF with the condition × duration, CDP = nominal CDF × duration (years), importance = CCDP − CDP.
// Initiating event: the occurred initiator set to frequency 1 (or its non-recovery probability), the others to 0.
function assessCondition(project, a, opts) {
  opts = opts || {}; const yrs = (+a.hours || 0) / 8760;
  const ess = a.endStates && a.endStates.length ? a.endStates : null;
  // 0.3.44: a component out of service (TRUE) is solved at 1.0 (asTrue) so the post-processing rules still see it (the
  // technical specification rule that deletes two trains in maintenance together); it is then taken out of the cut sets
  // and non-minimal cut sets are dropped (sdpCutSetUpdate, as the SDP multi-pass option). opts.oosMode 'house' keeps
  // the TRUE house event (SAPHIRE's single pass); opts.oosReminimise false leaves the cut sets as the rules left them.
  const atOne = opts.oosMode !== 'house', remin = atOne && opts.oosReminimise !== false, oos = new Set();
  const given = a.changes || { singles: [] };
  const changes = atOne ? Object.assign({}, given, { singles: (given.singles || []).map(s => String(s.calc).toUpperCase() === 'T' ? (oos.add(s.event), Object.assign({}, s, { calc: '1', prob: 1, asTrue: true })) : s) }) : given;
  const total = (o, fix) => { let seqs = solveAll(project, o); if (fix) seqs = seqs.map(r => sdpCutSetUpdate(r, oos)); const names = ess || endStatesOf(seqs); const rows = names.map(es => { const e = solveEndState(project, es, o, seqs); return { es, value: e.quant.value, tailShare: e.tailShare }; }); return { rows, sum: rows.reduce((x, r) => x + r.value, 0), seqs }; };
  const nominal = total(opts);
  const cond = total(Object.assign({}, opts, { extra: (opts.extra || []).concat([changes]) }), remin && oos.size > 0);
  const removed = cond.seqs.reduce((x, r) => r.oosDeleted ? { count: x.count + r.oosDeleted.count, value: x.value + r.oosDeleted.value } : x, { count: 0, value: 0 });
  return { kind: 'condition', hours: +a.hours || 0, cdf: nominal.sum, ccdf: cond.sum, cdp: nominal.sum * yrs, ccdp: cond.sum * yrs, importance: (cond.sum - nominal.sum) * yrs, nominal: nominal.rows, conditional: cond.rows, seqs: cond.seqs, nominalSeqs: nominal.seqs, endStates: ess || endStatesOf(cond.seqs.concat(nominal.seqs)),
    oos: { mode: atOne ? 'solve-at-one' : 'house', events: [...oos], reminimised: remin && oos.size > 0, removed: atOne && oos.size ? removed : null } };
}
function assessInitiator(project, a, opts) {
  opts = opts || {};
  const singles = [];
  Object.values(project.events).forEach(e => { if (isFreq(e)) singles.push(e.name === a.ie ? { event: e.name, calc: '1', prob: a.nonRecovery > 0 ? +a.nonRecovery : 1 } : { event: e.name, calc: 'F' }); });
  const extra = [{ name: 'IE-ASSESSMENT', singles }, a.changes || { singles: [] }];
  const seqs = solveAll(project, Object.assign({}, opts, { extra }));
  const names = a.endStates && a.endStates.length ? a.endStates : endStatesOf(seqs);
  const rows = names.map(es => ({ es, value: solveEndState(project, es, Object.assign({}, opts, { extra }), seqs).quant.value }));
  return { kind: 'initiator', ie: a.ie, ccdp: rows.reduce((x, r) => x + r.value, 0), rows, seqs, endStates: names };
}

// Change set assessment (0.3.3): what-if change sets against the nominal case. a = { kind: 'changeset', sets: [names],
// scope: 'ft' | 'et' | 'es' | 'all', fts: [names], ets: [names], ess: [names] } (an empty list = all of that kind).
// The nominal case is opts as given (the base case unless opts.case is 'current'); the what-if case adds the sets, in
// the order listed, on top of it. hooks: { tick(done, total, label) -> Promise (lets the page draw), cancelled() }.
// Returns { rows: [{ kind: 'FT' | 'ET' | 'ES', name, nominal, whatIf, diff, ratio, top: [{ cs, nominal, whatIf }] }], changed: [events changed] }.
async function assessChangeSets(project, a, opts, hooks) {
  opts = Object.assign({}, opts || {}); hooks = hooks || {};
  const tick = hooks.tick || (() => Promise.resolve()), stop = hooks.cancelled || (() => false);
  const sets = (a.sets || []).map(n => project.changeSets[n]).filter(Boolean);
  if (!sets.length) throw new Error('Choose at least one change set.');
  const what = Object.assign({}, opts, { extra: (opts.extra || []).concat(sets) });
  const scope = a.scope || 'all', want = k => scope === 'all' || scope === k;
  const pick = (list, all) => list && list.length ? list.filter(n => all.includes(n)) : all;
  const fts = want('ft') ? pick(a.fts, Object.keys(project.faultTrees).sort()) : [];
  const ets = want('et') ? pick(a.ets, Object.values(project.eventTrees).filter(t => !t.transfer).map(t => t.name).sort()) : [];
  const ess = want('es') ? pick(a.ess, Object.keys(project.endStates).sort()) : [];
  // which events the sets change (for the report of what changed)
  const ctx = { mission: project.mission, hazardG: hazardG(project) };
  const nomEv = caseEvents(project, opts.case || 'base', null, opts), whatEv = caseEvents(project, opts.case || 'base', null, what);
  const changed = Object.keys(whatEv).filter(n => !nomEv[n] || !whatEv[n].gate && !sameData(nomEv[n], whatEv[n])).map(n => ({ name: n, nominal: nomEv[n] && !nomEv[n].gate ? eventProb(nomEv[n], Object.assign({ events: nomEv }, ctx)) : null, whatIf: whatEv[n] && !whatEv[n].gate ? eventProb(whatEv[n], Object.assign({ events: whatEv }, ctx)) : null, calc: whatEv[n].calc }));
  const seqs = ets.length || ess.length ? allSequences(project).filter(s => ess.length || ets.includes(s.tree)) : [];
  const total = fts.length + 2 * seqs.length + (ess.length ? 1 : 0); let done = 0;
  const row = (kind, name, n, w) => { const nv = n ? n.quant.value : 0, wv = w ? w.quant.value : 0;
    const keyOf = c => c.join('*'), nm = new Map(), wm = new Map();
    if (n) n.cutSets.forEach((c, i) => nm.set(keyOf(c), n.quant.csValues[i])); if (w) w.cutSets.forEach((c, i) => wm.set(keyOf(c), w.quant.csValues[i]));
    const keys = [...new Set([...nm.keys(), ...wm.keys()])].map(k => ({ cs: k.split('*'), nominal: nm.get(k) || 0, whatIf: wm.get(k) || 0 })).sort((x, y) => Math.max(y.nominal, y.whatIf) - Math.max(x.nominal, x.whatIf)).slice(0, 15);
    return { kind, name, nominal: nv, whatIf: wv, diff: wv - nv, ratio: nv > 0 ? wv / nv : (wv > 0 ? Infinity : 1), top: keys }; };
  const rows = [];
  for (const f of fts) {
    if (stop()) return { cancelled: true, rows, changed };
    await tick(done, total, 'Fault tree ' + f);
    let n = null, w = null; try { const ft = o => typeof o.ftTrunc === 'function' ? Object.assign({}, o, { truncation: o.ftTrunc(f) }) : o.ftTruncBy && o.ftTruncBy[f] !== undefined ? Object.assign({}, o, { truncation: +o.ftTruncBy[f] }) : o; n = solveFaultTree(project, f, ft(opts)); w = solveFaultTree(project, f, ft(what)); } catch (e) { rows.push({ kind: 'FT', name: f, error: e.message }); done++; continue; }
    rows.push(row('FT', f, n, w)); done++;
  }
  const nomSeq = [], whatSeq = []; const oN = Object.assign({}, opts, { seqCache: new Map() }), oW = Object.assign({}, what, { seqCache: new Map() });
  for (const s of seqs) {
    if (stop()) return { cancelled: true, rows, changed };
    await tick(done, total, `Sequence ${s.tree} ${s.name}`); nomSeq.push(solveSequence(project, s, oN)); done++;
    await tick(done, total, `Sequence ${s.tree} ${s.name} (what-if)`); whatSeq.push(solveSequence(project, s, oW)); done++;
  }
  for (const t of ets) {
    const sum = (list) => list.filter(r => r.seq.tree === t);
    const nl = sum(nomSeq), wl = sum(whatSeq), nv = nl.reduce((x, r) => x + r.quant.value, 0), wv = wl.reduce((x, r) => x + r.quant.value, 0);
    rows.push({ kind: 'ET', name: t, nominal: nv, whatIf: wv, diff: wv - nv, ratio: nv > 0 ? wv / nv : (wv > 0 ? Infinity : 1),
      seqs: nl.map((r, i) => ({ name: r.seq.name, es: r.partition ? [...new Set(r.partition)].join(', ') : r.seq.es, nominal: r.quant.value, whatIf: wl[i] ? wl[i].quant.value : 0 })) });
  }
  if (ess.length) {
    await tick(done, total, 'End states');
    for (const e of ess) { let n = null, w = null; try { n = solveEndState(project, e, opts, nomSeq); w = solveEndState(project, e, what, whatSeq); } catch (x) { rows.push({ kind: 'ES', name: e, error: x.message }); continue; } rows.push(row('ES', e, n, w)); }
    done++;
  }
  await tick(total, total, 'Done');
  return { rows, changed, sets: sets.map(c => c.name), scope };
}

// ── Significance Determination Process workspace (0.3.13; SAPHIRE 8 Workspaces, Vol. 5, ch. 3) ───────────────────
// a = { kind: 'sdp', name, start (ISO date), duration, units ('hours' | 'days' | 'weeks' | 'months' | 'years'), desc, notes,
//   mods: [{ event, type: 'T' (failed, TRUE) | 'TM' (out for test and maintenance) | 'P' (new probability), prob }],
//   noTM (turn off all normal test and maintenance events, P(T/M) = 0, in both cases), pass: 'single' | 'multi',
//   endStates (core damage), lerfStates (optional, for a LERF screen), modelType }.
// Nominal case: the base case (no change sets marked). Condition: the base case with the modifications. Both are solved
// at the same truncation. CDP = CDF(nominal) x T, CCDP = CDF(condition) x T (T in years); the increase, CCDP − CDP, is
// divided by 1 year: the delta CDF per year, coloured Green < 1E-6, White < 1E-5, Yellow < 1E-4, Red (LERF one decade lower).
const SDP_UNITS = { hours: 1, days: 24, weeks: 168, months: 730, years: 8760 };
const sdpHours = a => Math.max(0, +a.duration || 0) * (SDP_UNITS[a.units || 'days'] || 24);
function sdpColor(d, lerf) { const t = lerf ? [1e-7, 1e-6, 1e-5] : [1e-6, 1e-5, 1e-4]; return d >= t[2] ? 'Red' : d >= t[1] ? 'Yellow' : d >= t[0] ? 'White' : 'Green'; }
// SPAR names: SYSTEM-COMPONENT-FAILUREMODE-ID (AFW-MDP-FS-A): the component is SYSTEM-COMPONENT-ID, the failure mode FS.
function sdpParse(name) { const p = String(name).split('-'); if (p.length < 4) return { sys: p.length > 1 ? p[0] : '(other)', comp: name, fm: '', key: name };
  return { sys: p[0], comp: p[1], fm: p[2], id: p.slice(3).join('-'), key: p[0] + '-' + p[1] + '-' + p.slice(3).join('-') }; }
const sdpIsOperator = ev => /(^|-)XHE(-|$)|(^|-)HFE(-|$)/i.test(ev.name) || /\b(OPERATOR|OPERATORS|CREW)\b/i.test(ev.desc || '');
// What can be selected (Step 1): systems with their components and failure modes, and the initiators.
function sdpCatalog(project) {
  const gm = gateMap(project), sys = new Map(), ies = [];
  for (const ev of Object.values(project.events)) {
    if (isDerivedEv(ev) || eventCategory(project, ev, gm) !== 'basic' && eventCategory(project, ev, gm) !== 'initiating') continue;
    if (isFreq(ev)) { ies.push(ev.name); continue; }
    if (ev.isTemplate || HOUSE.has(String(ev.calc)) || TRUE_LIKE.has(String(ev.calc))) continue;
    const c = sdpParse(ev.name); if (!sys.has(c.sys)) sys.set(c.sys, new Map());
    const comps = sys.get(c.sys); if (!comps.has(c.key)) comps.set(c.key, []); comps.get(c.key).push({ name: ev.name, fm: c.fm, desc: ev.desc || '' });
  }
  const ftDesc = n => (project.faultTrees[n] && (project.faultTrees[n].desc || (project.faultTrees[n].gates[n] || {}).desc)) || '';
  return { systems: [...sys.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([s, comps]) => ({ sys: s, desc: ftDesc(s), comps: [...comps.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([key, evs]) => ({ key, events: evs.sort((a, b) => a.fm.localeCompare(b.fm) || a.name.localeCompare(b.name)) })) })),
    initiators: ies.sort() };
}
// The change sets of the two cases: { nominal: [sets], condition: [sets], adjusted: [{ event, why }] }.
// A failed component's test and maintenance events are set FALSE; a component out for test and maintenance has that
// event TRUE and its other failure modes at probability 0 (the CCF treatment of a member in test and maintenance).
function sdpChangeSets(project, a, multi) {
  const mods = (a.mods || []).filter(m => m.event && project.events[m.event] && m.type), byKey = new Map(), set = new Map(), adjusted = [];
  Object.values(project.events).forEach(e => { const c = sdpParse(e.name); if (!byKey.has(c.key)) byKey.set(c.key, []); byKey.get(c.key).push(e.name); });
  const own = new Set(mods.map(m => m.event));
  const T = multi ? { calc: '1', prob: 1, asTrue: true } : { calc: 'T' };
  for (const m of mods) {
    const c = sdpParse(m.event), sibs = (byKey.get(c.key) || []).filter(n => n !== m.event && !own.has(n));
    if (m.type === 'T') { set.set(m.event, Object.assign({ event: m.event }, T)); sibs.filter(n => sdpParse(n).fm === 'TM').forEach(n => { set.set(n, { event: n, calc: 'F' }); adjusted.push({ event: n, why: `test and maintenance of ${m.event}, failed: FALSE` }); }); }
    else if (m.type === 'TM') { set.set(m.event, Object.assign({ event: m.event }, T)); sibs.filter(n => sdpParse(n).fm !== 'TM').forEach(n => { set.set(n, { event: n, calc: '1', prob: 0 }); adjusted.push({ event: n, why: `${m.event} out for test and maintenance: probability 0` }); }); }
    else if (m.type === 'P' && m.prob !== undefined && m.prob !== '' && isFinite(+m.prob)) { const ev = project.events[m.event]; set.set(m.event, isFreq(ev) ? { event: m.event, calc: '1', prob: +m.prob, init: true } : { event: m.event, calc: '1', prob: +m.prob }); }
  }
  const tm = a.noTM ? Object.values(project.events).filter(e => sdpParse(e.name).fm === 'TM' && !isDerivedEv(e)).map(e => ({ event: e.name, calc: '1', prob: 0 })) : [];
  const nominal = tm.length ? [{ name: 'SDP-NO-TM', singles: tm }] : [];
  return { nominal, condition: nominal.concat([{ name: 'SDP-CONDITION', singles: [...set.values()] }]), adjusted, trueEvents: mods.filter(m => m.type === 'T' || m.type === 'TM').map(m => m.event) };
}
// Multi-pass cut set update: the TRUE events, solved at 1.0 so the recovery rules see them, are taken out of the cut
// sets, then non-minimal cut sets (within the same end state) are removed and the sequence re-quantified.
function sdpCutSetUpdate(r, names) {
  if (!names.size || !r.cutSets.some(c => c.some(l => names.has(l)))) return r;
  const items = r.cutSets.map((c, i) => { const c2 = c.filter(l => !names.has(l)); return { c: c2, s: new Set(c2), p: r.partition ? r.partition[i] : null, changed: c2.length !== c.length, k: c2.join(SEP), i }; });
  const seen = new Set(), dedup = items.filter(x => { const k = x.p + '|' + x.k; if (seen.has(k)) return false; seen.add(k); return true; });
  const changed = dedup.filter(x => x.changed), drop = new Set();
  const sub = (a, b) => a.c.length <= b.c.length && a.c.every(l => b.s.has(l));
  for (const x of changed) for (const y of dedup) { if (x === y || x.p !== y.p) continue; if (sub(x, y) && x.c.length < y.c.length) drop.add(y); else if (!y.changed && sub(y, x) && y.c.length < x.c.length) drop.add(x); }
  const kept = dedup.filter(x => !drop.has(x));
  const out = Object.assign({}, r, { cutSets: kept.map(x => x.c), partition: r.partition ? kept.map(x => x.p) : r.partition, ruleTrace: r.ruleTrace ? kept.map(x => r.ruleTrace[x.i]) : r.ruleTrace, partTrace: r.partTrace ? kept.map(x => r.partTrace[x.i]) : r.partTrace });
  out.quant = quantify(out.cutSets, probLookup(r.events, r.ctx), r.method); return out;
}
// The solve: hooks { tick(done, total, label) -> Promise, cancelled() }.
async function assessSdp(project, a, opts, hooks) {
  opts = Object.assign({}, opts || {}); hooks = hooks || {};
  const tick = hooks.tick || (() => Promise.resolve()), stop = hooks.cancelled || (() => false);
  const hours = sdpHours(a), yrs = hours / 8760, multi = a.pass === 'multi';
  if (!(hours > 0)) throw new Error('Enter the duration of the condition.');
  const cs = sdpChangeSets(project, a, multi);
  if (!(a.mods || []).some(m => m.event && m.type)) throw new Error('Modify at least one component or initiator (Step 2).');
  const bo = Object.assign({}, opts, { case: 'base' }); if (a.modelType) bo.modelType = a.modelType;
  const oN = Object.assign({}, bo, { extra: cs.nominal, seqCache: new Map() }), oC = Object.assign({}, bo, { extra: cs.condition, seqCache: new Map() });
  const seqs = allSequences(project), total = 2 * seqs.length + 1, nom = [], cond = [], trueSet = new Set(cs.trueEvents);
  let done = 0;
  for (const s of seqs) {
    if (stop()) return { cancelled: true };
    await tick(done, total, `Sequence ${s.tree} ${s.name} (nominal)`); nom.push(solveSequence(project, s, oN)); done++;
    await tick(done, total, `Sequence ${s.tree} ${s.name} (condition)`); let r = solveSequence(project, s, oC); if (multi) r = sdpCutSetUpdate(r, trueSet); cond.push(r); done++;
  }
  await tick(done, total, 'Results');
  const esAll = endStatesOf(nom.concat(cond)), ess = a.endStates && a.endStates.length ? a.endStates.filter(Boolean) : esAll.filter(x => /CD|DAMAGE/i.test(x));
  const lerf = (a.lerfStates || []).filter(Boolean);
  const share = (r, list) => list.reduce((x, es) => x + seqShare(r, es).value, 0);
  const cdfN = nom.reduce((x, r) => x + share(r, ess), 0), cdfC = cond.reduce((x, r) => x + share(r, ess), 0);
  const res = { kind: 'sdp', when: new Date().toISOString(), hours, years: yrs, pass: multi ? 'multi' : 'single', truncation: opts.truncation, endStates: ess, lerfStates: lerf,
    cdf: cdfN, ccdf: cdfC, cdp: cdfN * yrs, ccdp: cdfC * yrs, delta: (cdfC - cdfN) * yrs, adjusted: cs.adjusted, seqs: cond, nominalSeqs: nom };
  res.importance = res.delta; res.color = sdpColor(res.delta);
  if (lerf.length) { const lN = nom.reduce((x, r) => x + share(r, lerf), 0), lC = cond.reduce((x, r) => x + share(r, lerf), 0); res.lerf = { nominal: lN, condition: lC, lcdp: lN * yrs, clcdp: lC * yrs, delta: (lC - lN) * yrs }; res.lerf.color = sdpColor(res.lerf.delta, true); }
  // sequences by increase
  res.sequences = nom.map((r, i) => { const n = share(r, ess), c = share(cond[i], ess); return { tree: r.seq.tree, name: r.seq.name, label: r.seq.label, ie: r.seq.ie, failed: r.seq.logic.filter(l => l[0] !== '/'), cdp: n * yrs, ccdp: c * yrs, increase: (c - n) * yrs, factor: n > 0 ? c / n : (c > 0 ? Infinity : 1) }; })
    .filter(x => x.ccdp > 0 || x.cdp > 0).sort((x, y) => y.increase - x.increase);
  // by initiator
  const byIe = new Map(); res.sequences.forEach(x => { const k = x.ie || x.tree; const o = byIe.get(k) || { ie: k, cdp: 0, ccdp: 0 }; o.cdp += x.cdp; o.ccdp += x.ccdp; byIe.set(k, o); });
  res.initiators = [...byIe.values()].map(o => Object.assign(o, { increase: o.ccdp - o.cdp })).sort((x, y) => y.increase - x.increase);
  // importance on the condition's core damage cut sets (rare event sums over every sequence, each with its own events)
  const imp = new Map(); let tot = 0;
  for (const r of cond) { const look = probLookup(r.events, r.ctx), want = new Set(ess);
    r.cutSets.forEach((c, i) => { if (r.partition ? !want.has(r.partition[i]) : !want.has(r.seq.es)) return; let v = 1; for (const l of c) v *= look(l).value; tot += v;
      for (const l of c) { const n = base(l); if (l[0] === '/') continue; const q = look(l).value; const o = imp.get(n) || { name: n, with: 0, at1: 0, prob: q, freq: look(l).freq }; o.with += v; o.at1 += q > 0 ? v / q : 0; imp.set(n, o); } }); }
  const evs = caseEvents(project, 'base', null, oC);
  res.components = [...imp.values()].filter(o => !o.freq && project.events[o.name] && !trueSet.has(o.name)).map(o => { const ev = project.events[o.name]; return { name: o.name, desc: ev.desc || '', prob: o.prob, fv: tot > 0 ? o.with / tot : 0, rir: tot > 0 ? (tot - o.with + o.at1) / tot : 0, operator: sdpIsOperator(ev), ccf: !!(evs[o.name] && evs[o.name].ccf) || String(ev.calc).toUpperCase() === 'R' }; }).sort((x, y) => y.fv - x.fv);
  // the events the condition changes (the summary of conditional event changes)
  const ctx = { mission: project.mission, hazardG: hazardG(project) };
  const nEv = caseEvents(project, 'base', null, oN), cEv = evs, val = (E2, n) => E2[n] && !E2[n].gate ? eventProb(E2[n], Object.assign({ events: E2 }, ctx)) : null;
  res.changed = Object.keys(cEv).filter(n => project.events[n] && !cEv[n].gate && (String(cEv[n].calc) !== String(nEv[n] && nEv[n].calc) || Math.abs((val(cEv, n) || 0) - (val(nEv, n) || 0)) > 1e-12 * Math.max(1, Math.abs(val(nEv, n) || 0))))
    .map(n => ({ name: n, desc: project.events[n].desc || '', condCalc: cEv[n].asTrue ? 'T' : String(cEv[n].calc), cond: val(cEv, n), nomCalc: String(nEv[n].calc), nominal: val(nEv, n), mod: (a.mods || []).find(m => m.event === n) || null }))
    .filter(x => !(a.noTM && x.mod === null && sdpParse(x.name).fm === 'TM' && x.cond === 0 && x.nominal === 0));
  res.insights = sdpInsights(res);
  await tick(total, total, 'Done');
  return res;
}
// ΔCDF against duration (linear in the duration): points from one hour to one year.
function sdpDurationCurve(res) { const per = res.ccdf - res.cdf; return [1, 4, 8, 24, 72, 168, 336, 720, 1440, 2190, 4380, 8760].map(h => ({ hours: h, delta: per * h / 8760, color: sdpColor(per * h / 8760) })); }
function sdpInsights(res) {
  const out = [], d = res.delta;
  if (d < 1e-7) out.push('The affected components had only a minor impact on the accident sequences: the increase in the CDF is below 1E-7/yr.');
  else {
    out.push(`${res.color === 'Green' ? 'The affected components had only a minor impact on the accident sequences. However, further' : 'Further'} evaluation for LERF and external events for SDP Phase 2 analysis may be necessary since the increase in the CDF is greater than or equal to 1E-7/yr.`);
    out.push('Since the annualized CDF increase is greater than 1E-7/year, SDP recovery action credit should be considered if all the recovery action credit questions are answered "yes."');
  }
  if (res.lerf) out.push(`LERF screen: the increase in LERF is ${res.lerf.delta.toExponential(1)}/yr (${res.lerf.color}).`);
  return out;
}

// ════════════════════════════════════════════════════════════════════════════
// Insight: explain values and cut sets, truncation study, sensitivity, uncertainty on assessments (0.3.0)
// ════════════════════════════════════════════════════════════════════════════
const fmtE = v => (v === null || v === undefined || isNaN(v)) ? '—' : (+v === 0 ? '0' : (+v).toExponential(3).replace('e', 'E'));
// How one event's value is calculated: { value, formula: [lines] }.
function explainEvent(ev, ctx) {
  ctx = ctx || {};
  if (!ev) return { value: null, formula: ['Not a basic event in the project; treated as probability 1.'] };
  if (ev.gate) return { value: null, formula: [`A gate set ${ev.calc === 'T' ? 'TRUE' : ev.calc === 'F' ? 'FALSE' : 'IGNORE'} by a flag set.`] };
  const c = String(ev.calc || '1').toUpperCase(), v = eventProb(ev, ctx);
  const T = +ev.mission > 0 ? +ev.mission : (+ctx.mission > 0 ? +ctx.mission : 24), Tsrc = +ev.mission > 0 ? 'the event\'s mission time' : 'the project mission time';
  const lam = +ev.lambda || 0, tau = +ev.tau || 0;
  const val = n => { const e = ctx.events && ctx.events[n]; return e ? eventProb(e, ctx) : null; };
  const L = [];
  switch (c) {
    case 'T': L.push('House event TRUE: always failed (1).'); break;
    case 'U': L.push('Failed, cause unknown: TRUE (1). A CCF group holding it is conditional on its total failure.'); break;
    case 'Y': L.push('Failed independently: TRUE (1). A CCF group holding it drops the CCF terms that include it.'); break;
    case 'D': L.push('Failed by a dependent cause: TRUE (1). A CCF group holding it is conditional on a CCF term that includes it.'); break;
    case 'G': case 'H': { const r = seismicParts(ev, ctx); L.push(`Seismic fragility Φ(ln(g/a)/βR): median failure acceleration a = ${r.a} g, ${c === 'H' ? 'highest g-level on the hazard curve' : 'screening g-level'} g = ${r.g} g, βR = ${r.betaR}${r.betaU ? ', βU = ' + r.betaU + ' (used in uncertainty)' : ''}.`); L.push(r.error ? r.error + ' The value is 0.' : `= Φ(${(Math.log(r.g / r.a) / r.betaR).toFixed(4)}) = ${fmtE(r.p)}`); break; }
    case 'O': { const cv = ev.conv || {}; const r = convolution(ev, ctx, lamOfFor(ctx, val)); const rc = cv.recovery || {};
      L.push(`Convolution correction factor over a mission of ${r.T} h: ${(cv.events || []).length} event${(cv.events || []).length === 1 ? '' : 's'} (${r.k || 0} must fail), recovery ${rc.dist ? `${String(rc.dist).toLowerCase()} (shape ${rc.shape}, scale ${rc.scale} h)` : 'none'}, time available after the failure ${r.tc} h.`);
      (cv.events || []).forEach((n, i) => L.push(`  ${n}: λ = ${fmtE(r.lams[i])} /h`));
      L.push(r.error ? r.error : `∫ dF(t)·NR(t + tc) = ${fmtE(r.conv)}; static F(T)·NR(tc) = ${fmtE(r.stat)}; factor = ${fmtE(r.p)}`); break; }
    case 'Q': { const cc = ev.ccf || {}; const r = ccfFrequency(cc, val); L.push(`Initiating event common cause, ${cc.model || 'ALPHA'}: the members carry frequencies; Qt = ${fmtE(r.Qt)} (the smallest).`);
      (r.terms || []).forEach(t => L.push(`  ${t.n} term${t.n > 1 ? 's' : ''} of ${t.k}: Q${t.k} = ${fmtE(t.qk)}`)); L.push(`= ${fmtE(r.p)} per year`); break; }
    case 'F': L.push('House event FALSE: never fails (0); cut sets holding it are removed.'); break;
    case 'I': L.push('House event IGNORE: removed from the logic.'); break;
    case '1': L.push(isFreq(ev) ? `Frequency entered: ${fmtE(ev.prob)} per year.` : `Probability entered: ${fmtE(ev.prob)}.`); break;
    case 'N': L.push(`Initiating event frequency entered: ${fmtE(ev.prob)} per year.`); break;
    case 'V': L.push(`Value entered: ${fmtE(ev.prob)} (an input to compound or CCF events).`); break;
    case '3': L.push(`1 − exp(−λ·T), λ = ${fmtE(lam)} /h, T = ${T} h (${Tsrc}).`, `= 1 − exp(−${fmtE(lam * T)}) = ${fmtE(v)}`); break;
    case '5': L.push(`λτ/(1 + λτ) · (1 − exp(−(λ + 1/τ)·T)), λ = ${fmtE(lam)} /h, τ = ${tau} h, T = ${T} h (${Tsrc}).`, `= ${fmtE(v)}`); break;
    case '7': L.push(`1 + (exp(−λτ) − 1)/(λτ), λ = ${fmtE(lam)} /h, test interval τ = ${tau} h (λτ = ${fmtE(lam * tau)}).`, `≈ λτ/2 for small λτ; = ${fmtE(v)}`); break;
    case 'S': L.push(`Result of fault tree ${ev.ft || ev.name}${ctx.ftValue ? '' : ' (stored value until solved)'}: ${fmtE(v)}.`); break;
    case 'E': L.push(`Result of end state ${ev.ft || ev.name}: ${fmtE(v)}.`); break;
    case 'C': { const cp = ev.compound || {}; L.push(`Compound event, ${cp.lib || '?'} ${cp.proc || '?'}${(cp.consts || []).length ? ', constants ' + cp.consts.join(' ') : ''}.`);
      (cp.params || []).filter(Boolean).forEach(n => L.push(`  ${n} = ${fmtE(val(n))}`)); L.push(`= ${fmtE(v)}`); break; }
    case 'R': case 'A': { const cc = ev.ccf || {}; const r = ccfRolled(cc, val, evOfCtx(ctx)); if (c === 'A') L.push('Train-level CCF: the members are trains.'); (r.notes || []).forEach(x => L.push(x)); L.push(`Common cause, ${cc.model || 'ALPHA'}${cc.model === 'ALPHA' || !cc.model ? (cc.staggered ? ', staggered testing' : ', non-staggered testing') : ''}, ${cc.k || (cc.members || []).length} of ${(cc.members || []).length} fail, rolled up.`);
      (cc.members || []).forEach(n => L.push(`  component ${n} = ${fmtE(val(n))}`)); (cc.factors || []).forEach(n => L.push(`  factor ${n} = ${fmtE(val(n))}`));
      L.push(`Qt = ${fmtE(r.Qt)}, independent part Q1 = ${fmtE(r.Q1)}; P(at least ${cc.k || (cc.members || []).length} fail with CCF) − P(without) = ${fmtE(v)}`); break; }
    case 'X': { if (Q && ev.sparh) { const r = Q.sparhCalc(ev.sparh); L.push('SPAR-H (NUREG/CR-6883).'); if (r.diag) L.push(`  diagnosis HEP ${fmtE(r.diag.hep)}${r.diag.adjusted ? ' (adjusted for 3 or more negative factors)' : ''}`); if (r.act) L.push(`  action HEP ${fmtE(r.act.hep)}${r.act.adjusted ? ' (adjusted)' : ''}`); if (r.dependent) L.push(`  dependence ${r.level} (condition ${r.condition})`); L.push(`= ${fmtE(r.total)}`); } else L.push(`SPAR-H without a worksheet: stored probability ${fmtE(ev.prob)}.`); break; }
    default: L.push(`Probability ${fmtE(v)}.`);
  }
  if (ev.origCalc) L.push(`SAPHIRE calculation type ${ev.origCalc} is not a known type; the stored probability is used.`);
  return { value: v, formula: L };
}
// Every layer that set an event's data in a solve: model type, marked change sets, assessment changes, flag sets, rules.
// opts: a result's opts ({ case, modelType, extra, flagSets, flags }). Returns [{ layer, by, value }] (value after it).
const sameData = (a, b) => a === b || (!!a && !!b && ['calc', 'prob', 'lambda', 'tau', 'mission', 'udT', 'udV', 'udV2', 'pf', 'gate'].every(k => String(a[k] ?? '') === String(b[k] ?? '')));
function valueSources(project, name, opts) {
  opts = opts || {}; const gm = gateMap(project), out = [];
  const ctxOf = evs => ({ mission: project.mission, hazardG: hazardG(project), events: evs });
  let ev = project.events;
  const note = (layer, by, evs) => out.push({ layer, by, value: evs[name] && !evs[name].gate ? eventProb(evs[name], ctxOf(evs)) : null, calc: evs[name] ? evs[name].calc : '', pf: evs[name] ? evs[name].pf : '' });
  if (project.events[name]) note('Data entered', '', ev);
  if (opts.modelType && opts.modelType !== 'RANDOM') { const m = modelTypeEvents(ev, opts.modelType); if (!sameData(m[name], ev[name])) note('Model type data', opts.modelType, m); ev = m; }
  const step = (sets, layer) => { for (const cs of sets) { const r = applyChangeSets(ev, [cs], gm); if (r.affected[name]) { note(layer, cs.name, r.events); } ev = r.events; } };
  if (opts.case === 'current') step(markedSets(project), 'Change set (current case)');
  if (opts.extra && opts.extra.length) step(opts.extra, 'Assessment');
  const fs = (opts.flagSets || []).map(f => project.changeSets && project.changeSets[f]).filter(Boolean); step(fs, 'Flag set');
  if (opts.flags && opts.flags[name]) { const r = applyChangeSets(ev, [{ name: 'rule', singles: [{ event: name, calc: opts.flags[name] }] }], gm); note('Linkage rule (dynamic flag set)', '', r.events); }
  return out;
}
// Logic paths from a top to an event: [{ gates: [{ name, type }], negated }]; limit paths, follows gates of all trees.
function pathsTo(project, top, name, limit) {
  const gm = gateMap(project), out = []; limit = limit || 6;
  const walk = (ref, path, neg, depth) => {
    if (out.length >= limit || depth > 80) return;
    let n = ref, comp = false; if (n[0] === '/') { comp = true; n = n.slice(1); } const dev = n[0] === DEV; if (dev) n = n.slice(1);
    const g = !dev && gm[n] && gm[n].type !== 'TRAN' ? gm[n] : null;
    const negHere = neg !== comp;
    if (!g) { if (n === name) out.push({ gates: path, negated: negHere }); return; }
    if (path.some(p => p.name === n)) return;
    const t = String(g.type).toUpperCase(), flip = t === 'NOR' || t === 'NAND';
    const step = path.concat([{ name: n, type: t === 'NM' ? `${g.k || 1}/${(g.inputs || []).length}` : t, tree: g.tree }]);
    for (const i of g.inputs || []) walk(i, step, flip ? !negHere : negHere, depth + 1);
  };
  walk(top, [], false, 0);
  return out;
}
// Everything known about one cut set of a result: { set, value, share, literals: [...], rules, partition, sequences }.
function explainCutSet(project, r, i) {
  const set = r.cutSets[i], value = r.quant.csValues[i];
  const res = { set, value, share: r.quant.value > 0 ? value / r.quant.value : null, literals: [], rules: null, partition: null, sequences: null };
  let src = r, idx = i;
  if (r.kind === 'es') {   // an end state cut set comes from one or more sequences: explain it through the first
    const rs = (r.from && r.from.get(set.join(SEP))) || [];
    res.sequences = rs.map(x => x.name);
    if (rs.length) { src = rs[0]; idx = src.cutSets.findIndex(c => c.join(SEP) === set.join(SEP)); }
  }
  const look = probLookup(src.events, src.ctx);   // 0.3.44: the values of the sequence the cut set came from
  const gm = gateMap(project);
  for (const lit of set) {
    const n = base(lit), ev = src.events[n], v = look(lit);
    const ex = explainEvent(ev, src.ctx);
    const L = { lit, name: n, desc: (project.events[n] || {}).desc || '', value: v.value, freq: v.freq, complement: lit[0] === '/', formula: ex.formula, sources: valueSources(project, n, src.opts || {}), origin: [] };
    if (src.kind === 'ft') pathsTo(project, src.name, n, 4).filter(p => p.negated === L.complement).forEach(p => L.origin.push({ text: `Fault tree ${src.name}`, path: p.gates }));
    else if (src.kind === 'seq') {
      const sq = src.seq;
      if (n === sq.ie) L.origin.push({ text: `Initiating event of event tree ${(sq.trees || [sq.tree])[0]}` });
      for (const t of sq.tops || []) {
        const pf = String((src.events[t.ft] && src.events[t.ft].pf) || '').toUpperCase(), hasLogic = !!gm[t.ft];
        const sub = t.ft !== t.top ? ` (substituted for ${t.top})` : '';
        if (t.d < 0) {
          if ((pf === 'X' || pf === 'Y' || !hasLogic) && n === t.ft && !L.complement) L.origin.push({ text: `Top ${t.ft}${sub} failed, used as a developed event${pf ? ' (process flag ' + pf + ')' : ''}` });
          else if (hasLogic && pf !== 'X' && pf !== 'Y') pathsTo(project, t.ft, n, 3).filter(p => p.negated === L.complement).forEach(p => L.origin.push({ text: `Top ${t.ft}${sub} failed`, path: p.gates }));
        } else {
          if (pf === 'I' && hasLogic) pathsTo(project, t.ft, n, 3).filter(p => p.negated !== L.complement).forEach(p => L.origin.push({ text: `Top ${t.ft}${sub} succeeded (process flag I: complement of its logic)`, path: p.gates }));
          else if ((pf === 'W' || pf === 'Y' || !hasLogic) && n === t.ft && L.complement) L.origin.push({ text: `Top ${t.ft}${sub} succeeded: 1 − developed event${pf ? ' (process flag ' + pf + ')' : ''}` });
        }
      }
    }
    if (!L.origin.length) L.origin.push({ text: src.ruleTrace && (src.ruleTrace[idx] || []).some(t => t.actions.some(a => a.includes(n))) ? 'Added by a post-processing rule (below)' : 'Not found in the logic as solved (it may have been added by a rule or a hand edit)' });
    res.literals.push(L);
  }
  if (src.ruleTrace && idx >= 0) res.rules = src.ruleTrace[idx] || [];
  if (src.partition && idx >= 0) res.partition = { endState: src.partition[idx], trace: (src.partTrace && src.partTrace[idx]) || [] };
  if (src.kind === 'seq') res.deleteTerm = src.deleteTerm || [];
  return res;
}

// ── KUREAS-QUANT model of the logic, for an exact value with no truncation ──────
// Event values are the solve's point values; house events and gates set by flag sets keep their flags. A sequence's
// successful tops are complements of their logic (exact), whatever their process flags; its initiating event
// frequency is factored out.
function quantModel(project, events, ctx) {
  const gm = gateMap(project), gates = {}, evs = {}, RAW = '\u0001raw:';
  const houseOf = n => { const e = events[n]; return e && e.gate && HOUSE.has(e.calc) ? 'J\u0003' + e.calc : null; };
  const ref = i => { let neg = i[0] === '/', n = neg ? i.slice(1) : i; if (n[0] === DEV) return (neg ? '/' : '') + RAW + n.slice(1); const hs = houseOf(n); return (neg ? '/' : '') + (hs || n); };
  for (const [n, g] of Object.entries(gm)) {
    if (g.type === 'TRAN') { gates[n] = { type: 'OR', inputs: [], unresolved: `Transfer ${n}: no fault tree; FALSE.`, name: n }; continue; }
    const t = String(g.type).toUpperCase();
    gates[n] = { type: t === 'NM' || /^\d+\/\d+$/.test(t) ? 'KOFN' : t === 'TBL' ? 'OR' : t, k: +g.k || +(t.split('/')[0]) || 1, inputs: (g.inputs || []).map(ref), name: n };
  }
  evs['J\u0003T'] = { model: 'true' }; evs['J\u0003F'] = { model: 'false' }; evs['J\u0003I'] = { model: 'ignore' };
  const add = n => { if (evs[n]) return; const e = events[n]; if (!e || e.gate) { evs[n] = { model: 'prob', params: { p: 1 } }; return; } const c = String(e.calc).toUpperCase(); evs[n] = TRUE_LIKE.has(c) ? { model: 'true' } : c === 'F' ? { model: 'false' } : c === 'I' ? { model: 'ignore' } : { model: 'prob', params: { p: Math.max(0, Math.min(1, eventProb(e, ctx))) } }; };
  Object.values(gates).forEach(g => g.inputs.forEach(i => { const b = i.replace(/^\//, '').replace(RAW, ''); if (!gates[b] && !b.startsWith('J\u0003')) add(b); }));
  Object.keys(events).forEach(add);
  return { model: { gates, events: evs }, ref };
}
function exactValue(project, target, events, ctx) {
  if (!Q) return { p: null, note: 'KUREAS-QUANT is not loaded.' };
  const { model, ref } = quantModel(project, events, ctx);
  let tgt = target, freq = 1;
  if (target.and) { const ins = []; for (const i of target.and) { const e = events[base(i)]; if (isFreq(e) && i[0] !== '/') freq *= eventProb(e, ctx); else ins.push(ref(i)); } tgt = ins.length ? { and: ins } : null; }
  else tgt = ref(target);
  if (tgt === null) return { p: freq, nodes: 0 };
  try {
    const r = Q.solve(model, tgt, { method: 'logic', logicCutSets: false, ccf: { detect: false } });
    if (r.quant.exact === null || r.quant.exact === undefined) return { p: null, note: 'The logic BDD exceeded its size limit, so no exact value is available.' };
    return { p: freq * r.quant.exact, nodes: r.stats.logicBdd ? r.stats.logicBdd.nodes : null };
  } catch (e) { return { p: null, note: 'Exact value not available: ' + e.message }; }
}
// Truncation study: the same solve at the truncation and at 1, 2, 3 decades below, and the exact value of the logic
// (no truncation) where KUREAS-QUANT's logic BDD fits. target: { kind: 'ft', name } | { kind: 'seq', seq } | { kind: 'es', name }.
// 0.3.18: the analysis truncation T and one decade either side (T x 10 and T / 10), compared; a time budget set by the
// user (default 180 s since 0.3.19) bounds the whole study, stopping a solve that runs past it. hooks: { tick(label) -> Promise,
// cancelled() }. rows are listed from the highest truncation to the lowest; change is relative to the value at T.
async function truncationStudy(project, target, opts, studyOpts, hooks) {
  opts = Object.assign({}, opts); studyOpts = studyOpts || {}; hooks = hooks || {};
  const tick = hooks.tick || (() => Promise.resolve()), stop = hooks.cancelled || (() => false);
  const T = +opts.truncation > 0 ? +opts.truncation : 0, budget = Math.max(1, +studyOpts.seconds || 180) * 1000, t0 = Date.now(), deadline = t0 + budget;
  const order = T ? [T, T * 10, T / 10].filter(x => x < 1) : [0];
  const over = () => Date.now() > deadline;
  const E1 = r => ({ value: r.quant.value, count: r.cutSets.length, r });
  // 0.3.44: target { kind: 'es', name: '*', tree?, label } is a gather of all sequences (or one event tree's) and
  // { kind: 'es', names: [...], label } an end state group; before, a gather was looked up as an end state named by its label
  const esOf = target.names || target.name, inTree = q => !target.tree || q.tree === target.tree;
  const inEs = r => target.name === '*' || (target.names || [target.name]).some(n => r.partition ? r.partition.includes(n) : r.seq.es === n);
  const esOpts = o => target.label ? Object.assign({}, o, { label: target.label }) : o;
  const solveAt = async tr => { const o = Object.assign({}, opts, { truncation: tr, deadline, seqCache: new Map() });
    if (target.kind === 'ft') return E1(solveFaultTree(project, target.name, o));
    if (target.kind === 'seq') return E1(solveSequence(project, target.seq, o));
    const seqs = [], all = allSequences(project).filter(inTree); let last = Date.now();
    for (let k = 0; k < all.length; k++) {
      if (stop()) throw Object.assign(new Error('Cancelled.'), { cancelled: true });
      if (over()) throw Object.assign(new Error('The time budget ran out.'), { budget: true });
      seqs.push(solveSequence(project, all[k], o));
      if (Date.now() - last > 80) { last = Date.now(); await tick(`Truncation ${fmtE(tr)}: sequence ${k + 1} of ${all.length}`); }
    }
    const r = solveEndState(project, esOf, esOpts(o), seqs); return { value: r.quant.value, count: r.cutSets.length, seqs }; };
  const rows = [], notes = []; let cancelled = false;
  for (const tr of order) {
    if (stop()) { cancelled = true; notes.push('Stopped before the end.'); break; }
    if (over()) { notes.push(`Not solved at ${fmtE(tr)}: the ${Math.round(budget / 1000)} s budget was used.`); rows.push({ truncation: tr, skipped: true }); continue; }
    await tick(`Solving at truncation ${fmtE(tr)}${tr === T ? ' (the analysis truncation)' : tr > T ? ' (one decade higher)' : ' (one decade lower)'}`);
    const s0 = Date.now(), ru = studyOpts.reuse;
    if (ru && ru.truncation === tr) { rows.push({ truncation: tr, value: ru.value, count: ru.count, ms: 0, reused: true, last: { seqs: ru.seqs } }); continue; }   // the result being studied, already solved at T
    try { const x = await solveAt(tr); rows.push({ truncation: tr, value: x.value, count: x.count, ms: Date.now() - s0, last: x }); }
    catch (e) {
      if (e.cancelled) { cancelled = true; notes.push('Stopped before the end.'); break; }
      notes.push(e.budget ? `The solve at ${fmtE(tr)} stopped after ${((Date.now() - s0) / 1000).toFixed(0)} s: the ${Math.round(budget / 1000)} s budget ran out. Raise the budget to complete it.` : `At truncation ${fmtE(tr)}: ${e.message}`);
      rows.push({ truncation: tr, skipped: true, ms: Date.now() - s0 });
    }
  }
  rows.sort((a, b) => b.truncation - a.truncation);
  const at = rows.find(r => r.truncation === T && !r.skipped), lo = rows.find(r => r.truncation < T && !r.skipped), hi = rows.find(r => r.truncation > T && !r.skipped);
  rows.forEach(r => { if (!r.skipped && at && r !== at) r.change = at.value > 0 ? (r.value - at.value) / at.value : null; });
  const done = rows.filter(r => !r.skipped);
  // exact reference
  let exact = null; const exNotes = [];
  const evs = caseEvents(project, opts.case || 'base', null, opts);
  const hasRules = (txt) => !!compiled(txt);
  if (cancelled || over() || !done.length) exNotes.push(cancelled ? 'The exact value was not computed (stopped).' : !done.length ? 'The exact value was not computed: no level was solved.' : 'The exact value was not computed: the time budget was used.');
  else if (target.kind === 'ft') {
    const ft = project.faultTrees[target.name] || Object.values(project.faultTrees).find(t => t.gates && t.gates[target.name]) || {};
    const e2 = caseEvents(project, opts.case || 'base', ft.flagSet, opts); const c2 = makeCtx(project, e2, opts);
    exact = exactValue(project, target.name, e2, c2);
    if (hasRules(ft.post) || hasRules(project.rules && project.rules.ftPost)) exNotes.push('The exact value does not include post-processing rules.');
    if (opts.method !== 'bdd') exNotes.push('The cut set value is a min cut upper bound or rare event sum, so it can be slightly above the exact value even with no truncation.');
  } else {
    const lowest = done[done.length - 1];
    const seqs = target.kind === 'seq' ? [target.seq] : (lowest && lowest.last.seqs ? lowest.last.seqs.filter(inEs).map(r => r.seq) : []);
    if (target.kind === 'es' && !target.names && target.name !== '*' && lowest && lowest.last.seqs.some(r => r.partition && r.partition.includes(target.name) && r.partition.some(x => x !== target.name))) exNotes.push('Some sequences are split between end states by partition rules; the exact value counts their whole frequency.');
    let sum = 0, ok = true;
    for (const sq of seqs) {
      if (over()) { ok = false; exNotes.push('The exact value was not computed: the time budget was used.'); break; }
      const e2 = caseEvents(project, opts.case || 'base', null, Object.assign({}, opts, { flagSets: sq.flagSets || [], flags: sq.flags || {} })); const c2 = makeCtx(project, e2, opts);
      const gm = gateMap(project), ins = sq.ie ? [sq.ie] : [];
      for (const t of sq.tops || []) { const pf = String((e2[t.ft] && e2[t.ft].pf) || '').toUpperCase(); const dev = pf === 'X' || pf === 'Y' || !gm[t.ft]; if (t.d < 0) ins.push(dev ? DEV + t.ft : t.ft); else if (opts.successMode !== 'ignore') ins.push('/' + (dev ? DEV + t.ft : t.ft)); }
      const x = exactValue(project, { and: ins }, e2, c2);
      if (x.p === null) { ok = false; exNotes.push(x.note); break; }
      sum += x.p;
    }
    exact = ok ? { p: sum } : { p: null };
    exNotes.push('The exact value treats successful tops as complements of their logic; the cut sets use the delete term, which slightly overstates the frequency, so part of any difference comes from it.');
    if (seqs.some(sq => hasRules((project.eventTrees[sq.tree] || {}).post) || hasRules(((project.seqRules || {})[sq.tree + '|' + sq.name] || {}).post)) || hasRules(project.rules && project.rules.etPost)) exNotes.push('The exact value does not include post-processing rules.');
  }
  if (exact && exact.note) exNotes.unshift(exact.note);
  // Like for like: with post-processing rules, the cut set value without them at the analysis truncation
  let noRules = null;
  if (exact && exact.p !== null && done.length && !over() && exNotes.some(n => /post-processing rules/.test(n))) {
    try { const o2 = Object.assign({}, opts, { truncation: T, noRules: true, deadline });
      noRules = target.kind === 'ft' ? solveFaultTree(project, target.name, o2).quant.value : target.kind === 'seq' ? solveSequence(project, target.seq, o2).quant.value : (() => { o2.seqCache = new Map(); const sq = allSequences(project).filter(inTree).map(s => solveSequence(project, s, o2)); return solveEndState(project, esOf, esOpts(o2), sq).quant.value; })(); }
    catch (e) { noRules = null; }
  }
  // verdict: the three results compared (0.3.18)
  const pc = x => Math.abs(x) < 5e-5 ? '0.00%' : (x >= 0 ? '+' : '') + (100 * x).toFixed(2) + '%';
  let verdict = '';
  if (at) {
    verdict = `At the analysis truncation ${fmtE(T)} the result is ${fmtE(at.value)} (${at.count.toLocaleString()} cut sets).`;
    if (hi) verdict += ` One decade higher (${fmtE(hi.truncation)}): ${fmtE(hi.value)}, ${pc(hi.change || 0)}.`;
    if (lo) verdict += ` One decade lower (${fmtE(lo.truncation)}): ${fmtE(lo.value)}, ${pc(lo.change || 0)}.`;
    if (lo && lo.change !== null && lo.change !== undefined) verdict += Math.abs(lo.change) < 0.05 ? ' Lowering the truncation by a decade changes the result by less than 5%: the analysis truncation is adequate.' : ' Lowering the truncation by a decade changes the result by 5% or more: a lower truncation is advisable.';
    else verdict += ' The lower decade was not solved, so convergence cannot be judged; raise the time budget.';
    if (hi && lo && hi.change !== null && lo.change !== null && hi.value > 0) { const up = Math.abs(hi.change), dn = Math.abs(lo.change); if (up > 0 && dn > 0) verdict += ` Per decade the change went from ${(100 * up).toFixed(2)}% (above) to ${(100 * dn).toFixed(2)}% (below).`; }
  } else if (done.length) verdict = 'The analysis truncation was not solved within the budget.';
  const first = at || done[0];
  if (exact && exact.p !== null && first) {
    if (noRules !== null) verdict += ` The exact value of the logic is ${fmtE(exact.p)}. Without post-processing rules the cut sets give ${fmtE(noRules)} at the analysis truncation, ${(100 * (noRules - exact.p) / exact.p).toFixed(2)}% from it; the rules then bring the result to ${fmtE(first.value)}.`;
    else verdict += ` The exact value of the logic is ${fmtE(exact.p)}; the result at the analysis truncation is ${pc((first.value - exact.p) / exact.p)} from it.`;
  }
  rows.forEach(r => { delete r.last; });
  return { rows, exact: exact ? exact.p : null, noRules, exactNotes: exNotes, notes, verdict, truncation: T, seconds: budget / 1000, elapsed: (Date.now() - t0) / 1000, cancelled };
}

// ── Parts: cut sets re-quantified with other event values (uncertainty on assessments, sensitivity) ──────
// A part: { cutSets, events, ctx, method }. partEval(part, baseEvents) -> f(over: Map name -> value) -> value. An event
// the part holds with other data than the base (a flag set, an assessment change) keeps the part's value; others take
// the override. Compound and CCF events are recomputed from their inputs.

// partValues(part, baseEvents) -> f(over) -> valueOf(name) -> { value, freq }. over.cap (0.3.44): seismic capacity
// factors, Map name -> z; a seismic fragility event (G or H with βR, βU) then has its median capacity × z at the part's
// own g-level, so one draw of a component's capacity serves every seismic bin, whatever flag set gives the bin its level.
const isSeismicEv = e => !!e && !e.gate && (e.calc === 'G' || e.calc === 'H') && String(e.udT || '').toUpperCase() === 'S';
function partValues(part, baseEvents) {
  const look = probLookup(part.events, part.ctx), meta = new Map();   // what each event is, worked out once
  const metaOf = n => { let m = meta.get(n); if (!m) { const e = part.events[n]; meta.set(n, m = { e, seis: isSeismicEv(e), derived: !!e && isDerivedEv(e), freq: !!e && isFreq(e), fixed: !sameData(e, baseEvents[n]) }); } return m; };
  return over => {
    const cache = new Map(), cap = over && over.cap;
    const valueOf = n => {
      let v = cache.get(n); if (v) return v;
      const m = metaOf(n);
      if (cap && m.seis && cap.has(n)) { const sp = seismicParts(m.e, part.ctx); v = sp.error ? look(n) : { value: normCdf(Math.log(sp.g / (sp.a * cap.get(n))) / sp.betaR), freq: false }; }
      else if (m.derived && !m.fixed) { cache.set(n, { value: 0, freq: false }); const x = eventProb(m.e, Object.assign({}, part.ctx, { val: k => valueOf(k).value })); v = { value: x, freq: m.freq }; }
      else if (over && !m.fixed && over.has(n)) v = { value: over.get(n), freq: m.freq };
      else v = look(n);
      cache.set(n, v); return v;
    };
    return valueOf;
  };
}
function partEval(part, baseEvents) {
  const ev = evaluator(part.cutSets, part.method), vo = partValues(part, baseEvents);
  return over => ev(vo(over));
}
// Cut sets by the initiating event frequencies they hold: acc key -> { f, lg = Σ ln(1 − p) }.
function groupLogs(cutSets, look, acc) {
  for (const c of cutSets) { let p = 1, f = 1, key = ''; for (const l of c) { const v = look(l); if (v.freq) { f *= v.value; key += l + '*'; } else p *= v.value; }
    const g = acc.get(key); if (g) g.lg += Math.log1p(-Math.min(1, p)); else acc.set(key, { f, lg: Math.log1p(-Math.min(1, p)) }); }
  return acc;
}
// Each part's cut sets without those an earlier part already holds (by initiator, a cut set counts once).
function uniqueSets(parts) { const seen = new Set(); return parts.map(p => p.cutSets.filter(c => { const k = c.join(SEP); if (seen.has(k)) return false; seen.add(k); return true; })); }
// The measure of a list of parts as one function of the event values (0.3.44), on the basis of the end state value:
// 'sum-seq' (each part by its own method, added) or 'by-initiator' (frequency × (1 − ∏(1 − p)) over each initiator's cut
// sets from all the parts). Parts with the same event table share one set of values per evaluation.
function partsTotal(parts, baseEvents, basis) {
  const tabs = new Map(), tab = parts.map(p => { let t = tabs.get(p.events); if (!t) tabs.set(p.events, t = { make: partValues(p, baseEvents), cur: null }); return t; });
  const lit = vo => l => { const v = vo(base(l)); return l[0] === '/' ? { value: 1 - Math.min(1, v.value), freq: false } : v; };
  if (basis === 'by-initiator') { const uniq = uniqueSets(parts);
    return over => { tabs.forEach(t => { t.cur = lit(t.make(over)); }); const acc = new Map(); for (let i = 0; i < parts.length; i++) groupLogs(uniq[i], tab[i].cur, acc); let s = 0; for (const g of acc.values()) s += g.f * -Math.expm1(g.lg); return s; }; }
  const evs = parts.map(p => evaluator(p.cutSets, p.method));
  return over => { tabs.forEach(t => { t.cur = t.make(over); }); let s = 0; for (let i = 0; i < parts.length; i++) s += evs[i](tab[i].cur); return s; };
}
// Importance over parts (0.3.44; the rows of importance()): the measure re-quantified with the event at 1 and at 0 in
// every part, each part otherwise at its own event values. Only the parts that hold the event are evaluated again.
function importanceParts(parts, method, basis) {
  const byInit = basis === 'by-initiator', looks = parts.map(p => probLookup(p.events, p.ctx));
  const seen = new Set(), uniq = [], holders = new Map(), count = new Map();
  parts.forEach((p, i) => { const u = []; for (const c of p.cutSets) { const k = c.join(SEP), first = !seen.has(k); if (first) { seen.add(k); u.push(c); }
    for (const l of c) { const b = base(l); let hs = holders.get(b); if (!hs) holders.set(b, hs = { first: i, parts: new Set() }); hs.parts.add(i); if (first) count.set(b, (count.get(b) || 0) + 1); } } uniq.push(u); });
  let P = 0, delta;
  if (!byInit) {
    const evs = parts.map(p => evaluator(p.cutSets, p.method || method)), Pi = parts.map((p, i) => evs[i](looks[i])); for (const x of Pi) P += x;
    delta = (n, x) => { let d = 0; for (const i of holders.get(n).parts) d += evs[i](m => m === n ? { value: x, freq: false } : looks[i](m)) - Pi[i]; return d; };
  } else {
    const G = parts.map((p, i) => groupLogs(uniq[i], looks[i], new Map())), keyParts = new Map(), fOf = new Map();
    G.forEach((g, i) => g.forEach((o, key) => { if (!keyParts.has(key)) { keyParts.set(key, []); fOf.set(key, o.f); } keyParts.get(key).push(i); }));
    const valOf = (key, alt) => { let lg = 0; for (const j of keyParts.get(key)) { const o = (alt && alt.has(j) ? alt.get(j) : G[j]).get(key); if (o) lg += o.lg; } return fOf.get(key) * -Math.expm1(lg); };
    for (const key of keyParts.keys()) P += valOf(key);
    delta = (n, x) => { const alt = new Map(), keys = new Set();
      for (const i of holders.get(n).parts) { alt.set(i, groupLogs(uniq[i], l => base(l) !== n ? looks[i](l) : { value: l[0] === '/' ? 1 - x : x, freq: false }, new Map())); for (const key of G[i].keys()) keys.add(key); }
      let d = 0; for (const key of keys) d += valOf(key, alt) - valOf(key); return d; };
  }
  if (!(P > 0)) return [];
  const rows = [];
  for (const [n, hs] of holders) {
    const v = looks[hs.first](n);
    if (v.freq) { rows.push({ name: n, prob: v.value, fv: null, rir: null, rrr: null, birnbaum: null, count: count.get(n) || 0, freq: true }); continue; }
    const d1 = delta(n, 1), d0 = delta(n, 0), P0 = P + d0;
    rows.push({ name: n, prob: v.value, fv: -d0 / P, rir: (P + d1) / P, rrr: P0 > P * 1e-12 ? P / P0 : Infinity, birnbaum: d1 - d0, count: count.get(n) || 0 });
  }
  rows.sort((a, b) => (b.fv ?? -1) - (a.fv ?? -1));
  return rows;
}
// The importance rows of a result: an end state (or group) through its parts, anything else from its cut sets.
function resultImportance(r, method) { return r.kind === 'es' && r.partList && r.partList.length && !r.edited ? importanceParts(r.partList, method || r.method, r.basis) : importance(r.cutSets, r.events, r.ctx, method || r.method); }
// Monte Carlo over parts (0.3.44; the result of uncertainty() plus point, the sampled function at the point values):
// each part keeps the events its flag sets changed, and one draw of a shared event serves every part. o: { case,
// modelType, basis }.
function uncertaintyParts(project, parts, o, mc) {
  o = o || {}; mc = mc || {};
  const baseEvents = caseEvents(project, o.case || 'base', null, { modelType: o.modelType });
  const ctx = { mission: project.mission, hazardG: hazardG(project), events: baseEvents };
  const N = Math.max(10, Math.min(1e6, mc.samples | 0 || 10000)), r = rng(mc.seed || 1234);
  const plan = samplePlan(baseEvents, partNames(parts), ctx), total = partsTotal(parts, baseEvents, o.basis);
  const point = total(null), out = new Float64Array(N);
  for (let t = 0; t < N; t++) out[t] = total(plan.draw(r));
  return Object.assign(summary(out), { samples: out, point, basis: o.basis === 'by-initiator' ? 'by-initiator' : 'sum-seq', sampled: plan.size });
}
// The base events a set of parts depends on (cut set events and the inputs of compound / CCF events).
function partNames(parts) {
  const want = new Set();
  for (const p of parts) for (const c of p.cutSets) for (const l of c) want.add(base(l));
  const stack = [...want];
  while (stack.length) { const n = stack.pop(); for (const p of parts) for (const i of inputsOf(p.events[n])) if (!want.has(i)) { want.add(i); stack.push(i); } }
  return [...want];
}
// One sampling plan for base events: draw(r) -> Map name -> value for the events that have a distribution.
function samplePlan(baseEvents, names, ctx) {
  const plan = [], seis = [];
  for (const n of names) {
    const ev = baseEvents[n]; if (!ev || ev.gate || isDerivedEv(ev) || HOUSE.has(String(ev.calc)) || TRUE_LIKE.has(String(ev.calc))) continue;
    if (isSeismicEv(ev)) { const bU = +ev.udV2 || 0; if (bU > 0) seis.push({ n, bU, cls: ev.udC ? 'C:' + ev.udC : null }); continue; }   // 0.3.44: the median capacity is uncertain (βU), as in uncertainty()
    const isLam = describesLambda(ev); const point = eventProb(ev, ctx); const mean = isLam ? +ev.lambda : point;
    const smp = sampler(ev, mean); if (!smp) continue;
    plan.push({ n, smp, cls: ev.udC ? 'C:' + ev.udC : null, toP: isLam ? x => eventProb(Object.assign({}, ev, { lambda: x }), ctx) : x => (isFreq(ev) || ev.calc === 'V' ? x : Math.min(1, x)) });
  }
  const dirs = dirichletGroups(baseEvents, names);
  return { size: plan.length + dirs.length + seis.length, draw: r => { const m = new Map(), shared = new Map(); if (seis.length) { m.cap = new Map(); for (const p of seis) { let z; if (p.cls && shared.has('S' + p.cls)) z = shared.get('S' + p.cls); else { z = normal(r); if (p.cls) shared.set('S' + p.cls, z); } m.cap.set(p.n, Math.exp(p.bU * z)); } } for (const p of plan) { let x; if (p.cls && shared.has(p.cls)) x = shared.get(p.cls); else { x = p.smp(r); if (p.cls) shared.set(p.cls, x); } m.set(p.n, p.toP(x)); }
    for (const d of dirs) dirichletDraw(r, d.a).forEach((x, k) => m.set(d.factors[k], x)); return m; } };
}
const summary = (arr) => { const N = arr.length, s = Float64Array.from(arr).sort(); const pct = q => s[Math.min(N - 1, Math.max(0, Math.round(q * (N - 1))))]; let m = 0; for (const x of arr) m += x; m /= N; let v = 0; for (const x of arr) v += (x - m) ** 2; return { n: N, mean: m, sd: N > 1 ? Math.sqrt(v / (N - 1)) : 0, p05: pct(0.05), p50: pct(0.5), p95: pct(0.95) }; };
// Monte Carlo of several measures from the same samples: groups { key: [parts] } -> { key: Float64Array } (each trial the
// sum of the key's parts). Every key sees the same draws, so differences between keys (CCDP − CDP) are paired.
function mcGroups(baseEvents, ctx, groups, mc) {
  mc = mc || {};
  const N = Math.max(10, Math.min(1e6, mc.samples | 0 || 10000)), r = rng(mc.seed || 1234);
  const all = [].concat(...Object.values(groups));
  const plan = samplePlan(baseEvents, partNames(all), ctx);
  const evals = {}; for (const [k, ps] of Object.entries(groups)) evals[k] = ps.map(p => partEval(p, baseEvents));
  const out = {}; for (const k of Object.keys(groups)) out[k] = new Float64Array(N);
  for (let t = 0; t < N; t++) { const over = plan.draw(r); for (const [k, fs] of Object.entries(evals)) { let s = 0; for (const f of fs) s += f(over); out[k][t] = s; } }
  return { samples: out, n: N, sampled: plan.size };
}
// Parts of a set of sequence results for the chosen end states (the cut sets each sequence assigns to them).
function endStateParts(seqResults, endStates) {
  const want = new Set(endStates), parts = [];
  for (const r of seqResults) {
    const sets = r.partition ? r.cutSets.filter((c, i) => want.has(r.partition[i])) : (want.has(r.seq.es) ? r.cutSets : []);
    if (sets.length) parts.push({ cutSets: sets, events: r.events, ctx: r.ctx, method: r.method });
  }
  return parts;
}
// Uncertainty on an assessment result (from assessCondition or assessInitiator), from paired samples.
function assessUncertainty(project, res, opts, mc) {
  opts = opts || {};
  const baseEvents = caseEvents(project, opts.case || 'base', null, { modelType: opts.modelType });
  const ctx = { mission: project.mission, hazardG: hazardG(project), events: baseEvents };
  const ess = res.endStates;
  if (res.kind === 'condition' || res.kind === 'sdp') {
    const yrs = res.hours / 8760;
    const g = mcGroups(baseEvents, ctx, { nominal: endStateParts(res.nominalSeqs, ess), cond: endStateParts(res.seqs, ess) }, mc);
    const ccdp = g.samples.cond.map(x => x * yrs), cdp = g.samples.nominal.map(x => x * yrs), imp = ccdp.map((x, i) => x - cdp[i]);
    return { kind: 'condition', n: g.n, sampled: g.sampled, ccdp: summary(ccdp), cdp: summary(cdp), importance: summary(imp), samples: { ccdp, cdp, importance: imp }, running: running(imp) };
  }
  const g = mcGroups(baseEvents, ctx, { ccdp: endStateParts(res.seqs, ess) }, mc);
  return { kind: 'initiator', n: g.n, sampled: g.sampled, ccdp: summary(g.samples.ccdp), samples: { ccdp: g.samples.ccdp }, running: running(g.samples.ccdp) };
}
// Running mean and its 95% interval at up to 60 points (convergence plot).
function running(arr) { const N = arr.length, pts = []; let s = 0, s2 = 0; const step = Math.max(1, Math.floor(N / 60)); for (let i = 0; i < N; i++) { s += arr[i]; s2 += arr[i] * arr[i]; if ((i + 1) % step === 0 || i === N - 1) { const n = i + 1, m = s / n, v = n > 1 ? Math.max(0, (s2 - n * m * m) / (n - 1)) : 0; pts.push({ n, mean: m, half: 1.96 * Math.sqrt(v / n) }); } } return pts; }

// ── Sensitivity ──────────────────────────────────────────────────────────────
// An event's value with its parameter scaled: λ for calculation types 3, 5 and 7, the probability (or frequency)
// otherwise; a probability is limited to 1.
function scaledValue(ev, f, ctx) {
  if (!ev || ev.gate) return null;
  if (describesLambda(ev)) return eventProb(Object.assign({}, ev, { lambda: (+ev.lambda || 0) * f }), ctx);
  const v = eventProb(ev, ctx) * f; return isFreq(ev) || ev.calc === 'V' ? v : Math.min(1, v);
}
// Value of the measure with one event at each factor (fast: the cut sets re-quantified).
function sweep(parts, baseEvents, ctx, name, factors) {
  const fs = parts.map(p => partEval(p, baseEvents));
  const ev = baseEvents[name];
  return factors.map(f => { const v = scaledValue(ev, f, ctx); const over = new Map([[name, v]]); return { factor: f, input: v, value: fs.reduce((s, g) => s + g(over), 0) }; });
}
// The same, each point solved again with the event changed (captures truncation and rule effects; slower).
function sweepResolve(project, measure, opts, name, factors) {
  const ev = caseEvents(project, opts.case || 'base', null, opts)[name], ctx = { mission: project.mission, hazardG: hazardG(project), events: project.events };
  return factors.map(f => {
    const v = scaledValue(ev, f, ctx); const ch = { name: 'SWEEP', singles: [describesLambda(ev) ? { event: name, lambda: (+ev.lambda || 0) * f } : { event: name, calc: isFreq(ev) ? '1' : (ev.calc === 'V' ? 'V' : '1'), prob: v }] };
    const o = Object.assign({}, opts, { extra: (opts.extra || []).concat([ch]) });
    return { factor: f, input: v, value: measureValue(project, measure, o) };
  });
}
// measure: { kind: 'ft', name } | { kind: 'es', names: [...] }
function measureValue(project, measure, opts) {
  if (measure.kind === 'ft') return solveFaultTree(project, measure.name, opts).quant.value;
  const seqs = solveAll(project, opts);
  return measure.names.reduce((s, es) => s + solveEndState(project, es, opts, seqs).quant.value, 0);
}
function measureParts(project, measure, opts) {
  if (measure.kind === 'ft') { const r = solveFaultTree(project, measure.name, opts); return { parts: [{ cutSets: r.cutSets, events: r.events, ctx: r.ctx, method: r.method }], value: r.quant.value }; }
  const seqs = solveAll(project, opts);
  const value = measure.names.reduce((s, es) => s + solveEndState(project, es, opts, seqs).quant.value, 0);
  return { parts: endStateParts(seqs, measure.names), value, seqs };
}
// Tornado: the measure with each of the most important events at a low and a high value. range: 'uncertainty' (5th and
// 95th percentiles of its distribution; events without one use the factor) or 'factor' (÷F and ×F).
function tornado(parts, baseEvents, ctx, opts) {
  opts = opts || {}; const F = +opts.factor > 1 ? +opts.factor : 10, N = opts.top || 10;
  const fs = parts.map(p => partEval(p, baseEvents)), total = over => fs.reduce((s, g) => s + g(over), 0);
  const P = total(null); if (!(P > 0)) return { base: P, rows: [] };
  const names = partNames(parts).filter(n => baseEvents[n] && !baseEvents[n].gate && !HOUSE.has(String(baseEvents[n].calc)) && !TRUE_LIKE.has(String(baseEvents[n].calc)) && !isDerivedEv(baseEvents[n]));
  // rank by Fussell-Vesely (the measure with the event at 0)
  const ranked = names.map(n => ({ n, fv: (P - total(new Map([[n, 0]]))) / P })).filter(x => x.fv > 1e-9 || isFreq(baseEvents[x.n])).sort((a, b) => b.fv - a.fv).slice(0, N);
  const r = rng(opts.seed || 99);
  const rows = ranked.map(({ n, fv }) => {
    const ev = baseEvents[n], point = eventProb(ev, ctx);
    let lo, hi, how;
    const isLam = describesLambda(ev), smp = opts.range === 'uncertainty' ? sampler(ev, isLam ? +ev.lambda : point) : null;
    if (smp) { const xs = Array.from({ length: 4000 }, () => smp(r)).sort((a, b) => a - b); const toP = x => isLam ? eventProb(Object.assign({}, ev, { lambda: x }), ctx) : (isFreq(ev) || ev.calc === 'V' ? x : Math.min(1, x)); lo = toP(xs[200]); hi = toP(xs[3800]); how = '5th–95th percentile'; }
    else { lo = scaledValue(ev, 1 / F, ctx); hi = scaledValue(ev, F, ctx); how = `÷${F} / ×${F}`; }
    const vLo = total(new Map([[n, lo]])), vHi = total(new Map([[n, hi]]));
    return { name: n, fv, point, lo, hi, vLo, vHi, how, swing: Math.abs(vHi - vLo) };
  }).sort((a, b) => b.swing - a.swing);
  return { base: P, rows };
}

// ── Lists: which items are used, and how basic events are grouped (0.3.2) ─────────────────────────────────
// usageIndex(P) -> { events: Set, faultTrees: { name: { used, top, transferred, sub, rules } }, eventTrees: { name: { used,
// main, sub, rules } }, endStates: Set }. An event is used when the logic, an event tree (initiator or top), a rule or
// a used derived event (compound, CCF, convolution) names it.
function ruleTexts(P) {
  const t = []; const r = P.rules || {}; ['link', 'ftPost', 'etPost', 'part'].forEach(k => t.push(r[k] || ''));
  Object.values(P.faultTrees || {}).forEach(f => t.push(f.post || '')); Object.values(P.eventTrees || {}).forEach(e => t.push(e.link || '', e.post || '', e.part || ''));
  Object.values(P.seqRules || {}).forEach(x => t.push(x.post || '', x.part || ''));
  return t.join('\n').replace(/^\s*\|.*$/gm, '');
}
function usageIndex(P) {
  const words = new Set((ruleTexts(P).toUpperCase().match(/[A-Z0-9_\-<>\.]+/g) || []));
  const gm = gateMap(P), used = new Set(), esUsed = new Set(), ftRef = {}, etRef = {};
  const mark = n => used.add(String(n).replace(/^\//, ''));
  for (const g of Object.values(gm)) (g.inputs || []).forEach(mark);
  const tops = new Set(), subs = new Set();
  for (const et of Object.values(P.eventTrees || {})) {
    if (et.ie) mark(et.ie);
    (et.tops || []).forEach(t => { tops.add(t.name); mark(t.name); });
    const walk = nd => { if (!nd) return; if (nd.subUp) subs.add(nd.subUp); if (nd.subDown) subs.add(nd.subDown); if (!nd.leaf) { walk(nd.up); walk(nd.down); } };
    walk(et.root);
    sequencesOf(et).forEach(s => { const es = s.leaf.es; if (!es) return; if (s.leaf.xfer) etRef[es] = true; else esUsed.add(es); });
  }
  Object.values(P.events || {}).forEach(e => { if (words.has(e.name)) used.add(e.name); });
  // inputs of used derived events, followed
  const stack = [...used];
  while (stack.length) { const n = stack.pop(); for (const i of inputsOf((P.events || {})[n])) if (!used.has(i)) { used.add(i); stack.push(i); } }
  Object.values(P.events || {}).forEach(e => { if (used.has(e.name) && (e.calc === 'S' || e.calc === 'E')) { const t = e.ft || e.name; if (e.calc === 'S') ftRef[t] = true; else esUsed.add(t); } });
  Object.keys(P.endStates || {}).forEach(n => { if (words.has(n)) esUsed.add(n); });
  const faultTrees = {};
  for (const ft of Object.values(P.faultTrees || {})) {
    let transferred = false;
    for (const o of Object.values(P.faultTrees)) { if (o === ft) continue; for (const [gn, d] of Object.entries(o.gates || {})) { if ((d.type === 'TRAN' && gn === ft.name) || (d.inputs || []).some(i => i.replace(/^\//, '') === ft.name)) { transferred = true; break; } } if (transferred) break; }
    const top = tops.has(ft.name) || subs.has(ft.name) || words.has(ft.name);
    const sub = ft.sub === true ? true : ft.sub === false ? false : (transferred && !top);
    faultTrees[ft.name] = { used: top || transferred || !!ftRef[ft.name], top, transferred, sub, rules: !!(ft.post && ft.post.trim()) };
  }
  const eventTrees = {};
  for (const et of Object.values(P.eventTrees || {})) {
    const seqRules = Object.entries(P.seqRules || {}).some(([k, x]) => k.split('|')[0] === et.name && ((x.post || '').trim() || (x.part || '').trim()));
    const sub = !!et.transfer;
    eventTrees[et.name] = { sub, main: !sub, used: sub ? !!etRef[et.name] || words.has(et.name) : true, rules: !!((et.link || '').trim() || (et.post || '').trim() || (et.part || '').trim() || seqRules) };
  }
  // flag sets named by an event tree, a sequence or a fault tree, or by a rule
  const flagSets = new Set();
  Object.values(P.eventTrees || {}).forEach(et => { if (et.flagSet) flagSets.add(et.flagSet); sequencesOf(et).forEach(s => { if (s.leaf.flagSet) flagSets.add(s.leaf.flagSet); }); });
  Object.values(P.faultTrees || {}).forEach(t => { if (t.flagSet) flagSets.add(t.flagSet); });
  Object.values(P.changeSets || {}).forEach(c => { if (c.type === 'F' && words.has(c.name)) flagSets.add(c.name); });
  // the members of a hierarchical flag set in use are in use (0.3.13)
  for (let grew = true; grew;) { grew = false; for (const n of [...flagSets]) for (const m of ((P.changeSets || {})[n] || {}).hier || []) if (!flagSets.has(m)) { flagSets.add(m); grew = true; } }
  return { events: used, faultTrees, eventTrees, endStates: esUsed, flagSets, gates: gm };
}
// Which list a basic event belongs in: 'system' (SAPHIRE's four system developed events, <FALSE>, <INIT>, <PASS> and
// <TRUE>), 'developed' (a developed event: a basic event that is also a gate or fault tree, such as ACC-FT, or has
// component type DE), 'template', 'initiating' or 'basic'. (0.3.37: developed events were listed with the system ones.)
const SYSTEM_EVENTS = new Set(['<FALSE>', '<INIT>', '<PASS>', '<TRUE>']);
function eventCategory(P, ev, gm) {
  const n = ev.name;
  if (SYSTEM_EVENTS.has(n)) return 'system';
  if ((ev.attrs && String(ev.attrs.typ || '').toUpperCase() === 'DE') || (gm || gateMap(P))[n] || (P.faultTrees || {})[n]) return 'developed';
  if (ev.isTemplate) return 'template';
  if (ev.init || ev.calc === 'N' || ev.calc === 'Q') return 'initiating';
  return 'basic';
}
// ── Templates (SAPHIRE 8 Vol. 7, B.3.1 .BEA and B.3.13 .BEMT) ─────────────────────────────────────────────────────
// A template event's "Use Template" flags say which of its fields it supplies: data flags (.BEMT, RANDOM model type)
// and attribute flags (.BEA). An event that names the template takes those fields from it, except the fields it
// overrides (ev.tplOver, kept in PROJ.JADES). Flag numbers are SAPHIRE's (1-based).
const TPL_DATA = [[1, 'calc', 'Calculation type'], [2, 'prob', 'Probability'], [3, 'lambda', 'Lambda'], [4, 'tau', 'Tau'], [5, 'mission', 'Mission time'],
  [6, 'udT', 'Uncertainty distribution'], [7, 'udV', 'Uncertainty value 1'], [8, 'udV2', 'Uncertainty value 2'], [18, 'udC', 'Correlation class'], [19, 'pf', 'Process flag']];
const TPL_ATTR = [[1, 'compId', 'Component ID'], [2, 'sys', 'System'], [3, 'train', 'Train'], [4, 'typ', 'Component type'], [5, 'fail', 'Failure mode'],
  [6, 'loc', 'Location'], [7, 'init', 'Event type (initiator)'], [8, 'desc', 'Description'], [11, 'notes', 'Notes']];
const TPL_ATTR_KEYS = new Set(['compId', 'sys', 'train', 'typ', 'fail', 'loc']);
const tplDefaultData = () => Array.from({ length: 32 }, (_, i) => i < 8 || i === 17 || i === 18);
const tplDefaultAttr = () => Array.from({ length: 32 }, (_, i) => i === 3 || i === 4);
// The fields an event takes from its template: [{ key, label, kind: 'data' | 'attr' }] (empty without a template).
function templateFields(P, ev) {
  const t = ev && ev.template && P.events[ev.template]; if (!t || t === ev) return [];
  const d = t.tplData || tplDefaultData(), a = t.tplAttr || tplDefaultAttr(), over = new Set(ev.tplOver || []);
  return TPL_DATA.filter(([i]) => d[i - 1]).map(([, key, label]) => ({ key, label, kind: 'data' })).concat(TPL_ATTR.filter(([i]) => a[i - 1]).map(([, key, label]) => ({ key, label, kind: 'attr' })))
    .filter(f => !over.has(f.key));
}
const tplGet = (e, k) => TPL_ATTR_KEYS.has(k) ? ((e.attrs || {})[k] || '') : e[k];
const tplSet = (e, k, v) => { if (TPL_ATTR_KEYS.has(k)) { e.attrs = Object.assign({}, e.attrs); if (v) e.attrs[k] = v; else delete e.attrs[k]; } else e[k] = v; };
// Copy each template's fields into the events that use it (locked events are left alone). Returns the events changed.
function applyTemplates(P, only) {
  const changed = [];
  for (const ev of Object.values(P.events)) {
    if (!ev.template || ev.locked || (only && !only.has(ev.template))) continue;
    const t = P.events[ev.template]; if (!t || t === ev) continue;
    let ch = false;
    for (const f of templateFields(P, ev)) { const v = tplGet(t, f.key); if (JSON.stringify(tplGet(ev, f.key)) !== JSON.stringify(v)) { tplSet(ev, f.key, typeof v === 'object' && v ? JSON.parse(JSON.stringify(v)) : v); ch = true; } }
    if (ch) changed.push(ev.name);
  }
  return changed;
}
// On reading: a field the template supplies but the event holds differently is taken as an override, so values stay as read.
function templateOverridesFromData(P) {
  let n = 0;
  for (const ev of Object.values(P.events)) {
    if (!ev.template) continue; const t = P.events[ev.template]; if (!t) continue;
    const over = new Set(ev.tplOver || []);
    for (const f of templateFields(P, ev)) { const a = tplGet(ev, f.key), b = tplGet(t, f.key); if (String(a ?? '') !== String(b ?? '') && !(typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b)))) { over.add(f.key); n++; } }
    if (over.size) ev.tplOver = [...over]; 
  }
  return n;
}
// The "Show" choice of the Basic events list.
function eventKind(ev) {
  const c = String(ev.calc || '1').toUpperCase();
  if (HOUSE.has(c) || TRUE_LIKE.has(c)) return 'house';
  if (c === 'V') return 'value';
  if (DERIVED.has(c)) return 'compound';
  return 'standard';
}
function newProject(name) {
  return { name: name || 'NEW-PROJECT', desc: '', mission: 24, text: '', events: {}, faultTrees: {}, eventTrees: {}, endStates: {}, changeSets: {},
    rules: { link: '', ftPost: '', etPost: '', part: '' }, seqRules: {}, modelTypes: [{ name: 'RANDOM', id: 'RAN', desc: 'Random failure' }], histograms: {}, assessments: [], extraFiles: {}, review: { comments: [], status: {} } };
}

return { resultsFromStored, TPL_DATA, TPL_ATTR, tplDefaultData, tplDefaultAttr, templateFields, applyTemplates, templateOverridesFromData, tplGet, assessChangeSets, usageIndex, eventCategory, eventKind, ccfFrequency, seismicParts, hazardG, convolution, nonRecovery, memberState, TRUE_LIKE, CCF_TYPES, DERIVED, VERSION, CALC_TYPES, UNC_TYPES, PROCESS_FLAGS, CHANGE_FIELDS, ATTRS, COMPOUND_LIBS, newProject, newEvent, eventProb, compoundValue, ccfRolled, ccfQk,
  applyChangeSets, caseEvents, flatFlagSets, markedSets, modelTypeEvents, gateMap, Solver, minimize, quantify, probLookup, evaluator, importance, uncertainty, sampler, rng,
  sequencesOf, treeFromSequences, swapTops, linkEventTree, allSequences, ignoredEnd, ruleRaise, solveFaultTree, solveSequence, makeCtx, solveEndState, seqShare, endStatesOf,
  assessCondition, assessInitiator, maskRegex, base, isFreq, inputsOf, compiled, HOUSE, DEV, SEP,
  dirichletGroups, dirichletDraw, dirichletFromMeans, explainEvent, valueSources, pathsTo, explainCutSet, quantModel, exactValue, truncationStudy, partEval, partNames, samplePlan, mcGroups, endStateParts, assessUncertainty, assessSdp, sdpCatalog, sdpChangeSets, sdpCutSetUpdate, sdpDurationCurve, sdpColor, sdpHours, sdpParse, SDP_UNITS, summary, running,
  scaledValue, sweep, sweepResolve, measureValue, measureParts, tornado, partValues, partsTotal, importanceParts, resultImportance, uncertaintyParts, tableKey, sdpCutSetUpdate };
});
