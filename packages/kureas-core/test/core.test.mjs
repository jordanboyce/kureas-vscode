import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import core from '../src/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.resolve(__dirname, '..', '..', '..', 'fixtures');

const EX3_SYS = path.join(fixturesDir, 'Example-3-NPP-Cooling.KNOW_SYS');
const THREE_MOD = path.join(fixturesDir, 'Three-module-site.KNOW_PROJECT');
const NUREG_FTL = path.join(fixturesDir, 'SAPHIRE_NUREG_Example.KNOW_FTL');
const JADES_DEMO = path.join(fixturesDir, 'JADES-DEMO.zip');

test('loads verbatim KUREAS engines with provenance manifest', () => {
  assert.equal(core.KUREAS_QUANT.version, '1.3.0');
  assert.equal(core.KUREAS_HOWITWORKS.version, '0.13.0');
  assert.equal(core.KUREAS_SAPHIRE.version, '0.7.2');
  assert.ok(core.ENGINE_MANIFEST.engines['kureas-quant.js'].sha256);
});

test('solves Example-3 .KNOW_SYS with exact BDD, MCUB, cut sets, and importance', () => {
  const proj = core.loadKureas(EX3_SYS);
  assert.equal(proj.kind, 'KNOW_SYS');
  assert.equal(proj.systems.length, 1);

  const res = core.solveSystem(proj);
  assert.equal(res.totalCutSets, 7);
  assert.ok(Math.abs(res.probability.exact - 0.01222968777) < 1e-8);
  assert.ok(Math.abs(res.probability.mcub - 0.01223160544) < 1e-8);
  assert.equal(res.probability.method, 'bdd');
  assert.ok(res.importance.length >= 6);
  // HX-PRIMARY and HX-SECONDARY single-point failures should top FV
  assert.ok(res.importance[0].fv > 0.35);
});

test('runs non-mutating What-If analysis (fail a pump) and compares against baseline', () => {
  const proj = core.loadKureas(EX3_SYS);
  const wi = core.runWhatIf(proj, undefined, { failSscs: ['PUMP-A'] });
  assert.ok(wi.overridesApplied.length >= 1);
  assert.ok(wi.scenario.probability.value > wi.baseline.probability.value);
  assert.ok(wi.ratio > 2.0, `Expected pump failure to more than double risk, got ratio=${wi.ratio}`);
  // Original project must be untouched
  const after = core.solveSystem(proj);
  assert.equal(after.probability.value, wi.baseline.probability.value);
});

