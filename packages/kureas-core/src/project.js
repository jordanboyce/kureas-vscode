'use strict';
/**
 * Unified KUREAS project loader and Git-native workspace unpacker/packer.
 * Supports:
 *   - Unpacked .KNOW_PROJECT workspace directories
 *   - Packed .KNOW_PROJECT ZIP archives
 *   - Standalone .KNOW_SYS JSON files
 *   - Standalone .KNOW_FTL JSON files
 */
const fs = require('node:fs');
const path = require('node:path');
const { readZipFile, writeZipFile } = require('./zip');
const { tokensToHtswText } = require('./htsw');
const { isJadesZipEntries, isJadesDir, loadJadesZip, loadJadesDir } = require('./jades');

function safeJson(text, label) {
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`Failed to parse JSON (${label}): ${err.message}`);
  }
}

function hydrateSysDocument(doc, systemsFromDir) {
  const out = Object.assign({}, doc || {});
  if (Array.isArray(systemsFromDir) && systemsFromDir.length > 0) {
    const byId = new Map();
    if (Array.isArray(out.systems)) {
      for (const s of out.systems) {
        if (s && s.id) byId.set(s.id, s);
      }
    }
    for (const s of systemsFromDir) {
      if (s && s.id) byId.set(s.id, s);
    }
    out.systems = [...byId.values()];
  }
  // If standalone single-system doc without systems[] array, normalize into systems[]
  if (!Array.isArray(out.systems) || out.systems.length === 0) {
    if (out.systemName || Array.isArray(out.sscsInSystem)) {
      out.systems = [{
        id: out.activeSystemId || 'sys_main',
        name: out.systemName || 'System',
        acronym: out.systemAcronym || (out.systemName || 'SYS').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 20),
        description: out.systemDescription || '',
        sscsInSystem: out.sscsInSystem || [],
        boundaryConditions: out.boundaryConditions || [],
        systemLogic: out.systemLogic || [],
        pidDiagram: out.pidDiagram || null,
        failureLogicTree: out.failureLogicTree || null,
        qa: out.qa || null,
      }];
    } else {
      out.systems = [];
    }
  }
  out.projectSettings = out.projectSettings || {};
  return out;
}

/**
 * Load an unpacked KUREAS project workspace directory (contains manifest.json & model/).
 */
function loadProjectDir(dirPath) {
  const absDir = path.resolve(dirPath);
  const manifestPath = path.join(absDir, 'manifest.json');
  const manifest = fs.existsSync(manifestPath)
    ? safeJson(fs.readFileSync(manifestPath, 'utf8'), manifestPath)
    : { project: { name: path.basename(absDir), description: '' } };

  const readOptJson = (rel) => {
    const full = path.join(absDir, rel);
    return fs.existsSync(full) ? safeJson(fs.readFileSync(full, 'utf8'), full) : null;
  };

  const readJsonCollection = (relDir) => {
    const fullDir = path.join(absDir, relDir);
    if (!fs.existsSync(fullDir)) return [];
    return fs.readdirSync(fullDir)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .map((f) => safeJson(fs.readFileSync(path.join(fullDir, f), 'utf8'), path.join(relDir, f)));
  };

  const sysDocRaw = readOptJson('model/SYS/document.json') || {};
  const sysItems = readJsonCollection('model/SYS/systems');
  const sysDoc = hydrateSysDocument(sysDocRaw, sysItems);

  const haDoc = readOptJson('model/HA/document.json');
  const haData = readJsonCollection('model/HA/hazardAnalysisData');
  if (haDoc && haData.length) haDoc._records = haData;

  const bayesDoc = readOptJson('model/BAYES/document.json');
  const bayesItems = readJsonCollection('model/BAYES/fsceors');
  if (bayesDoc && bayesItems.length) bayesDoc._records = bayesItems;

  const seqDoc = readOptJson('model/SEQ/document.json');
  const seqScripts = readJsonCollection('model/SEQ/ieScripts');
  if (seqDoc && seqScripts.length) seqDoc._ieScripts = seqScripts;

  const links = readOptJson('links.json') || { version: 1, distributions: [] };
  const activity = readOptJson('activity.json') || [];

  return {
    kind: 'KNOW_PROJECT_DIR',
    sourcePath: absDir,
    name: (manifest.project && manifest.project.name) || path.basename(absDir),
    description: (manifest.project && manifest.project.description) || '',
    manifest,
    links,
    activity,
    modules: {
      SYS: sysDoc,
      HA: haDoc,
      BAYES: bayesDoc,
      SEQ: seqDoc,
    },
    systems: sysDoc.systems,
  };
}

