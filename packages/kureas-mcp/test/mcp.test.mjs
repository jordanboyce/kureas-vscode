import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const core = require('../../kureas-core/src/index.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.resolve(__dirname, '..', 'src', 'server.mjs');
const fixturesDir = path.resolve(__dirname, '..', '..', '..', 'fixtures');
const THREE_MOD = path.join(fixturesDir, 'Three-module-site.KNOW_PROJECT');
const JADES_DEMO = path.join(fixturesDir, 'JADES-DEMO.zip');

function createMcpClient(extraArgs = []) {
  const child = spawn(process.execPath, [serverPath, ...extraArgs], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let buf = '';
  const pending = new Map();
  let nextId = 1;

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id != null && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    }
  });

  return {
    request(method, params = {}) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      });
    },
    close() {
      child.kill();
    },
  };
}

test('MCP server exposes 12 tools, 4 resources, 4 prompts, and runs solve/what-if/reldb/write-preview over stdio JSON-RPC', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kureas-mcp-ws-'));
  core.unpackKnowProject(THREE_MOD, tmpDir);
  const client = createMcpClient(['--workspace', tmpDir]);
  try {
    const init = await client.request('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'mcp-test', version: '1.0.0' },
    });
    assert.equal(init.serverInfo.name, 'kureas-mcp');

    const toolsRes = await client.request('tools/list');
    assert.equal(toolsRes.tools.length, 14);
    assert.ok(toolsRes.tools.some((t) => t.name === 'kureas_search_reldb'));
    assert.ok(toolsRes.tools.some((t) => t.name === 'kureas_update_htsw'));
    assert.ok(toolsRes.tools.some((t) => t.name === 'kureas_upsert_ssc'));
    assert.ok(toolsRes.tools.some((t) => t.name === 'kureas_set_failure_mode'));
    assert.ok(toolsRes.tools.some((t) => t.name === 'jades_solve_fault_tree'));
    assert.ok(toolsRes.tools.some((t) => t.name === 'jades_solve_end_state'));

    // Resources & Prompts
    const resList = await client.request('resources/list');
    assert.equal(resList.resources.length, 4);
    const htswDoc = await client.request('resources/read', { uri: 'kureas://docs/htsw-reference' });
    assert.ok(htswDoc.contents[0].text.includes('SYSTEM WORKS ='));

    const promptList = await client.request('prompts/list');
    assert.equal(promptList.prompts.length, 4);
    const promptGet = await client.request('prompts/get', {
      name: 'audit-single-points-of-failure',
      arguments: { system: 'ECWS_M3' },
    });
    assert.ok(promptGet.messages[0].content.text.includes('ECWS_M3'));

    // Search .relDB over MCP
    const relCall = await client.request('tools/call', {
      name: 'kureas_search_reldb',
      arguments: { query: 'motor-driven pump', limit: 5 },
    });
    assert.equal(relCall.isError, false);
    const relData = JSON.parse(relCall.content[0].text);
    assert.ok(relData.matches.length >= 1);

    // Solve ECWS_M3 deterministically
    const solveCall = await client.request('tools/call', {
      name: 'kureas_solve_system',
      arguments: { system: 'ECWS_M3', maxCutSets: 10 },
    });
    assert.equal(solveCall.isError, false);
    const solved = JSON.parse(solveCall.content[0].text);
    assert.equal(solved.totalCutSets, 54);
    assert.ok(solved.ccfGroups.length >= 4);

    // Dry-run & apply SSC upsert over MCP
    const dryUpsert = await client.request('tools/call', {
      name: 'kureas_upsert_ssc',
      arguments: {
        system: 'ECWS_M3',
        name: 'AUX-VALVE_M3',
        description: 'Auxiliary check valve',
        sscType: 'Valve (VALVE)',
        componentType: 'Check Valve (CKV)',
        failureModes: [{ mode: 'FTO', probability: 1e-4, units: 'd', sourceId: 'NRC-INL-2020' }],
        dryRun: true,
      },
    });
    assert.equal(dryUpsert.isError, false);
    const dryJson = JSON.parse(dryUpsert.content[0].text);
    assert.equal(dryJson.applied, false);
    assert.equal(dryJson.action, 'created');

    const applyUpsert = await client.request('tools/call', {
      name: 'kureas_upsert_ssc',
      arguments: {
        system: 'ECWS_M3',
        name: 'AUX-VALVE_M3',
        description: 'Auxiliary check valve',
        sscType: 'Valve (VALVE)',
        componentType: 'Check Valve (CKV)',
        failureModes: [{ mode: 'FTO', probability: 1e-4, units: 'd', sourceId: 'NRC-INL-2020' }],
        dryRun: false,
        actorName: 'MCP Integration Test',
      },
    });
    assert.equal(applyUpsert.isError, false);
    const appJson = JSON.parse(applyUpsert.content[0].text);
    assert.equal(appJson.applied, true);
    assert.ok(appJson.writtenFiles.includes('activity.json'));

    // Solve JADES fault tree & end state over MCP
    const jadesFt = await client.request('tools/call', {
      name: 'jades_solve_fault_tree',
      arguments: { projectPath: JADES_DEMO, faultTree: 'AFW' },
    });
    assert.equal(jadesFt.isError, false);
    const jFtData = JSON.parse(jadesFt.content[0].text);
    assert.equal(jFtData.totalCutSets, 5);

    const jadesEs = await client.request('tools/call', {
      name: 'jades_solve_end_state',
      arguments: { projectPath: JADES_DEMO, endState: 'CD' },
    });
    assert.equal(jadesEs.isError, false);
    const jEsData = JSON.parse(jadesEs.content[0].text);
    assert.equal(jEsData.endState, 'CD');
    assert.equal(jEsData.sequenceCount, 3);
  } finally {
    client.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('MCP --readonly flag allows dryRun previews but blocks disk writes', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kureas-mcp-ro-'));
  core.unpackKnowProject(THREE_MOD, tmpDir);
  const client = createMcpClient(['--workspace', tmpDir, '--readonly']);
  try {
    await client.request('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'ro-test', version: '1.0.0' } });

    const dry = await client.request('tools/call', {
      name: 'kureas_set_failure_mode',
      arguments: { system: 'ECWS_M3', sscName: 'EDG-A_M3', mode: 'FTR', lambda: 0.002, dryRun: true },
    });
    assert.equal(dry.isError, false);

    const blocked = await client.request('tools/call', {
      name: 'kureas_set_failure_mode',
      arguments: { system: 'ECWS_M3', sscName: 'EDG-A_M3', mode: 'FTR', lambda: 0.002, dryRun: false },
    });
    assert.equal(blocked.isError, true);
    assert.ok(blocked.content[0].text.includes('--readonly'));
  } finally {
    client.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
