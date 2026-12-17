#!/usr/bin/env node
/**
 * KUREAS Model Context Protocol (MCP) Server (stdio JSON-RPC 2.0).
 *
 * Gives any AI client (VS Code Copilot, Claude Code, Codex, Cursor, Cline, or local/air-gapped LLMs)
 * direct, deterministic read, analyze, and QA-guarded write access to KUREAS models and engines:
 *   - 12 Tools (8 read/analyze/solve + 1 generic .relDB lookup + 3 QA-guarded write tools with dryRun dQ preview)
 *   - 4 Resources (engine SHA-256 provenance, .relDB catalog, HtSW grammar reference, WISE script reference)
 *   - 4 Prompts (reusable PRA review & analysis workflows)
 *
 * CLI flags / env vars:
 *   --workspace <path>  or  KUREAS_WORKSPACE=<path>  Default project folder or file
 *   --readonly          or  KUREAS_READONLY=1        Block all disk writes (dryRun previews still allowed)
 */
import readline from 'node:readline';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const core = (() => {
  const bundled = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', 'kureas-core', 'src', 'index.js');
  return require(bundled);
})();

let defaultWorkspace = process.env.KUREAS_WORKSPACE || '';
let readOnly = process.env.KUREAS_READONLY === '1' || process.env.KUREAS_READONLY === 'true';

for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--workspace' && process.argv[i + 1]) {
    defaultWorkspace = process.argv[++i];
  } else if (process.argv[i] === '--readonly') {
    readOnly = true;
  }
}

function resolveProjectPath(args) {
  const p = (args && args.projectPath) || defaultWorkspace;
  if (!p) {
    throw new Error('Missing required "projectPath" (or start server with --workspace <path>).');
  }
  return path.resolve(p);
}

function assertWritable(dryRun) {
  if (!dryRun && readOnly) {
    throw new Error('Server is running in --readonly mode. Re-run with dryRun: true to preview changes without writing to disk.');
  }
}

const HTSW_REFERENCE = `# KUREAS HtSW ("How the System Works") Quick Reference

- Top-level success statement:
  SYSTEM WORKS = TK-1 AND ([TRAIN_A] OR [TRAIN_B]);
- Reusable module definitions:
  [TRAIN_A] = ALLWORK(MOV-S1_M1 MDP-A_M1 MOV-1_M1 BKR-A_M1 EDG-A_M1);
- Operators & gates:
  AND, OR, NOT, COMBINE(k, A, B, C), ALLWORK(A B C), ANYWORK(A B C), UNLESS, WHEN, RELIES ON, SUBSYS
- Comments & QA knowledge tags:
  # line comment
  ''' multi-line block comment '''
  @assumption { Pump run mission time is 24 hours }
  @source { NRC-INL 2020 Parameter Estimates }
  @open { Verify valve stroke time with plant ops }   # blocks QA verification lock
`;

const WISE_REFERENCE = `# KUREAS-WISE (What-If Script Environment) Quick Reference

EVALUATION "Study title" SEED 42;
LET R0 = SOLVE SYSTEM ECWS_M1 WITH IMPORTANCE;
CASE "Pump A out of service" {
  FAIL MDP-A_M1;
  LET R1 = SOLVE SYSTEM ECWS_M1;
}
PRINT "Baseline Q =", R0.Q, "Scenario Q =", R1.Q, "Ratio =", R1.Q / R0.Q;

# Common directives inside CASE { ... }:
#   FAIL <SSC>;
#   SCALE <SSC> BY <factor>;
#   SET <SSC> = <prob>;
#   SOLVE SYSTEM <acronym> [WITH IMPORTANCE] [WITH UNCERTAINTY <N>];
`;