/**
 * Load a packed .KNOW_PROJECT ZIP file directly in memory.
 */
function loadKnowProjectZip(zipPath) {
  const absPath = path.resolve(zipPath);
  const entries = readZipFile(absPath);

  const readEntryJson = (name) => {
    const buf = entries.get(name);
    return buf ? safeJson(buf.toString('utf8'), name) : null;
  };

  const readPrefixJson = (prefix) => {
    const items = [];
    const keys = [...entries.keys()].filter((k) => k.startsWith(prefix) && k.endsWith('.json')).sort();
    for (const k of keys) {
      items.push(safeJson(entries.get(k).toString('utf8'), k));
    }
    return items;
  };

  const manifest = readEntryJson('manifest.json') || { project: { name: path.basename(absPath) } };
  const sysDocRaw = readEntryJson('model/SYS/document.json') || {};
  const sysItems = readPrefixJson('model/SYS/systems/');
  const sysDoc = hydrateSysDocument(sysDocRaw, sysItems);

  const haDoc = readEntryJson('model/HA/document.json');
  const haData = readPrefixJson('model/HA/hazardAnalysisData/');
  if (haDoc && haData.length) haDoc._records = haData;

  const bayesDoc = readEntryJson('model/BAYES/document.json');
  const bayesItems = readPrefixJson('model/BAYES/fsceors/');
  if (bayesDoc && bayesItems.length) bayesDoc._records = bayesItems;

  const seqDoc = readEntryJson('model/SEQ/document.json');
  const seqScripts = readPrefixJson('model/SEQ/ieScripts/');
  if (seqDoc && seqScripts.length) seqDoc._ieScripts = seqScripts;

  const links = readEntryJson('links.json') || { version: 1, distributions: [] };
  const activity = readEntryJson('activity.json') || [];

  return {
    kind: 'KNOW_PROJECT_ZIP',
    sourcePath: absPath,
    name: (manifest.project && manifest.project.name) || path.basename(absPath, '.KNOW_PROJECT'),
    description: (manifest.project && manifest.project.description) || '',
    manifest,
    links,
    activity,
    modules: {
      SYS: sysDoc,
      HA: haDoc,
      BAYES: bayesDoc,
      SEQ: seqDoc,
    },
    systems: sysDoc.systems,
  };
}

/**
 * Load a standalone .KNOW_SYS file.
 */
function loadKnowSysFile(filePath) {
  const absPath = path.resolve(filePath);
  const raw = safeJson(fs.readFileSync(absPath, 'utf8'), absPath);
  const sysDoc = hydrateSysDocument(raw, null);
  return {
    kind: 'KNOW_SYS',
    sourcePath: absPath,
    name: raw.projectName || raw.systemName || path.basename(absPath, '.KNOW_SYS'),
    description: raw.projectDescription || raw.systemDescription || '',
    manifest: { $SCHEMA: raw.$SCHEMA || { type: 'KNOW_SYS' } },
    links: { version: 1, distributions: [] },
    activity: [],
    modules: { SYS: sysDoc, HA: null, BAYES: null, SEQ: null },
    systems: sysDoc.systems,
  };
}

/**
 * Load a standalone .KNOW_FTL file.
 */
