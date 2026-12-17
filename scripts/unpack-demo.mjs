#!/usr/bin/env node
/**
 * Generates sample-workspace/ from ../KUREAS/PROJECT/Three-module site example.KNOW_PROJECT
 * so anyone opening kureas-vscode in VS Code (or pressing F5) has an immediate Git-native
 * PRA workspace with .htsw scripts, a runnable .wise evaluation, and .vscode/mcp.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const core = require('../packages/kureas-core/src/index.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const sourceZip = path.join(repoRoot, 'fixtures', 'Three-module-site.KNOW_PROJECT');
const jadesZip = path.join(repoRoot, 'fixtures', 'JADES-DEMO.zip');
const targetDir = path.join(repoRoot, 'sample-workspace');

fs.mkdirSync(targetDir, { recursive: true });
const info = core.unpackKnowProject(sourceZip, targetDir);
if (fs.existsSync(jadesZip)) {
  fs.copyFileSync(jadesZip, path.join(targetDir, 'JADES-DEMO.zip'));
}

// Add a runnable WISE evaluation script
const evalDir = path.join(targetDir, 'evaluations');
fs.mkdirSync(evalDir, { recursive: true });
fs.writeFileSync(
  path.join(evalDir, 'ecws-what-if.wise'),
  `'''
Demo WISE evaluation against the unpacked Three-module site project.
Click "Run WISE Evaluation" above EVALUATION to run this headlessly in VS Code.
'''
EVALUATION "ECWS_M1 Baseline vs Maintenance & Pump Failure" SEED 42;

LET R0 = SOLVE SYSTEM ECWS_M1 WITH IMPORTANCE;

CASE "Motor-Driven Pump A Failed" {
  FAIL MDP-A_M1;
  LET R1 = SOLVE SYSTEM ECWS_M1;
}

CASE "Motor-Driven Pump B Failed" {
  FAIL MDP-B_M1;
  LET R2 = SOLVE SYSTEM ECWS_M1;
}

PRINT "Baseline ECWS_M1 Q =", R0.Q, "(cut sets:", R0.nCutSets, ")";
PRINT "MDP-A_M1 failed Q =", R1.Q, "Risk ratio =", R1.Q / R0.Q;
PRINT "MDP-B_M1 failed Q =", R2.Q, "Risk ratio =", R2.Q / R0.Q;
`,
  'utf8'
);

// Add ready-to-use VS Code MCP config (.vscode/mcp.json)
const vscodeDir = path.join(targetDir, '.vscode');
fs.mkdirSync(vscodeDir, { recursive: true });
const mcpServerRel = path.relative(targetDir, path.join(repoRoot, 'packages', 'kureas-mcp', 'src', 'server.mjs')).replace(/\\/g, '/');
fs.writeFileSync(
  path.join(vscodeDir, 'mcp.json'),
  JSON.stringify(
    {
      servers: {
        'kureas-pra': {
          type: 'stdio',
          command: 'node',
          args: ['${workspaceFolder}/' + mcpServerRel, '--workspace', '${workspaceFolder}'],
        },
      },
    },
    null,
    2
  ) + '\n',
  'utf8'
);

// Add AGENTS.md and .github/copilot-instructions.md so any AI coding agent (Claude Code, Copilot, Codex, Cursor, local LLMs)
// automatically follows KUREAS SQA rules and uses the deterministic MCP tools instead of guessing probabilities.
const agentInstructions = `# KUREAS PRA Workspace - AI Assistant Guidelines

This workspace is an unpacked KUREAS project (\`manifest.json\`, \`model/\`, \`scripts/systems/*.htsw\`, \`evaluations/*.wise\`).

## Deterministic Math & SQA Rules
1. **Never estimate failure probabilities, cut sets, or importance measures in your head.** Always call the \`kureas-pra\` MCP tools (\`kureas_solve_system\`, \`kureas_what_if\`, \`kureas_uncertainty\`, \`kureas_run_wise\`).
2. **Never invent generic failure rates.** Search the built-in NUREG/INL generic reliability database with \`kureas_search_reldb\` and cite the \`sourceId\`.
3. **Preview before editing:** Call write tools (\`kureas_update_htsw\`, \`kureas_upsert_ssc\`, \`kureas_set_failure_mode\`) with \`dryRun: true\` first so the engineer can review the exact before/after \`deltaQ\` and \`riskRatio\` before applying (\`dryRun: false\`).
4. **Respect QA locks:** Never attempt to bypass \`qa.locked\` on verified systems. Flag any \`@open\` knowledge tags found by \`kureas_check_script\`.
5. **Preserve interoperability:** Keep all edits structured through the MCP tools or \`.htsw\` files so the workspace can be repacked cleanly into a \`.KNOW_PROJECT\` archive for standalone KUREAS.
`;

fs.writeFileSync(path.join(targetDir, 'AGENTS.md'), agentInstructions, 'utf8');
const ghDir = path.join(targetDir, '.github');
fs.mkdirSync(ghDir, { recursive: true });
fs.writeFileSync(path.join(ghDir, 'copilot-instructions.md'), agentInstructions, 'utf8');

console.log(`Unpacked demo workspace: ${info.projectName}`);
console.log(`  Files written: ${info.writtenFiles}`);
console.log(`  HtSW scripts:  ${info.htswFiles.join(', ')}`);
console.log(`  WISE script:   evaluations/ecws-what-if.wise`);
console.log(`  MCP config:    .vscode/mcp.json`);
console.log(`  AI guidelines: AGENTS.md & .github/copilot-instructions.md`);
