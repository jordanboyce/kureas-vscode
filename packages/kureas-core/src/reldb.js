'use strict';
/**
 * Generic Reliability Database (.relDB) parser and search engine.
 * Loads the verbatim NUREG / INL generic data sources extracted from KUREAS
 * (EGG-SSRE-8875, NUREG-CR-5500 Vol 3 GE RPS, NRC-INL 2020 Parameter Estimates)
 * so AI agents and engineers can look up real cited failure rates offline.
 */
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_RELDB_PATH = path.join(__dirname, '..', 'vendor', 'Three_Generic_Data_Sources.relDB');

function parseCsvLine(line) {
  const fields = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      fields.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur.trim());
  return fields;
}

/**
 * Parse a .relDB file into { sources, entries }.
 */
function parseRelDbText(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/);
  const sources = [];
  const entries = [];

  let currentSource = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('*')) continue;

    if (/^source ID:/i.test(line)) {
      currentSource = { id: line.replace(/^source ID:\s*/i, '').trim(), name: '', description: '' };
      sources.push(currentSource);
      continue;
    }
    if (/^source name:/i.test(line)) {
      const name = line.replace(/^source name:\s*/i, '').trim();
      if (!currentSource || currentSource.name) {
        currentSource = { id: name, name, description: '' };
        sources.push(currentSource);
      } else {
        currentSource.name = name;
      }
      continue;
    }
    if (/^source description:/i.test(line)) {
      if (currentSource) currentSource.description = line.replace(/^source description:\s*/i, '').trim();
      continue;
    }

    const cols = parseCsvLine(line);
    if (cols.length < 8) continue;

    const meanNum = Number(cols[7]);
    if (Number.isNaN(meanNum)) continue;

    entries.push({
      system: cols[0] || '',
      sscType: cols[1] || '',
      componentType: cols[2] || '',
      failureMode: cols[3] || '',
      description: cols[4] || '',
      units: cols[5] || '',
      distributionType: cols[6] || '',
      mean: meanNum,
      meanText: cols[7] || '',
      shape: cols[8] || '',
      scale: cols[9] || '',
      sourceId: cols[10] || (currentSource ? currentSource.id : ''),
    });
  }

  return { sources, entries };
}

let cachedDefault = null;
function loadDefaultRelDb() {
  if (cachedDefault) return cachedDefault;
  if (!fs.existsSync(DEFAULT_RELDB_PATH)) {
    return { sources: [], entries: [] };
  }
  cachedDefault = parseRelDbText(fs.readFileSync(DEFAULT_RELDB_PATH, 'utf8'));
  return cachedDefault;
}

/**
 * Search generic reliability database entries by free-text query and optional filters.
 */
function searchRelDb(query, opts = {}) {
  const db = opts.reldbPath && fs.existsSync(opts.reldbPath)
    ? parseRelDbText(fs.readFileSync(opts.reldbPath, 'utf8'))
    : loadDefaultRelDb();

  const tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const sourceFilter = opts.sourceId ? String(opts.sourceId).toLowerCase() : null;
  const unitsFilter = opts.units ? String(opts.units).toLowerCase() : null;
  const limit = Math.max(1, Math.min(50, Number(opts.limit) || 15));

  const scored = [];
  for (const row of db.entries) {
    if (sourceFilter && !row.sourceId.toLowerCase().includes(sourceFilter)) continue;
    if (unitsFilter && row.units.toLowerCase() !== unitsFilter) continue;

    const hay = `${row.system} ${row.sscType} ${row.componentType} ${row.failureMode} ${row.description} ${row.sourceId}`.toLowerCase();
    if (tokens.length > 0 && !tokens.every((t) => hay.includes(t))) continue;

    let score = 0;
    for (const t of tokens) {
      if (row.componentType.toLowerCase().includes(t)) score += 3;
      if (row.failureMode.toLowerCase().includes(t)) score += 3;
      if (row.sscType.toLowerCase().includes(t)) score += 2;
      if (row.description.toLowerCase().includes(t)) score += 1;
    }
    scored.push({ score, row });
  }

  scored.sort((a, b) => b.score - a.score);
  return {
    totalMatches: scored.length,
    sources: db.sources,
    matches: scored.slice(0, limit).map((s) => s.row),
  };
}

module.exports = {
  parseRelDbText,
  loadDefaultRelDb,
  searchRelDb,
  DEFAULT_RELDB_PATH,
};
