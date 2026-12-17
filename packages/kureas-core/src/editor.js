'use strict';
/**
 * Safe, schema-validated, QA-lock-aware write operations for KUREAS projects.
 *
 * Designed for AI-assisted editing (MCP / Copilot / Claude Code / local models) and VS Code saves:
 *  - Enforces KUREAS qa.locked protection (refuses writes on QA-locked systems)
 *  - Supports dryRun (default true) that computes exact before/after KUREAS-QUANT BDD delta (dQ, riskRatio)
 *    and HtSW validation BEFORE modifying any file on disk
 *  - Atomically updates model/SYS/systems/<file>.json, companion scripts/systems/<acronym>.htsw,
 *    model/SYS/index.json (rev + content hash), and activity.json (audit trail)
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadKureas } = require('./project');
const { findSystem, solveSystem } = require('./solver');
const { htswTextToTokens, tokensToHtswText, validateHtsw } = require('./htsw');

function shortHash(obj) {
  return crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex').slice(0, 14);
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function isQaLocked(sys) {
  if (!sys || !sys.qa) return false;
  return !!(sys.qa.locked || sys.qa.state === 'locked');
}

function resolveSystemFile(projectDir, systemId) {
  const sysDir = path.join(projectDir, 'model', 'SYS', 'systems');
  if (!fs.existsSync(sysDir)) return null;
  const files = fs.readdirSync(sysDir).filter((f) => f.endsWith('.json')).sort();
  for (const f of files) {
    const full = path.join(sysDir, f);
    try {
      const data = JSON.parse(fs.readFileSync(full, 'utf8'));
      if (data && data.id === systemId) return full;
    } catch {}
  }
  return null;
}

function persistSystemEdit(project, updatedSys, activityMessage, actor) {
  const now = new Date().toISOString();
  const who = {
    psn: (actor && actor.psn) || 'MCP-AGENT',
    name: (actor && actor.name) || 'KUREAS MCP / VS Code',
    initials: (actor && actor.initials) || 'AI',
  };

  if (project.kind === 'KNOW_SYS') {
    const raw = JSON.parse(fs.readFileSync(project.sourcePath, 'utf8'));
    if (Array.isArray(raw.systems)) {
      const idx = raw.systems.findIndex((s) => s.id === updatedSys.id);
      if (idx >= 0) raw.systems[idx] = updatedSys;
    } else {
      raw.sscsInSystem = updatedSys.sscsInSystem;
      raw.systemLogic = updatedSys.systemLogic;
      raw.systemName = updatedSys.name || raw.systemName;
      raw.systemDescription = updatedSys.description ?? raw.systemDescription;
    }
    fs.writeFileSync(project.sourcePath, JSON.stringify(raw, null, 2) + '\n', 'utf8');
    return { writtenFiles: [project.sourcePath] };
  }

  if (project.kind !== 'KNOW_PROJECT_DIR') {
    throw new Error(
      `Direct editing requires an unpacked .KNOW_PROJECT workspace directory or standalone .KNOW_SYS file (got ${project.kind}). Unpack the .KNOW_PROJECT zip first.`
    );
  }

  const root = project.sourcePath;
  const writtenFiles = [];

  // 1. Update model/SYS/systems/<file>.json
  const sysFile = resolveSystemFile(root, updatedSys.id);
  if (!sysFile) {
    throw new Error(`Could not locate JSON record for system "${updatedSys.id}" under model/SYS/systems/`);
  }
  fs.writeFileSync(sysFile, JSON.stringify(updatedSys, null, 2) + '\n', 'utf8');
  writtenFiles.push(path.relative(root, sysFile).replace(/\\/g, '/'));

  // 2. Sync companion scripts/systems/<acronym>.htsw if present (or create it)
  const slug = (updatedSys.acronym || updatedSys.name || updatedSys.id).replace(/[^A-Za-z0-9_-]+/g, '_');
  const scriptsDir = path.join(root, 'scripts', 'systems');
  fs.mkdirSync(scriptsDir, { recursive: true });
  const htswPath = path.join(scriptsDir, `${slug}.htsw`);
  const header = [
    `# System: ${updatedSys.name || slug} (${updatedSys.acronym || updatedSys.id})`,
    `# System-ID: ${updatedSys.id}`,
    `# Source: model/SYS/systems/ (${(updatedSys.sscsInSystem || []).length} SSCs)`,
    '',
  ].join('\n');
  fs.writeFileSync(htswPath, header + tokensToHtswText(updatedSys.systemLogic || []), 'utf8');
  writtenFiles.push(path.relative(root, htswPath).replace(/\\/g, '/'));

  // 3. Update model/SYS/index.json (increment revision + new content hash)
  const indexPath = path.join(root, 'model', 'SYS', 'index.json');
  if (fs.existsSync(indexPath)) {
    try {
      const idxObj = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
      idxObj.systems = idxObj.systems || {};
      const prev = idxObj.systems[updatedSys.id] || { rev: 0 };
      idxObj.systems[updatedSys.id] = {
        rev: (Number(prev.rev) || 0) + 1,
        hash: shortHash(updatedSys),
        at: now,
        by: who.psn,
      };
      fs.writeFileSync(indexPath, JSON.stringify(idxObj, null, 2) + '\n', 'utf8');
      writtenFiles.push('model/SYS/index.json');
    } catch {}
  }

  // 4. Prepend audit record to activity.json
  const actPath = path.join(root, 'activity.json');
  try {
    const act = fs.existsSync(actPath) ? JSON.parse(fs.readFileSync(actPath, 'utf8')) : { events: [] };
    if (Array.isArray(act.events)) {
      act.events.unshift({ at: now, text: activityMessage, mod: 'SYS', who });
      fs.writeFileSync(actPath, JSON.stringify(act, null, 2) + '\n', 'utf8');
      writtenFiles.push('activity.json');
    }
  } catch {}

  return { writtenFiles };
}

function compareSolveImpact(project, updatedSys) {
  const before = solveSystem(project, updatedSys.id, { includeImportance: false, maxCutSets: 10 });

  const candidateProj = deepClone(project);
  const sysList = (candidateProj.modules && candidateProj.modules.SYS && candidateProj.modules.SYS.systems) || candidateProj.systems;
  const idx = sysList.findIndex((s) => s.id === updatedSys.id);
  if (idx >= 0) sysList[idx] = deepClone(updatedSys);
  candidateProj.systems = sysList;

  const after = solveSystem(candidateProj, updatedSys.id, { includeImportance: false, maxCutSets: 10 });
  const q0 = before.probability.value;
  const q1 = after.probability.value;

  return {
    before: {
      probability: before.probability.value,
      mcub: before.probability.mcub,
      totalCutSets: before.totalCutSets,
    },
    after: {
      probability: after.probability.value,
      mcub: after.probability.mcub,
      totalCutSets: after.totalCutSets,
    },
    deltaQ: (q0 !== null && q1 !== null) ? q1 - q0 : null,
    riskRatio: (q0 > 0 && q1 !== null) ? q1 / q0 : null,
  };
}

/**
 * Validate, compute before/after KUREAS-QUANT risk delta, and optionally apply an HtSW script update.
 */
