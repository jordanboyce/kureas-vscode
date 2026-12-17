'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { resolveCore } = require('./resolveCore');
const core = resolveCore();

function fmtProb(v) {
  if (v === null || v === undefined || Number.isNaN(v)) return 'N/A';
  if (v === 0) return '0';
  return Math.abs(v) < 1e-3 || Math.abs(v) >= 1e4
    ? Number(v).toExponential(3)
    : Number(v).toPrecision(4);
}

/**
 * Discover all KUREAS project directories and model files in workspace folders.
 */
function discoverWorkspaceProjects(workspaceFolders) {
  const results = [];
  const seen = new Set();

  for (const folder of (workspaceFolders || [])) {
    const root = folder.uri ? folder.uri.fsPath : String(folder);
    if (!fs.existsSync(root)) continue;

    // 1. Check if workspace root itself is an unpacked .KNOW_PROJECT directory
    if (fs.existsSync(path.join(root, 'manifest.json')) && fs.existsSync(path.join(root, 'model'))) {
      if (!seen.has(root)) {
        seen.add(root);
        try {
          results.push(core.loadKureas(root));
        } catch {
          // ignore malformed manifest
        }
      }
    }

    // 2. Scan up to 2 levels deep for unpacked project dirs, .KNOW_PROJECT, .KNOW_SYS, .KNOW_FTL
    const scanDir = (dir, depth) => {
      if (depth > 2) return;
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (ent.name.startsWith('.') || ent.name === 'node_modules') continue;
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          if (fs.existsSync(path.join(full, 'manifest.json')) && fs.existsSync(path.join(full, 'model'))) {
            if (!seen.has(full)) {
              seen.add(full);
              try { results.push(core.loadKureas(full)); } catch {}
            }
          } else if (core.isJadesDir && core.isJadesDir(full)) {
            if (!seen.has(full)) {
              seen.add(full);
              try { results.push(core.loadKureas(full)); } catch {}
            }
          } else {
            scanDir(full, depth + 1);
          }
        } else if (ent.isFile()) {
          const up = ent.name.toUpperCase();
          if (up.endsWith('.KNOW_PROJECT') || up.endsWith('.KNOW_SYS') || up.endsWith('.KNOW_FTL') || up.endsWith('.ZIP')) {
            if (!seen.has(full)) {
              seen.add(full);
              try {
                const loaded = core.loadKureas(full);
                if (loaded && (loaded.jades || (loaded.systems && loaded.systems.length) || loaded.ftl)) {
                  results.push(loaded);
                }
              } catch {}
            }
          }
        }
      }
    };
    scanDir(root, 0);
  }
  return results;
}

/**
 * Given an open document path (.htsw, .wise, .KNOW_SYS, etc.), resolve the best matching
 * KUREAS project and optional system record.
 */
