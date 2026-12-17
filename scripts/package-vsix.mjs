#!/usr/bin/env node
/**
 * Builds a 100% offline, zero-dependency, spec-compliant VS Code extension archive (.vsix)
 * at dist/kureas-pra-<version>.vsix with @kureas/core (including verbatim KUREAS + JADES engines)
 * and @kureas/mcp bundled inside extension/bundled/.
 *
 * Install anywhere with:
 *   code --install-extension dist/kureas-pra-0.1.0.vsix
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { writeZipFile } = require('../packages/kureas-core/src/zip.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const extRoot = path.join(repoRoot, 'packages', 'vscode-kureas');
const pkg = JSON.parse(fs.readFileSync(path.join(extRoot, 'package.json'), 'utf8'));

const entries = new Map();

function addFile(zipRelPath, absFilePath) {
  entries.set(zipRelPath.replace(/\\/g, '/'), fs.readFileSync(absFilePath));
}

function addDir(zipPrefix, absDir, excludeFn = () => false) {
  if (!fs.existsSync(absDir)) return;
  const walk = (dir, relBase) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
      if (excludeFn(rel, ent)) continue;
      if (ent.isDirectory()) walk(full, rel);
      else if (ent.isFile()) addFile(`${zipPrefix}/${rel}`, full);
    }
  };
  walk(absDir, '');
}

// 1. OPC [Content_Types].xml
const contentTypesXml = `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension=".json" ContentType="application/json"/>
  <Default Extension=".js" ContentType="application/javascript"/>
  <Default Extension=".mjs" ContentType="application/javascript"/>
  <Default Extension=".svg" ContentType="image/svg+xml"/>
  <Default Extension=".md" ContentType="text/markdown"/>
  <Default Extension=".txt" ContentType="text/plain"/>
  <Default Extension=".reldb" ContentType="text/plain"/>
  <Default Extension=".vsixmanifest" ContentType="text/xml"/>
</Types>
`;
entries.set('[Content_Types].xml', Buffer.from(contentTypesXml, 'utf8'));

// 2. extension.vsixmanifest
const xmlEsc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const vsixManifest = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${xmlEsc(pkg.name)}" Version="${xmlEsc(pkg.version)}" Publisher="${xmlEsc(pkg.publisher)}" />
    <DisplayName>${xmlEsc(pkg.displayName)}</DisplayName>
    <Description xml:space="preserve">${xmlEsc(pkg.description)}</Description>
    <Tags>${xmlEsc((pkg.keywords || []).join(','))}</Tags>
    <Categories>${xmlEsc((pkg.categories || []).join(','))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${xmlEsc(pkg.engines.vscode)}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
    </Properties>
    <License>extension/LICENSE</License>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code"/>
  </Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE" Addressable="true" />
  </Assets>
</PackageManifest>
`;
entries.set('extension.vsixmanifest', Buffer.from(vsixManifest, 'utf8'));

// 3. Extension files
addFile('extension/package.json', path.join(extRoot, 'package.json'));
addFile('extension/language-configuration.json', path.join(extRoot, 'language-configuration.json'));
addFile('extension/README.md', path.join(repoRoot, 'README.md'));
if (fs.existsSync(path.join(repoRoot, 'LICENSE'))) addFile('extension/LICENSE', path.join(repoRoot, 'LICENSE'));
if (fs.existsSync(path.join(repoRoot, 'THIRD-PARTY-NOTICES.md'))) addFile('extension/THIRD-PARTY-NOTICES.md', path.join(repoRoot, 'THIRD-PARTY-NOTICES.md'));
addDir('extension/src', path.join(extRoot, 'src'));
addDir('extension/syntaxes', path.join(extRoot, 'syntaxes'));
addDir('extension/media', path.join(extRoot, 'media'));

// 4. Bundle @kureas/core (with verbatim KUREAS & JADES engines + .relDB) and @kureas/mcp
const coreRoot = path.join(repoRoot, 'packages', 'kureas-core');
addFile('extension/bundled/kureas-core/package.json', path.join(coreRoot, 'package.json'));
addDir('extension/bundled/kureas-core/src', path.join(coreRoot, 'src'));
addDir('extension/bundled/kureas-core/vendor', path.join(coreRoot, 'vendor'));
addDir('extension/bundled/kureas-core/jades', path.join(coreRoot, 'jades'));

const mcpRoot = path.join(repoRoot, 'packages', 'kureas-mcp');
addFile('extension/bundled/kureas-mcp/package.json', path.join(mcpRoot, 'package.json'));
addDir('extension/bundled/kureas-mcp/src', path.join(mcpRoot, 'src'));

const distDir = path.join(repoRoot, 'dist');
fs.mkdirSync(distDir, { recursive: true });
const outVsix = path.join(distDir, `${pkg.name}-${pkg.version}.vsix`);
writeZipFile(outVsix, entries);

const kb = (fs.statSync(outVsix).size / 1024).toFixed(1);
console.log(`Packaged offline VSIX: ${path.relative(repoRoot, outVsix)} (${kb} KB, ${entries.size} files)`);
console.log(`Install with: code --install-extension "${outVsix}"`);
