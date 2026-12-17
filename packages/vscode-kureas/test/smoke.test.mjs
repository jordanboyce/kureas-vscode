import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const core = require('../../kureas-core/src/index.js');
const { discoverWorkspaceProjects, resolveContextForFile } = require('../src/workspaceProvider.js');
const { buildWebviewHtml } = require('../src/faultTreePanel.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extRoot = path.resolve(__dirname, '..');
const sampleWs = path.resolve(extRoot, '..', '..', 'sample-workspace');

test('extension manifest, icon, grammars, and offline KUREAS-FTDRAW asset are valid', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(extRoot, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'kureas-pra');
  assert.ok(pkg.contributes.languages.length === 3);
  assert.ok(pkg.contributes.mcpServerDefinitionProviders.length === 1);
  assert.ok(pkg.contributes.chatParticipants.length === 1);

  for (const g of pkg.contributes.grammars) {
    const gPath = path.join(extRoot, g.path);
    const parsed = JSON.parse(fs.readFileSync(gPath, 'utf8'));
    assert.equal(parsed.scopeName, g.scopeName);
  }

  assert.ok(fs.existsSync(path.join(extRoot, 'media', 'kureas-icon.svg')));
  const cafta = fs.readFileSync(path.join(extRoot, 'media', 'cafta-ft.js'), 'utf8');
  assert.ok(cafta.includes('KUREAS_CAFTA'));
});

test('workspace discovery finds both KUREAS unpacked project and JADES-DEMO.zip', () => {
  assert.ok(fs.existsSync(sampleWs), 'sample-workspace must be generated via npm run unpack-demo');
  const projects = discoverWorkspaceProjects([{ uri: { fsPath: sampleWs } }]);
  assert.ok(projects.some((p) => p.kind === 'KNOW_PROJECT_DIR' && p.systems.length === 3));
  assert.ok(projects.some((p) => p.kind === 'JADES_ZIP' && p.name === 'JADES-DEMO'));

  const htswPath = path.join(sampleWs, 'scripts', 'systems', 'ECWS_M1.htsw');
  assert.ok(fs.existsSync(htswPath));
  const ctx = resolveContextForFile(htswPath, projects);
  assert.ok(ctx.project);
  assert.equal(ctx.system.acronym, 'ECWS_M1');
});

test('fault tree Webview HTML renders offline SVG viewer for both KUREAS-SYS and JADES fault trees', () => {
  const proj = core.loadKureas(sampleWs);
  const solved = core.solveSystem(proj, 'ECWS_M3', { includeCompiled: true });
  assert.ok(solved.ccfGroups.length >= 4, 'ECWS_M3 should expose CCF groups');
  for (const cs of solved.cutSets) {
    for (const ev of cs.events) {
      assert.ok(!ev.display.includes('\x1e'), `Found raw \\x1e in ${ev.display}`);
    }
  }
  const html = buildWebviewHtml({
    caftaScriptUri: 'vscode-webview://local/media/cafta-ft.js',
    cspSource: 'vscode-webview://local',
    payload: {
      solve: { ...solved, _compiled: undefined },
      compiledTree: solved._compiled.tree,
      compiledBed: solved._compiled.bed,
      sscs: proj.systems[2].sscsInSystem.map((s) => ({ name: s.name, componentType: s.componentType })),
    },
  });
  assert.ok(html.includes('Content-Security-Policy'));
  assert.ok(html.includes('cafta-ft.js'));
  assert.ok(html.includes('ECWS_M3'));
  assert.ok(html.includes('CCF:MDP:FTS'));
  assert.ok(html.includes('KUREAS-QUANT v1.3.0'));
  assert.ok(!html.includes('Fault Tree (CAFTA View)'));
  assert.ok(!html.includes('https://unpkg.com'));
  assert.ok(!html.includes('https://cdn.tailwindcss.com'));

  // Also verify JADES fault tree renders cleanly in the exact same Webview
  const jades = core.loadKureas(path.join(sampleWs, 'JADES-DEMO.zip'));
  const jSolved = core.solveJadesFaultTree(jades, 'AFW', { includeCompiled: true });
  const jHtml = buildWebviewHtml({
    caftaScriptUri: 'vscode-webview://local/media/cafta-ft.js',
    cspSource: 'vscode-webview://local',
    payload: {
      solve: { ...jSolved, _compiled: undefined },
      compiledTree: jSolved._compiled.tree,
      compiledBed: jSolved._compiled.bed,
      sscs: [],
    },
  });
  assert.ok(jHtml.includes('AFW'));
  assert.ok(jHtml.includes('CST-EMPTY'));
});
