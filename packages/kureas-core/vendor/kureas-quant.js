/* KUREAS-QUANT BEGIN v1.3.0 sha256:1792fe2d6a3a8583245d2c0541ab468b9c1dc701e25a2273eb16402f9102241b */
/* KUREAS-QUANT 1.1.0 — common cut set evaluation engine for KUREAS-FTL, -SYS, -SEQ, -HA, -BAYES and -ETL.
 * Specification: KUREAS-QUANT Specification, Baseline 1.0, Revision 2.0 (5 October 2026).
 * Plain ES2020, no imports, no DOM, no application state (ENG-P2, ENG-P5). The whole engine is
 * the one function KUREAS_QUANT_FACTORY; its source text is also the Web Worker source
 * (KUREAS_QUANT.source), so page and worker run identical code (ENG-P3, ENG-P4).
 *
 * Content: event models, transforms and CCF, the cut set method and the logic BDD method (logic first by default,
 * Section 6.0), quantification (MCUB, BDD, hybrid, BDD from the logic), importance, Monte Carlo, the worker runtime.
 * Verified by the engine test suites (quant/test) and the module test programs STP-001 to STP-004.
 * 1.1.0 (KUREAS-BAYES 1.8.0, Curtis): Weibull (shape, scale) and Exponential (rate) distributions, so a fitted posterior
 * from KUREAS-BAYES can be sampled wherever it is used.
 * 1.3.0 (KUREAS-PROJECT-HZ-SDS-001 HZ-072, 24 Oct 2026): a sequence target with a working top event ({ and: [...] } with a
 * complemented input) first tries the variable orders of its top events interleaved; the minimal cut sets of a logic BDD are not
 * derived when no path of the BDD reaches the listing truncation (the most probable path bounds every cut set listed).
 * 1.2.0 (Curtis, 20 Oct 2026): DISTRIBUTIONS, the one list of distributions every KUREAS module offers (the KUREAS-BAYES list,
 * with Triangular), with each one's parameters (and those that go with a given mean); distInfo, distMean and distFromMean; Triangular by its lower end, mode and upper end.
 */
function KUREAS_QUANT_FACTORY() {
'use strict';
const VERSION = '1.3.0';
const SEP = '\u0001';
const IGNORE = Symbol('IGNORE');
const now = () => (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();

// ── Literals ──────────────────────────────────────────────────────────────
// 'NAME' = event fails; '/NAME' = complement. A gate result is an array of cut sets;
// [] = FALSE (cannot fail), [[]] = TRUE (always failed).
const litBase = l => l.charCodeAt(0) === 47 ? l.slice(1) : l;
const litNeg = l => l.charCodeAt(0) === 47 ? l.slice(1) : '/' + l;
const isComp = l => l.charCodeAt(0) === 47;

// ════════════════════════════════════════════════════════════════════════
// Layer 1 — event models (Specification Section 4.5)
// ════════════════════════════════════════════════════════════════════════
const num = x => {
    if (x === undefined || x === null) return NaN;
    const v = +x;
    return v;
};
const clip01 = p => Math.max(0, Math.min(1, p));

// Standard normal CDF. Marsaglia (2004) series for |x| < 2 (Phi >= 0.023, relative error ~1e-15);
// a Lentz continued fraction for |x| >= 2, so tail probabilities keep ~1e-15 relative accuracy.
function normCdf(x) {
    if (!isFinite(x)) return x > 0 ? 1 : 0;
    if (x <= -2) return tailCdf(-x);
    if (x >= 2) return 1 - tailCdf(x);
    let s = x, t = 0, b = x;
    const q = x * x;
    for (let i = 1; s !== t; ) { t = s; i += 2; b *= q / i; s = t + b; }
    return 0.5 + s * Math.exp(-0.5 * q - 0.91893853320467274178);
}
// Upper tail Q(z) = 1 - Phi(z) for z >= 2: phi(z) / (z + 1/(z + 2/(z + 3/(z + ...)))).
function tailCdf(z) {
    const tiny = 1e-300;
    let f = z, C = z, D = 0;
    for (let n = 1; n < 1000; n++) {
        D = z + n * D; if (Math.abs(D) < tiny) D = tiny; D = 1 / D;
        C = z + n / C; if (Math.abs(C) < tiny) C = tiny;
        const del = C * D; f *= del;
        if (Math.abs(del - 1) < 1e-16) break;
    }
    return Math.exp(-0.5 * z * z - 0.91893853320467274178) / f;
}

// 1 + (exp(-x) - 1)/x (standby, periodically tested), without cancellation for small x.
function standbyUnavailability(x) {
    if (!(x > 0)) return 0;
    if (x < 1e-4) return x / 2 - x * x / 6 + x * x * x / 24 - x * x * x * x / 120;
    return 1 + Math.expm1(-x) / x;
}

// ── SPAR-H (NUREG/CR-6883, Appendix A, at-power worksheet) ──────────────
// Taken verbatim from KUREAS-SYS 1.8.1. A multiplier of 'fail' is the worksheet's "P(failure) = 1.0".
const SPARH_NHEP = { diag: 1e-2, act: 1e-3 };
const SPARH_PSFS = [
    { id: 'time', label: 'Available Time',
      diag: [['inadequate', 'Inadequate time', 'fail'], ['barely', 'Barely adequate time (\u22482/3 \u00D7 nominal)', 10], ['nominal', 'Nominal time', 1],
             ['extra', 'Extra time (1\u20132 \u00D7 nominal and > 30 min)', 0.1], ['expansive', 'Expansive time (> 2 \u00D7 nominal and > 30 min)', 0.01], ['insufficient', 'Insufficient information', 1]],
      act:  [['inadequate', 'Inadequate time', 'fail'], ['barely', 'Time available \u2248 time required', 10], ['nominal', 'Nominal time', 1],
             ['extra', 'Time available \u2265 5 \u00D7 time required', 0.1], ['expansive', 'Time available \u2265 50 \u00D7 time required', 0.01], ['insufficient', 'Insufficient information', 1]] },
    { id: 'stress', label: 'Stress / Stressors',
      diag: [['extreme', 'Extreme', 5], ['high', 'High', 2], ['nominal', 'Nominal', 1], ['insufficient', 'Insufficient information', 1]],
      act:  [['extreme', 'Extreme', 5], ['high', 'High', 2], ['nominal', 'Nominal', 1], ['insufficient', 'Insufficient information', 1]] },
    { id: 'complexity', label: 'Complexity',
      diag: [['highly', 'Highly complex', 5], ['moderately', 'Moderately complex', 2], ['nominal', 'Nominal', 1], ['obvious', 'Obvious diagnosis', 0.1], ['insufficient', 'Insufficient information', 1]],
      act:  [['highly', 'Highly complex', 5], ['moderately', 'Moderately complex', 2], ['nominal', 'Nominal', 1], ['insufficient', 'Insufficient information', 1]] },
    { id: 'experience', label: 'Experience / Training',
      diag: [['low', 'Low', 10], ['nominal', 'Nominal', 1], ['high', 'High', 0.5], ['insufficient', 'Insufficient information', 1]],
      act:  [['low', 'Low', 3], ['nominal', 'Nominal', 1], ['high', 'High', 0.5], ['insufficient', 'Insufficient information', 1]] },
    { id: 'procedures', label: 'Procedures',
      diag: [['none', 'Not available', 50], ['incomplete', 'Incomplete', 20], ['poor', 'Available, but poor', 5], ['nominal', 'Nominal', 1], ['symptom', 'Diagnostic / symptom oriented', 0.5], ['insufficient', 'Insufficient information', 1]],
      act:  [['none', 'Not available', 50], ['incomplete', 'Incomplete', 20], ['poor', 'Available, but poor', 5], ['nominal', 'Nominal', 1], ['insufficient', 'Insufficient information', 1]] },
    { id: 'ergonomics', label: 'Ergonomics / HMI',
      diag: [['missing', 'Missing / misleading', 50], ['poor', 'Poor', 10], ['nominal', 'Nominal', 1], ['good', 'Good', 0.5], ['insufficient', 'Insufficient information', 1]],
      act:  [['missing', 'Missing / misleading', 50], ['poor', 'Poor', 10], ['nominal', 'Nominal', 1], ['good', 'Good', 0.5], ['insufficient', 'Insufficient information', 1]] },
    { id: 'fitness', label: 'Fitness for Duty',
      diag: [['unfit', 'Unfit', 'fail'], ['degraded', 'Degraded fitness', 5], ['nominal', 'Nominal', 1], ['insufficient', 'Insufficient information', 1]],
      act:  [['unfit', 'Unfit', 'fail'], ['degraded', 'Degraded fitness', 5], ['nominal', 'Nominal', 1], ['insufficient', 'Insufficient information', 1]] },
    { id: 'work', label: 'Work Processes',
      diag: [['poor', 'Poor', 2], ['nominal', 'Nominal', 1], ['good', 'Good', 0.8], ['insufficient', 'Insufficient information', 1]],
      act:  [['poor', 'Poor', 5], ['nominal', 'Nominal', 1], ['good', 'Good', 0.5], ['insufficient', 'Insufficient information', 1]] }
];
// Part IV dependency condition table: crew (s/d), time (c/nc), location (s/d), cues (na/a) -> condition number and level.
const SPARH_DEP_LEVELS = ['zero', 'low', 'moderate', 'high', 'complete'];
const SPARH_DEP_TABLE = {
    's|c|s|na': [1, 'complete'],  's|c|s|a': [2, 'complete'],  's|c|d|na': [3, 'high'],      's|c|d|a': [4, 'high'],
    's|nc|s|na': [5, 'high'],     's|nc|s|a': [6, 'moderate'], 's|nc|d|na': [7, 'moderate'], 's|nc|d|a': [8, 'low'],
    'd|c|s|na': [9, 'moderate'],  'd|c|s|a': [10, 'moderate'], 'd|c|d|na': [11, 'moderate'], 'd|c|d|a': [12, 'moderate'],
    'd|nc|s|na': [13, 'low'],     'd|nc|s|a': [14, 'low'],     'd|nc|d|na': [15, 'low'],     'd|nc|d|a': [16, 'low']
};
function sparhDefault() {
    const nominal = {}; SPARH_PSFS.forEach(p => { nominal[p.id] = 'nominal'; });
    return { scope: 'both', diag: { ...nominal }, act: { ...nominal }, dependence: 'none',
             dep: { crew: 'd', time: 'nc', location: 'd', cues: 'a', rule: 'none' }, notes: '' };
}
function sparhNormalize(v) { const d = sparhDefault(); v = v || {}; return { ...d, ...v, diag: { ...d.diag, ...(v.diag || {}) }, act: { ...d.act, ...(v.act || {}) }, dep: { ...d.dep, ...(v.dep || {}) } }; }
function sparhMultiplier(psf, part, levelId) {
    const row = (psf[part] || []).find(l => l[0] === levelId) || (psf[part] || []).find(l => l[0] === 'nominal');
    return row ? row[2] : 1;
}
// One worksheet part (Part I B/C/D or Part II B/C/D): product of multipliers, adjustment factor when >= 3 PSFs are negative.
function sparhPartHEP(part, levels) {
    const mults = SPARH_PSFS.map(p => sparhMultiplier(p, part, (levels || {})[p.id]));
    const nhep = SPARH_NHEP[part];
    if (mults.some(m => m === 'fail')) return { hep: 1, composite: null, negatives: mults.filter(m => m === 'fail' || m > 1).length, adjusted: false, certain: true };
    const composite = mults.reduce((a, m) => a * m, 1);
    const negatives = mults.filter(m => m > 1).length;
    const adjusted = negatives >= 3;
    const hep = adjusted ? (nhep * composite) / (nhep * (composite - 1) + 1) : Math.min(1, nhep * composite);
    return { hep, composite, negatives, adjusted, certain: false };
}
function sparhDependencyLevel(dep) {
    dep = dep || {};
    const key = [dep.crew || 'd', dep.time || 'nc', dep.location || 'd', dep.cues || 'a'].join('|');
    const row = SPARH_DEP_TABLE[key] || [17, 'zero'];
    let level = row[1];
    // Number-of-human-action-failures rule: 3rd error in the sequence -> at least moderate; 4th -> at least high.
    const floor = dep.rule === 'fourth' ? 'high' : dep.rule === 'third' ? 'moderate' : null;
    if (floor && SPARH_DEP_LEVELS.indexOf(level) < SPARH_DEP_LEVELS.indexOf(floor)) level = floor;
    return { condition: row[0], level };
}
function sparhApplyDependence(pwod, level) {
    switch (level) {
        case 'complete': return 1;
        case 'high':     return (1 + pwod) / 2;
        case 'moderate': return (1 + 6 * pwod) / 7;
        case 'low':      return (1 + 19 * pwod) / 20;
        default:         return pwod;
    }
}
// Full at-power calculation. Returns every intermediate the worksheet records.
function sparhCalc(v) {
    const w = sparhNormalize(v);
    const useDiag = w.scope !== 'action', useAct = w.scope !== 'diagnosis';
    const diag = useDiag ? sparhPartHEP('diag', w.diag) : null;
    const act = useAct ? sparhPartHEP('act', w.act) : null;
    const pwod = Math.min(1, (diag ? diag.hep : 0) + (act ? act.hep : 0));
    const dependent = w.dependence === 'dependent';
    const depInfo = dependent ? sparhDependencyLevel(w.dep) : { condition: 17, level: 'zero' };
    const pwd = dependent ? sparhApplyDependence(pwod, depInfo.level) : pwod;
    return { diag, act, pwod, dependent, condition: depInfo.condition, level: depInfo.level, pwd, total: Math.min(1, pwd) };
}

const DEFAULT_QUALITATIVE = { low: 1e-5, medium: 1e-3, high: 1e-1 };

/**
 * Point value of one basic event.
 * Returns { p: number|null, flag: 'T'|'F'|'I'|null, error?: string }.
 * p is null when the parameters are missing or invalid; flags resolve to p = 1 (T, I) or 0 (F)
 * for lookups (the solver itself turns flags into TRUE / FALSE / removed inputs).
 */
function evaluateEvent(ev, context, options) {
    if (!ev) return { p: null, flag: null };
    const m = String(ev.model || 'prob');
    const P = ev.params || {};
    const bad = (msg) => ({ p: null, flag: null, error: msg });
    switch (m) {
        case 'true': return { p: 1, flag: 'T' };
        case 'false': return { p: 0, flag: 'F' };
        case 'ignore': return { p: 1, flag: 'I' };
        case 'screened': return { p: 0, flag: 'F' };
        case 'prob': {
            const v = num(P.p);
            return isNaN(v) ? bad('probability missing') : { p: clip01(v), flag: null };
        }
        case 'demand': {
            const p = num(P.p), n = P.demands === undefined || P.demands === null || P.demands === '' ? 1 : num(P.demands);
            if (isNaN(p) || !(n >= 0)) return bad('demand: p and demands required');
            const q = clip01(p);
            return { p: q >= 1 ? 1 : clip01(-Math.expm1(n * Math.log1p(-q))), flag: null };
        }
        case 'run': {
            const lam = num(P.lambda);
            const units = P.units || 'h';
            const t = P.missionTime === undefined || P.missionTime === null || P.missionTime === '' ? 24 : num(P.missionTime);
            if (!(lam >= 0) || !(t >= 0)) return bad('run: lambda and mission time required');
            let rate = lam;
            if (units === 'y') rate = lam / 8760;
            else if (units === 'hft') { const L = num(P.length); if (!(L >= 0)) return bad('run: length required for per hour-foot rate'); rate = lam * L; }
            else if (units !== 'h') return bad('run: unknown units ' + units);
            return { p: clip01(-Math.expm1(-rate * t)), flag: null };
        }
        case 'standby': {
            const lam = num(P.lambda), T = num(P.testInterval);
            if (!(lam >= 0) || !(T > 0)) return bad('standby: lambda and test interval required');
            return { p: clip01(standbyUnavailability(lam * T)), flag: null };
        }
        case 'repair': {
            const lam = num(P.lambda), tau = num(P.repairTime), t = num(P.missionTime);
            if (!(lam >= 0) || !(tau > 0) || !(t >= 0)) return bad('repair: lambda, repair time and mission time required');
            const lt = lam * tau;
            return { p: clip01((lt / (1 + lt)) * -Math.expm1(-(lam + 1 / tau) * t)), flag: null };
        }
        case 'sparh': {
            // The worksheet (params.sparh, the KUREAS-SYS fm.sparh object) is evaluated here;
            // params.hep is accepted when no worksheet is given.
            if (P.sparh) return { p: clip01(sparhCalc(P.sparh).total), flag: null };
            const v = num(P.hep);
            return isNaN(v) ? bad('sparh: worksheet or HEP missing') : { p: clip01(v), flag: null };
        }
        case 'fragility': {
            const Am = num(P.Am), bc = num(P.betaC);
            const key = P.variable || 'A';
            const A = num(context && context[key]);
            if (!(Am > 0) || !(bc > 0)) return bad('fragility: Am and betaC required');
            if (!(A > 0)) return A === 0 ? { p: 0, flag: null } : bad('fragility: context value ' + key + ' missing');
            return { p: clip01(normCdf(Math.log(A / Am) / bc)), flag: null };
        }
        case 'qualitative': {
            const lv = String(P.level || '').toLowerCase();
            const tbl = Object.assign({}, DEFAULT_QUALITATIVE, (options && options.qualitativeLevels) || {});
            const v = num(tbl[lv]);
            return isNaN(v) ? bad('qualitative: unknown level ' + lv) : { p: clip01(v), flag: null };
        }
        default:
            return bad('unknown failure model ' + m);
    }
}

/** Point values of all events: { values: {name: p|null}, flags: {name: flag}, errors: {name: msg} }. */
function evaluateEvents(events, context, options) {
    const values = {}, flags = {}, errors = {};
    for (const name of Object.keys(events || {})) {
        const r = evaluateEvent(events[name], context, options);
        values[name] = r.p;
        if (r.flag) flags[name] = r.flag;
        if (r.error) errors[name] = r.error;
    }
    return { values, flags, errors };
}

// A probability lookup built from evaluated events. Unknown events give null.
function makeLookups(events, context, options) {
    const ev = evaluateEvents(events, context, options);
    const probOf = name => (Object.prototype.hasOwnProperty.call(ev.values, name) ? ev.values[name] : null);
    const flagOf = name => ev.flags[name] || null;
    return { probOf, flagOf, evaluated: ev };
}

// ════════════════════════════════════════════════════════════════════════
// Layer 6 (part) — random numbers and distributions (Specification Sections 4.7 and 9)
// ════════════════════════════════════════════════════════════════════════
// mulberry32 (as KUREAS-SYS / -FTL). Chunk c of a run seeded s uses its own stream seeded by a
// splitmix32 hash of (s, c), so results do not depend on how many workers share the chunks.
function mcRng(seed) {
    let a = (seed >>> 0) || 0x9E3779B9;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0; let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        const u = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        return u > 0 ? u : 1 / 8589934592;
    };
}
function splitmix32(x) {
    x = (x + 0x9E3779B9) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x85EBCA6B) >>> 0;
    x = Math.imul(x ^ (x >>> 13), 0xC2B2AE35) >>> 0;
    return (x ^ (x >>> 16)) >>> 0;
}
const chunkSeed = (seed, c) => splitmix32(((seed >>> 0) ^ splitmix32(c >>> 0)) >>> 0);
function mcNormal(rng) {                                    // Box–Muller
    const u1 = rng(), u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}