function resolveContextForFile(filePath, cachedProjects) {
  if (!cachedProjects || cachedProjects.length === 0) return { project: null, system: null };
  const abs = filePath ? path.resolve(filePath) : '';

  // Direct match on a .KNOW_SYS / .KNOW_PROJECT file
  for (const proj of cachedProjects) {
    if (abs && proj.sourcePath === abs) {
      return { project: proj, system: proj.systems[0] || null };
    }
  }

  // Enclosing project directory match (e.g. scripts/systems/ECWS_M1.htsw inside unpacked workspace)
  let bestProj = null;
  for (const proj of cachedProjects) {
    if (abs && proj.kind === 'KNOW_PROJECT_DIR' && abs.startsWith(proj.sourcePath + path.sep)) {
      bestProj = proj;
      break;
    }
  }
  if (!bestProj) bestProj = cachedProjects[0];

  // Try matching system by filename stem (e.g. ECWS_M1.htsw) or `# System-ID:` header
  let matchedSys = null;
  if (abs && bestProj && bestProj.systems.length > 0) {
    const stem = path.basename(abs, path.extname(abs)).toLowerCase();
    matchedSys =
      bestProj.systems.find((s) => String(s.acronym || '').toLowerCase() === stem) ||
      bestProj.systems.find((s) => String(s.id || '').toLowerCase() === stem) ||
      bestProj.systems.find((s) => String(s.name || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '_') === stem);

    if (!matchedSys && fs.existsSync(abs) && abs.toLowerCase().endsWith('.htsw')) {
      try {
        const head = fs.readFileSync(abs, 'utf8').slice(0, 400);
        const mId = head.match(/^#\s*System-ID:\s*(.+)$/m);
        if (mId) {
          matchedSys = bestProj.systems.find((s) => s.id === mId[1].trim()) || null;
        }
      } catch {}
    }
    if (!matchedSys) matchedSys = bestProj.systems[0];
  }

  return { project: bestProj, system: matchedSys };
}

/**
 * VS Code TreeDataProvider for KUREAS Models & Systems.
 */
function createSystemsTreeProvider(vscode) {
  const emitter = new vscode.EventEmitter();
  let projects = [];

  const reload = () => {
    projects = discoverWorkspaceProjects(vscode.workspace.workspaceFolders);
    emitter.fire(undefined);
    return projects;
  };

  return {
    onDidChangeTreeData: emitter.event,
    reload,
    getProjects: () => projects,
    getTreeItem: (el) => el,
    getChildren(element) {
      if (!element) {
        if (projects.length === 0) {
          projects = discoverWorkspaceProjects(vscode.workspace.workspaceFolders);
        }
        if (projects.length === 0) {
          const item = new vscode.TreeItem('No KUREAS models found in workspace');
          item.description = 'Run "KUREAS: Unpack .KNOW_PROJECT"';
          return [item];
        }
        return projects.map((proj) => {
          const s = core.summarizeProject(proj);
          const item = new vscode.TreeItem(proj.name, vscode.TreeItemCollapsibleState.Expanded);
          item.description = proj.jades
            ? `JADES: ${s.counts.faultTrees} FT, ${s.counts.eventTrees} ET, ${s.counts.endStates} ES`
            : `${s.counts.systems} sys${s.counts.hazards ? `, ${s.counts.hazards} HA` : ''}${s.counts.bayesComponents ? `, ${s.counts.bayesComponents} BAYES` : ''}`;
          item.tooltip = `${proj.kind}: ${proj.sourcePath}`;
          item.contextValue = proj.jades ? 'jadesProject' : 'kureasProject';
          item.iconPath = new vscode.ThemeIcon(proj.jades ? 'database' : 'folder-library');
          item._nodeType = 'project';
          item._project = proj;
          return item;
        });
      }

      if (element._nodeType === 'project') {
        const proj = element._project;
        if (proj.jades) {
          const jp = proj.jades;
          const items = [];
          for (const ftName of Object.keys(jp.faultTrees || {}).sort().slice(0, 60)) {
            const ft = jp.faultTrees[ftName];
            const item = new vscode.TreeItem(ftName, vscode.TreeItemCollapsibleState.None);
            item.description = ft.desc || 'Fault Tree (JADES)';
            item.tooltip = `${ftName}\n${ft.desc || ''}\nClick to solve & open Fault Tree viewer`;
            item.contextValue = 'jadesFaultTree';
            item.iconPath = new vscode.ThemeIcon('type-hierarchy-sub');
            item.command = {
              command: 'kureas.openFaultTree',
              title: 'Open JADES Fault Tree',
              arguments: [{ project: proj, jadesFaultTree: ftName }],
            };
            items.push(item);
          }
          for (const esName of Object.keys(jp.endStates || {}).sort()) {
            const es = jp.endStates[esName];
            const item = new vscode.TreeItem(`End State: ${esName}`, vscode.TreeItemCollapsibleState.None);
            item.description = es.desc || 'Event Tree End State';
            item.tooltip = `Solve JADES End State ${esName} across all event tree sequences`;
            item.contextValue = 'jadesEndState';
            item.iconPath = new vscode.ThemeIcon('pulse');
            item.command = {
              command: 'kureas.solveActive',
              title: 'Solve JADES End State',
              arguments: [{ project: proj, jadesEndState: esName }],
            };
            items.push(item);
          }
          return items;
        }
        if (proj.kind === 'KNOW_FTL' && proj.ftl && Array.isArray(proj.ftl.faultTrees)) {
          return proj.ftl.faultTrees.map((ft) => {
            const item = new vscode.TreeItem(ft.name || 'Fault Tree', vscode.TreeItemCollapsibleState.None);
            item.description = 'FTL';
            item.iconPath = new vscode.ThemeIcon('type-hierarchy');
            return item;
          });
        }
        return (proj.systems || []).map((sys) => {
          const label = sys.acronym ? `${sys.acronym} - ${sys.name}` : sys.name;
          const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.Collapsed);
          item.description = `${(sys.sscsInSystem || []).length} SSCs${sys.qa && sys.qa.locked ? ' [QA Locked]' : ''}`;
          item.tooltip = sys.description || sys.name;
          item.contextValue = 'kureasSystem';
          item.iconPath = new vscode.ThemeIcon('circuit-board');
          item.command = {
            command: 'kureas.openFaultTree',
            title: 'Open Fault Tree & Analysis',
            arguments: [{ project: proj, system: sys }],
          };
          item._nodeType = 'system';
          item._project = proj;
          item._system = sys;
          return item;
        });
      }

      if (element._nodeType === 'system') {
        const proj = element._project;
        const sys = element._system;
        const items = [];

        // Link to companion .htsw script if present in unpacked workspace
        if (proj.kind === 'KNOW_PROJECT_DIR') {
          const slug = (sys.acronym || sys.name || sys.id).replace(/[^A-Za-z0-9_-]+/g, '_');
          const htswPath = path.join(proj.sourcePath, 'scripts', 'systems', `${slug}.htsw`);
          if (fs.existsSync(htswPath)) {
            const scriptItem = new vscode.TreeItem('How the System Works (.htsw)', vscode.TreeItemCollapsibleState.None);
            scriptItem.iconPath = new vscode.ThemeIcon('file-code');
            scriptItem.command = {
              command: 'vscode.open',
              title: 'Open HtSW Script',
              arguments: [vscode.Uri.file(htswPath)],
            };
            items.push(scriptItem);
          }
        }

        // SSC items
        for (const ssc of (sys.sscsInSystem || [])) {
          const fmCount = (ssc.failureModes || []).length;
          const item = new vscode.TreeItem(ssc.name, vscode.TreeItemCollapsibleState.None);
          item.description = `${ssc.componentType || ssc.type || 'SSC'} (${fmCount} FM)`;
          item.tooltip = `${ssc.name}\n${ssc.description || ''}\nFailure modes: ${(ssc.failureModes || []).map((f) => f.mode || f.name).join(', ')}`;
          item.iconPath = new vscode.ThemeIcon('symbol-field');
          items.push(item);
        }
        return items;
      }

      return [];
    },
  };
}

