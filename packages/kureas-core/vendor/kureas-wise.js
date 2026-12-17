/* KUREAS-WISE BEGIN */
/* KUREAS-WISE
 * The What-If Script Environment of PROJECT (PROJECT only).
 * Shared block: kept once in src/shared/kureas-wise.js; every module that carries it names it in its module.json.
 * Copyright (c) 2025-2026 Curtis Lee Smith and Aalo Atomics, Inc
 * MIT License (see LICENSE)
 */

/* KUREAS-WISE: the What-If Script Environment of KUREAS-PROJECT (Project Evaluation).
 * MIT License. Copyright (c) 2026 Curtis Lee Smith and Claude.ai.
 *
 * A WISE script runs against the open project without changing it. Every change a script makes (SET, SCALE, FAIL, USE SCRIPT,
 * REDEFINE...) is a delta of a what-if case; a case's model is the project model with its deltas applied to a copy. Solves go to
 * the module that owns the model (KUREAS-SYS for systems, KUREAS-SEQ for initiating events) through the KUREAS-LINK command
 * 'evalSolve', so a WISE result is computed by the same code as the module's own windows. Each run gives an Evaluation Record:
 * the script and its hash, the revisions of the project records it read, the builds, the deltas of every case, and the hash of
 * every output, so a rerun on the same inputs can be checked output by output.
 *
 * The host (KUREAS-PROJECT, or a test harness) supplies: docJson(M), docInfo(M) -> { file, hash, revs }, solve(M, request) -> result,
 * versions() -> { PROJECT, SYS, ... }, account() -> { psn, name }, fmt(x) -> text, now() -> ISO text; for Prevention Analysis quant(request)
 * -> KUREAS-QUANT result (KUREAS-SYS evalSolve { quant }) and creditRules() -> the Library's credit rule sets.
 * 0.4.0: Top Event Prevention Analysis: PREVENT (level, grain EVENT / SSC / TEMPLATE, credit rules, ALWAYS, NEVER, PASSIVE, COST, RANK BY
 * COST / SWIM / SETONLY, POOL, BEST, LIST ALL), DISPOSITION SHORTFALL, CHECK PREVENTION (set-only, residual cut sets, importance), EVENTS()
 * and IES() selections, TABLE PREVENTION / PREVENTION SETS / SHORTFALL / CHECK, PLOT PREVENTION, SNAPSHOT 3D COLOR PREVENTION, the
 * report's Prevention Analysis section and the record's prevent[], dispositions[] and checks[]. Cut sets are solved fresh from the case's
 * model when PREVENT runs; the prevention tree (an AND of K-of-N gates) is solved by KUREAS-QUANT.
 * 0.3.2: hazards from the 3D scripts: FAIL HAZARD, HAZARDS(), HAZARDFREQ, HAZARDSSCS, HAZARDKIND; SNAPSHOT 3D ... HAZARD.
 * 0.3.1: SIMULATE 3D reads the engine's precomputed run by setting its clock (exact and fast, no real-time play); SNAPSHOT 3D AT TIME t
 * (the flow state at a simulated time); PEAKTIME(S, name, word).
 * 0.3.0: ADD SSC (a new SSC in a case, or a copy of one); FAIL SYSTEM and OUT_OF_SERVICE SYSTEM (a whole system unavailable);
 * MODE ... FOR MODULE / FOR IES (an operating state for one module while the others run in another); SOLVE IE in a case with
 * USE SCRIPT or REDEFINE (KUREAS-SYS 1.9.44 applies the scripts); REPORT FORMAT PPTX (PowerPoint, through KUREAS-REPORT).
 * 0.2.0: dates, SWEEP, SOLVE ... WITH UNCERTAINTY, TABLE COMPARE, risk level schemes (RISK LEVELS; presets NEI 18-04 LBE categories,
 * IMC 0609 SDP, NUMARC 93-01; the project's own), SCHEDULE / SOLVE SCHEDULE (configuration risk over a calendar), TABLE WINDOWS,
 * PLOT (importance, uncertainty, XY, schedule, 3D schedule, Gantt; SVG) and the changes each case makes (for the Cases view);
 * SNAPSHOT 3D (a picture of the case's 3D model, coloured by SSC probability, out-of-service SSCs grey), SIMULATE 3D (the 3D
 * flow engine run at a fast clock, its status lines sampled), SET 3D (a value in a 3D script), PLOT TIMESERIES.
 * Phase 1 (0.1.0): selections, SET / SCALE / FAIL / SET CCF / SET SETTING / SET IE FREQUENCY, USE SCRIPT, REDEFINE, BASE, CASE
 * (FROM, ATTRIBUTES), FOR EACH, LET, SOLVE SYSTEM / SOLVE IE / SOLVE FACILITY (WITH IMPORTANCE), TABLE, PRINT, ASSERT, REPORT
 * (Evaluation Report: preview, Markdown, HTML) and the Evaluation Record. */
(function (root) {
'use strict';
var VERSION = '0.1.9';

// ---------------------------------------------------------------------------------------------------------------- utilities
function hash(str) {   // cyrb53, hex (the project's hash)
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0, ch; i < str.length; i++) { ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}
function stable(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    return '{' + Object.keys(v).filter(function (k) { return v[k] !== undefined; }).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
}
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function WiseError(msg, line) { var e = new Error((line ? 'Line ' + line + ': ' : '') + msg); e.wiseLine = line || 0; e.wise = true; return e; }
function up(s) { return String(s == null ? '' : s).toUpperCase(); }

// ---------------------------------------------------------------------------------------------------------------- units
// Values are kept in base units: time in hours, rates per hour, length in metres, dose in rem, money in USD.
var UNIT = {
    time: { h: 1, hr: 1, hrs: 1, hour: 1, hours: 1, min: 1 / 60, s: 1 / 3600, d: 24, day: 24, days: 24, wk: 168, week: 168, weeks: 168, yr: 8760, y: 8760, year: 8760, years: 8760 },
    rate: { h: 1, hr: 1, hour: 1, d: 1 / 24, day: 1 / 24, yr: 1 / 8760, y: 1 / 8760, year: 1 / 8760 },
    length: { m: 1, cm: 0.01, mm: 0.001, ft: 0.3048, km: 1000, 'in': 0.0254 },
    dose: { rem: 1, mrem: 0.001, Sv: 100, mSv: 0.1 },
    money: { USD: 1, kUSD: 1e3, MUSD: 1e6 },
    none: { demand: 1 }
};
function Qty(v, dim, text) { this.v = v; this.dim = dim; this.text = text; }
Qty.prototype.valueOf = function () { return this.v; };
function num(x, what, line) {
    if (x instanceof Qty) return x.v;
    if (typeof x === 'number') return x;
    if (typeof x === 'boolean') return x ? 1 : 0;
    throw WiseError((what || 'A number') + ' is needed here, not ' + describe(x), line);
}
function describe(x) {
    if (x === null || x === undefined) return 'nothing';
    if (x instanceof Qty && x.dim === 'date') return 'the date ' + fmtDate(x.v);
    if (x instanceof Qty || typeof x === 'number') return 'the number ' + fmtNum(+x);
    if (typeof x === 'string') return 'the text "' + x + '"';
    if (Array.isArray(x)) return 'a list of ' + x.length;
    if (x.kind === 'sel') return 'a selection (' + x.label + ')';
    if (x.kind) return 'a ' + x.kind + ' result';
    return 'a value';
}
function fmtDate(ms, withTime) { var d = new Date(ms), z = function (x) { return String(x).padStart(2, '0'); }; var t = d.getUTCFullYear() + '-' + z(d.getUTCMonth() + 1) + '-' + z(d.getUTCDate()); return withTime || d.getUTCHours() || d.getUTCMinutes() || d.getUTCSeconds() ? t + ' ' + z(d.getUTCHours()) + ':' + z(d.getUTCMinutes()) + (d.getUTCSeconds() ? ':' + z(d.getUTCSeconds()) : '') : t; }
function wiseDropBlankCols(t) {   // a column blank in every row is left out of a table of the report
    var keep = t.cols.map(function (_, i) { return i; }).filter(function (i) { return !t.rows.every(function (r) { return r[i] === null || r[i] === undefined || String(r[i]).trim() === ''; }); });
    if (!keep.length || keep.length === t.cols.length) return t;
    return { cols: keep.map(function (i) { return t.cols[i]; }), rows: t.rows.map(function (r) { return keep.map(function (i) { return r[i]; }); }) };
}
function fmtNum(v) {
    if (typeof v !== 'number' || !isFinite(v)) return String(v);
    if (v === 0) return '0';
    if (Number.isInteger(v) && Math.abs(v) < 1e7) return String(v);
    var a = Math.abs(v);
    if (a >= 0.01 && a < 1e5) return String(+v.toPrecision(4));
    return v.toExponential(2).replace('e', 'E').replace('E+', 'E');
}

// ---------------------------------------------------------------------------------------------------------------- lexer
var KEYWORDS = ['EVALUATION', 'SEED', 'LET', 'BASE', 'CASE', 'CASES', 'FROM', 'ATTRIBUTES', 'FOR', 'EACH', 'IN', 'SET', 'SCALE', 'BY', 'FAIL', 'USE', 'SCRIPT',
    'OF', 'SYSTEM', 'REDEFINE', 'AS', 'SOLVE', 'IE', 'IES', 'FACILITY', 'WITH', 'IMPORTANCE', 'KEEP', 'TABLE', 'ROWS', 'COLUMNS', 'PRINT', 'ASSERT', 'REPORT', 'TYPE',
    'FORMAT', 'AND', 'OR', 'NOT', 'TRUE', 'FALSE', 'MODE', 'MODES', 'SETTING', 'CCF', 'NONE', 'PROJECT', 'LIKE', 'TOP', 'CUTSETS', 'SEQUENCES', 'ENDSTATES', 'FREQUENCY', 'TITLE'];
function lex(src) {
    var toks = [], tags = [], i = 0, line = 1, n = src.length;
    var isIdStart = function (c) { return /[A-Za-z_$]/.test(c); };
    var isId = function (c) { return /[A-Za-z0-9_$]/.test(c); };
    function push(t) { toks.push(t); }
    // a knowledge tag: @name qualifiers { text } -- the text may run over several lines (in comments, each line may start with #)
    function readTag(pos, inComment) {
        var m = /^@([A-Za-z][A-Za-z0-9_]*)/.exec(src.slice(pos)); if (!m) return null;
        var j = pos + m[0].length, startLine = line, q = '';
        while (j < n && src[j] !== '{' && src[j] !== '\n' && src[j] !== ';') q += src[j++];
        var text = '';
        if (src[j] === '{') {
            var depth = 1; j++;
            var atLineStart = false;
            while (j < n && depth > 0) {
                var c = src[j];
                if (c === '\n') { line++; text += ' '; j++; atLineStart = true; continue; }
                if (atLineStart) { if (c === ' ' || c === '\t') { j++; continue; } if (inComment && c === '#') { j++; atLineStart = false; continue; } atLineStart = false; }
                if (c === '{') depth++;
                else if (c === '}') { depth--; if (!depth) { j++; break; } }
                text += c; j++;
            }
        }
        tags.push({ tag: m[1].toLowerCase(), qualifiers: q.trim(), text: text.replace(/\s+/g, ' ').trim(), line: startLine });
        return j;
    }
    while (i < n) {
        var c = src[i];
        if (c === '\n') { line++; i++; continue; }
        if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
        if (src.substr(i, 3) === "'''") {
            var last = toks[toks.length - 1];
            var j = src.indexOf("'''", i + 3); if (j < 0) throw WiseError("A ''' block is not closed", line);
            var body = src.slice(i + 3, j), l0 = line;
            if (last && last.t === 'id' && (up(last.v) === 'SCRIPT' || up(last.v) === 'AS')) {
                push({ t: 'str', v: body.replace(/^\r?\n/, ''), raw: true, line: l0, s: i, e: j + 3 });
                line += (body.match(/\n/g) || []).length;
            } else {   // a block comment: its knowledge tags are kept
                var k = 0;
                while (k < body.length) {
                    if (body[k] === '\n') { line++; k++; continue; }
                    if (body[k] === '@') { var save = line, e2 = readTag(i + 3 + k, true); if (e2) { k = e2 - (i + 3); continue; } line = save; }
                    k++;
                }
            }
            i = j + 3; continue;
        }
        if (c === '#') {   // comment to the end of the line (a knowledge tag in it may continue on the next comment lines)
            var j2 = i + 1;
            while (j2 < n && src[j2] !== '\n') {
                if (src[j2] === '@') { var e3 = readTag(j2, true); if (e3) { j2 = e3; continue; } }
                j2++;
            }
            i = j2; continue;
        }
        if (c === '@') { var e4 = readTag(i, false); if (e4) { i = e4; continue; } }
        if (c === '"') {
            var s = '', j3 = i + 1;
            while (j3 < n && src[j3] !== '"') { if (src[j3] === '\\' && j3 + 1 < n) { s += src[j3 + 1]; j3 += 2; continue; } if (src[j3] === '\n') throw WiseError('A text in quotes is not closed', line); s += src[j3++]; }
            if (j3 >= n) throw WiseError('A text in quotes is not closed', line);
            push({ t: 'str', v: s, line: line, s: i, e: j3 + 1 }); i = j3 + 1; continue;
        }
        var dm = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?(?![0-9A-Za-z_:])/.exec(src.slice(i, i + 24));
        if (dm) { var dv = Date.UTC(+dm[1], +dm[2] - 1, +dm[3], +(dm[4] || 0), +(dm[5] || 0), +(dm[6] || 0)); push({ t: 'date', v: dv, text: dm[0], line: line, s: i, e: i + dm[0].length }); i += dm[0].length; continue; }
        if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
            var m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
            push({ t: 'num', v: parseFloat(m[0]), text: m[0], line: line, s: i, e: i + m[0].length }); i += m[0].length; continue;
        }
        if (isIdStart(c)) {
            var j4 = i + 1;
            while (j4 < n && (isId(src[j4]) || (src[j4] === '-' && isId(src[j4 + 1] || '') && isId(src[j4 - 1])))) j4++;
            push({ t: 'id', v: src.slice(i, j4), line: line, s: i, e: j4 }); i = j4; continue;
        }
        var two = src.substr(i, 2);
        if (['==', '!=', '<=', '>=', '::'].indexOf(two) >= 0) { push({ t: 'op', v: two, line: line, s: i, e: i + 2 }); i += 2; continue; }
        if ('=<>+-*/^()[]{},;:.%$'.indexOf(c) >= 0) { push({ t: 'op', v: c, line: line, s: i, e: i + 1 }); i++; continue; }
        throw WiseError('Unexpected character "' + c + '"', line);
    }
    push({ t: 'eof', v: '', line: line, s: n, e: n });
    return { toks: toks, tags: tags };
}

// ---------------------------------------------------------------------------------------------------------------- parser
function parse(src, popts) {
    var L = lex(src), T = L.toks, p = 0;
    var peek = function (k) { return T[p + (k || 0)]; };
    var isKw = function (t, w) { return t && t.t === 'id' && up(t.v) === w; };
    var at = function (w, k) { return isKw(peek(k), w); };
    var atOp = function (o, k) { var t = peek(k); return t && t.t === 'op' && t.v === o; };
    var next = function () { return T[p++]; };
    function fail(msg, t) { t = t || peek(); throw WiseError(msg + (t && t.t !== 'eof' ? ' (at "' + (t.raw ? "'''" : t.v) + '")' : ' (at the end of the script)'), t ? t.line : 0); }
    function want(w) { if (!at(w)) fail('Expected ' + w); return next(); }
    function wantOp(o) { if (!atOp(o)) fail('Expected "' + o + '"'); return next(); }
    function optOp(o) { if (atOp(o)) { next(); return true; } return false; }
    function opt(w) { if (at(w)) { next(); return true; } return false; }
    function name() { var t = peek(); if (t.t === 'id' || t.t === 'str') { next(); return t.v; } fail('Expected a name'); }
    function nameOrExpr() { if (atOp('(')) { next(); var e = expr(); wantOp(')'); return { expr: e }; } return name(); }   // a title or file name, or (an expression)
    function endStmt() { if (!optOp(';')) fail('Expected ";" at the end of the statement'); }
    function block() { wantOp('{'); var body = []; while (!atOp('}')) { if (peek().t === 'eof') fail('A { block is not closed'); body.push(statement()); } next(); return body; }
    function modes() {   // MODE "FTR" [, "FTS"]  -- limits a change to these failure modes
        if (!(at('MODE') || at('MODES'))) return null;
        next(); var out = [name()]; while (optOp(',')) out.push(name()); return out;
    }
    function statement() {
        var t = peek(), line = t.line, st0 = t.s, node;
        if (t.t !== 'id') fail('Expected a statement');
        var w = up(t.v);
        if (w === 'EVALUATION') { next(); node = { k: 'evaluation', name: name() }; if (opt('SEED')) node.seed = expr(); endStmt(); }
        else if (w === 'LET') {
            next(); var nm = peek(); if (nm.t !== 'id') fail('Expected a name after LET'); next();
            node = { k: 'let', name: nm.v, index: null };
            if (atOp('[')) { next(); node.index = expr(); wantOp(']'); }
            wantOp('='); node.expr = expr(); endStmt();
        }
        else if (w === 'BASE') { next(); node = { k: 'base', body: block() }; }
        else if (w === 'CASE') {
            next(); node = { k: 'case', name: expr(), from: null, attrs: [] };
            if (opt('FROM')) node.from = expr();
            if (opt('ATTRIBUTES')) { wantOp('('); if (!atOp(')')) do { var an = name(); wantOp('='); node.attrs.push({ name: an, expr: expr() }); } while (optOp(',')); wantOp(')'); }
            node.body = block();
        }
        else if (w === 'FOR') { next(); want('EACH'); node = { k: 'for', pat: pattern() }; want('IN'); node.iter = expr(); node.body = block(); }
        else if (w === 'SET') { next(); node = setStmt(); }
        else if (w === 'SCALE') {
            next(); var what = peek(); if (what.t !== 'id') fail('Expected RATE, PROBABILITY, MEAN or FAILURE after SCALE'); next();
            node = { k: 'scale', what: up(what.v) }; want('BY'); node.by = expr(); want('FOR'); node.sel = expr(); node.modes = modes(); endStmt();
        }
        else if (w === 'FAIL' && isKw(peek(1), 'HAZARD')) { next(); next(); node = { k: 'failhaz', names: [nameOrExpr()] }; while (optOp(',')) node.names.push(nameOrExpr()); endStmt(); }
        else if (w === 'FAIL') { next(); if (at('SYSTEM')) { next(); node = { k: 'failsys', systems: [name()] }; while (optOp(',')) node.systems.push(name()); endStmt(); } else { node = { k: 'fail', sel: expr() }; node.modes = modes(); endStmt(); } }
        else if (w === 'ADD') { next(); want('SSC'); node = addStmt(); }
        else if (w === 'USE') {
            next(); want('SCRIPT'); node = { k: 'usescript' };
            if (opt('OF')) { want('SYSTEM'); node.ofSystem = name(); } else { var st = peek(); if (st.t !== 'str') fail("Expected the HtSW script as ''' ... ''' or \"...\", or OF SYSTEM id"); next(); node.text = st.v; }
            want('FOR'); want('SYSTEM'); node.system = name(); endStmt();
        }
        else if (w === 'REDEFINE') {
            next(); wantOp('['); var mn = name(); wantOp(']'); want('IN'); want('SYSTEM'); var sy = name(); want('AS');
            var b0 = peek(), s0 = b0.s, e0 = b0.s;
            if (b0.t === 'str' && b0.raw) { next(); node = { k: 'redefine', module: mn, system: sy, body: b0.v }; endStmt(); }
            else { while (!atOp(';')) { if (peek().t === 'eof') fail('REDEFINE needs a ";" after its HtSW text'); e0 = next().e; } next(); node = { k: 'redefine', module: mn, system: sy, body: src.slice(s0, e0).trim() }; }
        }
        else if (w === 'TABLE') { next(); node = tableStmt(); }
        else if (w === 'SWEEP') { next(); var vn = peek(); if (vn.t !== 'id') fail('Expected a name after SWEEP'); next(); want('OVER'); node = { k: 'sweep', name: vn.v, list: expr(), from: null }; if (opt('FROM')) node.from = expr(); node.body = block(); }
        else if (w === 'RISK') { next(); want('LEVELS'); node = riskStmt(); }
        else if (w === 'SCHEDULE') { next(); node = scheduleStmt(); }
        else if (w === 'PLOT') { next(); node = plotStmt(); }
        else if (w === 'SNAPSHOT') { next(); want3D(); node = snapStmt(); }
        else if (w === 'SIMULATE') { node = { k: 'expr', expr: expr() }; endStmt(); }
        else if (w === 'PRINT') { next(); node = { k: 'print', exprs: [expr()] }; while (optOp(',')) node.exprs.push(expr()); endStmt(); }
        else if (w === 'ASSERT') { next(); node = { k: 'assert', expr: expr(), msg: null }; if (peek().t === 'str') node.msg = next().v; endStmt(); }
        else if (w === 'VIDEO') { next(); want3D(); node = videoStmt(); }   // 0.4.3
        else if (w === 'CONTENT') { next(); node = { k: 'content', name: name(), title: null }; if (opt('TITLE')) node.title = name(); node.body = block(); }   // 0.4.2
        else if (w === 'TEXT') { next(); node = { k: 'text', exprs: [expr()] }; while (optOp(',')) node.exprs.push(expr()); endStmt(); }   // 0.4.2
        else if (w === 'HEADING') { next(); node = { k: 'heading', expr: expr() }; endStmt(); }   // 0.4.2
        else if (w === 'REPORT') {
            next(); node = { k: 'report', what: null, type: 'Evaluation Report', formats: ['PREVIEW'], title: null, module: null, modType: null, sections: null };
            if (opt('FOR')) {   // REPORT FOR SEQ TYPE extended | REPORT FOR SEQ SECTIONS esImpRir, domSequences: a module's report type or sections
                node.module = up(name());
                if (['HA', 'SEQ', 'SYS', 'BAYES'].indexOf(node.module) < 0) fail('REPORT FOR needs a module: HA, SEQ, SYS or BAYES');
                if (opt('TYPE')) { node.modType = name(); node.type = 'KUREAS-' + node.module + ' ' + node.modType; }
                else if (opt('SECTIONS') || opt('SECTION')) { node.sections = [name()]; while (optOp(',')) node.sections.push(name()); node.type = 'KUREAS-' + node.module + ' sections'; }
                else fail('REPORT FOR ' + node.module + ' needs TYPE "a report type of the module" or SECTIONS "a section", ...');
            }
            else if (!at('TYPE') && !at('FORMAT') && !at('TITLE') && !atOp(';')) node.what = expr();
            for (;;) {
                if (opt('TYPE')) node.type = name();
                else if (opt('TITLE')) node.title = name();
                else if (opt('FORMAT')) { var paren = optOp('('); node.formats = [up(name())]; while (optOp(',')) node.formats.push(up(name())); if (paren) wantOp(')'); }
                else break;
            }
            endStmt();
        }
        else if (w === 'SOLVE') { node = { k: 'expr', expr: expr() }; endStmt(); }
        else if (w === 'DISPOSITION') { next(); node = dispStmt(); }   // 0.4.0: Prevention Analysis
        else fail('Unknown statement ' + t.v);
        node.line = line; node.src = src.slice(st0, T[p - 1].e).replace(/\s+/g, ' ').trim();
        return node;
    }
    function pattern() {
        if (atOp('(')) { next(); var out = [name()]; while (optOp(',')) out.push(name()); wantOp(')'); return out; }
        var t = peek(); if (t.t !== 'id') fail('Expected a loop variable'); next(); return [t.v];
    }
    function addStmt() {   // ADD SSC MDP-C [LIKE MDP-B] TO SYSTEM X [, Y] [DESCRIPTION "t"] [TYPE "t"] [MODULE M1] [TRAIN C] [MODE "FTR"] [PROBABILITY = p | RATE = r [MISSION_TIME = t]]
        var node = { k: 'addssc', name: name(), like: null, systems: [], set: [] };
        if (opt('LIKE')) node.like = name();
        want('TO'); want('SYSTEM'); node.systems.push(name()); while (optOp(',')) node.systems.push(name());
        for (;;) {
            if (opt('DESCRIPTION')) node.desc = name();
            else if (opt('TYPE')) node.type = name();
            else if (opt('MODULE')) node.module = name();
            else if (opt('TRAIN')) node.train = name();
            else if (opt('MODE')) node.mode = name();
            else if (peek().t === 'id' && ['PROBABILITY', 'RATE', 'MISSION_TIME', 'MEAN'].indexOf(up(peek().v)) >= 0) { var an = up(next().v); optOp('='); node.set.push({ attr: an, expr: expr() }); }
            else break;
        }
        endStmt(); return node;
    }
    function want3D() { if (peek().t === 'num' && peek().v === 3 && isKw(peek(1), 'D')) { next(); next(); return; } if (at('3D')) { next(); return; } fail('Expected 3D'); }
    function snapStmt() {
        var node = { k: 'snapshot', systems: [], inCase: null, color: 'PROBABILITY', at: null, of: null, w: 1200, h: 800, title: null, file: null };
        for (;;) {
            if (opt('SYSTEM')) { node.systems.push(name()); while (optOp(',')) node.systems.push(name()); }
            else if (at('IN') && at('CASE', 1)) { next(); next(); node.inCase = expr(); }
            else if (opt('COLOR')) { node.color = up(name()); if (node.color === 'PREVENTION') node.colorOf = post(); }
            else if (opt('HAZARD')) node.hazard = nameOrExpr();
            else if (opt('AT')) { if (opt('TIME')) node.time = expr(); else { node.at = expr(); want('OF'); node.of = expr(); } }
            else if (opt('SIZE')) { node.w = numLit(); want('X'); node.h = numLit(); }
            else if (opt('TITLE')) node.title = nameOrExpr();
            else if (opt('AS')) node.file = nameOrExpr();
            else break;
        }
        endStmt(); return node;
    }
    function videoStmt() {   // 0.4.3: VIDEO 3D OF SR [SYSTEM X, Y] [METRIC GROUPS ("Site", ...)] [METRIC SYSTEMS (ID, ...)] [SIZE w X h] [TITLE "t"] [AS "file"]
        var node = { k: 'video', systems: [], of: null, groups: null, msys: null, w: 960, h: 600, title: null, file: null };
        want('OF'); node.of = expr();
        var lst = function () { wantOp('('); var o = [name()]; while (optOp(',')) o.push(name()); wantOp(')'); return o; };
        for (;;) {
            if (opt('SYSTEM')) { node.systems.push(name()); while (optOp(',')) node.systems.push(name()); }
            else if (opt('METRIC')) { if (opt('GROUPS')) node.groups = (node.groups || []).concat(lst()); else if (opt('SYSTEMS')) node.msys = (node.msys || []).concat(lst()); else fail('Expected METRIC GROUPS ("Site", ...) or METRIC SYSTEMS (ID, ...)'); }
            else if (opt('SIZE')) { node.w = numLit(); want('X'); node.h = numLit(); }
            else if (opt('TITLE')) node.title = nameOrExpr();
            else if (opt('AS')) node.file = nameOrExpr();
            else break;
        }
        endStmt(); return node;
    }
    function setStmt() {
        if (peek().t === 'num' && peek().v === 3 && isKw(peek(1), 'D')) {   // SET 3D "LK-1" DIAMETER = 0.08 IN SYSTEM ECWS;
            next(); next(); var part = name(), kw = name(); wantOp('='); var n5 = { k: 'set3d', part: part, kw: up(kw), value: expr() }; want('IN'); want('SYSTEM'); n5.system = name(); endStmt(); return n5;
        }
        if (at('SETTING')) { next(); var k = name(); wantOp('='); var node = { k: 'setting', key: k, value: expr() }; endStmt(); return node; }
        if (at('CCF')) {
            next(); var n2 = { k: 'ccf' };
            if (opt('NONE')) n2.use = 'none'; else if (opt('PROJECT')) n2.use = 'project';
            else { var bt = peek(); if (!isKw(bt, 'BETA')) fail('Expected NONE, PROJECT or BETA = value after SET CCF'); next(); wantOp('='); n2.use = 'custom'; n2.beta = expr(); }
            want('FOR'); n2.sel = expr(); endStmt(); return n2;
        }
        if (at('SIE')) {   // SET SIE id METHOD = "annualized" | ROLE event = "initiator" | T_A = 8760 h | MISSION_TIME = 24 h
            next(); var n6 = { k: 'sieset', sie: name() }, kw6 = up(name()); n6.attr = kw6;
            if (kw6 === 'ROLE') n6.event = name();
            wantOp('='); n6.value = expr(); endStmt(); return n6;
        }
        if (at('IE')) {
            next(); var ie = name(), f;
            if (optOp('.')) { f = name(); } else f = name();
            if (up(f) !== 'FREQUENCY') fail('Only the FREQUENCY of an IE can be set');
            wantOp('='); var n3 = { k: 'iefreq', ie: ie, value: expr() }; endStmt(); return n3;
        }
        var a = peek(); if (a.t !== 'id') fail('Expected what to set (MISSION_TIME, RATE, PROBABILITY, SETTING, CCF, IE...)'); next();
        var n4 = { k: 'fmattr', attr: up(a.v) }; wantOp('='); n4.value = expr(); want('FOR'); n4.sel = expr(); n4.modes = modes(); endStmt(); return n4;
    }
    function numLit() { var neg = optOp('-'); var t = peek(); if (t.t !== 'num') fail('Expected a number'); next(); return neg ? -t.v : t.v; }
    function rule(lv) {   // WHEN X <= 1E-6 | WHEN 1E-6 < X <= 1E-5 | WHEN X > 1E-4 (X stands for the scheme's metric)
        var isX = function () { return at('X'); }, op = function () { var t = peek(); if (t.t === 'op' && ['<', '<=', '>', '>='].indexOf(t.v) >= 0) { next(); return t.v; } fail('Expected <, <=, > or >='); };
        lv.lo = null; lv.hi = null; lv.loInc = false; lv.hiInc = false;
        var setB = function (o, v, xLeft) {   // X o v (xLeft) or v o X
            var lower = xLeft ? (o === '>' || o === '>=') : (o === '<' || o === '<='), inc = o.length === 2;
            if (lower) { lv.lo = v; lv.loInc = inc; } else { lv.hi = v; lv.hiInc = inc; }
        };
        if (isX()) { next(); var o1 = op(); setB(o1, numLit(), true); }
        else { var v1 = numLit(), o2 = op(); if (!isX()) fail('Expected X in the rule'); next(); setB(o2, v1, false); if (peek().t === 'op' && ['<', '<=', '>', '>='].indexOf(peek().v) >= 0) { var o3 = op(); setB(o3, numLit(), true); } }
    }
    function riskStmt() {
        var t0 = peek(), node = { k: 'risk', use: [name()], def: null };
        while (optOp(',')) node.use.push(name());
        if (at('METRIC')) {
            next(); var def = { name: node.use[0], metric: up(name()), units: '', appliesTo: '', levels: [], basis: '' };
            if (opt('UNITS')) { var u0 = peek().s, u1 = u0; while (!at('APPLIES') && !atOp('{')) { if (peek().t === 'eof') fail('Expected { after UNITS'); u1 = next().e; } def.units = src.slice(u0, u1).trim(); }
            if (opt('APPLIES')) { want('TO'); def.appliesTo = up(name()); }
            wantOp('{');
            while (!atOp('}')) { var lt = peek(); want('LEVEL'); var lv = { name: name(), label: '', color: '#d1d5db', line: lt.line }; if (opt('LABEL')) lv.label = name(); if (opt('COLOR')) lv.color = name(); want('WHEN'); rule(lv); endStmt(); def.levels.push(lv); }
            next(); node.def = def;
        }
        endStmt(); return node;
    }
    function selList() { var out = [expr()]; while (optOp(',')) out.push(expr()); return out.length === 1 ? out[0] : { k: 'list', items: out }; }
    function scheduleStmt() {
        var node = { k: 'schedule', name: name(), items: [], inCase: null };
        want('FROM'); node.from = expr(); want('TO'); node.to = expr();
        if (at('IN') && at('CASE', 1)) { next(); next(); node.inCase = expr(); }
        wantOp('{');
        while (!atOp('}')) {
            var it = peek(), l = it.line, s0 = it.s, x;
            if (opt('OUT_OF_SERVICE')) {
                if (at('SYSTEM')) { next(); x = { k: 'oossys', systems: [name()] }; while (optOp(',')) x.systems.push(name()); }
                else { x = { k: 'oos', sel: selList() }; x.modes = modes(); }
                want('FROM'); x.from = expr(); want('TO'); x.to = expr(); if (opt('REASON')) x.reason = name();
            }
            else if (opt('MODE')) {   // MODE "FOS-2" [FOR MODULE M3 | FOR IES "*_M3"] FROM ... TO ...
                x = { k: 'mode', fos: name(), scope: null };
                if (opt('FOR')) { if (opt('MODULE')) x.scope = { module: name() }; else if (opt('IES')) { optOp('='); x.scope = { pattern: name() }; } else fail('MODE ... FOR MODULE name or FOR IES "pattern"'); }
                want('FROM'); x.from = expr(); want('TO'); x.to = expr();
            }
            else if (opt('MODES')) { want('FROM'); want('HA'); x = { k: 'hamodes', start: null, scope: null, offset: null };   // MODES FROM HA [FOR MODULE m | FOR IES "p"] [STARTING date] [OFFSET n DAYS]
                for (;;) { if (opt('STARTING')) x.start = expr();
                    else if (opt('FOR')) { if (opt('MODULE')) x.scope = { module: name() }; else if (opt('IES')) { optOp('='); x.scope = { pattern: name() }; } else fail('MODES FROM HA FOR MODULE name or FOR IES "pattern"'); }
                    else if (opt('OFFSET')) { x.offset = expr(); if (!opt('DAYS')) opt('DAY'); }
                    else break; } }
            else fail('Expected OUT_OF_SERVICE, MODE or MODES FROM HA inside a SCHEDULE');
            endStmt(); x.line = l; x.src = src.slice(s0, T[p - 1].e).replace(/\s+/g, ' ').trim(); node.items.push(x);
        }
        next(); optOp(';'); return node;
    }
    function plotStmt() {
        var node = { k: 'plot', title: null, file: null, levels: [], logX: false, logY: false };
        if (peek().t === 'str') node.title = next().v;
        var kw = up(peek().v);
        if (['IMPORTANCE', 'UNCERTAINTY', 'SCHEDULE', 'SCHEDULE3D', 'GANTT', 'TIMESERIES', 'PREVENTION'].indexOf(kw) >= 0 && at('OF', 1)) { next(); next(); node.kind = kw; node.of = expr(); if (kw === 'TIMESERIES' && opt('SERIES')) { node.series = [name()]; while (optOp(',')) node.series.push(name()); } }
        else {
            want('ROWS'); if (peek().t === 'id' && isKw(peek(1), 'IN')) { node.var = next().v; next(); } node.rows = expr(); node.kind = 'XY';
            want('X'); wantOp('('); node.x = expr(); wantOp(')'); want('Y'); wantOp('('); node.y = expr(); wantOp(')');
        }
        for (;;) {
            if (opt('TOP')) node.top = expr();
            else if (opt('MEASURE')) node.measure = up(name());
            else if (opt('ENDSTATE')) node.endState = expr();
            else if (opt('LEVELS')) { node.levels = [name()]; while (optOp(',')) node.levels.push(name()); }
            else if (opt('GROUP')) node.group = name();
            else if (opt('KIND')) node.chart = up(name());
            else if (opt('LOG')) { var ax = up(name()); if (ax === 'X') node.logX = true; else if (ax === 'Y') node.logY = true; else fail('LOG X or LOG Y'); }
            else if (opt('LABEL')) { wantOp('('); node.label = expr(); wantOp(')'); }
            else if (opt('TITLE')) node.title = nameOrExpr();
            else if (opt('AS')) node.file = nameOrExpr();
            else break;
        }
        endStmt(); return node;
    }
    function tableStmt() {
        var node = { k: 'table', title: null, file: null, kind: 'rows', top: null };
        if (peek().t === 'str') node.title = next().v;
        if (at('COMPARE')) { next(); node.kind = 'COMPARE'; if (opt('IMPORTANCE')) node.cmpImp = true; want('OF'); node.of = expr(); wantOp(','); node.of2 = expr(); }
        else if (at('PREVENTION')) { next(); node.kind = opt('SETS') ? 'PREVSETS' : 'PREVENTION'; want('OF'); node.of = expr(); node.ofMore = []; while (node.kind === 'PREVENTION' && optOp(',')) node.ofMore.push(expr()); }   // 0.4.0
        else if (at('SHORTFALL') || (at('CHECK') && at('OF', 1))) { node.kind = up(next().v); want('OF'); node.of = expr(); }
        else if (at('CUTSETS') || at('IMPORTANCE') || at('SEQUENCES') || at('ENDSTATES') || at('WINDOWS')) { node.kind = up(next().v); want('OF'); node.of = expr(); }
        if (node.kind !== 'rows') {
            for (;;) {
                if (opt('TOP')) node.top = expr();
                else if (opt('ENDSTATE')) node.endState = expr();
                else if (opt('LEVELS')) { node.levels = [name()]; while (optOp(',')) node.levels.push(name()); }
                else if (opt('WHERE')) { want('LEVEL'); var wo = next(); if (wo.t !== 'op' || ['<', '<=', '>', '>=', '=='].indexOf(wo.v) < 0) fail('WHERE LEVEL >= "name"'); node.where = { op: wo.v, level: name() }; }
                else break;
            }
        } else {
            want('ROWS');
            if (peek().t === 'id' && isKw(peek(1), 'IN')) { node.var = next().v; next(); } else if (atOp('(') && peek(1).t === 'id' && (atOp(',', 2) || atOp(')', 2))) { var save = p; try { node.pat = pattern(); want('IN'); } catch (e) { p = save; node.pat = null; } }
            node.rows = expr();
            want('COLUMNS'); wantOp('('); node.cols = [];
            if (!atOp(')')) do { var cn = name(); wantOp('='); node.cols.push({ name: cn, expr: expr() }); } while (optOp(','));
            wantOp(')');
        }
        if (opt('AS')) node.file = nameOrExpr();
        endStmt(); return node;
    }
    // expressions
    function expr() { return orE(); }
    function orE() { var a = andE(); while (at('OR')) { next(); a = { k: 'bin', op: 'OR', a: a, b: andE() }; } return a; }
    function andE() { var a = notE(); while (at('AND')) { next(); a = { k: 'bin', op: 'AND', a: a, b: notE() }; } return a; }
    function notE() { if (at('NOT')) { next(); return { k: 'un', op: 'NOT', a: notE() }; } return cmpE(); }
    function cmpE() { var a = addE(); var t = peek(); if (t.t === 'op' && ['<', '<=', '>', '>=', '==', '!='].indexOf(t.v) >= 0) { next(); return { k: 'bin', op: t.v, a: a, b: addE(), line: t.line }; } return a; }
    function addE() { var a = mulE(); while (atOp('+') || atOp('-')) { var o = next().v; a = { k: 'bin', op: o, a: a, b: mulE() }; } return a; }
    function mulE() { var a = powE(); while (atOp('*') || atOp('/')) { var o = next().v; a = { k: 'bin', op: o, a: a, b: powE() }; } return a; }
    function powE() { var a = unE(); if (atOp('^')) { next(); return { k: 'bin', op: '^', a: a, b: powE() }; } return a; }
    function unE() { if (atOp('-')) { next(); return { k: 'un', op: '-', a: unE() }; } if (atOp('+')) { next(); return unE(); } return post(); }
    function post() {
        var a = prim();
        for (;;) {
            if (atOp('.')) { next(); var f = peek(); if (f.t !== 'id') fail('Expected a field name after "."'); next(); a = { k: 'field', obj: a, name: f.v, line: f.line }; }
            else if (atOp('(') && a.k === 'field') { next(); var ma = []; if (!atOp(')')) do { ma.push(expr()); } while (optOp(',')); wantOp(')'); a = { k: 'mcall', obj: a.obj, name: a.name, args: ma, line: a.line }; }   // P.SET(2)
            else if (atOp('[')) { var lt = next(); var ix = expr(); wantOp(']'); a = { k: 'index', obj: a, idx: ix, line: lt.line }; }
            else return a;
        }
    }
    function unitAfter(t) {   // a unit right after a number: 24 h, 3E-5 /h, 0.35 m, 0.55E6 USD
        var u = peek();
        if (u.t === 'op' && u.v === '/' && peek(1).t === 'id' && UNIT.rate[peek(1).v] !== undefined) { next(); var r = next().v; return new Qty(t.v * UNIT.rate[r], 'rate', t.text + ' /' + r); }
        if (u.t === 'id') for (var dim in UNIT) if (Object.prototype.hasOwnProperty.call(UNIT[dim], u.v) && dim !== 'rate') { next(); return new Qty(t.v * UNIT[dim][u.v], dim, t.text + ' ' + u.v); }
        return null;
    }
    function prim() {
        var t = peek();
        if (t.t === 'num') { next(); var q = unitAfter(t); return { k: 'num', v: q || t.v, line: t.line }; }
        if (t.t === 'str') { next(); return { k: 'str', v: t.v }; }
        if (t.t === 'date') { next(); return { k: 'num', v: new Qty(t.v, 'date', t.text), line: t.line }; }
        if (atOp('(')) {
            next(); var a = expr();
            if (atOp(',')) { var items = [a]; while (optOp(',')) items.push(expr()); wantOp(')'); return { k: 'list', items: items, tuple: true }; }
            wantOp(')'); return a;
        }
        if (atOp('[')) { next(); var it = []; if (!atOp(']')) do { it.push(expr()); } while (optOp(',')); wantOp(']'); return { k: 'list', items: it }; }
        if (t.t === 'id') {
            var w = up(t.v);
            if (w === 'TRUE' || w === 'FALSE') { next(); return { k: 'bool', v: w === 'TRUE' }; }
            if (w === 'CASES') { next(); return { k: 'cases' }; }
            if (w === 'SOLVE') return solveE();
            if (w === 'SIMULATE') return simE();
            if (w === 'PREVENT') return preventE();   // 0.4.0: Prevention Analysis
            if (w === 'CHECK' && isKw(peek(1), 'PREVENTION')) return checkE();
            if ((w === 'EVENTS' || w === 'IES') && atOp('(', 1)) return evselE();
            next();
            if (atOp('::')) { next(); var id2 = name(); return { k: 'scoped', mod: t.v, id: id2, line: t.line }; }
            if (atOp('(')) {   // a function call; arguments may be named (NAME = value, ID LIKE "pattern") or end in a FOR generator
                next(); var args = [], gen = null;
                if (!atOp(')')) do {
                    if (peek().t === 'id' && atOp('=', 1)) { var an = next().v; next(); args.push({ name: up(an), expr: expr() }); }
                    else if (peek().t === 'id' && isKw(peek(1), 'LIKE')) { var an2 = next().v; next(); args.push({ name: up(an2), like: true, expr: expr() }); }
                    else { var e = expr(); if (at('FOR')) { next(); var pt = pattern(); want('IN'); gen = { expr: e, pat: pt, iter: expr() }; } else args.push({ expr: e }); }
                } while (optOp(','));
                wantOp(')');
                return { k: 'call', name: up(t.v), args: args, gen: gen, line: t.line };
            }
            return { k: 'id', v: t.v, line: t.line };
        }
        fail('Expected a value');
    }
    function simE() {   // SIMULATE 3D SYSTEM X [IN CASE k] FOR 4 h [RATE 60] [EVERY 60 s]
        var t = next(), node = { k: 'simulate', line: t.line, systems: [], inCase: null, dur: null, rate: null, every: null };
        want3D();
        for (;;) {
            if (opt('SYSTEM')) { node.systems.push(name()); while (optOp(',')) node.systems.push(name()); }
            else if (at('IN') && at('CASE', 1)) { next(); next(); node.inCase = expr(); }
            else if (opt('FOR')) node.dur = unE();
            else if (opt('RATE')) node.rate = unE();
            else if (opt('EVERY')) node.every = unE();
            else break;
        }
        if (!node.dur) fail('SIMULATE 3D needs FOR <time> (e.g. FOR 4 h)');
        return node;
    }
    // ---- 0.4.0: Prevention Analysis (PREVENT, CHECK PREVENTION, DISPOSITION, EVENTS(), IES(), credit rules)
    function idOrX() { if (atOp('(')) { next(); var e = expr(); wantOp(')'); return { expr: e }; } return name(); }
    function topSpec() {   // what is prevented: SYSTEM id | IE id [, id] | END STATES group | FACILITY | a result (R)
        opt('SOLVE');
        if (opt('SYSTEM')) return { what: 'system', id: idOrX() };
        if (at('IE')) { next(); var ids = [idOrX()]; while (optOp(',')) ids.push(idOrX()); return { what: 'ie', ids: ids }; }
        if (at('END') && at('STATES', 1)) { next(); next(); return { what: 'group', group: idOrX() }; }
        if (opt('ENDSTATES')) return { what: 'group', group: idOrX() };
        if (opt('FACILITY') || opt('IES')) return { what: 'facility' };
        return { what: 'result', expr: post() };
    }
    function creditRules(closer) {   // [NOT] CREDITED sel | OTHERS ;  ...
        var rules = [];
        while (!closer()) {
            var t0 = peek(); if (t0.t === 'eof') fail('A CREDIT { block is not closed');
            var neg = opt('NOT'); if (!opt('CREDITED')) fail('Expected CREDITED or NOT CREDITED in the credit rules');
            var r = { credit: !neg, line: t0.line, others: false, sel: null };
            if (opt('OTHERS')) r.others = true; else r.sel = selList();
            endStmt(); r.src = src.slice(t0.s, T[p - 1].e).replace(/\s+/g, ' ').trim(); rules.push(r);
        }
        return rules;
    }
    function preventE() {
        var t = next(), node = { k: 'prevent', line: t.line, top: topSpec(), level: null, grain: 'EVENT', credit: null, always: null, never: null, passive: null, trunc: null, cost: [], rank: null, pool: null, best: null, listAll: false, limit: null, inCase: null };
        for (;;) {
            if (opt('LEVEL')) node.level = unE();
            else if (opt('GRAIN')) { var g = up(name()); if (['EVENT', 'SSC', 'TEMPLATE'].indexOf(g) < 0) fail('GRAIN EVENT, SSC or TEMPLATE'); node.grain = g; }
            else if (opt('CREDIT')) { if (atOp('{')) { next(); node.credit = { rules: creditRules(function () { return atOp('}'); }) }; next(); } else node.credit = { name: name() }; }
            else if (opt('ALWAYS')) node.always = selList();
            else if (opt('NEVER')) node.never = selList();
            else if (opt('PASSIVE')) node.passive = selList();
            else if (opt('TRUNCATION')) node.trunc = unE();
            else if (opt('COST')) { wantOp('('); do { var cs = expr(); wantOp('='); node.cost.push({ sel: cs, value: expr() }); } while (optOp(',')); wantOp(')'); }
            else if (at('RANK')) { next(); want('BY'); node.rank = [up(name())]; while (optOp(',')) node.rank.push(up(name())); }
            else if (opt('POOL')) node.pool = unE();
            else if (opt('BEST')) node.best = unE();
            else if (at('LIST') && at('ALL', 1)) { next(); next(); node.listAll = true; if (opt('LIMIT')) node.limit = unE(); }
            else if (at('IN') && at('CASE', 1)) { next(); next(); node.inCase = expr(); }
            else break;
        }
        if (!node.level) fail('PREVENT needs LEVEL L (the protected variables required in every cut set)');
        return node;
    }
    function checkE() {   // CHECK PREVENTION set ON R [FAIL_OTHERS 1.0] [RESIDUAL TRUNCATION t] [WITH IMPORTANCE] [LEVEL L]
        var t = next(); next(); var node = { k: 'checkprev', line: t.line, set: post(), on: null, failOthers: null, resTrunc: null, importance: false, level: null, inCase: null };
        want('ON'); node.on = topSpec();
        for (;;) {
            if (opt('FAIL_OTHERS')) node.failOthers = unE();
            else if (at('RESIDUAL')) { next(); want('TRUNCATION'); node.resTrunc = unE(); }
            else if (at('WITH')) { next(); want('IMPORTANCE'); node.importance = true; }
            else if (opt('LEVEL')) node.level = unE();
            else if (at('IN') && at('CASE', 1)) { next(); next(); node.inCase = expr(); }
            else break;
        }
        return node;
    }
    function evselE() {   // EVENTS(FIELD op value, FIELD IN (a, b), FIELD LIKE "p") | IES()
        var t = next(), node = { k: 'evsel', kind: up(t.v), filters: [], line: t.line }; wantOp('(');
        if (!atOp(')')) do {
            var f = peek(); if (f.t !== 'id') fail('EVENTS(FIELD op value, ...)'); next(); var x = { field: up(f.v) };
            if (opt('IN')) { wantOp('('); x.op = 'IN'; x.values = [expr()]; while (optOp(',')) x.values.push(expr()); wantOp(')'); }
            else if (opt('LIKE')) { x.op = 'LIKE'; x.value = addE(); }
            else { var o = peek(); if (o.t !== 'op' || ['=', '==', '!=', '<', '<=', '>', '>='].indexOf(o.v) < 0) fail('EVENTS(): expected =, !=, <, <=, >, >=, IN (...) or LIKE after ' + f.v); next(); x.op = o.v === '==' ? '=' : o.v; x.value = addE(); }
            node.filters.push(x);
        } while (optOp(','));
        wantOp(')'); return node;
    }
    function dispStmt() {   // DISPOSITION SHORTFALL OF P CUTSET 1105 ["A * B"] ACCEPT | LEVEL k REASON "text";
        want('SHORTFALL'); want('OF'); var pv = peek(); if (pv.t !== 'id') fail('DISPOSITION SHORTFALL OF <the PREVENT result name>'); next();
        want('CUTSET'); var node = { k: 'disposition', of: pv.v, num: null, text: null, action: null, level: null, reason: null };
        if (peek().t === 'num') node.num = next().v; if (peek().t === 'str') node.text = next().v;
        if (node.num === null && node.text === null) fail('DISPOSITION ... CUTSET needs the cut set number or its events in quotes ("A * B")');
        if (opt('ACCEPT')) node.action = 'ACCEPT'; else if (opt('LEVEL')) { node.action = 'LEVEL'; node.level = numLit(); } else fail('DISPOSITION needs ACCEPT or LEVEL k');
        if (!opt('REASON')) fail('A disposition needs REASON "text"'); node.reason = name(); if (!String(node.reason).trim()) fail('The REASON of a disposition cannot be empty');
        endStmt(); return node;
    }
    function solveE() {
        var t = next(), node = { k: 'solve', line: t.line, importance: false, keep: null, inCase: null };
        var idOrExpr = function () { if (atOp('(')) { next(); var e = expr(); wantOp(')'); return { expr: e }; } return name(); };
        if (opt('SYSTEM')) { node.what = 'system'; node.ids = [idOrExpr()]; while (optOp(',')) node.ids.push(idOrExpr()); }
        else if (opt('IE')) { node.what = 'ie'; node.ids = [idOrExpr()]; while (optOp(',')) node.ids.push(idOrExpr()); }
        else if (opt('SIE')) { node.what = 'sie'; node.ids = [idOrExpr()]; }
        else if (opt('IES') || opt('FACILITY')) { node.what = 'ie'; node.ids = []; }
        else if (opt('SCHEDULE')) { node.what = 'schedule'; node.ids = [idOrExpr()]; }
        else fail('Expected SYSTEM, SIE, IE, FACILITY or SCHEDULE after SOLVE');
        for (;;) {
            if (at('IN') && at('CASE', 1)) { next(); next(); node.inCase = expr(); }
            else if (at('WITH')) { next(); do { if (opt('IMPORTANCE')) node.importance = true; else if (opt('UNCERTAINTY')) node.uncertainty = true; else fail('Expected IMPORTANCE or UNCERTAINTY after WITH'); } while (optOp(',')); }
            else if (at('SAMPLES')) { next(); node.samples = expr(); }
            else if (at('GROUPS')) { next(); wantOp('('); node.groups = []; do { var gn = name(); wantOp('='); node.groups.push({ name: gn, pattern: name() }); } while (optOp(',')); wantOp(')'); }
            else if (at('FOS')) { next(); node.fos = name(); }
            else if (at('KEEP')) { next(); node.keep = expr(); }
            else break;
        }
        return node;
    }
    if (popts && popts.credit) { var cr = creditRules(function () { return peek().t === 'eof'; }); return { rules: cr, tags: L.tags }; }
    var body = [];
    while (peek().t !== 'eof') body.push(statement());
    return { body: body, tags: L.tags };
}

// ---------------------------------------------------------------------------------------------------------------- selections
// A selection is a set of SSC IDs, worked out against a case's model when a delta is applied (so it sees earlier deltas).
function universe(doc) {
    var map = new Map(), order = [];
    (doc.systems || []).forEach(function (s) {
        (s.sscsInSystem || []).forEach(function (c) {
            var nm = String(c.name || ''); if (!nm) return;
            var e = map.get(nm); if (!e) { e = { name: nm, ssc: c, systems: [] }; map.set(nm, e); order.push(nm); }
            e.systems.push(s);
        });
    });
    (doc.projectElements || []).forEach(function (c) { var nm = String(c.name || ''); if (nm && !map.has(nm)) { map.set(nm, { name: nm, ssc: c, systems: [] }); order.push(nm); } });
    return { map: map, order: order };
}
function findSystem(doc, key) {
    var all = doc.systems || [], k = String(key);
    return all.find(function (x) { return x.id === k; }) || all.find(function (x) { return up(x.acronym) === up(k) && x.acronym; }) || all.find(function (x) { return x.name === k; }) || null;
}
function subsysClosure(doc, sys) {   // the system and every system it injects with SUBSYS(ID), recursively
    var out = [], seen = new Set();
    (function walk(s) {
        if (!s || seen.has(s.id)) return; seen.add(s.id); out.push(s);
        var t = s.systemLogic || [];
        for (var i = 0; i < t.length; i++) if (t[i] && up(t[i].value) === 'SUBSYS' && t[i + 1] && t[i + 1].value === '(' && t[i + 2]) walk(findSystem(doc, String(t[i + 2].value).trim()));
    })(sys);
    return out;
}
function textMatch(field, want) {   // "Pump (PMP)" matches Pump, PMP or the whole text, ignoring case
    var f = up(field).trim(), w = up(want).trim(); if (!f) return false;
    if (f === w) return true;
    var m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(f);
    return !!m && (m[1].trim() === w || m[2].trim() === w);
}
function glob(pat) { return new RegExp('^' + String(pat).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i'); }
var FM_KIND = { DEMAND: ['1'], RUN: ['2'], RUNNING: ['2'], STANDBY: ['3'], REPAIR: ['4'], FLAG: ['5'], SPARH: ['6'], HUMAN: ['6'], PROBABILITY: ['0'] };
function makeSel(label, fn) { return { kind: 'sel', label: label, fn: fn }; }
function selFilters(filters, ids) {
    var parts = ids.length ? ['IDs ' + ids.join(', ')] : [];
    filters.forEach(function (f) { parts.push(f.name + (f.like ? ' LIKE ' : ' = ') + f.value); });
    return makeSel(parts.length ? parts.join(', ') : 'every SSC', function (doc) {
        var U = universe(doc), out = [];
        var sysSets = {};
        ids.forEach(function (x) { if (!U.map.has(x) && !U.order.some(function (nm) { return up(nm) === up(x); })) throw WiseError('The model has no SSC ' + x); });
        U.order.forEach(function (nm) {
            var e = U.map.get(nm), c = e.ssc;
            if (ids.length && !ids.some(function (x) { return x === nm || up(x) === up(nm); })) return;
            for (var i = 0; i < filters.length; i++) {
                var f = filters[i], v = f.value;
                if (f.name === 'SYSTEM') {
                    var key = up(v);
                    if (!sysSets[key]) { var s = findSystem(doc, v); if (!s) throw WiseError('SSCS(SYSTEM = ' + v + '): the model has no system ' + v, f.line); var names = new Set(); subsysClosure(doc, s).forEach(function (x) { (x.sscsInSystem || []).forEach(function (y) { names.add(y.name); }); }); sysSets[key] = names; }
                    if (!sysSets[key].has(nm)) return;
                } else if (f.name === 'ID') { if (f.like ? !glob(v).test(nm) : up(v) !== up(nm)) return; }
                else if (f.name === 'TYPE' || f.name === 'SSC_TYPE') { if (f.like ? !glob(v).test(c.sscType || '') : !textMatch(c.sscType, v)) return; }
                else if (f.name === 'COMPONENT' || f.name === 'COMPONENT_TYPE' || f.name === 'LABEL') { if (f.like ? !glob(v).test(c.label || '') : !textMatch(c.label, v)) return; }
                else if (f.name === 'MODULE') { if (up(c.moduleId) !== up(v)) return; }
                else if (f.name === 'TRAIN') { if (up(c.trainId) !== up(v)) return; }
                else if (f.name === 'TEMPLATE') {
                    var tpl = (doc.sscTemplates || []).find(function (t) { return t.id === c.templateId; });
                    if (!c.templateId || !(c.templateId === v || (tpl && (up(tpl.name) === up(v) || (f.like && glob(v).test(tpl.name || '')))))) return;
                } else if (f.name === 'FAILURE_MODEL') {
                    var codes = FM_KIND[up(v)] || [String(v)];
                    if (!(c.failureModes || []).some(function (fm) { return codes.indexOf(String(fm.failureModel || '0')) >= 0; })) return;
                } else if (f.name === 'DESCRIPTION') { if (f.like ? !glob(v).test(c.description || '') : up(c.description) !== up(v)) return; }
                else throw WiseError('SSCS() has no filter ' + f.name + ' (use SYSTEM, ID, TYPE, COMPONENT, MODULE, TRAIN, TEMPLATE, FAILURE_MODEL, DESCRIPTION)', f.line);
            }
            out.push(nm);
        });
        return out;
    });
}
function toSel(v, line) {
    if (v && v.kind === 'sel') return v;
    if (v && v.kind === 'varset') { var vsS = v.sscs.slice(); return makeSel(v.label, function (doc) { var U = universe(doc); return vsS.filter(function (n) { return U.map.has(n); }); }); }
    if (typeof v === 'string') return selFilters([], [v]);
    if (Array.isArray(v)) { var parts = v.map(function (x) { return toSel(x, line); }); return makeSel(parts.map(function (x) { return x.label; }).join(' + '), function (doc) { var s = new Set(); parts.forEach(function (x) { x.fn(doc).forEach(function (n) { s.add(n); }); }); return Array.from(s); }); }
    throw WiseError('A selection of SSCs is needed here, not ' + describe(v), line);
}
function selOp(a, b, op, line) {
    var A = toSel(a, line), B = toSel(b, line);
    return makeSel('(' + A.label + ' ' + op + ' ' + B.label + ')', function (doc) {
        var x = A.fn(doc), y = new Set(B.fn(doc));
        if (op === '+') { var s = new Set(x); y.forEach(function (n) { s.add(n); }); return Array.from(s); }
        if (op === '-') return x.filter(function (n) { return !y.has(n); });
        return x.filter(function (n) { return y.has(n); });
    });
}

// ---------------------------------------------------------------------------------------------------------------- deltas
// Each delta changes a copy of the project's SYS model (failure modes of SSCs), the solve settings, the HtSW scripts or an IE frequency.
var ATTR_ALIAS = { MISSION: 'MISSION_TIME', MISSIONTIME: 'MISSION_TIME', TIME_TO_OPERATE: 'MISSION_TIME', LAMBDA: 'RATE', FAILURE_RATE: 'RATE', P: 'PROBABILITY', DEMAND_PROBABILITY: 'PROBABILITY',
    TAU: 'REPAIR_TIME', REPAIR: 'REPAIR_TIME', INSPECTION_INTERVAL: 'TEST_INTERVAL', INTERVAL: 'TEST_INTERVAL', LENGTH: 'PIPE_LENGTH', DEMANDS: 'DEMAND_COUNT' };
var SETTING_ALIAS = { TRUNCATION: 'cutSetTruncation', CUTSET_TRUNCATION: 'cutSetTruncation', QUANTIFICATION: 'quantificationMethod', QUANTIFICATION_METHOD: 'quantificationMethod',
    CCF_MODEL: 'ccfModel', CCF_BETA: 'ccfBetaFactor', BETA_FACTOR: 'ccfBetaFactor', SEISMIC_G: 'seismicG', SEISMIC_MODEL: 'seismicModel', SUCCESS_BRANCHES: 'successBranchMode',
    HAZARD_VIEW: 'hazardView', SEISMIC_FROM_SYS: 'seismicFromSys', SUCCESS_THRESHOLD: 'successBranchThreshold',
    FIRE_DAMAGE_MODEL: 'fireDamageModel', FIRE_RADIANT_FRACTION: 'fireRadiantFraction', FIRE_HEAT_MAX_M: 'fireHeatMaxM' };   // 0.4.1: KUREAS-PROJECT-HZ-SDS-001; SUCCESS_BRANCHES / SUCCESS_THRESHOLD also go to the case's KUREAS-SEQ solves
// 0.4.1: settings with a fixed set of values (HZ-030, HZ-070): an unknown value is rejected
var SETTING_VALUES = { hazardView: ['none', 'screening'], seismicFromSys: ['yes', 'no'], fireDamageModel: ['zoi', 'heatflux'], successBranchMode: ['ignore', 'all', 'threshold', 'complement'] };
function nstr(v) { v = +v; var a = Math.abs(v); return a !== 0 && (a < 1e-3 || a >= 1e7) ? v.toExponential().replace('e', 'E').replace('E+', 'E') : String(v); }
function fmModeMatch(fm, i, modes) { if (!modes) return true; var m = up(fm.mode || ('FM' + (i + 1))).replace(/\s+/g, '_'); return modes.some(function (x) { return up(x).replace(/\s+/g, '_') === m; }); }
function eachCopy(doc, names, fn) {   // every copy of the selected SSCs (one per system that holds it, and Project Elements)
    var set = new Set(names), n = 0;
    (doc.systems || []).forEach(function (s) { (s.sscsInSystem || []).forEach(function (c) { if (set.has(c.name)) { fn(c); n++; } }); });
    (doc.projectElements || []).forEach(function (c) { if (set.has(c.name)) { fn(c); n++; } });
    return n;
}
function setFmAttr(fm, attr, v) {   // returns true when this failure mode uses the attribute
    var model = String(fm.failureModel || '0'), u = fm.data && fm.data.units;
    fm.data = fm.data || {};
    if (attr === 'MISSION_TIME') {
        if (model === '2' || model === '4') { fm.missionTime = nstr(v); return true; }
        if (model === '0' && (u === 'h' || u === 'y' || u === 'hft')) { fm.timeToOperate = +v; return true; }
        return false;
    }
    if (attr === 'REPAIR_TIME') { if (model === '4') { fm.tauRepair = nstr(v); return true; } return false; }
    if (attr === 'TEST_INTERVAL') { if (model === '3') { fm.inspInterval = nstr(v); return true; } return false; }
    if (attr === 'PIPE_LENGTH') { if (u === 'hft') { fm.pipeLength = +v; return true; } return false; }
    if (attr === 'DEMAND_COUNT') { if (model === '1') { fm.demandN = nstr(v); return true; } return false; }
    if (attr === 'RATE') {
        if (model === '2' || model === '3' || model === '4') { fm.lambda = nstr(v); fm.data.mean = nstr(v); return true; }
        if (model === '0' && u === 'h') { fm.data.mean = nstr(v); return true; }
        if (model === '0' && u === 'y') { fm.data.mean = nstr(v * 8760); return true; }
        if (model === '0' && u === 'hft') { fm.data.mean = nstr(v); return true; }   // per hour-foot
        return false;
    }
    if (attr === 'PROBABILITY') {
        if (model === '1') { fm.demandProb = nstr(v); fm.data.mean = nstr(v); return true; }
        if (model === '0' && (u === 'd' || !u)) { fm.data.mean = nstr(v); return true; }
        if (fm.probabilityType === 'qualitative') { fm.probabilityType = 'probability'; fm.failureModel = '0'; fm.data.units = 'd'; fm.data.mean = nstr(v); return true; }
        return false;
    }
    if (attr === 'MEAN') { fm.data.mean = nstr(v); if (model === '2' || model === '3' || model === '4') fm.lambda = nstr(v); if (model === '1') fm.demandProb = nstr(v); return true; }
    throw WiseError('SET ' + attr + ' is not a failure-mode value (use MISSION_TIME, RATE, PROBABILITY, MEAN, REPAIR_TIME, TEST_INTERVAL, PIPE_LENGTH, DEMAND_COUNT)');
}
// SET and SCALE also reach the leak failure modes KUREAS-SYS adds to an SSC from a LEAKRATE statement of a 3D script. A leak is not
// kept with the SSC's failure modes but in the settings (sys3dDerivedJson, the leaks of the 3D scripts): its rate lambdaH (/h, for
// the SSC's parts or length) over missionH (the statement's MISSION, else the fire mission time). Each leak of a selected SSC is
// changed as the rate failure mode it becomes (units h: setFmAttr / scaleFm decide which values apply), then written back; a MODE
// filter matches the leak's failure-mode ID (LEAK, or LEAK_<name> when an SSC has several)
function leaksOf(ps) { var g; try { g = JSON.parse((ps && ps.sys3dDerivedJson) || 'null'); } catch (e) { g = null; } return g && Array.isArray(g.leaks) ? g : null; }
function changeLeaks(doc, names, d) {
    var ps = doc.projectSettings || {}, g = leaksOf(ps); if (!g) return 0;
    var id = String(ps.leakFmId || '').trim(); if (!/^[A-Za-z0-9_\-]{1,64}$/.test(id)) id = 'LEAK';   // Library > Naming, as KUREAS-SYS
    var set = new Set(names.map(up)), per = {}, n = 0;
    g.leaks.forEach(function (l) { per[up(l.ssc)] = (per[up(l.ssc)] || 0) + 1; });
    g.leaks.forEach(function (l) {
        var k = up(l.ssc); if (!set.has(k)) return;
        if (!fmModeMatch({ mode: per[k] === 1 ? id : id + '_' + String(l.name).replace(/[^A-Za-z0-9_\-]/g, '_') }, 0, d.modes)) return;
        var fm = { failureModel: '0', probabilityType: 'probability', timeToOperate: l.missionH, data: { units: 'h', mean: nstr(l.lambdaH || 0) } };
        if (!(d.k === 'scale' ? scaleFm(fm, d.what, d.by) : setFmAttr(fm, d.attr, d.value))) return;
        var lam = parseFloat(fm.data.mean);
        if (lam !== +(l.lambdaH || 0)) { if (l.lambdaH > 0 && isFinite(+l.rate)) l.rate = +l.rate * lam / l.lambdaH; l.lambdaH = lam; }   // the statement's rate in its own units, for the description
        l.missionH = fm.timeToOperate; n++;
    });
    if (n) doc.projectSettings = Object.assign({}, ps, { sys3dDerivedJson: JSON.stringify(g) });
    return n;
}
function scaleFm(fm, what, k) {
    var model = String(fm.failureModel || '0'), u = fm.data && fm.data.units, d = fm.data = fm.data || {};
    var mul = function (x) { var v = parseFloat(x); return isFinite(v) ? nstr(v * k) : x; };
    var isRate = model === '2' || model === '3' || model === '4' || (model === '0' && (u === 'h' || u === 'y' || u === 'hft'));
    var isProb = model === '1' || (model === '0' && (u === 'd' || !u));
    if (what === 'RATE' && !isRate) return false;
    if (what === 'PROBABILITY' && !isProb) return false;
    if (what !== 'RATE' && what !== 'PROBABILITY' && what !== 'MEAN' && what !== 'FAILURE') throw WiseError('SCALE ' + what + ': use RATE, PROBABILITY, MEAN or FAILURE');
    if (model === '6' || model === '5' || fm.probabilityType === 'qualitative' || fm.probabilityType === 'screened') return false;
    if (fm.lambda !== undefined && fm.lambda !== '' && (model === '2' || model === '3' || model === '4')) fm.lambda = mul(fm.lambda);
    if (fm.demandProb !== undefined && fm.demandProb !== '' && model === '1') fm.demandProb = mul(fm.demandProb);
    if (d.mean !== undefined && d.mean !== '') d.mean = mul(d.mean);
    return true;
}
function failFm(fm) {   // as KUREAS-SYS's FAILED(...) keyword: the failure mode is certain
    return Object.assign({}, fm, { applicable: true, probabilityType: 'probability', failureModel: '0', failedOverride: true,
        data: Object.assign({}, fm.data || {}, { mean: '1', units: 'd', distribution_type: '', distribution_shape_parameter: '', distribution_scale_parameter: '' }) });
}
function deltaText(d) { return d.src; }
// ADD SSC: a new SSC in one or more systems of the case's model: a copy of another (LIKE), the same SSC shared into another system
// (the name already exists), or a new one with one failure mode (PROBABILITY = p on demand, or RATE = r /h with MISSION_TIME).
function maxId(doc) {
    var m = 0, see = function (v) { var n = +v; if (isFinite(n) && n > m) m = n; };
    (doc.systems || []).forEach(function (s) { (s.sscsInSystem || []).forEach(function (c) { see(c.id); (c.failureModes || []).forEach(function (f) { see(f.id); }); }); });
    (doc.projectElements || []).forEach(function (c) { see(c.id); });
    return m;
}
function addSsc(doc, d, run) {
    var U = universe(doc), have = U.map.get(d.name) || U.map.get(U.order.find(function (nm) { return up(nm) === up(d.name); }) || ''), id = maxId(doc);
    var nid = function () { id += 1; return id; }, base, how;
    if (d.like) {
        if (have) throw WiseError('ADD SSC ' + d.name + ' LIKE ' + d.like + ': the model already has an SSC ' + d.name + ' (leave out LIKE to add it to another system)', d.line);
        var src = U.map.get(d.like) || U.map.get(U.order.find(function (nm) { return up(nm) === up(d.like); }) || ''); if (!src) throw WiseError('ADD SSC ... LIKE ' + d.like + ': the model has no SSC ' + d.like, d.line);
        base = clone(src.ssc); how = 'a copy of ' + src.name;
    } else if (have) { base = clone(have.ssc); how = 'the model\u2019s SSC ' + have.name; }
    else {
        var pr = d.vals.PROBABILITY, rt = d.vals.RATE, mt = d.vals.MISSION_TIME;
        if (pr === undefined && rt === undefined) throw WiseError('ADD SSC ' + d.name + ': give LIKE an existing SSC, or PROBABILITY = p (on demand) or RATE = r /h with MISSION_TIME = t', d.line);
        var fm = pr !== undefined ? { mode: d.mode || 'FTO', probabilityType: 'probability', failureModel: '1', demandProb: nstr(pr), applicable: true, effects: [], data: { failure_mode: d.mode || 'FTO', description: 'Fails on demand', units: 'd', mean: nstr(pr), distribution_type: '' } }
            : { mode: d.mode || 'FTR', probabilityType: 'probability', failureModel: '2', lambda: nstr(rt), missionTime: nstr(mt === undefined ? 24 : mt), applicable: true, effects: [], data: { failure_mode: d.mode || 'FTR', description: 'Fails to run', units: 'h', mean: nstr(rt), distribution_type: '' } };
        base = { name: d.name, description: '', sscType: '', label: '', failureModes: [fm], ccf: { use: 'none' } }; how = 'a new SSC (' + (pr !== undefined ? 'P = ' + nstr(pr) + ' on demand' : 'rate ' + nstr(rt) + ' /h, mission ' + nstr(mt === undefined ? 24 : mt) + ' h') + ')';
    }
    if (!have || d.like) { base.name = d.name; base.id = nid(); (base.failureModes || []).forEach(function (f) { f.id = nid(); }); }
    if (d.desc != null) base.description = d.desc;
    if (d.type != null) { base.sscType = d.type; if (!base.label) base.label = d.type; }
    if (d.module != null) base.moduleId = d.module;
    if (d.train != null) base.trainId = d.train;
    if ((have && !d.like) && Object.keys(d.vals).length) run.say('Line ' + d.line + ': ADD SSC ' + d.name + ' adds the model\u2019s own SSC; its PROBABILITY / RATE are not changed (use SET ... FOR ' + d.name + ')', 'warn', d.line);
    else if (d.like) Object.keys(d.vals).forEach(function (a) { base.failureModes = (base.failureModes || []).map(function (f) { var f2 = clone(f); setFmAttr(f2, a, d.vals[a]); return f2; }); });
    var to = [];
    d.systems.forEach(function (k) {
        var sy = findSystem(doc, k); if (!sy) throw WiseError('ADD SSC: the model has no system ' + k, d.line);
        if ((sy.sscsInSystem || []).some(function (c) { return up(c.name) === up(d.name); })) throw WiseError('ADD SSC: system ' + (sy.acronym || sy.name) + ' already has ' + d.name, d.line);
        (sy.sscsInSystem = sy.sscsInSystem || []).push(clone(base)); to.push(sy.acronym || sy.name);
    });
    return 'SSC ' + d.name + ' added to ' + to.join(', ') + ' (' + how + '); use it in the logic with USE SCRIPT or REDEFINE';
}
// FAIL SYSTEM: the system cannot work in this case. An SSC OOS-<system> (failed, P = 1) joins the system, and each of its
// SYSTEM WORKS = expressions becomes OOS-<system> AND ( expression ), so every analysis that uses the system (its own solve,
// SUBSYS, the event trees of KUREAS-SEQ) sees it failed, and the cut sets name the reason.
function failSystem(doc, k, d, B, run) {
    var sy = findSystem(doc, k); if (!sy) throw WiseError('FAIL SYSTEM: the model has no system ' + k, d.line);
    var key = sy.acronym || sy.name, nm = 'OOS-' + String(key).replace(/[^A-Za-z0-9_]/g, '_');
    if ((sy.sscsInSystem || []).some(function (c) { return c.name === nm; })) return 'system ' + key + ' already out of service';
    if (B.scripts[key] || B.scripts[sy.id]) run.say('Line ' + d.line + ': FAIL SYSTEM ' + key + ' with USE SCRIPT for the same system: the script replaces the logic, so the system is not failed', 'warn', d.line);
    var t = (sy.systemLogic || []).slice(), out = [], n = 0;
    for (var i = 0; i < t.length; i++) {
        var tk = t[i];
        if (tk && tk.type === 'keyword' && tk.value === 'SYSTEM WORKS =') {
            out.push(tk, { type: 'ssc', value: nm, deletable: true }, { type: 'keyword', value: 'AND', deletable: true }, { type: 'keyword', value: '(', deletable: true });
            for (i = i + 1; i < t.length; i++) { var u = t[i]; if (u.type === 'eol' || (u.type === 'keyword' && up(u.value) === 'UNLESS')) { out.push({ type: 'keyword', value: ')', deletable: true }, u); break; } out.push(u); }
            if (i >= t.length) out.push({ type: 'keyword', value: ')', deletable: true });
            n++; continue;
        }
        out.push(tk);
    }
    if (!n) throw WiseError('FAIL SYSTEM ' + key + ': the system has no SYSTEM WORKS = expression', d.line);
    var id = maxId(doc);
    (sy.sscsInSystem = sy.sscsInSystem || []).push({ id: id + 1, name: nm, description: 'System ' + key + ' out of service (KUREAS-WISE)', sscType: '', label: '', moduleId: (sy.sscsInSystem[0] || {}).moduleId,
        failureModes: [{ id: id + 2, mode: 'OOS', probabilityType: 'probability', failureModel: '0', applicable: true, effects: [], data: { failure_mode: 'OOS', description: 'Out of service', units: 'd', mean: '1', distribution_type: '' } }], ccf: { use: 'none' } });
    sy.systemLogic = out;
    return 'system ' + key + ' out of service (' + nm + ' = failed, AND-ed into ' + n + ' SYSTEM WORKS expression' + (n === 1 ? '' : 's') + ')';
}

// ---------------------------------------------------------------------------------------------------------------- risk level schemes
// A scheme names its metric and an ordered list of levels (lowest metric first), each with a colour and a rule with explicit
// inclusivity. Presets ship with KUREAS; the project may hold its own (Library), and a script may define one (RISK LEVELS ... { }).
var METRICS = { FREQUENCY: 'Frequency (/yr) of the item classified', DELTA_FREQUENCY: 'f - f(base): the increase over the baseline (/yr)',
    EXPOSURE_DELTA: 'Increase x exposure time / 1 yr: the annualized increase of a window (the SDP form of delta CDF)', INCREMENTAL_PROBABILITY: 'Integral of the increase over a window (ICDP / ILERP)',
    PROBABILITY: 'A probability or unavailability', IMPORTANCE: 'An importance measure of a basic event (Applies to: the measure, FV, RAW, RRW, ...)', CONSEQUENCE: 'An end state consequence', EXPRESSION: 'A value given by the script' };
var PRESETS = [
    { name: 'NEI 18-04 LBE categories', metric: 'FREQUENCY', units: '/plant-yr', appliesTo: 'SEQUENCES', preset: true, basis: 'NEI 18-04 Rev. 1, licensing basis event frequency categories (AOO, DBE, BDBE)',
      levels: [{ name: 'Below BDBE', label: 'Below the beyond design basis event range', color: '#e5e7eb', lo: null, hi: 5e-7, hiInc: false },
               { name: 'BDBE', label: 'Beyond design basis event', color: '#fbbf24', lo: 5e-7, loInc: true, hi: 1e-4, hiInc: true },
               { name: 'DBE', label: 'Design basis event', color: '#34d399', lo: 1e-4, loInc: false, hi: 1e-2, hiInc: true },
               { name: 'AOO', label: 'Anticipated operational occurrence', color: '#60a5fa', lo: 1e-2, loInc: false, hi: null }] },
    { name: 'IMC 0609 SDP (delta CDF)', metric: 'EXPOSURE_DELTA', units: '/yr', appliesTo: 'WINDOWS', preset: true, basis: 'NRC Inspection Manual Chapter 0609, significance determination process (delta CDF)',
      levels: [{ name: 'Green', label: 'Very Low', color: '#2e9e4f', lo: null, hi: 1e-6, hiInc: true },
               { name: 'White', label: 'Low to Moderate', color: '#ffffff', lo: 1e-6, loInc: false, hi: 1e-5, hiInc: true },
               { name: 'Yellow', label: 'Substantial', color: '#f2c230', lo: 1e-5, loInc: false, hi: 1e-4, hiInc: true },
               { name: 'Red', label: 'High', color: '#c8312b', lo: 1e-4, loInc: false, hi: null }] },
    { name: 'NUMARC 93-01 (ICDP)', metric: 'INCREMENTAL_PROBABILITY', units: '', appliesTo: 'WINDOWS', preset: true, basis: 'NUMARC 93-01, configuration risk management under 10 CFR 50.65(a)(4) (incremental core damage probability)',
      levels: [{ name: 'Normal work controls', label: 'Normal work controls', color: '#2e9e4f', lo: null, hi: 1e-6, hiInc: false },
               { name: 'Risk management actions', label: 'Assess non-quantifiable factors; risk management actions', color: '#f2c230', lo: 1e-6, loInc: true, hi: 1e-5, hiInc: true },
               { name: 'Not normally entered', label: 'Configuration should not normally be entered', color: '#c8312b', lo: 1e-5, loInc: false, hi: null }] }
    // the importance measure thresholds (metric IMPORTANCE, NUMARC 93-01) are kept in KUREAS-IMPMEASURES, which SYS and SEQ carry too
].concat(KUREAS_IMPMEASURES.PRESETS);
var SCHEME_ALIAS = { 'NEI 18-04': 'NEI 18-04 LBE categories', 'NEI 18-04 LBE': 'NEI 18-04 LBE categories', 'IMC 0609': 'IMC 0609 SDP (delta CDF)', 'SDP': 'IMC 0609 SDP (delta CDF)', 'NUMARC 93-01': 'NUMARC 93-01 (ICDP)', 'ICDP': 'NUMARC 93-01 (ICDP)' };
// the level of a value: the one rule, kept in KUREAS-IMPMEASURES (levelOf), which the importance views use too
function classify(sc, x) { return KUREAS_IMPMEASURES.levelOf(sc, x); }
function checkScheme(sc) {   // gaps and overlaps between neighbouring levels (levels are kept lowest first)
    var out = [], L = sc.levels.slice().sort(function (a, b) { return (a.lo === null || a.lo === undefined ? -Infinity : a.lo) - (b.lo === null || b.lo === undefined ? -Infinity : b.lo); });
    if (L.length && L[0].lo !== null && L[0].lo !== undefined) out.push('nothing covers values below ' + L[0].lo);
    if (L.length && L[L.length - 1].hi !== null && L[L.length - 1].hi !== undefined) out.push('nothing covers values above ' + L[L.length - 1].hi);
    for (var i = 1; i < L.length; i++) { var a = L[i - 1], b = L[i];
        if (a.hi !== b.lo) out.push(a.name + ' ends at ' + a.hi + ' but ' + b.name + ' starts at ' + b.lo);
        else if (a.hiInc === b.loInc) out.push(a.hiInc ? a.name + ' and ' + b.name + ' both include ' + a.hi : 'neither ' + a.name + ' nor ' + b.name + ' includes ' + a.hi); }
    sc.levels = L; return out;
}
function ruleText(l) {
    if ((l.lo === null || l.lo === undefined) && (l.hi === null || l.hi === undefined)) return 'any X';
    if (l.lo === null || l.lo === undefined) return 'X ' + (l.hiInc ? '<=' : '<') + ' ' + nstr(l.hi);
    if (l.hi === null || l.hi === undefined) return 'X ' + (l.loInc ? '>=' : '>') + ' ' + nstr(l.lo);
    return nstr(l.lo) + (l.loInc ? ' <= ' : ' < ') + 'X' + (l.hiInc ? ' <= ' : ' < ') + nstr(l.hi);
}

// ---------------------------------------------------------------------------------------------------------------- plots (SVG)
var PAL = ['#2563eb', '#ea580c', '#0d9488', '#7c3aed', '#dc2626', '#65a30d', '#db2777', '#0891b2', '#a16207', '#4b5563'];
function sx(v) { return Math.round(v * 10) / 10; }
function xe(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function svgOpen(w, h, title) { return ['<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" font-family="Segoe UI, Arial, sans-serif" font-size="11">', '<rect width="' + w + '" height="' + h + '" fill="#ffffff"/>', title ? '<text x="' + (w / 2) + '" y="18" text-anchor="middle" font-size="13" font-weight="600" fill="#111827">' + xe(title) + '</text>' : '']; }
function niceLin(lo, hi, n) { if (hi <= lo) hi = lo + 1; var st = Math.pow(10, Math.floor(Math.log10((hi - lo) / n))), r = (hi - lo) / st / n; st *= r > 5 ? 10 : r > 2 ? 5 : r > 1 ? 2 : 1; var a = Math.floor(lo / st) * st, out = []; for (var v = a; v <= hi + st * 1e-9; v += st) out.push(+v.toPrecision(12)); return { lo: out[0], hi: out[out.length - 1], ticks: out }; }
function sci(v) { if (v === 0) return '0'; var a = Math.abs(v); if (a >= 0.01 && a < 1e4) return String(+v.toPrecision(3)); return v.toExponential(1).replace('e', 'E').replace('E+', 'E'); }
function axisScale(vals, log, pad) {
    var xs = vals.filter(function (v) { return v !== null && v !== undefined && isFinite(v) && (!log || v > 0); });
    if (!xs.length) xs = log ? [1e-6, 1e-3] : [0, 1];
    var lo = Math.min.apply(null, xs), hi = Math.max.apply(null, xs);
    if (log) { var a = Math.floor(Math.log10(lo)), b = Math.ceil(Math.log10(hi)); if (b <= a) b = a + 1; var t = []; for (var e = a; e <= b; e++) t.push(Math.pow(10, e)); return { log: true, lo: Math.pow(10, a), hi: Math.pow(10, b), ticks: t, f: function (v) { return (Math.log10(v) - a) / (b - a); } }; }
    if (pad !== false && lo > 0 && lo / hi < 0.5) lo = 0;
    var n = niceLin(lo, hi, 5); return { log: false, lo: n.lo, hi: n.hi, ticks: n.ticks, f: function (v) { return (v - n.lo) / (n.hi - n.lo || 1); } };
}
function dateTicks(t0, t1) {   // month starts (or days for short spans)
    var out = [], span = (t1 - t0) / 86400000, d = new Date(t0);
    if (span <= 45) { var step = span <= 15 ? 1 : 7; for (var x = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); x <= t1; x += step * 86400000) if (x >= t0) out.push(x); return out; }
    var m = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), k = span > 800 ? 3 : 1; if (m < t0) m = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    while (m <= t1) { out.push(m); var dd = new Date(m); m = Date.UTC(dd.getUTCFullYear(), dd.getUTCMonth() + k, 1); }
    return out;
}
var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function dateLabel(t, span) { var d = new Date(t); return span <= 45 ? MON[d.getUTCMonth()] + ' ' + d.getUTCDate() : MON[d.getUTCMonth()] + (d.getUTCMonth() === 0 ? ' ' + d.getUTCFullYear() : ''); }
function legend(out, items, x, y) { items.forEach(function (it, i) { var yy = y + i * 15; out.push('<rect x="' + x + '" y="' + (yy - 8) + '" width="10" height="10" fill="' + it.color + '" stroke="#6b7280" stroke-width="0.5"/><text x="' + (x + 14) + '" y="' + (yy + 1) + '" fill="#374151">' + xe(it.label) + '</text>'); }); }
function plotBarsH(title, rows, xlabel, log) {   // rows: [{ label, v, color }]
    var W = 760, rowH = 18, H = 60 + rows.length * rowH + 30, L = 230, Rr = 30, out = svgOpen(W, H, title);
    var S = axisScale(rows.map(function (r) { return r.v; }), log), pw = W - L - Rr, y0 = 34;
    S.ticks.forEach(function (t) { var x = L + S.f(t) * pw; out.push('<line x1="' + sx(x) + '" y1="' + y0 + '" x2="' + sx(x) + '" y2="' + (y0 + rows.length * rowH) + '" stroke="#e5e7eb"/><text x="' + sx(x) + '" y="' + (y0 + rows.length * rowH + 14) + '" text-anchor="middle" fill="#6b7280">' + sci(t) + '</text>'); });
    rows.forEach(function (r, i) { var y = y0 + i * rowH, v = log ? Math.max(r.v, S.lo) : r.v, x = L + S.f(v) * pw; out.push('<text x="' + (L - 6) + '" y="' + (y + 12) + '" text-anchor="end" fill="#111827">' + xe(r.label.length > 36 ? r.label.slice(0, 35) + '\u2026' : r.label) + '</text><rect x="' + L + '" y="' + (y + 3) + '" width="' + sx(Math.max(0, x - L)) + '" height="' + (rowH - 6) + '" fill="' + (r.color || PAL[0]) + '"/><text x="' + sx(x + 4) + '" y="' + (y + 12) + '" fill="#374151" font-size="10">' + sci(r.v) + '</text>'); });
    out.push('<text x="' + (L + pw / 2) + '" y="' + (H - 6) + '" text-anchor="middle" fill="#374151">' + xe(xlabel) + '</text></svg>');
    return out.join('\n');
}
function plotHist(title, mc) {
    var W = 760, H = 380, L = 70, Rr = 30, T = 36, B = 50, out = svgOpen(W, H, title), pw = W - L - Rr, ph = H - T - B;
    var nb = mc.hist.length, mx = Math.max.apply(null, mc.hist) || 1, lo = mc.lo, hi = mc.hi, bw = pw / nb;
    var X = function (v) { return L + (Math.log10(v) - lo) / ((hi - lo) || 1) * pw; };
    mc.hist.forEach(function (c, i) { var h = c / mx * ph; out.push('<rect x="' + sx(L + i * bw) + '" y="' + sx(T + ph - h) + '" width="' + sx(bw - 1) + '" height="' + sx(h) + '" fill="#93c5fd"/>'); });
    for (var e = Math.ceil(lo); e <= Math.floor(hi); e++) { var x = X(Math.pow(10, e)); out.push('<line x1="' + sx(x) + '" y1="' + (T + ph) + '" x2="' + sx(x) + '" y2="' + (T + ph + 4) + '" stroke="#6b7280"/><text x="' + sx(x) + '" y="' + (T + ph + 16) + '" text-anchor="middle" fill="#6b7280">1E' + e + '</text>'); }
    [['5th', mc.p05, '#6b7280'], ['50th', mc.p50, '#111827'], ['mean', mc.mean, '#dc2626'], ['95th', mc.p95, '#6b7280']].forEach(function (m, i) { if (!(m[1] > 0)) return; var x = X(m[1]); out.push('<line x1="' + sx(x) + '" y1="' + T + '" x2="' + sx(x) + '" y2="' + (T + ph) + '" stroke="' + m[2] + '" stroke-dasharray="4 3"/><text x="' + sx(x + 3) + '" y="' + (T + 12 + i * 12) + '" fill="' + m[2] + '" font-size="10">' + m[0] + ' ' + sci(m[1]) + '</text>'); });
    out.push('<line x1="' + L + '" y1="' + (T + ph) + '" x2="' + (L + pw) + '" y2="' + (T + ph) + '" stroke="#374151"/><text x="' + (L + pw / 2) + '" y="' + (H - 10) + '" text-anchor="middle" fill="#374151">Probability (log scale), ' + mc.n + ' samples, seed ' + mc.seed + '</text></svg>');
    return out.join('\n');
}
function plotXY(title, pts, o) {   // pts: [{ x, y, label }]; o: { kind, logX, logY, xlabel, ylabel, xdates }
    var W = 760, H = 400, L = 80, Rr = 40, T = 36, B = 54, out = svgOpen(W, H, title), pw = W - L - Rr, ph = H - T - B;
    var SX = o.kind === 'BAR' ? null : axisScale(pts.map(function (p) { return p.x; }), o.logX), SY = axisScale(pts.map(function (p) { return p.y; }), o.logY);
    SY.ticks.forEach(function (t) { var y = T + ph - SY.f(t) * ph; out.push('<line x1="' + L + '" y1="' + sx(y) + '" x2="' + (L + pw) + '" y2="' + sx(y) + '" stroke="#e5e7eb"/><text x="' + (L - 6) + '" y="' + sx(y + 4) + '" text-anchor="end" fill="#6b7280">' + sci(t) + '</text>'); });
    if (o.kind === 'BAR') {
        var bw = pw / Math.max(1, pts.length);
        pts.forEach(function (p, i) { var v = o.logY ? Math.max(p.y, SY.lo) : p.y, h = SY.f(v) * ph; out.push('<rect x="' + sx(L + i * bw + bw * 0.15) + '" y="' + sx(T + ph - h) + '" width="' + sx(bw * 0.7) + '" height="' + sx(h) + '" fill="' + PAL[0] + '"/><text x="' + sx(L + i * bw + bw / 2) + '" y="' + (T + ph + 14) + '" text-anchor="middle" fill="#374151">' + xe(p.label) + '</text><text x="' + sx(L + i * bw + bw / 2) + '" y="' + sx(T + ph - h - 4) + '" text-anchor="middle" font-size="10" fill="#374151">' + sci(p.y) + '</text>'); });
    } else {
        SX.ticks.forEach(function (t) { var x = L + SX.f(t) * pw; out.push('<line x1="' + sx(x) + '" y1="' + T + '" x2="' + sx(x) + '" y2="' + (T + ph) + '" stroke="#f3f4f6"/><text x="' + sx(x) + '" y="' + (T + ph + 14) + '" text-anchor="middle" fill="#6b7280">' + (o.xdates ? fmtDate(t) : sci(t)) + '</text>'); });
        var P = pts.map(function (p) { return [L + SX.f(o.logX ? Math.max(p.x, SX.lo) : p.x) * pw, T + ph - SY.f(o.logY ? Math.max(p.y, SY.lo) : p.y) * ph, p]; });
        if (o.kind === 'LINE') out.push('<polyline fill="none" stroke="' + PAL[0] + '" stroke-width="2" points="' + P.map(function (q) { return sx(q[0]) + ',' + sx(q[1]); }).join(' ') + '"/>');
        P.forEach(function (q) { out.push('<circle cx="' + sx(q[0]) + '" cy="' + sx(q[1]) + '" r="4.5" fill="' + PAL[0] + '"/>' + (q[2].label ? '<text x="' + sx(q[0] + 7) + '" y="' + sx(q[1] - 6) + '" fill="#111827">' + xe(q[2].label) + '</text>' : '')); });
    }
    out.push('<line x1="' + L + '" y1="' + (T + ph) + '" x2="' + (L + pw) + '" y2="' + (T + ph) + '" stroke="#374151"/><line x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + (T + ph) + '" stroke="#374151"/>');
    out.push('<text x="' + (L + pw / 2) + '" y="' + (H - 8) + '" text-anchor="middle" fill="#374151">' + xe(o.xlabel || '') + (o.logX ? ' (log)' : '') + '</text>');
    out.push('<text transform="translate(16 ' + (T + ph / 2) + ') rotate(-90)" text-anchor="middle" fill="#374151">' + xe(o.ylabel || '') + (o.logY ? ' (log)' : '') + '</text></svg>');
    return out.join('\n');
}
// the schedule: each group's frequency over the calendar (step lines), the scheme's bands behind them, the windows below
function plotSchedule(title, SR, sc, groupsShown) {
    var W = 900, G = SR.windows.length, H = 400 + Math.min(G, 14) * 13, L = 80, Rr = 150, T = 36, ph = 280, pw = W - L - Rr, out = svgOpen(W, H, title);
    var gs = groupsShown || SR.groups, vals = []; SR.intervals.forEach(function (iv) { gs.forEach(function (g) { vals.push(iv.f[g]); if (iv.u && iv.u[g]) { if (iv.u[g].p05 > 0) vals.push(iv.u[g].p05); vals.push(iv.u[g].p95); } }); });
    var SY = axisScale(vals, true), X = function (t) { return L + (t - SR.from) / (SR.to - SR.from) * pw; }, Y = function (v) { return T + ph - SY.f(Math.max(v, SY.lo)) * ph; };
    if (sc && (sc.metric === 'FREQUENCY')) sc.levels.forEach(function (l) { var a = l.lo === null || l.lo === undefined ? SY.lo : Math.max(SY.lo, Math.min(SY.hi, l.lo)), b = l.hi === null || l.hi === undefined ? SY.hi : Math.max(SY.lo, Math.min(SY.hi, l.hi)); if (b <= a) return; out.push('<rect x="' + L + '" y="' + sx(Y(b)) + '" width="' + pw + '" height="' + sx(Y(a) - Y(b)) + '" fill="' + l.color + '" fill-opacity="0.18"/><text x="' + (L + pw - 4) + '" y="' + sx(Y(b) + 12) + '" text-anchor="end" font-size="10" fill="#6b7280">' + xe(l.name) + '</text>'); });
    SY.ticks.forEach(function (t) { var y = Y(t); out.push('<line x1="' + L + '" y1="' + sx(y) + '" x2="' + (L + pw) + '" y2="' + sx(y) + '" stroke="#e5e7eb"/><text x="' + (L - 6) + '" y="' + sx(y + 4) + '" text-anchor="end" fill="#6b7280">' + sci(t) + '</text>'); });
    var span = (SR.to - SR.from) / 86400000; dateTicks(SR.from, SR.to).forEach(function (t) { var x = X(t); out.push('<line x1="' + sx(x) + '" y1="' + T + '" x2="' + sx(x) + '" y2="' + (T + ph) + '" stroke="#f3f4f6"/><text x="' + sx(x) + '" y="' + (T + ph + 14) + '" text-anchor="middle" fill="#6b7280">' + dateLabel(t, span) + '</text>'); });
    if (SR.unc) gs.forEach(function (g, gi) { var col = PAL[gi % PAL.length], up2 = [], lo2 = [];   // the 5th to 95th percentile band of each interval
        SR.intervals.forEach(function (iv) { var u = iv.u && iv.u[g]; if (!u) return; up2.push(sx(X(iv.from)) + ',' + sx(Y(u.p95))); up2.push(sx(X(iv.to)) + ',' + sx(Y(u.p95))); lo2.unshift(sx(X(iv.from)) + ',' + sx(Y(u.p05))); lo2.unshift(sx(X(iv.to)) + ',' + sx(Y(u.p05))); });
        if (up2.length) out.push('<polygon fill="' + col + '" fill-opacity="0.16" stroke="none" points="' + up2.concat(lo2).join(' ') + '"/>'); });
    gs.forEach(function (g, gi) { var col = PAL[gi % PAL.length], pts = [];
        SR.intervals.forEach(function (iv) { pts.push(sx(X(iv.from)) + ',' + sx(Y(iv.f[g]))); pts.push(sx(X(iv.to)) + ',' + sx(Y(iv.f[g]))); });
        out.push('<polyline fill="none" stroke="' + col + '" stroke-width="2" points="' + pts.join(' ') + '"/>'); });
    out.push('<line x1="' + L + '" y1="' + (T + ph) + '" x2="' + (L + pw) + '" y2="' + (T + ph) + '" stroke="#374151"/><line x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + (T + ph) + '" stroke="#374151"/>');
    out.push('<text transform="translate(16 ' + (T + ph / 2) + ') rotate(-90)" text-anchor="middle" fill="#374151">Frequency of negative end states (/yr, log)</text>');
    legend(out, gs.map(function (g, gi) { return { label: g + ' (base ' + sci(SR.base[g]) + ')', color: PAL[gi % PAL.length] }; }), L + pw + 14, T + 10);
    if (SR.unc) out.push('<text x="' + (L + pw + 14) + '" y="' + (T + 16 + gs.length * 16) + '" fill="#6b7280" font-size="10">Bands: 5th\u201395th</text><text x="' + (L + pw + 14) + '" y="' + (T + 29 + gs.length * 16) + '" fill="#6b7280" font-size="10">percentile, ' + SR.unc.n + ' trials</text>');
    var y0 = T + ph + 30; out.push('<text x="' + L + '" y="' + (y0 - 4) + '" fill="#374151" font-weight="600">Out of service and modes</text>');
    SR.windows.slice(0, 14).forEach(function (w, i) { var y = y0 + i * 13; out.push('<rect x="' + sx(X(Math.max(w.from, SR.from))) + '" y="' + (y + 2) + '" width="' + sx(Math.max(2, X(Math.min(w.to, SR.to)) - X(Math.max(w.from, SR.from)))) + '" height="9" fill="' + (w.k === 'mode' ? '#a78bfa' : '#9ca3af') + '"/><text x="' + (L + pw + 14) + '" y="' + (y + 10) + '" fill="#374151" font-size="10">' + xe(w.label.length > 26 ? w.label.slice(0, 25) + '\u2026' : w.label) + '</text>'); });
    out.push('</svg>'); return out.join('\n');
}
// the schedule in 3D: calendar along the floor, one ribbon per group in depth, log frequency up; each step coloured by its level
// the schedule in 3D: calendar x group x log frequency, coloured by level; view { az, el } in degrees turns it (0.3.5: rotatable)
function plotSchedule3D(title, SR, sc, metricOf, view) {
    var gs = SR.groups, nG = gs.length, W = 1000, H = 640, out = svgOpen(W, H, title);   // 0.3.5: closer to the drawing's own shape, so it fills the pane
    var vals = []; SR.intervals.forEach(function (iv) { gs.forEach(function (g) { vals.push(iv.f[g]); }); }); var SZ = axisScale(vals, true);
    view = view || {}; var az = (view.az === undefined ? 32 : view.az) * Math.PI / 180, el = Math.max(5, Math.min(85, view.el === undefined ? 26 : view.el)) * Math.PI / 180;
    var LEN = 640, DG = 62, ZH = 300, ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
    var raw = function (t, gi, z) { var X = (t - SR.from) / (SR.to - SR.from) * LEN - LEN / 2, Y = gi * DG - nG * DG / 2, Zv = z * ZH, xr = X * ca + Y * sa, yr = -X * sa + Y * ca; return [xr, -Zv * ce - yr * se, yr]; };
    var back = raw(SR.from + (SR.to - SR.from) / 2, nG, 0)[2] >= raw(SR.from + (SR.to - SR.from) / 2, 0, 0)[2] ? nG : 0, front = back === nG ? 0 : nG, fdir = back === nG ? -1 : 1;
    var sideT = raw(SR.from, nG / 2, 0)[2] >= raw(SR.to, nG / 2, 0)[2] ? SR.from : SR.to, otherT = sideT === SR.from ? SR.to : SR.from;
    var band = function (i) { return front + fdir * (0.4 + (i % 3) * 0.32); }, labDepth = front + fdir * 1.55;
    var cs = []; [SR.from, SR.to].forEach(function (t) { [labDepth, back].forEach(function (gi) { [0, 1].forEach(function (z) { cs.push(raw(t, gi, z)); }); }); });
    var mnx = Math.min.apply(null, cs.map(function (c) { return c[0]; })), mxx = Math.max.apply(null, cs.map(function (c) { return c[0]; })), mny = Math.min.apply(null, cs.map(function (c) { return c[1]; })), mxy = Math.max.apply(null, cs.map(function (c) { return c[1]; }));
    var L0 = 90, T0 = 40, AW = W - 230 - L0, AH = H - 36 - T0, k = Math.min(AW / Math.max(1, mxx - mnx), AH / Math.max(1, mxy - mny));
    var P = function (t, gi, z) { var r = raw(t, gi, z); return [L0 + (r[0] - mnx) * k + (AW - (mxx - mnx) * k) / 2, T0 + (r[1] - mny) * k + (AH - (mxy - mny) * k) / 2, r[2]]; };
    var Z = function (v) { return SZ.f(Math.max(v, SZ.lo)); };
    var pt = function (q) { return sx(q[0]) + ',' + sx(q[1]); };
    // floor, back wall and side wall (the far ones for this view)
    out.push('<polygon points="' + [P(SR.from, 0, 0), P(SR.to, 0, 0), P(SR.to, nG, 0), P(SR.from, nG, 0)].map(pt).join(' ') + '" fill="#f8fafc" stroke="#cbd5e1"/>');
    out.push('<polygon points="' + [P(SR.from, back, 0), P(SR.to, back, 0), P(SR.to, back, 1), P(SR.from, back, 1)].map(pt).join(' ') + '" fill="#f9fafb" stroke="#e5e7eb"/>');
    out.push('<polygon points="' + [P(sideT, 0, 0), P(sideT, nG, 0), P(sideT, nG, 1), P(sideT, 0, 1)].map(pt).join(' ') + '" fill="#f3f4f6" stroke="#e5e7eb"/>');
    SZ.ticks.forEach(function (t) { var z = Z(t), a = P(sideT, back, z), b = P(otherT, back, z), c = P(sideT, front, z); out.push('<polyline fill="none" stroke="#e5e7eb" points="' + pt(c) + ' ' + pt(a) + ' ' + pt(b) + '"/><text x="' + sx(c[0] - 6) + '" y="' + sx(c[1] + 4) + '" text-anchor="end" fill="#6b7280">' + sci(t) + '</text>'); });
    var span = (SR.to - SR.from) / 86400000; dateTicks(SR.from, SR.to).forEach(function (t) { var a = P(t, front, 0), b = P(t, back, 0), lb = P(t, labDepth, 0), a0 = P(t, front + fdir * 1.3, 0); out.push('<line x1="' + sx(a0[0]) + '" y1="' + sx(a0[1]) + '" x2="' + sx(a[0]) + '" y2="' + sx(a[1]) + '" stroke="#e5e7eb" stroke-dasharray="2 3"/><line x1="' + sx(a[0]) + '" y1="' + sx(a[1]) + '" x2="' + sx(b[0]) + '" y2="' + sx(b[1]) + '" stroke="#e2e8f0"/><text x="' + sx(lb[0]) + '" y="' + sx(lb[1] + 4) + '" text-anchor="middle" fill="#6b7280">' + dateLabel(t, span) + '</text>'); });
    // windows on the floor, in front: out of service (grey) and modes (purple), as bars
    SR.windows.forEach(function (w, i) { var d0 = band(i), d1 = d0 + fdir * 0.24, t0 = Math.max(w.from, SR.from), t1 = Math.max(Math.min(w.to, SR.to), t0 + (SR.to - SR.from) / 400);
        out.push('<polygon points="' + [P(t0, d0, 0), P(t1, d0, 0), P(t1, d1, 0), P(t0, d1, 0)].map(pt).join(' ') + '" fill="' + (w.k === 'mode' ? '#7c3aed' : '#475569') + '" fill-opacity="0.9" stroke="' + (w.k === 'mode' ? '#5b21b6' : '#1f2937') + '" stroke-width="0.6"><title>' + xe(w.label) + '</title></polygon>'); });
    // ribbons, far to near (and each ribbon's intervals far to near)
    var order = gs.map(function (g, gi) { return gi; }).sort(function (x, y) { return P(SR.from + (SR.to - SR.from) / 2, y + 0.5, 0)[2] - P(SR.from + (SR.to - SR.from) / 2, x + 0.5, 0)[2]; });
    order.forEach(function (gi) {
        var g = gs[gi], d = gi + 0.5, ivs = SR.intervals.slice().sort(function (x, y) { return P((y.from + y.to) / 2, d, 0)[2] - P((x.from + x.to) / 2, d, 0)[2]; });
        ivs.forEach(function (iv) {
            var v = iv.f[g], z = Z(v), lv = sc ? classify(sc, metricOf(iv, g)) : null, col = lv ? lv.color : PAL[gi % PAL.length];
            var t1 = Math.max(iv.to, iv.from + (SR.to - SR.from) / 300);   // a short window stays visible
            var a = P(iv.from, d, 0), b = P(t1, d, 0), c = P(t1, d, z), e = P(iv.from, d, z), c2 = P(t1, d + 0.35, z), e2 = P(iv.from, d + 0.35, z);
            out.push('<polygon points="' + [a, b, c, e].map(pt).join(' ') + '" fill="' + col + '" fill-opacity="0.85" stroke="#374151" stroke-width="0.4"/>');
            out.push('<polygon points="' + [e, c, c2, e2].map(pt).join(' ') + '" fill="' + col + '" fill-opacity="0.55" stroke="#374151" stroke-width="0.3"/>');
        });
        var lab = P(otherT, d, 0); out.push('<text x="' + sx(lab[0] + 8) + '" y="' + sx(lab[1] + 4) + '" fill="#111827" font-weight="600">' + xe(g) + '</text>');
    });
    var zl = P(sideT, front, 0.5); out.push('<text transform="translate(' + sx(zl[0] - 62) + ' ' + sx(zl[1]) + ') rotate(-90)" text-anchor="middle" fill="#374151">Frequency (/yr, log)</text>');
    if (sc) legend(out, sc.levels.slice().reverse().map(function (l) { return { label: l.name + (l.label && l.label !== l.name ? ' — ' + l.label : ''), color: l.color }; }), W - 215, 50);
    if (sc) out.push('<text x="' + (W - 215) + '" y="38" fill="#374151" font-weight="600">' + xe(sc.name) + '</text>');
    out.push('<text x="' + (W - 215) + '" y="' + (60 + (sc ? sc.levels.length * 15 : 0) + 10) + '" fill="#6b7280" font-size="10">Floor bars: out of service grey, modes purple</text>');
    out.push('<text x="' + (W - 215) + '" y="' + (74 + (sc ? sc.levels.length * 15 : 0) + 10) + '" fill="#6b7280" font-size="10">Drag the figure to turn it</text></svg>');
    return out.join('\n');
}
function plotSeries(title, ts, series) {   // simulation time series: one line per series, its own scale shown in the legend (max)
    var W = 820, H = 400, L = 70, Rr = 210, T = 36, B = 50, out = svgOpen(W, H, title), pw = W - L - Rr, ph = H - T - B;
    var tmax = ts.length ? ts[ts.length - 1] : 1, hours = tmax > 7200, tu = hours ? 3600 : 60, X = function (t) { return L + t / (tmax || 1) * pw; };
    var mxs = series.map(function (sr) { return Math.max.apply(null, sr.ys.filter(function (y) { return y !== null; }).map(Math.abs).concat([0])); }), pos = mxs.filter(function (m) { return m > 0; });
    var rel = pos.length > 1 && Math.max.apply(null, pos) / Math.min.apply(null, pos) > 20;   // very different scales: each series as a share of its own maximum
    if (rel) series = series.map(function (sr, i) { return { label: sr.label, ys: sr.ys.map(function (y) { return y === null || !mxs[i] ? y : y / mxs[i] * 100; }), max: mxs[i] }; });
    var all = []; series.forEach(function (sr) { sr.ys.forEach(function (y) { if (y !== null) all.push(y); }); }); var SY = axisScale(all.concat([0]), false);
    if (rel) out.push('<text transform="translate(16 ' + (T + ph / 2) + ') rotate(-90)" text-anchor="middle" fill="#374151">% of each field\u2019s maximum</text>');
    SY.ticks.forEach(function (t) { var y = T + ph - SY.f(t) * ph; out.push('<line x1="' + L + '" y1="' + sx(y) + '" x2="' + (L + pw) + '" y2="' + sx(y) + '" stroke="#e5e7eb"/><text x="' + (L - 6) + '" y="' + sx(y + 4) + '" text-anchor="end" fill="#6b7280">' + sci(t) + '</text>'); });
    niceLin(0, tmax / tu, 6).ticks.forEach(function (t) { var x = X(t * tu); if (x > L + pw + 1) return; out.push('<text x="' + sx(x) + '" y="' + (T + ph + 14) + '" text-anchor="middle" fill="#6b7280">' + sci(t) + '</text>'); });
    series.forEach(function (sr, i) { var pts = []; sr.ys.forEach(function (y, k) { if (y !== null) pts.push(sx(X(ts[k])) + ',' + sx(T + ph - SY.f(y) * ph)); }); out.push('<polyline fill="none" stroke="' + PAL[i % PAL.length] + '" stroke-width="2" points="' + pts.join(' ') + '"/>'); });
    out.push('<line x1="' + L + '" y1="' + (T + ph) + '" x2="' + (L + pw) + '" y2="' + (T + ph) + '" stroke="#374151"/><line x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + (T + ph) + '" stroke="#374151"/>');
    out.push('<text x="' + (L + pw / 2) + '" y="' + (H - 10) + '" text-anchor="middle" fill="#374151">Simulated time (' + (hours ? 'h' : 'min') + ')</text>');
    legend(out, series.map(function (sr, i) { var mx = sr.max !== undefined ? sr.max : Math.max.apply(null, sr.ys.filter(function (y) { return y !== null; }).concat([-Infinity])); return { label: (sr.label.length > 26 ? sr.label.slice(0, 25) + '\u2026' : sr.label) + (isFinite(mx) ? ' (max ' + sci(mx) + ')' : ''), color: PAL[i % PAL.length] }; }), L + pw + 14, T + 10);
    out.push('</svg>'); return out.join('\n');
}
function plotGantt(title, SR, colorOf) {
    var n = SR.windows.length, W = 960, H = 70 + n * 20 + 30, L = 300, Rr = 30, T = 36, pw = W - L - Rr, out = svgOpen(W, H, title);
    var X = function (t) { return L + (t - SR.from) / (SR.to - SR.from) * pw; }, span = (SR.to - SR.from) / 86400000;
    dateTicks(SR.from, SR.to).forEach(function (t) { var x = X(t); out.push('<line x1="' + sx(x) + '" y1="' + T + '" x2="' + sx(x) + '" y2="' + (T + n * 20) + '" stroke="#e5e7eb"/><text x="' + sx(x) + '" y="' + (T + n * 20 + 14) + '" text-anchor="middle" fill="#6b7280">' + dateLabel(t, span) + '</text>'); });
    SR.windows.forEach(function (w, i) { var y = T + i * 20, c = colorOf(w); out.push('<text x="' + (L - 6) + '" y="' + (y + 14) + '" text-anchor="end" fill="#111827">' + xe(w.label.length > 44 ? w.label.slice(0, 43) + '\u2026' : w.label) + '</text><rect x="' + sx(X(Math.max(w.from, SR.from))) + '" y="' + (y + 4) + '" width="' + sx(Math.max(3, X(Math.min(w.to, SR.to)) - X(Math.max(w.from, SR.from)))) + '" height="13" fill="' + c.color + '" stroke="#374151" stroke-width="0.5"><title>' + xe(c.text || '') + '</title></rect>'); });
    out.push('</svg>'); return out.join('\n');
}

// ---------------------------------------------------------------------------------------------------------------- what a case changes
var FM_FIELDS = ['probabilityType', 'failureModel', 'lambda', 'missionTime', 'timeToOperate', 'tauRepair', 'inspInterval', 'demandProb', 'demandN', 'pipeLength', 'data.mean', 'data.units', 'applicable'];
function getF(o, k) { var i = k.indexOf('.'); return i < 0 ? o[k] : (o[k.slice(0, i)] || {})[k.slice(i + 1)]; }
function diffSys(base, doc, B) {
    var out = [], seen = new Set(), bs = new Map((base.systems || []).map(function (s) { return [s.id, s]; }));
    var push = function (e) { var k = stable(e); if (seen.has(k) || out.length >= 500) return; seen.add(k); out.push(e); };
    (doc.systems || []).forEach(function (s) {
        var b = bs.get(s.id); if (!b) return;
        var tag = s.acronym || s.name;
        if (stable(b.systemLogic || []) !== stable(s.systemLogic || [])) push({ item: 'System ' + tag, field: 'HtSW script', old: 'project script', now: 'replaced' });
        var bm = new Map((b.sscsInSystem || []).map(function (c) { return [c.name, c]; }));
        (s.sscsInSystem || []).forEach(function (c) {
            var o = bm.get(c.name);
            if (!o) { push({ item: 'SSC ' + c.name, field: 'in system ' + tag, old: '', now: 'added' }); return; }
            if (stable(o.ccf || null) !== stable(c.ccf || null)) push({ item: 'SSC ' + c.name, field: 'CCF', old: o.ccf ? (o.ccf.use + (o.ccf.beta ? ' ' + o.ccf.beta : '')) : 'project', now: c.ccf ? (c.ccf.use + (c.ccf.beta ? ' ' + c.ccf.beta : '')) : 'project' });
            (c.failureModes || []).forEach(function (fm, i) { var ofm = (o.failureModes || [])[i]; if (!ofm) return;
                FM_FIELDS.forEach(function (k) { var a = getF(ofm, k), z = getF(fm, k); if (String(a == null ? '' : a) !== String(z == null ? '' : z)) push({ item: 'SSC ' + c.name + ' ' + (fm.mode || 'FM' + (i + 1)), field: k, old: a == null ? '' : String(a), now: z == null ? '' : String(z) }); });
            });
        });
    });
    var gb = leaksOf(base.projectSettings), gd = leaksOf(doc.projectSettings);
    if (gb && gd) gd.leaks.forEach(function (l, i) { var o = gb.leaks[i]; if (!o) return;
        [['missionH', 'missionTime'], ['lambdaH', 'rate (/h)']].forEach(function (p) { var a = o[p[0]], z = l[p[0]]; if (a !== z) push({ item: 'SSC ' + l.ssc + ' leak ' + l.name, field: p[1], old: a == null ? '' : nstr(a), now: z == null ? '' : nstr(z) }); });
    });
    Object.keys(B.scripts).forEach(function (k) { push({ item: 'System ' + k, field: 'HtSW script', old: 'project script', now: B.scripts[k] }); });
    B.redefine.forEach(function (r) { push({ item: 'System ' + r.system, field: '[' + r.module + ']', old: 'project definition', now: r.body }); });
    Object.keys(B.settings).forEach(function (k) { push({ item: 'Settings', field: k, old: String(((base.projectSettings || {})[k]) == null ? '' : (base.projectSettings || {})[k]), now: String(B.settings[k]) }); });
    return out;
}

// ---------------------------------------------------------------------------------------------------------------- interpreter
function Run(host, src, opts) {
    this.host = host; this.src = src; this.opts = opts || {};
    this.log = []; this.outputs = []; this.tables = []; this.asserts = []; this.reports = [];
    this.vars = Object.create(null); this.cases = new Map(); this.caseOrder = []; this.base = [];
    this.cur = null; this.inBase = false; this.name = this.opts.name || 'Evaluation'; this.seed = null;
    this.solves = []; this.cache = new Map(); this.buildCache = new Map(); this.read = new Set(); this.warned = new Set();
    this.loggedIE = new Set(); this.schemes = new Map(); this.defaultLevels = []; this.schedules = new Map(); this.usedSchemes = new Set();
    this.prevents = []; this.checks = []; this.disps = Object.create(null); this.dispRec = [];   // 0.4.0: Prevention Analysis
    this.contents = []; this.contentCur = null;   // 0.4.2: report content
    var self = this; PRESETS.concat((host.schemes && host.schemes()) || []).forEach(function (sc) { self.schemes.set(up(sc.name), clone(sc)); });
}
Run.prototype.scheme = function (nm, line) {
    var k = up(SCHEME_ALIAS[nm] || SCHEME_ALIAS[up(nm)] || nm), sc = this.schemes.get(k);
    if (!sc) { var hit = Array.from(this.schemes.values()).find(function (x) { return up(x.name).indexOf(up(nm)) === 0; }); sc = hit || null; }
    if (!sc) throw WiseError('No risk level scheme "' + nm + '" (schemes: ' + Array.from(this.schemes.values()).map(function (x) { return x.name; }).join('; ') + ')', line);
    this.usedSchemes.add(sc.name); return sc;
};
Run.prototype.say = function (text, level, line) { var e = { at: this.host.now ? this.host.now() : new Date().toISOString(), level: level || 'info', text: text, line: line || 0 }; this.log.push(e); if (this.opts.onLog) try { this.opts.onLog(e); } catch (x) { /* the window is gone */ } };
Run.prototype.progress = function (text) { if (this.opts.onProgress) try { this.opts.onProgress(text); } catch (e) { /* ignore */ } };
// what a module solve that the run waits on is given (host.solve's third argument): the module's progress after the statement's
// own text, and the run's Stop, which ends the wait
Run.prototype.waitHooks = function (text) { var self = this, base = String(text).replace(/\u2026$/, ''); this.progress(text); return { progress: function (t) { self.progress(base + ': ' + t + '\u2026'); }, stopped: function () { return self.stopped(); } }; };
Run.prototype.stopped = function () { return !!(this.opts.isStopped && this.opts.isStopped()); };
Run.prototype.baseDoc = function (M) {
    this.read.add(M);
    var j = this.host.docJson(M); if (!j) throw WiseError('The project has no ' + M + ' model');
    return j;
};
Run.prototype.caseOf = function (nm, line) {
    if (nm === null || nm === undefined) return null;
    var k = String(nm), c = this.cases.get(k);
    if (!c) throw WiseError('No case "' + k + '" (cases are defined with CASE "name" { ... } before they are used)', line);
    return c;
};
Run.prototype.deltasOf = function (c) {   // BASE first, then the chain of FROM cases, then the case's own
    var chain = [], seen = new Set(), x = c;
    while (x) { if (seen.has(x.name)) throw WiseError('Case "' + x.name + '" inherits from itself'); seen.add(x.name); chain.unshift(x); x = x.from ? this.caseOf(x.from, x.line) : null; }
    var out = this.base.slice(); chain.forEach(function (y) { out = out.concat(y.own); }); return out;
};
Run.prototype.build = function (c) {   // the case's model: the project SYS model with the case's deltas applied to a copy
    var ds = c ? this.deltasOf(c) : this.base.slice();
    var key = hash(stable(ds.map(function (d) { return d.key; })));
    var hit = this.buildCache.get(key); if (hit) return hit;
    var B = { key: key, deltas: ds, sysDoc: null, sysChanged: false, scripts: {}, redefine: [], settings: {}, ieFreq: {}, effects: [], changes: [] };
    var needSys = ds.some(function (d) { return d.target === 'SYS'; });
    if (needSys) {
        var doc = clone(this.baseDoc('SYS'));
        for (var i = 0; i < ds.length; i++) {
            var d = ds[i];
            if (d.target !== 'SYS') continue;
            B.effects.push({ line: d.line, text: d.src, effect: this.applySys(doc, d, B) });
        }
        B.sysDoc = doc; B.sysChanged = true;
        try { B.changes = diffSys(this.baseDoc('SYS'), doc, B); } catch (e) { B.changes = []; }
    }
    ds.forEach(function (d) { if (d.k === 'iefreq') { B.ieFreq[d.ie] = d.value; B.effects.push({ line: d.line, text: d.src, effect: 'frequency ' + fmtNum(d.value) + ' /yr' }); B.changes.push({ item: 'IE ' + d.ie, field: 'frequency (/yr)', old: 'project', now: nstr(d.value) }); } });
    this.buildCache.set(key, B);
    return B;
};
Run.prototype.applySys = function (doc, d, B) {
    var self = this, names, n = 0, ssc = 0;
    if (d.k === 'setting') { B.settings[d.setKey] = d.value; doc.projectSettings = Object.assign({}, doc.projectSettings || {}); doc.projectSettings[d.setKey] = d.value; return d.setKey + ' = ' + d.value; }
    if (d.k === 'sieset') {
        var ps = Object.assign({}, doc.projectSettings || {}), list6;
        try { list6 = JSON.parse(ps.sieJson || '[]'); } catch (e) { list6 = []; }
        if (!Array.isArray(list6)) list6 = [];
        var sie6 = list6.find(function (x) { return x && (up(String(x.id)) === up(d.sie) || up(String(x.name || '')) === up(d.sie)); });
        if (!sie6) throw WiseError('SET SIE: the project has no special IE ' + d.sie + ' (special IEs: ' + list6.map(function (x) { return x.id; }).join(', ') + ')', d.line);
        if (d.attr === 'METHOD') sie6.method = d.value;
        else if (d.attr === 'T_A') sie6.annualHours = String(d.value);
        else if (d.attr === 'MISSION_TIME') sie6.missionHours = String(d.value);
        else { sie6.roles = Object.assign({}, sie6.roles || {}); sie6.roles[d.event] = d.value; }
        ps.sieJson = JSON.stringify(list6); doc.projectSettings = ps; B.settings.sieJson = ps.sieJson;
        return 'special IE ' + sie6.id + ' ' + d.attr + (d.event ? ' ' + d.event : '') + ' = ' + d.value;
    }
    if (d.k === 'usescript') {
        var tgt = findSystem(doc, d.system); if (!tgt) throw WiseError('USE SCRIPT: the model has no system ' + d.system, d.line);
        var key = tgt.acronym || tgt.id;
        if (d.text != null) { B.scripts[key] = d.text; delete B.scriptsFrom; return 'HtSW script of ' + key + ' replaced (' + d.text.split('\n').length + ' lines)'; }
        var from = findSystem(doc, d.ofSystem); if (!from) throw WiseError('USE SCRIPT OF SYSTEM: the model has no system ' + d.ofSystem, d.line);
        delete B.scripts[key];
        tgt.systemLogic = clone(from.systemLogic || []);
        var have = new Set((tgt.sscsInSystem || []).map(function (c) { return c.name; })), added = [];
        (from.sscsInSystem || []).forEach(function (c) { if (!have.has(c.name)) { tgt.sscsInSystem.push(clone(c)); added.push(c.name); } });
        return 'HtSW script of ' + key + ' taken from ' + (from.acronym || from.name) + (added.length ? '; SSCs added: ' + added.join(', ') : '');
    }
    if (d.k === 'set3d') {   // a value in a 3D script: KEYWORD <number> in the statement that names the part
        var s3 = findSystem(doc, d.system); if (!s3) throw WiseError('SET 3D: the model has no system ' + d.system, d.line);
        var txt = (s3.view3d && s3.view3d.script) || ''; if (!txt) throw WiseError('SET 3D: system ' + d.system + ' has no 3D script', d.line);
        var esc = function (x) { return String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
        var stmts = txt.split(';'), hitN = 0, partRe = new RegExp('(^|[^A-Za-z0-9_-])' + esc(d.part) + '($|[^A-Za-z0-9_-])', 'i'), kwRe = new RegExp('(\\b' + esc(d.kw) + '\\s*=?\\s*)(-?[0-9.]+(?:[eE][+-]?\\d+)?)', 'i');
        stmts = stmts.map(function (st) { var code = st.split('\n').map(function (l) { return l.replace(/#.*$/, ''); }).join('\n'); if (!hitN && partRe.test(code) && kwRe.test(code)) { hitN++; return st.replace(kwRe, function (m0, a1) { return a1 + nstr(d.value); }); } return st; });
        if (!hitN) throw WiseError('SET 3D: no statement of system ' + d.system + '\u2019s 3D script names ' + d.part + ' with ' + d.kw, d.line);
        s3.view3d = Object.assign({}, s3.view3d, { script: stmts.join(';') });
        return '3D ' + d.part + ' ' + d.kw + ' = ' + nstr(d.value);
    }
    if (d.k === 'addssc') return addSsc(doc, d, self);
    if (d.k === 'failsys') return d.systems.map(function (k) { return failSystem(doc, k, d, B, self); }).join('; ');
    if (d.k === 'redefine') { B.redefine.push({ system: d.system, module: d.module, body: d.body }); return '[' + d.module + '] of ' + d.system + ' = ' + d.body; }
    names = d.sel.fn(doc);
    if (!names.length) { self.say('Line ' + d.line + ': ' + d.src + ' selects no SSC', 'warn', d.line); return 'no SSC selected'; }
    if (d.k === 'ccf') {
        ssc = eachCopy(doc, names, function (c) { c.ccf = d.use === 'custom' ? { use: 'custom', model: 'beta', beta: nstr(d.beta) } : { use: d.use }; });
        return 'CCF ' + (d.use === 'custom' ? 'beta ' + nstr(d.beta) : d.use) + ' for ' + names.length + ' SSC' + (names.length === 1 ? '' : 's');
    }
    var fmTouched = 0, fmSkipped = 0;
    eachCopy(doc, names, function (c) {
        c.failureModes = (c.failureModes || []).map(function (fm, i) {
            if (!fm || fm.applicable === false || !fmModeMatch(fm, i, d.modes)) return fm;
            if (d.k === 'fail') { fmTouched++; return failFm(fm); }
            var f2 = clone(fm), ok = d.k === 'scale' ? scaleFm(f2, d.what, d.by) : setFmAttr(f2, d.attr, d.value);
            if (ok) { fmTouched++; return f2; } fmSkipped++; return fm;
        });
    });
    if (d.k === 'fmattr' || d.k === 'scale') fmTouched += changeLeaks(doc, names, d);
    var what = d.k === 'fail' ? 'failed' : d.k === 'scale' ? d.what + ' x ' + fmtNum(d.by) : d.attr + ' = ' + fmtNum(d.value);
    if (!fmTouched) self.say('Line ' + d.line + ': ' + d.src + ' changed no failure mode (' + names.length + ' SSC' + (names.length === 1 ? '' : 's') + ' selected; none uses ' + (d.attr || d.what || 'it') + ')', 'warn', d.line);
    return what + ': ' + fmTouched + ' failure-mode cop' + (fmTouched === 1 ? 'y' : 'ies') + ' in ' + names.length + ' SSC' + (names.length === 1 ? '' : 's') + (fmSkipped ? ' (' + fmSkipped + ' failure modes do not use it)' : '') + ' [' + names.slice(0, 8).join(', ') + (names.length > 8 ? ', \u2026' : '') + ']';
};
Run.prototype.addDelta = function (d) {
    if (this.inBase) { this.base.push(d); return; }
    if (!this.cur) throw WiseError('A change (' + d.src.split(' ')[0] + ') must be inside a CASE or a BASE block, so it belongs to a what-if case', d.line);
    this.cur.own.push(d);
};
// 0.4.4: how far the run has got: a stack of { i, n } (the statements of a block, the iterations of a FOR EACH), each level
// weighing its share of the level above; told (at most every 0.2 s) to opts.onFraction({ frac, label })
Run.prototype.progFrac = function () {
    var f = 0, scale = 1, st = this.progStack || [];
    for (var q = 0; q < st.length; q++) { var fr = st[q]; if (!fr.n) break; f += scale * Math.min(fr.i, fr.n) / fr.n; scale /= fr.n; }
    return Math.max(0, Math.min(1, f));
};
Run.prototype.progTell = function () {
    if (!this.opts.onFraction) return;
    var now = Date.now(); if (this.progAt && now - this.progAt < 200) return; this.progAt = now;
    var st = this.progStack || [], top = st[0], loop = null;
    for (var q = st.length - 1; q >= 0; q--) if (st[q].loop) { loop = st[q]; break; }
    var label = top ? 'Statement ' + Math.min(top.i + 1, top.n) + ' of ' + top.n + (top.line ? ' (line ' + top.line + ')' : '') : '';
    if (loop) label += ' \u00B7 FOR EACH ' + Math.min(loop.i + 1, loop.n) + ' of ' + loop.n + (loop.line ? ' (line ' + loop.line + ')' : '');
    try { this.opts.onFraction({ frac: this.progFrac(), label: label }); } catch (e) { /* the window is gone */ }
};
Run.prototype.exec = async function (stmts) {
    var fr = { i: 0, n: stmts.length, line: 0 }, st = this.progStack = this.progStack || [];
    st.push(fr);
    try {
        for (var i = 0; i < stmts.length; i++) {
            fr.i = i; fr.line = stmts[i].line; this.progTell();
            if (this.stopped()) throw WiseError('Stopped by the user', stmts[i].line);
            try { await this.stmt(stmts[i]); }
            catch (e) { if (e && e.wise && !e.wiseLine) { e.wiseLine = stmts[i].line; e.message = 'Line ' + stmts[i].line + ': ' + e.message; } else if (e && !e.wise) { var w = WiseError(String(e.message || e), stmts[i].line); w.cause = e; throw w; } throw e; }
        }
        fr.i = stmts.length;
    } finally { if (st[st.length - 1] === fr) st.pop(); }
};
Run.prototype.stmt = async function (s) {
    var self = this;
    switch (s.k) {
    case 'evaluation':
        this.name = s.name; if (s.seed) this.seed = num(await this.ev(s.seed), 'SEED', s.line); return;
    case 'let': {
        this.letName = s.expr && s.expr.k === 'prevent' && !s.index ? s.name : null;
        var v; try { v = await this.ev(s.expr); } finally { this.letName = null; }
        if (s.index) { var ix = await this.ev(s.index), m = this.vars[s.name]; if (!m || m.kind !== 'map') m = this.vars[s.name] = { kind: 'map', items: new Map() }; m.items.set(key(ix), v); }
        else this.vars[s.name] = v;
        return;
    }
    case 'base':
        if (this.cur || this.inBase) throw WiseError('BASE cannot be inside a CASE or another BASE', s.line);
        this.inBase = true; try { await this.exec(s.body); } finally { this.inBase = false; } return;
    case 'case': {
        if (this.cur || this.inBase) throw WiseError('A CASE cannot be inside another CASE or a BASE', s.line);
        var nm = String(await this.ev(s.name));
        var c = this.cases.get(nm);
        if (!c) { c = { name: nm, from: null, attrs: {}, own: [], line: s.line }; this.cases.set(nm, c); this.caseOrder.push(nm); }
        if (s.from) { c.from = String(await this.ev(s.from)); this.caseOf(c.from, s.line); }
        for (var i = 0; i < s.attrs.length; i++) c.attrs[s.attrs[i].name] = await this.ev(s.attrs[i].expr);
        this.cur = c; try { await this.exec(s.body); } finally { this.cur = null; }
        return;
    }
    case 'for': {
        var it = await this.iter(s.iter, s.line), lf = { i: 0, n: it.length, loop: true, line: s.line }, lst = this.progStack = this.progStack || [];
        lst.push(lf);   // 0.4.4: the iterations, for the progress bar
        try { for (var j = 0; j < it.length; j++) { lf.i = j; this.progTell(); this.bind(s.pat, it[j], s.line); await this.exec(s.body); } }
        finally { if (lst[lst.length - 1] === lf) lst.pop(); }
        return;
    }
    case 'setting': {
        var val = await this.ev(s.value), k = SETTING_ALIAS[up(s.key)] || s.key;
        var sv = typeof val === 'string' ? val : (k === 'cutSetTruncation' ? nstr(num(val)) : (val instanceof Qty ? val.v : val));
        if (k === 'ccfBetaFactor') sv = nstr(num(val));
        if (SETTING_VALUES[k]) { sv = String(sv).toLowerCase(); if (SETTING_VALUES[k].indexOf(sv) < 0) throw WiseError(up(s.key) + ' is ' + SETTING_VALUES[k].map(function (x) { return '"' + x + '"'; }).join(', ') + ', not "' + sv + '"', s.line); }   // 0.4.1
        var d0 = { k: 'setting', target: 'SYS', key: k, value: sv, line: s.line, src: s.src }; d0.key = 'setting|' + k + '|' + sv; d0.setKey = k;
        this.addDelta(d0);
        return;
    }
    case 'sieset': {   // SIE-055: a change to a special IE for the case (its definition in the case's copy of the project settings)
        var sv6 = await this.ev(s.value), at6 = s.attr, val6;
        if (at6 === 'METHOD') { val6 = String(sv6).toLowerCase(); if (val6 !== 'enabler' && val6 !== 'annualized') throw WiseError('SET SIE ... METHOD is "enabler" or "annualized", not "' + val6 + '"', s.line); }
        else if (at6 === 'ROLE') { val6 = String(sv6).toLowerCase(); if (val6 !== 'initiator' && val6 !== 'enabler') throw WiseError('SET SIE ... ROLE is "initiator" or "enabler", not "' + val6 + '"', s.line); }
        else if (at6 === 'T_A' || at6 === 'MISSION_TIME') { if (sv6 instanceof Qty && sv6.dim !== 'time') throw WiseError('SET SIE ... ' + at6 + ' needs a time, e.g. 8760 h', s.line); val6 = num(sv6, 'SET SIE ' + at6, s.line); if (!(val6 > 0)) throw WiseError('SET SIE ... ' + at6 + ' must be above 0', s.line); }
        else throw WiseError('SET SIE can set METHOD, ROLE event, T_A or MISSION_TIME, not ' + at6, s.line);
        this.addDelta({ k: 'sieset', target: 'SYS', sie: String(s.sie), attr: at6, event: s.event ? String(s.event) : null, value: val6, line: s.line, src: s.src, key: 'sie|' + s.sie + '|' + at6 + '|' + (s.event || '') + '|' + val6 });
        return;
    }
    case 'iefreq': {
        var fv = await this.ev(s.value), f = fv instanceof Qty && fv.dim === 'rate' ? fv.v * 8760 : num(fv, 'An IE frequency', s.line);
        this.addDelta({ k: 'iefreq', target: 'SEQ', ie: String(s.ie), value: f, line: s.line, src: s.src, key: 'iefreq|' + s.ie + '|' + f });
        return;
    }
    case 'fmattr': {
        var attr = ATTR_ALIAS[s.attr] || s.attr;
        var raw = await this.ev(s.value), value = num(raw, 'SET ' + attr, s.line);
        if (attr === 'RATE' && raw instanceof Qty && raw.dim !== 'rate') throw WiseError('SET RATE needs a rate, e.g. 3E-5 /h', s.line);
        if ((attr === 'MISSION_TIME' || attr === 'REPAIR_TIME' || attr === 'TEST_INTERVAL') && raw instanceof Qty && raw.dim !== 'time') throw WiseError('SET ' + attr + ' needs a time, e.g. 24 h', s.line);
        if (attr === 'PIPE_LENGTH') value = raw instanceof Qty && raw.dim === 'length' ? raw.v / 0.3048 : value;   // KUREAS-SYS pipe lengths are in feet
        setFmAttr({ failureModel: '0', data: {} }, attr, 1);   // an unknown attribute is reported here, at the statement
        var sel = toSel(await this.evSel(s.sel), s.line);
        this.addDelta({ k: 'fmattr', target: 'SYS', attr: attr, value: value, sel: sel, modes: s.modes, line: s.line, src: s.src, key: 'fm|' + attr + '|' + value + '|' + sel.label + '|' + (s.modes || []).join(',') });
        return;
    }
    case 'scale': {
        var by = num(await this.ev(s.by), 'SCALE ... BY', s.line), sl = toSel(await this.evSel(s.sel), s.line);
        this.addDelta({ k: 'scale', target: 'SYS', what: s.what, by: by, sel: sl, modes: s.modes, line: s.line, src: s.src, key: 'scale|' + s.what + '|' + by + '|' + sl.label + '|' + (s.modes || []).join(',') });
        return;
    }
    case 'failhaz': {   // FAIL HAZARD name: every SSC the 3D HAZARD statement reaches (in this case's model) is failed
        var hl = await this.hazardList(s.line), sel = [], used = [];
        for (var hi = 0; hi < s.names.length; hi++) { var hn = await this.strOf(s.names[hi]), hz = hl.find(function (x) { return up(x.name) === up(hn); });
            if (!hz) throw WiseError('FAIL HAZARD: the 3D scripts have no HAZARD ' + hn + (hl.length ? ' (hazards: ' + hl.map(function (x) { return x.name; }).join(', ') + ')' : ' (write HAZARD statements in a 3D script)'), s.line);
            hz.sscs.forEach(function (n2) { if (sel.indexOf(n2) < 0) sel.push(n2); }); used.push(hz.name); }
        if (!sel.length) { this.say('Line ' + s.line + ': FAIL HAZARD ' + used.join(', ') + ' reaches no SSC', 'warn', s.line); return; }
        var fsH = selFilters([], sel); fsH.label = 'HAZARD ' + used.join(', ');
        this.addDelta({ k: 'fail', target: 'SYS', sel: fsH, modes: null, line: s.line, src: s.src, key: 'failhaz|' + used.join(',') + '|' + sel.join(',') });
        return;
    }
    case 'failsys':
        this.addDelta({ k: 'failsys', target: 'SYS', systems: s.systems.slice(), line: s.line, src: s.src, key: 'failsys|' + s.systems.map(up).join(',') });
        return;
    case 'addssc': {
        var vals = {};
        for (var vi = 0; vi < s.set.length; vi++) {
            var at0 = s.set[vi].attr, rv = await this.ev(s.set[vi].expr), nv0 = num(rv, 'ADD SSC ' + at0, s.line);
            if (at0 === 'RATE' && rv instanceof Qty && rv.dim !== 'rate') throw WiseError('ADD SSC RATE needs a rate, e.g. 3E-5 /h', s.line);
            if (at0 === 'MISSION_TIME' && rv instanceof Qty && rv.dim !== 'time') throw WiseError('ADD SSC MISSION_TIME needs a time, e.g. 24 h', s.line);
            vals[at0] = nv0;
        }
        this.addDelta({ k: 'addssc', target: 'SYS', name: s.name, like: s.like, systems: s.systems.slice(), desc: s.desc, type: s.type, module: s.module, train: s.train, mode: s.mode, vals: vals, line: s.line, src: s.src,
            key: 'addssc|' + stable([s.name, s.like, s.systems, s.desc, s.type, s.module, s.train, s.mode, vals]) });
        return;
    }
    case 'fail': {
        var fs = toSel(await this.evSel(s.sel), s.line);
        this.addDelta({ k: 'fail', target: 'SYS', sel: fs, modes: s.modes, line: s.line, src: s.src, key: 'fail|' + fs.label + '|' + (s.modes || []).join(',') });
        return;
    }
    case 'ccf': {
        var cs = toSel(await this.evSel(s.sel), s.line), beta = s.beta ? num(await this.ev(s.beta), 'A beta factor', s.line) : null;
        this.addDelta({ k: 'ccf', target: 'SYS', use: s.use, beta: beta, sel: cs, line: s.line, src: s.src, key: 'ccf|' + s.use + '|' + beta + '|' + cs.label });
        return;
    }
    case 'usescript':
        this.addDelta({ k: 'usescript', target: 'SYS', system: s.system, text: s.text != null ? s.text : null, ofSystem: s.ofSystem || null, line: s.line, src: s.text != null ? 'USE SCRIPT \u2026 FOR SYSTEM ' + s.system : s.src, key: 'script|' + s.system + '|' + (s.text != null ? hash(s.text) : 'of:' + s.ofSystem) });
        return;
    case 'set3d': {
        var v3 = await this.ev(s.value), nv = num(v3, 'SET 3D', s.line);
        this.addDelta({ k: 'set3d', target: 'SYS', part: s.part, kw: s.kw, value: nv, system: s.system, line: s.line, src: s.src, key: 'set3d|' + s.system + '|' + s.part + '|' + s.kw + '|' + nv });
        return;
    }
    case 'snapshot': return this.snapshot(s);
    case 'redefine':
        this.addDelta({ k: 'redefine', target: 'SYS', system: s.system, module: s.module, body: s.body, line: s.line, src: s.src, key: 'redefine|' + s.system + '|' + s.module + '|' + s.body });
        return;
    case 'print': {
        var parts = [];
        for (var q = 0; q < s.exprs.length; q++) parts.push(show(await this.ev(s.exprs[q])));
        this.say(parts.join(' '), 'print', s.line); return;
    }
    case 'assert': {
        var ok = truthy(await this.ev(s.expr));
        this.asserts.push({ line: s.line, ok: ok, text: s.src, msg: s.msg || '' });
        this.say((ok ? 'ASSERT passed' : 'ASSERT FAILED') + ' (line ' + s.line + ')' + (s.msg ? ': ' + s.msg : ''), ok ? 'pass' : 'fail', s.line);
        return;
    }
    case 'video': return this.video(s);   // 0.4.3
    case 'content': return this.content(s);   // 0.4.2
    case 'text': case 'heading': {
        if (!this.contentCur) throw WiseError((s.k === 'text' ? 'TEXT' : 'HEADING') + ' goes inside a CONTENT "name" { ... } block', s.line);
        var tparts = [];
        if (s.k === 'heading') tparts.push(show(await this.ev(s.expr)));
        else for (var tq = 0; tq < s.exprs.length; tq++) { var tv = await this.ev(s.exprs[tq]); tparts.push(typeof tv === 'string' ? tv : show(tv)); }
        this.contentCur.items.push(s.k === 'heading' ? { h3: tparts.join('') } : { p: tparts.join('') });
        return;
    }
    case 'table': return this.table(s);
    case 'plot': return this.plot(s);
    case 'sweep': {
        if (this.cur || this.inBase) throw WiseError('SWEEP cannot be inside a CASE or a BASE', s.line);
        var list = await this.iter(s.list, s.line), fromNm = s.from ? String(await this.ev(s.from)) : null;
        if (fromNm) this.caseOf(fromNm, s.line);
        for (var si = 0; si < list.length; si++) {
            var cn = (fromNm ? fromNm + ' | ' : '') + s.name + ' = ' + show(list[si]);
            var sc = this.cases.get(cn); if (!sc) { sc = { name: cn, from: fromNm, attrs: {}, own: [], line: s.line, sweep: s.name }; this.cases.set(cn, sc); this.caseOrder.push(cn); }
            sc.attrs[s.name] = list[si]; this.vars[s.name] = list[si];
            this.cur = sc; try { await this.exec(s.body); } finally { this.cur = null; }
        }
        return;
    }
    case 'risk': {
        if (s.def) {
            var def = clone(s.def); def.source = 'script'; def.line = s.line;
            if (!METRICS[def.metric]) throw WiseError('RISK LEVELS METRIC must be one of ' + Object.keys(METRICS).join(', '), s.line);
            checkScheme(def).forEach(function (w) { self.say('Risk levels "' + def.name + '": ' + w, 'warn', s.line); });
            this.schemes.set(up(def.name), def);
        }
        this.defaultLevels = s.use.map(function (nm) { return self.scheme(nm, s.line).name; });
        this.say('Risk levels: ' + this.defaultLevels.join(', '), 'info', s.line);
        return;
    }
    case 'schedule': {
        var t0 = num(await this.ev(s.from), 'SCHEDULE FROM (a date)', s.line), t1 = num(await this.ev(s.to), 'SCHEDULE TO (a date)', s.line);
        if (!(t1 > t0)) throw WiseError('SCHEDULE: TO must be after FROM', s.line);
        var items = [];
        for (var ii = 0; ii < s.items.length; ii++) {
            var it = s.items[ii];
            if (it.k === 'hamodes') {   // the operating schedule of the hazard analysis, repeated over the calendar from STARTING (default: the schedule's FROM)
                this.read.add('HA');
                var ha = this.host.docJson('HA') || ((this.host.docJson('SEQ') || {}).haData) || null, osch = ha && ha.operatingSchedule;
                if (!osch || !(osch.periods || []).length) throw WiseError('MODES FROM HA: the project\u2019s hazard analysis has no operating schedule', it.line);
                var st0 = it.start ? num(await this.ev(it.start), 'STARTING (a date)', it.line) : (typeof osch.fromMs === 'number' && isFinite(osch.fromMs) ? osch.fromMs : t0), cyc = (parseFloat(osch.periodYears) || 1) * 365 * 86400000, nOs = 0;
                if (it.offset) st0 += num(await this.ev(it.offset), 'OFFSET (days)', it.line) * 86400000;   // a module's cycle staggered from the facility's
                var hRules = null, hTxt = '';
                if (it.scope && it.scope.module) hTxt = ' (module ' + it.scope.module + ')'; else if (it.scope && it.scope.pattern) hTxt = ' (IEs ' + it.scope.pattern + ')';
                var rulesFor = function (fos) { return !it.scope ? null : it.scope.module ? [{ pattern: '*_' + it.scope.module, fos: fos }, { pattern: '*-' + it.scope.module, fos: fos }] : [{ pattern: it.scope.pattern, fos: fos }]; };
                for (var cs = st0 - Math.ceil((st0 - t0) / cyc) * cyc; cs < t1; cs += cyc) (osch.periods || []).forEach(function (pd) {
                    var a0 = cs + (+pd.startDay || 0) * 86400000, b0 = cs + (+pd.endDay || 0) * 86400000; if (b0 <= t0 || a0 >= t1 || !(b0 > a0)) return;
                    var st = (ha.operatingStates || []).find(function (o) { return o.id === pd.stateId; });
                    items.push({ k: 'mode', i: ii * 1000 + (nOs++), label: 'Mode ' + pd.stateId + (st && st.name ? ' ' + st.name : '') + hTxt + ' (HA)', fos: pd.stateId, rules: rulesFor(pd.stateId), from: Math.max(a0, t0), to: Math.min(b0, t1), line: it.line, src: 'MODES FROM HA' + hTxt });
                });
                continue;
            }
            var a = num(await this.ev(it.from), 'FROM (a date)', it.line), b = num(await this.ev(it.to), 'TO (a date)', it.line);
            if (!(b > a)) throw WiseError('TO must be after FROM', it.line);
            if (it.k === 'oos') items.push({ k: 'oos', i: ii, label: it.src.replace(/^OUT_OF_SERVICE\s+/i, '').replace(/\s+FROM\s.*$/i, '') + (it.reason ? ' (' + it.reason + ')' : ''), sel: toSel(await this.evSel(it.sel), it.line), modes: it.modes, from: a, to: b, reason: it.reason || '', line: it.line, src: it.src });
            else if (it.k === 'oossys') items.push({ k: 'oos', sys: it.systems.slice(), i: ii, label: 'SYSTEM ' + it.systems.join(', ') + (it.reason ? ' (' + it.reason + ')' : ''), from: a, to: b, reason: it.reason || '', line: it.line, src: it.src });
            else {
                var rules = null, scopeTxt = '';
                if (it.scope && it.scope.module) { rules = [{ pattern: '*_' + it.scope.module, fos: it.fos }, { pattern: '*-' + it.scope.module, fos: it.fos }]; scopeTxt = ' (module ' + it.scope.module + ')'; }
                else if (it.scope && it.scope.pattern) { rules = [{ pattern: it.scope.pattern, fos: it.fos }]; scopeTxt = ' (IEs ' + it.scope.pattern + ')'; }
                items.push({ k: 'mode', i: ii, label: 'Mode ' + it.fos + scopeTxt, fos: it.fos, rules: rules, from: a, to: b, line: it.line, src: it.src });
            }
        }
        this.schedules.set(String(s.name), { name: String(s.name), from: t0, to: t1, items: items, inCase: s.inCase ? String(await this.ev(s.inCase)) : null, line: s.line });
        this.say('Schedule "' + s.name + '": ' + fmtDate(t0) + ' to ' + fmtDate(t1) + ', ' + items.length + ' item' + (items.length === 1 ? '' : 's'), 'info', s.line);
        return;
    }
    case 'report': return this.report(s);
    case 'expr': await this.ev(s.expr); return;
    case 'disposition': {   // applied by the PREVENT it names (collected before the run); checked here
        var pv = this.vars[s.of];
        if (!pv || pv.kind !== 'prevent') throw WiseError('DISPOSITION SHORTFALL OF ' + s.of + ': ' + s.of + ' is not a PREVENT result (write LET ' + s.of + ' = PREVENT ...; before its dispositions)', s.line);
        var dr = pv.dispositions.find(function (d) { return d.line === s.line; });
        this.dispRec.push(dr || { line: s.line, of: s.of, cutset: s.num, events: s.text, action: s.action, level: s.level, reason: s.reason, matched: false });
        if (dr && dr.matched) this.say('Disposition of ' + s.of + ' cut set ' + dr.num + ': ' + (s.action === 'LEVEL' ? 'LEVEL ' + s.level : 'ACCEPT') + ' (' + s.reason + ')', 'info', s.line);
        return;
    }
    }
    throw WiseError('Statement ' + s.k + ' is not supported', s.line);
};
Run.prototype.bind = function (pat, v, line) {
    if (pat.length === 1) { this.vars[pat[0]] = v; return; }
    if (!Array.isArray(v) || v.length !== pat.length) throw WiseError('FOR EACH (' + pat.join(', ') + '): each item must be a tuple of ' + pat.length, line);
    for (var i = 0; i < pat.length; i++) this.vars[pat[i]] = v[i];
};
Run.prototype.iter = async function (node, line) {
    var v = await this.ev(node);
    if (Array.isArray(v)) return v;
    if (v && v.kind === 'map') return Array.from(v.items.keys());
    if (v && v.kind === 'sel') return v.fn(this.selDoc());
    if (v && v.kind === 'varset') return v.vars.length ? v.vars.slice() : v.events.slice();
    throw WiseError('FOR EACH needs a list, CASES or a selection, not ' + describe(v), line);
};
Run.prototype.selDoc = function () { return this.cur ? this.build(this.cur).sysDoc || this.baseDoc('SYS') : this.baseDoc('SYS'); };
// a bare name in a selection that is not a variable: ALL is every SSC (as SSCS()), any other name an SSC ID.
// An SSC really named ALL is selected as "ALL" or SSC(ALL).
function bareSel(nm) { return up(nm) === 'ALL' ? selFilters([], []) : nm; }
Run.prototype.evSel = async function (node) {   // in a selection, a bare name that is not a variable is an SSC ID
    if (node.k === 'id' && !(node.v in this.vars)) return bareSel(node.v);
    if (node.k === 'list') { var out = []; for (var i = 0; i < node.items.length; i++) out.push(await this.evSel(node.items[i])); return out; }
    if (node.k === 'bin' && (node.op === '+' || node.op === '-' || node.op === '*')) return selOp(await this.evSel(node.a), await this.evSel(node.b), node.op, node.line);
    return this.ev(node);
};
function key(v) { if (v instanceof Qty) return 'n:' + v.v; if (typeof v === 'number') return 'n:' + v; if (typeof v === 'string') return 's:' + v; if (Array.isArray(v)) return 'l:' + v.map(key).join('|'); return 'o:' + stable(v); }
function truthy(v) { if (v instanceof Qty) return v.v !== 0; if (Array.isArray(v)) return v.length > 0; return !!v; }
function label(v) {   // a short name for a result (table rows and titles)
    if (v && v.kind === 'system') return v.system + ' (' + (v.case ? 'case ' + v.case : 'project') + ')';
    if (v && v.kind === 'sie') return v.id + ' (' + (v.case ? 'case ' + v.case : 'project') + ')';
    if (v && v.kind === 'ie') return (v.ies.length === 1 ? v.ies[0].name : v.ies.length + ' IEs') + ' (' + (v.case ? 'case ' + v.case : 'project') + ')';
    if (v && v.kind === 'schedule') return 'schedule "' + v.name + '"' + (v.case ? ' (case ' + v.case + ')' : '');
    if (v && v.kind === 'prevent') return v.label;
    return show(v);
}
function show(v) {
    if (v instanceof Qty && v.dim === 'date') return fmtDate(v.v);
    if (v instanceof Qty) return fmtNum(v.v);
    if (typeof v === 'number') return fmtNum(v);
    if (typeof v === 'string') return v;
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    if (Array.isArray(v)) return '[' + v.map(show).join(', ') + ']';
    if (v && v.kind === 'system') return v.system + (v.case ? ' (case ' + v.case + ')' : '') + ': Q = ' + fmtNum(v.Q) + ', ' + v.nCutSets + ' cut sets (' + v.method + ')';
    if (v && v.kind === 'sie') return v.id + (v.case ? ' (case ' + v.case + ')' : '') + ': F = ' + fmtNum(v.f) + ' /yr, ' + v.nCutSets + ' cut sets (' + v.method + ')';
    if (v && v.kind === 'ie') return (v.case ? 'case ' + v.case + ': ' : '') + v.ies.length + ' IE' + (v.ies.length === 1 ? '' : 's') + ', negative end states ' + fmtNum(v.negative) + ' /yr';
    if (v && v.kind === 'sel') return 'selection ' + v.label;
    if (v && v.kind === 'schedule') return 'schedule "' + v.name + '": ' + v.intervals.length + ' intervals, ' + v.configs + ' configurations, groups ' + v.groups.join(', ');
    if (v && v.kind === 'map') return '{' + Array.from(v.items.entries()).map(function (e) { return e[0].replace(/^[a-z]:/, '') + ': ' + show(e[1]); }).join(', ') + '}';
    if (v && v.kind === 'case') return 'case ' + v.name;
    if (v && v.kind === 'varset') return paSetText(v.vars.length ? v.vars : v.events);
    if (v && v.kind === 'prevent') return v.label + ': ' + (v.atLeast ? 'at least ' : '') + v.count + ' minimal prevention set' + (v.count === 1 ? '' : 's') + ', best ' + paSetText(v.best.vars) + ' (cost ' + fmtNum(v.best.cost) + ')';
    if (v && v.kind === 'checkprev') return v.label + ': baseline ' + fmtNum(v.baseline) + ', set-only ' + fmtNum(v.setOnly) + ', ' + v.residual.length + ' residual cut sets';
    if (v && v.kind === 'evsel') return 'selection ' + v.label;
    return String(v);
}
Run.prototype.ev = async function (n) {
    var self = this;
    switch (n.k) {
    case 'num': return n.v;
    case 'str': return n.v;
    case 'bool': return n.v;
    case 'list': { var out = []; for (var i = 0; i < n.items.length; i++) out.push(await this.ev(n.items[i])); return out; }
    case 'cases': return this.caseOrder.slice();
    case 'id': {
        if (n.v in this.vars) return this.vars[n.v];
        if (this.cases.has(n.v)) return n.v;
        throw WiseError('Unknown name ' + n.v + (/[-]/.test(n.v) ? ' (an SSC ID is written as-is only where SSCs are selected, e.g. FAIL ' + n.v + '; elsewhere put it in quotes)' : ''), n.line);
    }
    case 'scoped': return selFilters([{ name: 'MODULE', value: n.mod, line: n.line }], [n.id]);
    case 'un': { var a = await this.ev(n.a); return n.op === 'NOT' ? !truthy(a) : -num(a, 'A number', n.line); }
    case 'bin': {
        if (n.op === 'AND') return truthy(await this.ev(n.a)) && truthy(await this.ev(n.b));
        if (n.op === 'OR') return truthy(await this.ev(n.a)) || truthy(await this.ev(n.b));
        var x = await this.ev(n.a), y = await this.ev(n.b);
        if ((x && x.kind === 'sel') || (y && y.kind === 'sel')) return selOp(x, y, n.op, n.line);
        if (n.op === '==' || n.op === '!=') { var eq = (typeof x === 'string' || typeof y === 'string') ? String(x) === String(y) : num(x) === num(y); return n.op === '==' ? eq : !eq; }
        if (n.op === '+' && (typeof x === 'string' || typeof y === 'string')) return show(x) + show(y);
        var X = num(x, 'A number', n.line), Y = num(y, 'A number', n.line);
        switch (n.op) { case '+': return X + Y; case '-': return X - Y; case '*': return X * Y; case '/': return X / Y; case '^': return Math.pow(X, Y);
            case '<': return X < Y; case '<=': return X <= Y; case '>': return X > Y; case '>=': return X >= Y; }
        throw WiseError('Operator ' + n.op, n.line);
    }
    case 'field': return field(await this.ev(n.obj), n.name, n.line, this);
    case 'index': {
        var o = await this.ev(n.obj), ix = await this.ev(n.idx);
        if (o && o.kind === 'map') { var k = key(ix); if (!o.items.has(k)) throw WiseError('No entry ' + show(ix) + ' (has: ' + Array.from(o.items.keys()).map(function (z) { return z.replace(/^[a-z]:/, ''); }).join(', ') + ')', n.line); return o.items.get(k); }
        if (Array.isArray(o)) { var ii = num(ix, 'A list index', n.line); if (ii < 1 || ii > o.length) throw WiseError('List index ' + ii + ' is outside 1..' + o.length, n.line); return o[ii - 1]; }
        if (o && o.kind === 'ie') return field(o, String(ix), n.line, this);
        if (o && o.kind === 'system') return field(o, String(ix), n.line, this);
        throw WiseError('[...] needs a list, a LET map or a result, not ' + describe(o), n.line);
    }
    case 'call': return this.call(n);
    case 'solve': return this.solve(n);
    case 'simulate': return this.simulate(n);
    case 'prevent': return this.prevent(n, this.letName || null);
    case 'checkprev': return this.checkPrevention(n);
    case 'evsel': return this.evsel(n);
    case 'mcall': {   // P.SET(k)
        var mo = await this.ev(n.obj), mf = up(n.name);
        if (mo && mo.kind === 'prevent' && mf === 'SET') { var kk = num(await this.ev(n.args[0]), 'SET(k)', n.line); if (kk < 1 || kk > mo.sets.length) throw WiseError((mo.name || 'P') + '.SET(' + kk + '): there are ' + mo.sets.length + ' sets', n.line); return paVarset((mo.name || 'P') + '.SET(' + kk + ')', mo, mo.sets[kk - 1].vars); }
        throw WiseError('.' + n.name + '(...) is not a function of ' + describe(mo), n.line);
    }
    }
    throw WiseError('Expression ' + n.k, n.line);
};
// 0.3.9: a system result with no cut sets has no uncertainty (KUREAS-SYS runs none): the script warns once and goes on
function noCutSets(o) { return !!o && o.kind === 'system' && !(o.nCutSets > 0); }
// the importance rows for TABLE / PLOT IMPORTANCE OF: a system result, or one end state (ENDSTATE "name") of a facility or IE result;
// { rows, label, empty (no cut sets, so no rows is not an error), hint }
function importanceOf(o, esName, what, line) {
    if (o && o.kind === 'ie') {
        if (esName === null || esName === undefined || esName === '') throw WiseError(what + ' OF a facility or IE result needs ENDSTATE "name" (an end state of ' + label(o) + ')', line);
        if (!o.importance) throw WiseError('No importance measures: solve the facility WITH IMPORTANCE', line);
        var names = Object.keys(o.importance), key = o.importance[esName] ? esName : names.filter(function (k) { return k.toUpperCase() === String(esName).toUpperCase(); })[0];
        if (!key) throw WiseError('No importance measures for end state ' + esName + ' (negative end states with measures: ' + (names.join(', ') || 'none') + ')', line);
        return { rows: o.importance[key].rows || [], label: label(o) + ', end state ' + key, empty: true, hint: 'solve the facility WITH IMPORTANCE' };
    }
    if (!o || o.kind !== 'system') throw WiseError(what + ' OF needs a system result solved WITH IMPORTANCE, or a facility result solved WITH IMPORTANCE with ENDSTATE "name"', line);
    if (esName) throw WiseError('ENDSTATE applies to a facility or IE result, not to a system result', line);
    return { rows: o.importance || [], label: label(o), empty: noCutSets(o), hint: 'solve the system WITH IMPORTANCE' };
}
function warnOnce(run, text, line) { if (!run) return; var k = 'W|' + line + '|' + text; if (run.warned.has(k)) return; run.warned.add(k); run.say(text, 'warn', line); }
function field(o, f, line, run) {
    var F = up(f);
    if (typeof o === 'string' && run && run.cases.has(o)) {   // a case: its name and attributes (K.cost)
        var c = run.cases.get(o); if (F === 'NAME') return c.name;
        var hit = Object.keys(c.attrs).find(function (a) { return up(a) === F; }); if (hit) return c.attrs[hit];
        throw WiseError('Case "' + o + '" has no attribute ' + f, line);
    }
    if (o && o.kind === 'system') {
        var m = { Q: o.Q, P: o.Q, PROBABILITY: o.Q, METHOD: o.method, NCUTSETS: o.nCutSets, CUTSETS: o.nCutSets, SYSTEM: o.system, NAME: o.name, CASE: o.case || 'project', TRUNCATION: o.truncation };
        if (F in m) return m[F];
        if (['MEAN', 'P05', 'P50', 'MEDIAN', 'P95', 'SD', 'SAMPLES'].indexOf(F) >= 0) {
            if (!o.mc && noCutSets(o)) { warnOnce(run, o.system + (o.case ? ' (case ' + o.case + ')' : '') + ' has no cut sets: no uncertainty result; ' + F + ' is 0 (Q = 0)', line); return 0; }   // 0.3.9: warn and go on
            if (!o.mc) throw WiseError('No uncertainty result: solve the system WITH UNCERTAINTY', line); return F === 'MEDIAN' ? o.mc.p50 : F === 'SAMPLES' ? o.mc.n : o.mc[F.toLowerCase()]; }
        if (F === 'TOP') return o.cutSets.map(function (cs) { return cs.events.join(' * '); });
        var ev = Object.keys(o.events || {}).find(function (k) { return up(k) === F; }); if (ev) return o.events[ev].p;
        throw WiseError('A system result has Q, METHOD, NCUTSETS, TRUNCATION, TOP, CASE (not ' + f + ')', line);
    }
    if (o && o.kind === 'sie') {
        var sm2 = { F: o.f, FREQUENCY: o.f, NCUTSETS: o.nCutSets, CUTSETS: o.nCutSets, METHOD: o.method, SIE: o.id, ID: o.id, NAME: o.name, CASE: o.case || 'project' };
        if (F in sm2) return sm2[F];
        if (F === 'Q' && o.Q !== null && o.Q !== undefined) return o.Q;
        if (['MEAN', 'P05', 'P50', 'MEDIAN', 'P95', 'SD', 'SAMPLES'].indexOf(F) >= 0) {
            if (!o.mc) throw WiseError('No uncertainty result: solve the special IE WITH UNCERTAINTY (the annualized method has none)', line);
            return F === 'MEDIAN' ? o.mc.p50 : F === 'SAMPLES' ? o.mc.n : o.mc[F.toLowerCase()];
        }
        throw WiseError('A special IE result has F (/yr), NCUTSETS, METHOD, CASE; with uncertainty MEAN, P05, P50, P95, SD (not ' + f + ')', line);
    }
    if (o && o.kind === 'ie') {
        var mm = { NEGATIVE: o.negative, FREQUENCY: o.frequency, IES: o.ies.length, CASE: o.case || 'project' };
        if (F in mm) return mm[F];
        var es = Object.keys(o.endStates).find(function (k) { return up(k) === F; }); if (es) return o.endStates[es].f;
        var ie = o.ies.find(function (x) { return up(x.name) === F; }); if (ie) return ie.negative;
        throw WiseError('An IE result has NEGATIVE, FREQUENCY, an end state name (e.g. R.CD) or an IE name (its negative frequency), not ' + f + ' (end states: ' + Object.keys(o.endStates).join(', ') + ')', line);
    }
    if (o && o.kind === 'sel' && F === 'COUNT') return o.fn(run.selDoc()).length;
    if (o && (o.kind === 'prevent' || o.kind === 'checkprev' || o.kind === 'varset')) return paField(o, F, line, run);
    if (o && o.kind === 'sim') {
        var qm = { SAMPLES: o.times.length, SECONDS: o.seconds, END: o.times.length ? o.times[o.times.length - 1] : 0, RATE: o.rate, CASE: o.case || 'project', COMPLETE: o.times.length ? o.times[o.times.length - 1] >= o.seconds * 0.999 : false };
        if (F in qm) return qm[F];
        throw WiseError('A simulation result has SAMPLES, SECONDS, END (simulated seconds reached), COMPLETE, RATE; use SERIES(S, "name", "word") for a status field', line);
    }
    if (o && o.kind === 'schedule') {
        var sm = { GROUPS: o.groups.slice(), CONFIGURATIONS: o.configs, INTERVALS: o.intervals.length, WINDOWS: o.windows.length, NAME: o.name, CASE: o.case || 'project' };
        if (F in sm) return sm[F];
        var g = o.groups.find(function (x) { return up(x) === F; }); if (g) return o.base[g];
        throw WiseError('A schedule result has GROUPS, CONFIGURATIONS, INTERVALS, WINDOWS, a group name (its baseline /yr); use PEAK, CUMULATIVE or INCREMENTAL for values over time (groups: ' + o.groups.join(', ') + ')', line);
    }
    throw WiseError('.' + f + ' cannot be read from ' + describe(o), line);
}
function phi(x) {   // standard normal CDF (Abramowitz & Stegun 7.1.26 on erf, |error| < 1.5E-7)
    var t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2), y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x / 2);
    return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
Run.prototype.call = async function (n) {
    var self = this, F = n.name;
    if (n.gen) {   // SUM(expr FOR (a, b) IN list)
        var it = await this.iter(n.gen.iter, n.line), vals = [], saved = {};
        n.gen.pat.forEach(function (p) { if (p in self.vars) saved[p] = self.vars[p]; });
        for (var i = 0; i < it.length; i++) { this.bind(n.gen.pat, it[i], n.line); vals.push(await this.ev(n.gen.expr)); }
        n.gen.pat.forEach(function (p) { if (p in saved) self.vars[p] = saved[p]; else delete self.vars[p]; });
        return agg(F, vals, n.line);
    }
    if (F === 'IF') {   // IF(condition, value if true, value if false): only the chosen value is worked out
        if (n.args.length !== 3) throw WiseError('IF(condition, value if true, value if false)', n.line);
        return this.ev(truthy(await this.ev(n.args[0].expr)) ? n.args[1].expr : n.args[2].expr);
    }
    if (F === 'SSCS') {
        var ids = [], filters = [];
        for (var j = 0; j < n.args.length; j++) {
            var a = n.args[j];
            if (!a.name) { var v = a.expr.k === 'id' && !(a.expr.v in this.vars) ? a.expr.v : await this.ev(a.expr); (Array.isArray(v) ? v : [v]).forEach(function (x) { ids.push(String(x)); }); continue; }
            var fv = a.expr.k === 'id' && !(a.expr.v in this.vars) ? a.expr.v : await this.ev(a.expr);
            filters.push({ name: a.name, like: !!a.like, value: String(fv instanceof Qty ? fv.v : fv), line: n.line });
        }
        return selFilters(filters, ids);
    }
    if (F === 'SSC') { var s1 = n.args[0]; return selFilters([], [s1.expr.k === 'id' ? s1.expr.v : String(await this.ev(s1.expr))]); }
    if (F === 'SYSTEMS') return (this.baseDoc('SYS').systems || []).filter(function (s) { return !s.off; }).map(function (s) { return s.acronym || s.name; });   // 0.4.150: the systems turned on
    if (F === 'FRAGILITY') {   // FRAGILITY(LOGNORMAL, load, AM = median capacity, BETA = log standard deviation)
        var a0 = n.args[0], kind = a0 && a0.expr.k === 'id' && !(a0.expr.v in this.vars) ? up(a0.expr.v) : null, rest = kind ? n.args.slice(1) : n.args, nm2 = {}, pos = [];
        if (kind && kind !== 'LOGNORMAL') throw WiseError('FRAGILITY supports LOGNORMAL (median capacity AM, log standard deviation BETA)', n.line);
        for (var q = 0; q < rest.length; q++) { var vq = await this.ev(rest[q].expr); if (rest[q].name) nm2[rest[q].name] = vq; else pos.push(vq); }
        if (!pos.length || nm2.AM === undefined || nm2.BETA === undefined) throw WiseError('FRAGILITY(LOGNORMAL, load, AM = median capacity, BETA = log standard deviation)', n.line);
        var load = num(pos[0], 'FRAGILITY load', n.line), am = num(nm2.AM, 'AM', n.line), beta = num(nm2.BETA, 'BETA', n.line);
        return load <= 0 ? 0 : phi(Math.log(load / am) / beta);
    }
    var args = [], named = {};
    for (var k = 0; k < n.args.length; k++) { var v2 = await this.ev(n.args[k].expr); if (n.args[k].name) named[n.args[k].name] = v2; else args.push(v2); }
    var x = function (i) { return num(args[i], F + '()', n.line); };
    switch (F) {
    case 'SUM': case 'MIN': case 'MAX': case 'MEAN': case 'COUNT': return agg(F, args.length === 1 && Array.isArray(args[0]) ? args[0] : args, n.line);
    case 'ABS': return Math.abs(x(0)); case 'LN': return Math.log(x(0)); case 'LOG10': return Math.log10(x(0)); case 'EXP': return Math.exp(x(0)); case 'SQRT': return Math.sqrt(x(0));
    case 'PHI': return phi(x(0));
    case 'ROUND': { var d = args.length > 1 ? x(1) : 0, f = Math.pow(10, d); return Math.round(x(0) * f) / f; }
    case 'LEN': return Array.isArray(args[0]) ? args[0].length : String(args[0]).length;
    case 'TEXT': return show(args[0]);
    case 'DAYS': return (x(1) - x(0)) / 86400000;
    case 'HOURS': return (x(1) - x(0)) / 3600000;
    case 'LEVEL': case 'LEVELCOLOR': { var scl = this.scheme(String(args[0]), n.line), lvl = classify(scl, x(1)); return lvl ? (F === 'LEVEL' ? lvl.name : lvl.color) : ''; }
    case 'SERIES': { var sm = args[0]; if (!sm || sm.kind !== 'sim') throw WiseError('SERIES(simulation, "name", "field word") needs a SIMULATE 3D result', n.line); return seriesOf(sm, String(args[1]), args[2] !== undefined ? String(args[2]) : ''); }
    case 'PEAKTIME': {   // PEAKTIME(S, "name", "word"): the simulated time (s) at which that status field is largest
        var sp = args[0]; if (!sp || sp.kind !== 'sim') throw WiseError('PEAKTIME(simulation, "name", "field word") needs a SIMULATE 3D result', n.line);
        var ys = seriesOf(sp, String(args[1]), args[2] !== undefined ? String(args[2]) : ''), bi = -1; ys.forEach(function (y, i) { if (y !== null && (bi < 0 || y > ys[bi])) bi = i; });
        if (bi < 0) { this.say('PEAKTIME: ' + args[1] + ' ' + (args[2] || '') + ' has no value in the simulation (e.g. the pool stays dry); taken as the end of the run', 'info', n.line); bi = sp.times.length - 1; } return new Qty(sp.times[bi] / 3600, 'time', fmtNum(sp.times[bi]) + ' s');
    }
    case 'HAZARDS': return (await this.hazardList(n.line)).map(function (h) { return h.name; });
    case 'HAZARDFREQ': case 'HAZARDSSCS': case 'HAZARDKIND': {
        var hl2 = await this.hazardList(n.line), hz2 = hl2.find(function (x) { return up(x.name) === up(String(args[0])); });
        if (!hz2) throw WiseError(F + ': no HAZARD ' + args[0] + ' in the 3D scripts', n.line);
        if (F === 'HAZARDFREQ') { if (hz2.freq == null) throw WiseError('HAZARD ' + hz2.name + ' has no FREQUENCY', n.line); return hz2.freq; }
        if (F === 'HAZARDKIND') return hz2.kind;
        var sh = selFilters([], hz2.sscs); sh.label = 'HAZARD ' + hz2.name; return sh;
    }
    case 'TIMES': { if (!args[0] || args[0].kind !== 'sim') throw WiseError('TIMES(simulation) needs a SIMULATE 3D result', n.line); return args[0].times.slice(); }
    case 'PEAK': case 'CUMULATIVE': case 'INCREMENTAL': {
        if (F === 'PEAK' && Array.isArray(args[0])) { var vs = args[0].filter(function (z) { return z !== null && z !== undefined && isFinite(num(z)); }).map(function (z) { return num(z); }); if (!vs.length) { this.say('PEAK: the series has no values (e.g. the pool stays dry); taken as 0', 'info', n.line); return 0; } return Math.max.apply(null, vs); }
        var sr = args[0]; if (!sr || sr.kind !== 'schedule') throw WiseError(F + '(schedule result, "group") needs a SOLVE SCHEDULE result', n.line);
        var gg = args.length > 1 ? sr.groups.find(function (z) { return up(z) === up(args[1]); }) : sr.groups[sr.groups.length - 1]; if (!gg) throw WiseError('No group ' + args[1] + ' (groups: ' + sr.groups.join(', ') + ')', n.line);
        if (args.length > 2) { var st = up(String(args[2])); if (!sr.unc) throw WiseError(F + '(SR, "group", "' + args[2] + '") needs SOLVE SCHEDULE ... WITH UNCERTAINTY', n.line);
            var tv = sr.unc.values[gg][F === 'PEAK' ? 'peak' : F === 'CUMULATIVE' ? 'cum' : 'inc'];
            if (st === 'MEAN') return tv.reduce(function (a2, b2) { return a2 + b2; }, 0) / Math.max(1, tv.length);
            var pp = { P05: 0.05, P50: 0.5, MEDIAN: 0.5, P95: 0.95 }[st]; if (pp === undefined) throw WiseError('The third argument of ' + F + ' is MEAN, P05, P50 or P95', n.line); return pct(tv, pp); }
        if (F === 'PEAK') return Math.max.apply(null, sr.intervals.map(function (iv) { return iv.f[gg]; }));
        return sr.intervals.reduce(function (acc, iv) { return acc + (F === 'CUMULATIVE' ? iv.f[gg] : iv.df[gg]) * iv.hours / 8760; }, 0);
    }
    case 'ENDSTATE': { var r = args[0]; if (!r || r.kind !== 'ie') throw WiseError('ENDSTATE(result, "name") needs an IE result', n.line); return field(r, String(args[1]), n.line, this); }
    // 0.3.7: the end states and IEs of an IE or facility result, an IE's negative frequency, one sequence's frequency
    case 'ENDSTATES': { var r1 = args[0]; if (!r1 || r1.kind !== 'ie') throw WiseError('ENDSTATES(result) needs an IE or facility result', n.line); return Object.keys(r1.endStates).sort(function (a, b) { return r1.endStates[b].f - r1.endStates[a].f; }); }
    case 'IENAMES': { var r2 = args[0]; if (!r2 || r2.kind !== 'ie') throw WiseError('IENAMES(result) needs an IE or facility result', n.line); return r2.ies.map(function (x) { return x.name; }); }
    case 'NEGATIVE': { var r3 = args[0]; if (!r3 || r3.kind !== 'ie') throw WiseError('NEGATIVE(result [, "IE"]) needs an IE or facility result', n.line); if (args.length < 2) return r3.negative;
        var ie3 = r3.ies.find(function (x) { return up(x.name) === up(String(args[1])); }); if (!ie3) throw WiseError('No IE ' + args[1] + ' in this result (IEs: ' + r3.ies.map(function (x) { return x.name; }).join(', ') + ')', n.line); return ie3.negative; }
    case 'SEQUENCE': { var r4 = args[0]; if (!r4 || r4.kind !== 'ie') throw WiseError('SEQUENCE(result, "IE", n) needs an IE or facility result', n.line);
        var ie4 = r4.ies.find(function (x) { return up(x.name) === up(String(args[1])); }); if (!ie4) throw WiseError('No IE ' + args[1] + ' in this result (IEs: ' + r4.ies.map(function (x) { return x.name; }).join(', ') + ')', n.line);
        var sn = String(args[2] instanceof Qty ? args[2].v : args[2]), q4 = (ie4.sequences || []).find(function (q) { return String(q.seq) === sn; });
        if (!q4) throw WiseError('No sequence ' + sn + ' in ' + ie4.name + ' (sequences: ' + (ie4.sequences || []).map(function (q) { return q.seq; }).join(', ') + ')', n.line); return q4.f; }
    }
    throw WiseError('Unknown function ' + F + '()', n.line);
};
function agg(F, vals, line) {
    var xs = vals.map(function (v) { return num(v, F + '()', line); });
    if (F === 'COUNT') return xs.length;
    if (!xs.length) return F === 'SUM' ? 0 : null;
    if (F === 'SUM') return xs.reduce(function (a, b) { return a + b; }, 0);
    if (F === 'MIN') return Math.min.apply(null, xs); if (F === 'MAX') return Math.max.apply(null, xs);
    if (F === 'MEAN') return xs.reduce(function (a, b) { return a + b; }, 0) / xs.length;
    throw WiseError('Unknown function ' + F, line);
}
Run.prototype.solve = async function (n) {
    var c = n.inCase ? this.caseOf(String(await this.ev(n.inCase)), n.line) : this.cur;
    var B = this.build(c), keep = n.keep ? num(await this.ev(n.keep), 'KEEP', n.line) : 100;
    var self = this, ids = [];
    for (var q = 0; q < n.ids.length; q++) ids.push(typeof n.ids[q] === 'string' ? n.ids[q] : String(await this.ev(n.ids[q].expr)));
    n = Object.assign({}, n, { ids: ids });
    if (n.what === 'system') {
        var doc = B.sysDoc || this.baseDoc('SYS'), outs = [];
        for (var i = 0; i < n.ids.length; i++) {
            var id = n.ids[i], sys = findSystem(doc, id); if (!sys) throw WiseError('SOLVE SYSTEM: the model has no system ' + id + ' (systems: ' + (doc.systems || []).map(function (s) { return s.acronym || s.name; }).join(', ') + ')', n.line);
            var nUnc = n.uncertainty ? (n.samples ? num(await this.ev(n.samples), 'SAMPLES', n.line) : 10000) : 0;
            var ck = 'S|' + B.key + '|' + sys.id + '|' + n.importance + '|' + keep + '|' + nUnc, hit = this.cache.get(ck);
            if (!hit) {
                this.progress('Solving ' + (sys.acronym || sys.name) + (c ? ' (case ' + c.name + ')' : '') + '\u2026');
                var t0 = Date.now();
                var seedU = nUnc ? ((this.seed === null ? 12345 : Math.round(this.seed)) + parseInt(hash(ck).slice(-5), 16) % 100000) : null;   // from the solve's own key: the same whatever ran before it
                var r = await this.host.solve('SYS', { doc: doc, systems: [sys.id], scripts: B.scripts, redefine: B.redefine, settings: B.settings, importance: n.importance, keep: keep, uncertainty: nUnc ? { n: nUnc, seed: seedU } : null });
                if (r.error) throw WiseError('KUREAS-SYS: ' + r.error, n.line);
                var x = r.results[0];
                hit = { kind: 'system', sysId: x.id, system: x.acronym || x.name, name: x.name, case: c ? c.name : null, Q: x.Q, method: x.method, nCutSets: x.nCutSets, cutSets: x.cutSets, importance: x.importance,
                        events: x.events, truncation: x.truncation, warnings: x.warnings, script: (r.scripts || {})[x.acronym || x.name] || null, failed: x.failed, secs: x.secs, mc: x.mc || null };
                if (nUnc && !x.mc) this.say(hit.system + ': no uncertainty result (the system has no cut sets, or this KUREAS-SYS build cannot run it)', 'warn', n.line);
                this.cache.set(ck, hit);
                this.solves.push({ line: n.line, what: 'SYSTEM ' + hit.system, case: hit.case, caseKey: B.key, module: 'SYS', moduleVersion: r.appVersion || '', Q: hit.Q, nCutSets: hit.nCutSets, method: hit.method, truncation: hit.truncation, importance: n.importance, uncertainty: hit.mc ? { n: hit.mc.n, seed: hit.mc.seed, mean: hit.mc.mean, p05: hit.mc.p05, p50: hit.mc.p50, p95: hit.mc.p95 } : null, secs: (Date.now() - t0) / 1000 });
                (x.warnings || []).forEach(function (w) { var k2 = hit.system + w; if (!self.warned.has(k2)) { self.warned.add(k2); self.say(hit.system + ': ' + w, 'warn', n.line); } });
                this.say('Solved ' + hit.system + (hit.case ? ' in case ' + hit.case : '') + ': Q = ' + fmtNum(hit.Q) + ', ' + hit.nCutSets + ' cut sets (' + hit.method + ', truncation ' + hit.truncation + ')' + (hit.mc ? '; uncertainty mean ' + fmtNum(hit.mc.mean) + ', 5th ' + fmtNum(hit.mc.p05) + ', 95th ' + fmtNum(hit.mc.p95) + ' (' + hit.mc.n + ' samples)' : ''), 'solve', n.line);
            }
            outs.push(hit);
        }
        return outs.length === 1 ? outs[0] : outs;
    }
    if (n.what === 'sie') {   // SIE-055: a special IE through KUREAS-SYS, on the case's model
        var sdoc = B.sysDoc || this.baseDoc('SYS'), sid = ids[0], nU2 = n.uncertainty ? (n.samples ? num(await this.ev(n.samples), 'SAMPLES', n.line) : 10000) : 0;
        var ck3 = 'SIE|' + B.key + '|' + sid + '|' + nU2, hit3 = this.cache.get(ck3);
        if (!hit3) {
            this.progress('Solving special IE ' + sid + (c ? ' (case ' + c.name + ')' : '') + '\u2026');
            var t3 = Date.now(), seed3 = nU2 ? ((this.seed === null ? 12345 : Math.round(this.seed)) + parseInt(hash(ck3).slice(-5), 16) % 100000) : null;
            var sl = [];
            try { sl = JSON.parse((sdoc.projectSettings || {}).sieJson || '[]'); } catch (e) { sl = []; }
            if (!Array.isArray(sl)) sl = [];
            var sie3 = sl.find(function (x) { return x && (up(String(x.id)) === up(sid) || up(String(x.name || '')) === up(sid)); });
            if (!sie3) throw WiseError('SOLVE SIE: the project has no special IE ' + sid + ' (special IEs: ' + sl.map(function (x) { return x.id; }).join(', ') + ')', n.line);
            var r3 = await this.host.solve('SYS', { doc: sdoc, sie: { id: sie3.id, uncertainty: nU2 ? { n: nU2, seed: seed3 } : null }, settings: B.settings });
            if (r3.error) throw WiseError('KUREAS-SYS: ' + r3.error, n.line);
            var x3 = r3.sie; if (!x3) throw WiseError('SOLVE SIE needs a KUREAS-SYS build that solves special IEs (this one: ' + (r3.appVersion || '?') + ')', n.line);
            hit3 = { kind: 'sie', id: x3.id, name: x3.name, case: c ? c.name : null, f: x3.mean, method: x3.method, nCutSets: x3.nCutSets, Q: x3.Q, mc: x3.mc || null };
            this.cache.set(ck3, hit3);
            this.solves.push({ line: n.line, what: 'SIE ' + hit3.id, case: hit3.case, caseKey: B.key, module: 'SYS', moduleVersion: r3.appVersion || '', Q: hit3.f, nCutSets: hit3.nCutSets, method: hit3.method, truncation: null, importance: false, uncertainty: hit3.mc ? { n: hit3.mc.n, seed: hit3.mc.seed, mean: hit3.mc.mean, p05: hit3.mc.p05, p50: hit3.mc.p50, p95: hit3.mc.p95 } : null, secs: (Date.now() - t3) / 1000 });
            this.say('Solved special IE ' + hit3.id + (hit3.case ? ' in case ' + hit3.case : '') + ': F = ' + fmtNum(hit3.f) + ' /yr, ' + hit3.nCutSets + ' cut sets (' + hit3.method + ')' + (hit3.mc ? '; uncertainty mean ' + fmtNum(hit3.mc.mean) + ', 5th ' + fmtNum(hit3.mc.p05) + ', 95th ' + fmtNum(hit3.mc.p95) + ' (' + hit3.mc.n + ' samples)' : ''), 'solve', n.line);
        }
        return hit3;
    }
    if (n.what === 'schedule') return this.solveSchedule(n, ids[0], c);
    return this.solveIE(B, c, n.ids, n.fos || null, n.line, undefined, undefined, n.importance);
};
// imp: the importance measures of each negative end state (SOLVE FACILITY | IE ... WITH IMPORTANCE), from KUREAS-SEQ
Run.prototype.solveIE = async function (B, c, ids, fos, line, rules, unc, imp) {
    var self = this, n = { ids: ids, line: line };
    this.baseDoc('SEQ');
    var ck2 = 'I|' + B.key + '|' + n.ids.join(',') + '|' + (fos || '') + (rules && rules.length ? '|' + stable(rules) : '') + (unc ? '|U' + stable(unc) : '') + (imp ? '|IMP' : '');
    var hit2 = this.cache.get(ck2);
    if (!hit2) {
        var hk = this.waitHooks('Solving ' + (n.ids.length ? n.ids.join(', ') : 'every initiating event') + (c ? ' (case ' + c.name + ')' : '') + '\u2026');
        var t1 = Date.now();
        var r2 = await this.host.solve('SEQ', { ies: n.ids, sysDoc: B.sysChanged ? await this.sysDocForSeq(B, line) : null, ieFreq: B.ieFreq, fos: fos || undefined, fosRules: rules && rules.length ? rules : undefined, uncertainty: unc || undefined, importance: imp || undefined, settings: seqCaseSettings(B) }, hk);
        if (imp && !r2.error && !r2.importance) throw WiseError('SOLVE FACILITY ... WITH IMPORTANCE: this KUREAS-SEQ build (' + (r2.appVersion || '?') + ') gives no importance measures of end states', line);
        if (unc && !r2.error && !r2.unc) throw WiseError('SOLVE SCHEDULE ... WITH UNCERTAINTY needs KUREAS-SEQ 1.4.42 or later', line);
        if (rules && rules.length && r2.ies && r2.ies.length && r2.ies.every(function (x) { return x.fos === undefined; })) throw WiseError('MODE ... FOR MODULE needs KUREAS-SEQ 1.4.40 or later', line);
        if (r2.error) throw WiseError('KUREAS-SEQ: ' + r2.error, n.line);
        var es = {}, neg = 0, fr = 0;
        r2.ies.forEach(function (ie) {
            if (ie.error) { self.say(ie.name + ': ' + ie.error, 'warn', n.line); return; }
            if (ie.notQuantified) self.say(ie.name + ': ' + ie.notQuantified + ' sequence' + (ie.notQuantified === 1 ? ' is' : 's are') + ' not quantified (a top event has no probability; left out of the totals): ' + (ie.nqReasons || []).join('; '), 'warn', n.line);   // 0.4.1 (HZ-071)
            fr += ie.freq || 0; neg += ie.negative || 0;
            Object.keys(ie.endStates).forEach(function (k) { var e = es[k] || (es[k] = { f: 0, n: 0, outcome: ie.endStates[k].outcome }); e.f += ie.endStates[k].f; e.n += ie.endStates[k].n; });
        });
        hit2 = { kind: 'ie', spec: n.ids.length ? { what: 'ie', ids: n.ids.slice() } : { what: 'facility' }, case: c ? c.name : null, ies: r2.ies, endStates: es, negative: neg, frequency: fr, rebuilt: r2.rebuilt || [], fos: r2.fos, unc: r2.unc || null, importance: r2.importance || null, r2: { ies: r2.ies, appVersion: r2.appVersion, method: r2.method, successBranches: r2.successBranches, fos: r2.fos }, t1: t1 };
        this.cache.set(ck2, hit2);
    }
    hit2 = Object.assign({}, hit2, { case: c ? c.name : null });
    if (!(c && c.schedule) && !this.loggedIE.has(ck2)) {
        this.loggedIE.add(ck2); var r2 = hit2.r2;
        this.solves.push({ line: n.line, what: n.ids.length ? 'IE ' + n.ids.join(', ') : 'FACILITY', case: hit2.case, caseKey: B.key, module: 'SEQ', moduleVersion: r2.appVersion || '', negative: hit2.negative, rebuilt: hit2.rebuilt, fos: r2.fos, method: r2.method, successBranches: r2.successBranches, secs: (Date.now() - hit2.t1) / 1000 });
        this.say('Solved ' + r2.ies.length + ' initiating event' + (r2.ies.length === 1 ? '' : 's') + (hit2.case ? ' in case ' + hit2.case : '') + ': negative end states ' + fmtNum(hit2.negative) + ' /yr' + (hit2.rebuilt.length ? ' (systems built from the case model: ' + hit2.rebuilt.join(', ') + ')' : ''), 'solve', n.line);
    }
    return hit2;
};
// SOLVE SCHEDULE: the calendar is cut where any window starts or ends; each distinct configuration (the SSCs out of service and the
// operating state) is a what-if case solved once with SOLVE FACILITY; each group (end states by name pattern) takes the frequency of
// its negative end states in each interval. The baseline is the schedule's base model with nothing out of service.
function autoGroups(es) {
    var names = Object.keys(es).filter(function (k) { return es[k].outcome === 'negative'; }), sfx = {};
    names.forEach(function (k) { var m = /[_-]((?:M|MOD|MODULE|U|UNIT|R|REACTOR|NHR)\d+)$/i.exec(k); if (m) sfx[up(m[1])] = 1; });
    var g = Object.keys(sfx).sort().map(function (k) { return { name: k, pattern: '*' + k }; });
    return (g.length >= 2 ? g : []).concat([{ name: 'Site', pattern: '*' }]);
}
function schedMetric(sc, iv, g) {   // the value a scheme classifies for one interval of a schedule
    if (sc.metric === 'FREQUENCY') return iv.f[g];
    if (sc.metric === 'DELTA_FREQUENCY') return iv.df[g];
    if (sc.metric === 'EXPOSURE_DELTA' || sc.metric === 'INCREMENTAL_PROBABILITY') return iv.df[g] * iv.hours / 8760;
    return iv.f[g];
}
function groupF(res, groups) {
    var o = {}; groups.forEach(function (g) { var re = glob(g.pattern), f = 0; Object.keys(res.endStates).forEach(function (k) { var e = res.endStates[k]; if (e.outcome === 'negative' && re.test(k)) f += e.f; }); o[g.name] = f; }); return o;
}
function pct(v, p) { if (!v || !v.length) return 0; var s2 = v.slice().sort(function (a, b) { return a - b; }); return s2[Math.min(s2.length - 1, Math.max(0, Math.floor(p * (s2.length - 1) + 0.5)))]; }
function schedUnc(u) { var o = {}; Object.keys(u).forEach(function (g) { o[g] = { p05: u[g].p05, p50: u[g].p50, p95: u[g].p95, mean: u[g].mean, n: u[g].n }; }); return o; }
// per trial (paired by index: every configuration is sampled with the same seed): peak, cumulative and incremental over the calendar
function schedTrials(intervals, res, gn) {
    var o = {}; gn.forEach(function (g) {
        var N = 0; intervals.forEach(function (iv) { var u = res[iv.key].unc; if (u && u[g]) N = Math.max(N, u[g].values.length); });
        var cum = new Array(N).fill(0), inc = new Array(N).fill(0), peak = new Array(N).fill(0);
        intervals.forEach(function (iv) { var a = ((res[iv.key].unc || {})[g] || {}).values || [], b = ((iv.uB || {})[g] || {}).values || [], w = iv.hours / 8760;
            for (var t = 0; t < N; t++) { var v = a[t] || 0; cum[t] += v * w; inc[t] += (v - (b[t] || 0)) * w; if (v > peak[t]) peak[t] = v; } });
        o[g] = { cum: cum, inc: inc, peak: peak };
    }); intervals.forEach(function (iv) { delete iv.uB; }); return o;
}
Run.prototype.solveSchedule = async function (n, nm, c) {
    var self = this, S = this.schedules.get(String(nm)); if (!S) throw WiseError('No schedule "' + nm + '" (define it with SCHEDULE "' + nm + '" FROM ... TO ... { ... } first)', n.line);
    var baseCase = S.inCase ? this.caseOf(S.inCase, S.line) : c;
    var ck = 'SCH|' + S.name + '|' + (baseCase ? this.build(baseCase).key : '') + '|' + stable(n.groups || null) + (n.uncertainty ? '|U' + (n.samples ? stable(n.samples) : '') : ''); var hit = this.cache.get(ck); if (hit) return hit;
    var pts = [S.from, S.to]; S.items.forEach(function (it) { [it.from, it.to].forEach(function (t) { if (t > S.from && t < S.to) pts.push(t); }); });
    pts = Array.from(new Set(pts)).sort(function (a, b) { return a - b; });
    var intervals = [], configs = new Map();
    for (var i = 0; i + 1 < pts.length; i++) {
        var a = pts[i], b = pts[i + 1], mid = (a + b) / 2;
        var act = S.items.filter(function (it) { return it.from <= mid && mid < it.to; }), oos = act.filter(function (it) { return it.k === 'oos'; }), modes = act.filter(function (it) { return it.k === 'mode'; });
        var glob0 = modes.filter(function (it) { return !it.rules; }), fos = glob0.length ? glob0[glob0.length - 1].fos : null;
        var rules = []; modes.filter(function (it) { return it.rules; }).reverse().forEach(function (it) { rules = rules.concat(it.rules); });   // the latest window first
        var mk = (fos || '') + (rules.length ? '~' + stable(rules) : ''), key = oos.map(function (it) { return it.i; }).join(',') + '|' + mk;
        if (!configs.has(key)) configs.set(key, { key: key, oos: oos, fos: fos, rules: rules, mk: mk });
        intervals.push({ from: a, to: b, hours: (b - a) / 3600000, key: key, mk: mk, items: act.map(function (it) { return it.label; }), fos: fos, modeItems: modes.map(function (it) { return it.label; }) });
    }
    if (!configs.has('|')) configs.set('|', { key: '|', oos: [], fos: null, rules: [], mk: '' });
    Array.from(configs.values()).forEach(function (cf) { var bk = '|' + cf.mk; if (!configs.has(bk)) configs.set(bk, { key: bk, oos: [], fos: cf.fos, rules: cf.rules, mk: cf.mk }); });   // each mode set's own baseline
    var groups = n.groups, k = 0, nC = configs.size, res = {}, cases = {};   // 0.4.3: cases, by configuration
    var nU = n.uncertainty ? (n.samples ? num(await this.ev(n.samples), 'SAMPLES', n.line) : 1000) : 0, uSpec = null;
    if (nU) {   // one seed for every configuration (common random numbers: an interval and its baseline are paired trial by trial)
        var seedS = (this.seed === null ? 12345 : Math.round(this.seed)) + parseInt(hash(ck).slice(-5), 16) % 100000;
        if (!groups) { var r0 = await this.solveIE(this.build({ name: 'schedule ' + S.name + ' #0', from: baseCase ? baseCase.name : null, attrs: {}, line: S.line, schedule: true, own: [] }), null, [], null, n.line, []); groups = autoGroups(r0.endStates); }
        uSpec = { n: nU, seed: seedS, groups: groups.map(function (g) { return { name: g.name, pattern: g.pattern }; }) };
    }
    for (var cfg of configs.values()) {
        k++; this.progress('Schedule "' + S.name + '": configuration ' + k + ' of ' + nC + '\u2026');
        var tc = { name: 'schedule ' + S.name + ' #' + k, from: baseCase ? baseCase.name : null, attrs: {}, line: S.line, schedule: true,
                   own: cfg.oos.map(function (it) { return it.sys ? { k: 'failsys', target: 'SYS', systems: it.sys, line: it.line, src: 'OUT_OF_SERVICE ' + it.label, key: 'failsys|' + it.sys.map(up).join(',') }
                       : { k: 'fail', target: 'SYS', sel: it.sel, modes: it.modes, line: it.line, src: 'OUT_OF_SERVICE ' + it.label, key: 'fail|' + it.sel.label + '|' + (it.modes || []).join(',') }; }) };
        var B = this.build(tc), r = await this.solveIE(B, tc, [], cfg.fos, n.line, cfg.rules, uSpec); cases[cfg.key] = tc;
        if (!groups) groups = autoGroups(r.endStates);
        res[cfg.key] = { f: groupF(r, groups), unc: r.unc || null, fos: r.fos, rebuilt: r.rebuilt, items: cfg.oos.map(function (it) { return it.label; }), endStates: r.endStates };
    }
    var gn = groups.map(function (g) { return g.name; }), base = res['|'].f, baseByFos = {};
    Object.keys(res).forEach(function (k) { if (k.charAt(0) === '|') baseByFos[k.slice(1)] = res[k].f; });
    // the increase of an interval is over the same operating states with nothing out of service (a mode change is a plant state, not maintenance)
    intervals.forEach(function (iv) { iv.f = res[iv.key].f; iv.u = res[iv.key].unc ? schedUnc(res[iv.key].unc) : null; iv.uB = (res['|' + (iv.mk || '')] || res['|']).unc || null; iv.df = {}; var b0 = baseByFos[iv.mk || ''] || base; gn.forEach(function (g) { iv.df[g] = iv.f[g] - b0[g]; }); iv.oos = iv.items.length && res[iv.key].items.length > 0; });
    hit = { kind: 'schedule', name: S.name, case: baseCase ? baseCase.name : null, from: S.from, to: S.to, groups: gn, groupDefs: groups, intervals: intervals, base: base, baseByFos: baseByFos, configs: configs.size, cases: cases,
            windows: S.items.map(function (it) { return { k: it.k, label: it.label, from: it.from, to: it.to, reason: it.reason || '' }; }),
            unc: nU ? { n: nU, seed: uSpec.seed, values: schedTrials(intervals, res, gn) } : null,
            baseByMode: Object.keys(baseByFos).map(function (k) { return { modes: k || '(the project\u2019s state)', f: baseByFos[k] }; }) };
    this.cache.set(ck, hit);
    this.solves.push({ line: n.line, what: 'SCHEDULE ' + S.name, case: hit.case, caseKey: baseCase ? this.build(baseCase).key : '', module: 'SEQ', moduleVersion: '', negative: Math.max.apply(null, intervals.map(function (iv) { return iv.f[gn[gn.length - 1]]; })), configurations: nC, intervals: intervals.length, groups: groups, secs: 0 });
    if (hit.unc) { var gl = gn[gn.length - 1], cu = hit.unc.values[gl]; this.say('Schedule "' + S.name + '" uncertainty: ' + nU + ' trials (seed ' + uSpec.seed + '); ' + gl + ' cumulative P05 ' + fmtNum(pct(cu.cum, 0.05)) + ', P50 ' + fmtNum(pct(cu.cum, 0.5)) + ', P95 ' + fmtNum(pct(cu.cum, 0.95)), 'solve', n.line);
        var warned = {}; Object.keys(res).forEach(function (kk) { gn.forEach(function (g) { var x = (res[kk].unc || {})[g]; if (!x || warned[g] || !(x.inPlan < x.sequences)) return; warned[g] = 1; self.say('Schedule uncertainty: group ' + g + ': ' + (x.sequences - x.inPlan) + ' of ' + x.sequences + ' negative sequences have no Monte Carlo plan (no cut sets); the band leaves them out', 'warn', n.line); }); }); }
    this.say('Solved schedule "' + S.name + '": ' + intervals.length + ' intervals, ' + configs.size + ' configurations, groups ' + gn.join(', ') + '; baseline ' + gn.map(function (g) { return g + ' ' + fmtNum(base[g]); }).join(', ') + ' /yr', 'solve', n.line);
    return hit;
};
// SNAPSHOT 3D / SIMULATE 3D: the 3D model of the case's SYS model, drawn by KUREAS-3D (the engine of the KUREAS-SYS 3D view)
// the HAZARD statements of the 3D scripts of the current case's model (KUREAS-PROJECT's KUREAS-3D)
Run.prototype.hazardList = async function (line) {
    if (!this.host.hazards) throw WiseError('HAZARD needs KUREAS-PROJECT (the 3D engine)', line);
    var doc = this.selDoc(), k = 'HZ|' + hash(stable((doc.systems || []).map(function (s) { return [s.id, (s.view3d && s.view3d.script) || '', (s.sscsInSystem || []).map(function (c) { return c.name; })]; })) + '|' + (doc.projectView3d || ''));
    var hit = this.cache.get(k); if (hit) return hit;
    var r; try { r = await this.host.hazards({ doc: doc }); } catch (e) { throw WiseError(String(e && e.message || e), line); }
    this.cache.set(k, r); return r;
};
Run.prototype.strOf = async function (x) { return x && typeof x === 'object' && x.expr ? show(await this.ev(x.expr)) : x; };
Run.prototype.snapshot = async function (s) {
    s = Object.assign({}, s, { title: await this.strOf(s.title), file: await this.strOf(s.file) });
    if (!this.host.snapshot) throw WiseError('SNAPSHOT 3D needs KUREAS-PROJECT (the 3D engine)', s.line);
    var c = s.inCase ? this.caseOf(String(await this.ev(s.inCase)), s.line) : this.cur, B = this.build(c), doc = B.sysDoc || this.baseDoc('SYS');
    var sys = s.systems.map(function (k) { var x = findSystem(doc, k); if (!x) throw WiseError('SNAPSHOT 3D: the model has no system ' + k, s.line); return x.id; });
    var grey = [], at = null, self = this;
    if (s.at) {
        var sr = await this.ev(s.of); if (!sr || sr.kind !== 'schedule') throw WiseError('SNAPSHOT ... AT date OF needs a SOLVE SCHEDULE result', s.line);
        at = num(await this.ev(s.at), 'AT (a date)', s.line);
        var S = this.schedules.get(sr.name), act = S.items.filter(function (it) { return it.k === 'oos' && it.from <= at && at < it.to; });
        act.forEach(function (it) { var nms = it.sys ? [].concat.apply([], it.sys.map(function (k) { var y = findSystem(doc, k); return y ? (y.sscsInSystem || []).map(function (c) { return c.name; }) : []; })) : it.sel.fn(doc); nms.forEach(function (nm) { if (grey.indexOf(nm) < 0) grey.push(nm); }); });
    }
    var probs = {}, paC = null;
    if (s.color === 'PREVENTION') { var pv3 = await this.ev(s.colorOf); if (!pv3 || pv3.kind !== 'prevent') throw WiseError('SNAPSHOT 3D ... COLOR PREVENTION needs a PREVENT result (COLOR PREVENTION P)', s.line); paC = paSscColors(pv3); paC.label = pv3.label; }
    if (s.color === 'PROBABILITY') { var r = await this.host.solve('SYS', { doc: doc, systems: [], scripts: B.scripts, redefine: B.redefine, settings: B.settings, sscProbs: true }); if (r.error) throw WiseError('KUREAS-SYS: ' + r.error, s.line); probs = r.sscProbs || {}; }
    var tsim = null; if (s.time) { var tq = await this.ev(s.time); tsim = tq instanceof Qty && tq.dim === 'time' ? tq.v * 3600 : num(tq, 'AT TIME (simulated seconds, or a time such as 13 min)', s.line); }
    var title = s.title || ('3D view' + (sys.length ? ' of ' + s.systems.join(', ') : '') + (c ? ' (case ' + c.name + ')' : '') + (at !== null ? ' on ' + fmtDate(at, true) : '') + (tsim !== null ? ' at ' + fmtNum(tsim) + ' s' : ''));
    this.progress('Drawing ' + title + '\u2026');
    if (paC && !s.title) title += ': ' + paC.label;
    var hzName = s.hazard ? await this.strOf(s.hazard) : null;
    if (hzName && !s.title) title += hzName === 'ALL' ? ': hazards' : ': hazard ' + hzName;
    var o = await this.host.snapshot({ doc: doc, systems: sys, probs: probs, grey: grey, color: s.color, colors: paC ? paC.colors : undefined, legend: paC ? paC.legend : undefined, width: s.w, height: s.h, title: title, time: tsim, hazard: hzName });
    (o.messages || []).forEach(function (m) { self.say('3D: ' + m, 'warn', s.line); });
    var basis = stable({ c: B.key, sys: sys, color: s.color, pa: paC ? paC.colors : null, grey: grey.slice().sort(), time: tsim, hazard: hzName, status: o.status || [], probs: Object.keys(probs).sort().map(function (k) { return k + ':' + (probs[k] === null ? '' : Number(probs[k]).toExponential(6)); }), w: s.w, h: s.h, title: title });
    var out = this.addOutput({ name: title, type: 'image', file: safeFile(s.file ? s.file.replace(/\.png$/i, '') : title) + '.png', mime: 'image/png', text: '', blob: o.blob, dataUrl: o.png, hashText: basis, line: s.line });
    this.say('Snapshot "' + title + '": ' + o.parts + ' parts' + (grey.length ? ', ' + grey.length + ' SSC' + (grey.length === 1 ? '' : 's') + ' out of service (grey)' : '') + ' (' + out.file + '; its hash is of what was drawn, not of the pixels)', 'output', s.line);
};
Run.prototype.simulate = async function (n) {
    if (!this.host.simulate) throw WiseError('SIMULATE 3D needs KUREAS-PROJECT (the 3D engine)', n.line);
    var c = n.inCase ? this.caseOf(String(await this.ev(n.inCase)), n.line) : this.cur, B = this.build(c), doc = B.sysDoc || this.baseDoc('SYS');
    var sys = n.systems.map(function (k) { var x = findSystem(doc, k); if (!x) throw WiseError('SIMULATE 3D: the model has no system ' + k, n.line); return x.id; });
    var dq = await this.ev(n.dur), dur = dq instanceof Qty && dq.dim === 'time' ? dq.v * 3600 : num(dq, 'FOR', n.line);   // seconds
    var rate = n.rate ? num(await this.ev(n.rate), 'RATE', n.line) : Math.max(1, Math.min(4096, Math.round(dur / 120)));
    var eq = n.every ? await this.ev(n.every) : null, every = eq ? (eq instanceof Qty && eq.dim === 'time' ? eq.v * 3600 : num(eq, 'EVERY', n.line)) : dur / 120;
    var ck = 'SIM|' + B.key + '|' + sys.join(',') + '|' + dur + '|' + rate + '|' + every, hit = this.cache.get(ck); if (hit) return hit;
    this.progress('Simulating ' + n.systems.join(', ') + ' for ' + fmtNum(dur) + ' s at ' + rate + 'x\u2026');
    var r = await this.host.simulate({ doc: doc, systems: sys, seconds: dur, rate: rate, every: every });
    hit = { kind: 'sim', case: c ? c.name : null, systems: n.systems, seconds: dur, rate: rate, times: r.times, lines: r.lines, wallS: r.wallS };
    this.cache.set(ck, hit);
    this.solves.push({ line: n.line, what: 'SIMULATE 3D ' + n.systems.join(', '), case: hit.case, caseKey: B.key, module: '3D', moduleVersion: r.version || '', samples: r.times.length, simS: dur, rate: rate, secs: r.wallS });
    if (r.end != null && r.end < dur * 0.999) this.say('SIMULATE 3D: the 3D model\u2019s run ends at ' + fmtNum(r.end) + ' s (' + (r.why || 'nothing changes after that') + '); later samples hold its final state', 'info', n.line);
    else if (r.times.length && r.times[r.times.length - 1] < dur * 0.999) this.say('SIMULATE 3D stopped at ' + fmtNum(r.times[r.times.length - 1]) + ' of ' + fmtNum(dur) + ' simulated seconds', 'warn', n.line);
    this.say('Simulated ' + n.systems.join(', ') + (hit.case ? ' in case ' + hit.case : '') + ': ' + fmtNum(r.times.length ? r.times[r.times.length - 1] : 0) + ' s of ' + fmtNum(dur) + ' s, ' + r.times.length + ' samples (' + fmtNum(r.wallS) + ' s on the clock at ' + rate + 'x)', 'solve', n.line);
    return hit;
};
// The 3D status lines ("LOOP: TK-1 level 55% \u00b7 34.7 L/s", "CELL pool: 45.0 m\u00b2 \u00b7 4.2 mm deep") hold one value per segment.
var NUM_RE = /(?<![A-Za-z0-9_.\-])-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![A-Za-z0-9_\-])/;
function segValue(seg) {   // the segment's number, lengths in metres (the status lines switch between mm and m)
    var m = NUM_RE.exec(seg); if (!m) return null;
    var v = parseFloat(m[0]), u = /^\s*(mm|cm|km|m)(?![A-Za-z])/.exec(seg.slice(m.index + m[0].length));
    if (u) v *= { mm: 0.001, cm: 0.01, km: 1000, m: 1 }[u[1]];
    return v;
}
function segWords(seg) { return seg.replace(new RegExp(NUM_RE.source, 'g'), ' ').replace(/^\s*(mm|cm|km)(?![A-Za-z])/, ' m').replace(/\s+/g, ' ').trim(); }
function tokensIn(seg, word) { var S = up(seg); return String(word || '').split(/\s+/).filter(Boolean).every(function (t) { return S.indexOf(up(t)) >= 0; }); }
function seriesOf(sim, nameHint, word) {   // a field over time: the segment naming nameHint (in the line's head or the segment) that holds every word of word
    return sim.lines.map(function (ls) {
        var v = null;
        (ls || []).some(function (l) {
            var i = l.indexOf(':'), head = i >= 0 ? l.slice(0, i) : '', rest = i >= 0 ? l.slice(i + 1) : l;
            return rest.split(/\s*[\u00b7|]\s*/).some(function (seg) {
                if (!(up(head).indexOf(up(nameHint)) >= 0 || up(seg).indexOf(up(nameHint)) >= 0)) return false;
                if (word && !tokensIn(seg, word)) return false;
                var x = segValue(seg); if (x === null) return false; v = x; return true;
            });
        });
        return v;
    });
}
function seriesNames(sim) {   // every field seen: { name: the line's head, word: the segment without its number }
    var seen = {}, out = [];
    sim.lines.forEach(function (ls) { (ls || []).forEach(function (l) { var i = l.indexOf(':'); if (i < 0) return; var head = l.slice(0, i).trim();
        l.slice(i + 1).split(/\s*[\u00b7|]\s*/).forEach(function (seg) { if (segValue(seg) === null) return; var w = segWords(seg); var k = head + '|' + w; if (!seen[k]) { seen[k] = 1; out.push({ name: head, word: w }); } }); }); });
    return out;
}
// 0.4.1: the case's KUREAS-SEQ settings (SET SETTING SUCCESS_BRANCHES / SUCCESS_THRESHOLD) go with its IE solves
function seqCaseSettings(B, extra) {
    var o = {}, n = 0, s = (B && B.settings) || {};
    ['successBranchMode', 'successBranchThreshold'].forEach(function (k) { if (s[k] !== undefined && s[k] !== null && s[k] !== '') { o[k] = s[k]; n++; } });
    if (extra) Object.keys(extra).forEach(function (k) { o[k] = extra[k]; n++; });
    return n ? o : undefined;
}
Run.prototype.sysDocForSeq = async function (B, line) {
    // KUREAS-SEQ builds its linked systems from a .KNOW_SYS model; a case's HtSW scripts and redefinitions are applied to that model
    // by KUREAS-SYS first (evalSolve docOnly, 1.9.44), so the event trees use the case's logic
    if (B.seqDoc) return B.seqDoc;
    var d = clone(B.sysDoc); d.projectSettings = Object.assign({}, d.projectSettings || {}, B.settings);
    if (Object.keys(B.scripts).length || B.redefine.length) {
        var r = await this.host.solve('SYS', { doc: d, systems: [], scripts: B.scripts, redefine: B.redefine, settings: B.settings, docOnly: true });
        if (r.error) throw WiseError('KUREAS-SYS: ' + r.error, line);
        if (!r.doc) throw WiseError("SOLVE IE in a case with USE SCRIPT '''...''' or REDEFINE needs KUREAS-SYS 1.9.44 or later", line);
        d = r.doc;
    }
    B.seqDoc = d; return d;
};

// ---------------------------------------------------------------------------------------------------------------- prevention analysis
// 0.4.0: Top Event Prevention Analysis (KUREAS-PROJECT_Prevention_Analysis_Design Rev 1). PREVENT works on the minimal cut sets of
// a system, an IE, an end-state group or the facility, solved fresh from the case's model when it runs (never a cached result).
// The prevention function P(y) = AND over cut sets of [at least L of the cut set's credited variables] is coherent, so its minimal
// solutions are the minimal cut sets of a prevention tree (an AND of K-of-N gates), solved by KUREAS-QUANT through KUREAS-SYS.
var PA_MODEL_NAME = { '0': 'PROBABILITY', '1': 'DEMAND', '2': 'RUN', '3': 'STANDBY', '4': 'REPAIR', '5': 'FLAG', '6': 'HUMAN' };
var PA_FLAG = { T: 'TRUE', F: 'FALSE', I: 'IGNORE' };
var PA_DEFAULT_RULES = 'NOT CREDITED IES();   # initiating events (creditable by a rule of their own)\nNOT CREDITED EVENTS(KIND = FLAG);   # TRUE / FALSE / IGNORE flags, house events, component type Flag\nCREDITED OTHERS;';
var PA_STATUS = { seeded: 'seeded (ALWAYS)', mandatory: 'mandatory', best: 'optional, in the best set', optional: 'optional', notneeded: 'not needed', never: 'never protected (NEVER)', notcredited: 'not credited', split: 'split fraction (not a variable)' };
var PA_COLOR = { mandatory: '#dc2626', best: '#f59e0b', optional: '#fde68a', notneeded: '#16a34a', seeded: '#2563eb', never: '#6b7280', notcredited: '#d1d5db' };
function paCanon(evs) { return evs.slice().sort().join(' * '); }
function paHasWild(s) { return /[*?]/.test(String(s)); }
function paGroupRe(g) { return paHasWild(g) ? glob(g) : new RegExp('^' + String(g).replace(/[.+^${}()|[\]\\]/g, '\\$&') + '($|[_-])', 'i'); }
function paIdCmp(a, b) { var x = a.join('\u0001'), y = b.join('\u0001'); return x < y ? -1 : x > y ? 1 : 0; }
function paSetText(ids) { return ids.length ? '{' + ids.join(', ') + '}' : '{ }'; }
function paTokText(tokens) {   // an HtSW script from its tokens (the success-path view)
    var out = [], line = [];
    (tokens || []).forEach(function (t) { if (!t) return; if (t.type === 'eol') { out.push(line.join(' ') + (t.comment ? ' ' + t.comment : '')); line = []; } else line.push(String(t.value)); });
    if (line.length) out.push(line.join(' '));
    return out.join('\n').replace(/ ([;,)])/g, '$1').replace(/\( /g, '(');
}
function paVarset(label, P, ids) {
    var vs = ids.map(function (id) { return P.varMap[id]; }).filter(Boolean), ev = [], ss = [];
    vs.forEach(function (v) { v.events.forEach(function (e) { if (ev.indexOf(e) < 0) ev.push(e); }); v.sscs.concat(v.members || []).forEach(function (s) { if (ss.indexOf(s) < 0) ss.push(s); }); });
    return { kind: 'varset', label: label, vars: ids.slice(), events: ev, sscs: ss, grain: P.grain, from: P.name };
}
// the event table of a cut set list: each basic event's kind, SSC, failure mode and model, systems, module, type and template
Run.prototype.paEvents = function (doc, raw, kindOf) {
    var U = universe(doc), tpl = {}, out = {};
    (doc.sscTemplates || []).forEach(function (t) { tpl[t.id] = t.name || t.id; });
    var sscOf = function (nm) { if (!nm) return null; var e = U.map.get(nm); if (e) return e; var k = U.order.find(function (x) { return up(x) === up(nm); }); return k ? U.map.get(k) : null; };
    Object.keys(raw).forEach(function (nm) {
        var r = raw[nm] || {}, e = sscOf(r.ssc), c = e ? e.ssc : null, mode = r.mode || '';
        if (!mode && c && nm.toUpperCase().indexOf(String(c.name).toUpperCase()) === 0) mode = nm.slice(String(c.name).length).replace(/^[^A-Za-z0-9]+/, '');
        var model = r.model || '';
        if (!model && c) (c.failureModes || []).some(function (fm, i) { if (up(String(fm.mode || 'FM' + (i + 1)).replace(/\s+/g, '_')) === up(mode)) { model = String(fm.failureModel || '0'); return true; } return false; });
        var flag = r.house ? up(r.house) : (PA_FLAG[r.flag] || (r.flag ? up(r.flag) : ''));
        var kind = kindOf && kindOf[nm] ? kindOf[nm] : r.eq ? 'IE' : r.ccf ? 'CCF' : (flag || model === '5' || /flag/i.test((c && (c.sscType + ' ' + c.label)) || '')) ? 'FLAG'
            : r.special ? up(r.special) : /^SEIS/i.test(mode) ? 'SEIS' : /^FIRE/i.test(mode) ? 'FIRE' : 'ORDINARY';
        out[nm] = { name: nm, p: r.p === undefined ? null : r.p, kind: kind, ssc: kind === 'CCF' ? '' : (c ? c.name : (r.ssc || '')), mode: mode, model: model, modelName: PA_MODEL_NAME[model] || model, flag: flag,
            members: r.members || [], systems: e ? e.systems.map(function (s) { return s.acronym || s.name; }) : [], module: c ? c.moduleId || '' : '', type: c ? c.sscType || c.label || '' : '',
            label: c ? c.label || '' : '', template: c && c.templateId ? tpl[c.templateId] || c.templateId : '', description: r.description || (c ? c.description || '' : ''), sscDescription: c ? c.description || '' : '' };
        if (kind === 'CCF' && !out[nm].systems.length) { var sy = []; (r.members || []).forEach(function (m) { var me = sscOf(m); (me ? me.systems : []).forEach(function (s) { var k2 = s.acronym || s.name; if (sy.indexOf(k2) < 0) sy.push(k2); }); }); out[nm].systems = sy; }
    });
    return out;
};
// the cut sets of what PREVENT (or CHECK PREVENTION) names, solved fresh from the case's model at its truncation (or t)
Run.prototype.paTop = async function (spec, c, line, trunc) {
    var self = this;
    if (spec.what === 'result') {
        var o = await this.ev(spec.expr);
        if (o && o.kind === 'prevent') return this.paTop(o.spec, o.caseName ? this.caseOf(o.caseName, line) : null, line, trunc === null || trunc === undefined ? o.truncNum : trunc);
        if (o && o.kind === 'system') return this.paTop({ what: 'system', id: o.sysId || o.system }, o.case ? this.caseOf(o.case, line) : null, line, trunc);
        if (o && o.kind === 'ie' && o.spec) return this.paTop(o.spec, o.case ? this.caseOf(o.case, line) : null, line, trunc);
        throw WiseError('PREVENT / CHECK PREVENTION needs SYSTEM id, IE id, END STATES group, FACILITY or a SOLVE result, not ' + describe(o), line);
    }
    var B = this.build(c), t0 = Date.now(), caseName = c ? c.name : null;
    if (spec.what === 'system') {
        var id = typeof spec.id === 'string' ? spec.id : String(await this.ev(spec.id.expr)), doc = B.sysDoc || this.baseDoc('SYS'), sys = findSystem(doc, id);
        if (!sys) throw WiseError('PREVENT: the model has no system ' + id, line);
        var st = Object.assign({}, B.settings); if (trunc !== null && trunc !== undefined) st.cutSetTruncation = nstr(trunc);
        this.progress('Solving ' + (sys.acronym || sys.name) + ' for its cut sets (Prevention Analysis)…');
        var r = await this.host.solve('SYS', { doc: doc, systems: [sys.id], scripts: B.scripts, redefine: B.redefine, settings: st, importance: false, keep: 1e9 });
        if (r.error) throw WiseError('KUREAS-SYS: ' + r.error, line);
        var x = r.results[0], key = x.acronym || x.name;
        var cs = (x.cutSets || []).map(function (q) { return { events: q.events.slice(), p: q.p === null || q.p === undefined ? 0 : q.p, w: 1, group: key, ie: null, seq: null, endState: null }; });
        var info = {}; Object.keys(x.events || {}).forEach(function (k) { info[k] = x.events[k]; });
        var trn = x.truncation;
        this.solves.push({ line: line, what: 'PREVENT: SYSTEM ' + key + ' (cut sets solved fresh)', case: caseName, caseKey: B.key, module: 'SYS', moduleVersion: r.appVersion || '', Q: x.Q, nCutSets: x.nCutSets, method: x.method, truncation: trn, secs: (Date.now() - t0) / 1000 });
        this.say('Prevention Analysis: ' + key + (caseName ? ' in case ' + caseName : '') + ' solved fresh from the model: ' + x.nCutSets + ' cut sets (truncation ' + trn + '), Q = ' + fmtNum(x.Q), 'solve', line);
        return { kind: 'system', label: 'system ' + key, spec: { what: 'system', id: sys.id }, caseName: caseName, caseKey: B.key, doc: doc, cutSets: cs, raw: info, kindOf: {}, groups: [{ key: key, w: 1 }], value: x.Q, truncation: trn, truncNum: parseFloat(trn) || null, splits: [], scripts: r.scripts || {} };
    }
    // initiating events, an end-state group or the facility: the negative sequences' cut sets from KUREAS-SEQ (cutSets: true)
    var ids = [];
    if (spec.what === 'ie') for (var q = 0; q < spec.ids.length; q++) ids.push(typeof spec.ids[q] === 'string' ? spec.ids[q] : String(await this.ev(spec.ids[q].expr)));
    var grp = spec.what === 'group' ? (typeof spec.group === 'string' ? spec.group : String(await this.ev(spec.group.expr))) : null, gre = grp ? paGroupRe(grp) : null;
    this.baseDoc('SEQ');
    var sysDoc = B.sysChanged ? await this.sysDocForSeq(B, line) : null;
    var hk = this.waitHooks('Solving ' + (ids.length ? ids.join(', ') : grp ? 'end states ' + grp : 'the facility') + ' for its sequence cut sets (Prevention Analysis)…');
    var r2 = await this.host.solve('SEQ', { ies: ids, sysDoc: sysDoc, ieFreq: B.ieFreq, cutSets: true, settings: seqCaseSettings(B, trunc !== null && trunc !== undefined ? { sequenceTruncation: nstr(trunc) } : null) }, hk);
    if (r2.error) throw WiseError('KUREAS-SEQ: ' + r2.error, line);
    if (!r2.eventInfo) throw WiseError('PREVENT on initiating events needs KUREAS-SEQ 1.4.79 or later (sequence cut sets for the evaluation)', line);
    var cs2 = [], groups = [], kindOf = {}, info2 = {}, splits = new Set(), nTr = 0, nNo = 0, neg = 0, splitP = {};
    Object.keys(r2.eventInfo).forEach(function (k) { info2[k] = r2.eventInfo[k]; });
    (r2.ies || []).forEach(function (ie) {
        if (ie.error) { self.say(ie.name + ': ' + ie.error, 'warn', line); return; }
        var w = ie.freq || 0, used = 0;
        (ie.sequences || []).forEach(function (sq) {
            if (sq.outcome !== 'negative') return;
            if (gre && !gre.test(sq.endState || '')) return;
            if (sq.transfer) { nTr++; return; }
            if (!(sq.f > 0)) return;
            if (!sq.cutSets || !sq.cutSets.length) { nNo++; return; }
            neg += sq.f; used++;
            (sq.splits || []).forEach(function (s) { splits.add(s); });
            var gk = ie.name + '|' + (sq.endState || '');
            if (!groups.some(function (g) { return g.key === gk; })) groups.push({ key: gk, w: w, ie: ie.name, endState: sq.endState || '' });
            sq.cutSets.forEach(function (c2) {
                var evs = c2.events.slice(), p0 = c2.p === null || c2.p === undefined ? 0 : c2.p;
                var unk = evs.filter(function (e) { return !info2[e]; });
                if (unk.length === 1 && splitP[unk[0]] === undefined) { var kp = evs.filter(function (e) { return info2[e]; }).reduce(function (a, e) { return a * (info2[e].p || 0); }, 1); splitP[unk[0]] = kp > 0 ? Math.min(1, p0 / kp) : 1; }
                cs2.push({ events: evs.concat([ie.name]), p: p0, w: w, group: gk, ie: ie.name, seq: sq.seq, endState: sq.endState || '' });
            });
        });
        if (used) { info2[ie.name] = { p: w, description: 'Initiating event ' + ie.name + ' (' + fmtNum(w) + ' /yr)' }; kindOf[ie.name] = 'IE'; }
    });
    splits.forEach(function (s) { kindOf[s] = 'SPLIT'; if (!info2[s]) info2[s] = { p: splitP[s] !== undefined ? splitP[s] : 1, description: 'Split fraction (failed top event without a fault tree)' }; });
    cs2.forEach(function (c3) { c3.events.forEach(function (e) { if (!info2[e]) { info2[e] = { p: 1, description: 'Not a basic event of the systems (taken as a split fraction)' }; kindOf[e] = 'SPLIT'; splits.add(e); } }); });
    if (nTr) this.say('Prevention Analysis: ' + nTr + ' transferred sequence' + (nTr === 1 ? '' : 's') + ' left out (their cut sets join two event trees; solve the target IE on its own)', 'warn', line);
    if (nNo) this.say('Prevention Analysis: ' + nNo + ' negative sequence' + (nNo === 1 ? ' has' : 's have') + ' no cut sets (a top event without a fault tree, or not quantified)', 'warn', line);
    var what = ids.length ? 'IE ' + ids.join(', ') : grp ? 'END STATES ' + grp : 'FACILITY', st2 = trunc !== null && trunc !== undefined ? nstr(trunc) : 'SEQ setting';
    this.solves.push({ line: line, what: 'PREVENT: ' + what + ' (sequence cut sets solved fresh)', case: caseName, caseKey: B.key, module: 'SEQ', moduleVersion: r2.appVersion || '', negative: neg, method: r2.method, truncation: st2, secs: (Date.now() - t0) / 1000 });
    this.say('Prevention Analysis: ' + what + (caseName ? ' in case ' + caseName : '') + ' solved fresh from the model: ' + cs2.length + ' sequence cut sets, ' + fmtNum(neg) + ' /yr', 'solve', line);
    var sdocU = B.sysDoc || (this.host.docJson('SYS') ? this.baseDoc('SYS') : { systems: [], projectElements: [] });   // a facility of distributions only has no SYS model
    return { kind: 'seq', label: ids.length ? 'IE ' + ids.join(', ') : grp ? 'end states ' + grp : 'the facility', spec: ids.length ? { what: 'ie', ids: ids } : grp ? { what: 'group', group: grp } : { what: 'facility' },
        caseName: caseName, caseKey: B.key, doc: sdocU, cutSets: cs2, raw: info2, kindOf: kindOf, groups: groups, value: neg, truncation: st2, truncNum: trunc !== null && trunc !== undefined ? +trunc : null, splits: Array.from(splits), scripts: {} };
};
// a selection, a list, an EVENTS() selection, a PREVENT set or a bare name, as a test of a basic event (credit rules)
Run.prototype.paSelVal = async function (node) {
    if (node.k === 'id' && !(node.v in this.vars)) return bareSel(node.v);
    if (node.k === 'str') return node.v;
    if (node.k === 'list') { var out = []; for (var i = 0; i < node.items.length; i++) out.push(await this.paSelVal(node.items[i])); return out; }
    if (node.k === 'evsel') return this.evsel(node);
    if (node.k === 'bin' && (node.op === '+' || node.op === '-' || node.op === '*')) return this.evSel(node);
    return this.ev(node);
};
Run.prototype.evsel = async function (node) {
    var fs = [], self = this;
    for (var i = 0; i < node.filters.length; i++) {
        var f = node.filters[i], vals = [];
        var one = async function (x) { if (x.k === 'id' && !(x.v in self.vars)) return x.v; var v = await self.ev(x); return v instanceof Qty ? v.v : v; };
        if (f.op === 'IN') for (var j = 0; j < f.values.length; j++) vals.push(await one(f.values[j])); else vals.push(await one(f.value));
        fs.push({ field: f.field, op: f.op, vals: vals });
    }
    var FIELD = { SSC: 'ssc', FAILURE_MODE: 'mode', MODE: 'mode', SYSTEM: 'systems', MODULE: 'module', TYPE: 'type', SSC_TYPE: 'type', TEMPLATE: 'template', KIND: 'kind', ID: 'name', NAME: 'name', DESCRIPTION: 'description', FAILURE_MODEL: 'model', MODEL: 'model', PROBABILITY: 'p', P: 'p' };
    fs.forEach(function (f) { if (!FIELD[f.field]) throw WiseError('EVENTS() has no field ' + f.field + ' (SSC, FAILURE_MODE, FAILURE_MODEL, PROBABILITY, SYSTEM, MODULE, TYPE, TEMPLATE, KIND, ID, DESCRIPTION)', node.line); });
    var label = (node.kind === 'IES' ? 'IES(' : 'EVENTS(') + fs.map(function (f) { return f.field + ' ' + f.op + ' ' + (f.op === 'IN' ? '(' + f.vals.map(show).join(', ') + ')' : show(f.vals[0])); }).join(', ') + ')';
    var strEq = function (have, want, like) { if (like) return glob(want).test(String(have || '')); return up(have).trim() === up(want).trim(); };
    var test = function (e) {
        if (node.kind === 'IES' && e.kind !== 'IE') return false;
        return fs.every(function (f) {
            var key = FIELD[f.field];
            if (key === 'p') { var x = e.p, y = num(f.vals[0], 'EVENTS(PROBABILITY ...)', node.line); if (x === null || x === undefined) return false;
                return f.op === '<' ? x < y : f.op === '<=' ? x <= y : f.op === '>' ? x > y : f.op === '>=' ? x >= y : f.op === '!=' ? x !== y : f.op === 'IN' ? f.vals.some(function (v) { return +v === x; }) : x === y; }
            var have = key === 'systems' ? e.systems : key === 'model' ? [e.model, e.modelName, e.flag].filter(Boolean) : key === 'kind' ? [e.kind].concat(e.kind === 'SEIS' || e.kind === 'FIRE' || e.kind === 'LEAK' ? ['SPECIAL'] : []) : key === 'type' ? [e.type, e.label] : [e[key]];
            var hit = function (w) { return have.some(function (h) { return key === 'type' ? (f.op === 'LIKE' ? glob(w).test(h || '') : textMatch(h, w)) : strEq(h, w, f.op === 'LIKE'); }); };
            if (f.op === 'IN') return f.vals.some(hit);
            if (f.op === '!=') return !hit(f.vals[0]);
            if (f.op === '=' || f.op === 'LIKE') return hit(f.vals[0]);
            throw WiseError('EVENTS(' + f.field + ' ' + f.op + ' ...): use =, != , IN or LIKE for a text field', node.line);
        });
    };
    return { kind: 'evsel', label: label, test: test };
};
function paEventTest(v, doc) {   // a value from paSelVal as a test of an event
    if (v === null || v === undefined) return function () { return false; };
    if (Array.isArray(v)) { var ts = v.map(function (x) { return paEventTest(x, doc); }); return function (e) { return ts.some(function (t) { return t(e); }); }; }
    if (typeof v === 'string') return function (e) { return up(e.name) === up(v) || (!!e.ssc && up(e.ssc) === up(v)); };
    if (v.kind === 'evsel') return v.test;
    if (v.kind === 'varset') { var E = new Set(v.events); return function (e) { return E.has(e.name); }; }
    if (v.kind === 'sel') { var S = null; return function (e) { if (!S) { S = new Set(); v.fn(doc).forEach(function (n) { S.add(up(n)); }); } return e.kind === 'CCF' ? e.members.length > 0 && e.members.every(function (m) { return S.has(up(m)); }) : !!e.ssc && S.has(up(e.ssc)); }; }
    throw WiseError('A selection of events is needed here (EVENTS(...), IES(), SSCS(...), a PREVENT set or a name), not ' + describe(v));
}
function paVarTest(v, doc) {   // ... as a test of a variable (ALWAYS, NEVER, PASSIVE, COST)
    if (v === null || v === undefined) return function () { return false; };
    if (Array.isArray(v)) { var ts = v.map(function (x) { return paVarTest(x, doc); }); return function (q) { return ts.some(function (t) { return t(q); }); }; }
    if (typeof v === 'string') return function (q) { return up(q.id) === up(v) || q.events.some(function (e) { return up(e) === up(v); }) || q.sscs.some(function (s) { return up(s) === up(v); }); };
    if (v.kind === 'varset') { var I = new Set(v.vars), E = new Set(v.events); return function (q) { return I.has(q.id) || q.events.some(function (e) { return E.has(e); }); }; }
    var et = paEventTest(v, doc);
    return function (q) { return q.infos.some(et); };
}
// credit rules: inline, a Library rule set by name, the project default, or KUREAS's (Section 5.2)
Run.prototype.paRules = async function (cred, line) {
    var set = null, rules, name, text = null;
    if (cred && cred.rules) { rules = cred.rules; name = 'inline (line ' + line + ')'; }
    else {
        var lib = (this.host.creditRules && this.host.creditRules()) || [];
        if (cred && cred.name) { set = lib.find(function (x) { return up(x.name) === up(cred.name); }); if (!set) throw WiseError('No credit rule set "' + cred.name + '" in Library › Credit Rules (sets: ' + (['KUREAS default'].concat(lib.map(function (x) { return x.name; })).join('; ')) + ')', line);
            if (up(cred.name) === 'KUREAS DEFAULT') set = null; }
        else set = lib.find(function (x) { return x.isDefault; }) || null;
        name = set ? set.name : 'KUREAS default'; text = set ? set.rules : PA_DEFAULT_RULES;
        try { rules = parse(text, { credit: true }).rules; } catch (e) { throw WiseError('Credit rule set "' + name + '": ' + e.message, line); }
        if (set && set.locked === false && set.verified === false) this.say('Credit rule set "' + name + '" is not verified', 'warn', line);
    }
    var out = [];
    for (var i = 0; i < rules.length; i++) { var r = rules[i]; out.push({ credit: r.credit, others: r.others, src: r.src, val: r.others ? null : await this.paSelVal(r.sel) }); }
    return { name: name, rules: out, text: text !== null ? text : rules.map(function (r) { return r.src; }).join('\n'), hash: hash(text !== null ? text : rules.map(function (r) { return r.src; }).join('\n')) };
};
// the events credited (first rule that matches decides), the variables at the grain, and the variables of each cut set
Run.prototype.paModel = function (top, R, grain) {
    var evs = this.paEvents(top.doc, top.raw, top.kindOf), doc = top.doc, tests = R.rules.map(function (r) { return r.others ? function () { return true; } : paEventTest(r.val, doc); });
    Object.keys(evs).forEach(function (nm) {
        var e = evs[nm];
        if (e.kind === 'SPLIT') { e.credited = false; e.rule = 'split fraction: never a variable'; return; }
        for (var i = 0; i < R.rules.length; i++) if (tests[i](e)) { e.credited = R.rules[i].credit; e.rule = R.rules[i].src; return; }
        e.credited = true; e.rule = '(no rule matches: credited)';
    });
    var vars = {}, order = [];
    Object.keys(evs).sort().forEach(function (nm) {
        var e = evs[nm]; if (!e.credited) return;
        var id = nm;
        if (grain !== 'EVENT' && e.kind === 'ORDINARY' && e.ssc) id = grain === 'TEMPLATE' && e.template ? 'TEMPLATE ' + e.template : e.ssc;
        var v = vars[id]; if (!v) { v = vars[id] = { id: id, kind: grain !== 'EVENT' && e.kind === 'ORDINARY' && e.ssc ? (grain === 'TEMPLATE' && e.template ? 'TEMPLATE' : 'SSC') : e.kind, events: [], q: [], sscs: [], members: [], infos: [], systems: [], description: '' }; order.push(id); }
        v.events.push(nm); v.infos.push(e); v.q.push(e.kind === 'IE' && top.kind === 'seq' ? '@IE:' + nm : nm);
        if (e.ssc && v.sscs.indexOf(e.ssc) < 0 && e.kind !== 'CCF') v.sscs.push(e.ssc);
        (e.members || []).forEach(function (m) { if (v.members.indexOf(m) < 0) v.members.push(m); });
        e.systems.forEach(function (s) { if (v.systems.indexOf(s) < 0) v.systems.push(s); });
        if (!v.description) v.description = id === nm ? e.description : v.kind === 'TEMPLATE' ? 'Template ' + e.template : e.sscDescription || e.ssc;
        e.variable = id;
    });
    order.sort();
    return { evs: evs, vars: vars, order: order };
};
// the cut sets, numbered by decreasing frequency (probability), each with its credited variables
function paNumber(top) {
    var cs = top.cutSets.map(function (c) { return { events: c.events, p: c.p, f: c.w * c.p, group: c.group, ie: c.ie, endState: c.endState, seq: c.seq, canon: paCanon(c.events) }; });
    cs.sort(function (a, b) { return b.f - a.f || (a.canon < b.canon ? -1 : a.canon > b.canon ? 1 : 0); });
    cs.forEach(function (c, i) { c.num = i + 1; });
    return cs;
}
// quantification groups for KUREAS-QUANT (job 'eval'): one per IE (weight = its frequency) or per (IE, end state); one for a system
function paQuantGroups(top, cs, byEndState) {
    var g = {}, order = [];
    cs.forEach(function (c) {
        var k = top.kind === 'seq' ? (byEndState ? c.group : c.ie) : c.group;
        if (!g[k]) { g[k] = { key: k, w: c.w, ie: c.ie, endState: c.endState, cutSets: [] }; order.push(k); }
        g[k].cutSets.push(c.events.filter(function (e) { return !(top.kind === 'seq' && e === c.ie); }));
    });
    return order.map(function (k) { var x = g[k]; return { key: top.kind === 'seq' ? 'IE:' + x.ie + (byEndState ? '|' + x.endState : '') : k, wkey: top.kind === 'seq' ? '@IE:' + x.ie : null, w: x.w, ie: x.ie, endState: x.endState, cutSets: x.cutSets }; });
}
Run.prototype.paQuant = async function (req, line) {
    var r;
    if (this.host.quant) r = await this.host.quant(req);
    else throw WiseError('Prevention Analysis needs KUREAS-PROJECT (KUREAS-QUANT through KUREAS-SYS 1.9.104 or later)', line);
    if (!r || r.error) throw WiseError('KUREAS-QUANT (Prevention Analysis): ' + ((r && r.error) || 'no answer'), line);
    return r;
};
// the stepwise method (Section 4.5): constraints ANDed one at a time (largest cut set frequency first), the M lowest-cost
// partial sets kept after each step, each kept set made minimal at the end. Not exhaustive.
function paStepwise(cons, cost, M) {
    var C = function (S) { var t = 0; S.forEach(function (v) { t += cost(v); }); return t; };
    var sat = function (S, k) { if (k.P.some(function (v) { return S.has(v); })) return true; var n = 0; k.A.forEach(function (v) { if (S.has(v)) n++; }); return n >= k.K; };
    var beam = [new Set()];
    cons.forEach(function (k) {
        var next = [], seen = new Set();
        var push = function (S) { var key = Array.from(S).sort().join('\u0001'); if (seen.has(key)) return; seen.add(key); next.push(S); };
        beam.forEach(function (S) {
            if (sat(S, k)) { push(S); return; }
            k.P.forEach(function (v) { var T = new Set(S); T.add(v); push(T); });
            var have = k.A.filter(function (v) { return S.has(v); }).length, need = k.K - have, cand = k.A.filter(function (v) { return !S.has(v); }).sort(function (a, b) { return cost(a) - cost(b) || (a < b ? -1 : 1); });
            if (need > cand.length) return;
            var n = 0, pick = function (from, chosen) { if (n >= 40) return; if (chosen.length === need) { var T = new Set(S); chosen.forEach(function (v) { T.add(v); }); push(T); n++; return; } for (var i = from; i <= cand.length - (need - chosen.length) && n < 40; i++) pick(i + 1, chosen.concat([cand[i]])); };
            pick(0, []);
        });
        next.sort(function (a, b) { return C(a) - C(b) || a.size - b.size; });
        beam = next.slice(0, M);
    });
    var out = [], seen2 = new Set();
    beam.forEach(function (S) {
        var T = new Set(S);
        Array.from(T).sort(function (a, b) { return cost(b) - cost(a) || (a < b ? 1 : -1); }).forEach(function (v) { T.delete(v); if (!cons.every(function (k) { return sat(T, k); })) T.add(v); });
        var key = Array.from(T).sort().join('\u0001'); if (seen2.has(key)) return; seen2.add(key); out.push(Array.from(T).sort());
    });
    return out;
}
// constraint preprocessing (Section 4.2): drop implied constraints (same kind, smaller variable set, K at least as large)
function paAbsorb(cons) {
    var plain = cons.filter(function (k) { return !k.P.length; }), rest = cons.filter(function (k) { return k.P.length; });
    plain.sort(function (a, b) { return a.A.length - b.A.length || b.K - a.K; });
    var keep = [], byFirst = {}, work = 0, LIMIT = 4e6;
    plain.forEach(function (k) {
        var S = new Set(k.A), implied = false;
        if (work < LIMIT) for (var i = 0; i < k.A.length && !implied; i++) {
            var bucket = byFirst[k.A[i]] || [];
            for (var j = 0; j < bucket.length; j++) { var o = bucket[j]; work += o.A.length; if (o.A.length <= k.A.length && o.K >= k.K && o.A.every(function (v) { return S.has(v); })) { implied = true; break; } }
        }
        if (implied) return;
        keep.push(k); (byFirst[k.A[0]] = byFirst[k.A[0]] || []).push(k);
    });
    return keep.concat(rest);
}
Run.prototype.prevent = async function (n, letName) {
    var self = this, c = n.inCase ? this.caseOf(String(await this.ev(n.inCase)), n.line) : this.cur;
    var L = num(await this.ev(n.level), 'LEVEL', n.line);
    if (!(L >= 1) || Math.round(L) !== L) throw WiseError('PREVENT LEVEL must be a whole number of at least 1', n.line);
    var trunc = n.trunc ? num(await this.ev(n.trunc), 'TRUNCATION', n.line) : null;
    var top = await this.paTop(n.top, c, n.line, trunc), R = await this.paRules(n.credit, n.line), grain = n.grain;
    var M = this.paModel(top, R, grain), evs = M.evs, vars = M.vars, doc = top.doc;
    var varList = M.order.map(function (id) { return vars[id]; });
    var resolve = async function (nodeOrNull, what) {
        if (!nodeOrNull) return [];
        var v = await self.paSelVal(nodeOrNull), t = paVarTest(v, doc), hit = varList.filter(function (q) { return t(q); }).map(function (q) { return q.id; });
        if (!hit.length) self.say('Line ' + n.line + ': ' + what + ' ' + (v && v.label ? v.label : show(v)) + ' matches no credited variable of this analysis', 'warn', n.line);
        return hit;
    };
    var seeds = new Set(await resolve(n.always, 'ALWAYS')), never = new Set(await resolve(n.never, 'NEVER')), passive = new Set(await resolve(n.passive, 'PASSIVE'));
    var costOf = {}, costs = [];
    for (var ci = 0; ci < n.cost.length; ci++) {
        var cv = num(await this.ev(n.cost[ci].value), 'COST', n.line); if (!(cv > 0)) throw WiseError('COST values must be positive (got ' + fmtNum(cv) + ')', n.line);
        var ch = await resolve(n.cost[ci].sel, 'COST'); ch.forEach(function (id) { costOf[id] = cv; }); costs.push({ sel: exprText(n.cost[ci].sel), value: cv, vars: ch.length });
    }
    var cost = function (id) { return costOf[id] !== undefined ? costOf[id] : 1; };
    var rank = (n.rank || ['COST', 'SWIM']).map(function (k) { if (['COST', 'SWIM', 'SETONLY'].indexOf(k) < 0) throw WiseError('RANK BY COST, SWIM or SETONLY', n.line); return k; });
    var pool = n.pool ? Math.max(1, Math.round(num(await this.ev(n.pool), 'POOL', n.line))) : 100, bestN = n.best ? Math.max(1, Math.round(num(await this.ev(n.best), 'BEST', n.line))) : 10;
    var limit = n.limit ? Math.max(1, Math.round(num(await this.ev(n.limit), 'LIMIT', n.line))) : 10000;
    // dispositions written in the script for this result (by its LET name)
    var disps = (letName && this.disps[letName]) || [], cs = paNumber(top), byCanon = {}, byNum = {};
    cs.forEach(function (x) { byCanon[up(x.canon)] = x; byNum[x.num] = x; });
    var dispOf = {}, dispRec = [];
    disps.forEach(function (d) {
        var hit = null, renum = false;
        if (d.text !== null) { hit = byCanon[up(paCanon(String(d.text).split(/\s*\*\s*/).map(function (s) { return s.trim(); }).filter(Boolean)))] || null; if (hit && d.num !== null && hit.num !== d.num) renum = true; }
        else hit = byNum[d.num] || null;
        var rec = { line: d.line, of: d.of, cutset: d.num, events: d.text, action: d.action, level: d.level, reason: d.reason, matched: !!hit, canonical: hit ? hit.canon : null, num: hit ? hit.num : null };
        if (renum) self.say('Line ' + d.line + ': DISPOSITION CUTSET ' + d.num + ' "' + d.text + '" is now cut set ' + hit.num + ' (matched by its events)', 'warn', d.line);
        if (hit) dispOf[hit.num] = d; dispRec.push(rec);
    });
    // preprocessing (Section 4.2): variables of each cut set, seeds, passive events, shortfalls, deduplication, forcing
    var shortfalls = [], cons = [], nIn = cs.length, seen = new Map();
    if (!nIn) this.say('Prevention Analysis: ' + top.label + ' has no cut sets at its truncation (nothing to prevent: the empty set is the only prevention set)', 'warn', n.line);
    cs.forEach(function (x) {
        var V = []; x.events.forEach(function (e) { var ev = evs[e]; if (ev && ev.credited && ev.variable && !never.has(ev.variable) && V.indexOf(ev.variable) < 0) V.push(ev.variable); });
        var d = dispOf[x.num], K0 = d && d.action === 'LEVEL' ? d.level : L;
        var s = V.filter(function (v) { return seeds.has(v); }).length, A = V.filter(function (v) { return !seeds.has(v) && !passive.has(v); }).sort(), P = V.filter(function (v) { return !seeds.has(v) && passive.has(v); }).sort(), K = K0 - s;
        if (K <= 0) return;
        if (!P.length && A.length < K) {
            var nc = x.events.filter(function (e) { return !(evs[e] && evs[e].credited); }).map(function (e) { return { event: e, rule: evs[e] ? evs[e].rule : '' }; });
            shortfalls.push({ num: x.num, canon: x.canon, events: x.events, f: x.f, credited: V.slice(), notCredited: nc, never: x.events.map(function (e) { return evs[e] && evs[e].variable; }).filter(function (v) { return v && never.has(v); }), sh: K - A.length, level: K0, disposition: d ? (d.action === 'ACCEPT' ? 'ACCEPT' : 'LEVEL ' + d.level) : '', reason: d ? d.reason : '', accepted: !!(d && d.action === 'ACCEPT') });
            K = A.length; if (!K) return;
        }
        var key = A.join('\u0001') + '|' + P.join('\u0001') + '|' + K, o = seen.get(key);
        if (o) { if (x.f > o.f) o.f = x.f; return; }
        o = { A: A, P: P, K: K, f: x.f, num: x.num }; seen.set(key, o); cons.push(o);
    });
    var nDedup = cons.length;
    var forced = new Map();
    for (var round = 0; round < 1000; round++) {
        var newly = [];
        cons.forEach(function (k) {
            if (!k.P.length && k.A.length === k.K) k.A.forEach(function (v) { if (!forced.has(v)) { forced.set(v, k.num); newly.push(v); } });
            else if (k.P.length === 1 && k.K > k.A.length && !forced.has(k.P[0])) { forced.set(k.P[0], k.num); newly.push(k.P[0]); }
        });
        if (!newly.length) break;
        var F = new Set(newly), next2 = [];
        cons.forEach(function (k) {
            if (k.P.some(function (v) { return F.has(v); })) return;
            var A2 = k.A.filter(function (v) { return !F.has(v); }), K2 = k.K - (k.A.length - A2.length);
            if (K2 <= 0) return;
            next2.push({ A: A2, P: k.P, K: K2, f: k.f, num: k.num });
        });
        cons = next2;
    }
    var seen2 = new Map(); cons = cons.filter(function (k) { var key = k.A.join('\u0001') + '|' + k.P.join('\u0001') + '|' + k.K; if (seen2.has(key)) return false; seen2.set(key, 1); return true; });
    cons = paAbsorb(cons);
    cons.sort(function (a, b) { return b.f - a.f || a.num - b.num; });
    var mand = Array.from(forced.keys()).sort();
    // solve (Section 4.3): an AND of one K-of-N gate per constraint, by KUREAS-QUANT; the stepwise method if that cannot finish
    // Each variable's probability in the tree is exp(-a x cost), so the engine's most probable minimal cut sets are the lowest-cost
    // prevention sets: from the logic BDD (Rauzy's minimal solutions walked most probable first) they are exact; past the listing
    // limit (LIST ALL LIMIT, default 10,000) the count is "at least" while the lowest-cost sets stay exact.
    var sets = [], exhaustive = true, fallbackM = null, method = '', engineSecs = 0, cap = Math.max(limit, pool, bestN), atLeast = false, qWarn = [], listedAll = true;
    if (!cons.length) sets = [[]];
    else {
        var ix = {}, names = [], gates = { TOP: { type: 'AND', inputs: [] } }, events = {};
        var cbar = 0, nv = 0; varList.forEach(function (q) { cbar += cost(q.id); nv++; }); cbar = nv ? cbar / nv : 1;
        var greedy = new Set(); cons.forEach(function (k) { if (k.P.length && !k.P.some(function (v) { return greedy.has(v); }) && k.K > k.A.length) { greedy.add(k.P[0]); return; } k.A.slice().sort(function (a, b) { return cost(a) - cost(b); }).slice(0, k.K).forEach(function (v) { greedy.add(v); }); });
        var gsum = 0; greedy.forEach(function (v) { gsum += cost(v) / cbar; }); var alpha = Math.min(1, 600 / Math.max(1, gsum));
        var vn = function (v) { if (!ix[v]) { ix[v] = 'V' + (names.length + 1); names.push(v); events[ix[v]] = { model: 'prob', params: { p: Math.exp(-alpha * cost(v) / cbar) } }; } return ix[v]; };
        cons.forEach(function (k, i) {
            var g = 'C' + (i + 1), A = k.A.map(vn), P = k.P.map(vn), sub = null;
            if (k.K <= A.length) { if (k.K === 1) sub = { type: 'OR', inputs: A }; else if (k.K === A.length) sub = { type: 'AND', inputs: A }; else sub = { type: 'KOFN', k: k.K, inputs: A }; }
            if (!P.length) gates[g] = sub;
            else { var ins = P.slice(); if (sub) { gates[g + 'A'] = sub; ins.push(g + 'A'); } gates[g] = { type: 'OR', inputs: ins }; }
            gates.TOP.inputs.push(g);
        });
        var back = {}; names.forEach(function (v) { back[ix[v]] = v; });
        this.progress('Prevention Analysis: solving the prevention tree (' + cons.length + ' K-of-N gates, ' + names.length + ' variables)\u2026');
        var qr = null;
        try { qr = await this.paQuant({ job: 'solve', model: { gates: gates, events: events }, target: 'TOP', options: { truncation: 0, maxCutSets: cap, logicFirstSec: 120, timeBudgetSec: 120 } }, n.line); }
        catch (e) { qr = { failed: String(e && e.message || e) }; }
        if (qr && qr.cutSets && !qr.failed && qr.cutSets.length) {
            engineSecs = qr.secs || 0; method = 'KUREAS-QUANT ' + (qr.engine || '') + (qr.logic ? ' (logic BDD, minimal solutions)' : ' (cut set method)'); qWarn = qr.warnings || [];
            sets = qr.cutSets.map(function (q) { return q.map(function (l) { return back[l]; }).filter(Boolean).sort(); });
            if (qr.trimmed || qr.cutSets.length >= cap) { atLeast = true; listedAll = false;
                if (!qr.logic) { exhaustive = false; this.say('Prevention Analysis: the cut set method kept the ' + cap + ' most probable sets with a raised truncation; the lowest-cost sets may not be exact (not exhaustive)', 'warn', n.line); }
                else this.say('Prevention Analysis: more than ' + cap + ' minimal prevention sets; the ' + cap + ' lowest-cost sets are listed (exact); LIST ALL LIMIT n lists more', 'info', n.line); }
        } else {
            this.say('Prevention Analysis: the prevention tree did not solve within its limits (' + ((qr && qr.failed) || 'no sets') + '); the stepwise method is used (not exhaustive)', 'warn', n.line);
            exhaustive = false; listedAll = false; atLeast = true; fallbackM = 1000; sets = paStepwise(cons, cost, fallbackM); method = 'stepwise (M = ' + fallbackM + ')';
        }
    }
    sets = sets.map(function (q) { return mand.concat(q.filter(function (v) { return !forced.has(v); })).sort(); });
    var setCost = function (q) { return q.reduce(function (a, v) { return a + cost(v); }, 0); };
    var all = sets.map(function (q) { return { vars: q, cost: setCost(q), size: q.length, swim: null, setOnly: null }; });
    all.sort(function (a, b) { return a.cost - b.cost || a.size - b.size || paIdCmp(a.vars, b.vars); });
    // optional groups: with the mandatory set seeded, the variables grouped by the residual constraints they can satisfy
    var inSets = new Set(); all.forEach(function (s) { s.vars.forEach(function (v) { inSets.add(v); }); });
    if (!listedAll) cons.forEach(function (k) { k.A.concat(k.P).forEach(function (v) { inSets.add(v); }); });   // not every set listed: every variable of a residual constraint is optional
    var sig = {}; cons.forEach(function (k, i) { k.A.concat(k.P).forEach(function (v) { (sig[v] = sig[v] || []).push(i); }); });
    var groups = [], gOf = {}, gKey = {};
    Object.keys(sig).sort().forEach(function (v) { if (forced.has(v) || !inSets.has(v)) return; var k = sig[v].join(','); if (gKey[k] === undefined) { gKey[k] = groups.length; groups.push([]); } groups[gKey[k]].push(v); gOf[v] = gKey[k] + 1; });
    // importance of each variable (FV, RAW, SWIM, from the fresh solve) and the set-only value of the pooled sets (Section 5.7, 8.1)
    var qg = paQuantGroups(top, cs, false), probs = {};
    Object.keys(evs).forEach(function (e) { var p0 = evs[e].p; probs[e] = p0 === null || p0 === undefined ? 0 : p0; });
    var credVars = varList.map(function (q) { return q.id; }), poolSets = all.slice(0, pool);
    var failOv = function (keep) { var ov = {}; credVars.forEach(function (id) { if (keep.has(id) || seeds.has(id)) return; vars[id].q.forEach(function (e) { ov[e] = 1; }); }); return ov; };
    var needSetOnly = rank.indexOf('SETONLY') >= 0 ? poolSets : poolSets.slice(0, Math.max(bestN, 10));
    var qv = null;
    if (qg.length) {
        this.progress('Prevention Analysis: importance of ' + credVars.length + ' variables and the set-only value of ' + needSetOnly.length + ' sets…');
        qv = await this.paQuant({ job: 'eval', groups: qg.map(paQG), probs: probs,
            vars: varList.map(function (q) { return { id: q.id, events: q.q }; }), points: needSetOnly.map(function (s) { return failOv(new Set(s.vars)); }) }, n.line);
    }
    var imp = {}; if (qv) qv.vars.forEach(function (m) { imp[m.id] = m; });
    needSetOnly.forEach(function (s, i) { s.setOnly = qv ? qv.points[i] : null; });
    all.forEach(function (s) { s.swim = s.vars.reduce(function (a, v) { return a + ((imp[v] && imp[v].swim) || 0); }, 0); });
    var cmp = function (a, b) {
        for (var i = 0; i < rank.length; i++) {
            var k = rank[i], d = 0;
            if (k === 'COST') d = a.cost - b.cost; else if (k === 'SWIM') d = (b.swim || 0) - (a.swim || 0); else d = (a.setOnly === null ? Infinity : a.setOnly) - (b.setOnly === null ? Infinity : b.setOnly);
            if (Math.abs(d) > 1e-12 * Math.max(1, Math.abs(a.cost), Math.abs(b.cost))) return d;
        }
        return paIdCmp(a.vars, b.vars);
    };
    var ranked = poolSets.slice().sort(cmp).concat(all.slice(pool));
    var best = ranked[0] || { vars: [], cost: 0, size: 0, swim: 0, setOnly: null };
    var bestSet = new Set(best.vars);
    // each variable's status (Section 6.5): seeded, mandatory, optional in the best set, optional, not needed, never
    varList.forEach(function (q) {
        var m = imp[q.id] || {};
        q.fv = m.fv === undefined ? null : m.fv; q.raw = m.raw === undefined ? null : m.raw; q.swim = m.swim === undefined ? null : m.swim; q.cost = cost(q.id);
        q.numarc = (q.fv !== null && q.fv > 0.005) || (q.raw !== null && q.raw > 2);
        q.status = seeds.has(q.id) ? 'seeded' : never.has(q.id) ? 'never' : forced.has(q.id) ? 'mandatory' : bestSet.has(q.id) ? 'best' : gOf[q.id] ? 'optional' : 'notneeded';
        q.group = gOf[q.id] || null; q.forcedBy = forced.has(q.id) ? forced.get(q.id) : null; q.passive = passive.has(q.id);
        q.credited = true; q.rule = q.infos.map(function (e) { return e.rule; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join('; ');
    });
    var notCred = Object.keys(evs).sort().filter(function (e) { return !evs[e].credited; }).map(function (e) { return evs[e]; });
    var open = shortfalls.filter(function (s) { return !s.accepted; }).length;
    var P = { kind: 'prevent', name: letName || null, label: (letName ? letName + ': ' : '') + 'prevention of ' + top.label + ' at level ' + L, spec: top.spec, topLabel: top.label, topKind: top.kind, caseName: top.caseName, caseKey: top.caseKey,
        level: L, grain: grain, credit: R, truncation: top.truncation, truncNum: top.truncNum, nCutSets: nIn, nConstraints: nDedup, nAfter: cons.length, nVars: varList.length, baseline: qv ? qv.P : top.value,
        count: all.length, atLeast: atLeast || !exhaustive, exhaustive: exhaustive, method: method || (cons.length ? '' : 'preprocessing (every constraint forced or satisfied)'), engineSecs: engineSecs, fallbackM: fallbackM,
        sets: ranked, best: best, mandatory: mand, forced: forced, groups: groups, vars: varList, varMap: vars, evs: evs, notCredited: notCred, splits: top.splits.slice(), shortfalls: shortfalls, open: open,
        seeds: Array.from(seeds).sort(), never: Array.from(never).sort(), passive: Array.from(passive).sort(), costs: costs, costOf: costOf, rank: rank, pool: pool, bestN: bestN, listAll: n.listAll, limit: limit,
        cutSets: cs, cons: cons, top: top, dispositions: dispRec, line: n.line, cutSetHash: hash(stable(cs.map(function (x) { return x.canon; }))), modelHash: top.caseKey, quantGroups: qg, probs: probs, imp: imp };
    if (n.listAll && all.length > limit) this.say('Prevention Analysis: LIST ALL: ' + all.length + ' minimal sets is more than LIMIT ' + limit + '; the first ' + limit + ' are listed', 'warn', n.line);
    dispRec.forEach(function (d) { if (!d.matched) self.say('Line ' + d.line + ': DISPOSITION SHORTFALL OF ' + d.of + ' CUTSET ' + (d.cutset !== null ? d.cutset : '"' + d.events + '"') + ' matches no cut set of the analysis', 'warn', d.line);
        else if (!shortfalls.some(function (s) { return s.num === d.num; }) && d.action === 'ACCEPT') self.say('Line ' + d.line + ': DISPOSITION ... CUTSET ' + d.num + ' ACCEPT: that cut set has no shortfall', 'warn', d.line); });
    var info = docInfoSafe(this, top.kind === 'seq' ? 'SEQ' : 'SYS');
    this.prevents.push({ line: n.line, name: letName || null, top: top.label, case: top.caseName, caseKey: top.caseKey, modelHash: info ? info.hash : null, cutSetHash: P.cutSetHash, cutSets: nIn, truncation: top.truncation, level: L, grain: grain,
        credit: { name: R.name, hash: R.hash }, seeds: P.seeds, never: P.never, passive: P.passive, costs: costs, rank: rank, pool: pool, constraintsBefore: nDedup, constraintsAfter: cons.length, variables: varList.length,
        exhaustive: exhaustive, fallbackM: fallbackM, count: all.length, atLeast: P.atLeast, best: best.vars, bestCost: best.cost, mandatory: mand, shortfalls: shortfalls.length, openShortfalls: open, method: P.method,
        outputsHash: hash(stable([ranked.slice(0, bestN).map(function (s) { return s.vars; }), mand, groups, shortfalls.map(function (s) { return [s.num, s.sh, s.disposition]; })])) });
    this.say('Prevention Analysis of ' + top.label + ' at level ' + L + ' (' + grain + ' grain, credit rules ' + R.name + '): ' + nIn + ' cut sets, ' + nDedup + ' constraints after deduplication, ' + cons.length + ' after forcing; ' + varList.length + ' variables; '
        + (P.atLeast ? 'at least ' : '') + all.length + ' minimal prevention set' + (all.length === 1 ? '' : 's') + (exhaustive ? '' : ' (not exhaustive)') + '; ' + mand.length + ' mandatory; best set ' + paSetText(best.vars) + ', cost ' + fmtNum(best.cost)
        + (shortfalls.length ? '; ' + shortfalls.length + ' shortfall' + (shortfalls.length === 1 ? '' : 's') + ' (' + open + ' open)' : ''), 'solve', n.line);
    this.addOutput({ name: 'Prevention Analysis: ' + P.label, type: 'prevention', file: safeFile('Prevention ' + (letName || '') + ' ' + top.label + ' L' + L) + '.json', mime: 'application/json', text: JSON.stringify(paExport(P), null, 1), pa: paView(P), line: n.line });
    return P;
};
function paQG(g) { return { key: g.key, wkey: g.wkey, w: g.w, cutSets: g.cutSets }; }
function docInfoSafe(run, M) { try { return run.host.docInfo ? run.host.docInfo(M) : null; } catch (e) { return null; } }
// the result as data (the output file) and as the Evaluate window's Prevention Analysis panel
function paExport(P) {
    return { format: 'KUREAS-PREVENTION', version: '1', top: P.topLabel, case: P.caseName, level: P.level, grain: P.grain, credit: { name: P.credit.name, rules: P.credit.text }, truncation: P.truncation,
        cutSets: P.nCutSets, constraints: P.nConstraints, constraintsAfter: P.nAfter, variables: P.nVars, count: P.count, atLeast: P.atLeast, exhaustive: P.exhaustive, method: P.method,
        seeds: P.seeds, never: P.never, passive: P.passive, costs: P.costs, rank: P.rank, pool: P.pool, mandatory: P.mandatory.map(function (v) { return { variable: v, forcedBy: P.forced.get(v) }; }),
        optionalGroups: P.groups, best: P.best, sets: P.sets.slice(0, Math.max(P.bestN, P.listAll ? P.limit : 0)).map(function (s) { return { vars: s.vars, cost: s.cost, swim: s.swim, setOnly: s.setOnly }; }),
        variables: P.vars.map(function (q) { return { id: q.id, kind: q.kind, events: q.events, status: q.status, group: q.group, cost: q.cost, fv: q.fv, raw: q.raw, swim: q.swim, numarc: q.numarc, rule: q.rule }; }),
        notCredited: P.notCredited.map(function (e) { return { event: e.name, kind: e.kind, rule: e.rule }; }), shortfalls: P.shortfalls, dispositions: P.dispositions };
}
function paView(P) {   // what the Evaluate window draws (plain data)
    return { label: P.label, top: P.topLabel, case: P.caseName, level: P.level, grain: P.grain, credit: P.credit.name, truncation: P.truncation, cutSets: P.nCutSets, constraints: P.nConstraints, after: P.nAfter, variables: P.nVars,
        count: P.count, atLeast: P.atLeast, exhaustive: P.exhaustive, method: P.method, rank: P.rank, baseline: P.baseline, best: { vars: P.best.vars, cost: P.best.cost, swim: P.best.swim, setOnly: P.best.setOnly, size: P.best.size },
        mandatory: P.mandatory.length, open: P.open, accepted: P.shortfalls.length - P.open,
        rows: P.vars.map(function (q) { return { id: q.id, kind: q.kind, status: q.status, group: q.group, cost: q.cost, fv: q.fv, raw: q.raw, numarc: q.numarc, systems: q.systems, events: q.events, forcedBy: q.forcedBy, description: q.description, rule: q.rule }; })
            .concat(P.notCredited.map(function (e) { return { id: e.name, kind: e.kind, status: e.kind === 'SPLIT' ? 'split' : 'notcredited', group: null, cost: null, fv: null, raw: null, numarc: false, systems: e.systems, events: [e.name], description: e.description, rule: e.rule }; })),
        shortfalls: P.shortfalls.map(function (s) { return { num: s.num, events: s.events.map(function (e) { var ev = P.evs[e]; return { name: e, credited: !!(ev && ev.credited), rule: ev ? ev.rule : '' }; }), sh: s.sh, level: s.level, disposition: s.disposition, reason: s.reason, accepted: s.accepted, f: s.f }; }),
        sets: P.sets.slice(0, P.bestN).map(function (s) { return { vars: s.vars, cost: s.cost, swim: s.swim, setOnly: s.setOnly }; }),
        paths: paPaths(P) };
}
// the success-path view (Section 7.4): each system the best set touches, its HtSW script with the protected SSCs, and the
// unmodeled elements the analyst lists for it with @unmodeled tags (SYSTEM name in the tag's qualifiers)
function paPaths(P) {
    var doc = P.top.doc, prot = new Set(), out = [];
    P.best.vars.concat(P.seeds).forEach(function (id) { var q = P.varMap[id]; if (q) q.sscs.concat(q.members || []).forEach(function (s) { prot.add(s); }); });
    (doc.systems || []).forEach(function (s) {
        var have = (s.sscsInSystem || []).filter(function (x) { return prot.has(x.name); }).map(function (x) { return x.name; }); if (!have.length) return;
        var key = s.acronym || s.name, txt = (P.top.scripts && P.top.scripts[key]) || paTokText(s.systemLogic);
        out.push({ system: key, name: s.name, protected: have, script: txt, unmodeled: [] });
    });
    return out;
}
Run.prototype.checkPrevention = async function (n) {
    var self = this, sv = await this.ev(n.set), P0 = null;
    if (sv && sv.kind === 'varset' && sv.from && this.vars[sv.from] && this.vars[sv.from].kind === 'prevent') P0 = this.vars[sv.from];
    if (!P0 && n.on.what === 'result') { var on0 = await this.ev(n.on.expr); if (on0 && on0.kind === 'prevent') P0 = on0; }
    var c = n.inCase ? this.caseOf(String(await this.ev(n.inCase)), n.line) : (P0 && P0.caseName ? this.caseOf(P0.caseName, n.line) : this.cur);
    var L = n.level ? num(await this.ev(n.level), 'LEVEL', n.line) : P0 ? P0.level : null;
    if (!L) throw WiseError('CHECK PREVENTION of a selection needs LEVEL L (or check a PREVENT result’s set, e.g. P.BEST)', n.line);
    var fo = n.failOthers ? num(await this.ev(n.failOthers), 'FAIL_OTHERS', n.line) : 1.0;
    var baseT = P0 && P0.truncNum ? P0.truncNum : null, rt = n.resTrunc ? num(await this.ev(n.resTrunc), 'RESIDUAL TRUNCATION', n.line) : baseT ? baseT / 100 : null;
    var top = await this.paTop(n.on, c, n.line, rt), R = P0 ? P0.credit : await this.paRules(null, n.line), grain = P0 ? P0.grain : 'EVENT';
    var M = this.paModel(top, R, grain), evs = M.evs, vars = M.vars, varList = M.order.map(function (id) { return vars[id]; });
    var t = paVarTest(sv, top.doc), setIds = varList.filter(function (q) { return t(q); }).map(function (q) { return q.id; });
    var seeds = new Set(P0 ? P0.seeds : []), prot = new Set(setIds.concat(Array.from(seeds)));
    // set-only (Section 8.1): the set's variables at nominal, every other credited variable at FAIL_OTHERS, the rest at nominal
    var cs = paNumber(top), qg = paQuantGroups(top, cs, top.kind === 'seq'), probs = {};
    Object.keys(evs).forEach(function (e) { probs[e] = evs[e].p === null || evs[e].p === undefined ? 0 : evs[e].p; });
    var ov = {}; varList.forEach(function (q) { if (prot.has(q.id)) return; q.q.forEach(function (e) { ov[e] = fo; }); });
    var keys = qg.map(function (g) { return g.key; });
    this.progress('CHECK PREVENTION: set-only quantification…');
    var r = await this.paQuant({ job: 'eval', groups: qg.map(paQG), probs: probs, points: [ov], perGroup: true,
        vars: n.importance ? setIds.map(function (id) { return { id: id, events: vars[id].q }; }) : [] }, n.line);
    var imp = [];
    if (n.importance && setIds.length) {   // importance on the set-only case (Section 9)
        var r2 = await this.paQuant({ job: 'eval', groups: qg.map(paQG), probs: probs, base: ov, vars: setIds.map(function (id) { return { id: id, events: vars[id].q }; }) }, n.line);
        imp = r2.vars.map(function (m) { return { id: m.id, fv: m.fv, rir: m.raw, rrr: m.rrw, swim: m.swim }; }).sort(function (a, b) { return (b.fv || 0) - (a.fv || 0); });
    }
    var base = r.P, so = r.points[0], rows = [];
    var gB = r.groupP || [], gS = (r.pointGroups || [])[0] || [];
    if (top.kind === 'seq') {
        var byIe = {}, byEs = {};
        qg.forEach(function (g, i) { var a = byIe[g.ie] || (byIe[g.ie] = [0, 0]), b = byEs[g.endState] || (byEs[g.endState] = [0, 0]); a[0] += gB[i] || 0; a[1] += gS[i] || 0; b[0] += gB[i] || 0; b[1] += gS[i] || 0; });
        Object.keys(byIe).sort().forEach(function (k) { rows.push({ scope: 'IE', name: k, base: byIe[k][0], setOnly: byIe[k][1] }); });
        Object.keys(byEs).sort().forEach(function (k) { rows.push({ scope: 'End state', name: k, base: byEs[k][0], setOnly: byEs[k][1] }); });
    }
    // residual cut sets (Section 8.2): fewer than L protected credited variables
    var disp = {}; if (P0) P0.shortfalls.forEach(function (s) { disp[up(s.canon)] = s; });
    var residual = [];
    cs.forEach(function (x) {
        var V = []; x.events.forEach(function (e) { var ev = evs[e]; if (ev && ev.credited && ev.variable && V.indexOf(ev.variable) < 0) V.push(ev.variable); });
        var pv = V.filter(function (v) { return prot.has(v); }), passiveHit = P0 && pv.some(function (v) { return P0.passive.indexOf(v) >= 0; }), sf = disp[up(x.canon)];
        var need = sf && /^LEVEL/.test(sf.disposition) ? parseInt(sf.disposition.slice(6), 10) : L;
        if (passiveHit || pv.length >= need) return;
        residual.push({ num: x.num, canon: x.canon, events: x.events, f: x.f, protected: pv, sh: need - pv.length, closers: V.filter(function (v) { return !prot.has(v); }), note: sf ? (sf.accepted ? 'accepted shortfall (DISPOSITION)' : 'shortfall of the analysis') : '' });
    });
    var C = { kind: 'checkprev', label: 'check of ' + paSetText(setIds) + ' on ' + top.label, set: setIds, seeds: Array.from(seeds), level: L, failOthers: fo, resTrunc: top.truncation, top: top.label, baseline: base, setOnly: so, ratio: base > 0 ? so / base : null,
        rows: rows, residual: residual, importance: imp, from: P0 ? P0.name : null, nCutSets: cs.length, line: n.line };
    this.checks.push({ line: n.line, set: setIds, from: C.from, top: top.label, case: top.caseName, failOthers: fo, residualTruncation: top.truncation, baseline: base, setOnly: so, residual: residual.length,
        resultsHash: hash(stable([base, so, rows, residual.map(function (x) { return x.canon; }), imp])) });
    this.say('CHECK PREVENTION ' + paSetText(setIds) + ' on ' + top.label + ': baseline ' + fmtNum(base) + ', set-only ' + fmtNum(so) + ' (others at ' + fmtNum(fo) + ')' + (base > 0 ? ', ratio ' + fmtNum(so / base) : '') + '; '
        + (residual.length ? residual.length + ' residual cut set' + (residual.length === 1 ? '' : 's') + ' below level ' + L : 'no residual cut sets: the set prevents the model to level ' + L) + ' (truncation ' + top.truncation + ')', residual.length ? 'warn' : 'solve', n.line);
    return C;
};
function paField(o, F, line, run) {
    if (o.kind === 'prevent') {
        var m = { COUNT: o.count, EXHAUSTIVE: o.exhaustive, ATLEAST: o.atLeast, LEVEL: o.level, GRAIN: o.grain, SIZE_MIN: o.sets.length ? Math.min.apply(null, o.sets.map(function (s) { return s.size; })) : 0,
            SIZE_MAX: o.sets.length ? Math.max.apply(null, o.sets.map(function (s) { return s.size; })) : 0, COST_BEST: o.best.cost, SWIM_BEST: o.best.swim, SETONLY_BEST: o.best.setOnly, SHORTFALL: o.open, SHORTFALLS: o.shortfalls.length,
            CUTSETS: o.nCutSets, NCUTSETS: o.nCutSets, VARIABLES: o.nVars, BASELINE: o.baseline, CASE: o.caseName || 'project' };
        if (F in m) return m[F];
        if (F === 'BEST') return paVarset((o.name || 'P') + '.BEST', o, o.best.vars);
        if (F === 'MANDATORY') return paVarset((o.name || 'P') + '.MANDATORY', o, o.mandatory);
        if (F === 'OPTIONAL') return paVarset((o.name || 'P') + '.OPTIONAL', o, [].concat.apply([], o.groups));
        if (F === 'SEEDS' || F === 'ALWAYS') return paVarset((o.name || 'P') + '.SEEDS', o, o.seeds);
        if (F === 'NOTCREDITED') { var vs = { kind: 'varset', label: (o.name || 'P') + '.NOTCREDITED', vars: [], events: o.notCredited.map(function (e) { return e.name; }), sscs: [], grain: 'EVENT', from: o.name }; vs.sscs = o.notCredited.map(function (e) { return e.ssc; }).filter(Boolean); return vs; }
        throw WiseError('A PREVENT result has COUNT, EXHAUSTIVE, BEST, SET(k), MANDATORY, OPTIONAL, SIZE_MIN, SIZE_MAX, COST_BEST, SWIM_BEST, SETONLY_BEST, SHORTFALL, NOTCREDITED, BASELINE (not ' + F + ')', line);
    }
    if (o.kind === 'checkprev') {
        var m2 = { BASELINE: o.baseline, SETONLY: o.setOnly, RATIO: o.ratio, RESIDUAL: o.residual.length, EMPTY: !o.residual.length, LEVEL: o.level, FAIL_OTHERS: o.failOthers };
        if (F in m2) return m2[F];
        throw WiseError('A CHECK PREVENTION result has BASELINE, SETONLY, RATIO, RESIDUAL, EMPTY, LEVEL, FAIL_OTHERS (not ' + F + ')', line);
    }
    if (o.kind === 'varset') {
        if (F === 'COUNT' || F === 'SIZE') return o.vars.length || o.events.length;
        if (F === 'IDS' || F === 'VARIABLES') return o.vars.slice();
        if (F === 'EVENTS') return o.events.slice();
        if (F === 'SSCS') return o.sscs.slice();
        throw WiseError('A prevention set has COUNT, VARIABLES, EVENTS, SSCS (not ' + F + ')', line);
    }
    return undefined;
}
function paTableRows(run, s, o, top) {   // TABLE PREVENTION / PREVENTION SETS / SHORTFALL / CHECK
    var cols, rows = [];
    if (s.kind === 'PREVENTION' && s.ofList && s.ofList.length > 1) {   // the INL Appendix B layout: one column per PREVENT result
        var ab = { seeded: 'S', mandatory: 'M', best: 'B', optional: 'O', notneeded: '-', never: 'N', notcredited: 'X', split: '' };
        cols = ['Variable', 'Description'].concat(s.ofList.map(function (p) { return (p.name || 'P') + ' (L' + p.level + ')'; }));
        var ids = [], desc = {};
        s.ofList.forEach(function (p) { p.vars.forEach(function (q) { if (ids.indexOf(q.id) < 0) { ids.push(q.id); desc[q.id] = q.description; } }); });
        ids.sort().forEach(function (id) { rows.push([id, desc[id] || ''].concat(s.ofList.map(function (p) { var q = p.varMap[id]; return q ? ab[q.status] + (q.group ? q.group : '') : (p.evs[id] && !p.evs[id].credited ? 'X' : ''); }))); });
        return { cols: cols, rows: rows, title: 'Prevention sets side by side (S seeded, M mandatory, B in the best set, O optional group n, - not needed, N never, X not credited)' };
    }
    if (s.kind === 'PREVENTION') {
        if (!o || o.kind !== 'prevent') throw WiseError('TABLE PREVENTION OF needs a PREVENT result', s.line);
        cols = ['Variable', 'Kind', 'Credited', 'Rule', 'Status', 'Optional group', 'In best set', 'Cost', 'FV', 'RAW', 'NUMARC 93-01 flag', 'Forced by cut set', 'Events', 'Description'];
        var ord = { seeded: 0, mandatory: 1, best: 2, optional: 3, notneeded: 4, never: 5 };
        o.vars.slice().sort(function (a, b) { return ord[a.status] - ord[b.status] || (a.id < b.id ? -1 : 1); }).forEach(function (q) {
            rows.push([q.id, q.kind, 'yes', q.rule, PA_STATUS[q.status], q.group || '', q.status === 'best' || q.status === 'mandatory' ? 'yes' : '', q.cost, q.fv, q.raw, q.numarc ? 'yes' : '', q.forcedBy || '', q.events.join(', '), q.description]); });
        o.notCredited.forEach(function (e) { rows.push([e.name, e.kind, 'no', e.rule, PA_STATUS[e.kind === 'SPLIT' ? 'split' : 'notcredited'], '', '', '', null, null, '', '', e.name, e.description]); });
        if (top) rows = rows.slice(0, top);
        return { cols: cols, rows: rows, title: 'Prevention Analysis of ' + o.topLabel + ' (level ' + o.level + ')' };
    }
    if (s.kind === 'PREVSETS') {
        if (!o || o.kind !== 'prevent') throw WiseError('TABLE PREVENTION SETS OF needs a PREVENT result', s.line);
        cols = ['Rank', 'Prevention set', 'Size', 'Cost', 'SWIM sum', 'Set-only'];
        o.sets.slice(0, top || o.bestN).forEach(function (st, i) { rows.push([i + 1, paSetText(st.vars), st.size, st.cost, st.swim, st.setOnly]); });
        return { cols: cols, rows: rows, title: 'Prevention sets of ' + o.topLabel + ' (level ' + o.level + ', ranked by ' + o.rank.join(', ') + ')' };
    }
    if (s.kind === 'SHORTFALL') {
        if (!o || o.kind !== 'prevent') throw WiseError('TABLE SHORTFALL OF needs a PREVENT result', s.line);
        cols = ['Cut set', 'Events (credited marked *)', 'Not credited (rule)', 'Level', 'Shortfall', 'Disposition', 'Reason'];
        o.shortfalls.slice().sort(function (a, b) { return (a.accepted ? 1 : 0) - (b.accepted ? 1 : 0) || a.num - b.num; }).slice(0, top || o.shortfalls.length).forEach(function (sf) {
            rows.push([sf.num, sf.events.map(function (e) { return o.evs[e] && o.evs[e].credited ? e + '*' : e; }).join(' * '), sf.notCredited.map(function (x) { return x.event + ' (' + x.rule + ')'; }).join('; '), sf.level, 'SH' + sf.sh, sf.disposition || 'open', sf.reason]); });
        return { cols: cols, rows: rows, title: 'Shortfalls of ' + o.topLabel + ' (level ' + o.level + ')' };
    }
    if (s.kind === 'CHECK') {
        if (!o || o.kind !== 'checkprev') throw WiseError('TABLE CHECK OF needs a CHECK PREVENTION result', s.line);
        cols = ['Item', 'What', 'Baseline', 'Set-only', 'Ratio or closing variables'];
        rows.push(['Total', o.top, o.baseline, o.setOnly, o.ratio]);
        o.rows.forEach(function (r) { rows.push([r.scope, r.name, r.base, r.setOnly, r.base > 0 ? r.setOnly / r.base : null]); });
        o.importance.forEach(function (m) { rows.push(['Importance (set-only)', m.id, m.fv, m.rir, 'RRR ' + fmtNum(m.rrr === null ? Infinity : m.rrr) + ', SWIM ' + fmtNum(m.swim)]); });
        o.residual.slice(0, top || o.residual.length).forEach(function (x) { rows.push(['Residual ' + x.num, x.events.join(' * '), x.f, '', 'SH' + x.sh + ': ' + (x.closers.length ? 'one of ' + x.closers.join(', ') : 'no credited variable can close it') + (x.note ? ' (' + x.note + ')' : '')]); });
        if (!o.residual.length) rows.push(['Residual', 'none', '', '', 'the set prevents the model to level ' + o.level + ' (truncation ' + o.resTrunc + ')']);
        return { cols: cols, rows: rows, title: 'Check of ' + paSetText(o.set) + ' on ' + o.top + ' (others at ' + fmtNum(o.failOthers) + ')' };
    }
    return null;
}
function plotPrevention(title, o) {   // mandatory / optional / not needed / not credited per system (stacked bars)
    var K = [['mandatory', 'Mandatory', PA_COLOR.mandatory], ['best', 'Optional, chosen', PA_COLOR.best], ['optional', 'Optional', '#facc15'], ['notneeded', 'Not needed', PA_COLOR.notneeded], ['notcredited', 'Not credited', '#9ca3af']];
    var by = {}, order = [];
    var add = function (sys, st) { if (!by[sys]) { by[sys] = {}; order.push(sys); } by[sys][st] = (by[sys][st] || 0) + 1; };
    o.vars.forEach(function (q) { var st = q.status === 'seeded' ? 'mandatory' : q.status === 'never' ? 'notcredited' : q.status; (q.systems.length ? q.systems : [q.kind === 'IE' ? 'Initiating events' : q.kind === 'CCF' ? 'CCF' : '(none)']).forEach(function (s) { add(s, st); }); });
    o.notCredited.forEach(function (e) { if (e.kind === 'SPLIT') return; (e.systems.length ? e.systems : [e.kind === 'IE' ? 'Initiating events' : '(none)']).forEach(function (s) { add(s, 'notcredited'); }); });
    order.sort();
    var W = 860, rowH = 22, H = 70 + order.length * rowH + 40, x0 = 180, x1 = W - 30, mx = Math.max(1, Math.max.apply(null, order.map(function (s) { return K.reduce(function (a, k) { return a + (by[s][k[0]] || 0); }, 0); })));
    var out = svgOpen(W, H, title), sc = function (v) { return x0 + (x1 - x0) * v / mx; };   // svgOpen draws the title
    order.forEach(function (s, i) {
        var y = 44 + i * rowH, acc = 0;
        out.push('<text x="' + (x0 - 6) + '" y="' + (y + 14) + '" text-anchor="end" font-size="11">' + xe(s) + '</text>');
        K.forEach(function (k) { var v = by[s][k[0]] || 0; if (!v) return; out.push('<rect x="' + sx(sc(acc)) + '" y="' + y + '" width="' + sx(sc(acc + v) - sc(acc)) + '" height="' + (rowH - 6) + '" fill="' + k[2] + '" stroke="#fff"><title>' + xe(s + ': ' + v + ' ' + k[1].toLowerCase()) + '</title></rect>'); if (sc(acc + v) - sc(acc) > 16) out.push('<text x="' + sx((sc(acc) + sc(acc + v)) / 2) + '" y="' + (y + 12) + '" text-anchor="middle" font-size="10">' + v + '</text>'); acc += v; });
    });
    var ly = 44 + order.length * rowH + 14; K.forEach(function (k, i) { var lx = x0 + i * 130; out.push('<rect x="' + lx + '" y="' + (ly - 9) + '" width="10" height="10" fill="' + k[2] + '"/><text x="' + (lx + 14) + '" y="' + ly + '" font-size="11">' + k[1] + '</text>'); });
    out.push('</svg>'); return out.join('');
}
function paSscColors(o) {   // SNAPSHOT 3D COLOR PREVENTION: each SSC by the strongest status of its variables
    var rankS = { mandatory: 6, seeded: 6, best: 5, optional: 4, notneeded: 3, never: 2, notcredited: 1 }, col = {}, st = {};
    var put = function (s, k) { if (!s) return; if (!st[s] || rankS[k] > rankS[st[s]]) st[s] = k; };
    o.vars.forEach(function (q) { q.sscs.forEach(function (s) { put(s, q.status); }); });
    o.notCredited.forEach(function (e) { put(e.ssc, 'notcredited'); });
    Object.keys(st).forEach(function (s) { col[s] = PA_COLOR[st[s] === 'seeded' ? 'mandatory' : st[s]]; });
    return { colors: col, legend: [['Mandatory', PA_COLOR.mandatory], ['Optional, in the best set', PA_COLOR.best], ['Optional', PA_COLOR.optional], ['Not needed', PA_COLOR.notneeded], ['Not credited', PA_COLOR.notcredited]] };
}
// the Evaluation Report's Prevention Analysis section: method, inputs, credit rules, results, shortfalls and dispositions, checks,
// and the success-path checklist (@unmodeled tags)
Run.prototype.paReport = function (rec, cell) {
    var self = this, items = [], Ps = [], Cs = [];
    Object.keys(this.vars).forEach(function (k) { var v = self.vars[k]; if (v && v.kind === 'prevent' && Ps.indexOf(v) < 0) Ps.push(v); if (v && v.kind === 'checkprev' && Cs.indexOf(v) < 0) Cs.push(v); });
    if (!this.prevents.length) return null;
    items.push({ p: 'Top Event Prevention Analysis finds the collections of events which, if made reliable, prevent every minimal cut set of the top event to level L (at least L protected credited variables in every cut set; a level-L set tolerates L - 1 failures among them). The prevention function, an AND of one K-of-N condition per cut set, was solved by KUREAS-QUANT on cut sets solved fresh from the case’s model when the evaluation ran; its minimal solutions are the minimal prevention sets.' });
    Ps.sort(function (a, b) { return a.line - b.line; }).forEach(function (P) {
        items.push({ p: (P.name ? P.name + ': ' : '') + 'prevention of ' + P.topLabel + (P.caseName ? ' (case ' + P.caseName + ')' : '') + ', line ' + P.line });
        items.push({ kv: [['Level', String(P.level)], ['Grain', P.grain], ['Cut sets (fresh solve)', P.nCutSets + ' at truncation ' + P.truncation + ', list hash ' + P.cutSetHash], ['Constraints', P.nConstraints + ' after deduplication, ' + P.nAfter + ' after forcing'],
            ['Credit rules', P.credit.name + ' (hash ' + P.credit.hash + ')'], ['Seeded (ALWAYS)', P.seeds.join(', ') || 'none'], ['Never protected', P.never.join(', ') || 'none'], ['Passive', P.passive.join(', ') || 'none'],
            ['Treatment cost', P.costs.length ? P.costs.map(function (c) { return c.sel + ' = ' + fmtNum(c.value); }).join('; ') + ' (others 1)' : '1 for every variable'], ['Ranking', 'RANK BY ' + P.rank.join(', ') + ', POOL ' + P.pool],
            ['Minimal prevention sets', (P.atLeast ? 'at least ' : '') + P.count + (P.exhaustive ? ' (exhaustive)' : ' (not exhaustive: ' + P.method + ')')], ['Mandatory', P.mandatory.join(', ') || 'none'],
            ['Optional groups', P.groups.map(function (g, i) { return (i + 1) + ': ' + g.join(' or '); }).join('; ') || 'none'], ['Best set', paSetText(P.best.vars) + ', cost ' + fmtNum(P.best.cost) + ', SWIM sum ' + fmtNum(P.best.swim || 0) + (P.best.setOnly !== null ? ', set-only ' + fmtNum(P.best.setOnly) : '')],
            ['Shortfalls', P.shortfalls.length + ' (' + P.open + ' open, ' + (P.shortfalls.length - P.open) + ' accepted)']] });
        items.push({ code: P.credit.text });
        var hi = P.vars.filter(function (q) { return q.status === 'mandatory' && !q.numarc; });
        if (hi.length) items.push({ p: 'Mandatory variables that the NUMARC 93-01 importance screen (FV > 0.005 or RAW > 2) would not flag: ' + hi.map(function (q) { return q.id; }).join(', ') + '.' });
        if (P.dispositions.length) items.push({ table: { cols: ['Line', 'Cut set', 'Disposition', 'Reason', 'Matched'], rows: P.dispositions.map(function (d) { return [d.line, d.num !== null ? d.num + ' (' + d.canonical + ')' : (d.cutset !== null ? d.cutset : d.events), d.action === 'LEVEL' ? 'LEVEL ' + d.level : 'ACCEPT', d.reason, d.matched ? 'yes' : 'NO'];
        }) } });
        var paths = paPaths(P), tags = (rec.tags || []).filter(function (t) { return t.tag === 'unmodeled'; });
        if (paths.length) {
            items.push({ p: 'Success paths of the best set: the systems it touches and the SSCs it protects; the unmodeled elements each credited path needs (@unmodeled tags in the script).' });
            items.push({ table: { cols: ['System', 'Protected SSCs', 'Unmodeled elements (@unmodeled)'], rows: paths.map(function (pt) { var tg = tags.filter(function (t) { return !t.qualifiers || up(t.qualifiers).indexOf(up(pt.system)) >= 0 || up(t.qualifiers).indexOf(up(pt.name)) >= 0; }); return [pt.system, pt.protected.join(', '), tg.map(function (t) { return t.text; }).join('; ') || 'none listed']; }) } });
        }
    });
    Cs.sort(function (a, b) { return a.line - b.line; }).forEach(function (C) {
        items.push({ p: 'CHECK PREVENTION (line ' + C.line + '): ' + C.label + ', other credited variables at ' + fmtNum(C.failOthers) + ', residual truncation ' + C.resTrunc + ': baseline ' + cell(C.baseline) + ', set-only ' + cell(C.setOnly) + (C.ratio !== null ? ' (ratio ' + cell(C.ratio) + ')' : '') + '; ' + (C.residual.length ? C.residual.length + ' residual cut sets below level ' + C.level : 'no residual cut sets') + '.' });
    });
    return { h: 'Prevention Analysis', items: items };
};

// ---------------------------------------------------------------------------------------------------------------- tables and reports
function csvCell(v) { var s = v === null || v === undefined ? '' : typeof v === 'number' ? String(v) : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function safeFile(s) { return String(s || 'output').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/[. ]+$/, '').trim() || 'output'; }
Run.prototype.addOutput = function (o) {
    o.hash = hash(o.hashText != null ? o.hashText : o.text); delete o.hashText;
    o.bytes = o.blob ? o.blob.size : o.text.length;
    var base = o.file, k = 2; while (this.outputs.some(function (x) { return x.file === o.file; })) o.file = base.replace(/(\.[A-Za-z0-9]+)?$/, ' (' + (k++) + ')$1');
    this.outputs.push(o);
    if (this.contentCur && o.video) {   // 0.4.3: a video in CONTENT: its worst picture and its table
        o.inContent = this.contentCur.name;
        this.contentCur.items.push({ h3: o.name });
        if (o.video.img) this.contentCur.items.push({ img: o.video.img, file: o.file.replace(/\.html$/, '.jpg'), title: o.name + ' at ' + o.video.worst });
        this.contentCur.items.push({ table: o.video.table });
    }
    if (this.contentCur && (o.type === 'table' || o.type === 'plot' || o.type === 'image')) {   // 0.4.2: made inside CONTENT: part of it
        var F = this.host.fmt || fmtNum, cell = function (v) { return v === null || v === undefined ? '' : typeof v === 'number' ? (Number.isInteger(v) && Math.abs(v) < 1e6 ? String(v) : F(v)) : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v); };
        o.inContent = this.contentCur.name;
        if (o.type === 'table') this.contentCur.items.push({ h3: o.table.title }, { table: wiseDropBlankCols({ cols: o.table.cols, rows: o.table.rows.map(function (r) { return r.map(cell); }) }) });
        else if (o.type === 'plot') this.contentCur.items.push({ svg: o.svg, file: o.file, title: o.name });
        else this.contentCur.items.push({ img: o.dataUrl, file: o.file, title: o.name });
    }
    return o;
};
// KUREAS-WISE 0.4.3: VIDEO 3D OF a schedule result -- the player page (one self-contained HTML file). The picture of the 3D model for each
// configuration of the schedule (SSCs white to red by probability, out of service at 1), a slider over the calendar under a timeline
// (the facility-level values as lines, the out-of-service windows as bars), the list of what is out of service, the operating state
// and the values at that moment against the baseline; Play, step to the previous/next change, and a WebM recording of the run.
function videoHtml(D) {
    var json = JSON.stringify(D).replace(/</g, '\\u003c');
    var css = 'html,body{margin:0;height:100%;background:#0f172a;color:#e5e7eb;font-family:system-ui,Segoe UI,Arial,sans-serif}'
        + '#app{display:flex;flex-direction:column;height:100%;min-height:520px}'
        + '#top{display:flex;align-items:baseline;gap:12px;padding:8px 14px;background:#111827;border-bottom:1px solid #1f2937}#top b{font-size:15px}#top span{font-size:12px;color:#9ca3af}'
        + '#mid{flex:1;display:flex;min-height:0}#stage{flex:1;position:relative;display:flex;align-items:center;justify-content:center;background:#0b1220;min-width:0}'
        + '#stage img{max-width:100%;max-height:100%;object-fit:contain;display:block}'
        + '#legend{position:absolute;right:10px;bottom:10px;background:rgba(255,255,255,.9);color:#374151;border-radius:6px;padding:6px 10px;font-size:11px}'
        + '#legend .bar{width:200px;height:10px;background:linear-gradient(90deg,#fff,#dc2626);border:1px solid #9ca3af;margin:3px 0}#legend .ends{display:flex;justify-content:space-between}'
        + '#clock{position:absolute;left:10px;top:10px;background:rgba(17,24,39,.85);border-radius:6px;padding:6px 10px;font:600 15px Consolas,Menlo,monospace}'
        + '#side{width:330px;flex-shrink:0;overflow:auto;background:#111827;border-left:1px solid #1f2937;padding:10px 12px;font-size:12.5px}'
        + '#side h4{margin:12px 0 6px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#9ca3af}'
        + '.card{border:1px solid #374151;border-radius:6px;padding:7px 9px;margin-bottom:7px}.card .nm{font-weight:600;display:flex;gap:6px;align-items:center}.card .sw{width:10px;height:10px;border-radius:2px;flex-shrink:0}'
        + '.card .v{font:600 18px Consolas,Menlo,monospace;margin-top:3px}.card .s{color:#9ca3af;font-size:11.5px;margin-top:2px}.up{color:#f87171}.mid{color:#fbbf24}.ok{color:#4ade80}'
        + '.oos{border-left:3px solid #f59e0b;padding:3px 7px;margin-bottom:4px;background:rgba(245,158,11,.08)}.oos .s{color:#9ca3af;font-size:11px}.none{color:#6b7280;font-style:italic}'
        + '#bot{background:#111827;border-top:1px solid #1f2937;padding:6px 14px 10px}#ctl{display:flex;align-items:center;gap:6px;margin-bottom:4px;font-size:12px}'
        + 'button,select{background:#1f2937;color:#e5e7eb;border:1px solid #374151;border-radius:5px;padding:3px 9px;font-size:12px;cursor:pointer}button:hover{background:#374151}'
        + '#tl{display:block;width:100%}#slider{width:100%;margin:0;accent-color:#ef4444}#msg{color:#9ca3af;margin-left:auto}';
    var js = [
        'var D=JSON.parse(document.getElementById("d").textContent),IV=D.intervals,T0=D.from,T1=D.to,t=T0,playing=false,raf=0,last=0;',
        'var COL=["#ef4444","#3b82f6","#22c55e","#eab308","#a855f7","#14b8a6"];',
        'function $(i){return document.getElementById(i);}',
        'function z(x){return String(x).padStart(2,"0");}',
        'function fd(ms){var d=new Date(ms);return d.getUTCFullYear()+"-"+z(d.getUTCMonth()+1)+"-"+z(d.getUTCDate())+" "+z(d.getUTCHours())+":"+z(d.getUTCMinutes());}',
        'function fn(v){if(v==null||!isFinite(v))return "\\u2014";if(v===0)return "0";return v.toExponential(2).replace("e","E").replace("E+","E");}',
        'function ivAt(x){for(var i=0;i<IV.length;i++)if(x<IV[i].b||i===IV.length-1)return i;return IV.length-1;}',
        'function esc(s){return String(s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;","\\"":"&quot;"}[c];});}',
        // the side panel for interval i
        'function side(i){var iv=IV[i],h="";',
        ' h+="<h4>"+(D.metrics.length?"Facility level":"")+"</h4>";',
        ' D.metrics.forEach(function(m,j){var v=m.vals[i],b=m.base[i],r=b>0&&v!=null?v/b:null,cl=r==null?"":r<=1.05?"ok":r<=10?"mid":"up";',
        '  h+="<div class=card><div class=nm><span class=sw style=\\"background:"+COL[j%COL.length]+"\\"></span>"+esc(m.label)+"</div><div class=v>"+fn(v)+" <span style=\\"font-size:11px;color:#9ca3af\\">"+esc(m.unit)+"</span></div>"',
        '   +"<div class=s>baseline "+fn(b)+(r==null?"":" \\u00b7 <span class="+cl+">\\u00d7"+(r>=100?r.toExponential(1).replace("e+","E"):r.toFixed(r<10?2:1))+"</span>")+" \\u00b7 peak "+fn(m.peak)+"</div></div>";});',
        ' h+="<h4>Out of service ("+iv.oos.length+")</h4>";',
        ' if(!iv.oos.length)h+="<div class=none>Nothing out of service</div>";',
        ' iv.oos.forEach(function(k){var w=D.windows[k];h+="<div class=oos><div>"+esc(w.label)+"</div><div class=s>"+fd(w.from)+" \\u2192 "+fd(w.to)+(w.ssc?" \\u00b7 "+w.ssc+" SSC"+(w.ssc===1?"":"s")+" at P = 1":"")+"</div></div>";});',
        ' h+="<h4>Operating state</h4><div>"+(iv.modes.length?iv.modes.map(esc).join("<br>"):"<span class=none>As the project</span>")+"</div>";',
        ' h+="<h4>This configuration</h4><div class=s style=\\"color:#9ca3af\\">"+fd(iv.a)+" \\u2192 "+fd(iv.b)+" ("+((iv.b-iv.a)/3600000).toFixed(1)+" h)</div>";',
        ' $("side").innerHTML=h;}',
        // the timeline: the values as lines (log scale), the windows as bars, the cursor
        'function X(x,W){return 8+(W-16)*(x-T0)/(T1-T0);}',
        'function tl(){var svg=$("tl"),W=svg.clientWidth||900,nW=Math.min(D.windows.length,10),H=64+12*nW+18,s="";svg.setAttribute("height",H);svg.setAttribute("viewBox","0 0 "+W+" "+H);',
        ' D.metrics.forEach(function(m,j){var pos=m.vals.concat(m.base).filter(function(v){return v>0;});if(!pos.length)return;var lo=Math.log10(Math.min.apply(null,pos)),hi=Math.log10(Math.max.apply(null,pos));var flat=hi-lo<0.05;',
        '  var Y=function(v){return flat?10+8*j:v>0?6+52*(1-(Math.log10(v)-lo)/(hi-lo)):58;},p="";IV.forEach(function(iv,i){var y=Y(m.vals[i]);p+=(i?"L":"M")+X(iv.a,W).toFixed(1)+" "+y.toFixed(1)+"L"+X(iv.b,W).toFixed(1)+" "+y.toFixed(1);});',
        '  s+="<path d=\\""+p+"\\" fill=none stroke=\\""+COL[j%COL.length]+"\\" stroke-width=2><title>"+esc(m.label)+"</title></path>";});',
        ' s+="<line x1=8 x2="+(W-8)+" y1=60 y2=60 stroke=#374151 />";',
        ' D.windows.slice(0,nW).forEach(function(w,k){var y=66+12*k;s+="<rect x="+X(w.from,W).toFixed(1)+" y="+y+" width="+Math.max(2,X(w.to,W)-X(w.from,W)).toFixed(1)+" height=8 rx=2 fill=#f59e0b><title>"+esc(w.label)+": "+fd(w.from)+" to "+fd(w.to)+"</title></rect>";});',
        ' if(D.windows.length>nW)s+="<text x=10 y="+(66+12*nW+8)+" fill=#9ca3af font-size=10>+"+(D.windows.length-nW)+" more windows</text>";',
        ' var y0=H-6;s+="<text x=8 y="+y0+" fill=#9ca3af font-size=10>"+fd(T0).slice(0,10)+"</text><text x="+(W-8)+" y="+y0+" fill=#9ca3af font-size=10 text-anchor=end>"+fd(T1).slice(0,10)+"</text>";',
        ' s+="<line id=cur x1=0 x2=0 y1=0 y2="+(H-14)+" stroke=#fff stroke-width=1.5 />";svg.innerHTML=s;cur();}',
        'function cur(){var c=document.getElementById("cur"),W=$("tl").clientWidth||900;if(c){var x=X(t,W);c.setAttribute("x1",x);c.setAttribute("x2",x);}}',
        'var shown=-1;function show(x,from){t=Math.max(T0,Math.min(T1,x));var i=ivAt(t),iv=IV[i];$("clock").textContent=fd(t);',
        ' if(i!==shown){shown=i;$("pic").src=D.images[iv.img];side(i);}',
        ' if(from!=="slider")$("slider").value=Math.round(10000*(t-T0)/(T1-T0));cur();}',
        'function step(d){var i=ivAt(t),j=Math.max(0,Math.min(IV.length-1,i+d));show(IV[j].a+1);}',
        'function tick(ts){if(!playing)return;var dt=last?Math.min(100,ts-last):16;last=ts;show(t+(T1-T0)*dt/(1000*+$("speed").value));if(t>=T1){play(false);return;}raf=requestAnimationFrame(tick);}',
        'function play(on){playing=on===undefined?!playing:on;$("play").textContent=playing?"\\u275a\\u275a Pause":"\\u25b6 Play";if(playing){if(t>=T1)t=T0;last=0;raf=requestAnimationFrame(tick);}else cancelAnimationFrame(raf);}',
        // a WebM of the run: one frame per configuration, held for its share of the calendar (0.7 to 3 s)
        'function rec(){var C=document.createElement("canvas");C.width=1280;C.height=720;var g=C.getContext("2d");if(!C.captureStream||typeof MediaRecorder==="undefined"){$("msg").textContent="This browser cannot record a video";return;}',
        ' var mt=["video/webm;codecs=vp9","video/webm;codecs=vp8","video/webm"].filter(function(x){return MediaRecorder.isTypeSupported(x);})[0];var st=C.captureStream(30),mr=new MediaRecorder(st,mt?{mimeType:mt,videoBitsPerSecond:4e6}:{}),ch=[];',
        ' mr.ondataavailable=function(e){if(e.data&&e.data.size)ch.push(e.data);};mr.onstop=function(){var b=new Blob(ch,{type:"video/webm"}),a=document.createElement("a");a.href=URL.createObjectURL(b);a.download=(D.file||"video")+".webm";document.body.appendChild(a);a.click();a.remove();$("msg").textContent="Saved "+a.download+" ("+Math.round(b.size/1024)+" kB)";};',
        ' var imgs={};Object.keys(D.images).forEach(function(k){var im=new Image();im.src=D.images[k];imgs[k]=im;});',
        ' function draw(i,x){var iv=IV[i];g.fillStyle="#0f172a";g.fillRect(0,0,1280,720);var im=imgs[iv.img],w=900,h=im.naturalHeight?900*im.naturalHeight/im.naturalWidth:560;if(h>600){h=600;w=600*im.naturalWidth/im.naturalHeight;}g.drawImage(im,0,40,w,h);',
        '  g.fillStyle="#e5e7eb";g.font="600 18px Segoe UI,Arial";g.fillText(D.title,14,27);g.font="600 20px Consolas,monospace";g.fillText(fd(x),14,40+h+30);',
        '  var y=60;g.font="600 13px Segoe UI,Arial";D.metrics.forEach(function(m,j){g.fillStyle=COL[j%COL.length];g.fillRect(916,y-11,10,10);g.fillStyle="#e5e7eb";g.fillText(m.label,932,y);g.font="600 20px Consolas,monospace";g.fillText(fn(m.vals[i])+" "+m.unit,916,y+24);g.font="12px Segoe UI,Arial";g.fillStyle="#9ca3af";var b=m.base[i];g.fillText("baseline "+fn(b)+(b>0?"  \\u00d7"+(m.vals[i]/b).toFixed(2):""),916,y+42);g.font="600 13px Segoe UI,Arial";y+=62;});',
        '  g.fillStyle="#9ca3af";g.font="600 12px Segoe UI,Arial";g.fillText("OUT OF SERVICE ("+iv.oos.length+")",916,y+6);g.font="12px Segoe UI,Arial";g.fillStyle="#fbbf24";iv.oos.slice(0,12).forEach(function(k,n){g.fillText(D.windows[k].label.slice(0,48),916,y+26+17*n);});if(!iv.oos.length){g.fillStyle="#6b7280";g.fillText("Nothing out of service",916,y+26);}',
        '  var ty=690;g.strokeStyle="#374151";g.beginPath();g.moveTo(14,ty);g.lineTo(1266,ty);g.stroke();D.windows.forEach(function(w){g.fillStyle="#f59e0b";g.fillRect(14+1252*(w.from-T0)/(T1-T0),ty-8,Math.max(2,1252*(w.to-w.from)/(T1-T0)),6);});g.fillStyle="#fff";g.fillRect(14+1252*(x-T0)/(T1-T0)-1,ty-16,3,22);}',
        ' play(false);$("msg").textContent="Recording\\u2026";mr.start(250);var i=0,t0=performance.now(),hold=function(k){return Math.max(700,Math.min(3000,20000*(IV[k].b-IV[k].a)/(T1-T0)));};',
        ' (function f(now){var e=now-t0;if(e>hold(i)){i++;t0=now;}if(i>=IV.length){setTimeout(function(){mr.stop();},300);return;}var iv=IV[i];draw(i,iv.a+(iv.b-iv.a)*Math.min(1,e/hold(i)));$("msg").textContent="Recording "+(i+1)+" of "+IV.length+"\\u2026";requestAnimationFrame(f);})(performance.now());}',
        '$("slider").addEventListener("input",function(e){play(false);show(T0+(T1-T0)*e.target.value/10000,"slider");});',
        '$("play").onclick=function(){play();};$("prev").onclick=function(){play(false);step(-1);};$("next").onclick=function(){play(false);step(1);};$("rec").onclick=rec;',
        'document.addEventListener("keydown",function(e){if(e.key==="ArrowRight"){step(1);e.preventDefault();}else if(e.key==="ArrowLeft"){step(-1);e.preventDefault();}else if(e.key===" "){play();e.preventDefault();}});',
        'window.addEventListener("resize",tl);',
        '$("lo").textContent="1E"+D.lo;$("hi").textContent=D.hi?"1E"+D.hi:"1";tl();show(T0);'
    ].join('\n');
    return '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>' + hEsc(D.title) + '</title><style>' + css + '</style></head><body><div id="app">'
        + '<div id="top"><b>' + hEsc(D.title) + '</b><span>' + hEsc(D.sub || '') + '</span></div>'
        + '<div id="mid"><div id="stage"><img id="pic" alt="3D model"><div id="clock"></div><div id="legend">SSC probability (log) \u00b7 out of service at 1<div class="bar"></div><div class="ends"><span id="lo"></span><span id="hi"></span></div></div></div><div id="side"></div></div>'
        + '<div id="bot"><div id="ctl"><button id="prev" title="The previous change (\u2190)">\u23ee</button><button id="play" title="Play (space)">\u25b6 Play</button><button id="next" title="The next change (\u2192)">\u23ed</button>'
        + '<select id="speed" title="How long the whole calendar takes to play"><option value="60">1 min</option><option value="30" selected>30 s</option><option value="10">10 s</option></select>'
        + '<button id="rec" title="Save the run as a WebM video (one picture per configuration)">\u2b07 Video (WebM)</button><span id="msg">' + hEsc(D.note || '') + '</span></div>'
        + '<svg id="tl" xmlns="http://www.w3.org/2000/svg"></svg><input id="slider" type="range" min="0" max="10000" step="1" value="0" title="Move through the calendar"></div></div>'
        + '<script id="d" type="application/json">' + json + '<\/script><script>' + js + '<\/script></body></html>';
}

// 0.4.3: VIDEO 3D OF SR: one picture of the 3D model per configuration of the schedule (the SSCs out of service at P = 1, the others at
// their probability, on one colour scale), and the values of the facility at each moment: METRIC GROUPS (the schedule's groups: the
// frequency of their negative end states) and METRIC SYSTEMS (each system's unavailability, solved in each configuration)
Run.prototype.video = async function (s) {
    s = Object.assign({}, s, { title: await this.strOf(s.title), file: await this.strOf(s.file) });
    if (!this.host.video) throw WiseError('VIDEO 3D needs KUREAS-PROJECT (the 3D engine)', s.line);
    var sr = await this.ev(s.of), self = this;
    if (!sr || sr.kind !== 'schedule') throw WiseError('VIDEO 3D OF needs a SOLVE SCHEDULE result (LET SR = SOLVE SCHEDULE "Plan"; VIDEO 3D OF SR;)', s.line);
    var S = this.schedules.get(sr.name), c0 = sr.case ? this.caseOf(sr.case, s.line) : null, B0 = this.build(c0), doc = B0.sysDoc || this.baseDoc('SYS');
    var sys = s.systems.map(function (k) { var x = findSystem(doc, k); if (!x) throw WiseError('VIDEO 3D: the model has no system ' + k, s.line); return x.id; });
    var title = s.title || 'Schedule "' + sr.name + '" in 3D' + (sr.case ? ' (case ' + sr.case + ')' : '');
    // what each window takes out: its SSCs (a system: every SSC of it)
    var byI = {}, wins = [], wIdx = {};
    S.items.forEach(function (it) { if (it.k !== 'oos') return; byI[it.i] = it; });
    var namesOf = function (it) { if (it._names) return it._names; var nm = it.sys ? [].concat.apply([], it.sys.map(function (k) { var y = findSystem(doc, k); return y ? (y.sscsInSystem || []).map(function (c) { return c.name; }) : []; })) : it.sel.fn(doc); it._names = nm; return nm; };
    Object.keys(byI).map(Number).sort(function (a, b) { return byI[a].from - byI[b].from || a - b; }).forEach(function (i) { var it = byI[i]; wIdx[i] = wins.length; wins.push({ label: it.label, from: it.from, to: it.to, reason: it.reason || '', ssc: namesOf(it).length }); });
    var oosKey = function (key) { return String(key).split('|')[0]; }, oosOf = function (ok) { return ok.split(',').filter(Boolean).map(Number).filter(function (i) { return byI[i]; }); };
    var okeys = []; sr.intervals.forEach(function (iv) { var k = oosKey(iv.key); if (okeys.indexOf(k) < 0) okeys.push(k); });
    if (okeys.length > 120) throw WiseError('VIDEO 3D: the schedule has ' + okeys.length + ' configurations of SSCs out of service (at most 120 pictures)', s.line);
    this.progress('Video "' + title + '": SSC probabilities\u2026');
    var r0 = await this.host.solve('SYS', { doc: doc, systems: [], scripts: B0.scripts, redefine: B0.redefine, settings: B0.settings, sscProbs: true });
    if (r0.error) throw WiseError('KUREAS-SYS: ' + r0.error, s.line);
    var probs0 = r0.sscProbs || {};
    var frames = okeys.map(function (ok) { var p = Object.assign({}, probs0), out = []; oosOf(ok).forEach(function (i) { namesOf(byI[i]).forEach(function (nm) { p[nm] = 1; if (out.indexOf(nm) < 0) out.push(nm); }); }); return { key: ok, probs: p, out: out }; });
    // the facility-level values
    var metrics = [], mg = s.groups || (s.msys ? [] : sr.groups);
    mg.forEach(function (g) {
        var gg = sr.groups.find(function (x) { return up(x) === up(g); });
        if (!gg) throw WiseError('VIDEO 3D: the schedule result has no group "' + g + '" (groups: ' + sr.groups.join(', ') + ')', s.line);
        var vals = sr.intervals.map(function (iv) { return iv.f[gg]; }), base = sr.intervals.map(function (iv) { return ((sr.baseByFos || {})[iv.mk || ''] || sr.base)[gg]; });
        metrics.push({ label: gg + ' (negative end states)', name: gg, kind: 'group', unit: '/yr', vals: vals, base: base });
    });
    if (s.msys && s.msys.length) {
        var ids = s.msys.map(function (k) { var x = findSystem(doc, k); if (!x) throw WiseError('VIDEO 3D METRIC SYSTEMS: the model has no system ' + k, s.line); return x; });
        var qBy = {}, keyOf = {};   // the configuration solved for each set of SSCs out of service (the operating state does not change a system)
        sr.intervals.forEach(function (iv) { var ok = oosKey(iv.key); if (!keyOf[ok]) keyOf[ok] = iv.key; });
        var todo = [''].concat(okeys.filter(function (x) { return x; }));
        for (var q = 0; q < todo.length; q++) {
            var ok = todo[q], tc = ok ? (sr.cases || {})[keyOf[ok]] : null;
            this.progress('Video "' + title + '": systems in configuration ' + (q + 1) + ' of ' + todo.length + '\u2026');
            var B = tc ? this.build(tc) : B0, ck = 'VQ|' + B.key + '|' + ids.map(function (x) { return x.id; }).join(','), hitQ = this.cache.get(ck);
            if (!hitQ) {
                var rq = await this.host.solve('SYS', { doc: B.sysDoc || doc, systems: ids.map(function (x) { return x.id; }), scripts: B.scripts, redefine: B.redefine, settings: B.settings, keep: 1 });
                if (rq.error) throw WiseError('KUREAS-SYS: ' + rq.error, s.line);
                hitQ = {}; (rq.results || []).forEach(function (x) { hitQ[x.id] = x.Q; }); this.cache.set(ck, hitQ);
            }
            qBy[ok] = hitQ;
        }
        ids.forEach(function (x) {
            var vals = sr.intervals.map(function (iv) { var h2 = qBy[oosKey(iv.key)]; return h2 ? h2[x.id] : null; }), b0 = qBy[''] ? qBy[''][x.id] : null;
            metrics.push({ label: (x.acronym || x.name) + ' unavailability', name: x.acronym || x.name, kind: 'system', unit: 'Q', vals: vals, base: sr.intervals.map(function () { return b0; }) });
        });
    }
    metrics.forEach(function (m) { m.peak = Math.max.apply(null, m.vals.filter(function (v) { return v != null; }).concat([0])); });
    // the pictures (KUREAS-PROJECT's 3D engine, one viewer for every frame)
    this.progress('Video "' + title + '": drawing ' + frames.length + ' picture' + (frames.length === 1 ? '' : 's') + '\u2026');
    var v = await this.host.video({ doc: doc, systems: sys, frames: frames.map(function (f) { return { key: f.key, probs: f.probs }; }), width: s.w, height: s.h, onProgress: function (i, n) { self.progress('Video "' + title + '": picture ' + i + ' of ' + n + '\u2026'); } });
    (v.messages || []).forEach(function (m) { self.say('3D: ' + m, 'warn', s.line); });
    var ivs = sr.intervals.map(function (iv) { return { a: iv.from, b: iv.to, img: oosKey(iv.key), oos: oosOf(oosKey(iv.key)).map(function (i) { return wIdx[i]; }).sort(function (a, b) { return a - b; }), modes: iv.modeItems || [] }; });
    var file = safeFile(s.file ? String(s.file).replace(/\.html?$/i, '') : title);
    var D = { title: title, sub: 'KUREAS-WISE ' + VERSION + ' \u00b7 ' + sr.intervals.length + ' intervals, ' + frames.length + ' picture' + (frames.length === 1 ? '' : 's') + ' \u00b7 ' + fmtDate(sr.from) + ' to ' + fmtDate(sr.to), file: file,
              from: sr.from, to: sr.to, intervals: ivs, windows: wins, images: v.images, metrics: metrics, lo: v.lo, hi: v.hi, note: '\u2190 \u2192 step through the changes \u00b7 space plays' };
    var basis = stable({ schedule: sr.name, c: B0.key, sys: sys, frames: frames.map(function (f) { return [f.key, f.out.slice().sort()]; }), ivs: ivs.map(function (x) { return [x.a, x.b, x.img, x.oos]; }),
        probs: Object.keys(probs0).sort().map(function (k) { return k + ':' + (probs0[k] === null ? '' : Number(probs0[k]).toExponential(6)); }), metrics: metrics.map(function (m) { return [m.label, m.vals.map(function (x) { return x == null ? '' : Number(x).toExponential(6); }), m.base.map(function (x) { return x == null ? '' : Number(x).toExponential(6); })]; }), lo: v.lo, hi: v.hi, w: s.w, h: s.h, title: title });
    // the record and the Evaluation Report: the table of the intervals and the picture of the worst one
    var F = this.host.fmt || fmtNum, worst = 0, m0 = metrics[0];
    if (m0) m0.vals.forEach(function (x, i) { if (x != null && (m0.vals[worst] == null || x > m0.vals[worst])) worst = i; });
    var tab = { cols: ['From', 'To', 'Out of service', 'Operating state'].concat(metrics.map(function (m) { return m.name + (m.kind === 'group' ? ' /yr' : ' Q'); })),
                rows: ivs.map(function (x, i) { return [fmtDate(x.a, true), fmtDate(x.b, true), x.oos.map(function (k) { return wins[k].label; }).join('; ') || '\u2014', x.modes.join('; ') || '\u2014'].concat(metrics.map(function (m) { return m.vals[i] == null ? '' : F(m.vals[i]); })); }) };
    var out = this.addOutput({ name: title, type: 'report', file: file + '.html', mime: 'text/html', text: videoHtml(D), preview: true, hashText: basis, line: s.line,
        video: { table: tab, img: ivs.length ? v.images[ivs[worst].img] : null, worst: ivs.length ? fmtDate(ivs[worst].a, true) : '', frames: frames.length, metrics: metrics.map(function (m) { return m.label; }) } });
    this.say('Video "' + title + '": ' + ivs.length + ' intervals, ' + frames.length + ' picture' + (frames.length === 1 ? '' : 's') + (metrics.length ? ', values: ' + metrics.map(function (m) { return m.name; }).join(', ') : '') + ' (' + out.file + ': open it to play; it can also be saved as a WebM video)', 'output', s.line);
};
// 0.4.2: CONTENT "name" [TITLE "heading"] { ... }: a section of report content (its text, headings, tables, plots and pictures)
Run.prototype.content = async function (s) {
    if (this.contentCur) throw WiseError('A CONTENT block cannot be inside another (CONTENT "' + this.contentCur.name + '")', s.line);
    if (this.contents.some(function (x) { return up(x.name) === up(s.name); })) throw WiseError('CONTENT "' + s.name + '" is written twice in this script', s.line);
    var c = { name: String(s.name), title: String(s.title || s.name), items: [], line: s.line };
    this.contentCur = c;
    try { await this.exec(s.body); } finally { this.contentCur = null; }
    this.contents.push(c);
    var doc = { title: c.title, sections: [{ h: c.title, items: c.items }] };
    this.addOutput({ name: 'Content: ' + c.name, type: 'report', content: c, file: safeFile(c.name) + ' (content).html', mime: 'text/html', text: toHtml(doc, true), preview: true, hashText: toMarkdown(doc), line: s.line });
    this.say('Report content "' + c.name + '": ' + c.items.length + ' item' + (c.items.length === 1 ? '' : 's') + ' (a section for the project\u2019s report types: Report \u203A add section \u203A KUREAS-WISE)', 'output', s.line);
};
// 0.4.2: REPORT TYPE "<a report type of the project>": written by KUREAS-PROJECT from its saved layout
Run.prototype.projectReport = async function (rp) {
    var H = this.host, self = this;
    if (!H.reportType) { this.say('Report type "' + rp.type + '" needs KUREAS-PROJECT (its report types); here only the Evaluation Report can be written', 'warn', rp.line); return; }
    var r = null;
    try { r = await H.reportType(rp.type, { formats: rp.formats, title: rp.title, contents: this.contents, evaluationId: this.opts.evaluationId || null, name: this.name, module: rp.module || null, moduleType: rp.modType || null, sections: rp.sections || null }); }
    catch (e) { r = { error: String(e && e.message || e) }; }
    if (!r || r.error) { this.say('Report "' + rp.type + '" was not written: ' + (r ? r.error : 'no answer'), 'warn', rp.line); return; }
    (r.warnings || []).forEach(function (w) { self.say(w, 'warn', rp.line); });
    (r.outputs || []).forEach(function (o) { self.addOutput(Object.assign({ type: 'report', line: rp.line }, o)); });
    this.say('Report "' + r.label + '" (' + (r.outputs || []).map(function (o) { return o.file; }).join(', ') + ')', 'output', rp.line);
};
Run.prototype.table = async function (s) {
    s = Object.assign({}, s, { file: await this.strOf(s.file) });
    var self = this, cols, rows = [], im = null;
    if (s.kind === 'rows') {
        var it = await this.iter(s.rows, s.line), pat = s.pat || [s.var || 'ROW'], saved = {};
        pat.forEach(function (p) { if (p in self.vars) saved[p] = self.vars[p]; });
        cols = [s.rows.k === 'cases' && pat.length === 1 ? 'Case' : pat.length === 1 ? (s.var ? s.var : 'Row') : pat.join(', ')].concat(s.cols.map(function (c) { return c.name; }));
        for (var i = 0; i < it.length; i++) {
            this.bind(pat, it[i], s.line);
            var row = [pat.length === 1 ? label(it[i]) : it[i].map(label).join(', ')];
            for (var j = 0; j < s.cols.length; j++) { var v = await this.ev(s.cols[j].expr); row.push(v instanceof Qty ? v.v : (v && typeof v === 'object' && !Array.isArray(v)) ? show(v) : Array.isArray(v) ? show(v) : v); }
            rows.push(row);
        }
        pat.forEach(function (p) { if (p in saved) self.vars[p] = saved[p]; else delete self.vars[p]; });
    } else {
        var o = await this.ev(s.of), top = s.top ? num(await this.ev(s.top), 'TOP', s.line) : null, paT = null;
        if (s.kind === 'PREVENTION' || s.kind === 'PREVSETS' || s.kind === 'SHORTFALL' || s.kind === 'CHECK') {
            var ofL = [o]; for (var oi = 0; oi < (s.ofMore || []).length; oi++) ofL.push(await this.ev(s.ofMore[oi]));
            if (ofL.length > 1 && ofL.some(function (x) { return !x || x.kind !== 'prevent'; })) throw WiseError('TABLE PREVENTION OF P1, P2: each must be a PREVENT result', s.line);
            paT = paTableRows(this, Object.assign({}, s, { ofList: ofL }), o, top); cols = paT.cols; rows = paT.rows;
        }
        else if (s.kind === 'CUTSETS') { if (!o || o.kind !== 'system') throw WiseError('TABLE CUTSETS OF needs a system result', s.line);
            cols = ['#', 'Probability', 'Cut set']; o.cutSets.slice(0, top || o.cutSets.length).forEach(function (cs, i) { rows.push([i + 1, cs.p, cs.events.join(' * ')]); }); }
        else if (s.kind === 'IMPORTANCE') { im = importanceOf(o, s.endState ? String(await this.ev(s.endState)) : null, 'TABLE IMPORTANCE', s.line);
            if (!im.rows.length && im.empty) warnOnce(this, 'TABLE IMPORTANCE OF ' + im.label + ': no rows, no cut sets (no importance measures)', s.line);
            else if (!im.rows.length) throw WiseError('No importance measures: ' + im.hint, s.line);
            // the measures the project shows, in its column order (PROJECT Settings > Naming & Numbering; KUREAS-IMPMEASURES)
            var imK = KUREAS_IMPMEASURES.shown();
            cols = ['Basic event', 'Probability'].concat(imK.map(KUREAS_IMPMEASURES.label)).concat(['Description']); im.rows.slice(0, top || im.rows.length).forEach(function (m) { rows.push([m.event, m.p].concat(imK.map(function (k) { return KUREAS_IMPMEASURES.value(m, k); })).concat([m.description])); }); }
        else if (s.kind === 'SEQUENCES') { if (!o || o.kind !== 'ie') throw WiseError('TABLE SEQUENCES OF needs an IE result', s.line);
            cols = ['IE', 'Sequence', 'End state', 'Outcome', 'Frequency (/yr)', 'P given IE']; o.ies.forEach(function (ie) { (ie.sequences || []).forEach(function (q) { rows.push([ie.name, q.seq, q.endState, q.outcome, q.f, q.p]); }); });
            if (top) rows = rows.sort(function (a, b) { return (b[4] || 0) - (a[4] || 0); }).slice(0, top); }
        else if (s.kind === 'ENDSTATES') { if (!o || o.kind !== 'ie') throw WiseError('TABLE ENDSTATES OF needs an IE result', s.line);
            cols = ['End state', 'Outcome', 'Sequences', 'Frequency (/yr)']; Object.keys(o.endStates).sort(function (a, b) { return o.endStates[b].f - o.endStates[a].f; }).forEach(function (k) { var e = o.endStates[k]; rows.push([k, e.outcome, e.n, e.f]); }); }
        else if (s.kind === 'COMPARE') {
            var o2 = await this.ev(s.of2);
            if (!o || o.kind !== 'system' || !o2 || o2.kind !== 'system') throw WiseError('TABLE COMPARE OF needs two system results', s.line);
            var la = label(o), lb = label(o2);
            if (s.cmpImp) {
                var ia = {}, ib = {}; (o.importance || []).forEach(function (m) { ia[m.event] = m; }); (o2.importance || []).forEach(function (m) { ib[m.event] = m; });
                if (!(o.importance || []).length || !(o2.importance || []).length) throw WiseError('TABLE COMPARE IMPORTANCE needs both results solved WITH IMPORTANCE', s.line);
                cols = ['Basic event', 'FV ' + la, 'FV ' + lb, 'RAW ' + la, 'RAW ' + lb];
                Array.from(new Set(Object.keys(ia).concat(Object.keys(ib)))).sort(function (x, y) { return ((ib[y] || ia[y]).fv || 0) - ((ib[x] || ia[x]).fv || 0); }).forEach(function (e) { rows.push([e, ia[e] ? ia[e].fv : null, ib[e] ? ib[e].fv : null, ia[e] ? ia[e].rir : null, ib[e] ? ib[e].rir : null]); });
            } else {
                cols = ['Cut set', 'P ' + la, 'P ' + lb, 'Ratio', 'Status'];
                rows.push(['(system)', o.Q, o2.Q, o.Q ? o2.Q / o.Q : null, 'Q']);
                var ma = new Map(o.cutSets.map(function (c) { return [c.events.slice().sort().join(' * '), c.p]; })), mb = new Map(o2.cutSets.map(function (c) { return [c.events.slice().sort().join(' * '), c.p]; }));
                Array.from(new Set(Array.from(ma.keys()).concat(Array.from(mb.keys())))).sort(function (x, y) { return Math.max(mb.get(y) || 0, ma.get(y) || 0) - Math.max(mb.get(x) || 0, ma.get(x) || 0); }).forEach(function (k) {
                    var pa = ma.has(k) ? ma.get(k) : null, pb = mb.has(k) ? mb.get(k) : null; rows.push([k, pa, pb, pa && pb ? pb / pa : null, pa === null ? 'only in ' + lb : pb === null ? 'only in ' + la : 'both']); });
                if (top) rows = rows.slice(0, top + 1);
                if (o.nCutSets > o.cutSets.length || o2.nCutSets > o2.cutSets.length) this.say('TABLE COMPARE: only the top cut sets kept with each result are compared (KEEP n on SOLVE keeps more)', 'warn', s.line);
            }
        }
        else if (s.kind === 'WINDOWS') {
            if (!o || o.kind !== 'schedule') throw WiseError('TABLE WINDOWS OF needs a SOLVE SCHEDULE result', s.line);
            var scs = (s.levels || this.defaultLevels).map(function (nm) { return self.scheme(nm, s.line); });
            var hasU = !!o.unc; cols = ['From', 'To', 'Days', 'Out of service / mode', 'Group', 'f (/yr)'].concat(hasU ? ['f P05', 'f P95'] : []).concat(['Increase (/yr)', 'Incremental P']).concat(scs.map(function (sc) { return sc.name; }));
            var sc0 = scs[0], tgt = -1;
            if (s.where) { if (!sc0) throw WiseError('WHERE LEVEL needs LEVELS "scheme" (or RISK LEVELS before)', s.line);
                tgt = sc0.levels.findIndex(function (l) { return up(l.name) === up(s.where.level); }); if (tgt < 0) throw WiseError('Scheme ' + sc0.name + ' has no level ' + s.where.level, s.line); }
            o.intervals.forEach(function (iv) {
                if (!iv.oos) return;   // intervals with something out of service
                o.groups.forEach(function (g) {
                    var lv = scs.map(function (sc) { return classify(sc, schedMetric(sc, iv, g)); });
                    if (s.where) { var idx = lv[0] ? sc0.levels.indexOf(lv[0]) : -1; var keepRow = { '>=': idx >= tgt, '>': idx > tgt, '<=': idx <= tgt, '<': idx < tgt, '==': idx === tgt }[s.where.op]; if (!keepRow) return; }
                    rows.push([fmtDate(iv.from, true), fmtDate(iv.to, true), String(Math.round(iv.hours / 24 * 100) / 100), iv.items.join('; '), g, iv.f[g]].concat(hasU ? [iv.u && iv.u[g] ? iv.u[g].p05 : '', iv.u && iv.u[g] ? iv.u[g].p95 : ''] : []).concat([iv.df[g], iv.df[g] * iv.hours / 8760]).concat(lv.map(function (l) { return l ? l.name : ''; })));
                });
            });
            if (top) rows = rows.slice(0, top);
        }
        if ((s.kind === 'SEQUENCES' || s.kind === 'ENDSTATES') && s.levels && s.levels.length) {
            var fcol = s.kind === 'SEQUENCES' ? 4 : 3;
            s.levels.forEach(function (nm) { var sc = self.scheme(nm, s.line); cols.push(sc.name); rows.forEach(function (r) { var l = classify(sc, r[fcol]); r.push(l ? l.name : ''); }); });
        }
    }
    var KIND = { CUTSETS: 'Cut sets', IMPORTANCE: 'Importance', SEQUENCES: 'Sequences', ENDSTATES: 'End states', COMPARE: 'Comparison', WINDOWS: 'Windows' };
    var title = s.title || (s.kind === 'rows' ? 'Table ' + (this.tables.length + 1) : paT ? paT.title : KIND[s.kind] + ' of ' + (im ? im.label : label(await this.ev(s.of))));
    var csv = [cols.map(csvCell).join(',')].concat(rows.map(function (r) { return r.map(csvCell).join(','); })).join('\n') + '\n';
    var t = { title: title, cols: cols, rows: rows, line: s.line };
    this.tables.push(t);
    var o2 = this.addOutput({ name: title, type: 'table', file: safeFile(s.file || title) + (/\.csv$/i.test(s.file || '') ? '' : '.csv'), mime: 'text/csv', text: csv, table: t, line: s.line });
    this.say('Table "' + title + '": ' + rows.length + ' row' + (rows.length === 1 ? '' : 's') + ' (' + o2.file + ')', 'output', s.line);
};
Run.prototype.plot = async function (s) {
    s = Object.assign({}, s, { title: await this.strOf(s.title), file: await this.strOf(s.file) });
    var self = this, svg, o = s.of ? await this.ev(s.of) : null, title = s.title;
    var scName = (s.levels && s.levels[0]) || this.defaultLevels[0] || null, sc = scName ? this.scheme(scName, s.line) : null;
    if (s.kind === 'IMPORTANCE') {
        var im = importanceOf(o, s.endState ? String(await this.ev(s.endState)) : null, 'PLOT IMPORTANCE', s.line);
        if (!im.rows.length && im.empty) { warnOnce(this, 'PLOT IMPORTANCE OF ' + im.label + ': skipped, no cut sets (no importance measures)', s.line); return; }
        if (!im.rows.length) throw WiseError('PLOT IMPORTANCE OF needs a result solved WITH IMPORTANCE', s.line);
        var meas = s.measure || 'FV', k = { FV: 'fv', RAW: 'rir', RIR: 'rir', RRW: 'rrr', RRR: 'rrr', SWIM: 'swim', BIRNBAUM: 'birnbaum', DIMU: 'dimU', DIMP: 'dimP' }[meas]; if (!k) throw WiseError('MEASURE FV, RAW, RRW, SWIM, BIRNBAUM, DIMU or DIMP', s.line);
        var top = s.top ? num(await this.ev(s.top), 'TOP', s.line) : 15;
        var rows = im.rows.slice().sort(function (a, b) { return (b[k] || 0) - (a[k] || 0); }).slice(0, top).map(function (m) { return { label: m.event, v: m[k] || 0, color: m.ccf ? '#ea580c' : PAL[0] }; });
        title = title || 'Importance of ' + im.label + ' (' + meas + ')';
        svg = plotBarsH(title, rows, meas + (meas === 'FV' ? ' (Fussell-Vesely)' : meas === 'RAW' || meas === 'RIR' ? ' (risk increase ratio)' : meas === 'RRW' || meas === 'RRR' ? ' (risk reduction ratio)' : meas === 'DIMU' ? ' (differential importance, uniform changes)' : meas === 'DIMP' ? ' (differential importance, proportional changes)' : ''), false);
    } else if (s.kind === 'PREVENTION') {
        if (!o || o.kind !== 'prevent') throw WiseError('PLOT PREVENTION OF needs a PREVENT result', s.line);
        title = title || 'Prevention Analysis of ' + o.topLabel + ' (level ' + o.level + '): variables by system'; svg = plotPrevention(title, o);
    } else if (s.kind === 'TIMESERIES') {
        if (!o || o.kind !== 'sim') throw WiseError('PLOT TIMESERIES OF needs a SIMULATE 3D result', s.line);
        var want = s.series ? s.series.map(function (x) { var p = String(x).split('|'); return { name: p[0], word: p[1] || '' }; }) : seriesNames(o).slice(0, 6);
        if (!want.length) throw WiseError('The simulation gave no numbers to plot (its status lines: ' + ((o.lines[o.lines.length - 1] || []).join(' / ') || 'none') + ')', s.line);
        title = title || 'Simulation of ' + o.systems.join(', ') + (o.case ? ' (case ' + o.case + ')' : '');
        var ser = want.map(function (w) { return { label: w.name + ' ' + w.word, ys: seriesOf(o, w.name, w.word) }; });
        if (!s.series) ser = ser.filter(function (z) { var v = z.ys.filter(function (y) { return y !== null; }); return v.length && Math.max.apply(null, v) !== Math.min.apply(null, v); });   // the fields that change
        if (!ser.length) throw WiseError('No field of the simulation changes over time; name one with SERIES "name|word"', s.line);
        svg = plotSeries(title, o.times, ser);
    } else if (s.kind === 'UNCERTAINTY') {
        if (!o || o.kind !== 'system' || !o.mc || !o.mc.hist || !o.mc.hist.length) {
            if (o && o.kind === 'system' && !o.mc && noCutSets(o)) { warnOnce(this, 'PLOT UNCERTAINTY OF ' + label(o) + ': skipped, the system has no cut sets (no uncertainty result)', s.line); return; }   // 0.3.9
            throw WiseError('PLOT UNCERTAINTY OF needs a system result solved WITH UNCERTAINTY', s.line); }
        title = title || 'Uncertainty of ' + label(o); svg = plotHist(title, o.mc);
    } else if (s.kind === 'SCHEDULE' || s.kind === 'SCHEDULE3D' || s.kind === 'GANTT') {
        if (!o || o.kind !== 'schedule') throw WiseError('PLOT ' + s.kind + ' OF needs a SOLVE SCHEDULE result', s.line);
        if (s.kind === 'SCHEDULE') { var gsh = s.group ? [o.groups.find(function (g) { return up(g) === up(s.group); })] : null; if (gsh && !gsh[0]) throw WiseError('No group ' + s.group, s.line);
            title = title || 'Schedule "' + o.name + '": frequency over the calendar'; svg = plotSchedule(title, o, sc, gsh); }
        else if (s.kind === 'SCHEDULE3D') { title = title || 'Schedule "' + o.name + '" in 3D' + (sc ? ' (' + sc.name + ')' : ''); svg = plotSchedule3D(title, o, sc, function (iv, g) { return schedMetric(sc, iv, g); }); }
        else {
            title = title || 'Schedule "' + o.name + '": windows' + (sc ? ' (' + sc.name + ')' : '');
            svg = plotGantt(title, o, function (w) {
                if (!sc) return { color: w.k === 'mode' ? '#a78bfa' : '#9ca3af', text: w.label };
                var best = null; o.intervals.forEach(function (iv) { if (iv.to <= w.from || iv.from >= w.to) return; o.groups.forEach(function (g) { var l = classify(sc, schedMetric(sc, iv, g)); if (l && (!best || sc.levels.indexOf(l) > sc.levels.indexOf(best))) best = l; }); });
                return { color: best ? best.color : '#e5e7eb', text: w.label + (best ? ': ' + best.name : '') };
            });
        }
    } else {
        var it = await this.iter(s.rows, s.line), v = s.var || 'ROW', saved = v in this.vars ? this.vars[v] : undefined, pts = [], dates = false;
        for (var i = 0; i < it.length; i++) {
            this.vars[v] = it[i];
            var xv = await this.ev(s.x), yv = await this.ev(s.y); if (xv instanceof Qty && xv.dim === 'date') dates = true;
            pts.push({ x: s.chart === 'BAR' ? i : num(xv, 'PLOT X', s.line), y: num(yv, 'PLOT Y', s.line), label: s.label ? show(await this.ev(s.label)) : label(it[i]) });
        }
        if (saved === undefined) delete this.vars[v]; else this.vars[v] = saved;
        title = title || 'Plot ' + (this.outputs.filter(function (x) { return x.type === 'plot'; }).length + 1);
        svg = plotXY(title, pts, { kind: s.chart || 'SCATTER', logX: s.logX, logY: s.logY, xlabel: s.chart === 'BAR' ? '' : exprText(s.x), ylabel: exprText(s.y), xdates: dates });
    }
    var out = this.addOutput({ name: title, type: 'plot', file: safeFile(s.file ? s.file.replace(/\.svg$/i, '') : title) + '.svg', mime: 'image/svg+xml', text: svg, svg: svg, line: s.line });
    if (s.kind === 'SCHEDULE3D') { var o3 = o, sc3 = sc, t3 = title; out.redraw = function (view) { return plotSchedule3D(t3, o3, sc3, function (iv, g) { return schedMetric(sc3, iv, g); }, view); }; }   // 0.3.5: turned by dragging (not kept in the record)
    this.say('Plot "' + title + '" (' + out.file + ')', 'output', s.line);
};
function exprText(n) {
    if (!n) return ''; switch (n.k) { case 'id': return n.v; case 'str': return '"' + n.v + '"'; case 'num': return show(n.v); case 'field': return exprText(n.obj) + '.' + n.name; case 'index': return exprText(n.obj) + '[' + exprText(n.idx) + ']';
        case 'bin': return exprText(n.a) + ' ' + n.op + ' ' + exprText(n.b); case 'call': return n.name + '(\u2026)'; default: return ''; }
}
Run.prototype.report = async function (s) {
    var what = s.what ? await this.ev(s.what) : null;
    this.reports.push({ type: s.type, title: s.title, formats: s.formats, what: what, module: s.module || null, modType: s.modType || null, sections: s.sections || null, line: s.line });
    this.say('Report "' + s.type + '" (' + s.formats.join(', ') + ') will be written when the run ends', 'output', s.line);
};
// The Evaluation Report: what was run, on which model, with which changes, and every table. Its hash leaves out the run's own
// date, account and duration (shown in its first section), so a rerun on the same inputs gives the same hash.
Run.prototype.reportDoc = function (R, rec) {
    var self = this, F = this.host.fmt || fmtNum;
    var cell = function (v) { return v === null || v === undefined ? '' : typeof v === 'number' ? (Number.isInteger(v) && Math.abs(v) < 1e6 ? String(v) : F(v)) : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v); };
    var secs = [];
    secs.push({ h: 'Evaluation', volatile: true, items: [{ kv: [['Evaluation', this.name], ['Project', rec.project.name], ['Run', rec.runId + ', ' + rec.at.replace('T', ' ').slice(0, 19) + ' UTC'], ['By', rec.by ? (rec.by.name || '') + (rec.by.psn ? ' (' + rec.by.psn + ')' : '') : 'no local account'],
        ['KUREAS-PROJECT', rec.build.PROJECT], ['Modules', Object.keys(rec.build).filter(function (k) { return k !== 'PROJECT' && k !== 'WISE'; }).map(function (k) { return k + ' ' + rec.build[k]; }).join(', ')], ['KUREAS-WISE', VERSION],
        ['Script hash', rec.scriptHash], ['Seed', rec.seed === null ? 'none' : String(rec.seed)], ['Run time', rec.durationS + ' s']] }] });
    secs.push({ h: 'Models read', items: [{ table: { cols: ['Module', 'File', 'Content hash', 'Records', 'Record revisions (fingerprint)'], rows: Object.keys(rec.project.models).map(function (M) { var m = rec.project.models[M]; return [M, m.file, m.hash, m.records, m.revFp]; }) } }] });
    if (rec.tags.length) secs.push({ h: 'Assumptions and knowledge tags', items: [{ table: { cols: ['Tag', 'Text', 'Line'], rows: rec.tags.map(function (t) { return ['@' + t.tag + (t.qualifiers ? ' ' + t.qualifiers : ''), t.text, t.line]; }) } }] });
    var caseItems = [];
    if (rec.base.length) caseItems.push({ p: 'BASE (every case):' }, { list: rec.base.map(function (d) { return 'Line ' + d.line + ': ' + d.text; }) });
    rec.cases.forEach(function (c) {
        caseItems.push({ p: 'Case "' + c.name + '"' + (c.from ? ' (from "' + c.from + '")' : '') + (Object.keys(c.attributes).length ? ', ' + Object.keys(c.attributes).map(function (k) { return k + ' = ' + cell(c.attributes[k]); }).join(', ') : '') + ' \u2014 delta hash ' + c.hash });
        caseItems.push({ list: c.effects.length ? c.effects.map(function (e) { return 'Line ' + e.line + ': ' + e.text + ' \u2192 ' + e.effect; }) : ['No changes (the project model)'] });
    });
    if (caseItems.length) secs.push({ h: 'What-if cases', items: caseItems });
    if (rec.solves.length) secs.push({ h: 'Solves', items: [{ table: { cols: ['Line', 'What', 'Case', 'Module', 'Result', 'Method', 'Truncation'], rows: rec.solves.map(function (x) { return [x.line, x.what, x.case || 'project', x.module + ' ' + x.moduleVersion, x.module === 'SYS' ? 'Q = ' + cell(x.Q) + ', ' + x.nCutSets + ' cut sets' : 'negative ' + cell(x.negative) + ' /yr', x.method || '', x.truncation || (x.module === 'SEQ' ? 'SEQ setting' : '')]; }) } }] });
    this.outputs.forEach(function (o) {
        if (o.inContent) return;   // 0.4.2: in its CONTENT section
        if (o.video) { secs.push({ h: o.name, items: [{ p: 'Video of the 3D model over the schedule (' + o.file + ': ' + o.video.frames + ' pictures; values ' + (o.video.metrics.join(', ') || 'none') + '). The picture is the interval from ' + o.video.worst + ', the highest ' + (o.video.metrics[0] || 'value') + '.' }].concat(o.video.img ? [{ img: o.video.img, file: o.file.replace(/\.html$/, '.jpg'), title: o.name + ' at ' + o.video.worst }] : []).concat([{ table: o.video.table }]) }); return; }   // 0.4.3
        if (o.content) { secs.push({ h: o.content.title, items: o.content.items }); return; }
        if (o.type === 'table') secs.push({ h: o.table.title, items: [{ table: wiseDropBlankCols({ cols: o.table.cols, rows: o.table.rows.map(function (r) { return r.map(cell); }) }) }] });
        else if (o.type === 'plot') secs.push({ h: o.name, items: [{ svg: o.svg, file: o.file, title: o.name }] });
        else if (o.type === 'image') secs.push({ h: o.name, items: [{ img: o.dataUrl, file: o.file, title: o.name }] });
    });
    var paSec = this.paReport(rec, cell); if (paSec) secs.push(paSec);
    var sch = rec.solves.filter(function (x) { return /^SCHEDULE /.test(x.what); });
    var schemes = Array.from(this.usedSchemes).map(function (nm) { return self.schemes.get(up(nm)); }).filter(Boolean);
    if (schemes.length) secs.push({ h: 'Risk level schemes', items: schemes.map(function (sc) { return { p: sc.name + ' \u2014 metric ' + sc.metric + (sc.units ? ' (' + sc.units + ')' : '') + (sc.basis ? '; ' + sc.basis : '') + (sc.preset ? ' (KUREAS preset)' : sc.source === 'script' ? ' (defined in the script, line ' + sc.line + ')' : ' (project Library)') }; })
        .concat(schemes.map(function (sc) { return { table: { cols: ['Level', 'Label', 'Rule', 'Colour'], rows: sc.levels.map(function (l) { return [l.name, l.label || '', ruleText(l), l.color]; }) } }; })) });
    if (rec.asserts.length) secs.push({ h: 'Checks', items: [{ table: { cols: ['Line', 'Check', 'Result'], rows: rec.asserts.map(function (a) { return [a.line, a.text + (a.msg ? ' (' + a.msg + ')' : ''), a.ok ? 'passed' : 'FAILED']; }) } }] });
    var lg = rec.log.filter(function (e) { return e.level === 'warn' || e.level === 'print' || e.level === 'fail'; });
    if (lg.length) secs.push({ h: 'Messages', items: [{ list: lg.map(function (e) { return (e.line ? 'Line ' + e.line + ': ' : '') + e.text; }) }] });
    secs.push({ h: 'Script', items: [{ code: rec.script }] });
    return { title: (R.title || this.name) + ' \u2014 ' + R.type, sections: secs };
};
function mdEsc(s) { return String(s).replace(/\|/g, '\\|').replace(/\n/g, ' '); }
function toMarkdown(doc) {
    var out = ['# ' + doc.title, ''];
    doc.sections.forEach(function (s, i) {
        out.push('## ' + (i + 1) + '. ' + s.h, '');
        s.items.forEach(function (it) {
            if (it.h3) out.push('### ' + it.h3, '');   // 0.4.2
            if (it.p) out.push(it.p, '');
            if (it.list) { it.list.forEach(function (l) { out.push('- ' + mdEsc(l)); }); out.push(''); }
            if (it.kv) { out.push('| | |', '|---|---|'); it.kv.forEach(function (r) { out.push('| ' + mdEsc(r[0]) + ' | ' + mdEsc(r[1]) + ' |'); }); out.push(''); }
            if (it.table) it.table = wiseDropBlankCols(it.table);
            if (it.table) { out.push('| ' + it.table.cols.map(mdEsc).join(' | ') + ' |', '|' + it.table.cols.map(function () { return '---'; }).join('|') + '|'); it.table.rows.forEach(function (r) { out.push('| ' + r.map(function (c) { return mdEsc(c == null ? '' : c); }).join(' | ') + ' |'); }); out.push(''); }
            if (it.code) out.push('```', it.code, '```', '');
            if (it.svg || it.img) out.push('![' + mdEsc(it.title) + '](' + encodeURI(it.file) + ')', '');
        });
    });
    return out.join('\n');
}
function hEsc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function toHtml(doc, standalone) {
    var h = [];
    if (standalone) h.push('<!DOCTYPE html><html><head><meta charset="UTF-8"><title>' + hEsc(doc.title) + '</title><style>body{font-family:system-ui,Segoe UI,sans-serif;max-width:1100px;margin:24px auto;padding:0 16px;color:#111827}h1{font-size:22px}h2{font-size:16px;margin-top:22px;border-bottom:1px solid #e5e7eb;padding-bottom:4px}table{border-collapse:collapse;margin:6px 0 10px;font-size:12px}td,th{border:1px solid #d1d5db;padding:3px 8px;text-align:left;vertical-align:top}th{background:#f3f4f6}pre{background:#f8fafc;border:1px solid #e5e7eb;padding:10px;font-size:12px;overflow:auto}li{font-size:13px}p{font-size:13px}</style></head><body>');
    h.push('<h1>' + hEsc(doc.title) + '</h1>');
    doc.sections.forEach(function (s, i) {
        h.push('<h2>' + (i + 1) + '. ' + hEsc(s.h) + '</h2>');
        s.items.forEach(function (it) {
            if (it.h3) h.push('<h3 style="font-size:14px;margin:14px 0 4px">' + hEsc(it.h3) + '</h3>');   // 0.4.2
            if (it.p) h.push('<p>' + hEsc(it.p) + '</p>');
            if (it.list) h.push('<ul>' + it.list.map(function (l) { return '<li>' + hEsc(l) + '</li>'; }).join('') + '</ul>');
            if (it.kv) h.push('<table>' + it.kv.map(function (r) { return '<tr><th>' + hEsc(r[0]) + '</th><td>' + hEsc(r[1]) + '</td></tr>'; }).join('') + '</table>');
            if (it.table) it.table = wiseDropBlankCols(it.table);
            if (it.table) h.push('<table><tr>' + it.table.cols.map(function (c) { return '<th>' + hEsc(c) + '</th>'; }).join('') + '</tr>' + it.table.rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + hEsc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>');
            if (it.code) h.push('<pre>' + hEsc(it.code) + '</pre>');
            if (it.img) h.push('<div style="margin:8px 0"><img alt="' + hEsc(it.title) + '" src="' + it.img + '" style="max-width:100%;height:auto;border:1px solid #e5e7eb"/></div>');
            if (it.svg) h.push('<div style="margin:8px 0">' + it.svg.replace('<svg ', '<svg style="max-width:100%;height:auto" ') + '</div>');
        });
    });
    if (standalone) h.push('</body></html>');
    return h.join('\n');
}

// ---------------------------------------------------------------------------------------------------------------- the run
async function run(host, src, opts) {
    opts = opts || {};
    var R = new Run(host, src, opts), t0 = Date.now(), error = null, ast = null;
    var at = host.now ? host.now() : new Date().toISOString();
    var runId = 'RUN-' + at.replace(/[-:]/g, '').replace('T', '-').slice(0, 15) + '-' + hash(src + at).slice(-4);
    try {
        ast = parse(src);
        (function walk(b) { (b || []).forEach(function (x) { if (x.k === 'disposition') (R.disps[x.of] = R.disps[x.of] || []).push(x); if (Array.isArray(x.body)) walk(x.body); /* 0.4.1: only a block's statements (REDEFINE's body is its logic text) */ }); })(ast.body);   // 0.4.0
        R.say('KUREAS-WISE ' + VERSION + ': ' + ast.body.length + ' statement' + (ast.body.length === 1 ? '' : 's'), 'info');
        await R.exec(ast.body);
    } catch (e) {
        error = { message: String(e && e.message || e), line: (e && e.wiseLine) || 0 };
        R.say(error.message, 'error', error.line);
        if (!(e && e.wise)) console.error(e);
    }
    // the record
    var models = {};
    ['HA', 'BAYES', 'SYS', 'SEQ'].forEach(function (M) {
        if (!R.read.has(M) && !(M === 'SYS' && R.read.has('SEQ'))) return;
        var info = host.docInfo ? host.docInfo(M) : null; if (!info) return;
        models[M] = { file: info.file, hash: info.hash, records: info.records, revFp: info.revFp };
    });
    var tagsOut = (ast ? ast.tags : []).map(function (t) { return t; });
    var rec = {
        format: 'KUREAS-WISE-RECORD', version: '1', wise: VERSION, evaluation: { id: opts.evaluationId || null, name: R.name }, runId: runId, at: at,
        by: host.account ? host.account() : null, durationS: Math.round((Date.now() - t0) / 100) / 10, build: Object.assign({ WISE: VERSION }, host.versions ? host.versions() : {}),
        script: src, scriptHash: hash(src), seed: R.seed, project: { name: host.projectName ? host.projectName() : '', models: models },
        base: R.base.map(function (d) { return { line: d.line, text: d.src }; }),
        cases: R.caseOrder.map(function (nm) { var c = R.cases.get(nm), B = null, ds = []; try { ds = R.deltasOf(c); B = R.build(c); } catch (e) { B = null; }
            return { name: nm, from: c.from, attributes: Object.keys(c.attrs).reduce(function (o, k) { var v = c.attrs[k]; o[k] = v instanceof Qty ? v.v : v; return o; }, {}), hash: B ? B.key : null, deltas: ds.map(function (d) { return { line: d.line, text: d.src }; }), effects: B ? B.effects : [], changes: B ? B.changes : [] }; }),
        solves: R.solves, tags: tagsOut, asserts: R.asserts, outputs: [], log: R.log, error: error,
        prevent: R.prevents, dispositions: R.dispRec, checks: R.checks,   // 0.4.0: Prevention Analysis (Section 11)
        contents: R.contents.map(function (c) { return { name: c.name, title: c.title, items: c.items.length, line: c.line }; })   // 0.4.2
    };
    // reports (written last, so they hold every table)
    for (var ri = 0; ri < R.reports.length; ri++) { var rp = R.reports[ri];
        if (up(rp.type) !== 'EVALUATION REPORT') { await R.projectReport(rp); continue; }   // 0.4.2: a report type of the project
        // the hash of a report is of its content without what changes from run to run or build to build (date, account, builds, the
        // record revision counters), so a rerun of the same script on the same model content gives the same hash, whatever the build
        var doc = R.reportDoc(rp, rec), recH = clone(rec);
        recH.solves.forEach(function (x) { x.moduleVersion = ''; }); Object.keys(recH.project.models).forEach(function (M) { recH.project.models[M].revFp = ''; });
        var docH = R.reportDoc(rp, recH), stableDoc = { title: docH.title, sections: docH.sections.filter(function (s) { return !s.volatile; }) };
        var base = safeFile((rp.title || R.name) + ' - ' + rp.type), basis = toMarkdown(stableDoc);
        var fm = rp.formats.indexOf('PREVIEW') >= 0 ? rp.formats : rp.formats.concat([]);
        if (fm.indexOf('PREVIEW') >= 0 || fm.indexOf('HTML') >= 0) R.addOutput({ name: rp.type, type: 'report', file: base + '.html', mime: 'text/html', text: toHtml(doc, true), hashText: basis, preview: toHtml(doc, false), line: rp.line });
        if (fm.indexOf('MD') >= 0 || fm.indexOf('MARKDOWN') >= 0) R.addOutput({ name: rp.type + ' (Markdown)', type: 'report', file: base + '.md', mime: 'text/markdown', text: toMarkdown(doc), hashText: basis, line: rp.line });
        if (fm.indexOf('DOCX') >= 0 || fm.indexOf('WORD') >= 0) {
            if (!host.docx) R.say('Report format DOCX needs KUREAS-PROJECT (KUREAS-REPORT\u2019s Word engine)', 'warn', rp.line);
            else { try { var blob = await host.docx(doc, base + '.docx'); R.addOutput({ name: rp.type + ' (Word)', type: 'report', file: base + '.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', text: '', blob: blob, hashText: basis, line: rp.line }); }
                   catch (e) { R.say('The Word report could not be written: ' + (e && e.message || e), 'warn', rp.line); } }
        }
        if (fm.indexOf('PPTX') >= 0 || fm.indexOf('POWERPOINT') >= 0 || fm.indexOf('SLIDES') >= 0) {
            if (!host.pptx) R.say('Report format PPTX needs KUREAS-PROJECT (KUREAS-REPORT\u2019s PowerPoint engine)', 'warn', rp.line);
            else { try { var pblob = await host.pptx(doc, base + '.pptx'); R.addOutput({ name: rp.type + ' (PowerPoint)', type: 'report', file: base + '.pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', text: '', blob: pblob, hashText: basis, line: rp.line }); }
                   catch (e) { R.say('The PowerPoint report could not be written: ' + (e && e.message || e), 'warn', rp.line); } }
        }
        fm.filter(function (f) { return ['PREVIEW', 'HTML', 'MD', 'MARKDOWN', 'DOCX', 'WORD', 'PPTX', 'POWERPOINT', 'SLIDES'].indexOf(f) < 0; }).forEach(function (f) { R.say('Report format ' + f + ' is not available in KUREAS-WISE ' + VERSION + ' (PREVIEW, HTML, MD, DOCX and PPTX are)', 'warn', rp.line); });
    }
    rec.outputs = R.outputs.map(function (o) { return { name: o.name, type: o.type, file: o.file, hash: o.hash, bytes: o.bytes, line: o.line || 0 }; });
    rec.log = R.log;
    var res = { record: rec, outputs: R.outputs, tables: R.tables, log: R.log, error: error, asserts: R.asserts, name: R.name, contents: R.contents };   // 0.4.2: contents
    if (opts.exposeVars) res.vars = R.vars;   // tests: the script's values (PREVENT results...)
    return res;
}
// Compare a run with an earlier one: the same script and model fingerprints should give the same output hashes.
function compare(a, b) {
    if (!a || !b) return null;
    var same = a.scriptHash === b.scriptHash && stable(a.project.models) === stable(b.project.models);
    var diff = [], bh = {}; (b.outputs || []).forEach(function (o) { bh[o.file] = o.hash; });
    (a.outputs || []).forEach(function (o) { if (bh[o.file] === undefined) diff.push(o.file + ' (new)'); else if (bh[o.file] !== o.hash) diff.push(o.file); });
    (b.outputs || []).forEach(function (o) { if (!(a.outputs || []).some(function (x) { return x.file === o.file; })) diff.push(o.file + ' (missing)'); });
    return { inputsSame: same, outputsSame: !diff.length, differ: diff, against: b.runId };
}
var REFERENCE = [
    ['LET P = PREVENT SYSTEM X | IE id | END STATES CD | FACILITY | R LEVEL 2 [GRAIN SSC] [CREDIT "rules"] [ALWAYS sel] [COST (sel = 5)] [RANK BY COST, SWIM];', 'Top Event Prevention Analysis: the minimal sets of variables that prevent every cut set to level L'],
    ['LET C = CHECK PREVENTION P.BEST ON R [FAIL_OTHERS 1.0] [RESIDUAL TRUNCATION 1E-14] [WITH IMPORTANCE];', 'The set tested against the model: set-only value and residual cut sets'],
    ['DISPOSITION SHORTFALL OF P CUTSET 12 ACCEPT | LEVEL 1 REASON "text";', 'A shortfall cut set accepted or prevented to a lower level'],
    ['EVALUATION "name" SEED n;', 'Names the evaluation; the seed is kept for Monte Carlo runs'],
    ['LET X = value;  LET R[K] = value;', 'Names a value: a number, text, list, selection or result; R[K] fills a map'],
    ['BASE { changes }', 'Changes applied to every case'],
    ['CASE "B" FROM "A" ATTRIBUTES (cost = 0.55E6 USD) { changes; solves }', 'A what-if case; FROM inherits another case\u2019s changes'],
    ['FOR EACH X IN list { ... }  FOR EACH (D, W) IN [(1, 2), (3, 4)] { ... }', 'Repeats statements; CASES is the list of cases'],
    ['SSCS(SYSTEM = ECWS_B, TYPE = "Pump", ID LIKE "MDP*", MODULE = M1, TRAIN = A, TEMPLATE = T, FAILURE_MODEL = RUN)', 'Selects SSCs; + - * combine selections; a bare SSC ID selects that SSC'],
    ['SET MISSION_TIME = 8760 h FOR sel [MODE "FTR"];', 'Also RATE (/h), PROBABILITY, MEAN, REPAIR_TIME, TEST_INTERVAL, PIPE_LENGTH, DEMAND_COUNT; MISSION_TIME, RATE and MEAN also reach the SSCs’ LEAKRATE leaks'],
    ['SCALE RATE BY 3 FOR sel;', 'Multiplies RATE, PROBABILITY, MEAN or FAILURE (whichever the failure mode uses; a LEAKRATE leak’s rate too)'],
    ['FAIL sel [MODE "FTS"];', 'Makes the failure modes certain (as HtSW FAILED)'],
    ['FAIL HAZARD F-MCC1 [, PH-FLOOD];  HAZARDS()  HAZARDFREQ("F-MCC1")  HAZARDSSCS("F-MCC1")  HAZARDKIND("F-MCC1")', 'The HAZARD statements of the 3D scripts: FAIL HAZARD fails every SSC a hazard reaches (in this case\u2019s model); HAZARDS() lists them; the frequency, the SSCs (a selection) and the kind of one'],
    ['SNAPSHOT 3D [SYSTEM X] HAZARD "F-MCC1" | ALL AS "fire.png";', 'A picture of a hazard: its source and reach drawn, the SSCs it reaches in its colour'],
    ['FAIL SYSTEM X [, Y];', 'The whole system unavailable in the case: SSC OOS-X (P = 1) is AND-ed into its SYSTEM WORKS (seen by SUBSYS and the event trees)'],
    ['ADD SSC MDP-C LIKE MDP-B TO SYSTEM X [DESCRIPTION "t"] [TRAIN C];  ADD SSC V-9 TO SYSTEM X PROBABILITY = 1E-3;  ADD SSC P-9 TO SYSTEM X RATE = 3E-5 /h MISSION_TIME = 24 h;', 'A new SSC in the case (a copy, a new one, or an existing SSC shared into another system); put it in the logic with USE SCRIPT or REDEFINE'],
    ['SET CCF NONE | PROJECT | BETA = 0.05 FOR sel;', 'The SSCs\u2019 CCF setting'],
    ['SET SETTING TRUNCATION = 1E-12;', 'An analysis setting for the case (TRUNCATION, QUANTIFICATION, CCF_MODEL, CCF_BETA, SEISMIC_G or a KUREAS-SYS settings key)'],
    ['SET IE Loss_of_Cooling FREQUENCY = 0.2 /yr;', 'An IE frequency for the case (its sequences scale with it)'],
    ["USE SCRIPT ''' SYSTEM WORKS = ...; ''' FOR SYSTEM X;  USE SCRIPT OF SYSTEM Y FOR SYSTEM X;", 'Replaces a system\u2019s HtSW script'],
    ['REDEFINE [TRAIN_B] IN SYSTEM X AS ALLWORK(MDP-C MOV-C);', 'Replaces one named HtSW module'],
    ['SOLVE SYSTEM X [IN CASE "B"] [WITH IMPORTANCE] [KEEP 100]', 'A system result: R.Q, R.NCUTSETS, R.METHOD, R.TOP, R.<basic event>; SOLVE SYSTEM (K.system) takes the name from a value'],
    ['SOLVE SIE id [IN CASE "B"] [WITH UNCERTAINTY [SAMPLES 10000]]', 'A special IE (a system\u2019s failure frequency, KUREAS-SYS Library > Special IEs): R.F (/yr), R.NCUTSETS, R.METHOD; with uncertainty R.MEAN, R.P05, R.P50, R.P95, R.SD'],
    ['SET SIE id METHOD = "annualized"  SET SIE id ROLE event = "initiator"  SET SIE id T_A = 8760 h', 'A change to a special IE for the case (METHOD "enabler" or "annualized", the ROLE of a basic event, the annualization time T_A, MISSION_TIME)'],
    ['SOLVE IE name [, name]  SOLVE FACILITY [WITH IMPORTANCE]', 'An IE result (KUREAS-SEQ): R.NEGATIVE, R.<end state>, R.<IE name>; WITH IMPORTANCE: the importance of each negative end state'],
    ['TABLE "title" ROWS K IN CASES COLUMNS (Q = R[K].Q, Cost = K.cost) AS "file.csv";', 'A table; also TABLE CUTSETS | IMPORTANCE | SEQUENCES | ENDSTATES OF R [TOP n]; TABLE IMPORTANCE OF F ENDSTATE "name" for a facility'],
    ['SOLVE SYSTEM X WITH UNCERTAINTY [SAMPLES 10000]', 'Monte Carlo on the solver worker (seeded from SEED): R.MEAN, R.P05, R.P50, R.P95, R.SD'],
    ['SWEEP V OVER [1E-5, 1E-4] [FROM "B"] { SET RATE = V FOR sel; LET R[V] = SOLVE SYSTEM X; }', 'One case per value (named "B | V = 1E-5"), each inheriting FROM'],
    ['TABLE COMPARE [IMPORTANCE] OF R1, R2;', 'Cut sets (or importance) of two system results side by side'],
    ['RISK LEVELS "IMC 0609 SDP (delta CDF)" [, "NEI 18-04 LBE categories"];', 'The schemes plots and tables use; presets: NEI 18-04 LBE categories, IMC 0609 SDP (delta CDF), NUMARC 93-01 (ICDP), and the project\u2019s own'],
    ['RISK LEVELS "Mine" METRIC EXPOSURE_DELTA UNITS /yr APPLIES TO WINDOWS { LEVEL "Green" LABEL "Very Low" COLOR "#2e9e4f" WHEN X <= 1E-6; ... };', 'Defines a scheme (metrics FREQUENCY, DELTA_FREQUENCY, EXPOSURE_DELTA, INCREMENTAL_PROBABILITY, PROBABILITY); gaps and overlaps are reported'],
    ['SCHEDULE "Plan" FROM 2027-01-01 TO 2027-12-31 { OUT_OF_SERVICE MDP-A_M1 FROM 2027-03-10 08:00 TO 2027-03-13 REASON "PM"; MODE "FOS-2" FROM ... TO ...; }', 'A calendar of SSCs out of service (FAILED for the window) and facility operating states'],
    ['OUT_OF_SERVICE SYSTEM ECWS_M1 FROM ... TO ...;  MODE "FOS-2" FOR MODULE M3 FROM ... TO ...;  MODE "FOS-2" FOR IES "*_M3" FROM ... TO ...;  (inside SCHEDULE)', 'A whole system out of service; an operating state for one module\u2019s IEs (names ending _M3) while the others keep the facility\u2019s state'],
    ['MODES FROM HA [FOR MODULE M2 | FOR IES "*_M2"] [STARTING 2027-01-01] [OFFSET 120 DAYS];  (inside SCHEDULE)', 'The hazard analysis\u2019s operating schedule (its periods and states) repeated over the calendar as MODE windows; FOR MODULE applies the cycle to that module\u2019s IEs only (one line per module, OFFSET staggers the modules\u2019 cycles)'],
    ['LET SR = SOLVE SCHEDULE "Plan" WITH UNCERTAINTY [SAMPLES 1000];', 'Monte Carlo of each configuration\u2019s group frequencies (KUREAS-SEQ sequence logic with event and IE-frequency distributions), one seed for all configurations; PLOT SCHEDULE draws the 5th\u201395th band; TABLE SCHEDULE adds f P05, f P95; CUMULATIVE(SR, "g", "P95"), INCREMENTAL(SR, "g", "MEAN"), PEAK(SR, "g", "P05")'],
    ['LET SR = SOLVE SCHEDULE "Plan" [GROUPS (M1 = "*_M1", Site = "*")];', 'Each configuration solved once (SOLVE FACILITY); groups sum negative end states by name; default: per-module suffixes (_M1...) and Site'],
    ['TABLE WINDOWS OF SR [LEVELS "scheme"] [WHERE LEVEL >= "White"];', 'Every interval with something out of service: f, increase, incremental P and level per group'],
    ['PLOT SCHEDULE | SCHEDULE3D | GANTT OF SR [LEVELS "scheme"];  PLOT IMPORTANCE OF R [ENDSTATE "name"] [MEASURE FV|RAW|RRW|SWIM|BIRNBAUM|DIMU|DIMP] [TOP n];  PLOT UNCERTAINTY OF R;', 'SVG figures (also in the Evaluation Report); SCHEDULE3D: calendar x group x log frequency, coloured by level'],
    ['PLOT "title" ROWS K IN CASES X (K.cost) Y (R[K].Q) [KIND SCATTER|LINE|BAR] [LOG Y] [LABEL (K)];', 'An XY or bar chart from any values'],
    ['SNAPSHOT 3D [SYSTEM X, Y] [IN CASE "B"] [COLOR PROBABILITY | PLAIN] [AT 2027-03-12 OF SR] [SIZE 1200 X 800] [TITLE "t"] AS "file.png";', 'A picture of the case\u2019s 3D model (KUREAS-3D): SSCs white to red by probability; AT ... OF a schedule draws its out-of-service SSCs grey'],
    ['LET S = SIMULATE 3D SYSTEM X [IN CASE "B"] FOR 4 h [RATE 120] [EVERY 60 s];  SET 3D "LK-1" DIAMETER = 0.08 IN SYSTEM X;', 'Runs the 3D flow engine at RATE times real time and samples its status lines; SET 3D changes a number in a 3D script statement'],
    ['SERIES(S, "PUMP-HOUSE", "deep")  TIMES(S)  PEAK(list)  PEAKTIME(S, "PUMP-HOUSE", "deep")  PLOT TIMESERIES OF S [SERIES "PUMP-HOUSE|deep"];', 'A status-line field over time (the line starting with the name, the part holding the word); PEAKTIME is when it is largest'],
    ['SNAPSHOT 3D SYSTEM X IN CASE "B" AT TIME (PEAKTIME(S, "PUMP-HOUSE", "deep")) AS "peak.png";', 'The 3D model at a simulated time: pools, levels and setpoint colours as the flow engine has them then, with the status readout in the picture'],
    ['LEVEL("scheme", x)  PEAK(SR, "M1")  CUMULATIVE(SR, "Site")  INCREMENTAL(SR, "Site")  DAYS(d1, d2)', 'A level name; a schedule\u2019s peak frequency, its integral and the integral of its increase'],
    ['PRINT value;  ASSERT condition "message";', 'A line in the run log; a check recorded in the Evaluation Record'],
    ['REPORT TYPE "Evaluation Report" FORMAT (PREVIEW, MD, HTML, DOCX, PPTX);', 'The Evaluation Report of the run (DOCX and PPTX through KUREAS-REPORT\u2019s Word and PowerPoint engines)'],
    ['REPORT TYPE "Detailed Technical Report" | "my custom type" FORMAT (PREVIEW, DOCX);', 'A report type of the project (Report), built-in or custom, from its saved layout; its KUREAS-WISE sections take this run\u2019s content'],
    ['VIDEO 3D OF SR [SYSTEM X] [METRIC GROUPS ("Site")] [METRIC SYSTEMS (ECWS_M1)] [TITLE "t"];', 'An interactive video of the 3D model over a SOLVE SCHEDULE result: a slider and Play, what is out of service, SSCs white to red by probability, and the values of the facility against the baseline (also saved as WebM)'],
    ['CONTENT "name" [TITLE "heading"] { TEXT ...; HEADING "..."; TABLE ...; PLOT ...; }', 'Report content: what is made inside, in order; kept with the project and offered as a section of every report type'],
    ['TEXT value [, value ...];   HEADING "text";', 'A paragraph (the values joined as written) or a heading, inside CONTENT'],
    ['SUM MIN MAX MEAN COUNT ABS LN LOG10 EXP SQRT PHI ROUND IF(c, a, b) FRAGILITY(LOGNORMAL, load, AM = , BETA = )', 'Functions; SUM(x FOR (a, b) IN list) sums over a list'],
    ['# comment   \'\'\' block \'\'\'   @assumption { text }', 'Comments; knowledge tags are listed in the report']
];
// 0.3.4: the WISE reference in sections (as the KUREAS-SYS 3D Reference): basics, statements, schedule items, selections, functions,
// result fields, units, risk levels, comments and knowledge tags, and complete examples. Lists are alphabetical.
var REF = {
    basics: [
        'A WISE script runs against the project\u2019s models and never changes them: every change is written inside a CASE (or BASE) block, applied to a copy of the model, and solved there.',
        'Keywords are written in any case; names (systems, SSCs, IEs, end states) as in the project. Statements end with ";". A name with a hyphen (MDP-A) is one name: write a minus with spaces (a - b).',
        'Numbers are written as 3E-5 or 0.003 and can carry units (Units section): 24 h, 1 yr, 3E-5 /h, 0.1 /yr, 0.35 m, 0.55E6 USD. Dates are written 2027-03-12, 2027-03-12 08:00 or 2027-03-12 08:00:30 (a 24-hour clock, to the second).',
        'Values: numbers, text in double quotes, lists [a, b, c], tuples (a, b), selections (SSCS(...)), and results (SOLVE ...). R[K] is a map entry; R.Q a result field; K.cost a case attribute.',
        'Every run writes an Evaluation Record (script hash, model content hashes, builds, the changes of each case, the hash of every output); ASSERT statements are the acceptance criteria of a QA-approved evaluation.'
    ],
    statements: [
        { name: 'ADD SSC', syntax: 'ADD SSC MDP-C LIKE MDP-B TO SYSTEM X [DESCRIPTION "t"] [TRAIN C];\nADD SSC V-9 TO SYSTEM X PROBABILITY = 1E-3;\nADD SSC P-9 TO SYSTEM X RATE = 3E-5 /h MISSION_TIME 24 h;', doc: 'Adds an SSC in the case: a copy of another (LIKE), a new one with a demand probability, or a new one that fails to run at RATE over MISSION_TIME. An existing SSC named here is shared into the system. Use it in the logic with USE SCRIPT or REDEFINE.', example: 'CASE "Third pump" FROM "B" {\n  ADD SSC MDP-C LIKE MDP-B TO SYSTEM ECWS_B;\n  REDEFINE [PUMPS] IN SYSTEM ECWS_B AS ANYWORK(MDP-A MDP-B MDP-C);\n  LET R3 = SOLVE SYSTEM ECWS_B;\n}' },
        { name: 'ASSERT', syntax: 'ASSERT condition "message";', doc: 'A check recorded in the Evaluation Record; a failed ASSERT fails the run. The ASSERTs are the acceptance criteria when the evaluation is approved (QA lock) and when Check all approved runs it again.', example: 'ASSERT R["C"].Q < R["B"].Q "Diversity improves on co-located redundancy";' },
        { name: 'BASE', syntax: 'BASE { changes }', doc: 'Changes applied to every case of the evaluation (a global change).', example: 'BASE { SET MISSION_TIME = 24 h FOR SSCS(); }' },
        { name: 'CASE', syntax: 'CASE "B" [FROM "A"] [ATTRIBUTES (cost = 0.55E6 USD, design = "redundant")] { changes; solves }', doc: 'A what-if case: its changes are applied to a copy of the project model. FROM inherits another case\u2019s changes; attributes are read as K.cost and shown in tables. CASES is the list of the cases.', example: 'CASE "B, pump beta 0.10" FROM "B" { SET CCF BETA = 0.10 FOR SSCS(ID LIKE "MDP-*"); LET RB2 = SOLVE SYSTEM ECWS_B; }' },
        { name: 'CHECK PREVENTION', syntax: 'LET C = CHECK PREVENTION P.BEST ON R [FAIL_OTHERS 1.0] [RESIDUAL TRUNCATION 1E-14] [WITH IMPORTANCE];', doc: 'Tests a prevention set against the model, solved again fresh: the set-only value (the set at nominal, every other credited variable at FAIL_OTHERS, the rest at nominal) against the baseline, per IE and end state, and the residual cut sets at the residual truncation (default 1/100 of R\u2019s) with fewer than L protected variables, each with the variables that would close it. WITH IMPORTANCE gives FV, RIR, RRR and SWIM of the set\u2019s variables on the set-only case. ON R is the result PREVENT worked on (P itself), or SYSTEM, IE, END STATES, FACILITY.', example: 'LET P = PREVENT SYSTEM ECWS_B LEVEL 2;\nLET C = CHECK PREVENTION P.BEST ON P WITH IMPORTANCE;\nTABLE CHECK OF C;\nASSERT C.RESIDUAL == 0 "the set prevents ECWS_B to level 2";' },
        { name: 'DISPOSITION', syntax: 'DISPOSITION SHORTFALL OF P CUTSET 1105 ["A * B"] ACCEPT REASON "text";\nDISPOSITION SHORTFALL OF P CUTSET 2278 LEVEL 1 REASON "text";', doc: 'The disposition of a shortfall cut set (one with fewer than L credited variables) of the PREVENT result named P: ACCEPT keeps it, marked accepted (no longer counted in P.SHORTFALL); LEVEL k prevents that cut set to level k instead of L. A reason is required. A cut set is named by its number and, so the disposition survives renumbering, by its events in quotes; a disposition that matches no cut set is a warning. Written after the PREVENT it applies to (it is applied when P is worked out).', example: 'LET P = PREVENT FACILITY LEVEL 2;\nDISPOSITION SHORTFALL OF P CUTSET 3 ACCEPT REASON "Passive piping" @source { SRC-0042 };' },
        { name: 'EVALUATION', syntax: 'EVALUATION "name" SEED n;', doc: 'Names the evaluation; the seed makes every Monte Carlo run of it reproducible (each solve derives its own seed from it).', example: 'EVALUATION "ECWS design iterations" SEED 20261017;' },
        { name: 'FAIL', syntax: 'FAIL sel [MODE "FTS"];', doc: 'Makes the selected SSCs\u2019 failure modes certain (P = 1), as FAILED in HtSW. MODE limits it to one failure mode.', example: 'CASE "EDG-A out" { FAIL EDG-A_M1; LET R1 = SOLVE SYSTEM ECWS_M1; }' },
        { name: 'FAIL HAZARD', syntax: 'FAIL HAZARD F-MCC1 [, PH-FLOOD];', doc: 'Fails every SSC a HAZARD statement of the 3D scripts reaches (the bounding assumption). HAZARDS(), HAZARDFREQ, HAZARDSSCS and HAZARDKIND read the hazards.', example: 'CASE "MCC fire" { FAIL HAZARD F-MCC1; LET RF = SOLVE SYSTEM ECWS_B; }' },
        { name: 'FAIL SYSTEM', syntax: 'FAIL SYSTEM X [, Y];', doc: 'The whole system unavailable in the case: an SSC OOS-X (P = 1) is AND-ed into its SYSTEM WORKS, so SUBSYS and the event trees see it.', example: 'CASE "ECWS_M2 out" { FAIL SYSTEM ECWS_M2; LET F = SOLVE FACILITY; }' },
        { name: 'FOR EACH', syntax: 'FOR EACH X IN list { ... }\nFOR EACH (D, W) IN [(0.03, 0.6), (0.08, 0.3)] { ... }', doc: 'Repeats statements for each item of a list, a selection or CASES; a tuple pattern takes the items apart.', example: 'FOR EACH K IN CASES { LET R[K] = SOLVE SYSTEM (K.system) IN CASE K; }' },
        { name: 'LET', syntax: 'LET X = value;\nLET R[K] = value;', doc: 'Names a value (a number, text, list, selection or result); R[K] fills a map. LET is used instead of [X] =, which names a logic module in HtSW.', example: 'LET ALL = SSCS();\nLET R0 = SOLVE SYSTEM ECWS_M1;' },
        { name: 'PLOT', syntax: 'PLOT SCHEDULE | SCHEDULE3D | GANTT OF SR [LEVELS "scheme"];\nPLOT IMPORTANCE OF R [ENDSTATE "name"] [MEASURE FV|RAW|RRW|SWIM|BIRNBAUM|DIMU|DIMP] [TOP n];\nPLOT PREVENTION OF P;\nPLOT UNCERTAINTY OF R;\nPLOT TIMESERIES OF S [SERIES "PUMP-HOUSE|deep"];\nPLOT "title" ROWS K IN CASES X (K.cost) Y (R[K].Q) [KIND SCATTER|LINE|BAR] [LOG Y] [LABEL (K)];', doc: 'An SVG figure, shown on the Outputs tab and placed in the Evaluation Report. AS "file.svg" names the file; TITLE sets the title. PLOT IMPORTANCE OF takes a system result solved WITH IMPORTANCE, or a facility result solved WITH IMPORTANCE and ENDSTATE "name".', example: 'PLOT "Q against cost" ROWS K IN CASES X (K.cost) Y (R[K].Q) KIND SCATTER LOG Y LABEL (K);' },
        { name: 'PREVENT', syntax: 'LET P = PREVENT R LEVEL 2 [GRAIN EVENT | SSC | TEMPLATE] [CREDIT { rules }]\n    [ALWAYS sel] [NEVER sel] [PASSIVE sel] [TRUNCATION t] [COST (sel = value, ...)]\n    [RANK BY COST | SWIM | SETONLY [, ...]] [POOL n] [BEST n] [LIST ALL [LIMIT n]] [IN CASE "B"];', doc: 'Top Event Prevention Analysis. R is SYSTEM id, IE id [, id], END STATES group (end states named CD, CD_M1, ... or a pattern with * and ?), FACILITY, or a result solved in this run; its cut sets are solved fresh from the case\u2019s model at its truncation (or TRUNCATION t), never taken from a cache. A fresh solve of initiating events or end states at a truncation the background solve has not kept solves every sequence again, which can take minutes: the run shows KUREAS-SEQ\u2019s progress, and Stop ends it. Each cut set must keep at least LEVEL L protected credited variables; the minimal prevention sets are the minimal cut sets of an AND of K-of-N gates, solved by KUREAS-QUANT (the lowest-cost sets first, exact from the logic BDD). Credit rules decide, first match first, which events count: CREDIT { NOT CREDITED sel; ...; CREDITED OTHERS; } in the statement (default, as CREDIT "KUREAS default": initiating events and flags not credited, the rest credited; split fractions are never variables). GRAIN SSC makes all ordinary failure modes of an SSC one variable, TEMPLATE one per template; CCF and seismic or fire events are always variables of their own. ALWAYS seeds variables (committed equipment, or another result\u2019s set: ALWAYS P0.BEST conditions LER on the CD set); NEVER: never protected; PASSIVE: protecting one satisfies its cut sets alone. COST is the treatment burden per variable (others 1); RANK BY orders the POOL lowest-cost sets by COST (lowest), SWIM (highest sum of the variables\u2019 SWIM) and SETONLY (lowest set-only value), ties by variable ID. Cut sets that cannot reach L are shortfalls (DISPOSITION). Each PREVENT also gives a Prevention Analysis output (summary, variables, shortfalls, success paths).', example: 'LET P = PREVENT SYSTEM ECWS_B LEVEL 2 GRAIN SSC COST (SSCS(TYPE = "Valve") = 3) RANK BY COST, SWIM;\nPRINT P.COUNT, "sets; best", P.BEST, "cost", P.COST_BEST;\nTABLE PREVENTION OF P;\nTABLE PREVENTION SETS OF P TOP 5;' },
        { name: 'PRINT', syntax: 'PRINT value [, value ...];', doc: 'A line in the run log.', example: 'PRINT "Design B: Q =", R["B"].Q;' },
        { name: 'VIDEO 3D', syntax: 'VIDEO 3D OF SR [SYSTEM X, Y] [METRIC GROUPS ("Site", "M1")] [METRIC SYSTEMS (ECWS_M1, ECWS_M2)] [SIZE 960 X 600] [TITLE "t"] [AS "file"];', doc: 'an interactive video of the 3D model over the calendar of a SOLVE SCHEDULE result (an HTML page: open it from Outputs, or save it). The slider under the picture moves through time; Play runs the calendar; \u2190 and \u2192 step from one change to the next. One picture per configuration: the SSCs white to red by their probability on one log scale, the SSCs out of service at P = 1 (red). Beside it: what is out of service (with its window and reason), the operating state, and the values of the facility at that moment with their baseline (nothing out of service) and the ratio: METRIC GROUPS are the schedule\u2019s groups (the frequency of their negative end states; the default when no METRIC is given), METRIC SYSTEMS the unavailability of each system, solved in each configuration. The timeline under the slider draws the values (log scale) and the windows. \u2b07 Video (WebM) in the page records the run as a video file. In the Evaluation Report: the table of the intervals and the picture of the one with the highest first value. SYSTEM limits the systems drawn (default: all).', example: 'LET SR = SOLVE SCHEDULE "Plan";\nVIDEO 3D OF SR METRIC GROUPS ("Site") METRIC SYSTEMS (ECWS_M1, ECWS_M2) TITLE "2027 maintenance in 3D";' },
        { name: 'CONTENT', syntax: 'CONTENT "name" [TITLE "heading"] { statements }', doc: 'a section of report content: the TEXT, HEADING, TABLE, PLOT and SNAPSHOT outputs made inside the block, in order. The last run of the evaluation keeps it with the project; in Report, any report type (a custom one too) can take it as a section (add section \u203A KUREAS-WISE). It is also a section of this run\u2019s Evaluation Report.', example: 'CONTENT "ECWS design comparison" {\n    TEXT "Three ECWS designs were compared; design C has the lowest unavailability, Q = ", R["C"].Q, ".";\n    TABLE "Designs" ROWS K IN CASES COLUMNS (Q = R[K].Q, Cost = K.cost);\n}' },
        { name: 'TEXT', syntax: 'TEXT value [, value ...];', doc: 'a paragraph of a CONTENT block. The values are joined as written (put the spaces in the text); numbers are shown as in the run log.', example: 'TEXT "The best design is ", P.BEST, " (cost ", P.COST_BEST, ").";' },
        { name: 'HEADING', syntax: 'HEADING "text";', doc: 'a heading inside a CONTENT block (a table made inside one also gets its title as a heading).', example: 'HEADING "Results by design";' },
        { name: 'REDEFINE', syntax: 'REDEFINE [TRAIN_B] IN SYSTEM X AS ALLWORK(MDP-C MOV-C);', doc: 'Replaces one named HtSW module of a system\u2019s script in the case (robust to edits elsewhere in the script).', example: 'CASE "Diverse train B" { REDEFINE [TRAIN_B] IN SYSTEM ECWS_B AS ALLWORK(TDP-B MOV-B); LET R = SOLVE SYSTEM ECWS_B; }' },
        { name: 'REPORT', syntax: 'REPORT TYPE "Evaluation Report" | "a report type of the project" FORMAT (PREVIEW, MD, HTML, DOCX, PPTX);  REPORT FOR SEQ TYPE extended | SECTIONS esImpRir, domSequences FORMAT (...);', doc: 'The Evaluation Report of the run: the evaluation, models, knowledge tags, cases, solves, every table, figure and 3D picture, the checks and the script. Its hash leaves out the run date and builds, so it reproduces. Any other TYPE is one of the project\u2019s report types (Report: Detailed Technical Report, ASME/ANS RA-S-1.4 Report, Data Package, Model QA Report, or a custom type by its name), written from its saved layout; its KUREAS-WISE sections take the CONTENT of this run. REPORT FOR HA | SEQ | SYS | BAYES writes a report type of that module (TYPE: its id, for example SEQ summary, extended, detailed, qa, data; SYS summary, extended, detailed, qa, data, asme) or only some of its sections (SECTIONS: their ids, for example SEQ overallResults, domSequences, endStateImportance, esImpPc, esImpRir, esImpRrr, esImpSwim; SYS ftCutSets, impTable, impPcTable, impRirTable, impRrrTable, impSwimTable), as the Report dialog of that module would, with its saved limits and choices.', example: 'REPORT TYPE "Evaluation Report" FORMAT (PREVIEW, DOCX);\nREPORT TYPE "ECWS design memo" FORMAT (PREVIEW, DOCX);\nREPORT FOR SEQ TYPE extended FORMAT (PREVIEW, DOCX);\nREPORT FOR SEQ SECTIONS domSequences, esImpRir FORMAT (PREVIEW);' },
        { name: 'RISK LEVELS', syntax: 'RISK LEVELS "IMC 0609 SDP (delta CDF)" [, "NEI 18-04 LBE categories"];\nRISK LEVELS "Mine" METRIC EXPOSURE_DELTA UNITS /yr APPLIES TO WINDOWS { LEVEL "Green" LABEL "Very Low" COLOR "#2e9e4f" WHEN X <= 1E-6; ... };', doc: 'The risk level schemes plots and tables use: a preset, a scheme of the project (Library \u203A Project \u203A Risk Levels), or one defined in the script. Gaps and overlaps are reported.', example: 'RISK LEVELS "NEI 18-04 LBE categories";\nTABLE SEQUENCES OF F LEVELS "NEI 18-04 LBE categories";' },
        { name: 'SCALE', syntax: 'SCALE RATE BY 3 FOR sel [MODE "FTR"];', doc: 'Multiplies RATE, PROBABILITY, MEAN or FAILURE (whichever the failure mode uses). RATE, MEAN and FAILURE also multiply the rate of the selected SSCs’ leak failure modes (LEAK, from the LEAKRATE statements of the 3D scripts).', example: 'CASE "Pump rates x2" { SCALE RATE BY 2 FOR SSCS(TYPE = "Pump"); LET R = SOLVE SYSTEM ECWS_A; }' },
        { name: 'SCHEDULE', syntax: 'SCHEDULE "Plan" FROM 2027-01-01 TO 2027-12-31 [IN CASE "B"] { schedule items }', doc: 'A calendar of SSCs and systems out of service and of operating states (Schedule items section); solved with SOLVE SCHEDULE.', example: 'SCHEDULE "Plan" FROM 2027-01-01 TO 2027-12-31 {\n  OUT_OF_SERVICE EDG-A_M1 FROM 2027-03-10 08:00 TO 2027-03-13 20:00 REASON "PM";\n  MODE "FOS-2" FOR MODULE M3 FROM 2027-04-01 TO 2027-04-28;\n}' },
        { name: 'SET', syntax: 'SET MISSION_TIME = 8760 h FOR sel [MODE "FTR"];', doc: 'Sets a failure-mode value of the selected SSCs: MISSION_TIME, RATE (/h), PROBABILITY, MEAN, REPAIR_TIME, TEST_INTERVAL, PIPE_LENGTH or DEMAND_COUNT. The leak failure modes of the selected SSCs (LEAK, from the LEAKRATE statements of the 3D scripts) take MISSION_TIME (in place of MISSION), RATE and MEAN (the leak’s rate, /h, over its parts or length); the other values do not apply to them.', example: 'BASE { SET MISSION_TIME = 24 h FOR SSCS(); }' },
        { name: 'SET 3D', syntax: 'SET 3D "LK-1" DIAMETER = 0.08 IN SYSTEM X;', doc: 'A number in the statement of a system\u2019s 3D script that names the part (a leak diameter, a valve opening, a level).', example: 'CASE "8 cm break" { SET 3D "LK-1" DIAMETER = 0.08 IN SYSTEM ECWS_B; LET S = SIMULATE 3D SYSTEM ECWS_B FOR 4 h RATE 240; }' },
        { name: 'SET CCF', syntax: 'SET CCF NONE | PROJECT | BETA = 0.05 FOR sel;', doc: 'The selected SSCs\u2019 common-cause failure setting.', example: 'CASE "No CCF" { SET CCF NONE FOR SSCS(SYSTEM = ECWS_B); LET R = SOLVE SYSTEM ECWS_B; }' },
        { name: 'SET IE', syntax: 'SET IE Loss_of_Cooling FREQUENCY = 0.2 /yr;', doc: 'An initiating-event frequency for the case; its sequences scale with it (the sequence truncation is not recomputed).', example: 'CASE "LOOP x2" { SET IE LOOP FREQUENCY = 0.07 /yr; LET F = SOLVE FACILITY; }' },
        { name: 'SET SIE', syntax: 'SET SIE SIE-ECWS METHOD = "annualized";\nSET SIE SIE-ECWS ROLE MDP-A = "initiator";\nSET SIE SIE-ECWS T_A = 4380 h;', doc: 'A change to a special IE (a system\u2019s failure frequency) for the case: the method ("enabler" or "annualized"), the role of a basic event ("initiator" or "enabler"), the annualization time T_A or the mission time. The special IE must exist in KUREAS-SYS (Library > Special IEs).', example: 'CASE "Annualized" { SET SIE SIE-ECWS METHOD = "annualized"; LET F = SOLVE SIE SIE-ECWS; }' },
        { name: 'SET SETTING', syntax: 'SET SETTING TRUNCATION = 1E-12;', doc: 'An analysis setting for the case: TRUNCATION, QUANTIFICATION, CCF_MODEL, CCF_BETA, SEISMIC_G or a KUREAS-SYS settings key.', example: 'CASE "Deep truncation" { SET SETTING TRUNCATION = 1E-15; LET R = SOLVE SYSTEM ECWS_C; }' },
        { name: 'SIMULATE 3D', syntax: 'LET S = SIMULATE 3D SYSTEM X [IN CASE "B"] FOR 4 h [RATE 120] [EVERY 60 s];', doc: 'Runs the KUREAS-3D flow engine of the case\u2019s 3D model by stepping its clock, sampling the status lines every EVERY and at each engine step; read with SERIES, PEAK, PEAKTIME and TIMES.', example: 'LET S = SIMULATE 3D SYSTEM ECWS_B FOR 4 h RATE 240 EVERY 60 s;\nPRINT PEAK(SERIES(S, "PUMP-HOUSE", "deep"));' },
        { name: 'SNAPSHOT 3D', syntax: 'SNAPSHOT 3D [SYSTEM X, Y] [IN CASE "B"] [COLOR PROBABILITY | PLAIN | PREVENTION P] [AT 2027-03-12 OF SR] [AT TIME t] [HAZARD "F-MCC1" | ALL] [SIZE 1200 X 800] [TITLE "t"] AS "file.png";', doc: 'A picture of the case\u2019s 3D model: SSCs white to red by probability; AT a schedule date its out-of-service SSCs grey; AT TIME the flow state at that simulated time; HAZARD its source, reach and the SSCs it reaches.', example: 'SNAPSHOT 3D SYSTEM ECWS_B IN CASE "8 cm break" AT TIME 13 min TITLE "Peak flooding" AS "peak.png";' },
        { name: 'SOLVE FACILITY', syntax: 'LET F = SOLVE FACILITY [IN CASE "B"] [FOS "FOS-2"] [WITH IMPORTANCE];\nLET R = SOLVE IE name [, name] [WITH IMPORTANCE];', doc: 'Initiating events through KUREAS-SEQ (the event trees with the case\u2019s systems): F.NEGATIVE, F.FREQUENCY, F.<end state>, F.<IE name>. WITH IMPORTANCE also gives the importance measures (FV, RAW, RRW, SWIM, Birnbaum, DIM; TABLE IMPORTANCE shows the ones chosen in PROJECT Settings) of the basic events for each negative end state, all the solved initiating events together; read them with TABLE IMPORTANCE OF F ENDSTATE "name" and PLOT IMPORTANCE OF F ENDSTATE "name".', example: 'LET F = SOLVE FACILITY WITH IMPORTANCE;\nTABLE IMPORTANCE OF F ENDSTATE "CD" TOP 10;\nPLOT IMPORTANCE OF F ENDSTATE "CD" MEASURE FV;' },
        { name: 'SOLVE SCHEDULE', syntax: 'LET SR = SOLVE SCHEDULE "Plan" [GROUPS (M1 = "*_M1", Site = "*")] [WITH UNCERTAINTY [SAMPLES 1000]];', doc: 'Each configuration of the schedule solved once (SOLVE FACILITY); groups sum the negative end states by name (default: module suffixes and Site). WITH UNCERTAINTY adds the 5th\u201395th band. Read with PEAK, CUMULATIVE, INCREMENTAL and TABLE WINDOWS.', example: 'LET SR = SOLVE SCHEDULE "Plan" WITH UNCERTAINTY;\nPRINT CUMULATIVE(SR, "Site"), CUMULATIVE(SR, "Site", "P95");' },
        { name: 'SOLVE SIE', syntax: 'LET R = SOLVE SIE SIE-ECWS [IN CASE "B"] [WITH UNCERTAINTY [SAMPLES 10000]];', doc: 'A special IE through KUREAS-SYS, on the case\u2019s model: R.F (the failure frequency, /yr), R.NCUTSETS, R.METHOD; with uncertainty R.MEAN, R.P05, R.P50, R.P95, R.SD (the initiator/enabler method; seeded from SEED). SET SIE changes its method or roles in a case.', example: 'LET R0 = SOLVE SIE SIE-ECWS;\nCASE "Pump rate x3" { SCALE RATE BY 3 FOR MDP-A; LET R1 = SOLVE SIE SIE-ECWS; }\nPRINT R0.F, R1.F;' },
        { name: 'SOLVE SYSTEM', syntax: 'LET R = SOLVE SYSTEM X [IN CASE "B"] [WITH IMPORTANCE] [WITH UNCERTAINTY [SAMPLES 10000]] [KEEP 100];', doc: 'A system through KUREAS-SYS (its compiler and solver, at the case\u2019s truncation): R.Q, R.NCUTSETS, R.METHOD, R.TOP, R.<basic event>; with uncertainty R.MEAN, R.P05, R.P50, R.P95, R.SD. SOLVE SYSTEM (K.system) takes the name from a value.', example: 'LET R = SOLVE SYSTEM ECWS_C WITH IMPORTANCE, UNCERTAINTY SAMPLES 5000;\nPLOT UNCERTAINTY OF R;' },
        { name: 'SWEEP', syntax: 'SWEEP V OVER [1E-5, 1E-4] [FROM "B"] { SET RATE = V FOR sel; LET R[V] = SOLVE SYSTEM X; }', doc: 'One case per value (named "B | V = 1E-5"), each inheriting FROM.', example: 'SWEEP BETA OVER [0.02, 0.05, 0.1] { SET CCF BETA = BETA FOR SSCS(MODULE = M1); LET Q[BETA] = SOLVE SYSTEM ECWS_M1; }' },
        { name: 'TABLE', syntax: 'TABLE "title" ROWS K IN CASES COLUMNS (Q = R[K].Q, Cost = K.cost) [AS "file.csv"];\nTABLE CUTSETS | IMPORTANCE | SEQUENCES | ENDSTATES OF R [ENDSTATE "name"] [TOP n] [LEVELS "scheme"];\nTABLE PREVENTION OF P [, P2] | PREVENTION SETS OF P [TOP n] | SHORTFALL OF P | CHECK OF C;\nTABLE COMPARE [IMPORTANCE] OF R1, R2;\nTABLE WINDOWS OF SR [LEVELS "scheme"] [WHERE LEVEL >= "White"];', doc: 'A table on the Outputs tab (and a CSV file): from any values, or from a result. TABLE IMPORTANCE OF takes a system result solved WITH IMPORTANCE, or a facility result solved WITH IMPORTANCE and ENDSTATE "name" (a negative end state).', example: 'TABLE CUTSETS OF R["B"] TOP 10 AS "Design B cut sets.csv";' },
        { name: 'USE SCRIPT', syntax: "USE SCRIPT ''' SYSTEM WORKS = ...; ''' FOR SYSTEM X;\nUSE SCRIPT OF SYSTEM Y FOR SYSTEM X;", doc: 'Replaces a system\u2019s whole HtSW script in the case (text, or another system\u2019s script).', example: 'CASE "C logic" { USE SCRIPT OF SYSTEM ECWS_C FOR SYSTEM ECWS_B; LET R = SOLVE SYSTEM ECWS_B; }' }
    ],
    schedule: [
        { name: 'MODE', syntax: 'MODE "FOS-2" [FOR MODULE M3 | FOR IES "*_M3"] FROM ... TO ...;', doc: 'An operating state for a window: for the facility, or for one module\u2019s IEs (names ending _M3 or -M3), or for IEs matching a pattern.' },
        { name: 'MODES FROM HA', syntax: 'MODES FROM HA [FOR MODULE M2 | FOR IES "*_M2"] [STARTING 2027-01-01] [OFFSET 120 DAYS];', doc: 'The hazard analysis\u2019s operating schedule repeated over the calendar as MODE windows, from the HA schedule\u2019s own FROM date when it has one (else this SCHEDULE\u2019s FROM, or STARTING); FOR MODULE applies it to one module, OFFSET staggers it.' },
        { name: 'OUT_OF_SERVICE', syntax: 'OUT_OF_SERVICE sel [MODE "FTR"] FROM ... TO ... [REASON "PM"];\nOUT_OF_SERVICE SYSTEM ECWS_M1 FROM ... TO ...;', doc: 'SSCs (failed for the window) or a whole system (as FAIL SYSTEM) out of service.' }
    ],
    selections: [
        ['FAILURE_MODEL = RUN', 'SSCs with that failure model'], ['ID LIKE "MDP*"', 'SSCs whose name matches (* and ?)'], ['MODULE = M1', 'SSCs of a reactor module'],
        ['SSC(MDP-A), MDP-A', 'One SSC by name (a bare name is a selection)'], ['SSCS(), ALL', 'Every SSC of the project (an SSC named ALL is written "ALL" or SSC(ALL))'], ['SYSTEM = ECWS_B', 'The SSCs a system uses (through SUBSYS)'],
        ['EVENTS(KIND = CCF), EVENTS(PROBABILITY > 2E-2), EVENTS(FAILURE_MODEL IN ("TRUE", "FALSE", "IGNORE")), EVENTS(SSC LIKE "AOV*", SYSTEM = X)', 'Basic events (credit rules and PREVENT): fields SSC, FAILURE_MODE, FAILURE_MODEL, PROBABILITY, SYSTEM, MODULE, TYPE, TEMPLATE, KIND (IE, CCF, SEIS, FIRE, LEAK, SPECIAL, FLAG, ORDINARY), ID, DESCRIPTION; =, !=, <, >, IN (...), LIKE'],
        ['IES()', 'The initiating events of a Prevention Analysis'], ['P.BEST, P.SET(k), P.MANDATORY', 'A prevention set: a selection in ALWAYS, FAIL and SNAPSHOT'],
        ['TEMPLATE = T', 'SSCs using a template'], ['TRAIN = A', 'SSCs of a train'], ['TYPE = "Pump"', 'SSCs of an SSC type'], ['A + B, A - B, A * B', 'Union, difference and intersection of selections']
    ],
    functions: [
        ['ABS(x)', 'Absolute value'], ['COUNT(list)', 'Number of items'], ['CUMULATIVE(SR, "group" [, "P95"])', 'Integral of a schedule group\u2019s frequency over the calendar (/yr \u00D7 yr); a third argument MEAN, P05, P50 or P95 with WITH UNCERTAINTY'],
        ['DAYS(d1, d2)', 'Days between two dates'], ['ENDSTATES(F)', 'The end states of an IE or facility result, largest frequency first (a list)'], ['IENAMES(F)', 'The initiating events of an IE or facility result (a list)'],
        ['NEGATIVE(F [, "IE"])', 'The negative end state frequency of a result, or of one of its IEs'], ['SEQUENCE(F, "IE", n)', 'The frequency of sequence n of an IE\u2019s event tree in a result'], ['ENDSTATE(F, "CD")', 'An end state\u2019s frequency in an IE or facility result'], ['EXP(x)', 'e to the power x'],
        ['FRAGILITY(LOGNORMAL, load, AM = median, BETA = beta)', 'PHI(ln(load/AM)/BETA): the lognormal fragility at that load'], ['HAZARDFREQ("F-MCC1")', 'A hazard\u2019s frequency (/yr)'],
        ['HAZARDKIND("F-MCC1")', 'A hazard\u2019s kind (FIRE, FLOOD, ...)'], ['HAZARDS()', 'The names of the hazards of the case\u2019s 3D scripts'], ['HAZARDSSCS("F-MCC1")', 'The SSCs a hazard reaches (a selection)'],
        ['HOURS(d1, d2)', 'Hours between two dates'], ['IF(condition, a, b)', 'a when the condition holds, else b (only the chosen value is worked out)'], ['INCREMENTAL(SR, "group" [, "MEAN"])', 'Sum over the intervals of the increase \u00D7 hours / 8760'],
        ['LEN(x)', 'Length of a list or text'], ['LEVEL("scheme", x)', 'The name of the risk level x falls in'], ['LEVELCOLOR("scheme", x)', 'The colour of that level'],
        ['LN(x)', 'Natural logarithm'], ['LOG10(x)', 'Base-10 logarithm'], ['MAX(...)', 'Largest value'], ['MEAN(...)', 'Mean value'], ['MIN(...)', 'Smallest value'],
        ['PEAK(list) | PEAK(SR, "group" [, "P95"])', 'Largest value of a series, or a schedule group\u2019s peak frequency'], ['PEAKTIME(S, "PUMP-HOUSE", "deep")', 'The simulated time of a status field\u2019s peak (a time)'],
        ['PHI(z)', 'The standard normal CDF'], ['ROUND(x [, digits])', 'Rounded value'], ['SERIES(S, "PUMP-HOUSE", "deep")', 'A status-line field over the samples of a SIMULATE 3D run (lengths in metres)'],
        ['SQRT(x)', 'Square root'], ['SUM(...) | SUM(x FOR (a, b) IN list)', 'Sum of values, or of an expression over a list'], ['TEXT(x)', 'A value as text'], ['TIMES(S)', 'The sample times of a SIMULATE 3D run (s)']
    ],
    results: [
        ['Case K', 'K.NAME, K.<attribute> (from ATTRIBUTES)'],
        ['IE / facility result F', 'F.NEGATIVE, F.FREQUENCY, F.IES, F.CASE, F.<end state>, F.<IE name> (its negative frequency)'],
        ['Schedule result SR', 'SR.GROUPS, SR.CONFIGURATIONS, SR.INTERVALS, SR.WINDOWS, SR.NAME, SR.CASE, SR.<group> (its baseline /yr)'],
        ['Prevention result P (PREVENT)', 'P.COUNT, P.EXHAUSTIVE, P.BEST, P.SET(k), P.MANDATORY, P.OPTIONAL, P.SIZE_MIN, P.SIZE_MAX, P.COST_BEST, P.SWIM_BEST, P.SETONLY_BEST, P.SHORTFALL (open), P.NOTCREDITED, P.BASELINE, P.CUTSETS, P.VARIABLES'],
        ['Prevention check C (CHECK PREVENTION)', 'C.BASELINE, C.SETONLY, C.RATIO, C.RESIDUAL (residual cut sets), C.EMPTY, C.LEVEL'],
        ['Selection', 'sel.COUNT'],
        ['Simulation S', 'S.SAMPLES, S.SECONDS, S.END, S.COMPLETE, S.RATE, S.CASE'],
        ['System result R', 'R.Q (also P), R.METHOD, R.NCUTSETS, R.TRUNCATION, R.TOP, R.CASE, R.<basic event>; with uncertainty R.MEAN, R.P05, R.P50 (MEDIAN), R.P95, R.SD, R.SAMPLES']
    ],
    units: [
        ['Dose', 'rem, mrem, Sv, mSv'], ['Length', 'm, cm, mm, km, ft, in'], ['Money', 'USD, kUSD, MUSD'],
        ['Rate', '/h (/hr, /hour), /d (/day), /yr (/y, /year)'], ['Time', 's, min, h (hr, hrs, hour, hours), d (day, days), wk (week, weeks), yr (y, year, years)']
    ],
    risk: [
        ['IMC 0609 SDP (delta CDF)', 'EXPOSURE_DELTA (/yr): Green \u2264 1E-6, White \u2264 1E-5, Yellow \u2264 1E-4, Red above'],
        ['NEI 18-04 LBE categories', 'FREQUENCY of a sequence (/yr): AOO > 1E-2, DBE 1E-4 to 1E-2, BDBE 5E-7 to 1E-4, below BDBE'],
        ['NUMARC 93-01 (ICDP)', 'INCREMENTAL_PROBABILITY: normal work controls < 1E-6, risk management actions 1E-6 to 1E-5, not normally entered above'],
        ['Metrics', 'CONSEQUENCE, DELTA_FREQUENCY, EXPOSURE_DELTA, EXPRESSION, FC_TARGET_RATIO, FREQUENCY, INCREMENTAL_PROBABILITY, PROBABILITY']
    ],
    comments: [
        ['# text', 'A comment to the end of the line'], ["''' text '''", 'A block comment (several lines); the first one describes the evaluation'],
        ['@assumption { text }', 'A knowledge tag: listed in the Evaluation Report (also @source, @note, @todo, @question, @decision, @uncertainty)'],
        ['@unmodeled SYSTEM X { connecting piping }', 'An unmodeled element a credited success path needs (Prevention Analysis checklist in the report)'],
        ['CREDIT { NOT CREDITED IES(); NOT CREDITED EVENTS(PROBABILITY > 2E-2); CREDITED OTHERS; }', 'Credit rules of a PREVENT, first match first, written in the PREVENT (see the example: Prevention Analysis with credit rules of your own)']
    ],
    examples: [
        { title: 'Solve one system', script: "EVALUATION \"One system\";\nLET R = SOLVE SYSTEM ECWS_M1 WITH IMPORTANCE;\nPRINT \"ECWS_M1: Q =\", R.Q, \"from\", R.NCUTSETS, \"cut sets (\", R.METHOD, \")\";\nTABLE CUTSETS OF R TOP 10;\nTABLE IMPORTANCE OF R TOP 10;" },
        { title: 'Solve all systems', script: "EVALUATION \"All systems\";\nFOR EACH S IN SYSTEMS() { LET R[S] = SOLVE SYSTEM (S); }\nTABLE \"Every system of the project\" ROWS S IN SYSTEMS() COLUMNS (Q = R[S].Q, CutSets = R[S].NCUTSETS, Method = R[S].METHOD);" },
        { title: 'Solve one event tree', script: "EVALUATION \"One event tree\";\nLET T = SOLVE IE LONC_M1;\nPRINT \"LONC_M1: IE\", T.FREQUENCY, \"/yr, negative end states\", T.NEGATIVE, \"/yr\";\nTABLE SEQUENCES OF T;\nTABLE ENDSTATES OF T;" },
        { title: 'Solve all event trees', script: "EVALUATION \"All event trees\";\nLET F = SOLVE FACILITY;\nTABLE \"Event trees\" ROWS I IN IENAMES(F) COLUMNS (Negative = NEGATIVE(F, I), Share = NEGATIVE(F, I) / F.NEGATIVE);\nPRINT \"Facility: negative end states\", F.NEGATIVE, \"/yr\";" },
        { title: 'Solve specific event tree sequences', script: "EVALUATION \"Specific sequences\";\nLET T = SOLVE IE LONC_M1, LONC_M2;\n# sequence 2 of each event tree (the failed system branch)\nPRINT \"LONC_M1 sequence 2:\", SEQUENCE(T, \"LONC_M1\", 2), \"/yr\";\nPRINT \"LONC_M2 sequence 2:\", SEQUENCE(T, \"LONC_M2\", 2), \"/yr\";\nTABLE \"Sequence 2 of each event tree\" ROWS I IN IENAMES(T) COLUMNS (Sequence2 = SEQUENCE(T, I, 2));" },
        { title: 'Solve an end state', script: "EVALUATION \"One end state\";\nLET F = SOLVE FACILITY;\nPRINT \"CD_M1:\", ENDSTATE(F, \"CD_M1\"), \"/yr (\", F.CD_M1 / F.NEGATIVE, \"of the negative end states)\";" },
        { title: 'Importance of an end state', script: "EVALUATION \"End state importance\";\nLET F = SOLVE FACILITY WITH IMPORTANCE;\nTABLE IMPORTANCE OF F ENDSTATE \"CD_M1\" TOP 10;\nPLOT IMPORTANCE OF F ENDSTATE \"CD_M1\" MEASURE FV TOP 10;" },
        { title: 'Solve all end states', script: "EVALUATION \"All end states\";\nLET F = SOLVE FACILITY;\nTABLE ENDSTATES OF F;\nTABLE \"End states, largest first\" ROWS E IN ENDSTATES(F) COLUMNS (Frequency = ENDSTATE(F, E));" },
        { title: 'IE occurs (conditional on one initiating event)', script: "EVALUATION \"LONC_M1 occurs\";\n'''\nOne initiating event certain (frequency 1 per year) and the others not occurring: the end state\nfrequencies are then the conditional probabilities given that the IE has occurred.\n'''\nCASE \"LONC_M1 occurs\" {\n  SET IE LONC_M1 FREQUENCY = 1 /yr;\n  SET IE LONC_M2 FREQUENCY = 0 /yr;\n  SET IE LONC_M3 FREQUENCY = 0 /yr;\n}\nLET F = SOLVE FACILITY IN CASE \"LONC_M1 occurs\";\nPRINT \"Conditional probability of a negative end state given LONC_M1:\", F.NEGATIVE;\nTABLE ENDSTATES OF F;" },
        { title: 'Compare base case to what-if case (an SSC failed)', script: "EVALUATION \"Baseline against MDP-A_M1 failed\";\n# the project baseline\nLET R0 = SOLVE SYSTEM ECWS_M1 WITH IMPORTANCE;\nLET F0 = SOLVE FACILITY;\n# the what-if case: pump A of module 1 failed\nCASE \"MDP-A_M1 failed\" { FAIL MDP-A_M1; }\nLET R1 = SOLVE SYSTEM ECWS_M1 IN CASE \"MDP-A_M1 failed\" WITH IMPORTANCE;\nLET F1 = SOLVE FACILITY IN CASE \"MDP-A_M1 failed\";\n# fault tree: the system, cut sets and importance side by side\nTABLE COMPARE OF R0, R1;\nTABLE COMPARE IMPORTANCE OF R0, R1;\n# event trees: every end state, baseline and case\nTABLE \"End states: baseline and MDP-A_M1 failed\" ROWS E IN ENDSTATES(F0) COLUMNS (Baseline = ENDSTATE(F0, E), Failed = ENDSTATE(F1, E), Ratio = ENDSTATE(F1, E) / ENDSTATE(F0, E));\nPRINT \"ECWS_M1 Q:\", R0.Q, \"->\", R1.Q, \"; negative end states:\", F0.NEGATIVE, \"->\", F1.NEGATIVE, \"/yr\";" },
        { title: 'Design iterations: three designs, cost per avoided unavailability', script: "'''\nWISE: ECWS design iterations under cost constraints\n@assumption { Capital costs are representative installed costs }\n'''\nEVALUATION \"ECWS design iterations\" SEED 20261017;\nBASE { SET MISSION_TIME = 24 h FOR SSCS(); }\nCASE \"A\" ATTRIBUTES (system = \"ECWS_A\", cost = 2.40E6 USD) { }\nCASE \"B\" ATTRIBUTES (system = \"ECWS_B\", cost = 2.95E6 USD) { }\nCASE \"C\" ATTRIBUTES (system = \"ECWS_C\", cost = 3.58E6 USD) { }\nFOR EACH K IN CASES { LET R[K] = SOLVE SYSTEM (K.system) IN CASE K WITH IMPORTANCE; }\nTABLE \"Designs\" ROWS K IN CASES COLUMNS (Q = R[K].Q, \"Reduction vs A\" = R[\"A\"].Q / R[K].Q, Cost = K.cost) AS \"designs.csv\";\nASSERT R[\"C\"].Q < R[\"B\"].Q \"Diversity improves on co-located redundancy\";\nREPORT TYPE \"Evaluation Report\" FORMAT (PREVIEW, DOCX);" },
        { title: 'What if: an SSC out, a rate doubled, a system failed', script: "EVALUATION \"What-if changes\" SEED 1;\nLET R0 = SOLVE SYSTEM ECWS_B;\nCASE \"MDP-A out\" { FAIL MDP-A; LET R1 = SOLVE SYSTEM ECWS_B; }\nCASE \"Pump rates x2\" { SCALE RATE BY 2 FOR SSCS(TYPE = \"Pump\"); LET R2 = SOLVE SYSTEM ECWS_B; }\nCASE \"ECWS_B out\" { FAIL SYSTEM ECWS_B; LET F = SOLVE FACILITY; }\nTABLE COMPARE OF R0, R1 TOP 10;\nPRINT \"Base\", R0.Q, \"MDP-A out\", R1.Q, \"rates x2\", R2.Q;" },
        { title: 'Uncertainty and importance (single fault tree)', script: "EVALUATION \"ECWS_C uncertainty\" SEED 7;\nLET R = SOLVE SYSTEM ECWS_C WITH IMPORTANCE, UNCERTAINTY SAMPLES 10000;\nPRINT \"Mean\", R.MEAN, \"5th\", R.P05, \"95th\", R.P95;\nPLOT UNCERTAINTY OF R;\nPLOT IMPORTANCE OF R MEASURE FV TOP 10;" },
        { title: 'Cut sets, uncertainty, and importance (all fault trees)', script: "EVALUATION \"All fault trees\" SEED 7;\n'''\nEvery system of the project solved with its cut sets, importance measures and uncertainty: one summary table,\nthen each system's top cut sets, most important events and uncertainty.\n'''\nFOR EACH S IN SYSTEMS() { LET R[S] = SOLVE SYSTEM (S) WITH IMPORTANCE, UNCERTAINTY SAMPLES 2000; }\nTABLE \"Every fault tree: point estimate, uncertainty and cut sets\" ROWS S IN SYSTEMS() COLUMNS (Q = R[S].Q, Mean = R[S].MEAN, P05 = R[S].P05, P95 = R[S].P95, CutSets = R[S].NCUTSETS, Method = R[S].METHOD);\nFOR EACH S IN SYSTEMS() {\n  TABLE CUTSETS OF R[S] TOP 5;\n  TABLE IMPORTANCE OF R[S] TOP 5;\n  PLOT UNCERTAINTY OF R[S];\n}" },
        { title: 'Configuration risk of a maintenance plan, with its uncertainty', script: "EVALUATION \"Site 2027 configuration risk\" SEED 2027;\nRISK LEVELS \"IMC 0609 SDP (delta CDF)\";\nSCHEDULE \"Plan\" FROM 2027-01-01 TO 2027-12-31 {\n  MODES FROM HA FOR MODULE M3;\n  OUT_OF_SERVICE EDG-A_M1 FROM 2027-03-10 08:00 TO 2027-03-13 20:00 REASON \"PM\";\n  OUT_OF_SERVICE SYSTEM ECWS_M2 FROM 2027-06-02 TO 2027-06-04 REASON \"Overhaul\";\n}\nLET SR = SOLVE SCHEDULE \"Plan\" WITH UNCERTAINTY SAMPLES 1000;\nPRINT \"Incremental P:\", INCREMENTAL(SR, \"Site\"), \"95th:\", INCREMENTAL(SR, \"Site\", \"P95\");\nTABLE WINDOWS OF SR LEVELS \"IMC 0609 SDP (delta CDF)\";\nPLOT SCHEDULE OF SR;\nPLOT GANTT OF SR LEVELS \"IMC 0609 SDP (delta CDF)\";" },
        { title: 'Risk over a maintenance schedule as a 3D video (slider, out of service, SSC probabilities, site and system values)', script: "EVALUATION \"Site 2027 maintenance in 3D\";\n'''\nHow the site's risk and the emergency cooling water systems change as the 2027 maintenance plan takes SSCs and a system out of service.\nOpen the video in Outputs: move the slider (or press Play) to see what is out of service, the SSCs shaded white to red by\ntheir failure probability (out of service at 1), and the site's negative end-state frequency and the ECWS unavailabilities against\nthe baseline. Save it as an HTML page, or as a WebM video from the page.\n@assumption { Out-of-service SSCs are failed (P = 1) for the whole window }\n'''\nSCHEDULE \"Plan\" FROM 2027-01-01 TO 2027-12-31 {\n  OUT_OF_SERVICE EDG-A_M1 FROM 2027-03-10 08:00 TO 2027-03-13 20:00 REASON \"PM\";\n  OUT_OF_SERVICE MDP-A_M1 FROM 2027-03-12 08:00 TO 2027-03-15 16:00 REASON \"Pump seal\";\n  OUT_OF_SERVICE SYSTEM ECWS_M2 FROM 2027-06-02 TO 2027-06-04 REASON \"Overhaul\";\n  OUT_OF_SERVICE EDG-A_M1 FROM 2027-09-20 TO 2027-09-22 REASON \"Governor overhaul\";\n}\nLET SR = SOLVE SCHEDULE \"Plan\";\nVIDEO 3D OF SR METRIC GROUPS (\"Site\") METRIC SYSTEMS (ECWS_M1, ECWS_M2) TITLE \"2027 maintenance: SSCs, ECWS and site risk\";\nTABLE WINDOWS OF SR;\nPRINT \"Peak site frequency\", PEAK(SR, \"Site\"), \"/yr; incremental probability\", INCREMENTAL(SR, \"Site\");\nREPORT TYPE \"Evaluation Report\" FORMAT (PREVIEW);" },
        { title: 'Flood spectrum through the 3D flow engine', script: "EVALUATION \"Design B flood spectrum\" SEED 1;\nLET BINS = [(0.03, 0.6), (0.08, 0.3), (0.15, 0.1)];   # (break diameter m, weight)\nFOR EACH (D, W) IN BINS {\n  CASE (\"break \" + TEXT(D) + \" m\") {\n    SET 3D \"LK-1\" DIAMETER = D IN SYSTEM ECWS_B;\n    LET S[D] = SIMULATE 3D SYSTEM ECWS_B FOR 4 h RATE 240 EVERY 60 s;\n    SNAPSHOT 3D SYSTEM ECWS_B AT TIME (PEAKTIME(S[D], \"PUMP-HOUSE\", \"deep\")) AS (\"break_\" + TEXT(D) + \".png\");\n  }\n  LET DEPTH[D] = PEAK(SERIES(S[D], \"PUMP-HOUSE\", \"deep\"));\n  LET P[D] = FRAGILITY(LOGNORMAL, DEPTH[D], AM = 0.35 m, BETA = 0.30);\n}\nPRINT \"P(both trains lost | break) =\", SUM(W * P[D] FOR (D, W) IN BINS);" },
        { title: 'Prevention Analysis of one system (level 2)', script: "EVALUATION \"ECWS_M1 prevention\";\n'''\nWhich SSCs, if made highly reliable, leave every cut set of ECWS_M1 with two protected SSCs (one failure tolerated)?\n@assumption { Treatment burden: 1 per SSC, valves 3 (stroke testing and diagnostics) }\n'''\nLET P = PREVENT SYSTEM ECWS_M1 LEVEL 2 GRAIN SSC COST (SSCS(TYPE = \"Valve\") = 3) RANK BY COST, SWIM;\nPRINT P.COUNT, \"minimal prevention sets; best\", P.BEST, \"cost\", P.COST_BEST, \"shortfalls\", P.SHORTFALL;\nTABLE PREVENTION OF P;\nTABLE PREVENTION SETS OF P TOP 5;\nTABLE SHORTFALL OF P;\nLET C = CHECK PREVENTION P.BEST ON P WITH IMPORTANCE;\nTABLE CHECK OF C;\nPLOT PREVENTION OF P;\nREPORT FORMAT (PREVIEW, MD);" },
        { title: 'Prevention Analysis with credit rules of your own', script: "EVALUATION \"ECWS_M1 prevention, own credit rules\";\n'''\nCredit rules say which basic events a Prevention Analysis may count on (credit) to be made highly reliable.\nThey are read top to bottom and the first rule that matches an event decides. A selection is IES(), EVENTS(...) or a list of names.\nWithout CREDIT the KUREAS default applies: initiating events and flags (house events, TRUE / FALSE) are not credited, every other event is.\n'''\nLET P = PREVENT SYSTEM ECWS_M1 LEVEL 2 GRAIN SSC CREDIT {\n    NOT CREDITED IES();\n    NOT CREDITED EVENTS(KIND = FLAG);\n    NOT CREDITED EVENTS(KIND = CCF) @assumption { a common-cause failure is not prevented one SSC at a time };\n    NOT CREDITED EVENTS(PROBABILITY > 2E-2) @assumption { an event more likely than 0.02 cannot be made highly reliable };\n    CREDITED OTHERS;\n};\nPRINT P.COUNT, \"minimal prevention sets; best\", P.BEST, \"shortfalls\", P.SHORTFALL;\nTABLE PREVENTION OF P;\nTABLE SHORTFALL OF P;\nREPORT FORMAT (PREVIEW, MD);" },
        { title: 'Prevention Analysis: core damage, then large early release on it', script: "EVALUATION \"CD and LER prevention\";\n'''\nThe consequence-binned staircase: core damage prevented to level 2; large early release to level 3 with the CD set taken as protected.\n'''\nLET PCD = PREVENT END STATES CD LEVEL 2 CREDIT { NOT CREDITED IES(); NOT CREDITED EVENTS(KIND = FLAG); NOT CREDITED EVENTS(PROBABILITY > 2E-2) @assumption { P > 0.02 cannot be made highly reliable }; CREDITED OTHERS; };\nLET PLER = PREVENT END STATES LER LEVEL 3 ALWAYS PCD.BEST;\nPRINT \"CD set\", PCD.BEST, \"; LER additions\", PLER.BEST;\nTABLE PREVENTION OF PCD, PLER;\nTABLE SHORTFALL OF PCD;\nLET C = CHECK PREVENTION PCD.BEST ON PCD;\nTABLE CHECK OF C;" },
        { title: 'A fire at a cabinet (HAZARD of a 3D script)', script: "EVALUATION \"MCC fire\" SEED 1;\nPRINT \"Hazards:\", HAZARDS();\nCASE \"MCC fire\" { FAIL HAZARD F-MCC1; LET RF = SOLVE SYSTEM ECWS_B; }\nLET R0 = SOLVE SYSTEM ECWS_B;\nPRINT \"Q given the fire:\", RF.Q, \"; fire contribution:\", HAZARDFREQ(\"F-MCC1\") * (RF.Q - R0.Q), \"/yr\";\nSNAPSHOT 3D SYSTEM ECWS_B HAZARD \"F-MCC1\" AS \"fire.png\";" }
    ]
};

var API = { PA_DEFAULT_RULES: PA_DEFAULT_RULES, parseCredit: function (text) { return parse(String(text || ''), { credit: true }).rules; }, REF: REF, PRESETS: PRESETS, METRICS: METRICS, classify: classify, checkScheme: checkScheme, ruleText: ruleText, VERSION: VERSION, parse: parse, lex: lex, run: run, compare: compare, hash: hash, stable: stable, REFERENCE: REFERENCE, toMarkdown: toMarkdown, toHtml: toHtml, _phi: phi };
if (typeof module !== 'undefined' && module.exports) module.exports = API;
root.KUREAS_WISE = API;
})(typeof window !== 'undefined' ? window : globalThis);
/* KUREAS-WISE END */