function mcGamma(rng, a) {                                  // Marsaglia–Tsang, shape a, scale 1
    if (!(a > 0)) return 0;
    if (a < 1) { const g = mcGamma(rng, a + 1); return g * Math.pow(rng(), 1 / a); }
    const d = a - 1 / 3, c = 1 / Math.sqrt(9 * d);
    for (;;) {
        let x, v;
        do { x = mcNormal(rng); v = 1 + c * x; } while (v <= 0);
        v = v * v * v; const u = rng();
        if (u < 1 - 0.0331 * x * x * x * x) return d * v;
        if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
    }
}
function mcBeta(rng, a, b) { const x = mcGamma(rng, a), y = mcGamma(rng, b); return (x + y) > 0 ? x / (x + y) : 0; }
// Standard normal quantile: Acklam's rational approximation, refined by one Halley step.
function normQuantile(p) {
    if (!(p > 0 && p < 1)) return p <= 0 ? -Infinity : Infinity;
    const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
    const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
    let x;
    if (p < 0.02425) { const q = Math.sqrt(-2 * Math.log(p)); x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    else if (p > 1 - 0.02425) { const q = Math.sqrt(-2 * Math.log(1 - p)); x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    else { const q = p - 0.5, r = q * q; x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); }
    const e = normCdf(x) - p, u = e * Math.sqrt(2 * Math.PI) * Math.exp(x * x / 2);
    return x - u / (1 + x * u / 2);
}

// ln Γ(x), x > 0: Lanczos (g = 7, 9 terms), relative error ~1e-15; reflection below 0.5 (1.1.0).
const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
function lnGamma(x) {
    if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lnGamma(1 - x);
    x -= 1; let a = LANCZOS[0]; const t = x + 7.5;
    for (let i = 1; i < 9; i++) a += LANCZOS[i] / (x + i);
    return 0.91893853320467274178 + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/**
 * A distribution as a sampler. spec: { dist, ...parameters } (Section 4.7; 1.1.0 adds weibull { shape, scale } and
 * exponential { rate }); point: the event's
 * point value of the described quantity (used by cni, and as the default mean of lognormal and
 * triangular); bounded: true when the quantity is a probability (checks triangular upper <= 1).
 * Returns { type, mean, draw(rng) } or { held: reason } when the value is held at its point value.
 */
function makeDistribution(spec, point, bounded) {
    const s = spec || {}; const t = String(s.dist || 'point').toLowerCase();
    const n = x => (x === undefined || x === null || x === '') ? NaN : +x;
    const held = r => ({ held: r });
    switch (t) {
        case 'point': case '': return held('point estimate');
        case 'lognormal': {
            const m = isNaN(n(s.mean)) ? point : n(s.mean), ef = n(s.ef);
            if (!(m > 0) || !(ef > 1)) return held('lognormal needs mean > 0 and EF > 1');
            const sg = Math.log(ef) / 1.6448536269514722, mu = Math.log(m) - sg * sg / 2;
            return { type: t, mean: m, draw: r => Math.exp(mu + sg * mcNormal(r)) };
        }
        case 'gamma': {
            const a = n(s.alpha), b = n(s.rate);
            if (!(a > 0) || !(b > 0)) return held('gamma needs alpha > 0 and rate > 0');
            return { type: t, mean: a / b, draw: r => mcGamma(r, a) / b };
        }
        case 'beta': {
            const a = n(s.alpha), b = n(s.beta);
            if (!(a > 0) || !(b > 0)) return held('beta needs alpha > 0 and beta > 0');
            return { type: t, mean: a / (a + b), draw: r => mcBeta(r, a, b) };
        }
        case 'normal': {
            const m = isNaN(n(s.mean)) ? point : n(s.mean), sd = n(s.sd);
            if (!(sd > 0) || isNaN(m)) return held('normal needs a mean and sd > 0');
            return { type: t, mean: m, draw: r => m + sd * mcNormal(r), unbounded: true };
        }
        case 'truncnormal': {
            const m = isNaN(n(s.mean)) ? point : n(s.mean), sd = n(s.sd);
            if (!(sd > 0) || isNaN(m)) return held('truncated normal needs a mean and sd > 0');
            const za = (0 - m) / sd, zb = (1 - m) / sd;
            // Sample in the tail that keeps precision: when [0,1] lies above the mean use upper-tail
            // probabilities, Q(z) = Phi(-z).
            const upper = za > 0;
            const pa = upper ? normCdf(-zb) : normCdf(za), pb = upper ? normCdf(-za) : normCdf(zb);
            if (!(pb > pa)) return held('truncated normal has no probability mass in [0, 1]');
            const phi = z => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);
            const mean = m + sd * (phi(za) - phi(zb)) / (pb - pa);
            return { type: t, mean, draw: r => { const z = normQuantile(pa + r() * (pb - pa)); return Math.min(1, Math.max(0, upper ? m - sd * z : m + sd * z)); } };
        }
        case 'uniform': {
            const lo = n(s.lower), hi = n(s.upper);
            if (!(hi > lo)) return held('uniform needs upper > lower');
            return { type: t, mean: (lo + hi) / 2, draw: r => lo + (hi - lo) * r() };
        }
        case 'cni': {                                    // constrained non-informative, from the point value
            if (!(point > 0)) return held('CNI needs a point value > 0');
            if (!bounded) return { type: t, mean: point, draw: r => mcGamma(r, 0.5) * point / 0.5 };
            if (point >= 1) return held('CNI needs a probability below 1');
            const b = 0.5 * (1 - point) / point;
            return { type: t, mean: point, draw: r => mcBeta(r, 0.5, b) };
        }
        case 'triangular': {                              // lower, mode, upper (1.2.0); or SAPHIRE T: mean, mode, upper end point
            const c = n(s.mode), b = n(s.upper), lw = n(s.lower);
            const m = !isNaN(lw) ? (lw + c + b) / 3 : (isNaN(n(s.mean)) ? point : n(s.mean));
            const a0 = !isNaN(lw) ? lw : 3 * m - c - b, a = Math.abs(a0) < 1e-12 * Math.max(Math.abs(b), 1e-300) ? 0 : a0;   // 1.2.0: rounding below zero is zero
            if (!(a >= 0) || !(a <= c) || !(c <= b) || !(b > a) || (bounded && b > 1))
                return held(`triangular needs 0 <= lower <= mode <= upper${bounded ? ' <= 1' : ''} (lower = 3·mean - mode - upper = ${a})`);
            const fc = (c - a) / (b - a);
            return { type: t, mean: m, lower: a, draw: r => { const u = r(); return u < fc ? a + Math.sqrt(u * (b - a) * (c - a)) : b - Math.sqrt((1 - u) * (b - a) * (b - c)); } };
        }
        case 'exponential': {                             // 1.1.0: rate; the point value is its mean when no rate is given
            const rt = isNaN(n(s.rate)) ? (point > 0 ? 1 / point : NaN) : n(s.rate);
            if (!(rt > 0)) return held('exponential needs rate > 0');
            return { type: t, mean: 1 / rt, draw: r => -Math.log(r()) / rt };
        }
        case 'weibull': {                                 // 1.1.0: shape k, scale λ; F(x) = 1 − exp(−(x/λ)^k)
            const k = n(s.shape), lam = n(s.scale);
            if (!(k > 0) || !(lam > 0)) return held('weibull needs shape > 0 and scale > 0');
            return { type: t, mean: lam * Math.exp(lnGamma(1 + 1 / k)), draw: r => lam * Math.pow(-Math.log(r()), 1 / k) };
        }
        default: return held('unknown distribution ' + t);
    }
}

// 1.2.0: the distributions the KUREAS modules offer, in this order (the KUREAS-BAYES list, with Triangular), and their
// parameters. key is the makeDistribution type and each parameter key is its spec key, so { dist: key, ...values } samples.
const DISTRIBUTIONS = [
    { value: 'Beta', key: 'beta', label: 'Beta', params: [{ key: 'alpha', label: 'Shape (Alpha)' }, { key: 'beta', label: 'Shape (Beta)' }] },
    { value: 'CNI', key: 'cni', label: 'Constrained Non-Informative (CNI)', params: [{ key: 'mean', label: 'Mean' }] },
    { value: 'Gamma', key: 'gamma', label: 'Gamma', params: [{ key: 'alpha', label: 'Shape (Alpha)' }, { key: 'rate', label: 'Rate (1/Scale)' }] },
    { value: 'Lognormal', key: 'lognormal', label: 'Lognormal', params: [{ key: 'mean', label: 'Mean' }, { key: 'ef', label: 'Error Factor (95th/50th)' }] },
    { value: 'Exponential', key: 'exponential', label: 'Exponential', params: [{ key: 'rate', label: 'Rate (1/mean)' }] },
    { value: 'Weibull', key: 'weibull', label: 'Weibull', params: [{ key: 'shape', label: 'Shape (k)' }, { key: 'scale', label: 'Scale (\u03BB)' }] },
    { value: 'Triangular', key: 'triangular', label: 'Triangular', params: [{ key: 'lower', label: 'Lower' }, { key: 'mode', label: 'Mode' }, { key: 'upper', label: 'Upper' }] },
    { value: 'Point', key: 'point', label: 'Point Estimate', params: [{ key: 'value', label: 'Value' }] }
];
// meanForm: the parameters that go with a given mean (a value whose mean is set elsewhere, e.g. a CCF beta factor or a fire
// frequency); distFromMean turns the mean and those into the full parameters above.
const MEAN_FORM = { beta: [{ key: 'alpha', label: 'Shape (Alpha)' }], cni: [], gamma: [{ key: 'alpha', label: 'Shape (Alpha)' }], lognormal: [{ key: 'ef', label: 'Error Factor (95th/50th)' }],
    exponential: [], weibull: [{ key: 'shape', label: 'Shape (k)' }], triangular: [{ key: 'mode', label: 'Mode' }, { key: 'upper', label: 'Upper' }], point: [] };
DISTRIBUTIONS.forEach(d => { d.meanForm = MEAN_FORM[d.key]; });
function distFromMean(name, mean, extras) {
    const d = distInfo(name), m = +mean, e = extras || {}; if (!d || !(m > 0)) return null;
    const v = x => (x === undefined || x === null || x === '') ? NaN : +x;
    if (d.key === 'point') return { value: m };
    if (d.key === 'cni') return { mean: m };
    if (d.key === 'lognormal') return v(e.ef) > 1 ? { mean: m, ef: v(e.ef) } : null;
    if (d.key === 'gamma') return v(e.alpha) > 0 ? { alpha: v(e.alpha), rate: v(e.alpha) / m } : null;
    if (d.key === 'beta') return v(e.alpha) > 0 && m < 1 ? { alpha: v(e.alpha), beta: v(e.alpha) * (1 - m) / m } : null;
    if (d.key === 'exponential') return { rate: 1 / m };
    if (d.key === 'weibull') return v(e.shape) > 0 ? { shape: v(e.shape), scale: m / Math.exp(lnGamma(1 + 1 / v(e.shape))) } : null;
    if (d.key === 'triangular') { const c = v(e.mode), b = v(e.upper), a0 = 3 * m - c - b, a = Math.abs(a0) < 1e-12 * Math.max(Math.abs(b), 1e-300) ? 0 : a0; return a >= 0 && a <= c && c <= b && b > a ? { lower: a, mode: c, upper: b } : null; }
    return null;
}
function distInfo(name) { const t = String(name || '').toLowerCase(); return DISTRIBUTIONS.find(d => d.key === t || d.value.toLowerCase() === t || d.label.toLowerCase() === t) || null; }
// The mean of a distribution from its parameters (keys as in DISTRIBUTIONS); null when they are missing or invalid.
// bounded: the quantity is a probability (Triangular upper <= 1, CNI below 1).
function distMean(name, params, bounded) {
    const d = distInfo(name), p = params || {}; if (!d) return null;
    const v = x => (x === undefined || x === null || x === '') ? NaN : +x;
    if (d.key === 'point') { const x = v(p.value); return isFinite(x) ? x : null; }
    if (d.key === 'cni') { const x = v(p.mean); return x > 0 && (!bounded || x < 1) ? x : null; }
    const r = makeDistribution(Object.assign({ dist: d.key }, p), NaN, !!bounded);
    return r && !r.held && isFinite(r.mean) ? r.mean : null;
}

// ════════════════════════════════════════════════════════════════════════
// Layer 3 — solver (Specification Section 6). Algorithm of KUREAS-FTL FTSolver.
// ════════════════════════════════════════════════════════════════════════
const MAX_GATE_SETS_DEFAULT = 30000000, MAX_GATE_SETS_MIN = 5000000, MAX_GATE_SETS_MAX = 100000000;

function validateMaxGateSets(v) {
    if (v === undefined || v === null || v === '') return MAX_GATE_SETS_DEFAULT;
    const n = +v;
    if (!Number.isInteger(n) || n < MAX_GATE_SETS_MIN || n > MAX_GATE_SETS_MAX)
        throw new Error(`maxGateSets must be a whole number between ${MAX_GATE_SETS_MIN.toLocaleString()} and ${MAX_GATE_SETS_MAX.toLocaleString()} (got ${v}).`);
    return n;
}

function litProb(lit, ctx, override) {
    const b = litBase(lit);
    const p = override && Object.prototype.hasOwnProperty.call(override, b) ? override[b] : ctx.probOf(b);
    if (p === null || p === undefined) return null;
    return isComp(lit) ? 1 - p : p;
}
// Product of literal probabilities; unknown probabilities count as 1 (upper bound).
function csBound(cs, ctx) {
    const cache = ctx.probCache;
    let p = 1;
    for (let i = 0; i < cs.length; i++) {
        let q;
        if (cache) { q = cache.get(cs[i]); if (q === undefined) { q = litProb(cs[i], ctx); cache.set(cs[i], q); } }
        else q = litProb(cs[i], ctx);
        if (q !== null) p *= q;
        if (p === 0) break;
    }
    return p;
}
// Exact product; null if any literal is unknown.
function csProb(cs, ctx, override) {
    let p = 1;
    for (let i = 0; i < cs.length; i++) { const q = litProb(cs[i], ctx, override); if (q === null) return null; p *= q; }
    return p;
}

// Minimization (absorption): dedupe, sort, bucket-by-rarest-literal subsumption.
// alpha.20 (Curtis: real models run in seconds; 120 s suits most): time budget for cut set generation. The deadline is set
// only around cut set generation in solve() and always cleared after it; past it the solve changes approach (exact value
// from the logic BDD). Checked once per gate result, once per row of an AND combination, and every 4,096 candidates in
// minimization — one clock reading against thousands of set operations.
const TIME = { deadline: 0, tick: 0, budget: 0 };
function timeCheck() { if (TIME.deadline && now() > TIME.deadline) throw new Error(`Time budget: cut set generation passed ${TIME.budget} s.`); }
function minimize(sets) {
    if (sets.length <= 1) return sets.map(s => s.slice().sort());
    const uniq = []; const seen = new Set(); const freq = new Map();
    for (const cs of sets) {
        const s = cs.slice().sort(); const k = s.join(SEP);
        if (!seen.has(k)) { seen.add(k); uniq.push(s); for (const l of s) freq.set(l, (freq.get(l) || 0) + 1); }
    }
    uniq.sort((a, b) => a.length - b.length);
    if (uniq[0].length === 0) return [[]];
    const kept = []; const buckets = new Map();
    for (const cand of uniq) {
        if (((++TIME.tick) & 4095) === 0) timeCheck();
        const cset = new Set(cand); let minimal = true;
        for (let p = 0; p < cand.length && minimal; p++) {
            const b = buckets.get(cand[p]); if (!b) continue;
            for (let i = 0; i < b.length; i++) {
                const k = b[i]; if (k.length >= cand.length) continue;
                let sub = true; for (let q = 0; q < k.length; q++) { if (!cset.has(k[q])) { sub = false; break; } }
                if (sub) { minimal = false; break; }
            }
        }
        if (minimal) {
            kept.push(cand);
            let pivot = cand[0], pf = freq.get(pivot);
            for (let i = 1; i < cand.length; i++) { const f = freq.get(cand[i]); if (f < pf) { pf = f; pivot = cand[i]; } }
            if (!buckets.has(pivot)) buckets.set(pivot, []);
            buckets.get(pivot).push(cand);
        }
    }
    return kept;
}

const posOrder = cs => { let n = 0; for (let i = 0; i < cs.length; i++) if (cs[i].charCodeAt(0) !== 47) n++; return n; };
function prune(sets, ctx) {
    if (!ctx.truncThreshold && !ctx.maxOrder) return sets;
    const out = [];
    for (const cs of sets) {
        if (ctx.maxOrder && posOrder(cs) > ctx.maxOrder) { ctx.stats.truncatedOrder++; continue; }
        if (ctx.truncThreshold && cs.length > 0 && csBound(cs, ctx) < ctx.truncThreshold) { ctx.stats.truncatedProb++; continue; }
        out.push(cs);
    }
    return out;
}
// Adaptive truncation: keep the most probable maxCutSets and raise the working threshold.
function limitSets(sets, ctx) {
    if (sets.length <= ctx.maxCutSets) return sets;
    const scored = sets.map(cs => ({ cs, b: csBound(cs, ctx) })); scored.sort((a, b) => b.b - a.b);
    const kept = scored.slice(0, ctx.maxCutSets); const cutoff = kept[kept.length - 1].b;
    ctx.stats.truncatedProb += sets.length - kept.length;
    if (cutoff > ctx.truncThreshold) { ctx.truncThreshold = cutoff; ctx.stats.autoTruncThreshold = cutoff; }
    return kept.map(o => o.cs);
}
function checkLimit(n, ctx) {
    if (n > ctx.maxGateSets) throw new Error(`Cut set explosion: a gate would produce more than ${ctx.maxGateSets.toLocaleString()} intermediate cut sets that can survive truncation. Raise the probability truncation or set a maximum cut set order in Settings.`);
}
function varsOf(S) { const v = new Set(); for (const cs of S) for (const l of cs) v.add(litBase(l)); return v; }
function disjoint(A, B) { const va = varsOf(A); if (va.size === 0) return true; for (const cs of B) for (const l of cs) { if (va.has(litBase(l))) return false; } return true; }
function orSets(A, B, ctx) {
    if (A.length === 0) return B; if (B.length === 0) return A;
    checkLimit(A.length + B.length, ctx);
    if (disjoint(A, B)) { const hasEmpty = A.some(c => c.length === 0) || B.some(c => c.length === 0); if (!hasEmpty) return limitSets(A.concat(B), ctx); }
    return limitSets(minimize(A.concat(B)), ctx);
}
function andSets(A, B, ctx) {
    if (A.length === 0 || B.length === 0) return [];
    if (A.length === 1 && A[0].length === 0) return B; if (B.length === 1 && B[0].length === 0) return A;
    // Common-term factoring: (C ∨ A') ∧ (C ∨ B') = C ∨ (A' ∧ B').
    if (A.length > 1 && B.length > 1) {
        const keys = new Set(); for (const cs of A) keys.add(cs.join(SEP));
        const C = [], Bp = []; for (const cs of B) { if (keys.has(cs.join(SEP))) C.push(cs); else Bp.push(cs); }
        if (C.length > 0) {
            const ck = new Set(C.map(cs => cs.join(SEP))); const Ap = A.filter(cs => !ck.has(cs.join(SEP)));
            ctx.stats.commonTerms = (ctx.stats.commonTerms || 0) + C.length;
            return orSets(C, andSets(Ap, Bp, ctx), ctx);
        }
    }
    const dj = disjoint(A, B); const out = []; let outLits = 0;
    const bA = A.map(cs => csBound(cs, ctx)); const bB = B.map(cs => csBound(cs, ctx));
    const pc = ctx.probCache;
    const lp = l => { let q = pc.get(l); if (q === undefined) { q = litProb(l, ctx); pc.set(l, q); } return q === null ? 1 : q; };
    const vB = dj ? null : varsOf(B);
    const rA = vB ? A.map(a => { let r = 1; for (const l of a) { if (!vB.has(litBase(l))) r *= lp(l); } return r; }) : bA;
    const sB = Float64Array.from(bB).sort().reverse();
    if (A.length * B.length > ctx.maxCutSets * 2) {
        const sA = Float64Array.from(bA).sort().reverse(); const k = ctx.maxCutSets;
        const count = t => { let c = 0, j = sB.length; for (let i = 0; i < sA.length && c < k; i++) { while (j > 0 && sA[i] * sB[j - 1] < t) j--; if (j === 0) break; c += j; } return c; };
        const top = sA[0] * sB[0];
        if (top > 0) {
            let lo = Math.log(top) - 700, hi = Math.log(top);
            if (count(Math.exp(lo)) >= k) {
                for (let it = 0; it < 100; it++) { const mid = (lo + hi) / 2; if (count(Math.exp(mid)) >= k) lo = mid; else hi = mid; }
                const T = Math.exp(lo); if (T > ctx.truncThreshold) { ctx.truncThreshold = T; ctx.stats.autoTruncThreshold = T; }
            }
        }
    }
    const thr = ctx.truncThreshold;
    if (!thr) checkLimit(A.length * B.length, ctx);
    const order = bB.map((b, j) => j); if (thr) order.sort((x, y) => bB[y] - bB[x]);
    const bP = thr ? B.map(b => { const arr = new Float64Array(b.length); for (let q = 0; q < b.length; q++) arr[q] = lp(b[q]); return arr; }) : null;
    for (let i = 0; i < A.length; i++) {
        if (TIME.deadline) timeCheck();
        const a = A[i]; const ba = bA[i];
        if (thr && ba < thr) { ctx.stats.truncatedProb += B.length; continue; }
        const ra = rA[i];
        const aset = new Set(a); const nega = new Set(); for (const l of a) nega.add(litNeg(l));
        for (let oj = 0; oj < order.length; oj++) {
            const j = order[oj]; const bb = bB[j];
            if (thr && ra * bb < thr) { ctx.stats.truncatedProb += order.length - oj; break; }
            const b = B[j]; const bp = bP ? bP[j] : null;
            let bad = false, mb = ba, extra = 0;
            for (let q = 0; q < b.length; q++) { const l = b[q]; if (aset.has(l)) continue; if (nega.has(l)) { bad = true; break; } extra++; if (bp) mb *= bp[q]; }
            if (bad) continue;
            if (thr && mb < thr) { ctx.stats.truncatedProb++; continue; }
            if (extra === 0) { out.push(a); continue; }
            const merged = a.slice(); for (let q = 0; q < b.length; q++) { const l = b[q]; if (!aset.has(l)) merged.push(l); }
            if (ctx.maxOrder && posOrder(merged) > ctx.maxOrder) { ctx.stats.truncatedOrder++; continue; }
            out.push(merged); outLits += merged.length;
            if ((out.length & 65535) === 0) memCheck(ctx, out.length * 56 + outLits * 8);
        }
        if (thr) checkLimit(out.length, ctx);
    }
    return limitSets(dj ? out : minimize(out), ctx);
}
// k-of-n over child result sets: f(i,k) = OR( AND(c_i, f(i+1,k-1)), f(i+1,k) ).
function kOfN(childSets, k, ctx) {
    const memo = new Map();
    const f = (i, need) => {
        if (need <= 0) return [[]]; if (childSets.length - i < need) return [];
        const key = i + ':' + need; if (memo.has(key)) return memo.get(key);
        const withI = andSets(childSets[i], f(i + 1, need - 1), ctx); const without = f(i + 1, need);
        const r = orSets(withI, without, ctx); memo.set(key, r); return r;
    };
    return f(0, k);
}

const gateLabel = g => (g && g.name) || '?';

const RAW = SEP + 'raw:';   // an event reference that bypasses substitution
function solveInput(input, negate, ctx, stack) {
    const comp = isComp(input); let base = comp ? input.slice(1) : input;
    const g = ctx.gates[base];
    if (g && Object.prototype.hasOwnProperty.call(ctx.gates, base)) return solveGate(base, g, comp !== negate, ctx, stack);
    if (base.startsWith(RAW)) base = base.slice(RAW.length);
    else if (ctx.subst && ctx.subst.has(base)) return solveGate(ctx.subst.get(base), ctx.gates[ctx.subst.get(base)], comp !== negate, ctx, stack);
    // basic event
    const f = ctx.flagOf(base);
    if (f) {
        if (f === 'I') return IGNORE;
        let v = f === 'T'; if (comp) v = !v; if (negate) v = !v;
        return v ? [[]] : [];
    }
    return [[(comp !== negate) ? '/' + base : base]];
}

// alpha.18 (Curtis, STP-002 O-7): memory guard. The engine's own count of stored cut sets (56 bytes a set, 8 a literal) tracks
// the page's real memory at about 2.5x (calibration: isp9601, baobab1); past memoryBudgetMB (default 1,000, about 2.5 GB real,
// below a browser tab's heap) the solve stops with a message instead of the page crashing. Counting adds no solver work:
// each gate result is counted once as it is stored, and a large AND combination is checked every 65,536 new cut sets.
const estSets = (S) => { let n = S.length * 56; for (let i = 0; i < S.length; i++) n += S[i].length * 8; return n; };
function memCheck(ctx, extra) {
    if (!ctx.memBudget) return;
    const v = ctx.mem + (extra || 0);
    if (v > ctx.memBudget) throw new Error(`Memory guard: the intermediate cut sets would need about ${Math.round(v * 2.5 / 1e6).toLocaleString()} MB of memory (limit about ${Math.round(ctx.memBudget * 2.5 / 1e6).toLocaleString()} MB). Raise the probability truncation, set a maximum cut set order, or lower the cut set limit.`);
}
function solveGate(id, gate, negate, ctx, stack) {
    const key = id + SEP + (negate ? '1' : '0');
    if (ctx.memo.has(key)) return ctx.memo.get(key);
    if (gate.unresolved) {   // placeholder for an unresolved reference (e.g. a transfer): FALSE with a warning
        if (gate.unresolved !== true) ctx.stats.warnings.push(String(gate.unresolved));
        const r = []; ctx.memo.set(key, r); return r;
    }
    if (stack.has(key)) throw new Error(gate.tree
        ? `Circular logic detected at gate "${gateLabel(gate)}" in fault tree "${gate.tree}".`
        : `Circular logic detected at gate "${gateLabel(gate)}".`);
    stack.add(key);
    let type = String(gate.type || '').toUpperCase(); let childNeg = negate;
    if (type === 'NOR') { type = negate ? 'OR' : 'AND'; childNeg = !negate; }
    else if (type === 'NAND') { type = negate ? 'AND' : 'OR'; childNeg = !negate; }
    else if (type === 'OR' && negate) type = 'AND';
    else if (type === 'AND' && negate) type = 'OR';
    const kids = [];
    for (const c of gate.inputs || []) { const r = solveInput(c, childNeg, ctx, stack); if (r !== IGNORE) kids.push(r); }
    let result;
    if (kids.length === 0) { result = []; ctx.stats.warnings.push(`Gate "${gateLabel(gate)}" has no effective inputs; treated as FALSE.`); }
    else if (type === 'OR') { result = kids[0]; for (let i = 1; i < kids.length; i++) result = orSets(result, kids[i], ctx); }
    else if (type === 'AND') {
        const pool = kids.slice();
        while (pool.length > 1) { pool.sort((a, b) => a.length - b.length); const a = pool.shift(), b = pool.shift(); pool.push(andSets(a, b, ctx)); }
        result = pool[0];
    }
    else if (type === 'KOFN') {
        const m = kids.length; let n = Math.max(1, +gate.k || 1);
        if (negate) n = m - n + 1;   // NOT(k-of-n) = (n-k+1)-of-n of complements
        result = n > m ? [] : kOfN(kids, n, ctx);
    }
    else {
        ctx.stats.warnings.push(`Gate "${gateLabel(gate)}" has unsupported type "${gate.type}"; treated as OR.`);
        result = kids[0]; for (let i = 1; i < kids.length; i++) result = orSets(result, kids[i], ctx);
    }
    result = prune(result, ctx);
    stack.delete(key); if (ctx.memBudget) { ctx.mem += estSets(result); memCheck(ctx); } if (TIME.deadline) timeCheck(); ctx.memo.set(key, result);
    ctx.stats.gates++;
    if (ctx.onProgress) { const t = now(); if (t - ctx.lastProgress > 150) { ctx.lastProgress = t; ctx.onProgress({ gates: ctx.stats.gates, sets: result.length, gate: gateLabel(gate) }); } }
    return result;
}

/** Resolve a target (gate id, '/gate', event name, or {and:[...]} / {or:[...]}) into an input string. */
// ── alpha.19 (Curtis, STP-002): a change of approach when cut sets cannot be generated ───────────────────────────────
// When the cut set solver stops on the memory guard or the cut-set explosion guard, or ends with no cut sets because the
// truncation was raised automatically, the exact top event probability is computed from a BDD built directly from the
// logic (no cut sets). Variable ordering decides the BDD's size, so several orderings are tried in turn, each with a node
// budget: depth-first from the top; depth-first taking the largest branch first; most-referenced events first; the
// reverse of the first. Normal solves never enter this path.
const LOGIC_BDD = { maxNodes: 2000000 };
function logicOrderings(ctx, input) {
    const gateOf = (c) => { const comp = isComp(c); let base = comp ? c.slice(1) : c; if (Object.prototype.hasOwnProperty.call(ctx.gates, base)) return base; if (base.startsWith(RAW)) return null; if (ctx.subst && ctx.subst.has(base)) return ctx.subst.get(base); return null; };
    const evOf = (c) => { const comp = isComp(c); let base = comp ? c.slice(1) : c; if (base.startsWith(RAW)) base = base.slice(RAW.length); return base; };
    const size = new Map(); const sizeOf = (g, stack) => { if (size.has(g)) return size.get(g); if (stack.has(g)) return 1; stack.add(g); let n = 1; for (const c of ctx.gates[g].inputs || []) { const h = gateOf(c); n += h ? sizeOf(h, stack) : 1; } stack.delete(g); size.set(g, n); return n; };
    const refs = new Map();
    const dfs = (largestFirst) => { const order = [], seen = new Set(), seenG = new Set();
        const walk = (c) => { const g = gateOf(c); if (g) { if (seenG.has(g)) return; seenG.add(g); let kids = (ctx.gates[g].inputs || []).slice(); if (largestFirst) kids.sort((a, b) => { const ga = gateOf(a), gb = gateOf(b); return (gb ? sizeOf(gb, new Set()) : 1) - (ga ? sizeOf(ga, new Set()) : 1); }); kids.forEach(walk); }
            else { const e = evOf(c); if (!largestFirst) refs.set(e, (refs.get(e) || 0) + 1); if (!seen.has(e)) { seen.add(e); order.push(e); } } };
        walk(input); return order; };
    const o1 = dfs(false), o2 = dfs(true);
    const o3 = o1.slice().sort((a, b) => (refs.get(b) || 0) - (refs.get(a) || 0));
    const all = [['depth-first from the top', o1], ['largest branch first', o2], ['most-referenced events first', o3], ['reverse depth-first', o1.slice().reverse()]];
    const iv = interleavedOrder(ctx, input, gateOf, evOf);   // 1.3.0
    return iv ? [['interleaved by top event', iv]].concat(all.slice(0, 3)) : all;
}
// 1.3.0 (HZ-072): for a sequence target ({ and: [...] } with a complemented input: a working top event), the depth-first orders of
// its inputs, taken one event from each in turn. The systems of a multi-module facility are alike module by module; side by side,
// their diagrams stay narrow (an Aalo seismic sequence of five modules: 397,000 nodes, against 1,590,000 depth-first).
function interleavedOrder(ctx, input, gateOf, evOf) {
    const tg = gateOf(input); if (!tg) return null;
    const gate = ctx.gates[tg], kids = gate.inputs || [];
    if (gate.name !== 'target' || String(gate.type).toUpperCase() !== 'AND' || kids.length < 2 || !kids.some(isComp)) return null;
    const per = kids.map(c => { const o = [], seen = new Set(), sg = new Set();
        const w = x => { const g = gateOf(x); if (g) { if (sg.has(g)) return; sg.add(g); (ctx.gates[g].inputs || []).forEach(w); } else { const e = evOf(x); if (!seen.has(e)) { seen.add(e); o.push(e); } } };
        w(c); return o; });
    const out = [], s = new Set(), L = Math.max(...per.map(p => p.length));
    for (let i = 0; i < L; i++) for (const p of per) { const e = p[i]; if (e !== undefined && !s.has(e)) { s.add(e); out.push(e); } }
    return out;
}
// alpha.22: numeric keys (node ids < 2^22 under the 2,000,000-node budget), a cache cap, and a time check every 65,536
// new nodes (deadline in LOGIC_DEADLINE.t; 0 = none). Throws 'node budget' or 'logic time'.
const LOGIC_DEADLINE = { t: 0 };
const SH = 4194304;   // 2^22
function logicBdd(ctx, input, orderList, maxNodes) {
    const idx = new Map(orderList.map((e, i) => [e, i]));
    const V = [Infinity, Infinity], LO = [0, 0], HI = [0, 0], U = [];
    const mk = (v, l, h) => {
        if (l === h) return l;
        let m = U[v]; if (!m) m = U[v] = new Map();
        const k = l * SH + h; let id = m.get(k);
        if (id === undefined) {
            id = V.length; if (id > maxNodes) throw new Error('node budget');
            if ((id & 65535) === 0 && LOGIC_DEADLINE.t && now() > LOGIC_DEADLINE.t) throw new Error('logic time');
            V.push(v); LO.push(l); HI.push(h); m.set(k, id);
        }
        return id;
    };
    let cache = new Map();
    const app = (op, a, b) => {
        if (op === 0) { if (a === 0 || b === 0) return 0; if (a === 1) return b; if (b === 1) return a; }
        else { if (a === 1 || b === 1) return 1; if (a === 0) return b; if (b === 0) return a; }
        if (a === b) return a; if (a > b) { const t = a; a = b; b = t; }
        const k = (a * SH + b) * 2 + op; let r = cache.get(k); if (r !== undefined) return r;
        const va = V[a], vb = V[b];
        if (va === vb) r = mk(va, app(op, LO[a], LO[b]), app(op, HI[a], HI[b]));
        else if (va < vb) r = mk(va, app(op, LO[a], b), app(op, HI[a], b));
        else r = mk(vb, app(op, a, LO[b]), app(op, a, HI[b]));
        if (cache.size > 8000000) cache = new Map();
        cache.set(k, r); return r;
    };
    const negMemo = new Map();
    const neg = (a) => { if (a < 2) return 1 - a; let r = negMemo.get(a); if (r !== undefined) return r; r = mk(V[a], neg(LO[a]), neg(HI[a])); negMemo.set(a, r); return r; };
    const gm = new Map(); const warns = [];   // the cut set method's model warnings, in its words
    const evalInput = (c, stack) => {
        const comp = isComp(c); let base = comp ? c.slice(1) : c;
        let g = null;
        if (Object.prototype.hasOwnProperty.call(ctx.gates, base)) g = base;
        else if (base.startsWith(RAW)) base = base.slice(RAW.length);
        else if (ctx.subst && ctx.subst.has(base)) g = ctx.subst.get(base);
        let r;
        if (g) r = evalGate(g, stack);
        else { const f = ctx.flagOf(base); if (f === 'I') return IGNORE; r = f ? (f === 'T' ? 1 : 0) : mk(idx.has(base) ? idx.get(base) : (idx.set(base, idx.size), idx.size - 1), 0, 1); }
        if (r === IGNORE) return IGNORE;
        return comp ? neg(r) : r;
    };
    const evalGate = (g, stack) => {
        if (gm.has(g)) return gm.get(g);
        const gate = ctx.gates[g]; if (gate.unresolved) { if (gate.unresolved !== true) warns.push(String(gate.unresolved)); gm.set(g, 0); return 0; }
        if (stack.has(g)) throw new Error(`Circular logic detected at gate "${gateLabel(gate)}".`);
        stack.add(g);
        const kids = []; for (const c of gate.inputs || []) { const r = evalInput(c, stack); if (r !== IGNORE) kids.push(r); }
        const type = String(gate.type || '').toUpperCase(); let r;
        if (kids.length === 0) { r = 0; warns.push(`Gate "${gateLabel(gate)}" has no effective inputs; treated as FALSE.`); }
        else if (!['AND', 'NAND', 'OR', 'NOR', 'KOFN'].includes(type)) warns.push(`Gate "${gateLabel(gate)}" has unsupported type "${gate.type}"; treated as OR.`);
        if (kids.length === 0) {}
        else if (type === 'AND' || type === 'NAND') { r = 1; for (const k of kids) r = app(0, r, k); if (type === 'NAND') r = neg(r); }
        else if (type === 'KOFN') { const n = Math.max(1, +gate.k || 1); const m = new Map();
            const f = (i, need) => { if (need <= 0) return 1; if (kids.length - i < need) return 0; const key = i * 100000 + need; let v = m.get(key); if (v === undefined) { v = app(1, app(0, kids[i], f(i + 1, need - 1)), f(i + 1, need)); m.set(key, v); } return v; };
            r = n > kids.length ? 0 : f(0, n); }
        else { r = 0; for (const k of kids) r = app(1, r, k); if (type === 'NOR') r = neg(r); }
        stack.delete(g); gm.set(g, r); return r;
    };
    let root = evalInput(input, new Set()); if (root === IGNORE) root = 0;
    cache = null;
    const names = []; for (const [e, i] of idx) names[i] = e;
    const P = new Float64Array(V.length); P[0] = 0; P[1] = 1;
    for (let i = 2; i < V.length; i++) { const q = ctx.probOf(names[V[i]]); if (q === null || q === undefined || Number.isNaN(q)) return { p: null, nodes: V.length, missing: names[V[i]] }; P[i] = (1 - q) * P[LO[i]] + q * P[HI[i]]; }
    return { p: P[root], nodes: V.length, bdd: { V, LO, HI, names, root, P }, warns };
}
function hasNegation(ctx, input) {
    const seen = new Set(); const stack = [input];
    while (stack.length) {
        let c = stack.pop();
        if (isComp(c)) {   // a complemented house event (flag T / F / I) is a constant, not negation in the logic
            let b = c.slice(1); if (b.startsWith(RAW)) b = b.slice(RAW.length);
            const isGate = Object.prototype.hasOwnProperty.call(ctx.gates, b) || (ctx.subst && ctx.subst.has(b));
            if (isGate || !ctx.flagOf(b)) return true;
            continue;
        }
        let g = Object.prototype.hasOwnProperty.call(ctx.gates, c) ? c : (ctx.subst && ctx.subst.has(c) ? ctx.subst.get(c) : null);
        if (!g || seen.has(g)) continue; seen.add(g);
        const t = String(ctx.gates[g].type || '').toUpperCase(); if (t === 'NOR' || t === 'NAND') return true;
        for (const x of ctx.gates[g].inputs || []) stack.push(x);
    }
    return false;
}
function logicExact(ctx, input, lim) {
    const tried = []; const maxNodes = lim && lim.maxNodes || LOGIC_BDD.maxNodes;
    for (const [label, order] of logicOrderings(ctx, input).slice(0, lim && lim.orderings || 4)) {
        try {
            const r = logicBdd(ctx, input, order, maxNodes);
            if (r.p === null) return { p: null, tried, missing: r.missing };
            return Object.assign(r, { ordering: label, tried });
        }
        catch (e) { const m = String(e.message); if (m === 'logic time') return { p: null, tried, timedOut: true }; if (m !== 'node budget') throw e; tried.push(label); }
    }
    return { p: null, tried };
}
// alpha.21 (stage 2): minimal cut sets from the logic BDD — Rauzy's minimal solutions as a ZBDD (own node budget), then
// the sets at or above the truncation by a depth-first walk that drops a branch once its probability falls below it
// (adding an event only lowers a product); at most maxCutSets kept (the most probable), the listing threshold reported.
// For non-coherent logic the sets name the failed events only (as delete-term).
function logicCutSets(bdd, ctx, thr, maxSets, probOf) {
    const { V, LO, HI, names, root } = bdd; const ZV = [Infinity, Infinity], ZL = [0, 0], ZH = [0, 0], ZU = [];
    // 1.3.0: each minimal solution is the set of high branches of one path to 1, so the most probable such path bounds every
    // cut set listed; below the truncation there is nothing to list (complemented sequences at a sequence truncation, mostly)
    if (thr > 0) {
        const pq = names.map(n => { const q = probOf(n); return q === null || q === undefined ? 1 : q; });
        const M = new Float64Array(V.length); M[0] = 0; M[1] = 1;
        for (let i = 2; i < V.length; i++) M[i] = Math.max(M[LO[i]], pq[V[i]] * M[HI[i]]);
        if (M[root] < thr) return { cutSets: [], raised: null, zNodes: 0, bounded: true };
    }
    const zmk = (v, lo, hi) => { if (hi === 0) return lo; let m = ZU[v]; if (!m) m = ZU[v] = new Map(); const k = lo * SH + hi; let id = m.get(k);
        if (id === undefined) { id = ZV.length; if (id > LOGIC_BDD.maxNodes) throw new Error('node budget');
            if ((id & 65535) === 0 && LOGIC_DEADLINE.t && now() > LOGIC_DEADLINE.t) throw new Error('logic time');
            ZV.push(v); ZL.push(lo); ZH.push(hi); m.set(k, id); } return id; };
    const he = new Map(); const hasEmpty = (z) => { if (z < 2) return z === 1; let r = he.get(z); if (r === undefined) { r = hasEmpty(ZL[z]); he.set(z, r); } return r; };
    let wm = new Map();
    const without = (p, q) => {
        if (p === 0 || q === 0) return p; if (hasEmpty(q)) return 0; if (p === 1) return 1;
        const k = p * SH + q; let r = wm.get(k); if (r !== undefined) return r;
        const vp = ZV[p], vq = ZV[q];
        if (vp < vq) r = zmk(vp, without(ZL[p], q), without(ZH[p], q));
        else if (vq < vp) r = without(p, ZL[q]);
        else r = zmk(vp, without(ZL[p], ZL[q]), without(without(ZH[p], ZL[q]), ZH[q]));
        if (wm.size > 8000000) wm = new Map();
        wm.set(k, r); return r;
    };
    const mm = new Map();
    const minsol = (f) => { if (f < 2) return f; let r = mm.get(f); if (r !== undefined) return r; const k = minsol(LO[f]); r = zmk(V[f], k, without(minsol(HI[f]), k)); mm.set(f, r); return r; };
    const z = minsol(root); wm = null;
    const pv = names.map(n => { const q = probOf(n); return q === null || q === undefined ? 1 : q; });
    let limit = thr > 0 ? thr : 0; const out = []; const path = [];
    const walk = (x, pr) => {
        if (x === 0 || pr < limit) return;
        if (x === 1) { out.push({ ev: path.slice(), p: pr }); if (out.length > 4 * maxSets) { out.sort((a, b) => b.p - a.p); out.length = maxSets; limit = Math.max(limit, out[out.length - 1].p); } return; }
        walk(ZL[x], pr); path.push(ZV[x]); walk(ZH[x], pr * pv[ZV[x]]); path.pop();
    };
    walk(z, 1);
    // ordered as the cut set method orders them: events alphabetically within a cut set; the list by probability, then size,
    // then (a reproducible tie-break) the events
    const sets = out.map(o => ({ cs: o.ev.map(i => names[i]).sort(), p: o.p }));
    sets.sort((a, b) => b.p - a.p || a.cs.length - b.cs.length || a.cs.join().localeCompare(b.cs.join())); let raised = null;
    if (sets.length > maxSets) { sets.length = maxSets; raised = sets[sets.length - 1].p; }
    return { cutSets: sets.map(o => o.cs.map(n => ({ name: n, complement: false }))), raised, zNodes: ZV.length };
}
function logicResult(ctx, input, reason, ccfInfo, opts, t0, pre) {
    const r = pre ? pre.r : logicExact(ctx, input);
    let lc = pre ? pre.lc : null;
    if (!pre && r.p !== null && r.bdd && opts.logicCutSets !== false) {
        try { lc = logicCutSets(r.bdd, ctx, opts.truncation > 0 ? +opts.truncation : 0, ctx.maxCutSets, ctx.probOf); }
        catch (e) { const m = String(e.message); if (m !== 'node budget' && m !== 'logic time') throw e; lc = null; }
    }
    const msg = r.p !== null
        ? `${reason} The exact top event probability was computed instead from a BDD built directly from the logic (ordering: ${r.ordering}; ${r.nodes.toLocaleString()} nodes${r.tried.length ? '; tried before: ' + r.tried.join(', ') : ''}). ${lc ? ` The minimal cut sets were then derived from that BDD: ${lc.cutSets.length.toLocaleString()} at or above ${lc.raised ? 'the listing threshold ' + lc.raised.toExponential(1) + ' (the cut set limit)' : 'the truncation'}; complemented events are not listed (as delete-term).` : ' No cut sets were derived (the cut set diagram exceeded its node budget).'}`
        : r.missing ? `${reason} A BDD built directly from the logic was not used: event "${r.missing}" has no probability.`
        : r.timedOut ? `${reason} A BDD built directly from the logic did not finish within its time.`
        : `${reason} A BDD built directly from the logic also exceeded its node budget (${LOGIC_BDD.maxNodes.toLocaleString()}) with every ordering tried (${r.tried.join(', ')}).`;
    for (const w of (r.warns || [])) if (!ctx.stats.warnings.includes(w)) ctx.stats.warnings.push(w);
    if (reason) ctx.stats.warnings.push(msg);
    const cutSets = lc ? lc.cutSets : [];
    const csProbs = cutSets.map(cs => cs.reduce((a, e) => a * ctx.probOf(e.name), 1));
    // MCUB in the accurate form the cut set method uses (alpha.23; 1 − Π(1 − p) loses digits to cancellation)
    const mcub = cutSets.length ? -Math.expm1(csProbs.reduce((a, q) => a + Math.log1p(-q), 0)) : null;
    // the cut set limit trimmed the list: reported as the raised truncation, as the cut set method reports it (alpha.23)
    if (lc && lc.raised) { ctx.stats.autoTruncThreshold = lc.raised; if (lc.raised > ctx.truncThreshold) ctx.truncThreshold = lc.raised; }
    const q = { mcub, exact: r.p, exactMethod: r.p !== null ? 'BDD (logic)' : null, hybrid: null, hybridInfo: null, missing: [], csProbs, value: r.p, method: r.p !== null ? 'bdd' : null };
    const eventValues = {}; for (const cs of cutSets) for (const e of cs) if (!Object.prototype.hasOwnProperty.call(eventValues, e.name)) eventValues[e.name] = ctx.probOf(e.name);
    return { cutSets, quant: q, eventValues, ccf: ccfInfo,
        stats: Object.assign({}, ctx.stats, { elapsedMs: Math.round(now() - t0), truncThreshold: ctx.truncThreshold, requestedTruncThreshold: opts.truncation > 0 ? +opts.truncation : 0, maxOrder: ctx.maxOrder, count: cutSets.length, maxOrderFound: cutSets.reduce((m, c) => Math.max(m, c.length), 0), logicBdd: { ordering: r.ordering || null, nodes: r.nodes || null, tried: r.tried, cutSetNodes: lc ? lc.zNodes : null, listingThreshold: lc ? lc.raised : null, first: !!pre } }),
        engine: { version: VERSION } };
}
function targetInput(target, gates) {
    if (typeof target === 'string') return target;
    if (target && typeof target === 'object' && typeof target.gate === 'string') return target.gate;
    if (target && (Array.isArray(target.and) || Array.isArray(target.or))) {
        const id = SEP + 'target';
        gates[id] = { type: target.and ? 'AND' : 'OR', inputs: target.and || target.or, name: 'target' };
        return id;
    }
    throw new Error('Invalid target.');
}

/**
 * Solve one target. model = { gates: {id: {type, inputs, k, name, tree, unresolved}}, events: {...} }.
 * options: truncation, maxOrder, maxCutSets, maxGateSets, memoryBudgetMB (alpha.18; default 1000, 0 = off), timeBudgetSec (alpha.20; default 120, 0 = off), complements ('keep' | 'delete-term'),
 * context, qualitativeLevels, onProgress.
 * Returns { cutSets: [[{name, complement}]], quant, stats }.
 */
function solveCore(model, target, options) {
    const t0 = now();
    const opts = options || {};
    const gates = Object.assign(Object.create(null), (model && model.gates) || {});
    const tw = [];
    const tr = applyTransforms((model && model.events) || {}, gates, opts, tw);
    const lk = makeLookups(tr.events, opts.context, opts);
    const ccfInfo = tr.ccf && tr.ccf.groups.length ? tr.ccf.groups : null;
    const ctx = {
        gates, probOf: lk.probOf, flagOf: lk.flagOf, subst: tr.subst,
        truncThreshold: opts.truncation > 0 ? +opts.truncation : 0,
        maxOrder: opts.maxOrder > 0 ? +opts.maxOrder : 0,
        maxCutSets: opts.maxCutSets > 0 ? +opts.maxCutSets : 100000,
        maxGateSets: validateMaxGateSets(opts.maxGateSets),
        memo: new Map(), mem: 0, memBudget: (opts.memoryBudgetMB === 0 ? 0 : (+opts.memoryBudgetMB > 0 ? +opts.memoryBudgetMB : 1000)) * 1e6, probCache: new Map(), onProgress: opts.onProgress || null, lastProgress: 0,
        stats: { truncatedProb: 0, truncatedOrder: 0, gates: 0, autoTruncThreshold: null, deletedTerms: 0, warnings: tw }
    };
    const input = targetInput(target, gates);
    // alpha.22 (Curtis, 4 October 2026): logic first by default. Coherent logic (no NOT / NAND / complemented input reachable
    // from the top) without a maximum cut set order: the exact value from the logic BDD and the minimal cut sets derived from
    // it, within a first-attempt budget (logicFirstSec, default 15 s) and the node budget. Otherwise, or if that attempt does
    // not complete (time, nodes, an event without data), the cut set method as before. method: 'cutsets' or 'logic' forces one.
    if ((opts.method === undefined || opts.method === 'auto') && opts.logicFallback !== false && !ctx.maxOrder && !hasNegation(ctx, input)) {
        LOGIC_DEADLINE.t = now() + (+opts.logicFirstSec > 0 ? +opts.logicFirstSec : 15) * 1000;
        let pre = null;
        try {
            const r = logicExact(ctx, input, { maxNodes: 1000000, orderings: 1 });   // a first attempt: one ordering, 1,000,000 nodes
            if (r.p !== null && r.p > 0 && r.bdd) {   // a value of 0 (no cut sets) is left to the cut set method, which reports it as before
                const lc = logicCutSets(r.bdd, ctx, opts.truncation > 0 ? +opts.truncation : 0, ctx.maxCutSets, ctx.probOf);
                pre = { r, lc };
            }
        } catch (e) { const m = String(e.message); if (m !== 'node budget' && m !== 'logic time') throw e; }
        finally { LOGIC_DEADLINE.t = 0; }
        if (pre) return logicResult(ctx, input, null, ccfInfo, opts, t0, pre);
    }
    // option method: 'logic' — solve by the logic BDD directly (exact value, then the minimal cut sets from it); the default
    // remains the cut set method. Used to compare the two approaches.
    if (opts.method === 'logic') return logicResult(ctx, input, 'Logic BDD method selected.', ccfInfo, opts, t0);
    let sets;
    const tb = opts.timeBudgetSec === 0 ? 0 : (+opts.timeBudgetSec > 0 ? +opts.timeBudgetSec : 120);
    TIME.budget = tb; TIME.deadline = tb ? now() + tb * 1000 : 0;
    try { sets = solveInput(input, false, ctx, new Set()); }
    catch (e) {   // alpha.19: change of approach when cut sets cannot be generated (alpha.20: also past the time budget)
        TIME.deadline = 0;
        const m = String(e && e.message || e);
        if (/^Memory guard:|^Cut set explosion:|^Time budget:/.test(m) && opts.logicFallback !== false) return logicResult(ctx, input, m, ccfInfo, opts, t0);
        throw e;
    }
    finally { TIME.deadline = 0; }
    if (sets === IGNORE) sets = [];
    sets = prune(sets, ctx);
    if (opts.complements === 'delete-term') {
        let dropped = 0;
        const stripped = sets.map(cs => cs.filter(l => { if (isComp(l)) { dropped++; return false; } return true; }));
        ctx.stats.deletedTerms = dropped; sets = minimize(stripped);
    }
    const scored = sets.map(cs => ({ cs, p: csProb(cs, ctx) }));
    scored.sort((a, b) => {
        if (a.p === null && b.p === null) return a.cs.length - b.cs.length || a.cs.join().localeCompare(b.cs.join());
        if (a.p === null) return 1; if (b.p === null) return -1;
        return b.p - a.p || a.cs.length - b.cs.length;
    });
    const cutSets = scored.map(o => o.cs.map(l => ({ name: litBase(l), complement: isComp(l) })));
    // alpha.17 (Curtis, STP-002 O-4): one check after the solve — no cut sets left because the truncation was raised to keep
    // within the cut set limit is said plainly, so "no value" is not read as a zero probability.
    if (cutSets.length === 0 && ctx.stats.autoTruncThreshold && opts.logicFallback !== false) return logicResult(ctx, input, `No cut sets remained above the truncation raised automatically to ${(+ctx.stats.autoTruncThreshold).toExponential(1)} to stay within the cut set limit (${ctx.maxCutSets.toLocaleString()}).`, ccfInfo, opts, t0);
    if (cutSets.length === 0 && ctx.stats.autoTruncThreshold) ctx.stats.warnings.push(`No cut sets: every cut set fell below the truncation raised automatically to ${(+ctx.stats.autoTruncThreshold).toExponential(1)} to stay within the cut set limit (${ctx.maxCutSets.toLocaleString()}). Raise the cut set limit or lower the truncation; the top event probability is not zero.`);
    const quant = quantify(cutSets, lk.probOf);
    // alpha.19: the cut set limit raised the truncation, so the value from the cut sets is approximate — the exact value is
    // taken from a BDD built directly from the logic when it fits its node budget (only solves that reached the limit).
    if (ctx.stats.autoTruncThreshold && cutSets.length > 0 && opts.logicFallback !== false) {   // exact or not, the cut-set value covers only the cut sets kept
        const r = logicExact(ctx, input);
        if (r.p !== null) {
            ctx.stats.warnings.push(`The cut set limit (${ctx.maxCutSets.toLocaleString()}) raised the truncation to ${(+ctx.stats.autoTruncThreshold).toExponential(1)}; the top event probability is the exact value from a BDD built directly from the logic (ordering: ${r.ordering}; ${r.nodes.toLocaleString()} nodes). The cut sets shown are those above the raised truncation (${quant.method === 'bdd' ? 'exact BDD' : quant.method === 'hybrid' ? 'hybrid' : 'MCUB'} of those cut sets: ${(+quant.value).toExponential(4)}).`);
            Object.assign(quant, { exact: r.p, exactMethod: 'BDD (logic)', value: r.p, method: 'bdd' });
            ctx.stats.logicBdd = { ordering: r.ordering, nodes: r.nodes, tried: r.tried };
        }
    }
    const eventValues = {};   // plain object (it crosses the worker boundary); own-property checks only
    for (const cs of cutSets) for (const e of cs) if (!Object.prototype.hasOwnProperty.call(eventValues, e.name)) eventValues[e.name] = lk.probOf(e.name);
    return {
        cutSets, quant, eventValues, ccf: ccfInfo,
        stats: Object.assign({}, ctx.stats, {
            elapsedMs: Math.round(now() - t0), truncThreshold: ctx.truncThreshold,
            requestedTruncThreshold: opts.truncation > 0 ? +opts.truncation : 0, maxOrder: ctx.maxOrder,
            count: cutSets.length, maxOrderFound: cutSets.reduce((m, c) => Math.max(m, c.length), 0)
        }),
        engine: { version: VERSION }
    };
}

// ════════════════════════════════════════════════════════════════════════
// Layer 2 — transforms (Specification Section 5), applied to a copy of the model before solving:
//   1. house:      { NAME: 'true' | 'false' | 'ignore' } — per-run flag overrides
//   2. failed:     [NAME, ...] — probability 1 before solving; the events stay in the logic and in
//                  their cut sets (not TRUE events), truncation sees the 1, complements get 0
//   3. substitute: [{ event, with: NAME | [NAME...], withEvent: {model, params} }] — every use of
//                  `event` becomes OR(event, with...); withEvent defines a new event (e.g. fragility)
//   4. CCF detection and expansion (applyCcf, below)
// ════════════════════════════════════════════════════════════════════════
function applyTransforms(events, gates, opts, warnings) {
    const out = Object.assign({}, events);
    const isGate = n => Object.prototype.hasOwnProperty.call(gates, n);
    for (const [name, v] of Object.entries(opts.house || {})) {
        const m = String(v).toLowerCase();
        if (m !== 'true' && m !== 'false' && m !== 'ignore') throw new Error(`house override for "${name}" must be true, false or ignore (got ${v}).`);
        if (isGate(name)) { warnings.push(`House override "${name}" names a gate; overrides apply to basic events. Ignored.`); continue; }
        out[name] = { model: m };
    }
    for (const name of opts.failed || []) {
        if (isGate(name)) { warnings.push(`FAILED(${name}): "${name}" is a gate; FAILED applies to basic events. Ignored.`); continue; }
        out[name] = Object.assign({}, out[name] || {}, { model: 'prob', params: { p: 1 }, failed: true });
    }
    let subst = null;
    for (const s of opts.substitute || []) {
        if (!s || !s.event) continue;
        const withs = Array.isArray(s.with) ? s.with : [s.with];
        if (!subst) subst = new Map();
        let id = subst.get(s.event);
        if (!id) {
            id = SEP + 'sub:' + s.event;
            gates[id] = { type: 'OR', inputs: [RAW + s.event], name: s.event + ' (substituted)' };
            subst.set(s.event, id);
        }
        for (const w of withs) if (w) gates[id].inputs.push(w);
        if (s.withEvent && withs.length === 1) out[withs[0]] = s.withEvent;
    }
    const failedSet = new Set(opts.failed || []), houseSet = new Set(Object.keys(opts.house || {}));
    const ccf = applyCcf(out, gates, opts, failedSet, houseSet, warnings, (ev, add) => {
        if (!subst) subst = new Map();
        let id = subst.get(ev);
        if (!id) { id = SEP + 'sub:' + ev; gates[id] = { type: 'OR', inputs: [RAW + ev], name: ev + ' (with CCF)' }; subst.set(ev, id); }
        gates[id].inputs.push(add);
    });
    return { events: out, subst, ccf };
}

// expandCcf(model, options) (alpha.15): the model with its CCF written into the logic, for a client that combines
// several models (KUREAS-SEQ: one per system) and must keep each one's CCF as its own solve forms it. Every member X
// becomes OR(X, its CCF events) in the gates; the CCF events are added to the events. Solving the result without
// options.ccf gives the same cut sets and value as solving the model with it. Substitution gates are named
// SEP + 'sub:' + X; a client combining models renames them per model.
function expandCcf(model, options) {
    const gates = JSON.parse(JSON.stringify((model && model.gates) || {}));
    const warnings = [];
    const opts = { ccf: (options && options.ccf) || undefined };
    const t = applyTransforms((model && model.events) || {}, gates, opts, warnings);
    const sub = t.subst || new Map();
    const remap = (inp) => {
        const neg = inp.startsWith('/'); const n = neg ? inp.slice(1) : inp;
        const r = n.startsWith(RAW) ? n.slice(RAW.length) : (sub.has(n) ? sub.get(n) : n);
        return (neg ? '/' : '') + r;
    };
    for (const g of Object.values(gates)) if (Array.isArray(g.inputs)) g.inputs = g.inputs.map(x => typeof x === 'string' ? remap(x) : x);
    return { model: { gates, events: t.events }, ccf: t.ccf || null, warnings };
}

// ── CCF (Specification Section 5.1, revision 1.1) ──────────────────────
// Events are grouped by signature within a scope: failure mode, point value (two significant
// figures), distribution, component type and the effective CCF setting (failure mode → SSC →
// project). Each group is expanded in the logic before solving: every member X becomes
// OR(X, every CCF event that fails X). Beta: one event failing all m members, Q = beta·Q.
// Alpha (non-staggered, NUREG/CR-5485 eq. 5.7): one event per combination of k = 2..m members,
// Q_k = k/C(mm-1,kk-1)·α_kk/α_t·Q with mm = min(m,4), kk = min(k,mm) ("four or more").
// The independent events keep their full Q. Names follow KUREAS-SYS.
function ccfBinom(n, r) { let c = 1; for (let i = 1; i <= r; i++) c = c * (n - r + i) / i; return c; }
function ccfAlphaMultiplier(alpha, m, k) {
    const mm = Math.min(Math.max(m, 2), 4), kk = Math.min(Math.max(k, 2), mm);
    const a = alpha && (alpha[mm] || alpha[String(mm)]);
    if (!Array.isArray(a) || a.length < mm) throw new Error(`CCF alpha factors for group size ${mm} are missing.`);
    const v = a.map(x => { const n = +x; return isNaN(n) || n < 0 ? 0 : n; });
    const at = v.reduce((t, x, i) => t + (i + 1) * x, 0);
    if (!(at > 0)) return 0;
    return Math.min(1, kk / ccfBinom(mm - 1, kk - 1) * v[kk - 1] / at);
}
function ccfHeadOf(names) {
    let p = names[0] || '';
    for (let i = 1; i < names.length; i++) while (!names[i].startsWith(p) && p.length > 0) p = p.slice(0, -1);
    if (p.length < 2) p = names.map(n => n.charAt(0)).join('');
    return p.replace(/[\d_\-.]+$/, '') || 'CCF';
}
// Effective CCF setting of an event: { model, beta, alpha, key } or null (no CCF).
function ccfSettingOf(ev, proj) {
    const c = ev.ccf || {};
    const fmUse = c.use || 'inherit';
    const lvl = fmUse !== 'inherit' ? { use: fmUse, custom: c } : { use: (c.ssc && c.ssc.use) || 'project', custom: c.ssc || {} };
    let st = null;
    if (lvl.use === 'none') return null;
    if (lvl.use === 'project') { if (proj.model !== 'beta' && proj.model !== 'alpha') return null; st = proj; }
    else if (lvl.use === 'custom') st = lvl.custom;
    else throw new Error(`Unknown CCF use "${lvl.use}".`);
    if (st.model === 'beta') { const b = st.beta === undefined || st.beta === null || st.beta === '' ? 0.02 : +st.beta; return { model: 'beta', beta: b, betaUncertainty: st.betaUncertainty || null, key: 'beta:' + b + ':' + JSON.stringify(st.betaUncertainty || null) }; }
    if (st.model === 'alpha') return { model: 'alpha', alpha: st.alpha || {}, key: 'alpha:' + JSON.stringify(st.alpha || {}) };
    throw new Error(`CCF model must be beta or alpha (got ${st.model}).`);
}
function applyCcf(events, gates, opts, failedSet, houseSet, warnings, addToMember) {
    const proj = opts.ccf || {};
    if (proj.detect === false) return { groups: [] };
    const sep = proj.separator === undefined ? '_' : String(proj.separator);
    const cand = [];
    for (const name of Object.keys(events).sort()) {
        const ev = events[name]; if (!ev) continue;
        const t = ev.tags || {};
        if (t.ccf || t.ccfModelled || t.ccfEvent) continue;
        if (failedSet.has(name) || houseSet.has(name)) continue;
        const m = String(ev.model || 'prob');
        if (m === 'true' || m === 'false' || m === 'ignore' || m === 'screened') continue;
        if (!t.failureMode) continue;
        const st = ccfSettingOf(ev, proj); if (!st) continue;
        const pv = evaluateEvent(ev, opts.context, opts).p; if (pv === null) continue;
        const dist = String((ev.uncertainty && ev.uncertainty.dist) || 'cni').toLowerCase();
        const base = [t.ccfScope || '', t.failureMode, pv.toExponential(1), dist, t.componentType || ''].join('|');
        cand.push({ name, comp: String(t.component || name), fm: String(t.failureMode), p: pv, st, base, sig: base + '|' + st.key });
    }
    const bySig = new Map();
    for (const c of cand) { if (!bySig.has(c.sig)) bySig.set(c.sig, []); bySig.get(c.sig).push(c); }
    // Warn when otherwise identical events are kept apart only by their CCF settings.
    const byBase = new Map();
    for (const [sig, list] of bySig) { const b = list[0].base; if (!byBase.has(b)) byBase.set(b, []); byBase.get(b).push(list); }
    for (const [b, lists] of byBase) if (lists.length > 1 && lists.reduce((n, l) => n + l.length, 0) > 1)
        warnings.push(`CCF: ${lists.map(l => l.map(c => c.name).join(', ')).join(' | ')} match in failure mode, value, distribution and component type but have different CCF settings, so they form separate groups.`);
    // alpha.16 (Curtis): CCF is an extra failure mode only where two or more members of a group are ANDed — not in series.
    // Two members are ANDed when an AND gate, or a k-of-n gate with k >= 2, has them under two different inputs
    // (complemented inputs do not count). options.ccf.requireAnd === false keeps the earlier behaviour.
    const requireAnd = proj.requireAnd !== false;
    const groupMember = new Map();
    for (const [sig, list] of bySig) if (list.length >= 2) list.forEach(c => groupMember.set(c.name, sig));
    const andedPairs = new Set();
    if (requireAnd && groupMember.size) {
        const reach = new Map();
        const reachOf = (ref, stack) => {
            if (typeof ref !== 'string' || ref.startsWith('/')) return new Set();
            const n = ref.startsWith(RAW) ? ref.slice(RAW.length) : ref;
            if (!Object.prototype.hasOwnProperty.call(gates, n)) return groupMember.has(n) ? new Set([n]) : new Set();
            if (reach.has(n)) return reach.get(n);
            if (stack.has(n)) return new Set();
            stack.add(n);
            const out = new Set(); for (const c of gates[n].inputs || []) for (const x of reachOf(c, stack)) out.add(x);
            stack.delete(n); reach.set(n, out); return out;
        };
        for (const gn of Object.keys(gates)) {
            const gt = gates[gn], ty = String(gt.type || '').toUpperCase();
            if (!(ty === 'AND' || (ty === 'KOFN' && (+gt.k || 1) >= 2))) continue;
            const sets = (gt.inputs || []).map(c => [...reachOf(c, new Set())]);
            for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++)
                for (const a of sets[i]) for (const b of sets[j]) if (a !== b && groupMember.get(a) === groupMember.get(b)) andedPairs.add(a < b ? a + '|' + b : b + '|' + a);
        }
    }
    const anded = (names) => { if (!requireAnd) return true; for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) { const a = names[i], b = names[j]; if (andedPairs.has(a < b ? a + '|' + b : b + '|' + a)) return true; } return false; };
    const groups = []; const used = {};
    for (const sig of [...bySig.keys()].sort()) {
        const g = bySig.get(sig); if (g.length < 2) continue;
        if (!anded(g.map(c => c.name))) { warnings.push(`CCF: ${g.map(c => c.name).join(', ')} are never ANDed in the logic (e.g. in series), so no CCF event is added.`); continue; }
        const m = g.length, st = g[0].st, fm = g[0].fm, Q = g[0].p;
        const baseHead = ccfHeadOf(g.map(c => c.comp)); const hk = baseHead + '|' + fm;
        used[hk] = (used[hk] || 0) + 1; const dup = used[hk] > 1 ? used[hk] : 0;
        let head = dup ? baseHead + sep + '#' + dup : baseHead;
        // options.ccf.makeName(parts) lets a client build its own names from the same parts
        // (KUREAS-SYS internal keys); parts: { model, head, dup, fm, members, k, m, sfx, useTag, tail }.
        const makeName = typeof proj.makeName === 'function' ? proj.makeName : null;
        const grp = { signature: sig, scope: sig.split('|')[0], failureMode: fm, model: st.model, members: g.map(c => c.name), m, events: [] };
        const addEvent = (name, members, k, mult) => {
            if (Object.prototype.hasOwnProperty.call(events, name)) { warnings.push(`CCF event name "${name}" is already used by a basic event; the CCF event is named "${name}${sep}2".`); name = name + sep + '2'; }
            events[name] = { model: 'prob', params: { p: mult * Q }, tags: { ccfEvent: true, group: sig, members, k, m, multiplier: mult, ccfModel: st.model, betaUncertainty: st.model === 'beta' ? st.betaUncertainty : null } };
            grp.events.push({ name, members, k, multiplier: mult, probability: mult * Q });
            members.forEach(mb => addToMember(mb, name));
        };
        if (st.model === 'beta') addEvent(makeName ? makeName({ model: 'beta', head: baseHead, dup, fm, members: g.map(c => c.name), k: m, m }) : [head, fm, 'CCF'].join(sep), g.map(c => c.name), m, Math.min(1, st.beta));
        else {
            if (m > 20) throw new Error(`CCF group of ${m} events (${fm}) is too large to expand.`);
            const subsets = [];
            for (let mask = 1; mask < (1 << m); mask++) { const idx = []; for (let i = 0; i < m; i++) if (mask & (1 << i)) idx.push(i); if (idx.length >= 2) subsets.push(idx); }
            subsets.sort((a, b) => a.length - b.length || a.join(',').localeCompare(b.join(',')));
            for (const idx of subsets) {
                const sub = idx.map(i => g[i]); const comps = sub.map(c => c.comp);
                if (!anded(sub.map(c => c.name))) continue;   // alpha.16: only combinations with members ANDed in the logic
                let raw = comps[0]; for (let i = 1; i < comps.length; i++) while (!comps[i].startsWith(raw) && raw.length > 0) raw = raw.slice(0, -1);
                const sfx = comps.map(n => n.slice(raw.length).replace(/^[_\-.]+/, '')).sort();
                const tag = sfx.every(x => x.length === 1) ? sfx.join('') : sfx.join(sep);
                const useTag = !!tag && (head.length + tag.length) <= 36, tail = comps.map(n => n.slice(-2)).sort().join('');
                const prefix = useTag ? head + sep + tag : head + sep + idx.length + 'OF' + m + sep + tail;
                const nm = makeName ? makeName({ model: 'alpha', head: baseHead, dup, fm, members: sub.map(c => c.name), comps, k: idx.length, m, sfx, useTag, tail }) : [prefix, fm, 'CCF'].join(sep);
                addEvent(nm, sub.map(c => c.name), idx.length, ccfAlphaMultiplier(st.alpha, m, idx.length));
            }
        }
        groups.push(grp);
    }
    return { groups };
}