function updateSystemHtsw(projectPath, systemRef, newHtswText, opts = {}) {
  const dryRun = opts.dryRun !== false; // Safe by default!
  const project = loadKureas(projectPath);
  const origSys = findSystem(project, systemRef);

  if (isQaLocked(origSys) && !opts.allowLockedPreview) {
    throw new Error(`System "${origSys.acronym || origSys.name}" is QA-locked. Unlock it in KUREAS QA before modifying.`);
  }

  // Strip optional metadata header comments before tokenizing into systemLogic
  const stripped = String(newHtswText || '')
    .split(/\r?\n/)
    .filter((ln) => !/^#\s*(System|System-ID|Source):/i.test(ln.trim()))
    .join('\n');

  const validation = validateHtsw(stripped, origSys.sscsInSystem || []);
  if (!validation.valid) {
    return {
      dryRun,
      applied: false,
      error: 'HtSW validation failed with syntax errors; no changes written.',
      validation,
    };
  }

  const updatedSys = deepClone(origSys);
  const knownNames = (updatedSys.sscsInSystem || []).map((s) => s.name);
  updatedSys.systemLogic = htswTextToTokens(stripped, knownNames);

  const impact = compareSolveImpact(project, updatedSys);
  const prevHtsw = tokensToHtswText(origSys.systemLogic || []);
  const nextHtsw = tokensToHtswText(updatedSys.systemLogic || []);

  let persisted = null;
  if (!dryRun) {
    if (isQaLocked(origSys)) {
      throw new Error(`System "${origSys.acronym || origSys.name}" is QA-locked and cannot be written.`);
    }
    persisted = persistSystemEdit(
      project,
      updatedSys,
      `Updated HtSW logic for ${updatedSys.acronym || updatedSys.name} (Q: ${impact.before.probability?.toExponential(3)} -> ${impact.after.probability?.toExponential(3)})`,
      opts.actor
    );
  }

  return {
    dryRun,
    applied: !dryRun,
    system: { id: updatedSys.id, name: updatedSys.name, acronym: updatedSys.acronym || '' },
    validation,
    impact,
    beforeHtsw: prevHtsw,
    afterHtsw: nextHtsw,
    writtenFiles: persisted ? persisted.writtenFiles : [],
  };
}

function buildFailureModeRecord(spec, existing) {
  const base = existing ? deepClone(existing) : {
    id: Date.now() + Math.floor(Math.random() * 100000),
    applicable: true,
    effects: [],
    data: {},
  };

  if (spec.mode !== undefined) base.mode = String(spec.mode);
  if (spec.applicable !== undefined) base.applicable = Boolean(spec.applicable);
  if (spec.screened === true) {
    base.probabilityType = 'screened';
  } else if (spec.probabilityType !== undefined) {
    base.probabilityType = String(spec.probabilityType);
  } else if (!base.probabilityType) {
    base.probabilityType = 'probability';
  }

  base.data = Object.assign({}, base.data || {});
  if (spec.mode !== undefined) base.data.failure_mode = String(spec.mode);
  if (spec.description !== undefined) base.data.description = String(spec.description);
  if (spec.sourceId !== undefined) base.data.source = String(spec.sourceId);

  if (spec.units !== undefined) base.data.units = String(spec.units);
  if (spec.distributionType !== undefined) base.data.distribution_type = String(spec.distributionType).toLowerCase();
  if (spec.shape !== undefined) base.data.distribution_shape_parameter = String(spec.shape);
  if (spec.scale !== undefined) base.data.distribution_scale_parameter = String(spec.scale);

  // Set Poisson rate + mission time vs direct demand probability
  if (spec.lambda !== undefined) {
    base.failureModel = spec.failureModel ? String(spec.failureModel) : '2';
    base.lambda = String(spec.lambda);
    if (spec.missionTime !== undefined) base.missionTime = String(spec.missionTime);
    else if (!base.missionTime) base.missionTime = '24';
    base.data.units = spec.units || 'h';
    base.data.mean = String(spec.lambda);
  } else if (spec.probability !== undefined || spec.mean !== undefined) {
    const val = spec.probability !== undefined ? spec.probability : spec.mean;
    const units = spec.units || base.data.units || 'd';
    base.data.units = units;
    base.data.mean = String(val);
    if (units === 'h') {
      base.failureModel = spec.failureModel ? String(spec.failureModel) : '2';
      base.lambda = String(val);
      base.missionTime = String(spec.missionTime ?? base.missionTime ?? '24');
    } else {
      base.failureModel = spec.failureModel ? String(spec.failureModel) : '1';
      base.probability = String(val);
      delete base.lambda;
      delete base.missionTime;
    }
  } else if (spec.missionTime !== undefined) {
    base.missionTime = String(spec.missionTime);
  }

  return base;
}

/**
 * Create or update an SSC (and its failure modes) in a system, computing exact KUREAS-QUANT risk impact.
 */
function upsertSystemSsc(projectPath, systemRef, sscSpec, opts = {}) {
  const dryRun = opts.dryRun !== false;
  if (!sscSpec || !sscSpec.name) {
    throw new Error('sscSpec.name is required');
  }
  const project = loadKureas(projectPath);
  const origSys = findSystem(project, systemRef);

  if (isQaLocked(origSys)) {
    throw new Error(`System "${origSys.acronym || origSys.name}" is QA-locked. Unlock it in KUREAS QA before modifying.`);
  }

  const updatedSys = deepClone(origSys);
  updatedSys.sscsInSystem = updatedSys.sscsInSystem || [];
  const idx = updatedSys.sscsInSystem.findIndex(
    (s) => String(s.name || '').toLowerCase() === String(sscSpec.name).toLowerCase()
  );

  const action = idx >= 0 ? 'updated' : 'created';
  const target = idx >= 0
    ? updatedSys.sscsInSystem[idx]
    : {
        id: Date.now(),
        name: String(sscSpec.name),
        description: '',
        sscType: '',
        label: '',
        failureModes: [],
        ccf: { use: 'none' },
      };

  if (sscSpec.description !== undefined) target.description = String(sscSpec.description);
  if (sscSpec.sscType !== undefined) target.sscType = String(sscSpec.sscType);
  if (sscSpec.componentType !== undefined) {
    target.componentType = String(sscSpec.componentType);
    if (!target.label) target.label = String(sscSpec.componentType);
  }
  if (sscSpec.label !== undefined) target.label = String(sscSpec.label);

  if (Array.isArray(sscSpec.failureModes)) {
    for (const fmSpec of sscSpec.failureModes) {
      const mName = String(fmSpec.mode || '').toLowerCase();
      const fIdx = (target.failureModes || []).findIndex((f) => String(f.mode || f.name || '').toLowerCase() === mName);
      const rec = buildFailureModeRecord(fmSpec, fIdx >= 0 ? target.failureModes[fIdx] : null);
      if (fIdx >= 0) target.failureModes[fIdx] = rec;
      else target.failureModes.push(rec);
    }
  }

  if (idx < 0) updatedSys.sscsInSystem.push(target);

  const impact = compareSolveImpact(project, updatedSys);

  let persisted = null;
  if (!dryRun) {
    persisted = persistSystemEdit(
      project,
      updatedSys,
      `${action === 'created' ? 'Added' : 'Updated'} SSC ${target.name} in ${updatedSys.acronym || updatedSys.name} (Q: ${impact.before.probability?.toExponential(3)} -> ${impact.after.probability?.toExponential(3)})`,
      opts.actor
    );
  }

  return {
    dryRun,
    applied: !dryRun,
    action,
    system: { id: updatedSys.id, name: updatedSys.name, acronym: updatedSys.acronym || '' },
    ssc: target,
    impact,
    writtenFiles: persisted ? persisted.writtenFiles : [],
  };
}

/**
 * Update a specific failure mode on an existing SSC with KUREAS-QUANT risk delta preview.
 */
function setFailureModeData(projectPath, systemRef, sscName, modeName, fmPatch, opts = {}) {
  const project = loadKureas(projectPath);
  const origSys = findSystem(project, systemRef);
  const ssc = (origSys.sscsInSystem || []).find(
    (s) => String(s.name || '').toLowerCase() === String(sscName || '').toLowerCase()
  );
  if (!ssc) {
    throw new Error(`SSC "${sscName}" not found in system "${origSys.acronym || origSys.name}"`);
  }
  return upsertSystemSsc(
    projectPath,
    origSys.id,
    {
      name: ssc.name,
      failureModes: [Object.assign({}, fmPatch || {}, { mode: modeName })],
    },
    opts
  );
}

module.exports = {
  updateSystemHtsw,
  upsertSystemSsc,
  setFailureModeData,
  isQaLocked,
};