const TOOLS = [
  {
    name: 'kureas_inspect_project',
    description: 'Inspect a KUREAS workspace directory, .KNOW_PROJECT zip, .KNOW_SYS, or .KNOW_FTL file. Returns project summary, systems list, SSC counts, hazard/Bayesian/sequence counts, cross-module links, QA lock status, and engine versions.',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Absolute path to unpacked workspace folder, .KNOW_PROJECT, .KNOW_SYS, or .KNOW_FTL (optional if server started with --workspace)' },
      },
    },
  },
  {
    name: 'kureas_get_system',
    description: 'Retrieve full details for one system: SSCs, failure modes, readable HtSW ("How the System Works") script, QA lock status, and QA knowledge tags (@assumption, @open, @source).',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Path to KUREAS workspace or model file' },
        system: { type: 'string', description: 'System acronym, name, or id (defaults to first system)' },
      },
    },
  },
  {
    name: 'kureas_solve_system',
    description: 'Deterministically compile and solve a system fault tree with KUREAS-HOWITWORKS + KUREAS-QUANT (logic BDD + MCUB). Returns top-event unavailability, minimal cut sets, CCF groups, and importance measures (FV, RAW/RIR, RRW/RRR, Birnbaum, SWIM).',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Path to KUREAS workspace or model file' },
        system: { type: 'string', description: 'System acronym, name, or id (defaults to first system)' },
        truncation: { type: 'number', description: 'Optional cut-set probability truncation threshold (e.g. 1e-10)' },
        maxCutSets: { type: 'integer', description: 'Max cut sets to return (default 50)', default: 50 },
      },
    },
  },
  {
    name: 'kureas_what_if',
    description: 'Run a non-mutating what-if sensitivity study against a system (fail SSCs to p=1, screen SSCs to p=0, scale failure rates/probs, or set direct probabilities) and compare scenario unavailability vs. baseline.',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Path to KUREAS workspace or model file' },
        system: { type: 'string', description: 'System acronym, name, or id' },
        failSscs: { type: 'array', items: { type: 'string' }, description: 'SSC or SSC:FailureMode names to set failed (p=1.0)' },
        screenSscs: { type: 'array', items: { type: 'string' }, description: 'SSC or SSC:FailureMode names to screen out (p=0.0)' },
        scaleEvents: { type: 'object', additionalProperties: { type: 'number' }, description: 'Map of SSC or SSC:FailureMode -> scale multiplier (e.g. {"PUMP-A": 0.5})' },
        setProbabilities: { type: 'object', additionalProperties: { type: 'number' }, description: 'Map of SSC or SSC:FailureMode -> direct probability in [0,1]' },
      },
    },
  },
  {
    name: 'kureas_uncertainty',
    description: 'Run seeded Monte Carlo uncertainty propagation via KUREAS-QUANT and return mean, sd, p05, p50, p95, and histogram bins.',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Path to KUREAS workspace or model file' },
        system: { type: 'string', description: 'System acronym, name, or id' },
        trials: { type: 'integer', description: 'Number of Monte Carlo samples (100..50000, default 2000)', default: 2000 },
        seed: { type: 'integer', description: 'Deterministic RNG seed (default 42)', default: 42 },
      },
    },
  },
  {
    name: 'kureas_run_wise',
    description: 'Execute a KUREAS-WISE (What-If Script Environment) evaluation script against a project and return the deterministic SQA Evaluation Record and Markdown report.',
    inputSchema: {
      type: 'object',
      required: ['script'],
      properties: {
        projectPath: { type: 'string', description: 'Path to KUREAS workspace or model file' },
        script: { type: 'string', description: 'KUREAS-WISE script source text' },
      },
    },
  },
  {
    name: 'kureas_check_script',
    description: 'Validate an HtSW ("How the System Works") script for syntax errors, unknown SSC references, undefined modules, and @open QA lock blockers.',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Path to KUREAS workspace or model file' },
        system: { type: 'string', description: 'System acronym, name, or id' },
        script: { type: 'string', description: 'Optional candidate HtSW script text to validate against this system SSC list' },
      },
    },
  },
  {
    name: 'kureas_saphire_export',
    description: 'Export a KUREAS system to SAPHIRE MAR-D (.FTL and .BEI) text using KUREAS-SAPHIRE.',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Path to KUREAS workspace or model file' },
        system: { type: 'string', description: 'System acronym, name, or id' },
      },
    },
  },
  {
    name: 'kureas_search_reldb',
    description: 'Search the built-in NUREG/INL generic reliability database (EGG-SSRE-8875, NUREG-CR-5500, NRC-INL 2020) for cited component failure rates, demand probabilities, and uncertainty distributions. Always call this instead of inventing failure rates.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keywords such as "motor-driven pump", "MOV FTO", "diesel generator", "circuit breaker"' },
        sourceId: { type: 'string', description: 'Optional source filter (e.g. "NRC-INL-2020", "EGG-SSRE-8875-Na", "NUREG-CR-5500")' },
        units: { type: 'string', description: 'Optional units filter ("d" for per-demand or "h" for per-hour)' },
        limit: { type: 'integer', description: 'Max matches to return (default 15)', default: 15 },
      },
    },
  },
  {
    name: 'kureas_update_htsw',
    description: 'Validate and update a system HtSW ("How the System Works") script. Defaults to dryRun=true to preview exact before/after KUREAS-QUANT unavailability (deltaQ, riskRatio) and diagnostics. Set dryRun=false to atomically update model JSON, .htsw file, index.json hashes, and activity.json (enforces qa.locked protection).',
    inputSchema: {
      type: 'object',
      required: ['script'],
      properties: {
        projectPath: { type: 'string', description: 'Path to unpacked KUREAS workspace directory or .KNOW_SYS file' },
        system: { type: 'string', description: 'System acronym, name, or id' },
        script: { type: 'string', description: 'Full new HtSW script text (must include SYSTEM WORKS = ...;)' },
        dryRun: { type: 'boolean', description: 'When true (default), validates and computes risk delta without modifying files on disk', default: true },
        actorName: { type: 'string', description: 'Optional author/agent name recorded in activity.json' },
      },
    },
  },
  {
    name: 'kureas_upsert_ssc',
    description: 'Create or update an SSC and its failure modes in an unpacked KUREAS project or .KNOW_SYS file. Defaults to dryRun=true to preview exact before/after KUREAS-QUANT risk delta. Enforces qa.locked protection and logs to activity.json when applied.',
    inputSchema: {
      type: 'object',
      required: ['name'],
      properties: {
        projectPath: { type: 'string', description: 'Path to unpacked KUREAS workspace directory or .KNOW_SYS file' },
        system: { type: 'string', description: 'System acronym, name, or id' },
        name: { type: 'string', description: 'SSC identifier (e.g. "PUMP-C_M1")' },
        description: { type: 'string', description: 'Human-readable SSC description' },
        sscType: { type: 'string', description: 'SSC type category (e.g. "Pump (PMP)", "Valve (VALVE)")' },
        componentType: { type: 'string', description: 'Specific component type (e.g. "Motor-Driven Pump (MDP)")' },
        failureModes: {
          type: 'array',
          description: 'Failure modes to add or update on this SSC',
          items: {
            type: 'object',
            required: ['mode'],
            properties: {
              mode: { type: 'string', description: 'Failure mode code/name (e.g. "FTS", "FTR", "FTO")' },
              description: { type: 'string' },
              probability: { type: 'number', description: 'Direct failure probability per demand (units="d")' },
              lambda: { type: 'number', description: 'Failure rate per hour (units="h")' },
              missionTime: { type: 'number', description: 'Mission time in hours (default 24)' },
              units: { type: 'string', description: '"d" (demand) or "h" (hourly rate)' },
              distributionType: { type: 'string', description: 'e.g. "lognormal", "beta", "gamma", "cni"' },
              shape: { type: 'number' },
              scale: { type: 'number' },
              sourceId: { type: 'string', description: 'Citation source ID from kureas_search_reldb' },
              screened: { type: 'boolean', description: 'Set true to screen this failure mode out (p=0)' },
            },
          },
        },
        dryRun: { type: 'boolean', description: 'When true (default), previews before/after risk delta without writing to disk', default: true },
        actorName: { type: 'string', description: 'Optional author/agent name recorded in activity.json' },
      },
    },
  },
  {
    name: 'kureas_set_failure_mode',
    description: 'Update failure probability, failure rate (lambda), mission time, distribution, or screened state on a specific failure mode of an existing SSC. Defaults to dryRun=true to preview exact KUREAS-QUANT risk delta before writing.',
    inputSchema: {
      type: 'object',
      required: ['sscName', 'mode'],
      properties: {
        projectPath: { type: 'string', description: 'Path to unpacked KUREAS workspace directory or .KNOW_SYS file' },
        system: { type: 'string', description: 'System acronym, name, or id' },
        sscName: { type: 'string', description: 'Existing SSC name (e.g. "EDG-A_M3")' },
        mode: { type: 'string', description: 'Failure mode name/code (e.g. "FTR", "FTS")' },
        probability: { type: 'number', description: 'Direct demand probability in [0,1]' },
        lambda: { type: 'number', description: 'Hourly failure rate (per hour)' },
        missionTime: { type: 'number', description: 'Mission time in hours' },
        units: { type: 'string', description: '"d" or "h"' },
        distributionType: { type: 'string' },
        shape: { type: 'number' },
        scale: { type: 'number' },
        sourceId: { type: 'string' },
        screened: { type: 'boolean' },
        dryRun: { type: 'boolean', description: 'When true (default), previews before/after risk delta without writing to disk', default: true },
        actorName: { type: 'string' },
      },
    },
  },
  {
    name: 'jades_solve_fault_tree',
    description: 'Solve a fault tree inside a JADES / SAPHIRE MAR-D project (.zip or unpacked MAR-D folder, such as JADES-DEMO.zip or G-PWR) using the verbatim JADES engine. Returns unavailability, minimal cut sets, and importance measures.',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Path to JADES .zip archive or unpacked MAR-D folder' },
        faultTree: { type: 'string', description: 'Fault tree name (e.g. "AFW", "ACC-FT"; defaults to first fault tree)' },
        truncation: { type: 'number', description: 'Optional cut-set probability truncation threshold (e.g. 1e-10)' },
        maxCutSets: { type: 'integer', description: 'Max cut sets to return (default 50)', default: 50 },
      },
    },
  },
  {
    name: 'jades_solve_end_state',
    description: 'Solve a full plant End State (e.g. CD for Core Damage, LERF) across all Event Tree sequences in a JADES / SAPHIRE MAR-D project using the verbatim JADES engine.',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Path to JADES .zip archive or unpacked MAR-D folder' },
        endState: { type: 'string', description: 'End state name (e.g. "CD"; defaults to first end state)' },
        truncation: { type: 'number', description: 'Cut-set truncation threshold (default 1e-10)', default: 1e-10 },
        maxCutSets: { type: 'integer', description: 'Max cut sets to return (default 50)', default: 50 },
      },
    },
  },
];