test('loads packed .KNOW_PROJECT ZIP, unpacks to Git-friendly workspace, and repacks', () => {
  const packed = core.loadKureas(THREE_MOD);
  assert.equal(packed.kind, 'KNOW_PROJECT_ZIP');
  const summary = core.summarizeProject(packed);
  assert.equal(summary.counts.systems, 3);
  assert.ok(summary.counts.hazards > 0);
  assert.ok(summary.counts.bayesComponents > 0);
  assert.ok(summary.counts.distributionLinks > 0);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kureas-unpack-'));
  try {
    const unpacked = core.unpackKnowProject(THREE_MOD, tmpDir);
    assert.ok(unpacked.writtenFiles > 100);
    assert.equal(unpacked.htswFiles.length, 3);
    assert.ok(fs.existsSync(path.join(tmpDir, 'manifest.json')));
    assert.ok(fs.existsSync(path.join(tmpDir, unpacked.htswFiles[0])));

    const fromDir = core.loadKureas(tmpDir);
    assert.equal(fromDir.kind, 'KNOW_PROJECT_DIR');
    const s1 = core.solveSystem(packed, 'ECWS_M1');
    const s2 = core.solveSystem(fromDir, 'ECWS_M1');
    assert.equal(s1.probability.value, s2.probability.value);
    assert.equal(s1.totalCutSets, s2.totalCutSets);

    // Repack back into .KNOW_PROJECT and verify round-trip
    const repackedZip = path.join(tmpDir, 'repacked.KNOW_PROJECT');
    const packInfo = core.packKnowProject(tmpDir, repackedZip);
    assert.ok(packInfo.entryCount > 100);
    const reloaded = core.loadKureas(repackedZip);
    const s3 = core.solveSystem(reloaded, 'ECWS_M1');
    assert.equal(s3.probability.value, s1.probability.value);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('runs Monte Carlo uncertainty analysis on Three-module site ECWS_M1', () => {
  const proj = core.loadKureas(THREE_MOD);
  const u = core.runUncertainty(proj, 'ECWS_M1', { trials: 1000, seed: 7 });
  assert.equal(u.trials, 1000);
  assert.ok(u.mean > 0);
  assert.ok(u.p95 >= u.p50 && u.p50 >= u.p05);
  assert.ok(u.histogram.length >= 1);
});

test('executes a real KUREAS-WISE evaluation script headlessly against Three-module site', async () => {
  const proj = core.loadKureas(THREE_MOD);
  const wiseScript = `
EVALUATION "ECWS_M1 Baseline vs Pump A Failed" SEED 1;
LET R0 = SOLVE SYSTEM ECWS_M1 WITH IMPORTANCE;
CASE "MDP-A_M1 Failed" {
  FAIL MDP-A_M1;
  LET R1 = SOLVE SYSTEM ECWS_M1;
}
PRINT "Baseline Q =", R0.Q, "Failed Q =", R1.Q, "Ratio =", R1.Q / R0.Q;
`;
  const res = await core.runWiseScript(proj, wiseScript);
  assert.equal(res.error, null, `WISE error: ${JSON.stringify(res.error)}`);
  assert.ok(res.record.id || res.record.runId);
  assert.ok(res.markdown.includes('ECWS_M1 Baseline vs Pump A Failed'));
  assert.ok(res.markdown.includes('Baseline Q ='));
});

test('validates HtSW scripts for syntax errors, unknown SSCs, and @open QA tags', () => {
  const proj = core.loadKureas(EX3_SYS);
  const ok = core.checkSystemScript(proj);
  assert.equal(ok.valid, true);

  const badScript = `
@open { Confirm isolation valve failure rate from plant records }
SYSTEM WORKS = (PUMP-A AND GHOST-VALVE;
`;
  const bad = core.checkSystemScript(proj, undefined, badScript);
  assert.equal(bad.valid, false);
  const codes = bad.diagnostics.map((d) => d.code);
  assert.ok(codes.includes('htsw-unclosed-paren'));
  assert.ok(codes.includes('htsw-unknown-ssc'));
  assert.ok(codes.includes('kureas-qa-open'));
});

test('exports SAPHIRE MAR-D (.FTL and .BEI) and loads .KNOW_FTL & JADES-DEMO.zip', () => {
  const proj = core.loadKureas(EX3_SYS);
  const mard = core.exportSaphireMard(proj);
  const fileNames = Object.keys(mard.files);
  assert.ok(fileNames.some((f) => f.endsWith('.FTL')));
  assert.ok(fileNames.some((f) => f.endsWith('.BEI')));

  const ftl = core.loadKureas(NUREG_FTL);
  assert.equal(ftl.kind, 'KNOW_FTL');
  assert.equal(ftl.ftl.faultTrees.length, 4);

  // JADES / SAPHIRE MAR-D support
  const jades = core.loadKureas(JADES_DEMO);
  assert.equal(jades.kind, 'JADES_ZIP');
  const sum = core.summarizeProject(jades);
  assert.equal(sum.counts.faultTrees, 4);
  assert.equal(sum.counts.eventTrees, 2);
  assert.equal(sum.counts.endStates, 2);

  const afw = core.solveJadesFaultTree(jades, 'AFW', { includeCompiled: true });
  assert.equal(afw.totalCutSets, 5);
  assert.ok(Math.abs(afw.probability.value - 1.077389e-4) < 1e-8);
  assert.ok(afw._compiled && afw._compiled.tree.label === 'AFW');
  assert.ok(afw.importance.length >= 3);

  const cd = core.solveJadesEndState(jades, 'CD', { truncation: 1e-10 });
  assert.equal(cd.endState, 'CD');
  assert.ok(cd.quant.value > 0);
  assert.equal(cd.sequenceCount, 3);
  assert.ok(cd.totalCutSets >= 30);
});

test('searches built-in NUREG/INL generic .relDB database offline', () => {
  const res = core.searchRelDb('motor-driven pump', { limit: 10 });
  assert.ok(res.sources.length >= 3);
  assert.ok(res.totalMatches >= 2);
  assert.ok(res.matches.some((m) => m.mean > 0 && m.sourceId));

  const mov = core.searchRelDb('MOV FTO', { sourceId: 'EGG-SSRE-8875' });
  assert.ok(mov.matches.length >= 1);
  assert.equal(mov.matches[0].units, 'd');
});

test('QA-guarded write tools preview deltaQ (dryRun), persist edits + audit trail, and block QA-locked systems', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kureas-edit-'));
  try {
    core.unpackKnowProject(THREE_MOD, tmpDir);

    // 1. Dry-run failure mode change on EDG-A_M3:FTR (double rate -> risk goes up, disk untouched)
    const dry = core.setFailureModeData(tmpDir, 'ECWS_M3', 'EDG-A_M3', 'FTR', { lambda: 0.002, missionTime: 24 }, { dryRun: true });
    assert.equal(dry.dryRun, true);
    assert.equal(dry.applied, false);
    assert.ok(dry.impact.after.probability > dry.impact.before.probability);
    assert.equal(dry.writtenFiles.length, 0);

    // 2. Apply failure mode edit + check index.json rev increment & activity.json audit entry
    const idxBefore = JSON.parse(fs.readFileSync(path.join(tmpDir, 'model', 'SYS', 'index.json'), 'utf8'));
    const sysId = dry.system.id;
    const revBefore = idxBefore.systems[sysId].rev;

    const applied = core.setFailureModeData(tmpDir, 'ECWS_M3', 'EDG-A_M3', 'FTR', { lambda: 0.002, missionTime: 24 }, { dryRun: false, actor: { psn: 'TEST', name: 'Test Agent', initials: 'TA' } });
    assert.equal(applied.applied, true);
    assert.ok(applied.writtenFiles.includes('activity.json'));
    const idxAfter = JSON.parse(fs.readFileSync(path.join(tmpDir, 'model', 'SYS', 'index.json'), 'utf8'));
    assert.equal(idxAfter.systems[sysId].rev, revBefore + 1);
    const act = JSON.parse(fs.readFileSync(path.join(tmpDir, 'activity.json'), 'utf8'));
    assert.ok(act.events[0].text.includes('EDG-A_M3'));

    // 3. Apply HtSW edit (change ECWS_M1 from TRAIN_A AND TRAIN_B -> TRAIN_A OR TRAIN_B, lowering unavailability)
    const htswEdit = core.updateSystemHtsw(
      tmpDir,
      'ECWS_M1',
      `[TRAIN_A] = ALLWORK(MOV-S1_M1 MDP-A_M1 MOV-1_M1 BKR-A_M1 EDG-A_M1);
[TRAIN_B] = ALLWORK(MOV-S2_M1 MDP-B_M1 MOV-2_M1 BKR-B_M1 EDG-B_M1);
SYSTEM WORKS = TK-1 AND ([TRAIN_A] OR [TRAIN_B]);`,
      { dryRun: false }
    );
    assert.equal(htswEdit.applied, true);
    assert.ok(htswEdit.impact.after.probability < htswEdit.impact.before.probability);

    // 4. QA lock guard: lock ECWS_M3 and verify edits are rejected
    const sysDir = path.join(tmpDir, 'model', 'SYS', 'systems');
    const m3File = fs.readdirSync(sysDir).map((f) => path.join(sysDir, f)).find((p) => JSON.parse(fs.readFileSync(p, 'utf8')).id === sysId);
    const m3Data = JSON.parse(fs.readFileSync(m3File, 'utf8'));
    m3Data.qa = Object.assign({}, m3Data.qa || {}, { state: 'locked', locked: { by: 'Lead QA', at: new Date().toISOString() } });
    fs.writeFileSync(m3File, JSON.stringify(m3Data, null, 2), 'utf8');

    assert.throws(
      () => core.setFailureModeData(tmpDir, 'ECWS_M3', 'EDG-A_M3', 'FTR', { lambda: 0.001 }, { dryRun: false }),
      /QA-locked/i
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