function loadKnowFtlFile(filePath) {
  const absPath = path.resolve(filePath);
  const raw = safeJson(fs.readFileSync(absPath, 'utf8'), absPath);
  return {
    kind: 'KNOW_FTL',
    sourcePath: absPath,
    name: raw.projectName || path.basename(absPath, '.KNOW_FTL'),
    description: raw.projectDescription || '',
    manifest: { format: raw.format || 'KNOW_FTL', version: raw.version },
    ftl: raw,
    modules: { SYS: null, HA: null, BAYES: null, SEQ: null },
    systems: [],
  };
}

/**
 * Auto-detect and load any KUREAS project folder or file.
 */
function loadKureas(targetPath) {
  const abs = path.resolve(targetPath);
  if (!fs.existsSync(abs)) {
    throw new Error(`KUREAS path not found: ${abs}`);
  }
  const st = fs.statSync(abs);
  if (st.isDirectory()) {
    if (!fs.existsSync(path.join(abs, 'manifest.json')) && isJadesDir(abs)) {
      return loadJadesDir(abs);
    }
    return loadProjectDir(abs);
  }
  const upper = abs.toUpperCase();
  if (upper.endsWith('.KNOW_PROJECT')) {
    return loadKnowProjectZip(abs);
  }
  if (upper.endsWith('.ZIP')) {
    const entries = readZipFile(abs);
    if (!entries.has('manifest.json') && isJadesZipEntries(entries)) {
      return loadJadesZip(abs);
    }
    return loadKnowProjectZip(abs);
  }
  if (upper.endsWith('.KNOW_SYS')) {
    return loadKnowSysFile(abs);
  }
  if (upper.endsWith('.KNOW_FTL')) {
    return loadKnowFtlFile(abs);
  }
  // Fallback: sniff JSON vs ZIP
  const head = fs.readFileSync(abs).subarray(0, 2);
  if (head[0] === 0x50 && head[1] === 0x4b) {
    return loadKnowProjectZip(abs);
  }
  const data = safeJson(fs.readFileSync(abs, 'utf8'), abs);
  if (Array.isArray(data.faultTrees)) return loadKnowFtlFile(abs);
  return loadKnowSysFile(abs);
}

/**
 * Unpack a .KNOW_PROJECT ZIP into a Git-friendly VS Code workspace directory.
 * Also emits readable .htsw scripts for each system under scripts/systems/.
 */