/**
 * VS Code TreeDataProvider for Latest Cut Sets & Importance Measures.
 */
function createCutSetsTreeProvider(vscode) {
  const emitter = new vscode.EventEmitter();
  let lastResult = null;

  return {
    onDidChangeTreeData: emitter.event,
    update(solveResult) {
      lastResult = solveResult;
      emitter.fire(undefined);
    },
    getTreeItem: (el) => el,
    getChildren(element) {
      if (!lastResult) {
        const empty = new vscode.TreeItem('Solve a system to view cut sets');
        empty.iconPath = new vscode.ThemeIcon('info');
        return [empty];
      }
      if (!element) {
        const summary = new vscode.TreeItem(
          `${lastResult.system.acronym || lastResult.system.name}: Q = ${fmtProb(lastResult.probability.value)}`,
          vscode.TreeItemCollapsibleState.Expanded
        );
        summary.description = `${lastResult.probability.method || 'bdd'} | ${lastResult.totalCutSets} cut sets`;
        summary.iconPath = new vscode.ThemeIcon('pulse');
        summary._group = 'cutsets';

        const imp = new vscode.TreeItem('Top Importance Measures (FV / RAW)', vscode.TreeItemCollapsibleState.Expanded);
        imp.iconPath = new vscode.ThemeIcon('graph');
        imp._group = 'importance';

        return [summary, imp];
      }
      if (element._group === 'cutsets') {
        return lastResult.cutSets.slice(0, 20).map((cs, i) => {
          const label = `#${i + 1} (${cs.events.map((e) => (e.complement ? '/' : '') + e.display).join(' * ')})`;
          const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.None);
          item.description = `p=${fmtProb(cs.probability)} (${cs.contributionPct != null ? cs.contributionPct.toFixed(1) + '%' : ''})`;
          item.iconPath = new vscode.ThemeIcon('list-ordered');
          return item;
        });
      }
      if (element._group === 'importance') {
        return lastResult.importance.slice(0, 12).map((row) => {
          const item = new vscode.TreeItem(row.display, vscode.TreeItemCollapsibleState.None);
          item.description = `FV=${fmtProb(row.fv)} RAW=${fmtProb(row.raw)}`;
          item.tooltip = `Basic Event: ${row.display}\nProb: ${fmtProb(row.probability)}\nFV: ${fmtProb(row.fv)}\nRAW/RIR: ${fmtProb(row.raw)}\nRRW/RRR: ${fmtProb(row.rrw)}\nBirnbaum: ${fmtProb(row.birnbaum)}`;
          item.iconPath = new vscode.ThemeIcon('flame');
          return item;
        });
      }
      return [];
    },
  };
}

module.exports = {
  discoverWorkspaceProjects,
  resolveContextForFile,
  createSystemsTreeProvider,
  createCutSetsTreeProvider,
  fmtProb,
};