// ════════════════════════════════════════════════════════════════════════
// Sequences and weighted targets (Specification Sections 4.3, 6.2, 6.3)
// ════════════════════════════════════════════════════════════════════════
// A target { and: [inputs] } is a sequence: complemented gates ('/SYS') are the success branches.
// options.successBranch:
//   'full-complement' (default) — /SYS stays in the logic and is solved exactly with the failures
//   'ignore'    — success branches contribute 1.0 (dropped from the logic)
//   'one-minus' — dropped from the logic; the result is multiplied by (1 - P(SYS))
//   'threshold' — as one-minus, but only when (1 - P) < options.successThreshold, else 1.0
// A weight (number, or { ie: NAME } with model.initiatingEvents[NAME].frequency) turns the target
// into a frequency; the truncation is then a frequency cutoff and the logic is solved at
// truncation / weight (SAPHIRE convention).
const SUCCESS_MODES = ['full-complement', 'ignore', 'one-minus', 'threshold'];
function resolveWeight(w, model) {
    if (w === undefined || w === null) return null;
    if (typeof w === 'number' || typeof w === 'string') { const v = +w; if (!(v >= 0)) throw new Error('weight must be a non-negative number'); return v; }
    if (w.ie) {
        const ie = model && model.initiatingEvents && model.initiatingEvents[w.ie];
        const f = ie ? +ie.frequency : NaN;
        if (!(f >= 0)) throw new Error(`Initiating event "${w.ie}" has no frequency.`);
        return f;
    }
    throw new Error('Invalid weight.');
}
function solve(model, target, options) {
    const opts = Object.assign({}, options || {});
    const weight = resolveWeight(target && typeof target === 'object' && !Array.isArray(target) && target.weight !== undefined ? target.weight : opts.weight, model);
    const mode = opts.successBranch || 'full-complement';
    if (!SUCCESS_MODES.includes(mode)) throw new Error(`successBranch must be one of ${SUCCESS_MODES.join(', ')} (got ${mode}).`);
    const freqTrunc = opts.truncation > 0 ? +opts.truncation : 0;
    const solveOpts = Object.assign({}, opts);
    if (weight !== null && weight > 0 && freqTrunc > 0) solveOpts.truncation = Math.min(1, freqTrunc / weight);
    const gates = (model && model.gates) || {};
    const isGate = n => Object.prototype.hasOwnProperty.call(gates, n);
    let logicTarget = target, factors = [];
    if (target && typeof target === 'object' && Array.isArray(target.and) && mode !== 'full-complement') {
        const kept = [], success = [];
        for (const i of target.and) { if (isComp(i) && isGate(i.slice(1))) success.push(i.slice(1)); else kept.push(i); }
        logicTarget = { and: kept };
        if (mode !== 'ignore') {
            const x = +opts.successThreshold;
            if (mode === 'threshold' && !(x >= 0 && x <= 1)) throw new Error('successThreshold must be between 0 and 1 for the threshold mode.');
            const sysOpts = Object.assign({}, opts, { onProgress: null, weight: undefined, successBranch: undefined });
            for (const g of success) {
                const r = solveCore(model, g, sysOpts);
                const p = r.quant.value;
                let f = 1;
                if (p !== null && p !== undefined) { const q = Math.max(0, Math.min(1, 1 - p)); f = mode === 'threshold' ? (q < x ? q : 1) : q; }
                factors.push({ gate: g, probability: p === undefined ? null : p, factor: f });
            }
        } else factors = success.map(g => ({ gate: g, probability: null, factor: 1 }));
    }
    // A sequence whose top events all work, with the success branches taken out of the logic (ignore, one-minus,
    // threshold), needs nothing to fail: its logic is TRUE (one empty cut set, probability 1), times the factors.
    const r = (logicTarget && Array.isArray(logicTarget.and) && logicTarget.and.length === 0)
        ? { cutSets: [[]], quant: quantify([[]], () => null), eventValues: {}, ccf: null,
            stats: { truncatedProb: 0, truncatedOrder: 0, gates: 0, autoTruncThreshold: null, deletedTerms: 0, warnings: [], elapsedMs: 0,
                     truncThreshold: 0, requestedTruncThreshold: 0, maxOrder: 0, count: 1, maxOrderFound: 0 }, engine: { version: VERSION } }
        : solveCore(model, logicTarget, solveOpts);
    const isSeq = target && typeof target === 'object' && (Array.isArray(target.and) || Array.isArray(target.or));
    if (isSeq || weight !== null) {
        const mult = factors.reduce((m, f) => m * f.factor, 1);
        const p = r.quant.value === null || r.quant.value === undefined ? null : r.quant.value * mult;
        r.sequence = {
            successBranch: Array.isArray(target && target.and) ? mode : null, factors,
            probability: p, weight, frequency: weight !== null && p !== null ? weight * p : null,
            frequencyTruncation: weight !== null ? freqTrunc : null, probabilityTruncation: solveOpts.truncation > 0 ? +solveOpts.truncation : 0
        };
    }
    return r;
}

