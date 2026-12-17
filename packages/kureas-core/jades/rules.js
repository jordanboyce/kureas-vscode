/* JADES rules — SAPHIRE's rule language for event tree linkage rules, post-processing (recovery) rules and end state
 * partition rules. One parser; three ways to apply it.
 *   compile(text) -> { sections: [[rule...]], macros, errors: [{ line, msg }] }
 *   postProcess(cutSets, compiledList, ctx)  -> { cutSets, log, warnings }      (fault tree and sequence cut sets)
 *   partition(cutSets, compiledList, ctx)    -> { names: [endState per cut set], warnings }
 *   linkSequence(compiledList, ctx)          -> { subs, skip, endState, flags: { event: 'T'|'F'|'I' }, flagSets, transfers, lerf, warnings }
 * A search expression: names (with ? wildcards), /NAME (complement or success), ~X (not present), X * Y, X + Y, ( ),
 * always, init(IE), system(TOP), CurrentPart(ES), macros (NAME = expression ;).
 */
(function (root, factory) {
  const lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib; else root.JADES_RULES = lib;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

// ── Tokens ─────────────────────────────────────────────────────────────────
const KEYWORDS = new Set(['IF', 'THEN', 'ELSIF', 'ELSE', 'ENDIF', 'ALWAYS', 'END_RULE_SECTION']);
function tokenize(text) {
  const toks = [], errors = [];
  const src = String(text || '').replace(/\r/g, '').replace(/[“”]/g, '"');
  let i = 0, line = 1;
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (c === ' ' || c === '\t') { i++; continue; }
    if (c === '|') { while (i < src.length && src[i] !== '\n') i++; continue; }   // comment to the end of the line
    if (c === '"') { let j = i + 1; while (j < src.length && src[j] !== '"' && src[j] !== '\n') j++; toks.push({ t: 'str', v: src.slice(i + 1, j), line }); i = j + 1; continue; }
    if ('()*+~/=;,'.includes(c)) { toks.push({ t: c, line }); i++; continue; }
    const m = /^[^\s()*+~\/=;,|"]+/.exec(src.slice(i));
    if (m) { const v = m[0]; let V = v.toUpperCase(); if (V === 'ELSEIF') V = 'ELSIF'; toks.push({ t: 'id', v: V, raw: v, line }); i += v.length; continue; }
    errors.push({ line, msg: `Unexpected character "${c}".` }); i++;
  }
  return { toks, errors };
}

// ── Parser ─────────────────────────────────────────────────────────────────
function compile(text) {
  const { toks, errors } = tokenize(text);
  let p = 0;
  const peek = (k = 0) => toks[p + k] || { t: 'eof', line: toks.length ? toks[toks.length - 1].line : 1 };
  const isKw = (tok, kw) => tok.t === 'id' && tok.v === kw;
  const fail = (msg, tok) => { throw Object.assign(new Error(msg), { line: (tok || peek()).line }); };
  const expect = (t, what) => { const k = peek(); if (k.t !== t) fail(`Expected ${what || t} but found ${k.t === 'id' ? k.raw : k.t === 'str' ? '"' + k.v + '"' : k.t}.`, k); p++; return k; };
  // expression
  const parseOr = () => { let a = parseAnd(); while (peek().t === '+') { p++; a = { op: 'or', a, b: parseAnd() }; } return a; };
  const parseAnd = () => { let a = parseUnary(); while (peek().t === '*') { p++; a = { op: 'and', a, b: parseUnary() }; } return a; };
  const parseUnary = () => {
    const k = peek();
    if (k.t === '~') { p++; return { op: 'not', a: parseUnary() }; }
    if (k.t === '/') { p++; const n = peek(); if (n.t === '(') fail('A complement (/) applies to a name, not to a group; use ~ for "not present".', n); const at = parseAtom(); if (at.op !== 'name') fail('A complement (/) applies to an event or top name.', n); return { op: 'name', name: '/' + at.name }; }
    return parseAtom();
  };
  const parseAtom = () => {
    const k = peek();
    if (k.t === '(') { p++; const e = parseOr(); expect(')', 'a closing parenthesis'); return e; }
    if (k.t === 'str') { p++; return { op: 'name', name: k.v.toUpperCase() }; }
    if (k.t !== 'id' || ['IF', 'THEN', 'ELSIF', 'ELSE', 'ENDIF'].includes(k.v)) fail(`Expected a search term but found ${k.t === 'id' ? k.raw : k.t}.`, k);
    p++;
    if (k.v === 'ALWAYS') return { op: 'always' };
    if (['CONVOLVE_CUT_SETS', 'INVALIDRASP_XPRODUCT'].includes(k.v)) return { op: 'special', name: k.v };
    if (peek().t === '(' && ['INIT', 'SYSTEM', 'CURRENTPART'].includes(k.v)) { p++; const a = peek(); let arg = ''; if (a.t === 'id' || a.t === 'str') { arg = (a.v || '').toUpperCase(); p++; } else fail(`${k.raw}( ) needs a name.`, a); expect(')', 'a closing parenthesis'); return { op: k.v.toLowerCase(), name: arg }; }
    return { op: 'name', name: k.v };
  };
  // actions
  const parseArgs = () => { expect('(', 'an opening parenthesis'); const out = []; while (peek().t !== ')') { const a = peek(); if (a.t === 'id' || a.t === 'str') { out.push((a.v || '').toUpperCase()); p++; } else fail('Expected a name in the list.', a); if (peek().t === ',') p++; else if (peek().t !== ')') fail('Expected , or ) in the list.'); } p++; return out; };
  const parseTarget = () => {   // left side: NAME, /NAME, NAME[n], fn(NAME)
    const k = peek();
    if (k.t === '/') { p++; const n = expect('id', 'a top event name'); return { kind: 'branch', top: n.v, success: true }; }
    const n = expect('id', 'a keyword or name');
    if (peek().t === '(') { const args = parseArgs(); return { kind: 'fn', fn: n.v, args }; }
    const mb = /^(.+)\[(\d+)\]$/.exec(n.v); if (mb) return { kind: 'branch', top: mb[1], index: +mb[2] };
    return { kind: 'name', name: n.v };
  };
  const parseValue = () => {
    const k = peek();
    if (k.t === 'str') { p++; return { kind: 'str', v: k.v }; }
    if (k.t === '/') { p++; const n = expect('id', 'a name'); return { kind: 'name', v: '/' + n.v }; }
    const n = expect('id', 'a value');
    if (peek().t === '(') return { kind: 'fn', fn: n.v, args: parseArgs() };
    return { kind: 'name', v: n.v };
  };
  const parseActions = (stops) => {
    const acts = [];
    while (true) {
      const k = peek();
      if (k.t === 'eof') fail('The rule ends without endif.', k);
      if (k.t === 'id' && stops.includes(k.v)) return acts;
      if (isKw(k, 'IF')) { acts.push({ kind: 'if', rule: parseIf() }); continue; }
      if (k.t === ';') { p++; continue; }
      // keyword actions without "="
      if (k.t === 'id' && peek(1).t === ';' ) { p += 2; acts.push({ kind: 'word', word: k.v, line: k.line }); continue; }
      const target = parseTarget();
      if (peek().t !== '=') { if (target.kind === 'name') { acts.push({ kind: 'word', word: target.name, line: k.line }); if (peek().t === ';') p++; else if (!(peek().t === 'id' && stops.includes(peek().v))) fail(`Expected ; after ${target.name}.`); continue; } fail('Expected = in the assignment.'); }
      p++;
      const value = parseValue();
      if (peek().t !== ';') fail('Each action line ends with a semicolon.', toks[p - 1] || peek()); p++;
      acts.push({ kind: 'set', target, value, line: k.line });
    }
  };
  const parseIf = () => {
    const line = peek().line; expect('id'); const branches = [];
    let cond = parseOr(); if (!isKw(peek(), 'THEN')) fail('Expected then after the search criteria.'); p++;
    branches.push({ cond, acts: parseActions(['ELSIF', 'ELSE', 'ENDIF']) });
    while (isKw(peek(), 'ELSIF')) { p++; cond = parseOr(); if (!isKw(peek(), 'THEN')) fail('Expected then after elsif criteria.'); p++; branches.push({ cond, acts: parseActions(['ELSIF', 'ELSE', 'ENDIF']) }); }
    if (isKw(peek(), 'ELSE')) { p++; branches.push({ cond: null, acts: parseActions(['ENDIF']) }); }
    if (!isKw(peek(), 'ENDIF')) fail('Expected endif.'); p++;
    if (peek().t === ';') p++;
    return { branches, line };
  };
  const sections = [[]], macros = {};
  while (peek().t !== 'eof') {
    const k = peek();
    try {
      if (isKw(k, 'END_RULE_SECTION')) { p++; if (peek().t === ';') p++; sections.push([]); continue; }
      if (isKw(k, 'IF')) { sections[sections.length - 1].push(parseIf()); continue; }
      if (k.t === 'id' && peek(1).t === '(' && !['INIT', 'SYSTEM', 'CURRENTPART'].includes(k.v)) {   // a statement outside any rule: VarNum(LerfFactor) = 0.0;
        const target = parseTarget(); if (peek().t !== '=') fail('Expected = in the assignment.'); p++; const value = parseValue(); if (peek().t === ';') p++; else fail('Each action line ends with a semicolon.', toks[p - 1] || peek());
        sections[sections.length - 1].push({ branches: [{ cond: { op: 'always' }, acts: [{ kind: 'set', target, value, line: k.line }] }], line: k.line }); continue;
      }
      if (k.t === 'id' && peek(1).t === '=') { p += 2; macros[k.v] = parseOr(); if (peek().t !== ';') fail(`The macro ${k.raw} must end with a semicolon.`); p++; continue; }
      if (k.t === ';') { p++; continue; }
      fail(`Expected if, a macro (NAME = …;) or End_Rule_Section, but found ${k.t === 'id' ? k.raw : k.t}.`, k);
    } catch (e) {
      errors.push({ line: e.line || k.line, msg: e.message });
      // recover: skip to the next endif or the next line's if
      while (peek().t !== 'eof' && !isKw(peek(), 'ENDIF')) p++;
      if (isKw(peek(), 'ENDIF')) p++;
    }
  }
  // macro references that are never defined are reported when used; check cycles
  return { sections, macros, errors, empty: !toks.length };
}

// ── Evaluation ─────────────────────────────────────────────────────────────
function wild(pattern) { return /[?%]/.test(pattern) ? new RegExp('^' + pattern.replace(/[.+^${}()|[\]\\*]/g, '\\$&').replace(/\?/g, '.').replace(/%/g, '.*') + '$') : null; }
function evalExpr(e, ctx, macros, depth) {
  if (!e) return true;
  if ((depth || 0) > 40) throw new Error('Macro nesting is too deep (a macro that refers to itself?).');
  switch (e.op) {
    case 'always': return true;
    case 'or': return evalExpr(e.a, ctx, macros, depth) || evalExpr(e.b, ctx, macros, depth);
    case 'and': return evalExpr(e.a, ctx, macros, depth) && evalExpr(e.b, ctx, macros, depth);
    case 'not': return !evalExpr(e.a, ctx, macros, depth);
    case 'init': return ctx.init(e.name);
    case 'system': return ctx.system(e.name);
    case 'currentpart': return ctx.part ? ctx.part(e.name) : false;
    case 'special':
      if (e.name === 'CONVOLVE_CUT_SETS' && ctx.convolve) return ctx.convolve().length > 0;
      if (ctx.warn) ctx.warn(`${e.name} is not supported in JADES; treated as false.`); return false;
    case 'name': {
      const neg = e.name[0] === '/'; const n = neg ? e.name.slice(1) : e.name;
      if (!neg && macros[n]) return evalExpr(macros[n], ctx, macros, (depth || 0) + 1);
      return ctx.has(e.name, wild(n));
    }
    default: return false;
  }
}
// Runs one rule (if / elsif / else) and collects its actions in order.
function runRule(rule, ctx, macros, out) {
  for (const br of rule.branches) {
    if (br.cond === null || evalExpr(br.cond, ctx, macros)) { for (const a of br.acts) { if (a.kind === 'if') runRule(a.rule, ctx, macros, out); else out.push(a); } return true; }
  }
  return false;
}
// One action as text, for traces: "AddEvent = REC", "DeleteRoot".
const actText = a => a.kind === 'word' ? a.word : (a.target.kind === 'name' ? a.target.name : a.target.kind === 'fn' ? a.target.fn + '(' + a.target.args.join(', ') + ')' : (a.target.success ? '/' : '') + a.target.top) + ' = ' + (a.value.kind === 'str' ? '"' + a.value.v + '"' : a.value.kind === 'fn' ? a.value.fn + '(' + a.value.args.join(', ') + ')' : a.value.v);
const valueName = v => v.kind === 'str' ? v.v.toUpperCase() : v.kind === 'name' ? v.v : (v.args && v.args[0]) || '';

// ── Post-processing ────────────────────────────────────────────────────────
// cutSets: [[literal...]] (sorted); ctx: { isInit(name), systems: Set (failed tops, or the fault tree), tree }.
// labels (optional, parallel to compiledList) name where each rule set comes from, for the traces: one list per output
// cut set of { label, line, actions, how: 'changed' | 'copy' | 'new' } (what the rules did to it).
function postProcess(cutSets, compiledList, ctx, labels) {
  const warnings = [], seen = new Set(), watched = []; let changed = 0, deleted = 0, added = 0;
  const warn = w => { if (!seen.has(w)) { seen.add(w); warnings.push(w); } };
  let list = cutSets.map(c => c.slice()), traces = cutSets.map(() => []);
  for (let ci = 0; ci < compiledList.length; ci++) {
    const comp = compiledList[ci];
    if (!comp || comp.empty) continue;
    const label = (labels && labels[ci]) || 'Rules';
    for (let si = 0; si < comp.sections.length; si++) {
      const section = comp.sections[si];
      if (!section.length) continue;
      const next = [], nextTr = [];
      for (let li = 0; li < list.length; li++) { const cs = list[li], tr0 = traces[li];
        const orig = new Set(cs);
        const has = (lit, re) => { if (!re) return orig.has(lit); const neg = lit[0] === '/'; for (const l of orig) { if ((l[0] === '/') !== neg) continue; if (re.test(neg ? l.slice(1) : l)) return true; } return false; };
        // SAPHIRE convolution: a convolution event (its members, k, recovery event) matches a cut set holding the
        // recovery event and exactly k of the members; Convolve_Cut_Sets is true when one does, AddConvolEvent adds them
        // (one per recovery event, the first by name. When two match, as GPWR's NR08HWR0 and NR08HWR1 for a cut set with
        // EPS-DGN-CF-FR and EPS-DGN-FR-SBO, they have the same value; SAPHIRE's pick between them follows no visible rule)
        let conv = null; const convolve = () => { if (conv) return conv; const by = new Map(); for (const c of (ctx.convols || []).slice().sort((a, b) => a.name < b.name ? -1 : 1)) if (!by.has(c.recovery) && orig.has(c.recovery) && c.events.filter(x => orig.has(x)).length === c.k) by.set(c.recovery, c.name); return (conv = [...by.values()]); };
        const ectx = { has, init: n => orig.has(n) && ctx.isInit(n), system: n => ctx.systems.has(n), warn, convolve };
        let target = new Set(cs), rootDeleted = false; const extras = [], exTr = []; let touched = false; const rootTr = [];
        for (const rule of section) {
          const acts = [];
          runRule(rule, ectx, comp.macros, acts);
          let cur = target, curTr = rootTr;   // each rule starts on the root; CopyRoot / NewCutset switch the target for the rest of the rule
          const where = `${label}${comp.sections.length > 1 ? ', section ' + (si + 1) : ''}, rule at line ${rule.line}`;
          if (acts.length) rootTr.push({ label: where, line: rule.line, actions: [], how: 'changed' });
          for (const a of acts) {
            touched = true;
            if (curTr.length) curTr[curTr.length - 1].actions.push(actText(a));
            if (a.kind === 'word') {
              if (a.word === 'DELETEROOT') rootDeleted = true;
              else if (a.word === 'COPYROOT' || a.word === 'COPYCUTSET') { cur = new Set(cs); extras.push(cur); curTr = [{ label: where, line: rule.line, actions: [], how: 'copy' }]; exTr.push(curTr); }
              else if (a.word === 'ADDCONVOLEVENT') { if (ctx.convols) convolve().forEach(n => cur.add(n)); else warn('AddConvolEvent: no convolution events in the project; ignored.'); }
              else if (a.word === 'NEWCUTSET') { cur = new Set(); extras.push(cur); curTr = [{ label: where, line: rule.line, actions: [], how: 'new' }]; exTr.push(curTr); }
              else warn(`Post-processing keyword ${a.word} is not supported in JADES; ignored.`);
              continue;
            }
            const key = a.target.kind === 'name' ? a.target.name : '';
            const v = valueName(a.value);
            if (key === 'ADDEVENT' || key === 'RECOVERY') cur.add(v);
            else if (key === 'DELETEEVENT') cur.delete(v);
            else warn(`Post-processing action ${key || a.target.fn || a.target.top} is not supported in JADES; ignored.`);
          }
        }
        if (touched) changed++;
        if (!rootDeleted) { next.push([...target].sort()); nextTr.push(tr0.concat(rootTr)); } else { deleted++; if (ctx.watch && cs.some(l => ctx.watch.has(l))) watched.push(cs); }
        extras.forEach((x, k) => { next.push([...x].sort()); nextTr.push((exTr[k][0].how === 'copy' ? tr0 : []).concat(exTr[k])); added++; });
      }
      list = next; traces = nextTr;
    }
  }
  // the same cut set once (its traces merged)
  const keys = new Map(), outL = [], outT = [];
  list.forEach((c, i) => { const k = c.join('\u0001'); if (keys.has(k)) { outT[keys.get(k)].push(...traces[i]); return; } keys.set(k, outL.length); outL.push(c); outT.push(traces[i].slice()); });
  return { cutSets: outL, traces: outT, warnings, log: { changed, deleted, added }, watched };
}

// ── Partition ──────────────────────────────────────────────────────────────
// names start as '' (no partition); "??-SBO" keeps the characters under ? and writes the rest.
function overlay(cur, pat) { const a = cur.split(''); for (let i = 0; i < pat.length; i++) { if (pat[i] === '?') { if (a[i] === undefined) a[i] = ' '; continue; } a[i] = pat[i]; } for (let i = 0; i < a.length; i++) if (a[i] === undefined) a[i] = ' '; return a.join(''); }
function partition(cutSets, compiledList, ctx, labels) {
  const warnings = [], seen = new Set(); const warn = w => { if (!seen.has(w)) { seen.add(w); warnings.push(w); } };
  const names = cutSets.map(() => ''), traces = cutSets.map(() => []); let global = null, globalTr = null;
  for (let ci = 0; ci < compiledList.length; ci++) {
    const comp = compiledList[ci];
    if (!comp || comp.empty) continue;
    const label = (labels && labels[ci]) || 'Rules';
    for (const section of comp.sections) for (const rule of section) {
      cutSets.forEach((cs, i) => {
        const orig = new Set(cs);
        const has = (lit, re) => { if (!re) return orig.has(lit); const neg = lit[0] === '/'; for (const l of orig) { if ((l[0] === '/') !== neg) continue; if (re.test(neg ? l.slice(1) : l)) return true; } return false; };
        const ectx = { has, init: n => orig.has(n) && ctx.isInit(n), system: n => ctx.systems.has(n), part: n => names[i].trim() === n, warn };
        const acts = []; runRule(rule, ectx, comp.macros, acts);
        for (const a of acts) {
          if (a.kind !== 'set' || a.target.kind !== 'name') { if (a.kind === 'word') warn(`Partition keyword ${a.word} is not supported in JADES; ignored.`); continue; }
          const v = a.value.kind === 'str' ? a.value.v : valueName(a.value);
          if (a.target.name === 'PARTITION') { names[i] = overlay(names[i], v.toUpperCase()); traces[i].push({ label: `${label}, rule at line ${rule.line}`, line: rule.line, actions: [actText(a)], result: names[i].trim() }); }
          else if (a.target.name === 'GLOBALPARTITION') { global = v.toUpperCase(); globalTr = { label: `${label}, rule at line ${rule.line}`, line: rule.line, actions: [actText(a)], result: global }; }
          else if (a.target.name === 'TRANSFER') warn('Partition keyword transfer (to a Level 2 tree) is not supported in JADES; ignored.');
          else warn(`Partition action ${a.target.name} is not supported in JADES; ignored.`);
        }
      });
    }
  }
  return { names: names.map(n => (global !== null ? global : n).trim()), traces: global !== null ? traces.map(() => [globalTr]) : traces, warnings };
}

// ── Linkage ────────────────────────────────────────────────────────────────
// ctx: { failed: Set of failed tops, success: Set of successful tops, ie, trees: Set of event trees on the path }.
// Returns the changes to make to this sequence; the first substitution for a branch wins (event tree rules come first).
function linkSequence(compiledList, ctx) {
  const out = { subs: {}, skip: false, endState: null, flags: {}, flagSets: [], transfers: {}, lerf: null, warnings: [] };
  const seen = new Set(); const warn = w => { if (!seen.has(w)) { seen.add(w); out.warnings.push(w); } };
  const has = (lit, re) => { const neg = lit[0] === '/'; const set = neg ? ctx.success : ctx.failed; const n = neg ? lit.slice(1) : lit; if (!re) return set.has(n) || (!neg && n === ctx.ie); for (const x of set) if (re.test(x)) return true; return !neg && ctx.ie && re.test(ctx.ie); };
  const ectx = { has, init: n => n === ctx.ie, system: n => ctx.failed.has(n), warn };
  for (const comp of compiledList) {
    if (!comp || comp.empty) continue;
    for (const section of comp.sections) for (const rule of section) {
      const acts = []; runRule(rule, ectx, comp.macros, acts);
      for (const a of acts) {
        if (a.kind === 'word') {
          if (a.word === 'SKIPSEQUENCE' || a.word === 'SKIPSYSTEM') out.skip = true;
          else warn(`Linkage keyword ${a.word} is not supported in JADES; ignored.`);
          continue;
        }
        const t = a.target, v = a.value;
        if (t.kind === 'branch' || t.kind === 'name') {
          const top = t.kind === 'branch' ? t.top : t.name;
          if (top === 'LERFFACTOR') { out.lerf = parseFloat(valueName(v)); continue; }
          if (t.index !== undefined) { warn(`Multiple-split branch ${top}[${t.index}] is not supported in JADES (binary branches only); ignored.`); continue; }
          const key = (t.success ? '/' : '') + top;
          if (v.kind === 'fn' && v.fn === 'SKIP') { if ((t.success ? ctx.success : ctx.failed).has(top)) out.skip = true; continue; }
          if (!(key in out.subs)) out.subs[key] = valueName(v);
          continue;
        }
        if (t.kind === 'fn' && t.fn === 'VARNUM' && String(t.args[0]).toUpperCase() === 'LERFFACTOR') { const x = parseFloat(valueName(v)); if (!isNaN(x)) out.lerf = x; continue; }   // VarNum(LerfFactor) = x
        if (t.kind === 'fn' && (t.fn === 'EVENTREE' || t.fn === 'SEQTRANSFER')) {
          const tree = t.args[0];
          if (v.kind === 'fn' && v.fn === 'ENDSTATE') { if (t.fn === 'EVENTREE' && ctx.trees.has(tree) && out.endState === null) out.endState = v.args[0]; continue; }
          if (v.kind === 'fn' && v.fn === 'EVENTREE') { if (!(tree in out.transfers)) out.transfers[tree] = { to: v.args[0], seq: t.fn === 'SEQTRANSFER' }; continue; }
          if (v.kind === 'fn' && ['TRUE', 'FALSE', 'IGNORE'].includes(v.fn)) { if (ctx.trees.has(tree) || t.fn === 'EVENTREE') v.args.forEach(e => { if (!(e in out.flags)) out.flags[e] = v.fn[0]; }); continue; }
          if (v.kind === 'fn' && v.fn === 'FLAG') { out.flagSets.push(v.args[0]); continue; }
        }
        warn(`Linkage action on line ${a.line} is not supported in JADES; ignored.`);
      }
    }
  }
  return out;
}

// Cut set filter for viewing ("slices"): a search expression, tested on each cut set.
// A slice also takes * as a wildcard for any run of characters where it cannot mean AND (0.3.26): at the end of a name
// (ACC*, ACC* + DG*) or at its start (*-FS). A * between two names is AND (A*B, A * B).
function sliceWild(t) {
  return String(t).replace(/([^\s()*+~\/=;,|"])\*(?=\s*($|[)+*]))/g, '$1%').replace(/(^\s*|[(+~\/]\s*)\*(?=[^\s()*+~\/=;,|"])/g, '$1%');
}
function filterCutSets(cutSets, exprText, ctx) {
  if (!String(exprText || '').trim()) return { indexes: cutSets.map((_, i) => i) };
  const c = compile('if ' + sliceWild(exprText) + ' then keep; endif');
  if (c.errors.length) return { error: c.errors[0].msg.replace(/ but found THEN\.$/i, ' at the end.') + ' Use ? or * as wildcards (ACC*), * or + between names (A * B, A + B), and ~ for not.' };
  const rule = c.sections[0][0]; const keep = [];
  cutSets.forEach((cs, i) => { const orig = new Set(cs); const has = (lit, re) => { if (!re) return orig.has(lit); const neg = lit[0] === '/'; for (const l of orig) { if ((l[0] === '/') !== neg) continue; if (re.test(neg ? l.slice(1) : l)) return true; } return false; };
    if (evalExpr(rule.branches[0].cond, { has, init: n => orig.has(n) && ctx.isInit(n), system: n => ctx.systems.has(n) }, c.macros)) keep.push(i); });
  return { indexes: keep };
}

// ── Checking rules before they run (0.3.3) ─────────────────────────────────
// lint(text, kind, known) -> [{ line, sev: 'error' | 'warn', msg }]. kind: 'link' | 'post' | 'part'. known: { names: Set of every
// event, gate, fault tree, top, event tree, end state and flag set name }. Errors stop the rules compiling; warnings are
// what would be ignored, or never match, when the rules are applied.
const ACTION_WORDS = { post: ['ADDEVENT', 'DELETEEVENT', 'RECOVERY', 'NEWCUTSET', 'DELETEROOT', 'COPYROOT', 'COPYCUTSET', 'CURRENTPART'],
  part: ['PARTITION', 'GLOBALPARTITION', 'CURRENTPART'],
  link: ['EVENTREE', 'ENDSTATE', 'SKIP', 'SKIPSEQUENCE', 'SKIPSYSTEM', 'SEQTRANSFER', 'TRUE', 'FALSE', 'IGNORE', 'FLAG', 'LERFFACTOR'] };
const FUNCS = new Set(['INIT', 'SYSTEM', 'CURRENTPART', 'EVENTREE', 'ENDSTATE', 'TRUE', 'FALSE', 'IGNORE', 'FLAG', 'SKIP']);
function lint(text, kind, known) {
  const out = [], c = compile(text);
  c.errors.forEach(e => out.push({ line: e.line, sev: 'error', msg: e.msg }));
  const names = (known && known.names) || null, macros = new Set(Object.keys(c.macros));
  const wild = n => /[?*]/.test(n);
  const isKnown = n => { n = String(n).replace(/^\//, ''); return !names || wild(n) || names.has(n) || macros.has(n) || /^[0-9.]+(E[-+]?[0-9]+)?$/.test(n); };
  const seen = new Set(), add = (line, sev, msg) => { const k = line + msg; if (!seen.has(k)) { seen.add(k); out.push({ line, sev, msg }); } };
  // names in the search criteria (between if/elsif and then, and in macros)
  const { toks } = tokenize(text);
  let inCond = false;
  for (let i = 0; i < toks.length; i++) {
    const k = toks[i];
    if (k.t === 'id' && (k.v === 'IF' || k.v === 'ELSIF')) { inCond = true; continue; }
    if (k.t === 'id' && k.v === 'THEN') { inCond = false; continue; }
    const macroDef = k.t === 'id' && toks[i + 1] && toks[i + 1].t === '=' && macros.has(k.v) && (!toks[i - 1] || toks[i - 1].t === ';');
    if (macroDef) { let j = i + 2; while (j < toks.length && toks[j].t !== ';') { const m = toks[j]; if (m.t === 'id' && !(toks[j + 1] && toks[j + 1].t === '(') && !isKnown(m.v)) add(m.line, 'warn', `${m.raw} is not an event, gate or top in the project; the macro never matches it.`); j++; } i = j; continue; }
    if (!inCond || k.t !== 'id') continue;
    if (KEYWORDS.has(k.v) || FUNCS.has(k.v) || (toks[i + 1] && toks[i + 1].t === '(') || (toks[i - 1] && toks[i - 1].t === '(' && toks[i - 2] && toks[i - 2].t === 'id' && FUNCS.has(toks[i - 2].v))) continue;
    if (k.v === 'CONVOLVE_CUT_SETS') continue;
    if (k.v === 'INVALIDRASP_XPRODUCT') { add(k.line, 'warn', `${k.raw} is not supported in JADES; it is treated as false.`); continue; }
    if (!isKnown(k.v)) add(k.line, 'warn', `${k.raw} is not an event, gate or top in the project; this condition never matches it.`);
  }
  // actions
  const words = ACTION_WORDS[kind] || [];
  const walk = acts => acts.forEach(a => {
    if (a.kind === 'if') { a.rule.branches.forEach(b => walk(b.acts)); return; }
    if (a.kind === 'word' && a.word === 'ADDCONVOLEVENT') return;
    if (a.kind === 'word') { if (!words.includes(a.word) && !(kind === 'post' && a.word === 'KEEP')) add(a.line, 'warn', `${a.word} is not a ${kind === 'link' ? 'linkage' : kind === 'part' ? 'partition' : 'post-processing'} action JADES knows; it is ignored.`); return; }
    if (a.kind !== 'set') return;
    const t = a.target, v = a.value;
    if (t.kind === 'branch' && t.index !== undefined) add(a.line, 'warn', `Multiple-split branch ${t.top}[${t.index}] is not supported in JADES (binary branches only); it is ignored.`);
    if (t.kind === 'name') {
      if (kind === 'part' && t.name === 'TRANSFER') add(a.line, 'warn', 'Partition transfer (to a Level 2 tree) is not supported in JADES; it is ignored.');
      else if (kind === 'link') { if (!words.includes(t.name) && !isKnown(t.name)) add(a.line, 'warn', `${t.name} is not a top event, fault tree or linkage action; the substitution does nothing.`); }
      else if (!words.includes(t.name)) add(a.line, 'warn', `${t.name} is not a ${kind === 'part' ? 'partition' : 'post-processing'} action JADES knows; it is ignored.`);
    }
    if (t.kind === 'fn' && t.fn === 'VARNUM') { add(a.line, 'warn', `VarNum(${(t.args || []).join(', ')}) sets a SAPHIRE variable${/LERF/i.test((t.args || []).join()) ? ' (the LERF factor)' : ''}; JADES does not use it.`); return; }
    if (t.kind === 'fn') (t.args || []).forEach(n => { if (!isKnown(n)) add(a.line, 'warn', `${n} is not in the project.`); });
    if (v && v.kind === 'name' && !isKnown(v.v)) add(a.line, 'warn', `${v.v.replace(/^\//, '')} is not ${kind === 'part' ? 'an end state' : kind === 'link' ? 'a fault tree, event tree or end state' : 'an event'} in the project.`);
    if (v && v.kind === 'fn') (v.args || []).forEach(n => { if (!isKnown(n)) add(a.line, 'warn', `${n} is not in the project.`); });
  });
  c.sections.forEach(sec => sec.forEach(r => r.branches.forEach(b => walk(b.acts))));
  return out.sort((x, y) => x.line - y.line || (x.sev === 'error' ? -1 : 1));
}

return { compile, postProcess, partition, linkSequence, filterCutSets, evalExpr, tokenize, lint };
});
