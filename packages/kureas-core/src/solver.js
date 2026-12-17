'use strict';
/**
 * Deterministic PRA solver, what-if evaluator, Monte Carlo uncertainty runner,
 * WISE script runner, and SAPHIRE MAR-D exporter backed by the verbatim KUREAS engines.
 */
const crypto = require('node:crypto');
const {
  KUREAS_QUANT,
  KUREAS_HOWITWORKS,
  KUREAS_SAPHIRE,
  KUREAS_WISE,
} = require('./engines');
const { tokensToHtswText, validateHtsw } = require('./htsw');

const SEP = KUREAS_HOWITWORKS.BE_FM_SEP || '\x1f';
const CCF_PREFIX = '\x1e';

function isCcfKey(raw) {
  return String(raw || '').startsWith(CCF_PREFIX);
}

function formatEventKey(raw) {
  const s = String(raw || '');
  if (s.startsWith(CCF_PREFIX)) {
    return 'CCF:' + s.slice(1).split(SEP).join(':');
  }
  return s.split(SEP).join(':');
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

/**
 * Resolve a system inside a loaded KUREAS project by id, acronym, or name (case-insensitive).
 */
function findSystem(project, systemRef) {
  const systems = (project && project.systems) || [];
  if (systems.length === 0) {
    throw new Error(`Project "${project && project.name}" contains no SYS models`);
  }
  if (!systemRef) return systems[0];
  const needle = String(systemRef).trim().toLowerCase();
  const hit =
    systems.find((s) => String(s.id || '').toLowerCase() === needle) ||
    systems.find((s) => String(s.acronym || '').toLowerCase() === needle) ||
    systems.find((s) => String(s.name || '').toLowerCase() === needle) ||
    systems.find((s) => String(s.name || '').toLowerCase().includes(needle));
  if (!hit) {
    const available = systems.map((s) => s.acronym || s.name || s.id).join(', ');
    throw new Error(`System "${systemRef}" not found. Available: ${available}`);
  }
  return hit;
}

function makeSysDoc(project) {
  if (project.modules && project.modules.SYS) {
    return deepClone(project.modules.SYS);
  }
  return { systems: deepClone(project.systems || []), projectSettings: {} };
}

/**
 * Compile and solve a KUREAS system using KUREAS-HOWITWORKS + KUREAS-QUANT.
 */
function solveSystem(project, systemRef, opts = {}) {
  const sysDoc = makeSysDoc(project);
  const sys = findSystem({ systems: sysDoc.systems, name: project.name }, systemRef);
  if (opts.settings) {
    sysDoc.projectSettings = Object.assign({}, sysDoc.projectSettings || {}, opts.settings);
  }

  const compiled = KUREAS_HOWITWORKS.compileSystem(sysDoc, sys.id);
  const solveOpts = Object.assign({}, compiled.options || {});
  if (opts.truncation !== undefined && opts.truncation !== null) {
    solveOpts.truncation = Number(opts.truncation);
  }

  const solved = KUREAS_QUANT.solve(compiled.model, compiled.target, solveOpts);
  const probs = solved.eventValues || {};
  const rawImp = opts.includeImportance === false ? [] : KUREAS_QUANT.importance(solved.cutSets, probs);

  const qVal = solved.quant ? (solved.quant.value ?? solved.quant.exact ?? solved.quant.mcub) : null;
  const maxCutSets = opts.maxCutSets || 200;

  const ccfGroups = [];
  const ccfByKey = {};
  for (const grp of (solved.ccf || [])) {
    for (const ev of (grp.events || [])) {
      const entry = {
        key: ev.name,
        display: formatEventKey(ev.name),
        model: grp.model || 'beta',
        failureMode: grp.failureMode || '',
        k: ev.k,
        m: grp.m,
        multiplier: ev.multiplier,
        probability: ev.probability,
        members: (ev.members || grp.members || []).map((mk) => ({
          key: mk,
          display: formatEventKey(mk),
        })),
      };
      ccfGroups.push(entry);
      ccfByKey[ev.name] = entry;
    }
  }

  const cutSets = solved.cutSets
    .map((cs, idx) => {
      const p = solved.quant && solved.quant.csProbs ? solved.quant.csProbs[idx] : null;
      return {
        order: cs.length,
        probability: p,
        contributionPct: (p !== null && qVal > 0) ? (p / qVal) * 100 : null,
        events: cs.map((e) => ({
          key: e.name,
          display: formatEventKey(e.name),
          isCcf: isCcfKey(e.name) || !!ccfByKey[e.name],
          ccfMembers: ccfByKey[e.name] ? ccfByKey[e.name].members.map((m) => m.key) : undefined,
          complement: !!e.complement,
          probability: probs[e.name] ?? null,
        })),
      };
    })
    .sort((a, b) => (b.probability ?? 0) - (a.probability ?? 0));

  const importance = rawImp
    .map((row) => ({
      key: row.name,
      display: formatEventKey(row.name),
      isCcf: isCcfKey(row.name) || !!ccfByKey[row.name],
      probability: probs[row.name] ?? row.p ?? null,
      fv: row.fv ?? row.pc ?? null,
      raw: row.raw ?? row.rir ?? null,
      rrw: row.rrw ?? row.rrr ?? null,
      birnbaum: row.birnbaum ?? row.bb ?? null,
      swim: row.swim ?? null,
      cutSetCount: row.count ?? null,
    }))
    .sort((a, b) => (b.fv ?? 0) - (a.fv ?? 0));

  const basicEvents = Object.entries(compiled.bed || {}).map(([key, info]) => ({
    key,
    display: formatEventKey(key),
    description: info.description || '',
    probability: probs[key] ?? info.probability ?? null,
    failureModel: info.failureModel || null,
    isHouseEvent: !!info.isHouseEvent,
  }));

  return {
    system: {
      id: sys.id,
      name: sys.name,
      acronym: sys.acronym || '',
      description: sys.description || '',
      sscCount: (sys.sscsInSystem || []).length,
      htsw: tokensToHtswText(sys.systemLogic || []),
    },
    probability: {
      value: qVal,
      exact: solved.quant ? solved.quant.exact : null,
      mcub: solved.quant ? solved.quant.mcub : null,
      method: solved.quant ? solved.quant.method : null,
      exactMethod: solved.quant ? solved.quant.exactMethod : null,
    },
    totalCutSets: solved.cutSets.length,
    cutSets: cutSets.slice(0, maxCutSets),
    importance,
    basicEvents,
    ccfGroups,
    warnings: compiled.warnings || [],
    stats: solved.stats || {},
    engine: {
      quant: KUREAS_QUANT.version,
      howitworks: KUREAS_HOWITWORKS.version,
    },
    // Include raw compiled artifacts when caller needs to draw the fault tree canvas
    _compiled: opts.includeCompiled ? {
      tree: compiled.tree,
      bed: compiled.bed,
      model: compiled.model,
      target: compiled.target,
      options: solveOpts,
    } : undefined,
  };
}

/**
 * Apply non-mutating what-if overrides (fail SSCs, screen SSCs, scale or set failure probabilities)
 * and compare the modified system unavailability against the baseline.
 */
function runWhatIf(project, systemRef, overrides = {}, opts = {}) {
  const baseline = solveSystem(project, systemRef, { ...opts, includeImportance: true });
  const cloned = deepClone(project);
  const sysDoc = makeSysDoc(cloned);
  const sys = findSystem({ systems: sysDoc.systems, name: project.name }, systemRef);

  const failSet = new Set((overrides.failSscs || []).map((s) => String(s).toLowerCase()));
  const screenSet = new Set((overrides.screenSscs || []).map((s) => String(s).toLowerCase()));
  const scaleMap = new Map(Object.entries(overrides.scaleEvents || {}).map(([k, v]) => [k.toLowerCase(), Number(v)]));
  const setMap = new Map(Object.entries(overrides.setProbabilities || {}).map(([k, v]) => [k.toLowerCase(), Number(v)]));

  const applied = [];

  for (const ssc of (sys.sscsInSystem || [])) {
    const sscLo = String(ssc.name || '').toLowerCase();
    for (const fm of (ssc.failureModes || [])) {
      const fmName = String(fm.mode || fm.name || '').toLowerCase();
      const fullKey = `${sscLo}:${fmName}`;
      const fullUs = `${sscLo}_${fmName}`;

      if (failSet.has(sscLo) || failSet.has(fullKey) || failSet.has(fullUs)) {
        fm.probabilityType = 'numeric';
        fm.failureModel = '0';
        fm.data = Object.assign({}, fm.data || {}, { units: 'd', mean: '1' });
        delete fm.lambda;
        delete fm.missionTime;
        delete fm.tau;
        applied.push({ target: `${ssc.name}:${fm.mode || fm.name}`, action: 'FAIL (p=1.0)' });
        continue;
      }
      if (screenSet.has(sscLo) || screenSet.has(fullKey) || screenSet.has(fullUs)) {
        fm.probabilityType = 'screened';
        fm.failureModel = '0';
        fm.data = Object.assign({}, fm.data || {}, { units: 'd', mean: '0' });
        applied.push({ target: `${ssc.name}:${fm.mode || fm.name}`, action: 'SCREEN (p=0.0)' });
        continue;
      }

      const directVal = setMap.has(fullKey) ? setMap.get(fullKey)
        : setMap.has(fullUs) ? setMap.get(fullUs)
        : setMap.has(sscLo) ? setMap.get(sscLo)
        : undefined;
      if (directVal !== undefined && !Number.isNaN(directVal)) {
        const clamped = Math.max(0, Math.min(1, directVal));
        fm.probabilityType = 'numeric';
        fm.failureModel = '0';
        fm.data = Object.assign({}, fm.data || {}, { units: 'd', mean: String(clamped) });
        delete fm.lambda;
        delete fm.missionTime;
        delete fm.tau;
        applied.push({ target: `${ssc.name}:${fm.mode || fm.name}`, action: `SET p=${clamped}` });
        continue;
      }

      const scaleFactor = scaleMap.has(fullKey) ? scaleMap.get(fullKey)
        : scaleMap.has(fullUs) ? scaleMap.get(fullUs)
        : scaleMap.has(sscLo) ? scaleMap.get(sscLo)
        : undefined;
      if (scaleFactor !== undefined && !Number.isNaN(scaleFactor)) {
        if (fm.lambda !== undefined && fm.lambda !== '') {
          fm.lambda = String(Number(fm.lambda) * scaleFactor);
        }
        if (fm.data && fm.data.mean !== undefined && fm.data.mean !== '') {
          const scaled = Number(fm.data.mean) * scaleFactor;
          fm.data.mean = String(fm.data.units === 'd' ? Math.min(1, scaled) : scaled);
        } else if (fm.probability !== undefined) {
          fm.probabilityType = 'numeric';
          fm.failureModel = '0';
          fm.data = { units: 'd', mean: String(Math.min(1, Number(fm.probability) * scaleFactor)) };
        }
        applied.push({ target: `${ssc.name}:${fm.mode || fm.name}`, action: `SCALE x${scaleFactor}` });
      }
    }
  }

  cloned.modules = Object.assign({}, cloned.modules, { SYS: sysDoc });
  cloned.systems = sysDoc.systems;
  const scenario = solveSystem(cloned, sys.id, { ...opts, includeImportance: true });

  const baseQ = baseline.probability.value;
  const scenQ = scenario.probability.value;

  return {
    system: baseline.system.name,
    overridesApplied: applied,
    baseline: {
      probability: baseline.probability,
      totalCutSets: baseline.totalCutSets,
      topCutSets: baseline.cutSets.slice(0, 5),
    },
    scenario: {
      probability: scenario.probability,
      totalCutSets: scenario.totalCutSets,
      topCutSets: scenario.cutSets.slice(0, 5),
      importance: scenario.importance.slice(0, 10),
    },
    delta: (baseQ !== null && scenQ !== null) ? scenQ - baseQ : null,
    ratio: (baseQ > 0 && scenQ !== null) ? scenQ / baseQ : null,
  };
}

/**
 * Run Monte Carlo uncertainty propagation via KUREAS-QUANT.
 */
function runUncertainty(project, systemRef, opts = {}) {
  const sysDoc = makeSysDoc(project);
  const sys = findSystem({ systems: sysDoc.systems, name: project.name }, systemRef);
  const compiled = KUREAS_HOWITWORKS.compileSystem(sysDoc, sys.id);
  const trials = Math.max(100, Math.min(50000, Number(opts.trials) || 2000));
  const seed = Number.isFinite(Number(opts.seed)) ? Number(opts.seed) : 42;

  const res = KUREAS_QUANT.uncertainty(
    compiled.model,
    [compiled.target],
    compiled.options || {},
    { samples: trials, seed }
  );

  // Build compact 16-bin histogram from samples for charts
  const samples = Array.from(res.samples || []);
  let min = Infinity;
  let max = -Infinity;
  for (const x of samples) {
    if (x < min) min = x;
    if (x > max) max = x;
  }
  const bins = [];
  if (samples.length > 0 && Number.isFinite(min) && Number.isFinite(max)) {
    const nBins = 16;
    const span = max - min;
    if (span === 0) {
      bins.push({ low: min, high: max, count: samples.length });
    } else {
      const counts = new Array(nBins).fill(0);
      for (const x of samples) {
        const bi = Math.min(nBins - 1, Math.floor(((x - min) / span) * nBins));
        counts[bi]++;
      }
      for (let i = 0; i < nBins; i++) {
        bins.push({
          low: min + (span * i) / nBins,
          high: min + (span * (i + 1)) / nBins,
          count: counts[i],
        });
      }
    }
  }

  return {
    system: { id: sys.id, name: sys.name, acronym: sys.acronym || '' },
    trials: res.n,
    seed: res.seed,
    point: res.point,
    mean: res.mean,
    sd: res.sd,
    p05: res.p05,
    p50: res.p50,
    p95: res.p95,
    min: Number.isFinite(min) ? min : null,
    max: Number.isFinite(max) ? max : null,
    heldAsPointEstimate: (res.held || []).map((h) => ({
      event: formatEventKey(h.name),
      reason: h.reason,
      value: h.value,
    })),
    histogram: bins,
    methods: res.methods,
    warnings: res.warnings || [],
    engine: res.engine,
  };
}

/**
 * Execute a KUREAS-WISE evaluation script against a loaded project using the real KUREAS-WISE engine.
 */
async function runWiseScript(project, scriptText, opts = {}) {
  const sysDoc = makeSysDoc(project);
  const docHash = (obj) => crypto.createHash('sha256').update(JSON.stringify(obj || {})).digest('hex').slice(0, 16);

  const host = {
    docJson(M) {
      if (M === 'SYS') return deepClone(sysDoc);
      if (project.modules && project.modules[M]) return deepClone(project.modules[M]);
      return null;
    },
    docInfo(M) {
      const d = this.docJson(M);
      if (!d) return null;
      return { file: `${M}.json`, hash: docHash(d), revs: {} };
    },
    versions() {
      return {
        PROJECT: '0.1.9-vscode',
        SYS: KUREAS_HOWITWORKS.version,
        QUANT: KUREAS_QUANT.version,
        WISE: KUREAS_WISE.VERSION,
      };
    },
    account() {
      return { psn: 'vscode', name: 'KUREAS VS Code' };
    },
    now() {
      return new Date().toISOString();
    },
    fmt(x) {
      if (x === null || x === undefined || Number.isNaN(x)) return 'N/A';
      if (x === 0) return '0';
      return Math.abs(x) < 1e-3 || Math.abs(x) >= 1e4 ? Number(x).toExponential(3) : Number(x).toPrecision(4);
    },
    async solve(M, req) {
      if (M !== 'SYS') {
        return { error: `Headless ${M} solving is not yet wired in this prototype (SYS solving is active)` };
      }
      try {
        const doc = deepClone(req.doc || sysDoc);
        if (req.settings) {
          doc.projectSettings = Object.assign({}, doc.projectSettings || {}, req.settings);
        }
        const results = [];
        for (const sid of (req.systems || [])) {
          const compiled = KUREAS_HOWITWORKS.compileSystem(doc, sid);
          const solved = KUREAS_QUANT.solve(compiled.model, compiled.target, compiled.options || {});
          const probs = solved.eventValues || {};
          const q = solved.quant ? (solved.quant.value ?? solved.quant.exact ?? solved.quant.mcub) : null;
          const keep = req.keep || 50;
          const cutSets = solved.cutSets.slice(0, keep).map((cs, i) => ({
            events: cs.map((e) => (e.complement ? '/' : '') + formatEventKey(e.name)),
            p: solved.quant && solved.quant.csProbs ? solved.quant.csProbs[i] : null,
          }));

          let importance = null;
          if (req.importance) {
            importance = KUREAS_QUANT.importance(solved.cutSets, probs).map((r) => ({
              event: formatEventKey(r.name),
              name: formatEventKey(r.name),
              p: probs[r.name] ?? r.p,
              fv: r.fv ?? r.pc,
              pc: r.fv ?? r.pc,
              raw: r.raw ?? r.rir,
              rir: r.raw ?? r.rir,
              rrw: r.rrw ?? r.rrr,
              rrr: r.rrw ?? r.rrr,
              birnbaum: r.birnbaum ?? r.bb,
              swim: r.swim,
            }));
          }

          let uncertainty = null;
          if (req.uncertainty) {
            const u = KUREAS_QUANT.uncertainty(
              compiled.model,
              [compiled.target],
              compiled.options || {},
              { samples: req.uncertainty.n || 1000, seed: req.uncertainty.seed || 42 }
            );
            uncertainty = {
              n: u.n, mean: u.mean, sd: u.sd, p05: u.p05, p50: u.p50, p95: u.p95, point: u.point,
            };
          }

          results.push({
            id: compiled.system.id,
            name: compiled.system.name,
            acronym: compiled.system.acronym || compiled.system.name,
            Q: q,
            mcub: solved.quant ? solved.quant.mcub : null,
            exact: solved.quant ? solved.quant.exact : null,
            method: solved.quant ? solved.quant.method : null,
            nCutSets: solved.cutSets.length,
            cutSets,
            importance,
            uncertainty,
          });
        }
        return { results, appVersion: KUREAS_HOWITWORKS.version };
      } catch (err) {
        return { error: err.message };
      }
    },
  };

  const runResult = await KUREAS_WISE.run(host, scriptText, opts);
  const rec = runResult.record || runResult;
  let markdown = '';
  if (runResult.outputs && runResult.outputs.length > 0 && runResult.outputs[0].doc && typeof KUREAS_WISE.toMarkdown === 'function') {
    markdown = KUREAS_WISE.toMarkdown(runResult.outputs[0].doc);
  } else {
    const md = [`# ${runResult.name || rec.name || 'KUREAS-WISE Evaluation'}`, ''];
    md.push(`- **Run ID:** \`${rec.runId || rec.id || 'N/A'}\``);
    md.push(`- **Script Hash:** \`${rec.scriptHash || 'N/A'}\``);
    md.push(`- **Duration:** ${rec.durationMs ?? 0} ms`);
    if (runResult.error) md.push(`- **Error:** ${runResult.error.message} (line ${runResult.error.line || 0})`);
    md.push('');
    if (Array.isArray(rec.solves) && rec.solves.length) {
      md.push('## Solves', '', '| Case | Target | Value | Method | Cut Sets |', '|---|---|---|---|---|');
      for (const s of rec.solves) {
        md.push(`| ${s.case || 'Baseline'} | ${s.what || s.system || ''} | ${host.fmt(s.value ?? s.Q)} | ${s.method || ''} | ${s.nCutSets ?? ''} |`);
      }
      md.push('');
    }
    const prints = (runResult.log || rec.log || []).filter((l) => ['print', 'solve', 'warn', 'error'].includes(l.level));
    if (prints.length) {
      md.push('## Output Log', '');
      for (const p of prints) md.push(`- **[${p.level}]** ${p.text}`);
      md.push('');
    }
    markdown = md.join('\n');
  }
  return {
    record: rec,
    log: runResult.log || rec.log || [],
    tables: runResult.tables || [],
    outputs: runResult.outputs || [],
    asserts: runResult.asserts || [],
    markdown,
    error: runResult.error || null,
  };
}

/**
 * Export a KUREAS system to SAPHIRE MAR-D (.FTL and .BEI) text via KUREAS-SAPHIRE.
 */
function exportSaphireMard(project, systemRef) {
  const solved = solveSystem(project, systemRef, { includeCompiled: true });
  const { model, bed } = solved._compiled;
  const sysName = (solved.system.acronym || solved.system.name || 'SYSTEM').replace(/[^A-Za-z0-9_-]+/g, '_').toUpperCase();

  // Build minimal KUREAS-SAPHIRE compatible tree/project structure
  const saphireTree = KUREAS_SAPHIRE.treeFromLogic
    ? KUREAS_SAPHIRE.treeFromLogic(sysName, model, 'TOP')
    : null;

  const eventInfo = {};
  const eventDescriptions = {};
  for (const [k, info] of Object.entries(bed || {})) {
    const clean = formatEventKey(k).replace(/[^A-Za-z0-9_-]+/g, '_');
    eventInfo[clean] = { Calc_Prob: info.probability, FailureModel: info.failureModel || '1' };
    eventDescriptions[clean] = info.description || clean;
  }

  // Fallback clean MAR-D serializer if treeFromLogic expects FTL node structure
  let ftl = '';
  let bei = '';
  try {
    if (saphireTree) {
      const projObj = {
        projectName: project.name || sysName,
        faultTrees: [saphireTree],
        eventInfo,
        eventDescriptions,
        gateDescriptions: {},
      };
      ftl = KUREAS_SAPHIRE.writeFaultTreeLogic(projObj, [saphireTree]);
      bei = KUREAS_SAPHIRE.writeBEI(projObj, [saphireTree]);
    }
  } catch {
    // Fall back to direct model->FTL formatting below
  }

  if (!ftl) {
    const lines = [`${project.name || sysName}, ${sysName} =`];
    for (const [gid, g] of Object.entries(model.gates || {})) {
      const gateName = gid === 'TOP' ? sysName : `${sysName}_${gid}`;
      const gtype = g.type === 'ATLEAST' ? `${g.k}/${g.inputs.length}` : g.type;
      const inputs = (g.inputs || []).map((inp) => {
        const neg = inp.startsWith('/');
        const raw = neg ? inp.slice(1) : inp;
        const mapped = model.gates && model.gates[raw]
          ? (raw === 'TOP' ? sysName : `${sysName}_${raw}`)
          : formatEventKey(raw).replace(/[^A-Za-z0-9_-]+/g, '_');
        return (neg ? '/' : '') + mapped;
      });
      lines.push(`${gateName.padEnd(24)} ${String(gtype).padEnd(8)} ${inputs.join(' ')}`);
    }
    lines.push('^EOS');
    ftl = lines.join('\n') + '\n';
  }

  if (!bei) {
    const beiLines = ['* Name, FdT, UdC, UdT, UdValue, Prob, Lambda, Tau, Mission, Init, PF, UdValue2, Calc. Prob, Freq, Analysis Type, Phase Type, Project'];
    for (const ev of solved.basicEvents) {
      const name = ev.display.replace(/[^A-Za-z0-9_-]+/g, '_');
      const p = ev.probability !== null ? Number(ev.probability).toExponential(4) : '0.0000e+0';
      beiLines.push(`${name}, 1, , , , ${p}, , , , , , , ${p}, , RANDOM, CD, ${project.name || sysName}`);
    }
    beiLines.push('^EOS');
    bei = beiLines.join('\n') + '\n';
  }

  return {
    system: solved.system.name,
    saphireVersion: KUREAS_SAPHIRE.version,
    files: {
      [`${sysName}.FTL`]: ftl,
      [`${sysName}.BEI`]: bei,
    },
  };
}

/**
 * Validate HtSW script for a given system (or custom script text against that system's SSCs).
 */
function checkSystemScript(project, systemRef, overrideText) {
  const sys = findSystem(project, systemRef);
  const text = overrideText !== undefined ? overrideText : tokensToHtswText(sys.systemLogic || []);
  return {
    system: { id: sys.id, name: sys.name, acronym: sys.acronym || '' },
    htsw: text,
    ...validateHtsw(text, sys.sscsInSystem || []),
  };
}

module.exports = {
  findSystem,
  solveSystem,
  runWhatIf,
  runUncertainty,
  runWiseScript,
  exportSaphireMard,
  checkSystemScript,
  formatEventKey,
};
