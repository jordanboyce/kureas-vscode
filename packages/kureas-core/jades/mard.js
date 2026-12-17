/* JADES MAR-D — reads and writes a SAPHIRE project as MAR-D flat files (SAPHIRE 8 Vol 7, Appendix B).
 * readMard(files) -> project;  writeMard(project, results) -> { files: { path: text }, zipName }.
 * files: { path: text } (any folder layout; files are found by extension). Text is Latin-1.
 * JADES keeps a few settings SAPHIRE's files have no field for (change sets marked and their order, an event tree's
 * flag set, a flag set's process flags) on comment lines starting "* JADES", which SAPHIRE skips, and the rest (SPAR-H
 * worksheets, a sequence's flag set, saved assessments) in PROJ.JADES (JSON) at the root of the zip, outside PROJ_Subs and
 * not in the .MARD index, so SAPHIRE does not load it. Zip layout: PROJ.MARD and PROJ.JADES at the root; every MAR-D file in
 * PROJ_Subs/, each listed in PROJ.MARD as PROJ_Subs\PROJ.EXT. MAR-D files JADES does not read are kept and written back unchanged.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const E = node ? require('./engine.js') : root.JADES_ENGINE;
  const KS = node ? require('../vendor/kureas-saphire.js') : root.KUREAS_SAPHIRE;
  const lib = factory(E, KS);
  if (typeof module === 'object' && module.exports) module.exports = lib; else root.JADES_MARD = lib;
})(typeof self !== 'undefined' ? self : this, function (E, KS) {
'use strict';

const EXTS = ['FAD', 'FAA', 'FAT', 'FAS', 'FAY', 'FAL', 'FAP', 'MTD', 'BED', 'BEI', 'BEN', 'BEA', 'BEC', 'BER', 'FTD', 'FTL', 'FTT', 'FTY', 'GTD', 'ETD', 'ETL', 'ETT', 'ETR', 'ETY', 'ETP',
  'ESD', 'EST', 'CSA', 'CSD', 'CSI', 'FTC', 'SQC', 'ESC', 'SQD', 'SQL', 'SQY', 'SQP', 'HID', 'HII', 'BEG', 'JADES', 'REVIEW'];
// Files JADES writes from its own data (anything else read from the zip is kept as it was).
const OWN = new Set(EXTS.concat(['MARD']));
const lines = t => String(t || '').replace(/\r/g, '').split('\n');
const isComment = l => /^\s*\*/.test(l);
const NM = n => String(n || '').trim().toUpperCase().replace(/\s+/g, '_').slice(0, 48);
function splitFields(line) { const out = []; let cur = '', q = false; for (const c of String(line)) { if (c === '"') { q = !q; continue; } if (c === ',' && !q) { out.push(cur); cur = ''; continue; } cur += c; } out.push(cur); return out.map(x => x.trim()); }
// Sections "header =" … "^EOS". Returns [{ head: [fields], body: [lines] }].
function sections(text) {
  const out = []; let cur = null;
  for (const raw of lines(text)) {
    const l = raw.replace(/\s+$/, '');
    if (/^\s*\^EOS/i.test(l)) { if (cur) out.push(cur); cur = null; continue; }
    if (!cur) { if (!l.trim() || isComment(l)) continue; const m = /^(.*?)=\s*$/.exec(l); if (m) { cur = { head: splitFields(m[1]), body: [] }; continue; } cur = { head: [], body: [l] }; continue; }
    cur.body.push(l);
  }
  if (cur) out.push(cur);
  return out;
}
// "Name, Description, ..." files after a "Project =" header line.
function nameDesc(text) {
  const out = [];
  for (const l of lines(text)) {
    const t = l.trim(); if (!t || isComment(l) || t === '^EOS' || /=\s*$/.test(t)) continue;
    const f = splitFields(l); if (!f[0]) continue; out.push(f);
  }
  return out;
}
const jadesLines = text => lines(text).filter(l => /^\*\s*JADES\s/.test(l)).map(l => l.replace(/^\*\s*JADES\s+/, ''));
function faoNotes(text) {
  const out = {}; let name = null, bytes = [];
  const flush = () => { if (!name || !bytes.length) return; let str = '';
    const le = bytes.length > 1 && bytes[1] === 0, be = bytes.length > 1 && bytes[0] === 0 && bytes[1] !== 0;
    if (le || be) { for (let i = le ? 0 : 1; i + 1 < bytes.length + (be ? 1 : 0); i += 2) { const c = le ? bytes[i] | (bytes[i + 1] << 8) : (bytes[i - 1] << 8) | bytes[i]; if (c) str += String.fromCharCode(c); } }
    else str = String.fromCharCode(...bytes.filter(Boolean));
    out[name] = rtfToText(str); };
  for (const l of lines(text)) {
    const m = /^\s*START\s*,\s*([A-Za-z]+)/i.exec(l); if (m) { flush(); name = m[1].toUpperCase(); bytes = []; continue; }
    if (name && /^\s*([0-9A-Fa-f]{1,2}\s+)*[0-9A-Fa-f]{1,2}\s*$/.test(l)) l.trim().split(/\s+/).forEach(x => bytes.push(parseInt(x, 16)));
  }
  flush(); return out;
}
function rtfToText(body) {
  let t = String(body).replace(/^\s*[ÿ�]/, '');
  if (!/^\s*\{\\rtf/.test(t)) return t.trim();
  t = t.replace(/\{\\fonttbl[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, '').replace(/\{\\colortbl[^{}]*\}/g, '').replace(/\{\\\*[^{}]*\}/g, '');
  t = t.replace(/(\\[a-zA-Z]+-?\d*)\r?\n/g, '$1 ').replace(/\r?\n/g, '');
  t = t.replace(/\\par[d]?\b ?/g, m => /pard/.test(m) ? '' : '\n').replace(/\\'([0-9a-f]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16)));
  t = t.replace(/\\u(-?\d+)\??/g, (m, n) => String.fromCharCode(+n < 0 ? +n + 65536 : +n)).replace(/\\([\\{}])/g, '$1').replace(/\\[a-zA-Z]+-?\d* ?/g, '').replace(/[{}]/g, '');
  return t.split('\n').map(x => x.trim()).filter(Boolean).join('\n');
}
const num = x => { const v = parseFloat(String(x || '').trim()); return isNaN(v) ? 0 : v; };

// ── Reading ────────────────────────────────────────────────────────────────
function byExt(files) {
  const m = {};
  for (const [p, t] of Object.entries(files)) { const e = (/\.([A-Za-z]{3,6})$/.exec(p) || [])[1]; if (!e) continue; const E3 = e.toUpperCase(); (m[E3] = m[E3] || []).push(t); }
  const get = e => (m[e] || []).join('\r\n');
  return { get, has: e => !!m[e], exts: Object.keys(m) };
}
function parseFTL(text, P, report) {
  for (const sec of sections(text)) {
    const tree = NM(sec.head[1] || sec.head[0]); if (!tree) continue;
    if (!P.name || P.name === 'NEW-PROJECT') P.name = NM(sec.head[0]);
    const ft = P.faultTrees[tree] || (P.faultTrees[tree] = { name: tree, desc: '', gates: {}, text: '' });
    let last = null;
    for (const l of sec.body) {
      if (!l.trim() || isComment(l)) continue;
      const parts = l.trim().split(/\s+/); const g = NM(parts[0]); let type = (parts[1] || '').toUpperCase(); const inputs = parts.slice(2).map(x => x.toUpperCase());
      if (type === 'CONT' && last) { last.inputs.push(...inputs); continue; }
      if (!type) { report.push(`FTL ${tree}: line "${l.trim()}" has no gate type; skipped.`); continue; }
      const d = { type, inputs, desc: (ft.gates[g] && ft.gates[g].desc) || '' };
      const nm = /^(\d+)\/(\d+)$/.exec(type); if (nm) { d.type = 'NM'; d.k = +nm[1]; }
      if (type === 'TBL') d.type = 'OR';
      ft.gates[g] = d; last = d;
    }
    if (!ft.gates[tree]) report.push(`FTL ${tree}: no gate named like the tree; its first gate is used as the top.`);
  }
}
function parseBEI(text, P) {
  for (const l of lines(text)) {
    if (!l.trim() || isComment(l) || /=\s*$/.test(l.trim())) continue;
    const f = l.split(',').map(x => x.trim()); if (f.length < 6 || !/^[<A-Za-z0-9]/.test(f[0])) continue;
    const n = NM(f[0]); const ev = P.events[n] || (P.events[n] = E.newEvent(n));
    let calc = (f[1] || '1').toUpperCase() || '1';
    const mt = (f[14] || '').toUpperCase();
    const data = { calc, udC: f[2] || '', udT: (f[3] || '').toUpperCase(), udV: num(f[4]), prob: num(f[5]), lambda: num(f[6]), tau: num(f[7]), mission: num(f[8]),
      init: /^[IYT1]$/i.test(f[9] || ''), pf: (f[10] || '').trim().toUpperCase(), udV2: num(f[11]) };
    if ((f[12] || '').trim()) data.cprob = num(f[12]);   // SAPHIRE's calculated probability: used for compound procedures JADES lacks
    if (!data.prob && f[12] && ['1', 'V', 'N'].includes(calc)) data.prob = num(f[12]);
    if (!['1', '3', '5', '7', 'V', 'N', 'S', 'E', 'T', 'F', 'I', 'C', 'R', 'X', 'U', 'Y', 'D', 'G', 'H', 'A', 'Q', 'O'].includes(calc)) {   // not a SAPHIRE type: kept as a probability
      data.origCalc = calc; data.calc = '1'; data.prob = num(f[12]) || data.prob;
    }
    if (mt && mt !== 'RANDOM' && P.events[n].seen) { ev.mt = ev.mt || {}; const { udC, init, ...rest } = data; ev.mt[mt] = rest; if (!P.modelTypes.some(m => m.name === mt)) P.modelTypes.push({ name: mt, id: mt.slice(0, 3), desc: '' }); continue; }
    Object.assign(ev, data); ev.seen = true; if (mt && mt !== 'RANDOM') ev.modelType = mt;
    if ((calc === 'C' || calc === 'R' || calc === 'A' || calc === 'Q' || calc === 'X' || calc === 'O') && !ev.prob) ev.prob = num(f[12]);
  }
}
// Node numbers (SAPHIRE ^NODESUBS): left to right along each sequence, sequences top to bottom; a sequence's own
// nodes start at the first column where it differs from the one above. nodeOf[row][col], col 0 = initiating event.
function nodeNumbers(rows, nTop) {
  let c = 0; const out = [];
  rows.forEach((r, i) => {
    const a = new Array(nTop + 1);
    let first = 0;
    if (i > 0) { const p = rows[i - 1].decisions; while (first < nTop && p[first] === r.decisions[first]) first++; if (first >= nTop) first = nTop - 1; for (let k = 0; k <= first; k++) a[k] = out[i - 1][k]; }
    for (let k = (i > 0 ? first + 1 : 0); k <= nTop; k++) a[k] = ++c;
    out.push(a);
  });
  return out;
}
function parseETL(text, P, report) {
  for (const sec of sections(text)) {
    const name = NM(sec.head[1]); if (!name) continue;
    const et = { name, desc: '', ie: NM(sec.head[2] || ''), tops: [], root: null, transfer: /^T$/i.test(sec.head[3] || ''), flagSet: '', text: '' };
    let mode = '', tops = [], rows = [], meta = [], descs = [], subs = [], curDesc = '', curNode = null;
    for (const raw of sec.body) {
      const l = raw.replace(/\/\/.*$/, '').trimEnd(); const t = l.trim();
      if (/^\^/.test(t)) { mode = t.slice(1).split(/\s+/)[0].toUpperCase(); continue; }
      if (!t || isComment(raw)) continue;
      if (mode === 'TOPS') tops.push(...t.split(',').map(NM).filter(Boolean));
      else if (mode === 'LOGIC') {
        const toks = t.split(/\s+/).filter(x => /^[+-]?\d+(\.\d+)?$/.test(x));
        if (!toks.length) continue;
        const prev = rows.length ? rows[rows.length - 1].decisions : null;
        const d = new Array(tops.length).fill(0);
        const firstTop = Math.floor(Math.abs(parseFloat(toks[0]))) - 1;
        if (prev) for (let k = 0; k < firstTop; k++) d[k] = prev[k];
        toks.forEach(x => { const k = Math.floor(Math.abs(parseFloat(x))) - 1; d[k] = x[0] === '+' ? 1 : x[0] === '-' ? -1 : 0; });
        rows.push({ decisions: d, subs: {} });
      }
      else if (mode === 'SEQUENCES') { meta.push(splitFields(t)); }
      else if (mode === 'TOPDESC') { if (t === '!') { descs.push(curDesc); curDesc = ''; } else curDesc = (curDesc ? curDesc + ' ' : '') + t.replace(/^"|"$/g, ''); }
      else if (mode === 'NODESUBS') { const m = /^NODEPOS\s+(\d+)/i.exec(t); if (m) curNode = +m[1]; else if (/=/.test(t) && curNode) { const [top, ft] = t.split('=').map(NM); subs.push({ node: curNode, top, ft }); } }
    }
    et.tops = tops.map((n, i) => ({ name: n, desc: descs[i + 1] || '' }));
    if (descs[0]) et.ieDesc = descs[0];
    const data = meta.slice(1);   // the first line is the column header
    rows.forEach((r, i) => { const f = data[i] || []; const xfer = (f.slice(8).some(x => /^[TY]$/i.test(x))); r.leafData = { leaf: true, es: NM(f[3] || ''), xfer, name: f[1] || '', comment: f[7] || '' }; });
    if (subs.length) {
      const nodes = KS ? KS.eventTreeNodes(rows, tops.length) : nodeNumbers(rows, tops.length);
      for (const s of subs) {
        const k = tops.indexOf(s.top); if (k < 0) { report.push(`ETL ${name}: substitution for unknown top ${s.top}.`); continue; }
        let hit = false; rows.forEach((r, i) => { if (nodes[i][k + 1] === s.node && r.decisions[k] !== 0) { r.subs[k] = s.ft; hit = true; } });
        if (!hit) report.push(`ETL ${name}: NODEPOS ${s.node} (${s.top} = ${s.ft}) did not match a questioned branch; check the substitution.`);
      }
    }
    et.root = rows.length ? E.treeFromSequences(rows, tops.length) : { leaf: true, es: '' };
    P.eventTrees[name] = Object.assign(P.eventTrees[name] || {}, et);
  }
}
function parseCSI(text, P) {
  for (const sec of sections(text)) {
    const n = NM(sec.head[1] || sec.head[0]); if (!n) continue;
    const cs = P.changeSets[n] || (P.changeSets[n] = { name: n, desc: '', type: 'C', marked: false, order: 0, singles: [], classes: [] });
    let mode = '', pendingMask = null;
    for (const raw of sec.body) {
      const t = raw.trim(); if (!t) continue;
      if (/^\^/.test(t)) { mode = t.slice(1).toUpperCase(); continue; }
      const pfm = /^\*\s*JADES\s+PF\s+(\S+)\s*(\S*)/i.exec(t); if (pfm) { const ev = NM(pfm[1]); const sg = cs.singles.find(x => x.event === ev) || (cs.singles.push({ event: ev }), cs.singles[cs.singles.length - 1]); sg.pf = (pfm[2] || '-').toUpperCase(); continue; }
      if (/^\s*\*(?!\s*,)/.test(raw)) continue;   // a comment; a class mask "*," is not
      const f = t.split(',').map(x => x.trim());
      const vals = (g) => { const o = {}; [['calc', 0], ['udT', 1], ['prob', 2], ['lambda', 3], ['tau', 4], ['udV', 5], ['mission', 7], ['udV2', 9]].forEach(([k, i]) => { if (g[i] !== undefined && g[i] !== '') o[k] = (k === 'calc' || k === 'udT') ? g[i].toUpperCase() : num(g[i]); }); return o; };
      if (mode === 'HIERARCHY') { (cs.hier = cs.hier || []).push(NM(f[0])); continue; }   // hierarchical flag set: its member flag sets, in order (0.3.13)
      if (mode === 'PROBABILITY') cs.singles.push(Object.assign({ event: NM(f[0]) }, vals(f.slice(1))));
      else if (mode === 'CLASS') {
        if (!pendingMask) { const m = x => { const v = (x || '').trim().toUpperCase(); return v && v !== '*' ? v : ''; }; pendingMask = { mask: (f[0] || '*').toUpperCase(), typ: m(f[2]), compId: m(f[3]), sys: m(f[4]), loc: m(f[5]), fail: m(f[6]), train: m(f[7]), initFilter: (f[8] || '').toUpperCase() }; Object.keys(pendingMask).forEach(k => { if (pendingMask[k] === '') delete pendingMask[k]; }); continue; }
        cs.classes.push(Object.assign(pendingMask, vals(f))); pendingMask = null;
      }
    }
  }
}
// Stored cut sets (.FTC, .SQC, .ESC). A section is a header (PROJ, NAME[, SEQ], MODELTYPE/ES) up to "=", which SAPHIRE
// puts on a line of its own ("G-PWR, CD-EQ4-FT,RANDOM/CD" then "="), the cut sets joined by + and ended by ".", then
// ^EOS. Comment lines (* Version = 2) are skipped. 0.3.32: the names are kept (they were lost), so the cut sets can be
// shown as results when the project is opened and written back when it is saved.
// -> [{ kind: 'ft'|'seq'|'es', name, tree?, seq?, mt, cutSets }]
function parseCutSets(text, kind) {
  const out = []; let buf = [];
  const flush = () => {
    const t = buf.filter(l => l.trim() && !isComment(l)).join('\n'); buf = []; const k = t.indexOf('='); if (k < 0) return;
    const head = t.slice(0, k).split(',').map(x => x.trim()), body = t.slice(k + 1).replace(/\s+/g, ' ').trim();
    const cs = body.replace(/\.\s*$/, '').split('+').map(x => x.trim()).filter(Boolean)
      .map(x => x === '<TRUE>' ? [] : x.split('*').map(e => e.trim().toUpperCase()).filter(Boolean).sort());
    const f = head.slice(1).filter(Boolean), n = x => NM(x || '');
    if (kind === 'seq') { if (f.length < 2) return; out.push({ kind, tree: n(f[0]), seq: String(f[1]).trim(), name: n(f[0]) + '|' + String(f[1]).trim(), mt: f[2] || '', cutSets: cs }); }
    else { if (!f.length) return; out.push({ kind, name: n(f[0]), mt: f[1] || '', cutSets: cs }); }
  };
  for (const l of lines(text)) { if (/^\s*\^EOS/i.test(l)) flush(); else buf.push(l.replace(/\s+$/, '')); }
  flush();
  return out;
}
// The stored cut sets to write: the results solved now, then the ones read with the project (or kept from an earlier save)
// that were not solved again, for items still in the model.
function mergeStored(P, results) {
  const R = results || {}, out = [], have = new Set(), key = s => s.kind + ':' + s.name;
  Object.values(R.ft || {}).forEach(r => { const s = { kind: 'ft', name: r.name, mt: 'RANDOM/CD', cutSets: r.cutSets }; have.add(key(s)); out.push(s); });
  Object.values(R.seq || {}).forEach(r => { const s = { kind: 'seq', tree: r.seq.tree, seq: r.seq.name, name: r.seq.tree + '|' + r.seq.name, mt: 'RANDOM/CD', cutSets: r.cutSets }; have.add(key(s)); out.push(s); });
  Object.values(R.es || {}).forEach(r => { if (!P.endStates[r.name]) return; const s = { kind: 'es', name: r.name, mt: 'RANDOM/CD', cutSets: r.cutSets }; have.add(key(s)); out.push(s); });
  const gm = E.gateMap(P);
  (P.storedCutSets || []).forEach(s => { if (!s || !s.kind || have.has(key(s))) return;
    const exists = s.kind === 'ft' ? !!(P.faultTrees[s.name] || gm[s.name]) : s.kind === 'seq' ? !!P.eventTrees[s.tree] : !!P.endStates[s.name];
    if (exists) { have.add(key(s)); out.push(s); } });
  return out;
}
function readMard(files) {
  const F = byExt(files), report = [];
  const P = E.newProject('NEW-PROJECT');
  if (F.has('FAD')) { const r = nameDesc(F.get('FAD'))[0]; if (r) { P.name = NM(r[0]); P.desc = r[1] || ''; } }
  if (F.has('FAA')) { const r = nameDesc(F.get('FAA'))[0]; if (r && num(r[1]) > 0) P.mission = num(r[1]); }
  if (F.has('FAT')) { const s = sections(F.get('FAT'))[0]; if (s) P.text = s.body.join('\n').trim(); }
  if (F.has('BED')) nameDesc(F.get('BED')).forEach(f => { const n = NM(f[0]); const ev = P.events[n] || (P.events[n] = E.newEvent(n)); ev.desc = f.length > 3 && !/"/.test(f.join()) ? f.slice(1, -1).join(', ') : (f[1] || ''); });
  if (F.has('BEI')) parseBEI(F.get('BEI'), P);
  if (F.has('BEN')) sections(F.get('BEN')).forEach(s => { const n = NM(s.head[1]); if (!n) return; const ev = P.events[n] || (P.events[n] = E.newEvent(n)); ev.notes = rtfToText(s.body.join('\n')); });
  if (F.has('FTL')) parseFTL(F.get('FTL'), P, report);
  if (F.has('FTD')) nameDesc(F.get('FTD')).forEach(f => { const n = NM(f[0]); if (P.faultTrees[n]) { P.faultTrees[n].desc = f[1] || ''; if (f.slice(2, -1).some(x => /^S$/i.test(x))) P.faultTrees[n].sub = true; } });
  if (F.has('FTT')) sections(F.get('FTT')).forEach(s => { const n = NM(s.head[1]); if (P.faultTrees[n]) P.faultTrees[n].text = s.body.join('\n').trim(); });
  if (F.has('GTD')) { const d = {}; nameDesc(F.get('GTD')).forEach(f => { d[NM(f[0])] = f[1] || ''; }); Object.values(P.faultTrees).forEach(ft => Object.entries(ft.gates).forEach(([g, gd]) => { if (d[g] !== undefined) gd.desc = d[g]; })); }
  if (F.has('ETL')) parseETL(F.get('ETL'), P, report);
  if (F.has('ETD')) nameDesc(F.get('ETD')).forEach(f => { const n = NM(f[0]); const et = P.eventTrees[n]; if (!et) return; et.desc = f[1] || ''; if (f.slice(2, -1).some(x => /^S$/i.test(x))) et.transfer = true; });
  if (F.has('ETT')) sections(F.get('ETT')).forEach(s => { const n = NM(s.head[1]); const et = P.eventTrees[n]; if (!et) return; const body = []; s.body.forEach(l => { const m = /^\*\s*JADES\s+FLAGSET\s*=\s*(.*)$/i.exec(l.trim()); if (m) et.flagSet = NM(m[1]); else if (!isComment(l)) body.push(l); }); et.text = body.join('\n').trim(); });
  if (F.has('ESD')) nameDesc(F.get('ESD')).forEach(f => { const n = NM(f[0]); P.endStates[n] = Object.assign(P.endStates[n] || { name: n, notes: '' }, { name: n, desc: f[1] || '' }); });
  if (F.has('EST')) sections(F.get('EST')).forEach(s => { const n = NM(s.head[1]); if (!n) return; const es = P.endStates[n] || (P.endStates[n] = { name: n, desc: '', notes: '' }); es.notes = s.body.join('\n').trim(); });
  if (F.has('CSA')) nameDesc(F.get('CSA')).forEach(f => { const n = NM(f[0]); const cs = P.changeSets[n] || (P.changeSets[n] = { name: n, desc: '', type: 'C', marked: false, order: 0, singles: [], classes: [] }); cs.type = (f[2] || 'C').toUpperCase() === 'F' ? 'F' : 'C'; cs.subType = (f[3] || '').toUpperCase(); });
  if (F.has('CSD')) nameDesc(F.get('CSD')).forEach(f => { const cs = P.changeSets[NM(f[0])]; if (cs) cs.desc = f[1] || ''; });
  if (F.has('CSI')) parseCSI(F.get('CSI'), P);
  // model types
  if (F.has('MTD')) nameDesc(F.get('MTD')).forEach(f => { const n = NM(f[1]); if (!n) return; const m = P.modelTypes.find(x => x.name === n); const rec = { name: n, id: (f[2] || '').toUpperCase(), color: f[3] || '', desc: f[4] || '' }; if (m) Object.assign(m, rec); else P.modelTypes.push(rec); });
  // attributes (.BEA): Name, AltName, Typ, Sys, Fail, Loc, CompId, Train, 32 flags, Is Template, Template Name, 32 flags, Project
  if (F.has('BEA')) nameDesc(F.get('BEA')).forEach(f => { const n = NM(f[0]); const ev = P.events[n]; if (!ev) return; ev.attrs = { alt: f[1] || '', typ: f[2] || '', sys: f[3] || '', fail: f[4] || '', loc: f[5] || '', compId: f[6] || '', train: f[7] || '' }; ev.beaRaw = f.slice(8); Object.keys(ev.attrs).forEach(k => { if (!ev.attrs[k]) delete ev.attrs[k]; }); if ((f[40] || '').toUpperCase() === 'Y') { ev.isTemplate = true; ev.tplAttr = f.slice(42, 74).map(x => /^[TY]$/i.test(x || '')); while (ev.tplAttr.length < 32) ev.tplAttr.push(false); } if (f[41]) ev.template = NM(f[41]); });
  // compound events (.BEC): "Name, 0, COM, DLL, Proc, ModelType, Phase, Project" then '"consts", params...' then ^EOS
  if (F.has('BEC')) { let cur = null; lines(F.get('BEC')).forEach(l => { const t = l.trim(); if (!t || isComment(l) || /=\s*$/.test(t)) return; if (/^\^EOS/i.test(t)) { cur = null; return; }
    if (!cur) { const f = splitFields(t); const ev = P.events[NM(f[0])]; if (!ev) { cur = {}; return; } ev.compound = { lib: (f[3] || '').toUpperCase(), proc: f[4] || '', consts: [], params: [] }; cur = ev.compound; return; }
    if (!cur.params) return; const parts = t.split(','); parts.forEach(x => { x = x.trim(); if (!x) { cur.params.push(''); return; } const q = /^"(.*)"$/.exec(x); if (q) q[1].split(/\s+/).filter(Boolean).forEach(v => cur.consts.push(+v)); else cur.params.push(NM(x)); });
    while (cur.params.length && !cur.params[cur.params.length - 1]) cur.params.pop(); while (cur.params.length && !cur.params[0]) cur.params.shift(); }); }
  // SAPHIRE convolution events (type O): .BEC lists up to 18 failure events, the failure criterion in quotes, then the
  // recovery (non-recovery curve) event. JADES keeps them and uses SAPHIRE's calculated value (formula not published).
  Object.values(P.events).forEach(e => { if (e.calc === 'O' && e.compound && !e.conv) { const pr = e.compound.params || []; e.sapConv = { events: pr.slice(0, Math.max(0, pr.length - 1)).filter(Boolean), k: e.compound.consts[0] || 1, recovery: pr[pr.length - 1] || '' }; } });
  // RASP common cause events (.BER)
  if (F.has('BER')) { let cur = null, mode = ''; lines(F.get('BER')).forEach(l => { const t = l.trim(); if (!t || isComment(l) || /=\s*$/.test(t)) return; if (/^\^EOS/i.test(t)) { cur = null; return; }
    // SAPHIRE writes each marker before its list (^FailEVs, members, ^FactorEVs, factors); JADES before 0.3.5 wrote it after
    if (/^\^FAILEVS/i.test(t)) { if (cur) { if (mode === 'head') { cur._before = true; mode = 'mem'; } else mode = 'fac'; } return; }
    if (/^\^FACTOREVS/i.test(t)) { if (cur) mode = cur._before ? 'fac' : 'done'; return; }
    if (cur && mode === 'head') mode = 'mem';
    if (!cur) { const f = splitFields(t); const ev = P.events[NM(f[0])]; cur = { members: [], factors: [] }; mode = 'head'; if (ev) { ev.ccf = cur; Object.assign(cur, { type: (f[1] || 'R').toUpperCase(), model: (f[2] || 'ALPHA').toUpperCase(), staggered: /^Y/i.test(f[3] || ''), sep: f[4] || '-', detail: f[5] || 'Rolled', k: +f[6] || 0 }); } return; }
    if (mode === 'mem') { const f = splitFields(t); if (f[1]) cur.members.push(NM(f[1])); } else if (mode === 'fac') splitFields(t).filter(Boolean).forEach(x => cur.factors.push(NM(x))); });
    Object.values(P.events).forEach(e => { if (e.ccf) { delete e.ccf._before; if (!e.ccf.k) e.ccf.k = e.ccf.members.length; } }); }
  // histograms (.HID descriptions, .HII bins): type H = hazard, U = uncertainty, F = fragility
  if (F.has('HID')) nameDesc(F.get('HID')).forEach(f => { const n = NM(f[0]); if (!n) return; const h = P.histograms[n] || (P.histograms[n] = { name: n, bins: [] }); Object.assign(h, { type: (f[1] || 'H').toUpperCase(), subtype: (f[2] || '').toUpperCase(), desc: f[3] || '' }); });
  if (F.has('HII')) sections(F.get('HII')).forEach(x => { const n = NM(x.head[1] || x.head[0]); if (!n) return; const h = P.histograms[n] || (P.histograms[n] = { name: n, type: 'H', subtype: '', desc: '', bins: [] });
    const body = x.body.filter(l => l.trim() && !isComment(l)); if (!body.length) return; const hd = splitFields(body[0]); h.type = (hd[0] || h.type || 'H').toUpperCase(); h.subtype = (hd[1] || h.subtype || '').toUpperCase(); h.start = num(hd[2]);
    h.bins = body.slice(1).map(l => splitFields(l).slice(0, 2).map(num)).filter(b => b.length === 2); });
  // event grade (.BEG): S = system generated, V = virtual
  if (F.has('BEG')) nameDesc(F.get('BEG')).forEach(f => { const ev = P.events[NM(f[0])]; const g = (f[1] || '').trim().toUpperCase(); if (ev && g) ev.grade = g; });
  // rules: project-level (.FAS fault tree post-processing, .FAY event tree post-processing, .FAL linkage, .FAP partition)
  const projRule = ext => { const sec = sections(F.get(ext)); return sec.map(x => x.body.join('\n')).join('\n').trim(); };
  if (F.has('FAS')) P.rules.ftPost = projRule('FAS');
  if (F.has('FAY')) P.rules.etPost = projRule('FAY');
  if (F.has('FAL')) P.rules.link = projRule('FAL');
  if (F.has('FAP')) P.rules.part = projRule('FAP');
  const treeRule = (ext, coll, key) => sections(F.get(ext)).forEach(x => { const n = NM(x.head[1]); const t = P[coll][n]; if (!t) { report.push(`${ext} rules for ${n}, which is not in the project, were skipped.`); return; } t[key] = x.body.join('\n').trim(); });
  if (F.has('FTY')) treeRule('FTY', 'faultTrees', 'post');
  if (F.has('ETY')) treeRule('ETY', 'eventTrees', 'post');
  if (F.has('ETR')) treeRule('ETR', 'eventTrees', 'link');
  if (F.has('ETP')) treeRule('ETP', 'eventTrees', 'part');
  const seqRule = (ext, key) => sections(F.get(ext)).forEach(x => { const k = NM(x.head[1]) + '|' + String(x.head[2] || '').trim(); const body = x.body.join('\n').trim(); if (!body) return; (P.seqRules[k] = P.seqRules[k] || {})[key] = body; });
  if (F.has('SQY')) seqRule('SQY', 'post');
  if (F.has('SQP')) seqRule('SQP', 'part');
  // JADES's own data
  if (F.has('REVIEW')) { try { const R = JSON.parse(F.get('REVIEW')); P.review = { comments: Array.isArray(R.comments) ? R.comments : [], status: R.status && typeof R.status === 'object' ? R.status : {} }; } catch (e) { report.push('PROJ.REVIEW could not be read: ' + e.message); } }
  if (F.has('JADES')) { try { const J = JSON.parse(F.get('JADES')); (J.sparh ? Object.entries(J.sparh) : []).forEach(([n, w]) => { if (P.events[n]) { P.events[n].sparh = w; if (P.events[n].origCalc === 'X' || P.events[n].calc === '1') { P.events[n].calc = 'X'; delete P.events[n].origCalc; } } });
    (J.leafFlagSets || []).forEach(x => { const et = P.eventTrees[x.tree]; if (!et) return; const seqs = E.sequencesOf(et); const s = seqs[x.index]; if (s) s.leaf.flagSet = x.flagSet; });
    if (J.conv) Object.entries(J.conv).forEach(([n, c]) => { if (P.events[n]) P.events[n].conv = c; }); if (J.hazard) P.hazard = J.hazard;
    if (Array.isArray(J.assessments)) P.assessments = J.assessments; if (Array.isArray(J.esGroups)) P.esGroups = J.esGroups.filter(g => g && g.name && Array.isArray(g.members)); if (J.report && typeof J.report === 'object') P.report = J.report; if (J.locked) Object.entries(J.locked).forEach(([k, names]) => { const c = P[{ BE: 'events', FT: 'faultTrees', ET: 'eventTrees', ES: 'endStates', CS: 'changeSets' }[k]]; if (c) (names || []).forEach(n => { if (c[n]) c[n].locked = true; }); }); if (J.tplOver) Object.entries(J.tplOver).forEach(([n, o]) => { if (P.events[n] && Array.isArray(o)) P.events[n].tplOver = o; }); if (J.tplFlags) Object.entries(J.tplFlags).forEach(([n, x]) => { const e = P.events[n]; if (e && e.isTemplate) { if (x.data && !e.tplData) e.tplData = x.data; if (x.attr && !e.tplAttr) e.tplAttr = x.attr; } }); if (J.raspFlagCcf) P.raspFlagCcf = true; if (J.trunc && typeof J.trunc === 'object') P.trunc = J.trunc; if (J.ftTrunc) Object.entries(J.ftTrunc).forEach(([t, v]) => { if (P.faultTrees[t] && +v > 0) P.faultTrees[t].trunc = +v; }); if (J.etTrunc) Object.entries(J.etTrunc).forEach(([t, v]) => { if (P.eventTrees[t] && +v > 0) P.eventTrees[t].trunc = +v; }); if (J.ccfDirichlet) Object.entries(J.ccfDirichlet).forEach(([n, a]) => { const e = P.events[n]; if (e && e.ccf && Array.isArray(a)) e.ccf.dirichlet = a.map(Number); }); if (J.ftFlagSets) Object.entries(J.ftFlagSets).forEach(([t, f]) => { if (P.faultTrees[t]) P.faultTrees[t].flagSet = f; }); } catch (e) { report.push('PROJ.JADES could not be read: ' + e.message); } }
  // MAR-D files JADES does not read, kept to be written back
  const listed = new Set(); Object.entries(files).forEach(([path, text]) => { if (/\.MARD$/i.test(path)) lines(text).forEach(l => { const b = l.trim().split(/[\\\/]/).pop(); if (b) listed.add(b.toUpperCase()); }); });
  for (const [path, text] of Object.entries(files)) {
    const e = (/\.([A-Za-z]{3,5})$/.exec(path) || [])[1]; if (!e) continue; const X = e.toUpperCase(); if (OWN.has(X) || X === 'ZIP') continue;
    const baseName = path.split(/[\\\/]/).pop().toUpperCase();
    if (listed.size ? !listed.has(baseName) : !/_SUBS[\\\/]/i.test(path)) { report.push(`${path} is not a MAR-D file of this project; it was not kept.`); continue; }
    P.extraFiles[X] = (P.extraFiles[X] ? P.extraFiles[X] + '\r\n' : '') + text;
  }
  // fault tree attributes (.FTA): the "Def Flags" field (22nd) is the flag set the tree is solved with in SAPHIRE.
  // The file is kept and written back with that field updated.
  if (P.extraFiles.FTA) nameDesc(P.extraFiles.FTA).forEach(f => { const t = P.faultTrees[NM(f[0])]; if (t && f.length > 22 && f[21] && !/^-+$/.test(f[21])) t.flagSet = NM(f[21]); });
  // project notes (.FAO): SAPHIRE 8 keeps the project's Detail, General and Restricted notes as hex dumps of UTF-16
  // rich text ("START, DETAIL, , 1, n" then lines of byte values). Its .FAT text can be a lossy copy (every other
  // character), so the Detail note is used for the project notes when it is there. The file is kept as read.
  if (P.extraFiles.FAO) { const notes = faoNotes(P.extraFiles.FAO); if (notes.DETAIL && notes.DETAIL.trim()) { P.text = notes.DETAIL.trim(); P.textFrom = 'FAO'; } if (Object.keys(notes).length) P.faoNotes = notes; }
  // template data flags (.BEMT, RANDOM model type); the file itself is kept and written back with these rows updated
  if (P.extraFiles.BEMT) nameDesc(P.extraFiles.BEMT).forEach(f => { const ev = P.events[NM(f[0])]; if (!ev || !ev.isTemplate || !/^RANDOM$/i.test(f[34] || '')) return; ev.tplData = f.slice(2, 34).map(x => /^[TY]$/i.test(x || '')); });
  { const n = E.templateOverridesFromData(P); const users = Object.values(P.events).filter(e => e.template).length; if (users) report.push(`${users} events use templates${n ? `; ${n} template field${n > 1 ? 's' : ''} that differed from the template were kept as overrides` : ''}.`); }
  if (Object.keys(P.extraFiles).length) report.push(`Kept unchanged and written back on save: .${Object.keys(P.extraFiles).sort().join(', .')}.`);
  Object.values(P.events).forEach(e => { delete e.seen; });
  if (F.has('CSA')) jadesLines(F.get('CSA')).forEach(l => { const m = /^MARKED\s+(\S+)\s+(\d+)/i.exec(l); if (m && P.changeSets[NM(m[1])]) { P.changeSets[NM(m[1])].marked = true; P.changeSets[NM(m[1])].order = +m[2]; } });
  // end states named in the event trees but missing from .ESD
  Object.values(P.eventTrees).forEach(et => E.sequencesOf(et).forEach(s => { const es = s.leaf.es; if (es && !s.leaf.xfer && !P.endStates[es]) P.endStates[es] = { name: es, desc: '', notes: '' }; }));
  // basic events used in the logic but not defined
  const gm = E.gateMap(P);
  Object.values(gm).forEach(g => (g.inputs || []).forEach(i => { const n = i.replace(/^\//, ''); if (!gm[n] && !P.events[n]) { P.events[n] = E.newEvent(n); report.push(`Basic event ${n} is used in the logic but has no data; added with probability 0.`); } }));
  Object.values(P.eventTrees).forEach(et => { if (et.ie && !P.events[et.ie]) { P.events[et.ie] = Object.assign(E.newEvent(et.ie), { init: true, calc: '1' }); report.push(`Initiating event ${et.ie} of ${et.name} has no data; added.`); } else if (et.ie) P.events[et.ie].init = true; });
  const stored = [];
  if (F.has('FTC')) stored.push(...parseCutSets(F.get('FTC'), 'ft'));
  if (F.has('SQC')) stored.push(...parseCutSets(F.get('SQC'), 'seq'));
  if (F.has('ESC')) stored.push(...parseCutSets(F.get('ESC'), 'es'));
  P.storedCutSets = stored;
  return { project: P, report };
}

// ── Writing ────────────────────────────────────────────────────────────────
const fmt = v => { const n = +v; if (!n || isNaN(n)) return '0.000E+000'; const [m, e] = n.toExponential(3).toUpperCase().split('E'); const ei = parseInt(e, 10); return m + 'E' + (ei < 0 ? '-' : '+') + String(Math.abs(ei)).padStart(3, '0'); };
const txt = (t, n) => String(t || '').replace(/[\r\n]+/g, ' ').replace(/,/g, ';').replace(/"/g, "'").replace(/\s+/g, ' ').trim().slice(0, n || 120);
const latin1 = s => String(s).replace(/[–—−]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x00-\xff]/g, '?');
function writeETL(P, et, rows) {
  const PROJ = NM(P.name), nTop = et.tops.length;
  const L = [`${PROJ}, ${et.name}, ${et.ie || ''}${et.transfer ? ', T' : ''} =`, '^WINVER2.1',
    `^PHASES 1 ${rows.length} 1 1 //# phases defined, max count sequences, view phase, initial phase idx`, 'PHASE_1 15625062 Phase 1',
    '^TOPTYPES', ['IE'].concat(et.tops.map(() => 'FT')).join(', '), '^TOPS', et.tops.map(t => t.name).join(', '), '^LOGIC 1         // initial phase, following are offset'];
  const W = String(nTop).length + 3; const cell = (k, d) => ((d === 1 ? '+' : d === -1 ? '-' : ' ') + (k + 1) + '.0').padStart(W);
  let prev = null;
  rows.forEach(r => { let first = 0; if (prev) { while (first < nTop && prev.decisions[first] === r.decisions[first]) first++; if (first >= nTop) first = nTop - 1; }
    const cells = []; for (let k = 0; k < nTop; k++) cells.push(k < first ? ' '.repeat(W) : cell(k, r.decisions[k])); L.push(cells.join(' ').replace(/\s+$/, '') || cell(0, 0)); prev = r; });
  L.push('^SEQUENCES 0             // offset from initial phase', 'N, Sequence Name, Y, End State, N, Frequency, N, Comments,');
  rows.forEach(r => L.push(`Y, ${txt(r.leaf.name, 48)}, Y, ${NM(r.leaf.es)}, Y, , Y, ${txt(r.leaf.comment)}${r.leaf.xfer ? ', T' : ', ,'}`));
  L.push('^ENDSEQUENCES   //Now postprocess end names', '^TOPDESC');
  [et.ieDesc || (P.events[et.ie] || {}).desc || 'Initiating Event'].concat(et.tops.map(t => t.desc || t.name)).forEach(d => { L.push('"' + txt(d) + '"'); L.push('!'); });
  const nodes = KS ? KS.eventTreeNodes(rows, nTop) : nodeNumbers(rows, nTop), subs = new Map();
  rows.forEach((r, i) => Object.entries(r.subs || {}).forEach(([k, ft]) => { k = +k; if (r.decisions[k] === 0 || NM(ft) === et.tops[k].name) return; subs.set(nodes[i][k + 1], et.tops[k].name + ' = ' + NM(ft)); }));
  if (subs.size) { L.push('^NODESUBS'); [...subs.entries()].sort((a, b) => a[0] - b[0]).forEach(([n, s]) => { L.push('NODEPOS ' + n, s, '!'); }); }
  L.push('^PARMS', '^EOS');
  return L;
}
function cutSetText(cs) { return cs.length ? cs.map((c, i) => (c.length ? c.join(' * ') : '<TRUE>') + (i < cs.length - 1 ? ' +' : ' .')) : ['.']; }
function writeMard(P, results) {
  const PROJ = NM(P.name), stamp = `* Written by JADES ${E.VERSION} on ${new Date().toISOString()}`, crlf = a => latin1(a.join('\r\n') + '\r\n');
  const F = {};
  F.FAD = [`${PROJ} , ${txt(P.desc)}`];
  F.FAA = [`${PROJ} , =`, '* Name , Mission , NewSum , Company , Location ,Typ, Design ,Vendr, Arch Eng , OpDate , QualDate, Alternate Name', `${PROJ} , ${fmt(P.mission || 24)}, , , , , , , , , , ${PROJ}`];
  if (P.text) F.FAT = [`${PROJ} =`, ...lines(P.text), '^EOS'];
  const evs = Object.values(P.events).sort((a, b) => a.name.localeCompare(b.name));
  F.BED = [stamp, `${PROJ} =`, '* Name, Description, Project', ...evs.map(e => `${e.name.padEnd(24)}, ${txt(e.desc)}, ${PROJ}`)];
  F.BEI = [stamp, '* Name,FdT,UdC,UdT,UdValue,Prob,Lambda,Tau,Mission,Init,PF,UdValue2,Calc_Prob,Freq,Model_Type,Phase_Type,Project', `${PROJ} =`];
  const ctx = { mission: P.mission, hazardG: E.hazardG(P) };
  ctx.events = P.events;
  // SPAR-H events with a JADES worksheet are written as probabilities (the worksheet is in PROJ.JADES); other X events keep X
  const beiLine = (e, d, mt) => { let calc = d.calc; if (calc === 'X' && e.sparh) calc = '1'; const cp = E.eventProb(Object.assign({}, e, d), ctx);
    return [e.name.padEnd(24), calc, e.udC || ' ', d.udT || ' ', fmt(d.udV), fmt(calc === '3' ? 0 : (calc === '1' && d.calc === 'X' ? cp : d.prob)), fmt(d.lambda), fmt(d.tau), fmt(d.mission), e.init ? 'I' : ' ', (d.pf || ' '), fmt(d.udV2), fmt(cp), e.init ? 'Y' : '', mt, 'CD', PROJ].join(','); };
  evs.forEach(e => { F.BEI.push(beiLine(e, e, e.modelType || 'RANDOM')); Object.entries(e.mt || {}).forEach(([mt, d]) => F.BEI.push(beiLine(e, Object.assign({}, e, d), mt))); });
  // attributes, compound events, RASP CCF events
  const withAttrs = evs.filter(e => (e.attrs && Object.keys(e.attrs).length) || e.beaRaw || e.isTemplate || e.template);
  const tf = a => a.map(x => x ? 'T' : 'F');
  if (withAttrs.length) { F.BEA = [stamp, `${PROJ} =`, '* Name, AltName, Typ, Sys, Fail, Loc, CompId, Train, Attributes (1-32), Is Template, Template Name, Use Template Flags (1-32), Project'];
    withAttrs.forEach(e => { const a = e.attrs || {}; const r0 = e.beaRaw && e.beaRaw.length >= 66 ? e.beaRaw : new Array(32).fill('N').concat(['', ''], new Array(32).fill('F'));
      const raw = r0.slice(0, 32).concat([e.isTemplate ? 'Y' : 'N', e.template || ''], e.isTemplate ? tf(e.tplAttr || E.tplDefaultAttr()) : r0.slice(34, 66));
      F.BEA.push([e.name, a.alt || '', a.typ || '', a.sys || '', a.fail || '', a.loc || '', a.compId || '', a.train || ''].concat(raw, [PROJ]).join(', ')); }); }
  const comp = evs.filter(e => e.calc === 'C' && e.compound), convs = evs.filter(e => e.calc === 'O' && e.sapConv && !e.conv);
  if (comp.length || convs.length) { F.BEC = [stamp, `${PROJ} =`, '* Name , tTypeName, COM, DLL Name, Proc Name, ModelType, PhaseType, Project', '* "consts", params, ...'];
    convs.forEach(e => { const c = e.sapConv, ev18 = (c.events || []).slice(0, 18); while (ev18.length < 18) ev18.push(''); F.BEC.push(`${e.name} , 0, COM, 0, , RANDOM, CD, ${PROJ}`); F.BEC.push(ev18.join(', ') + `, "${c.k || 1}", ${c.recovery || ''}`); F.BEC.push('^EOS'); });
    comp.forEach(e => { const c = e.compound; F.BEC.push(`${e.name} , 0, COM, ${c.lib || ''}, ${c.proc || ''}, RANDOM, CD, ${PROJ}`); F.BEC.push([`"${(c.consts || []).map(x => fmt(x)).join(' ')}"`].concat(c.params || []).join(', ')); F.BEC.push('^EOS'); }); }
  const rasp = evs.filter(e => E.CCF_TYPES.has(e.calc) && e.ccf);
  if (rasp.length) { F.BER = [stamp, `${PROJ} =`, '* Name , Type, Model, Staggered, Separator, Detail Lev, Fail Criteria, Analysis Type , Phase Type, Project'];
    rasp.forEach(e => { const c = e.ccf; F.BER.push(`${e.name} , ${e.calc}, ${c.model === 'MGL' ? 'MGL' : c.model === 'BETA' ? 'Beta' : 'Alpha'}, ${c.staggered ? 'Yes' : 'No'}, ${c.sep || '-'}, ${c.detail || 'Rolled'}, ${c.k || c.members.length}, RANDOM , CD, ${PROJ}`);
      F.BER.push('^FailEVs'); c.members.forEach((m, i) => F.BER.push(`${String.fromCharCode(65 + i)}, ${m}`)); F.BER.push('', '^FactorEVs', (c.factors || []).join(', '), '^EOS'); }); }
  if ((P.modelTypes || []).length > 1) F.MTD = [`${PROJ} =`, '* Num, Name, Suffix, Color, Description', ...P.modelTypes.map((m, i) => `${i + 1}, ${m.name}, ${m.id || m.name.slice(0, 3)}, ${m.color || ''}, ${txt(m.desc)}`)];
  const hs = Object.entries(P.histograms || {}).map(([k, x]) => Object.assign({}, x, { name: x.name || k })).sort((a, b) => a.name.localeCompare(b.name));
  if (hs.length) { F.HID = [`${PROJ} =`, '* Name, Type, Subtype, Description', ...hs.map(x => `${x.name}, ${x.type || 'H'}, ${x.subtype || ''}, ${txt(x.desc)}`)];
    F.HII = []; hs.forEach(x => { F.HII.push(`${PROJ}, ${x.name} =`, `${x.type || 'H'}, ${x.subtype || ''}, ${fmt(x.start || 0)}`, ...(x.bins || []).map(b => `${fmt(b[0])}, ${fmt(b[1])}`), '^EOS'); }); }
  const graded = evs.filter(e => e.grade); if (graded.length) F.BEG = [`${PROJ} =`, '* Name, Grade, Project', ...graded.map(e => `${e.name}, ${e.grade}, ${PROJ}`)];
  const ben = []; evs.forEach(e => { if (e.notes) { ben.push(`${PROJ}, ${e.name}=`, ...lines(e.notes), '^EOS'); } }); if (ben.length) F.BEN = ben;
  const fts = Object.values(P.faultTrees).sort((a, b) => a.name.localeCompare(b.name));
  F.FTD = [stamp, `${PROJ} =`, '* Name, Description, SubTree Flag, Alternate Name, Project', ...fts.map(t => `${t.name.padEnd(24)}, ${txt(t.desc)}, ${t.sub ? 'S' : ''}, , ${PROJ}`)];
  F.FTL = []; F.GTD = [stamp, `${PROJ} =`, '* Name, Description, Alternate Description, Project']; const gd = new Set();
  fts.forEach(t => {
    F.FTL.push(`${PROJ}, ${t.name} =`);
    const names = Object.keys(t.gates); const order = [t.name].concat(names.filter(n => n !== t.name));
    order.forEach(g => { const d = t.gates[g]; if (!d) return; const type = d.type === 'NM' ? `${d.k || 1}/${d.inputs.length}` : d.type;
      F.FTL.push(d.type === 'TRAN' ? `${g.padEnd(24)} TRAN` : `${g.padEnd(24)} ${type} ${d.inputs.join(' ')}`);
      if (d.type !== 'TRAN' && !gd.has(g)) { gd.add(g); F.GTD.push(`${g.padEnd(24)}, ${txt(d.desc)}, , ${PROJ}`); } });
    F.FTL.push('^EOS');
  });
  const ftt = []; fts.forEach(t => { if (t.text) ftt.push(`${PROJ}, ${t.name} =`, ...lines(t.text), '^EOS'); }); if (ftt.length) F.FTT = ftt;
  const ets = Object.values(P.eventTrees).sort((a, b) => a.name.localeCompare(b.name));
  if (ets.length) {
    F.ETD = [stamp, `${PROJ} =`, '* Name, Description, Transfer Flag, Alternate, Project']; F.ETL = []; F.ETT = []; F.SQD = []; F.SQL = [];
    ets.forEach(et => {
      F.ETD.push(`${et.name.padEnd(24)}, ${txt(et.desc)}, ${et.transfer ? 'S' : ''}, , ${PROJ}`);
      const rows = E.sequencesOf(et); F.ETL.push(...writeETL(P, et, rows));
      if (et.text || et.flagSet) F.ETT.push(`${PROJ}, ${et.name} =`, ...(et.flagSet ? [`* JADES FLAGSET = ${et.flagSet}`] : []), ...lines(et.text || ''), '^EOS');
      if (!et.transfer) {
        const seqs = E.linkEventTree(P, et.name);
        F.SQD.push(`${PROJ}, ${et.name} =`, ...seqs.map(s => `${s.name}, ${txt(s.comment)}`), '^EOS');
        seqs.forEach(s => F.SQL.push(`${PROJ}, ${et.name}, ${s.name} =`, s.logic.filter(l => base(l) !== et.ie).join(' ') + ' .', '^EOS'));
      }
    });
    if (!F.ETT.length) delete F.ETT;
  }
  const ess = Object.values(P.endStates).sort((a, b) => a.name.localeCompare(b.name));
  if (ess.length) { F.ESD = [`${PROJ} =`, ...ess.map(e => `${e.name.padEnd(24)}, ${txt(e.desc)}`)]; const est = []; ess.forEach(e => { if (e.notes) est.push(`${PROJ}, ${e.name} =`, ...lines(e.notes), '^EOS'); }); if (est.length) F.EST = est; }
  const css = Object.values(P.changeSets).sort((a, b) => a.name.localeCompare(b.name));
  if (css.length) {
    F.CSA = [`${PROJ} =`, '* Name, AltName, Type, SubType', ...css.map(c => `${c.name}, , ${c.type === 'F' ? 'F' : 'C'}, ${c.subType || ''}`), ...css.filter(c => c.marked).map(c => `* JADES MARKED ${c.name} ${+c.order || 0}`)];
    F.CSD = [`${PROJ} =`, ...css.map(c => `${c.name}, ${txt(c.desc)}`)];
    F.CSI = [];
    const v = s => [s.calc || '', s.udT || '', s.prob ?? '', s.lambda ?? '', s.tau ?? '', s.udV ?? '', '', s.mission ?? '', '', s.udV2 ?? ''].map(x => x === '' || x === undefined ? '' : (typeof x === 'number' ? fmt(x) : x)).join(',');
    css.forEach(c => {
      F.CSI.push(`${PROJ}, ${c.name}=`);
      if ((c.hier || []).length) F.CSI.push('^HIERARCHY', ...c.hier.map(NM));
      if ((c.singles || []).length) { F.CSI.push('^PROBABILITY', '* Eventname,calc,udT,prob,lambda,tau,udV,udC,mission,init,udV2'); c.singles.forEach(s => F.CSI.push(`${NM(s.event)},${v(s)}`)); }
      if ((c.classes || []).length) { F.CSI.push('^CLASS'); c.classes.forEach(s => { const m = k => s[k] || '*'; F.CSI.push(`${(s.mask || '*').toUpperCase()},*,${m('typ')},${m('compId')},${m('sys')},${m('loc')},${m('fail')},${m('train')},${s.initFilter || '*'}`, '* CLASS PROBABILITY HEADER', v(s)); }); }
      (c.singles || []).filter(s => s.pf !== undefined && s.pf !== '').forEach(s => F.CSI.push(`* JADES PF ${NM(s.event)} ${s.pf === '-' ? '-' : s.pf}`));
      F.CSI.push('^EOS');
    });
  }
  // results (cut sets) when solved
  // 0.3.32: the cut sets solved now and those read with the project and not solved again; headers as SAPHIRE writes them
  const ftc = [], sqc = [], esc = [];
  mergeStored(P, results).forEach(s => {
    const mt = s.mt || 'RANDOM/CD', body = ['=', ...cutSetText(s.cutSets), '^EOS'];
    if (s.kind === 'ft') ftc.push('* Version = 2', `${PROJ}, ${s.name},${mt}`, ...body);
    else if (s.kind === 'seq') sqc.push('* Version = 2', `${PROJ}, ${s.tree}, ${s.seq},${mt}`, ...body);
    else esc.push('* Version = 2', `${PROJ}, ${s.name},${mt}`, ...body); });
  if (ftc.length) F.FTC = ftc; if (sqc.length) F.SQC = sqc; if (esc.length) F.ESC = esc;
  // rules
  const rl = P.rules || {};
  const proj = (ext, text) => { if (text && String(text).trim()) F[ext] = [`${PROJ} =`, ...lines(text)]; };
  proj('FAS', rl.ftPost); proj('FAY', rl.etPost); proj('FAL', rl.link); proj('FAP', rl.part);
  const per = (ext, coll, key) => { const L = []; Object.values(P[coll] || {}).sort((a, b) => a.name.localeCompare(b.name)).forEach(t => { if (t[key] && String(t[key]).trim()) L.push(`${PROJ}, ${t.name} =`, ...lines(t[key]), '^EOS'); }); if (L.length) F[ext] = L; };
  per('FTY', 'faultTrees', 'post'); per('ETY', 'eventTrees', 'post'); per('ETR', 'eventTrees', 'link'); per('ETP', 'eventTrees', 'part');
  const sq = (ext, key) => { const L = []; Object.entries(P.seqRules || {}).sort().forEach(([k, r]) => { if (r[key] && String(r[key]).trim()) { const [t, n] = k.split('|'); L.push(`${PROJ}, ${t}, ${n} =`, ...lines(r[key]), '^EOS'); } }); if (L.length) F[ext] = L; };
  sq('SQY', 'post'); sq('SQP', 'part');
  // .FTA: kept as read, with each tree's "Def Flags" field set to its current flag set
  if (P.extraFiles && P.extraFiles.FTA) F.FTA = String(P.extraFiles.FTA).split(/\r?\n/).map(l => {
    if (!l.trim() || /^\s*\*/.test(l) || /=\s*$/.test(l)) return l; const parts = l.split(','); const t = P.faultTrees[NM(parts[0])]; if (!t || parts.length <= 22) return l;
    const cur = parts[21].trim(), want = t.flagSet || ''; if (NM(cur) === want || (!want && !cur)) return l; parts[21] = ' ' + want.padEnd(Math.max(want.length, parts[21].length - 1)); return parts.join(','); });
  if (F.FTA) while (F.FTA.length && !F.FTA[F.FTA.length - 1].trim()) F.FTA.pop();
  // .BEMT: kept as read, with the RANDOM rows of template events carrying their current data flags (rows added if missing)
  { const tpls = evs.filter(e => e.isTemplate);
    const row = e => `${e.name.padEnd(48)}, ${''.padEnd(48)}, ${tf(e.tplData || E.tplDefaultData()).join(', ')}, ${'RANDOM'.padEnd(48)}, ${'CD'.padEnd(48)}, ${PROJ}`;
    if (P.extraFiles && P.extraFiles.BEMT) { const done = new Set();
      const L = String(P.extraFiles.BEMT).split(/\r?\n/).map(l => { if (!l.trim() || /^\s*\*/.test(l) || /=\s*$/.test(l)) return l; const f = splitFields(l); const e = P.events[NM(f[0])]; if (e && e.isTemplate && /^RANDOM$/i.test(f[34] || '')) { done.add(e.name); return row(e); } return l; });
      while (L.length && !L[L.length - 1].trim()) L.pop(); tpls.filter(e => !done.has(e.name)).forEach(e => L.push(row(e))); F.BEMT = L;
    } else if (tpls.length) F.BEMT = ['*Saphire 8.2.12', `${PROJ} =`, '*  Name ,Template Name ,Use TemplateFlags (1-32), ModelType, PhaseType, Project', ...tpls.map(row)]; }
  const out = {}, SUBS = PROJ + '_Subs', index = [];
  // MAR-D files JADES does not read, written back as they were
  Object.entries(P.extraFiles || {}).forEach(([ext, text]) => { if (!F[ext]) { out[`${SUBS}/${PROJ}.${ext}`] = latin1(text); index.push(`${SUBS}\\${PROJ}.${ext}`); } });
  // JADES's own data, at the root of the zip beside the .MARD index, so the subfolder holds only MAR-D files
  const J = { jades: E.VERSION, sparh: {}, leafFlagSets: [], assessments: P.assessments || [], ftFlagSets: {}, esGroups: P.esGroups || [] };
  evs.forEach(e => { if (e.calc === 'X' && e.sparh) J.sparh[e.name] = e.sparh; if (e.calc === 'O' && e.conv) (J.conv = J.conv || {})[e.name] = e.conv; });
  if (P.hazard) J.hazard = P.hazard;
  if (P.raspFlagCcf) J.raspFlagCcf = true;
  if (P.trunc) J.trunc = P.trunc;   // truncation settings (0.3.14)
  Object.values(P.faultTrees).forEach(t => { if (+t.trunc > 0) (J.ftTrunc = J.ftTrunc || {})[t.name] = +t.trunc; });
  Object.values(P.eventTrees).forEach(t => { if (+t.trunc > 0) (J.etTrunc = J.etTrunc || {})[t.name] = +t.trunc; });
  evs.forEach(e => { if (e.ccf && Array.isArray(e.ccf.dirichlet)) (J.ccfDirichlet = J.ccfDirichlet || {})[e.name] = e.ccf.dirichlet; });   // 0.3.11
  if (P.report) J.report = P.report;
  { const L = {}; [['BE', 'events'], ['FT', 'faultTrees'], ['ET', 'eventTrees'], ['ES', 'endStates'], ['CS', 'changeSets']].forEach(([k, c]) => { const n = Object.values(P[c] || {}).filter(x => x.locked).map(x => x.name); if (n.length) L[k] = n; }); if (Object.keys(L).length) J.locked = L; }
  evs.forEach(e => { if (e.tplOver && e.tplOver.length) (J.tplOver = J.tplOver || {})[e.name] = e.tplOver; if (e.isTemplate && (e.tplData || e.tplAttr)) (J.tplFlags = J.tplFlags || {})[e.name] = { data: e.tplData, attr: e.tplAttr }; });
  Object.values(P.eventTrees).forEach(et => E.sequencesOf(et).forEach((s, i) => { if (s.leaf.flagSet) J.leafFlagSets.push({ tree: et.name, index: i, flagSet: s.leaf.flagSet }); }));
  Object.values(P.faultTrees).forEach(t => { if (t.flagSet) J.ftFlagSets[t.name] = t.flagSet; });
  out[`${PROJ}.JADES`] = JSON.stringify(J, null, 1);
  // review comments and status, at the root beside the index (not a MAR-D file)
  const RV = P.review || {}; if ((RV.comments || []).length || Object.keys(RV.status || {}).length) out[`${PROJ}.REVIEW`] = JSON.stringify({ jades: E.VERSION, comments: RV.comments || [], status: RV.status || {} }, null, 1);
  Object.entries(F).forEach(([ext, L]) => { out[`${SUBS}/${PROJ}.${ext}`] = crlf(L); index.push(`${SUBS}\\${PROJ}.${ext}`); });
  // project_name.MARD at the root lists every file in project_name_Subs, one per line, alphabetically (as SAPHIRE extracts)
  index.sort((a, b) => a.localeCompare(b));
  out[`${PROJ}.MARD`] = crlf(index);
  return { files: out, zipName: `${PROJ}.zip` };
}
const base = l => l[0] === '/' ? l.slice(1) : l;

return { readMard, writeMard, sections, nodeNumbers, splitFields, NM, EXTS, parseCutSets, mergeStored };
});
