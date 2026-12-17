'use strict';
/**
 * JADES / SAPHIRE MAR-D loader, fault-tree & end-state solver, and tree normalizer
 * backed by the verbatim JADES engines (jades/rules.js, jades/engine.js, jades/mard.js).
 */
const fs = require('node:fs');
const path = require('node:path');
const { readZipFile } = require('./zip');
const { JADES_ENGINE, JADES_MARD, KUREAS_QUANT } = require('./engines');

function isJadesZipEntries(entries) {
  for (const name of entries.keys()) {
    const up = name.toUpperCase();
    if (up.endsWith('.JADES') || up.endsWith('.MARD') || up.endsWith('.FTL') || up.endsWith('.BEI')) {
      return true;
    }
  }
  return false;
}

function isJadesDir(dirPath) {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) return false;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const ent of entries) {
    const up = ent.name.toUpperCase();
    if (ent.isFile() && (up.endsWith('.MARD') || up.endsWith('.JADES') || up.endsWith('.FTL'))) return true;
    if (ent.isDirectory() && up.endsWith('_SUBS')) return true;
  }
  return false;
}

function readFilesFromDir(dirPath) {
  const files = {};
  const walk = (dir, relBase) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name.startsWith('.') || ent.name === 'node_modules') continue;
      const full = path.join(dir, ent.name);
      const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
      if (ent.isDirectory()) walk(full, rel);
      else if (ent.isFile()) files[rel] = fs.readFileSync(full).toString('latin1');
    }
  };
  walk(dirPath, '');
  return files;
}

function wrapJadesProject(kind, sourcePath, rawRead) {
  const proj = rawRead.project || rawRead;
  return {
    kind,
    sourcePath: path.resolve(sourcePath),
    name: proj.name || path.basename(sourcePath, path.extname(sourcePath)),
    description: proj.desc || '',
    jades: proj,
    jadesReport: rawRead.report || null,
    modules: { SYS: null, HA: null, BAYES: null, SEQ: null },
    systems: [],
    faultTreeNames: Object.keys(proj.faultTrees || {}).sort(),
    eventTreeNames: Object.keys(proj.eventTrees || {}).sort(),
    endStateNames: Object.keys(proj.endStates || {}).sort(),
  };
}

function loadJadesZip(zipPath) {
  const entries = readZipFile(zipPath);
  const files = {};
  for (const [k, buf] of entries.entries()) {
    files[k] = buf.toString('latin1');
  }
  const raw = JADES_MARD.readMard(files);
  return wrapJadesProject('JADES_ZIP', zipPath, raw);
}

function loadJadesDir(dirPath) {
  const files = readFilesFromDir(dirPath);
  const raw = JADES_MARD.readMard(files);
  return wrapJadesProject('JADES_DIR', dirPath, raw);
}

/**
 * Convert a JADES fault tree definition into the normalized { tree, bed } structure
 * consumed by the VS Code vector Fault Tree viewer (expanding transfer gates cleanly with cycle guard).
 */
function buildJadesVisualTree(P, ftName, eventMap, maxDepth = 10) {
  const bed = {};
  for (const [evName, ev] of Object.entries(eventMap || P.events || {})) {
    const calc = String(ev.calc || '');
    const isHouse = calc === 'T' || calc === 'F' || calc === 'I';
    bed[evName] = {
      description: ev.desc || '',
      probability: ev.cprob ?? ev.prob ?? null,
      failureModel: calc || null,
      isHouseEvent: isHouse,
      houseState: calc === 'T' ? 'TRUE' : calc === 'F' ? 'FALSE' : null,
    };
  }

  function findGate(name, preferredFt) {
    if (preferredFt && preferredFt.gates && preferredFt.gates[name]) {
      return { gate: preferredFt.gates[name], ft: preferredFt };
    }
    if (P.faultTrees && P.faultTrees[name] && P.faultTrees[name].gates && P.faultTrees[name].gates[name]) {
      return { gate: P.faultTrees[name].gates[name], ft: P.faultTrees[name] };
    }
    for (const ft of Object.values(P.faultTrees || {})) {
      if (ft.gates && ft.gates[name]) return { gate: ft.gates[name], ft };
    }
    return null;
  }

  const rootFt = (P.faultTrees && P.faultTrees[ftName]) || null;

  function buildNode(rawInput, curFt, ancestors, depth) {
    const str = String(rawInput || '');
    const isNeg = str.startsWith('/');
    const name = isNeg ? str.slice(1) : str;

    const gateHit = !isNeg ? findGate(name, curFt) : null;
    if (gateHit && !ancestors.has(name) && depth < maxDepth) {
      const nextAnc = new Set(ancestors);
      nextAnc.add(name);
      const g = gateHit.gate;
      const gType = g.type === 'N/M' || g.type === 'ATLEAST' ? `${g.k || g.n || 2}/${(g.inputs || []).length}` : (g.type || 'OR');
      return {
        type: gType,
        label: name,
        description: g.desc || (gateHit.ft && gateHit.ft.name === name ? gateHit.ft.desc : '') || '',
        children: (g.inputs || []).map((inp) => buildNode(inp, gateHit.ft, nextAnc, depth + 1)),
      };
    }

    const ev = (eventMap && eventMap[name]) || (P.events && P.events[name]) || null;
    return {
      type: isNeg ? 'BASIC_NOT' : 'BASIC',
      label: isNeg ? `NOT-${name}` : name,
      description: (ev && ev.desc) || '',
      children: [],
    };
  }

  const tree = buildNode(ftName, rootFt, new Set(), 0);
  return { tree, bed };
}