// ════════════════════════════════════════════════════════════════════════
// Layer 4 — quantification (Specification Section 7)
// ════════════════════════════════════════════════════════════════════════
const BDD_LIMITS = { maxCutSets: 10000, maxEvents: 2000, maxNodes: 2000000, maxWork: 20000000 };

const asProbOf = probs => typeof probs === 'function' ? probs
    : (name => (probs && Object.prototype.hasOwnProperty.call(probs, name) && probs[name] !== undefined) ? probs[name] : null);

/**
 * Quantify cut sets ([[{name, complement}]]) with a probability lookup (function or {name: p}).
 * Returns { mcub, exact, exactMethod, hybrid, hybridInfo, missing, csProbs, value, method }.
 * value/method: the result to report — exact BDD when available, else the hybrid, else MCUB.
 */
function quantify(cutSets, probs) {
    const probOf = asProbOf(probs);
    const csProbs = []; const missing = new Set(); let allKnown = true;
    for (const cs of cutSets) {
        let p = 1;
        for (const ev of cs) { const q = probOf(ev.name); if (q === null || q === undefined) { missing.add(ev.name); allKnown = false; p = null; break; } p *= ev.complement ? 1 - q : q; }
        csProbs.push(p);
    }
    if (!allKnown || cutSets.length === 0) return { mcub: null, exact: null, exactMethod: null, hybrid: null, hybridInfo: null, missing: [...missing], csProbs, value: null, method: null };
    let lg = 0; for (const p of csProbs) lg += Math.log1p(-p);
    const mcub = -Math.expm1(lg);
    let exact = null, exactMethod = null, bddKept = null;
    const nEvents = new Set(cutSets.flat().map(e => e.name)).size;
    let tried = false;
    if (cutSets.length <= BDD_LIMITS.maxCutSets && nEvents <= BDD_LIMITS.maxEvents) {
        tried = true;
        try { const c = bddCompile(cutSets); exact = bddEval(c, c.names.map(nm => probOf(nm))); exactMethod = 'BDD'; bddKept = c; } catch (e) { exact = null; exactMethod = null; }
    }
    const h = exact === null ? hybridProbability(cutSets, csProbs, probOf, tried) : null;
    const value = exact !== null ? exact : (h ? h.p : mcub);
    const method = exact !== null ? 'bdd' : (h ? 'hybrid' : 'mcub');
    const q = { mcub, exact, exactMethod, hybrid: h ? h.p : null, hybridInfo: h, missing: [], csProbs, value, method };
    // The compiled BDD (exact, or the X part of the hybrid) is kept, not enumerable, so an evaluator
    // (importance, Monte Carlo) reuses it instead of compiling again; it never crosses a worker boundary.
    const kept = exact !== null ? bddKept : (h ? h._bdd : null);
    if (kept) Object.defineProperty(q, '_bdd', { value: kept, enumerable: false });
    return q;
}
// X = the most probable cut sets, grown by doubling from 50 while the BDD fits a quarter of the work
// budget; Y = the rest. p = 1 - (1 - P_BDD(X))(1 - MCUB(Y)).
function hybridProbability(cutSets, csProbs, probOf, fullTried) {
    const idx = cutSets.map((_, i) => i).sort((a, b) => csProbs[b] - csProbs[a]);
    const cap = Math.min(BDD_LIMITS.maxCutSets, fullTried ? Math.floor(idx.length / 2) : idx.length);
    const budget = Math.floor(BDD_LIMITS.maxWork / 4);
    let best = null, n = Math.min(50, cap);
    while (n >= 1) {
        const ev = new Set(); for (let k = 0; k < n; k++) for (const e of cutSets[idx[k]]) ev.add(e.name);
        if (ev.size > BDD_LIMITS.maxEvents) break;
        try { const c = bddCompile(idx.slice(0, n).map(i => cutSets[i]), budget); best = { n, pX: bddEval(c, c.names.map(nm => probOf(nm))), c }; } catch (e) { break; }
        if (n >= cap) break; n = Math.min(cap, n * 2);
    }
    if (!best) return null;
    let lg = 0; for (let k = best.n; k < idx.length; k++) lg += Math.log1p(-csProbs[idx[k]]);
    const pY = -Math.expm1(lg);
    const out = { p: 1 - (1 - best.pX) * (1 - pY), pX: best.pX, pY, nX: best.n, nY: idx.length - best.n };
    Object.defineProperty(out, '_bdd', { value: best.c, enumerable: false });
    return out;
}
function mcub(cutSets, probs, override) {
    const probOf = asProbOf(probs);
    let lg = 0;
    for (const cs of cutSets) {
        let p = 1;
        for (const ev of cs) {
            const q = override && Object.prototype.hasOwnProperty.call(override, ev.name) ? override[ev.name] : probOf(ev.name);
            if (q === null || q === undefined) return null;
            p *= ev.complement ? 1 - q : q;
        }
        lg += Math.log1p(-p);
    }
    return -Math.expm1(lg);
}
function bddProbability(cutSets, probs, maxWork) {
    const probOf = asProbOf(probs);
    const c = bddCompile(cutSets, maxWork);
    return bddEval(c, c.names.map(nm => probOf(nm)));
}
// Exact union probability by a reduced ordered BDD: the KUREAS BDD standard (co-occurrence variable
// order, built by apply with pairwise balanced OR of cut set chains, open-addressing unique table and a
// lossy computed cache). Taken verbatim from KUREAS-FTL 1.5, which shares it with KUREAS-SYS and -SEQ.
// Past the work budget (OR steps) or the node budget the build throws and the caller uses the hybrid.
// Returns { names, V, LO, HI, n, root }: nodes children-first, so bddEval is one forward pass.
function bddCompile(cutSets,maxWork){
maxWork=maxWork||BDD_LIMITS.maxWork;
const MAX_NODES=BDD_LIMITS.maxNodes;
let work=0;
const litPairs=cutSets.map(cs=>cs.map(e=>({b:e.name,neg:!!e.complement})));
const baseLists=litPairs.map(c=>c.map(x=>x.b));
const freq=new Map();for(const c of baseLists)for(const b of c)freq.set(b,(freq.get(b)||0)+1);
// Variable order (the KUREAS BDD standard, shared by KUREAS-FTL, KUREAS-SYS and KUREAS-SEQ): co-occurrence.
// Start with the most frequent event, then repeatedly place the unplaced event that shares the most cut
// sets with the events already placed (ties: more frequent, then name). The events of a cut set end up next
// to each other, which keeps the BDD small; ordering by frequency alone interleaves unrelated cut sets.
const order = [];
{
    const byEv = new Map();
    baseLists.forEach((c, i) => c.forEach(b => { let a = byEv.get(b); if (!a) { a = []; byEv.set(b, a); } a.push(i); }));
    const all = Array.from(freq.keys()).sort((a, b) => (freq.get(b) - freq.get(a)) || (a < b ? -1 : a > b ? 1 : 0));
    const score = new Map(), placed = new Set();
    while (order.length < all.length) {
        let best = null, bs = -1;
        for (const e of all) { if (placed.has(e)) continue; const s = score.get(e) || 0; if (s > bs) { bs = s; best = e; } }
        placed.add(best); order.push(best);
        for (const i of byEv.get(best)) for (const b of baseLists[i]) if (!placed.has(b)) score.set(b, (score.get(b) || 0) + 1);
    }
}
// Built by apply (the KUREAS BDD standard): each cut set is a chain of nodes and the chains are ORed pairwise
// (balanced), so the cost follows the size of the BDD rather than the number of cut sets. X and NOT-X are one
// variable (NOT-X takes the low branch). Memory is bounded: nodes live in typed arrays with an open-addressing
// unique table, and OR results in a lossy computed cache that grows with the BDD (to 2^21 entries), so a small build
// stays cheap and a large one stays near 100 MB.
// Past the work budget (OR steps) or the node budget the build throws, so the caller can use the BDD-MCUB hybrid.
// Returns { names, V, LO, HI, n, root }: nodes 0 = FALSE and 1 = TRUE, then children before parents, with
// V[i] an index into names, so evaluation is one forward pass (bddEval).
const level = new Map(); order.forEach((b, i) => level.set(b, i));
const nv = order.length;
let cap = 4096, Vb = new Int32Array(cap), Hb = new Int32Array(cap), Lb = new Int32Array(cap), nb = 2;
Vb[0] = Vb[1] = nv; Hb[1] = Lb[1] = 1;
let tMask = 8191, table = new Int32Array(tMask + 1);            // unique table: node ids (0 = empty slot)
const hash3 = (v, h, l) => (Math.imul(v, 0x9E3779B1) ^ Math.imul(h, 0x85EBCA77) ^ Math.imul(l, 0xC2B2AE3D)) >>> 0;
const mk = (v, h, l) => {
    if (h === l) return h;
    let i = hash3(v, h, l) & tMask, x;
    while ((x = table[i]) !== 0) { if (Vb[x] === v && Hb[x] === h && Lb[x] === l) return x; i = (i + 1) & tMask; }
    if (nb >= MAX_NODES) throw new Error('BDD node budget exceeded');
    if (nb >= cap) { cap *= 2; const g = (a) => { const b = new Int32Array(cap); b.set(a); return b; }; Vb = g(Vb); Hb = g(Hb); Lb = g(Lb); }
    x = nb++; Vb[x] = v; Hb[x] = h; Lb[x] = l; table[i] = x;
    if (nb * 2 > tMask) {                                          // keep the table at most half full
        tMask = tMask * 2 + 1; table = new Int32Array(tMask + 1);
        for (let y = 2; y < nb; y++) { let j = hash3(Vb[y], Hb[y], Lb[y]) & tMask; while (table[j] !== 0) j = (j + 1) & tMask; table[j] = y; }
        if (cMask < 2097151 && cMask < tMask) { cMask = Math.min(2097151, tMask); cA = new Int32Array(cMask + 1); cB = new Int32Array(cMask + 1); cR = new Int32Array(cMask + 1); }
    }
    return x;
};
let cMask = 16383, cA = new Int32Array(cMask + 1), cB = new Int32Array(cMask + 1), cR = new Int32Array(cMask + 1);   // grows with the unique table, up to 2^21
const or = (a, b) => {
    if (a === 1 || b === 1) return 1;
    if (a === 0) return b;
    if (b === 0 || a === b) return a;
    if (a > b) { const t = a; a = b; b = t; }
    const ci = (Math.imul(a, 0x9E3779B1) ^ Math.imul(b, 0x85EBCA77)) >>> 11 & cMask;
    if (cA[ci] === a && cB[ci] === b) return cR[ci];
    if (++work > maxWork) throw new Error('BDD work budget exceeded');
    const va = Vb[a], vb = Vb[b];
    let r;
    if (va === vb) r = mk(va, or(Hb[a], Hb[b]), or(Lb[a], Lb[b]));
    else if (va < vb) r = mk(va, or(Hb[a], b), or(Lb[a], b));
    else r = mk(vb, or(a, Hb[b]), or(a, Lb[b]));
    cA[ci] = a; cB[ci] = b; cR[ci] = r;
    return r;
};
// OR the cut sets in lexicographic order of their variable levels, so neighbours share leading variables.
const litLists = litPairs.map(c => c.map(x => ({ v: level.get(x.b), neg: x.neg })).sort((x, y) => x.v - y.v));
litLists.sort((a, b) => { const m = Math.min(a.length, b.length); for (let i = 0; i < m; i++) { if (a[i].v !== b[i].v) return a[i].v - b[i].v; if (a[i].neg !== b[i].neg) return a[i].neg ? 1 : -1; } return a.length - b.length; });
let terms = [];
for (const asc of litLists) {
    let node = 1, bad = false;
    for (let i = asc.length - 1; i >= 0; i--) {
        if (i < asc.length - 1 && asc[i].v === asc[i + 1].v) { if (asc[i].neg !== asc[i + 1].neg) { bad = true; break; } continue; }
        node = asc[i].neg ? mk(asc[i].v, 0, node) : mk(asc[i].v, node, 0);
    }
    if (!bad) terms.push(node);
}
while (terms.length > 1) {
    const next = [];
    for (let i = 0; i < terms.length; i += 2) next.push(i + 1 < terms.length ? or(terms[i], terms[i + 1]) : terms[i]);
    terms = next;
}
const top = terms.length ? terms[0] : 0;
if (top < 2) return { names: order, V: null, LO: null, HI: null, n: 2, root: top };
// Keep only the nodes reachable from the root, children before parents.
const topo = [], seen = new Uint8Array(nb), stack = [top];
while (stack.length) {
    const x = stack[stack.length - 1];
    if (x < 2 || seen[x] === 2) { stack.pop(); continue; }
    if (seen[x] === 0) { seen[x] = 1; if (Hb[x] >= 2 && !seen[Hb[x]]) stack.push(Hb[x]); if (Lb[x] >= 2 && !seen[Lb[x]]) stack.push(Lb[x]); }
    else { seen[x] = 2; topo.push(x); stack.pop(); }
}
const idx = new Int32Array(nb); idx[1] = 1;
topo.forEach((x, i) => { idx[x] = i + 2; });
const n = topo.length + 2;
const V = new Int32Array(n), HI = new Int32Array(n), LO = new Int32Array(n);
V[0] = V[1] = nv;
topo.forEach((x, i) => { V[i + 2] = Vb[x]; HI[i + 2] = idx[Hb[x]]; LO[i + 2] = idx[Lb[x]]; });
return { names: order, V, LO, HI, n, root: n - 1 };
}
function bddEval(c,pv){if(c.root<2)return c.root;const{V,LO,HI,n}=c;const P=c._P||(c._P=new Float64Array(n));/* reused across evaluations (Monte Carlo trials) */P[1]=1;
  for(let i=2;i<n;i++){const p=pv[V[i]];P[i]=p*P[HI[i]]+(1-p)*P[LO[i]];}
  return Math.max(0,Math.min(1,P[c.root]));
}