const RESOURCES = [
  {
    uri: 'kureas://engines/manifest',
    name: 'KUREAS Engine & Database Provenance Manifest',
    description: 'Versions and SHA-256 hashes of the verbatim KUREAS engines and .relDB generic database',
    mimeType: 'application/json',
  },
  {
    uri: 'kureas://reldb/sources',
    name: 'Generic Reliability Database Sources (.relDB)',
    description: 'Catalog of built-in NUREG and INL generic failure rate sources available via kureas_search_reldb',
    mimeType: 'application/json',
  },
  {
    uri: 'kureas://docs/htsw-reference',
    name: 'KUREAS HtSW ("How the System Works") Grammar Reference',
    description: 'Syntax guide for writing valid HtSW system logic scripts and QA knowledge tags',
    mimeType: 'text/markdown',
  },
  {
    uri: 'kureas://docs/wise-reference',
    name: 'KUREAS-WISE Evaluation Script Reference',
    description: 'Syntax guide for writing reproducible What-If Script Environment (.wise) evaluations',
    mimeType: 'text/markdown',
  },
];

const PROMPTS = [
  {
    name: 'audit-single-points-of-failure',
    description: 'Inspect a system for Order-1 cut sets (single points of failure) and dominant CCF contributors using deterministic KUREAS-QUANT solves.',
    arguments: [
      { name: 'system', description: 'System acronym or name (optional; defaults to first system)', required: false },
    ],
  },
  {
    name: 'review-ccf-coverage',
    description: 'Review all Common-Cause Failure (CCF) groups, check whether redundant trains share unmodeled CCF vulnerabilities, and quantify sensitivity.',
    arguments: [
      { name: 'system', description: 'System acronym or name', required: false },
    ],
  },
  {
    name: 'qa-readiness-check',
    description: 'Scan all systems in the workspace for @open QA blockers, syntax warnings, missing descriptions, and QA lock states.',
    arguments: [],
  },
  {
    name: 'build-wise-what-if',
    description: 'Draft and run a reproducible KUREAS-WISE evaluation script comparing baseline unavailability against component outages or design upgrades.',
    arguments: [
      { name: 'system', description: 'Target system acronym or name', required: true },
      { name: 'scenario', description: 'What-if scenario to evaluate (e.g. "EDG-A_M3 out for maintenance")', required: true },
    ],
  },
];

