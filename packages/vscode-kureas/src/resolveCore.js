'use strict';
const fs = require('node:fs');
const path = require('node:path');

/**
 * Resolve @kureas/core and @kureas/mcp cleanly in both:
 *  - Standalone packaged .vsix installs (bundled inside extension/bundled/)
 *  - Monorepo F5 Extension Development Host (sibling packages/)
 */
function resolveCore() {
  const bundled = path.resolve(__dirname, '..', 'bundled', 'kureas-core', 'src', 'index.js');
  if (fs.existsSync(bundled)) return require(bundled);
  return require('../../kureas-core/src/index.js');
}

function resolveMcpServerPath(extensionPath) {
  const bundled = path.resolve(extensionPath, 'bundled', 'kureas-mcp', 'src', 'server.mjs');
  if (fs.existsSync(bundled)) return bundled;
  return path.resolve(extensionPath, '..', 'kureas-mcp', 'src', 'server.mjs');
}

module.exports = { resolveCore, resolveMcpServerPath };
