'use strict';
/**
 * Loads the verbatim MIT-licensed KUREAS engines extracted from ../KUREAS/.
 * Keeps vendor files completely unmodified so their SHA-256 hashes match upstream.
 */
const fs = require('node:fs');
const path = require('node:path');

if (typeof globalThis.window === 'undefined') {
  globalThis.window = globalThis;
}

if (typeof globalThis.KUREAS_IMPMEASURES === 'undefined') {
  globalThis.KUREAS_IMPMEASURES = {
    VERSION: '0.1.9',
    PRESETS: [],
    MEASURES: [
      { key: 'fv', short: 'FV', name: 'Fussell-Vesely', fields: ['fv', 'pc'] },
      { key: 'raw', short: 'RAW', name: 'Risk Achievement Worth (RIR)', fields: ['raw', 'rir'] },
      { key: 'rrw', short: 'RRW', name: 'Risk Reduction Worth (RRR)', fields: ['rrw', 'rrr'] },
      { key: 'birnbaum', short: 'Birnbaum', name: 'Birnbaum', fields: ['birnbaum', 'bb'] },
      { key: 'swim', short: 'SWIM', name: 'SWIM', fields: ['swim'] },
    ],
  };
}

const vendorDir = path.join(__dirname, '..', 'vendor');
const KUREAS_QUANT = require(path.join(vendorDir, 'kureas-quant.js'));
globalThis.KUREAS_QUANT = KUREAS_QUANT;

const KUREAS_SAPHIRE = require(path.join(vendorDir, 'kureas-saphire.js'));
globalThis.KUREAS_SAPHIRE = KUREAS_SAPHIRE;

const KUREAS_HOWITWORKS = require(path.join(vendorDir, 'kureas-howitworks.js'));
globalThis.KUREAS_HOWITWORKS = KUREAS_HOWITWORKS;

const KUREAS_WISE = require(path.join(vendorDir, 'kureas-wise.js'));
globalThis.KUREAS_WISE = KUREAS_WISE;

const jadesDir = path.join(__dirname, '..', 'jades');
const JADES_RULES = fs.existsSync(path.join(jadesDir, 'rules.js')) ? require(path.join(jadesDir, 'rules.js')) : null;
const JADES_ENGINE = fs.existsSync(path.join(jadesDir, 'engine.js')) ? require(path.join(jadesDir, 'engine.js')) : null;
const JADES_MARD = fs.existsSync(path.join(jadesDir, 'mard.js')) ? require(path.join(jadesDir, 'mard.js')) : null;

const manifestPath = path.join(vendorDir, 'manifest.json');
const ENGINE_MANIFEST = fs.existsSync(manifestPath)
  ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  : { engines: {} };

module.exports = {
  KUREAS_QUANT,
  KUREAS_HOWITWORKS,
  KUREAS_SAPHIRE,
  KUREAS_WISE,
  JADES_RULES,
  JADES_ENGINE,
  JADES_MARD,
  ENGINE_MANIFEST,
};