async function callTool(name, args = {}) {
  if (name === 'kureas_search_reldb') {
    return core.searchRelDb(args.query || '', {
      sourceId: args.sourceId,
      units: args.units,
      limit: args.limit,
    });
  }

  const projPath = resolveProjectPath(args);

  if (name === 'kureas_update_htsw') {
    const dryRun = args.dryRun !== false;
    assertWritable(dryRun);
    return core.updateSystemHtsw(projPath, args.system, args.script, {
      dryRun,
      actor: args.actorName ? { psn: 'MCP-AGENT', name: args.actorName, initials: 'AI' } : undefined,
    });
  }

  if (name === 'kureas_upsert_ssc') {
    const dryRun = args.dryRun !== false;
    assertWritable(dryRun);
    return core.upsertSystemSsc(
      projPath,
      args.system,
      {
        name: args.name,
        description: args.description,
        sscType: args.sscType,
        componentType: args.componentType,
        failureModes: args.failureModes,
      },
      {
        dryRun,
        actor: args.actorName ? { psn: 'MCP-AGENT', name: args.actorName, initials: 'AI' } : undefined,
      }
    );
  }

  if (name === 'kureas_set_failure_mode') {
    const dryRun = args.dryRun !== false;
    assertWritable(dryRun);
    return core.setFailureModeData(
      projPath,
      args.system,
      args.sscName,
      args.mode,
      {
        probability: args.probability,
        lambda: args.lambda,
        missionTime: args.missionTime,
        units: args.units,
        distributionType: args.distributionType,
        shape: args.shape,
        scale: args.scale,
        sourceId: args.sourceId,
        screened: args.screened,
      },
      {
        dryRun,
        actor: args.actorName ? { psn: 'MCP-AGENT', name: args.actorName, initials: 'AI' } : undefined,
      }
    );
  }

  const project = core.loadKureas(projPath);

  switch (name) {
    case 'kureas_inspect_project':
      return {
        ...core.summarizeProject(project),
        readOnly,
        engines: {
          quant: core.KUREAS_QUANT.version,
          howitworks: core.KUREAS_HOWITWORKS.version,
          saphire: core.KUREAS_SAPHIRE.version,
          wise: core.KUREAS_WISE.VERSION,
        },
      };

    case 'kureas_get_system': {
      const sys = core.findSystem(project, args.system);
      const htsw = core.tokensToHtswText(sys.systemLogic || []);
      const check = core.validateHtsw(htsw, sys.sscsInSystem || []);
      return {
        id: sys.id,
        name: sys.name,
        acronym: sys.acronym || '',
        description: sys.description || '',
        qa: sys.qa || null,
        qaLocked: core.isQaLocked(sys),
        htsw,
        knowledgeTags: check.knowledgeTags,
        sscs: (sys.sscsInSystem || []).map((s) => ({
          name: s.name,
          type: s.type || s.sscType || '',
          componentType: s.componentType || s.label || '',
          description: s.description || '',
          failureModes: (s.failureModes || []).map((fm) => ({
            mode: fm.mode || fm.name,
            probabilityType: fm.probabilityType,
            failureModel: fm.failureModel,
            lambda: fm.lambda,
            missionTime: fm.missionTime,
            data: fm.data,
          })),
        })),
      };
    }

    case 'kureas_solve_system':
      return core.solveSystem(project, args.system, {
        truncation: args.truncation,
        maxCutSets: args.maxCutSets || 50,
      });

    case 'kureas_what_if':
      return core.runWhatIf(project, args.system, {
        failSscs: args.failSscs,
        screenSscs: args.screenSscs,
        scaleEvents: args.scaleEvents,
        setProbabilities: args.setProbabilities,
      });

    case 'kureas_uncertainty':
      return core.runUncertainty(project, args.system, {
        trials: args.trials,
        seed: args.seed,
      });

    case 'kureas_run_wise':
      return await core.runWiseScript(project, args.script || '');

    case 'kureas_check_script':
      return core.checkSystemScript(project, args.system, args.script);

    case 'kureas_saphire_export':
      return core.exportSaphireMard(project, args.system);

    case 'jades_solve_fault_tree':
      return core.solveJadesFaultTree(project, args.faultTree, {
        truncation: args.truncation,
        maxCutSets: args.maxCutSets || 50,
      });

    case 'jades_solve_end_state':
      return core.solveJadesEndState(project, args.endState, {
        truncation: args.truncation,
        maxCutSets: args.maxCutSets || 50,
      });

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function getPromptMessages(name, args = {}) {
  const sysText = args.system ? `system "${args.system}"` : 'each system in the workspace';
  switch (name) {
    case 'audit-single-points-of-failure':
      return {
        description: 'Audit single points of failure and dominant CCF cut sets',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `Use kureas_inspect_project and kureas_solve_system on ${sysText}. Identify every Order-1 minimal cut set (including CCF events), rank the top Fussell-Vesely and RAW risk drivers, and suggest specific design or redundancy improvements backed by kureas_what_if runs. Never estimate probabilities mentally.`,
            },
          },
        ],
      };
    case 'review-ccf-coverage':
      return {
        description: 'Review Common-Cause Failure coverage and sensitivity',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `Call kureas_get_system and kureas_solve_system for ${sysText}. List every active CCF group, its beta/alpha multiplier, its contribution to total unavailability, and check whether any redundant trains lack CCF modeling.`,
            },
          },
        ],
      };
    case 'qa-readiness-check':
      return {
        description: 'Check workspace QA readiness',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: 'Inspect the KUREAS workspace with kureas_inspect_project, then run kureas_check_script on every system. Report QA lock states, any @open QA blockers, unknown SSC references, or missing failure mode citations.',
            },
          },
        ],
      };
    case 'build-wise-what-if':
      return {
        description: 'Draft and run a reproducible WISE evaluation script',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `Read the kureas://docs/wise-reference resource and kureas_get_system for "${args.system || 'ECWS_M1'}". Draft a KUREAS-WISE script to evaluate "${args.scenario || 'component outage sensitivity'}", execute it via kureas_run_wise, and report the Evaluation Record Run ID, Script Hash, and baseline vs. scenario unavailability.`,
            },
          },
        ],
      };
    default:
      throw new Error(`Unknown prompt: ${name}`);
  }
}