// Partial derivatives of a compiled BDD's probability with respect to every variable, in one
// backward pass: dP/dp_v = Σ over nodes on v of reach(node) · (P(hi) − P(lo)). P is linear in each
// p_v (every variable appears at most once on a path), so P(v=1) = P + (1 − p_v)·dP/dp_v and
// P(v=0) = P − p_v·dP/dp_v exactly. Returns { P, d: Float64Array over c.names }.
function bddGradient(c, pv) {
    const nv = c.names.length, d = new Float64Array(nv);
    if (c.root < 2) return { P: c.root, d };
    const { V, LO, HI, n } = c; const P = new Float64Array(n); P[1] = 1;
    for (let i = 2; i < n; i++) { const p = pv[V[i]]; P[i] = p * P[HI[i]] + (1 - p) * P[LO[i]]; }
    const R = new Float64Array(n); R[c.root] = 1;
    for (let i = c.root; i >= 2; i--) {
        const r = R[i]; if (r === 0) continue;
        const v = V[i], p = pv[v];
        d[v] += r * (P[HI[i]] - P[LO[i]]);
        R[HI[i]] += r * p; R[LO[i]] += r * (1 - p);
    }
    return { P: Math.max(0, Math.min(1, P[c.root])), d };
}
// MCUB 1 − Π(1 − q_cs) with each event set to 1 and to 0, touching only the cut sets that hold it.
function mcubSensitivities(cutSets, probOf) {
    const terms = new Float64Array(cutSets.length); const byEv = new Map(); let lg = 0;
    for (let i = 0; i < cutSets.length; i++) {
        let q = 1; for (const e of cutSets[i]) { const p = probOf(e.name); q *= e.complement ? 1 - p : p; if (!byEv.has(e.name)) byEv.set(e.name, []); byEv.get(e.name).push(i); }
        terms[i] = Math.log1p(-q); lg += terms[i];
    }
    const at = (name, v) => {
        let l = lg;
        for (const i of byEv.get(name) || []) {
            let q = 1; for (const e of cutSets[i]) { const p = e.name === name ? v : probOf(e.name); q *= e.complement ? 1 - p : p; }
            l += Math.log1p(-q) - terms[i];
        }
        return -Math.expm1(l);
    };
    return { P: -Math.expm1(lg), at };
}