function unpackKnowProject(zipPath, targetDir, options = {}) {
  const entries = readZipFile(zipPath);
  const absTarget = path.resolve(targetDir);
  fs.mkdirSync(absTarget, { recursive: true });

  let writtenFiles = 0;
  for (const [entryName, data] of entries.entries()) {
    const dest = path.join(absTarget, entryName);
    // Guard against zip-slip
    if (!dest.startsWith(absTarget + path.sep) && dest !== absTarget) {
      throw new Error(`Unsafe ZIP entry path: ${entryName}`);
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    // Pretty-print JSON files when requested for clean Git diffs
    if (options.prettyJson !== false && entryName.endsWith('.json')) {
      try {
        const parsed = JSON.parse(data.toString('utf8'));
        fs.writeFileSync(dest, JSON.stringify(parsed, null, 2) + '\n', 'utf8');
      } catch {
        fs.writeFileSync(dest, data);
      }
    } else {
      fs.writeFileSync(dest, data);
    }
    writtenFiles++;
  }

  // Emit companion .htsw files for every system so engineers get full LSP/Git diffs on system logic
  const project = loadProjectDir(absTarget);
  const htswFiles = [];
  const scriptsDir = path.join(absTarget, 'scripts', 'systems');
  fs.mkdirSync(scriptsDir, { recursive: true });

  for (const sys of project.systems) {
    const slug = (sys.acronym || sys.name || sys.id).replace(/[^A-Za-z0-9_-]+/g, '_');
    const htswPath = path.join(scriptsDir, `${slug}.htsw`);
    const header = [
      `# System: ${sys.name || slug} (${sys.acronym || sys.id})`,
      `# System-ID: ${sys.id}`,
      `# Source: model/SYS/systems/ (${(sys.sscsInSystem || []).length} SSCs)`,
      '',
    ].join('\n');
    const body = tokensToHtswText(sys.systemLogic || []);
    fs.writeFileSync(htswPath, header + body, 'utf8');
    htswFiles.push(path.relative(absTarget, htswPath).replace(/\\/g, '/'));
  }

  return {
    targetDir: absTarget,
    writtenFiles,
    projectName: project.name,
    systemsCount: project.systems.length,
    htswFiles,
  };
}

/**
 * Pack an unpacked workspace folder back into a .KNOW_PROJECT ZIP compatible with KUREAS-PROJECT.html.
 */
function packKnowProject(dirPath, outZipPath) {
  const absDir = path.resolve(dirPath);
  const entries = new Map();

  const includeRoots = ['manifest.json', 'links.json', 'activity.json', 'library.json', 'model', 'cache'];
  const walk = (rel) => {
    const full = path.join(absDir, rel);
    if (!fs.existsSync(full)) return;
    const st = fs.statSync(full);
    if (st.isDirectory()) {
      for (const child of fs.readdirSync(full).sort()) {
        walk(path.join(rel, child));
      }
    } else if (st.isFile()) {
      entries.set(rel.replace(/\\/g, '/'), fs.readFileSync(full));
    }
  };

  for (const r of includeRoots) walk(r);
  writeZipFile(outZipPath, entries);
  return { outZipPath: path.resolve(outZipPath), entryCount: entries.size };
}

/**
 * Summarize a loaded KUREAS project (high-signal overview for VS Code UI or AI agents).
 */
function summarizeProject(project) {
  const ha = project.modules.HA;
  const bayes = project.modules.BAYES;
  const seq = project.modules.SEQ;

  if (project.jades) {
    const jp = project.jades;
    return {
      kind: project.kind,
      name: project.name,
      description: project.description,
      sourcePath: project.sourcePath,
      counts: {
        systems: 0,
        totalSscs: 0,
        hazards: 0,
        bayesComponents: 0,
        sequences: 0,
        distributionLinks: 0,
        faultTrees: Object.keys(jp.faultTrees || {}).length,
        eventTrees: Object.keys(jp.eventTrees || {}).length,
        endStates: Object.keys(jp.endStates || {}).length,
        basicEvents: Object.keys(jp.events || {}).length,
      },
      faultTrees: Object.keys(jp.faultTrees || {}).sort().slice(0, 50),
      eventTrees: Object.keys(jp.eventTrees || {}).sort().slice(0, 50),
      endStates: Object.keys(jp.endStates || {}).sort(),
      systems: [],
    };
  }

  return {
    kind: project.kind,
    name: project.name,
    description: project.description,
    sourcePath: project.sourcePath,
    counts: {
      systems: (project.systems || []).length,
      totalSscs: (project.systems || []).reduce((acc, s) => acc + (s.sscsInSystem || []).length, 0),
      hazards: ha && Array.isArray(ha._records) ? ha._records.length : (ha && ha.hazardAnalysisData ? Object.keys(ha.hazardAnalysisData).length : 0),
      bayesComponents: bayes && Array.isArray(bayes._records) ? bayes._records.length : 0,
      sequences: seq && Array.isArray(seq._ieScripts) ? seq._ieScripts.length : 0,
      distributionLinks: (project.links && Array.isArray(project.links.distributions)) ? project.links.distributions.length : 0,
      faultTrees: project.ftl && Array.isArray(project.ftl.faultTrees) ? project.ftl.faultTrees.length : 0,
    },
    systems: (project.systems || []).map((s) => ({
      id: s.id,
      name: s.name,
      acronym: s.acronym || '',
      description: s.description || '',
      sscCount: (s.sscsInSystem || []).length,
      qaLocked: !!(s.qa && s.qa.locked),
    })),
  };
}

module.exports = {
  loadKureas,
  loadProjectDir,
  loadKnowProjectZip,
  loadKnowSysFile,
  loadKnowFtlFile,
  unpackKnowProject,
  packKnowProject,
  summarizeProject,
};