/**
 * Solve a fault tree inside a JADES / SAPHIRE MAR-D project using JADES_ENGINE.
 * Returns the exact same normalized schema as solveSystem() for seamless UI + MCP reuse.
 */
function solveJadesFaultTree(loadedProj, ftName, opts = {}) {
  const P = loadedProj.jades || loadedProj;
  const available = Object.keys(P.faultTrees || {});
  if (available.length === 0) {
    throw new Error(`JADES project "${P.name || ''}" contains no fault trees.`);
  }
  const targetName = ftName
    ? (available.find((n) => n.toLowerCase() === String(ftName).toLowerCase()) ||
       available.find((n) => n.toLowerCase().includes(String(ftName).toLowerCase())))
    : available[0];
  if (!targetName) {
    throw new Error(`Fault tree "${ftName}" not found. Available (first 15): ${available.slice(0, 15).join(', ')}`);
  }

  const solveOpts = {};
  if (opts.truncation !== undefined && opts.truncation !== null) solveOpts.truncation = Number(opts.truncation);
  if (opts.sizeLimit !== undefined && opts.sizeLimit !== null) solveOpts.sizeLimit = Number(opts.sizeLimit);

  const res = JADES_ENGINE.solveFaultTree(P, targetName, solveOpts);
  const evMap = res.events || P.events || {};
  const qVal = res.quant ? res.quant.value : null;
  const maxCutSets = opts.maxCutSets || 100;

  // Build probs lookup for importance calculation
  const probMap = {};
  for (const [k, ev] of Object.entries(evMap)) {
    probMap[k] = ev.cprob ?? ev.prob ?? 0;
  }

  const rawCs = res.cutSets || [];
  const csValues = (res.quant && res.quant.csValues) || [];
  const cutSets = rawCs
    .map((cs, idx) => {
      const p = csValues[idx] ?? null;
      return {
        order: cs.length,
        probability: p,
        contributionPct: (p !== null && qVal > 0) ? (p / qVal) * 100 : null,
        events: cs.map((raw) => {
          const complement = String(raw).startsWith('/');
          const key = complement ? String(raw).slice(1) : String(raw);
          return {
            key,
            display: key,
            isCcf: false,
            complement,
            probability: probMap[key] ?? null,
          };
        }),
      };
    })
    .sort((a, b) => (b.probability ?? 0) - (a.probability ?? 0));

  // Compute importance measures via KUREAS_QUANT.importance (same math engine JADES uses!)
  const quantCs = rawCs.map((cs) => cs.map((raw) => {
    const complement = String(raw).startsWith('/');
    return { name: complement ? String(raw).slice(1) : String(raw), complement };
  }));
  const rawImp = opts.includeImportance === false ? [] : KUREAS_QUANT.importance(quantCs, probMap);
  const importance = rawImp
    .map((row) => ({
      key: row.name,
      display: row.name,
      isCcf: false,
      probability: probMap[row.name] ?? row.p ?? null,
      fv: row.fv ?? row.pc ?? null,
      raw: row.raw ?? row.rir ?? null,
      rrw: row.rrw ?? row.rrr ?? null,
      birnbaum: row.birnbaum ?? row.bb ?? null,
      swim: row.swim ?? null,
      cutSetCount: row.count ?? null,
    }))
    .sort((a, b) => (b.fv ?? 0) - (a.fv ?? 0));

  const ftDef = P.faultTrees[targetName] || {};
  const visual = opts.includeCompiled ? buildJadesVisualTree(P, targetName, evMap) : null;

  const basicEvents = Object.entries(evMap).map(([key, ev]) => ({
    key,
    display: key,
    description: ev.desc || '',
    probability: ev.cprob ?? ev.prob ?? null,
    failureModel: ev.calc || null,
    isHouseEvent: ['T', 'F', 'I'].includes(String(ev.calc || '')),
  }));

  return {
    kind: 'JADES_FT',
    system: {
      id: targetName,
      name: ftDef.desc ? `${targetName} - ${ftDef.desc}` : targetName,
      acronym: targetName,
      description: ftDef.desc || '',
      sscCount: basicEvents.length,
    },
    probability: {
      value: qVal,
      exact: res.quant && res.quant.exact !== undefined ? res.quant.exact : qVal,
      mcub: res.quant ? res.quant.mcub : null,
      rare: res.quant ? res.quant.rare : null,
      method: res.quant ? res.quant.method : 'mcub',
      exactMethod: res.quant ? res.quant.method : 'mcub',
    },
    totalCutSets: rawCs.length,
    cutSets: cutSets.slice(0, maxCutSets),
    importance,
    basicEvents,
    ccfGroups: [],
    warnings: res.warnings || [],
    stats: res.stats || {},
    engine: {
      jades: JADES_ENGINE.VERSION || '0.3.44',
      quant: KUREAS_QUANT.version,
      howitworks: 'JADES/MAR-D',
    },
    _compiled: visual ? { tree: visual.tree, bed: visual.bed } : undefined,
  };
}