// ════════════════════════════════════════════════════════════════════════
// Layer 5 — importance (Specification Section 8)
// ════════════════════════════════════════════════════════════════════════
// An evaluator re-quantifies a cut set list for any event probabilities with the method (and, for
// the hybrid, the X/Y split) that quantify() chose for the point values, so importance measures and
// Monte Carlo trials use the same method as the reported value (ENG-Q2).
function makeEvaluator(cutSets, probOf, q) {
    q = q || quantify(cutSets, probOf);
    if (q.value === null || q.value === undefined) return null;
    if (q.method === 'bdd') {
        const c = q._bdd || bddCompile(cutSets);
        return { method: 'bdd', names: c.names, eval: pf => bddEval(c, c.names.map(pf)),
            sens: pf => { const pv = c.names.map(pf); const g = bddGradient(c, pv); const ix = new Map(c.names.map((n, i) => [n, i]));
                return { P: g.P, at: (name, v) => { const i = ix.get(name); if (i === undefined) return g.P; const val = g.P + (v - pv[i]) * g.d[i]; return Math.max(0, Math.min(1, val)); } }; } };
    }
    if (q.method === 'hybrid') {
        const csProbs = q.csProbs;
        const idx = cutSets.map((_, i) => i).sort((a, b) => csProbs[b] - csProbs[a]);
        const nX = q.hybridInfo.nX;
        const X = idx.slice(0, nX).map(i => cutSets[i]), Y = idx.slice(nX).map(i => cutSets[i]);
        const c = (q.hybridInfo && q.hybridInfo._bdd) || bddCompile(X, Math.floor(BDD_LIMITS.maxWork / 4));
        return { method: 'hybrid', nX, split: pf => ({ pX: bddEval(c, c.names.map(pf)), pY: mcub(Y, pf) }),
            eval: pf => { const pX = bddEval(c, c.names.map(pf)); const pY = mcub(Y, pf); return 1 - (1 - pX) * (1 - pY); },
            sens: pf => { const pv = c.names.map(pf); const g = bddGradient(c, pv); const ix = new Map(c.names.map((n, i) => [n, i])); const my = mcubSensitivities(Y, pf);
                const px = (name, v) => { const i = ix.get(name); return i === undefined ? g.P : Math.max(0, Math.min(1, g.P + (v - pv[i]) * g.d[i])); };
                return { P: 1 - (1 - g.P) * (1 - my.P), at: (name, v) => 1 - (1 - px(name, v)) * (1 - my.at(name, v)) }; } };
    }
    return { method: 'mcub', eval: pf => mcub(cutSets, pf), sens: pf => mcubSensitivities(cutSets, pf) };
}
// The measures of one event from the top value P and the top values with the event at 1 (P1) and 0 (P0).
// RIR (RAW) = P1/P; RRR (RRW) = P/P0 (Infinity when P0 = 0); FV = (P - P0)/P; Birnbaum = P1 - P0;
// SWIM = FV + (1 - 1/RIR)^7.64, the second term taken as 0 when RIR < 1 (NUREG/CR-5632).
function measuresOf(P, P1, P0) {
    const fv = P > 0 ? (P - P0) / P : 0; const raw = P > 0 ? P1 / P : null; const rrw = P0 > 0 ? P / P0 : Infinity;
    const swim = (raw !== null && raw > 0) ? fv + Math.pow(Math.max(0, 1 - 1 / raw), 7.64) : null;
    return { fv, raw, rrw, birnbaum: P1 - P0, swim };
}
// MCUB from cut set probabilities: 1 - Π(1 - P_i) as -expm1(Σ log1p(-P_i)), each P_i limited to [0, 1].
function mcubFromProbabilities(ps) { let lg = 0; for (const p of ps) lg += Math.log1p(-Math.min(1, Math.max(0, p))); return -Math.expm1(lg); }
// Rows { name, prob, count, fv, raw, rrw, birnbaum, swim, method } sorted by FV desc.
// RIR (RAW) = P(X=1)/P; RRR (RRW) = P/P(X=0); FV = (P - P(X=0))/P; Birnbaum = P(X=1) - P(X=0);
// SWIM = FV + (1 - 1/RIR)^7.64 (NUREG/CR-5632).
// options.method: 'auto' (default: the method of the reported value) or 'mcub' (the former
// KUREAS-FTL behaviour, kept for clients until they switch).
function importance(cutSets, probs, options) {
    const probOf = asProbOf(probs);
    if (!cutSets || cutSets.length === 0) return [];
    const method = (options && options.method) || 'auto';
    let ev, P;
    if (method === 'mcub') { ev = { method: 'mcub', eval: pf => mcub(cutSets, pf) }; P = mcub(cutSets, probOf, null); }
    else { ev = makeEvaluator(cutSets, probOf); if (!ev) return []; const sn = ev.sens(probOf); P = sn.P; ev = { method: ev.method, at: sn.at }; }
    if (P === null) return [];
    const counts = new Map(); for (const cs of cutSets) for (const e of cs) counts.set(e.name, (counts.get(e.name) || 0) + 1);
    const out = [];
    for (const [name, count] of counts) {
        const p = probOf(name); if (p === null || p === undefined) continue;
        const P1 = ev.at ? ev.at(name, 1) : ev.eval(n => n === name ? 1 : probOf(n));
        const P0 = ev.at ? ev.at(name, 0) : ev.eval(n => n === name ? 0 : probOf(n));
        const mm = measuresOf(P, P1, P0);
        out.push({ name, prob: p, count, fv: mm.fv, raw: mm.raw, rrw: mm.rrw, birnbaum: mm.birnbaum, swim: mm.swim, method: ev.method });
    }
    out.sort((a, b) => b.fv - a.fv || b.birnbaum - a.birnbaum);
    return out;
}