function writeMessage(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function handleRequest(req) {
  const { id, method, params } = req;
  if (id === undefined || id === null) return;

  try {
    if (method === 'initialize') {
      const protocolVersion = (params && params.protocolVersion) || '2024-11-05';
      writeMessage({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: {
            tools: { listChanged: false },
            resources: { listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: {
            name: 'kureas-mcp',
            version: '0.2.0',
          },
        },
      });
      return;
    }

    if (method === 'ping') {
      writeMessage({ jsonrpc: '2.0', id, result: {} });
      return;
    }

    if (method === 'tools/list') {
      writeMessage({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }

    if (method === 'tools/call') {
      const toolName = params && params.name;
      const toolArgs = (params && params.arguments) || {};
      try {
        const data = await callTool(toolName, toolArgs);
        writeMessage({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
            isError: false,
          },
        });
      } catch (err) {
        writeMessage({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: `Error: ${err.message}` }],
            isError: true,
          },
        });
      }
      return;
    }

    if (method === 'resources/list') {
      writeMessage({ jsonrpc: '2.0', id, result: { resources: RESOURCES } });
      return;
    }

    if (method === 'resources/read') {
      const uri = params && params.uri;
      if (uri === 'kureas://engines/manifest') {
        writeMessage({
          jsonrpc: '2.0',
          id,
          result: {
            contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(core.ENGINE_MANIFEST, null, 2) }],
          },
        });
        return;
      }
      if (uri === 'kureas://reldb/sources') {
        const db = core.loadDefaultRelDb();
        writeMessage({
          jsonrpc: '2.0',
          id,
          result: {
            contents: [{ uri, mimeType: 'application/json', text: JSON.stringify({ sources: db.sources, totalEntries: db.entries.length }, null, 2) }],
          },
        });
        return;
      }
      if (uri === 'kureas://docs/htsw-reference') {
        writeMessage({
          jsonrpc: '2.0',
          id,
          result: { contents: [{ uri, mimeType: 'text/markdown', text: HTSW_REFERENCE }] },
        });
        return;
      }
      if (uri === 'kureas://docs/wise-reference') {
        writeMessage({
          jsonrpc: '2.0',
          id,
          result: { contents: [{ uri, mimeType: 'text/markdown', text: WISE_REFERENCE }] },
        });
        return;
      }
      writeMessage({ jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown resource: ${uri}` } });
      return;
    }

    if (method === 'prompts/list') {
      writeMessage({ jsonrpc: '2.0', id, result: { prompts: PROMPTS } });
      return;
    }

    if (method === 'prompts/get') {
      const pName = params && params.name;
      const pArgs = (params && params.arguments) || {};
      const result = getPromptMessages(pName, pArgs);
      writeMessage({ jsonrpc: '2.0', id, result });
      return;
    }

    writeMessage({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  } catch (err) {
    writeMessage({ jsonrpc: '2.0', id, error: { code: -32603, message: err.message } });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    writeMessage({ jsonrpc: '2.0', id: null, error: { code: -32700, message: `Parse error: ${err.message}` } });
    return;
  }
  handleRequest(parsed);
});
