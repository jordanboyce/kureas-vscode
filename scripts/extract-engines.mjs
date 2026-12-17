#!/usr/bin/env node
/**
 * Reproducible engine extractor for KUREAS release HTML bundles.
 * Extracts the MIT-licensed, pure-JS engines verbatim from ../KUREAS/
 * and records SHA-256 provenance in packages/kureas-core/vendor/manifest.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const kureasRoot = path.resolve(repoRoot, '..', 'KUREAS');
const vendorDir = path.join(repoRoot, 'packages', 'kureas-core', 'vendor');
const webviewDir = path.join(repoRoot, 'packages', 'vscode-kureas', 'media');

const EXTRACTIONS = [
  {
    name: 'kureas-quant.js',
    source: 'SYS/KUREAS-SYS.html',
    scriptId: 'kureas-quant',
    desc: 'Cut set, logic BDD, MCUB/hybrid quantification, importance measures, Monte Carlo uncertainty engine',
  },
  {
    name: 'kureas-howitworks.js',
    source: 'SYS/KUREAS-SYS.html',
    scriptId: 'kureas-howitworks',
    desc: 'HtSW (How the System Works) and HtFW (How the Facility Works) DSL compiler + knowledge tags',
  },
  {
    name: 'kureas-saphire.js',
    source: 'SYS/KUREAS-SYS.html',
    scriptId: 'kureas-saphire',
    desc: 'SAPHIRE MAR-D (.FTL, .ETL, .BEI, .BED, .BEN, .GTD, .FTC, .SQC) parser and writer',
  },
  {
    name: 'kureas-wise.js',
    source: 'PROJECT/KUREAS-PROJECT.html',
    scriptId: 'kureas-wise',
    desc: 'KUREAS-WISE What-If Script Environment parser, evaluator, and reference spec',
  },
  {
    name: 'kureas-ftdraw.js',
    source: 'SYS/KUREAS-SYS.html',
    scriptId: 'kureas-ftdraw',
    desc: 'Fault tree layout and HTML5 Canvas2D rendering engine',
    copyToWebview: true,
  },
  {
    name: 'jades/rules.js',
    source: 'JADES/JADES.html',
    scriptId: 'jades-rules',
    desc: 'JADES SAPHIRE linkage, recovery/post-processing, and end-state partition rule compiler',
    outDir: 'packages/kureas-core',
  },
  {
    name: 'jades/engine.js',
    source: 'JADES/JADES.html',
    scriptId: 'jades-engine',
    desc: 'JADES SAPHIRE 8 compatible fault-tree, event-tree, sequence, end-state, and SDP solver engine',
    outDir: 'packages/kureas-core',
  },
  {
    name: 'jades/mard.js',
    source: 'JADES/JADES.html',
    scriptId: 'jades-mard',
    desc: 'JADES SAPHIRE MAR-D flat file archive reader and writer',
    outDir: 'packages/kureas-core',
  },
];

function extractScriptById(html, id) {
  const re = new RegExp(`<script[^>]+id=["']${id}["'][^>]*>([\\s\\S]*?)</script>`, 'i');
  const m = html.match(re);
  if (!m) {
    throw new Error(`Script id="${id}" not found`);
  }
  return m[1].replace(/^\r?\n/, '').trimEnd() + '\n';
}

function sha256(content) {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function detectVersion(code) {
  const m =
    code.match(/BEGIN\s+v([0-9]+\.[0-9]+\.[0-9]+)/) ||
    code.match(/const\s+VERSION\s*=\s*['"]([0-9]+\.[0-9]+\.[0-9]+)['"]/) ||
    code.match(/KUREAS-[A-Z]+\s+([0-9]+\.[0-9]+\.[0-9]+)/);
  return m ? m[1] : 'unknown';
}

fs.mkdirSync(vendorDir, { recursive: true });
fs.mkdirSync(webviewDir, { recursive: true });

const manifest = {
  extractedAt: new Date().toISOString(),
  upstreamRepo: 'https://github.com/curtlsmith/KUREAS.git',
  license: 'MIT (Copyright Curtis Lee Smith / Aalo Atomics, Inc.)',
  engines: {},
};

const htmlCache = new Map();

for (const spec of EXTRACTIONS) {
  const srcPath = path.join(kureasRoot, spec.source);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Upstream file not found: ${srcPath}`);
  }
  if (!htmlCache.has(srcPath)) {
    htmlCache.set(srcPath, fs.readFileSync(srcPath, 'utf8'));
  }
  const code = extractScriptById(htmlCache.get(srcPath), spec.scriptId);
  const outPath = spec.outDir
    ? path.join(repoRoot, spec.outDir, spec.name)
    : path.join(vendorDir, spec.name);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, code, 'utf8');

  if (spec.copyToWebview) {
    fs.writeFileSync(path.join(webviewDir, spec.name), code, 'utf8');
  }

  const hash = sha256(code);
  const version = detectVersion(code);
  manifest.engines[spec.name] = {
    source: spec.source,
    scriptId: spec.scriptId,
    version,
    bytes: Buffer.byteLength(code, 'utf8'),
    lines: code.split('\n').length,
    sha256: hash,
    description: spec.desc,
  };
  console.log(`Extracted ${spec.name.padEnd(22)} v${version.padEnd(8)} ${(code.length / 1024).toFixed(1).padStart(6)} KB  sha256:${hash.slice(0, 12)}`);
}

// Also copy the built-in NUREG/INL generic reliability database (.relDB) verbatim for offline lookups
const reldbSrc = path.join(kureasRoot, 'Data', 'Three_Generic_Data_Sources.relDB');
if (fs.existsSync(reldbSrc)) {
  const relText = fs.readFileSync(reldbSrc, 'utf8');
  const relOut = path.join(vendorDir, 'Three_Generic_Data_Sources.relDB');
  fs.writeFileSync(relOut, relText, 'utf8');
  const hash = sha256(relText);
  manifest.databases = {
    'Three_Generic_Data_Sources.relDB': {
      source: 'Data/Three_Generic_Data_Sources.relDB',
      bytes: Buffer.byteLength(relText, 'utf8'),
      lines: relText.split('\n').length,
      sha256: hash,
      description: 'EGG-SSRE-8875 Sodium Table 2, NUREG-CR-5500 Vol 3 GE RPS, and NRC-INL 2020 Parameter Estimates',
    },
  };
  console.log(`Copied    Three_Generic_Data_Sources.relDB       ${(relText.length / 1024).toFixed(1).padStart(6)} KB  sha256:${hash.slice(0, 12)}`);
}

// Also copy lightweight MIT sample fixtures into fixtures/ so CI and standalone clones run tests without ../KUREAS
const fixturesDir = path.join(repoRoot, 'fixtures');
fs.mkdirSync(fixturesDir, { recursive: true });
const FIXTURES = [
  ['PROJECT/Three-module site example.KNOW_PROJECT', 'Three-module-site.KNOW_PROJECT'],
  ['Models/SYS/Example-3-Complex-System-NPP-Cooling.KNOW_SYS', 'Example-3-NPP-Cooling.KNOW_SYS'],
  ['Models/FTL/SAPHIRE_NUREG_Example.KNOW_FTL', 'SAPHIRE_NUREG_Example.KNOW_FTL'],
  ['JADES/JADES-DEMO.zip', 'JADES-DEMO.zip'],
];
manifest.fixtures = {};
for (const [srcRel, dstName] of FIXTURES) {
  const s = path.join(kureasRoot, srcRel);
  if (!fs.existsSync(s)) continue;
  const buf = fs.readFileSync(s);
  fs.writeFileSync(path.join(fixturesDir, dstName), buf);
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  manifest.fixtures[dstName] = { source: srcRel, bytes: buf.length, sha256: hash };
  console.log(`Fixture   ${dstName.padEnd(36)} ${(buf.length / 1024).toFixed(1).padStart(6)} KB  sha256:${hash.slice(0, 12)}`);
}

fs.writeFileSync(path.join(vendorDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`Wrote provenance manifest to ${path.relative(repoRoot, path.join(vendorDir, 'manifest.json'))}`);