// ════════════════════════════════════════════════════════════════════════
// Layer 6 — uncertainty (Monte Carlo, Specification Section 9)
// ════════════════════════════════════════════════════════════════════════
// uncertainty(model, targets, options, mc): targets is one target or a list (Section 4.3); the value of
// a trial is Σ weight_i · P_i (· success-branch factors), each P_i re-quantified with the method and
// hybrid split of its point solve. mc: { samples = 10000, seed = 12345, correlate = true, chunk = 1000 }.
// Chunk c uses the stream chunkSeed(seed, c), so the samples do not depend on how chunks are shared
// between workers. Distributions describe lambda (run, standby, repair), p (prob, demand) or the
// value itself (other models); CCF events follow their group: (sampled beta factor, or the fixed alpha
// multiplier) × (sampled Q of the group's first member). IE frequencies are sampled when they carry a
// distribution. Samples of an unbounded distribution (Normal) outside the valid range are counted and,
// like every point value, limited to [0, 1] when they become a probability.
const MC_DESCRIBES = { run: 'lambda', standby: 'lambda', repair: 'lambda', demand: 'p', prob: 'p' };
function eventSampler(ev, opts) {
    const m = String(ev.model || 'prob');
    const point = evaluateEvent(ev, opts.context, opts).p;
    const fixed = (reason) => ({ fixed: point, reason });
    if (m === 'true' || m === 'false' || m === 'ignore' || m === 'screened') return fixed('logic flag');
    if (ev.failed) return fixed('FAILED');
    if (point === null) return fixed('no point value');
    if (!(point > 0 && point < 1)) return fixed('probability 0 or 1');
    const u = ev.uncertainty; if (!u || !u.dist || String(u.dist).toLowerCase() === 'point') return fixed('point estimate');
    if (String(u.dist).toLowerCase() === 'seismic') {
        // Seismic lognormal (SAPHIRE S, fragility events): median capacity uncertain with βu, randomness βr.
        // With z0 = Φ⁻¹(P̄) and βc = √(βr² + βu²): P = Φ((βc·z0 − βu·ε)/βr), ε ~ N(0,1) — the same as
        // sampling Am·e^(βu·ε) in Φ(ln(a/Am)/βr); its mean is exactly P̄. Events with the same capacity and
        // betas (one component at several hazard bins) share ε in a trial.
        const br = +u.betaR, bu = +u.betaU;
        if (!(br > 0) || !(bu >= 0)) return fixed('seismic needs betaR > 0 and betaU >= 0');
        if (bu === 0) return fixed('seismic with betaU = 0');
        const bc = Math.sqrt(br * br + bu * bu), z0 = normQuantile(point);
        return { dist: { type: 'seismic', mean: point, draw: r => mcNormal(r) }, toProb: e => clip01(normCdf((bc * z0 - bu * e) / br)),
            key: JSON.stringify(['seismic', br, bu, u.capacity === undefined ? point : u.capacity]), bounded: true, point };
    }
    const describes = u.describes || MC_DESCRIBES[m] || 'value';
    const P = ev.params || {};
    const field = describes === 'lambda' ? 'lambda' : describes === 'p' && (m === 'prob' || m === 'demand') ? 'p' : null;
    const pd = field ? +P[field] : point;
    const bounded = describes !== 'lambda';
    const d = makeDistribution(u, pd, bounded);
    if (d.held) return fixed(d.held);
    const toProb = field
        ? (x) => { const e2 = Object.assign({}, ev, { params: Object.assign({}, P, { [field]: x }) }); const r = evaluateEvent(e2, opts.context, opts).p; return r === null ? 0 : r; }
        : (x) => clip01(x);
    const key = JSON.stringify([describes, P.units || '', u, pd]);
    return { dist: d, toProb, key, bounded, point };
}
function sampleOf(dist, rng, key, shared) {
    if (shared && shared.has(key)) return shared.get(key);
    const x = dist.draw(rng); if (shared) shared.set(key, x); return x;
}
function buildMcPlan(model, targets, options) {
    const opts = Object.assign({}, options || {}); delete opts.onProgress;
    const list = Array.isArray(targets) ? targets : [targets];
    const warnings = [];
    const gatesCopy = Object.assign(Object.create(null), (model && model.gates) || {});
    const tr = applyTransforms((model && model.events) || {}, gatesCopy, opts, warnings);
    const events = tr.events;
    const lk = makeLookups(events, opts.context, opts);
    const parts = []; let point = 0;
    for (const t of list) {
        const r = solve(model, t, opts);
        const ev = makeEvaluator(r.cutSets, lk.probOf, r.quant);
        const w = r.sequence && r.sequence.weight !== null && r.sequence.weight !== undefined ? r.sequence.weight : 1;
        const tw = t && typeof t === 'object' ? (t.weight !== undefined ? t.weight : opts.weight) : opts.weight;
        const ieName = tw && typeof tw === 'object' && tw.ie ? tw.ie : null;
        const ie = ieName && model.initiatingEvents ? model.initiatingEvents[ieName] : null;
        let wDist = null, wHeld = null;
        if (ie && ie.uncertainty && ie.uncertainty.dist) { const d = makeDistribution(ie.uncertainty, +ie.frequency, false); if (d.held) wHeld = d.held; else wDist = d; }
        // success-branch factors (one-minus / threshold) are re-quantified per trial
        const factors = [];
        if (r.sequence && r.sequence.factors && r.sequence.factors.length && r.sequence.successBranch !== 'ignore' && r.sequence.successBranch !== 'full-complement') {
            for (const f of r.sequence.factors) {
                const rs = solve(model, f.gate, Object.assign({}, opts, { weight: undefined, successBranch: undefined }));
                factors.push({ gate: f.gate, cutSets: rs.cutSets, ev: makeEvaluator(rs.cutSets, lk.probOf, rs.quant) });
            }
        }
        const pv = r.sequence ? r.sequence.frequency !== null && r.sequence.frequency !== undefined ? r.sequence.frequency : r.sequence.probability : r.quant.value;
        if (pv !== null && pv !== undefined) point += pv;
        parts.push({ cutSets: r.cutSets, ev, weight: w, wDist, wHeld, ieName, factors, mode: r.sequence ? r.sequence.successBranch : null,
            threshold: +opts.successThreshold, method: ev ? ev.method : null });
    }
    const nameSet = new Set();
    const addNames = cs => { for (const c of cs) for (const e of c) nameSet.add(e.name); };
    parts.forEach(p => { addNames(p.cutSets); p.factors.forEach(f => addNames(f.cutSets)); });
    for (const n of [...nameSet]) { const e = events[n]; if (e && e.tags && e.tags.ccfEvent && e.tags.members) nameSet.add(e.tags.members[0]); }
    const names = [...nameSet].sort();
    const sm = buildSamplers(names, events, opts);
    parts.forEach(p => { if (p.wHeld) sm.held.push({ name: p.ieName, reason: p.wHeld, value: p.weight }); });
    return { parts, regular: sm.regular, ccf: sm.ccf, held: sm.held, point, warnings, names };
}
// Samplers for the listed events: regular events (sampled or fixed) and CCF events that follow a member.
function buildSamplers(names, events, opts) {
    const regular = [], ccf = [], held = [];
    for (const n of names) {
        const e = events[n];
        if (!e) { held.push({ name: n, reason: 'no data' }); continue; }
        if (e.tags && e.tags.ccfEvent) {
            let bd = null;
            if (e.tags.ccfModel === 'beta' && e.tags.betaUncertainty) { const d = makeDistribution(e.tags.betaUncertainty, e.tags.multiplier, true); if (!d.held) bd = d; }
            ccf.push({ name: n, member: e.tags.members[0], mult: e.tags.multiplier, bd, key: 'ccf:' + e.tags.group });
            continue;
        }
        const smp = eventSampler(e, opts);
        if (smp.fixed !== undefined) { held.push({ name: n, reason: smp.reason, value: smp.fixed }); regular.push({ name: n, fixed: smp.fixed }); }
        else regular.push(Object.assign({ name: n }, smp));
    }
    return { regular, ccf, held };
}
function runMcChunks(plan, mc, from, to, extra) {
    const N = mc.samples, C = mc.chunk, correlate = mc.correlate !== false;
    const lo = Math.min(N, from * C), hi = Math.min(N, to * C);
    const out = new Float64Array(hi - lo);
    const col = extra && extra.collect ? extra.collect : null;
    const sums = col ? new Float64Array(col.length) : null, mins = col ? new Float64Array(col.length).fill(Infinity) : null, maxs = col ? new Float64Array(col.length).fill(-Infinity) : null;
    const replay = extra && extra.replay ? extra.replay : null, noQuant = !!(extra && extra.noQuant);
    const outOfRange = {};
    const P = new Map();
    const pf = n => { const v = P.get(n); return v === undefined ? null : v; };
    let k = 0;
    for (let c = from; c < to; c++) {
        const a = c * C, b = Math.min(N, (c + 1) * C); if (a >= b) break;
        const rng = mcRng(chunkSeed(mc.seed, c));
        for (let t = a; t < b; t++) {
            const shared = correlate ? new Map() : null;
            for (const r of plan.regular) {
                if (r.fixed !== undefined) { P.set(r.name, r.fixed); continue; }
                const x = sampleOf(r.dist, rng, r.key, shared);
                if (r.dist.unbounded && (x < 0 || (r.bounded && x > 1))) outOfRange[r.name] = (outOfRange[r.name] || 0) + 1;
                P.set(r.name, r.toProb(x));
            }
            for (const c2 of plan.ccf) {
                const q = P.get(c2.member);
                const mult = c2.bd ? Math.min(1, Math.max(0, sampleOf(c2.bd, rng, c2.key, shared))) : c2.mult;
                P.set(c2.name, Math.min(1, mult * (q === undefined || q === null ? 0 : q)));
            }
            if (col) for (let i = 0; i < col.length; i++) { const x = P.get(col[i]); const v2 = x === undefined || x === null ? 0 : x; sums[i] += v2; if (v2 < mins[i]) mins[i] = v2; if (v2 > maxs[i]) maxs[i] = v2; }
            if (replay) { const x = P.get(replay); out[k++] = x === undefined || x === null ? 0 : x; continue; }
            if (noQuant) { out[k++] = 0; continue; }
            let v = 0;
            for (const p of plan.parts) {
                if (!p.ev) continue;
                let val = p.ev.eval(pf);
                for (const f of p.factors) {
                    const ps = f.ev ? f.ev.eval(pf) : null;
                    if (ps === null) continue;
                    const q = Math.max(0, Math.min(1, 1 - ps));
                    val *= p.mode === 'threshold' ? (q < p.threshold ? q : 1) : q;
                }
                const w = p.wDist ? sampleOf(p.wDist, rng, 'ie:' + p.ieName, shared) : p.weight;
                v += w * val;
            }
            out[k++] = v;
        }
    }
    return col ? { samples: out, outOfRange, stats: { sums, mins, maxs } } : { samples: out, outOfRange };
}
// ── Prepared cut sets (clients that already hold cut sets, e.g. KUREAS-FTL) ─────────────────
// mcPrepare(cutSets, events, opts): opts.method 'bdd' | 'hybrid' (with opts.hybridNX) | 'mcub' |
// 'auto' (decide as quantify does); opts.noQuant skips the quantifier (replay only); opts.correlate,
// opts.context as for solve. The events of the cut sets are sampled (plus the member each CCF event
// follows). mcRun(plan, mc, from, to, { collect }) runs chunks and can collect per-event sums, mins
// and maxs; mcReplay(plan, mc, name, n) returns an event's sampled probability for the first n trials.
function mcPrepare(cutSets, events, opts) {
    opts = Object.assign({}, opts || {});
    const lk = makeLookups(events, opts.context, opts);
    const order = []; const seen = new Set();
    for (const cs of cutSets) for (const e of cs) if (!seen.has(e.name)) { seen.add(e.name); order.push(e.name); }
    let ev = null, method = null;
    if (!opts.noQuant) {
        const m = opts.method || 'auto';
        let q;
        if (m === 'auto') q = quantify(cutSets, lk.probOf);
        else {
            const csProbs = cutSets.map(cs => { let p = 1; for (const e of cs) { const v = lk.probOf(e.name); p *= e.complement ? 1 - v : v; } return p; });
            q = { method: m, value: 1, csProbs, hybridInfo: m === 'hybrid' ? { nX: Math.max(1, Math.min(cutSets.length, opts.hybridNX | 0)) } : null };
        }
        try { ev = makeEvaluator(cutSets, lk.probOf, q); }
        catch (e) { ev = { method: 'mcub', eval: pf => mcub(cutSets, pf) }; }   // BDD over budget: MCUB
        method = ev ? ev.method : null;
    }
    const names = order.slice();
    for (const n of order) { const e = events[n]; if (e && e.tags && e.tags.ccfEvent && e.tags.members && !seen.has(e.tags.members[0])) { seen.add(e.tags.members[0]); names.push(e.tags.members[0]); } }
    const sm = buildSamplers(names.slice().sort(), events, opts);
    const point = ev ? ev.eval(lk.probOf) : null;
    return { parts: ev ? [{ ev, weight: 1, factors: [], wDist: null }] : [], regular: sm.regular, ccf: sm.ccf, held: sm.held,
        point, method, names: order, warnings: [] };
}
function mcRun(plan, mcIn, from, to, extra) { return runMcChunks(plan, mcSettings(mcIn), from, to, extra); }
function mcReplay(plan, mcIn, name, n) {
    const mc = mcSettings(Object.assign({}, mcIn, { samples: n }));
    return runMcChunks(plan, mc, 0, mc.chunks, { replay: name }).samples;
}