/**
 * Solve a plant End State (e.g. CD, LERF) across all Event Tree sequences in a JADES project.
 */
function solveJadesEndState(loadedProj, endStateName, opts = {}) {
  const P = loadedProj.jades || loadedProj;
  const available = Object.keys(P.endStates || {});
  if (available.length === 0) {
    throw new Error(`JADES project "${P.name || ''}" contains no end states.`);
  }
  const target = endStateName
    ? available.find((n) => n.toLowerCase() === String(endStateName).toLowerCase())
    : available[0];
  if (!target) {
    throw new Error(`End state "${endStateName}" not found. Available: ${available.join(', ')}`);
  }

  const solveOpts = {
    truncation: opts.truncation !== undefined && opts.truncation !== null ? Number(opts.truncation) : 1e-10,
  };
  if (opts.sizeLimit !== undefined) solveOpts.sizeLimit = Number(opts.sizeLimit);

  const res = JADES_ENGINE.solveEndState(P, target, solveOpts);
  const qVal = res.quant ? res.quant.value : null;
  const maxCutSets = opts.maxCutSets || 50;
  const rawCs = res.cutSets || [];
  const csValues = (res.quant && res.quant.csValues) || [];

  const cutSets = rawCs
    .map((cs, idx) => {
      const p = csValues[idx] ?? null;
      return {
        order: cs.length,
        probability: p,
        contributionPct: (p !== null && qVal > 0) ? (p / qVal) * 100 : null,
        events: cs.map((raw) => {
          const complement = String(raw).startsWith('/');
          const key = complement ? String(raw).slice(1) : String(raw);
          return { key, display: key, complement };
        }),
      };
    })
    .sort((a, b) => (b.probability ?? 0) - (a.probability ?? 0));

  return {
    kind: 'JADES_END_STATE',
    project: P.name,
    endState: target,
    description: (P.endStates[target] && P.endStates[target].desc) || '',
    quant: {
      value: qVal,
      mcub: res.quant ? res.quant.mcub : null,
      rare: res.quant ? res.quant.rare : null,
      sumSeq: res.quant ? res.quant.sumSeq : null,
      byInitiator: res.quant ? res.quant.byInitiator : null,
      method: res.quant ? res.quant.method : 'mcub',
    },
    truncation: solveOpts.truncation,
    sequenceCount: (res.sequences || []).length,
    totalCutSets: rawCs.length,
    cutSets: cutSets.slice(0, maxCutSets),
    warnings: res.warnings || [],
    engine: {
      jades: JADES_ENGINE.VERSION || '0.3.44',
      quant: KUREAS_QUANT.version,
    },
  };
}

module.exports = {
  isJadesZipEntries,
  isJadesDir,
  loadJadesZip,
  loadJadesDir,
  solveJadesFaultTree,
  solveJadesEndState,
};