function mcSettings(mc) {
    mc = mc || {};
    const samples = Math.max(1, Math.min(10000000, Math.floor(+mc.samples || 10000)));
    const seed = mc.seed === undefined || mc.seed === null || mc.seed === '' ? 12345 : (+mc.seed >>> 0);
    const chunk = Math.max(1, Math.floor(+mc.chunk || 1000));
    return { samples, seed, chunk, correlate: mc.correlate !== false, chunks: Math.ceil(samples / chunk) };
}
function mcSummary(plan, mc, samples, outOfRange) {
    const n = samples.length; let s = 0; for (let i = 0; i < n; i++) s += samples[i];
    const mean = s / n; let v = 0; for (let i = 0; i < n; i++) v += (samples[i] - mean) * (samples[i] - mean);
    const sorted = Float64Array.from(samples).sort();
    const pct = p => { if (!n) return null; const h = p * (n - 1), i = Math.floor(h), f = h - i; return i + 1 < n ? sorted[i] + f * (sorted[i + 1] - sorted[i]) : sorted[i]; };
    return { n, mean, sd: n > 1 ? Math.sqrt(v / (n - 1)) : 0, p05: pct(0.05), p50: pct(0.5), p95: pct(0.95), point: plan.point,
        samples, seed: mc.seed, chunk: mc.chunk, correlate: mc.correlate, held: plan.held, outOfRange, warnings: plan.warnings,
        methods: plan.parts.map(p => p.method), engine: { version: VERSION } };
}
function uncertainty(model, targets, options, mcIn) {
    const mc = mcSettings(mcIn); const plan = buildMcPlan(model, targets, options);
    const r = runMcChunks(plan, mc, 0, mc.chunks);
    return mcSummary(plan, mc, r.samples, r.outOfRange);
}
// Parallel run on a pool (create()): chunk ranges spread across the workers, merged in chunk order.
async function uncertaintyOnPool(pool, model, targets, options, mcIn, onProgress) {
    const mc = mcSettings(mcIn); const plan = buildMcPlan(model, targets, options);
    const nw = Math.max(1, pool.size || 1), per = Math.ceil(mc.chunks / nw);
    const jobs = []; let done = 0;
    for (let a = 0; a < mc.chunks; a += per) {
        const b = Math.min(mc.chunks, a + per);
        const j = pool.submit('mcChunks', { model, targets, options, mc, from: a, to: b }, { priority: 1 });
        jobs.push(j.promise.then(r => { done += b - a; if (onProgress) onProgress({ chunks: done, of: mc.chunks }); return r; }));
    }
    const parts = await Promise.all(jobs);
    const all = new Float64Array(mc.samples); let k = 0; const oor = {};
    for (const r of parts) { all.set(r.samples, k); k += r.samples.length; for (const [n, c] of Object.entries(r.outOfRange)) oor[n] = (oor[n] || 0) + c; }
    return mcSummary(plan, mc, all, oor);
}

// ════════════════════════════════════════════════════════════════════════
// Layer 7 — runtime (Specification Section 10)
// ════════════════════════════════════════════════════════════════════════
const JOBS = {
    evaluateEvents: (p) => evaluateEvents(p.events, p.context, p.options),
    solve: (p, onProgress) => solve(p.model, p.target, Object.assign({}, p.options, { onProgress })),
    quantify: (p) => quantify(p.cutSets, p.probs),
    importance: (p) => importance(p.cutSets, p.probs, p.options),
    uncertainty: (p) => uncertainty(p.model, p.targets, p.options, p.mc),
    mcChunks: (p) => { const plan = buildMcPlan(p.model, p.targets, p.options); return runMcChunks(plan, mcSettings(p.mc), p.from, p.to); },
    analyze: (p, onProgress) => {
        const r = solve(p.model, p.target, Object.assign({}, p.options, { onProgress }));
        r.importance = importance(r.cutSets, r.eventValues, p.importanceOptions);
        return r;
    }
};
function runJob(type, payload, onProgress) {
    const f = JOBS[type]; if (!f) throw new Error('Unknown job type ' + type);
    return f(payload || {}, onProgress);
}

// Worker message loop, installed when this source runs inside a worker. Self-contained: it is
// serialized into the worker source and receives the engine instance as Q.
function workerMain(scope, Q) {
    const clock = () => (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    scope.onmessage = (e) => {
        const d = e.data || {};
        let last = 0;
        const onProgress = (p) => { const t = clock(); if (t - last > 140) { last = t; scope.postMessage({ id: d.id, type: 'progress', progress: p }); } };
        try { scope.postMessage({ id: d.id, type: 'done', result: Q.runJob(d.type, d.payload, onProgress) }); }
        catch (err) { scope.postMessage({ id: d.id, type: 'error', message: (err && err.message) || String(err) }); }
    };
}

/**
 * Worker pool. opts: { workers: 'auto' | n, workerFactory(src) }. Without a usable Worker the
 * jobs run on the calling thread (deferred, so the caller still gets a promise).
 * submit(type, payload, { priority: 0 | 1, onProgress }) → { promise, cancel }.
 * A cancelled job's promise never settles.
 */
function create(opts) {
    opts = opts || {};
    const hc = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
    const size = opts.workers === 'auto' || opts.workers === undefined ? Math.max(1, Math.min(4, hc - 1)) : Math.max(0, opts.workers | 0);
    const src = 'var KUREAS_QUANT=' + api.source + ';(' + workerMain.toString() + ')(self,KUREAS_QUANT);';
    const factory = opts.workerFactory || ((s) => {
        if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return null;
        const url = URL.createObjectURL(new Blob([s], { type: 'application/javascript' }));
        const w = new Worker(url); URL.revokeObjectURL(url); return w;
    });
    let seq = 0; const queue = []; const slots = []; let inline = size === 0;
    const spawn = () => { let w = null; try { w = factory(src); } catch (e) { w = null; } return w; };
    for (let i = 0; i < size && !inline; i++) { const w = spawn(); if (!w) { inline = true; break; } slots.push({ w, job: null }); }
    if (inline) slots.forEach(s => { try { s.w.terminate(); } catch (e) {} });
    const attach = (slot) => {
        slot.w.onmessage = (e) => {
            const m = e.data || {}; const job = slot.job; if (!job || m.id !== job.id) return;
            if (m.type === 'progress') { if (job.onProgress) job.onProgress(m.progress); return; }
            slot.job = null;
            if (m.type === 'done') job.resolve(m.result); else job.reject(new Error(m.message));
            pump();
        };
        slot.w.onerror = (err) => { const job = slot.job; slot.job = null; if (job) job.reject(new Error((err && err.message) || 'worker error')); replace(slot); pump(); };
    };
    const replace = (slot) => { try { slot.w.terminate(); } catch (e) {} const w = spawn(); if (w) { slot.w = w; attach(slot); } else { slots.splice(slots.indexOf(slot), 1); if (!slots.length) inline = true; } };
    if (!inline) slots.forEach(attach);
    const pump = () => {
        queue.sort((a, b) => a.priority - b.priority || a.id - b.id);
        if (inline) {
            while (queue.length) {
                const job = queue.shift();
                setTimeout(() => { if (job.cancelled) return; try { job.resolve(runJob(job.type, job.payload, job.onProgress)); } catch (e) { job.reject(e); } }, 0);
            }
            return;
        }
        for (const slot of slots) {
            if (slot.job || !queue.length) continue;
            const job = queue.shift(); slot.job = job;
            slot.w.postMessage({ id: job.id, type: job.type, payload: job.payload });
        }
    };
    const submit = (type, payload, o) => {
        o = o || {};
        const job = { id: ++seq, type, payload, priority: o.priority === 0 ? 0 : 1, onProgress: o.onProgress || null, cancelled: false };
        job.promise = new Promise((res, rej) => { job.resolve = res; job.reject = rej; });
        queue.push(job); pump();
        return {
            promise: job.promise,
            cancel: () => {
                job.cancelled = true;
                const qi = queue.indexOf(job); if (qi >= 0) { queue.splice(qi, 1); return; }
                const slot = slots.find(s => s.job === job);
                if (slot) { slot.job = null; replace(slot); pump(); }
            }
        };
    };
    const terminate = () => { slots.forEach(s => { try { s.w.terminate(); } catch (e) {} }); slots.length = 0; queue.length = 0; };
    return { submit, terminate, get size() { return inline ? 0 : slots.length; }, get inline() { return inline; } };
}

const api = {
    version: VERSION,
    source: '(' + KUREAS_QUANT_FACTORY.toString() + ')()',
    // layer 1
    evaluateEvent, evaluateEvents, normCdf, normQuantile, sparhCalc, sparhDefault, SPARH_PSFS,
    SPARH_NHEP, SPARH_DEP_LEVELS, SPARH_DEP_TABLE, sparhNormalize, sparhMultiplier, sparhPartHEP, sparhDependencyLevel, sparhApplyDependence,
    // layer 6 (distributions, random numbers)
    makeDistribution, DISTRIBUTIONS, distInfo, distMean, distFromMean, lnGamma, mcRng, mcNormal, mcGamma, mcBeta, chunkSeed, expandCcf,
    // layer 3
    solve, minimize, applyTransforms, SUCCESS_MODES, ccfAlphaMultiplier, ccfHeadOf,
    // layer 4
    quantify, mcub, bddProbability, bddCompile, bddEval, BDD_LIMITS,
    // layer 5
    importance, makeEvaluator, bddGradient, measuresOf, mcubFromProbabilities,
    // layer 6 (uncertainty)
    uncertainty, uncertaintyOnPool, eventSampler, mcPrepare, mcRun, mcReplay, mcSettings,
    // layer 7
    create, runJob,
    limits: { MAX_GATE_SETS_DEFAULT, MAX_GATE_SETS_MIN, MAX_GATE_SETS_MAX },
    validateMaxGateSets
};
return api;
}
var KUREAS_QUANT = KUREAS_QUANT_FACTORY();
if (typeof module !== 'undefined' && module.exports) module.exports = KUREAS_QUANT;
/* KUREAS-QUANT END */
