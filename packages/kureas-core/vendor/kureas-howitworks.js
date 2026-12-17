/* KUREAS-HOWITWORKS BEGIN v0.12.5 sha256:25318363adf50df38bec1841d54af7b06e8dd64d295da50072edcdbcfd1d9bc9 */
/* KUREAS-HOWITWORKS — HtSW compiler for KUREAS-QUANT (Specification KUREAS-HOWITWORKS).
 * The parser and analysis-input functions are taken verbatim from KUREAS-SYS (sha256 97b57d52cc99bf26ac124d7fe8ae3d9fdbf2c6431334f1c4e3ef67b4b9182533);
 * the HtFW event-tree language (0.8.0) from tools/howitworks/htfw-source.js (sha256 fa0deab58820196d96fc7a8aaa22ff83dd144b1ee96702a574cfb1c09f441de7), first taken from KUREAS-SEQ 1.3.10;
 * regenerate with tools/build-howitworks.js rather than editing them here. */
// Failure-model probabilities come from KUREAS-QUANT (loaded before this block in the apps; required in Node).
if (typeof KUREAS_QUANT === 'undefined' && typeof require === 'function') globalThis.KUREAS_QUANT = require('./kureas-quant.js');
function KUREAS_HOWITWORKS_FACTORY() {
const VERSION = '0.13.0';   // 0.13.0: a system's analysis inputs take KUREAS-SYS's sysApplyAnalysis (the hazard view: random, or the screening view); the event-tree parser skips the hazard lines of KUREAS-SEQ (SEISMIC NONE / GROUP, FIRE AT / IN, LEAK)   // 0.12.5: every COMBINE becomes its gate in place, so the AND / OR, parentheses, UNLESS, WHEN and RELIES ON of its statement stay (COMBINE(2, A, B, C) OR D was solved as AND)     // 0.12.4: SUBSYS keeps the system's name; an SSC named like the system stays that SSC (only SUBSYS reaches the system)     // 0.12.3: SUBSYS: the system's module is <ID>-SYSTEM when an SSC or name in the logic is spelled like the system ID     // 0.12.2: CCFMODEL(m) in a system's script sets the CCF treatment of its SSCs (ccfModelOf, ccfModelArgs, applyCcfModel)     // 0.12.1: the compile works in a module without the KUREAS-SYS seismic/fire/3D-length functions (KUREAS-SEQ)
// Closure inputs of SYS's parser (component state in KUREAS-SYS), set for each compilation.
let systems = [], activeSystemId = null;
let sysProjectElements = [];   // 1.8.46: the project's Project Elements, set for each compilation (events that belong to no system)
const BE_FM_SEP = '\u001F';

function beCCFKey(prefix, failureMode) { return BE_CCF_MARK + String(prefix) + (failureMode ? BE_FM_SEP + failureMode : ''); }

const ENN_KEYWORDS = ['SSC', 'FM', 'BE', 'CCF', 'TEXT'];

function ennParse(text) {
            const E = { ssc: new Map(), sscWild: [], fm: new Map(), fmWild: [], be: new Map(), ccf: new Map(), text: [], count: 0, errors: [] };
            const where = new Map();
            const unq = (v) => { const t = String(v || '').trim(); return /^(["'])(.*)\1$/.test(t) ? t.slice(1, -1).trim() : t; };
            const esc = (v) => v.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
            String(text || '').split(/\r?\n/).forEach((raw, i) => {
                const line = i + 1;
                const t = raw.replace(/\/\/.*$/, '').trim().replace(/;\s*$/, '');
                if (!t) return;
                const err = (msg) => E.errors.push({ line, text: raw.trim(), msg });
                const m = t.match(/^([A-Za-z]+)\s*\((.*)\)\s*=\s*(.*)$/);
                if (!m) return err('not a rule; write KEYWORD(ID) = SHORT_ID');
                const kw = m[1].toUpperCase();
                if (!ENN_KEYWORDS.includes(kw)) return err('unknown keyword ' + m[1] + ' (use ' + ENN_KEYWORDS.join(', ') + ')');
                const args = m[2].split(',').map(unq);
                const rhs = unq(m[3]);
                const nArgs = kw === 'BE' ? [2] : [1];
                if (!nArgs.includes(args.length) || args.some(a => !a)) return err(kw === 'BE' ? 'BE takes an SSC ID and a failure-mode ID (every failure mode is its own basic event)' : kw + ' takes one ID');
                const wild = (kw === 'SSC' || kw === 'FM') && args[0].includes('*');
                const idRe = wild ? /^[A-Za-z0-9_\-*]+$/ : /^[A-Za-z0-9_\-]+$/;
                if (args.some(a => !idRe.test(a))) return err('IDs may contain only letters, digits, - and _' + (kw === 'SSC' || kw === 'FM' ? ' (and * as a wildcard)' : ''));
                if (kw !== 'TEXT' && !rhs) return err('the short ID is missing');
                if (rhs && !/^[A-Za-z0-9_\-*]+$/.test(rhs)) return err('the short ID may contain only letters, digits, - and _');
                if (rhs.includes('*') && (!wild || (rhs.match(/\*/g) || []).length > (args[0].match(/\*/g) || []).length))
                    return err('* on the right needs a matching * in the ID on the left');
                const key = kw + ':' + args.join(',').toUpperCase();
                if (where.has(key)) return err('repeats the rule on line ' + where.get(key) + ' (the first one is used)');
                where.set(key, line);
                E.count++;
                if (kw === 'SSC' || kw === 'FM') {
                    if (wild) (kw === 'SSC' ? E.sscWild : E.fmWild).push({ re: new RegExp('^' + args[0].split('*').map(esc).join('(.*?)') + '$', 'i'), rhs, line });
                    else (kw === 'SSC' ? E.ssc : E.fm).set(args[0].toUpperCase(), rhs);
                } else if (kw === 'BE') E.be.set((args[0] + BE_FM_SEP + (args[1] || '')).toUpperCase(), rhs);
                else if (kw === 'CCF') E.ccf.set(args[0].toUpperCase(), rhs);
                else E.text.push({ re: new RegExp(esc(args[0]), 'gi'), to: rhs, line });
            });
            return E;
        }

const ENN_CACHE = { text: null, E: null };

function ennFm(id, s) { const E = ennCompile(s); return ennMapId(id, E.fm, E.fmWild, E); }

function ennMapId(id, exact, wild, E) {
            const str = String(id ?? '');
            const hit = exact && exact.get(str.toUpperCase());
            if (hit !== undefined) return hit;
            for (const w of wild || []) { const m = w.re.exec(str); if (m) { let k = 1; return w.rhs.replace(/\*/g, () => m[k++] || ''); } }
            let out = str;
            for (const t of E.text) out = out.replace(t.re, t.to);
            return out;
        }

function ennSsc(id, s) { const E = ennCompile(s); return ennMapId(id, E.ssc, E.sscWild, E); }

function ennCcfGroupPart(names) {
            let p = names[0] || '';
            for (let i = 1; i < names.length; i++) while (!names[i].toUpperCase().startsWith(p.toUpperCase()) && p.length > 0) p = p.slice(0, -1);
            if (p.length < 2) p = names.map(n => n.charAt(0)).join('');
            p = p.replace(/[\d_\-.]+$/, '');
            return p || 'CCF';
        }

function ennCompile(s) {
            const text = String((s && s.ennRules) || '');
            if (ENN_CACHE.text !== text) { ENN_CACHE.text = text; ENN_CACHE.E = ennParse(text); }
            return ENN_CACHE.E;
        }

const BE_TAG_SEP = '\u001D';

function getBENameSeparator(s) {
            const mode = s?.beNameSeparator || '_';
            if (mode === '-') return '-';
            if (mode === 'custom') {
                const c = String(s?.beNameSeparatorCustom || '').replace(/\s+/g, '').slice(0, 5);
                return c || '_';
            }
            return '_';
        }

function beParseKey(k) {
            const str = String(k ?? '');
            const isCCF = beIsCCFKey(str);
            const body = isCCF ? str.slice(1) : str;
            const i = body.indexOf(BE_FM_SEP);
            return i < 0 ? { sscName: body, failureMode: '', isCCF } : { sscName: body.slice(0, i), failureMode: body.slice(i + 1), isCCF };
        }

function beOutName(name, s) {
            const str = String(name ?? '');
            if (!str.includes(BE_FM_SEP) && !beIsCCFKey(str)) return str;
            const sep = getBENameSeparator(s);
            const k = beParseKey(str);
            if (k.isCCF) {
                // A '#n' part is the number that tells apart two CCF groups with the same name; it goes last: PMP_FTS_CCF_2
                const parts = k.sscName.split(BE_TAG_SEP), num = parts.filter(x => /^#\d+$/.test(x)).map(x => x.slice(1));
                return parts.filter(x => !/^#\d+$/.test(x)).join(sep) + (k.failureMode ? sep + k.failureMode : '') + sep + 'CCF' + (num.length ? sep + num.join(sep) : '');
            }
            return k.sscName + sep + k.failureMode;
        }

function ennCompactName(key, s, members) {
            const str = String(key ?? '');
            const E = ennCompile(s);
            if (!E.count) return beOutName(str, s);
            const sep = getBENameSeparator(s);
            const k = beParseKey(str);
            if (k.isCCF) {
                const parts = k.sscName.split(BE_TAG_SEP);
                let head = E.ccf.get(parts[0].toUpperCase());
                if (head === undefined && Array.isArray(members) && members.length > 1)
                    head = ennCcfGroupPart(members.map(mk => ennSsc(beParseKey(mk).sscName, s)));
                if (head === undefined) head = ennMapId(parts[0], null, null, E);
                const num = parts.slice(1).filter(x => /^#\d+$/.test(x)).map(x => x.slice(1));
                return [head, ...parts.slice(1).filter(x => !/^#\d+$/.test(x))].join(sep) + (k.failureMode ? sep + ennFm(k.failureMode, s) : '') + sep + 'CCF' + (num.length ? sep + num.join(sep) : '');
            }
            const be = E.be.get((k.sscName + BE_FM_SEP + k.failureMode).toUpperCase());
            if (be !== undefined) return be;
            const c = ennSsc(k.sscName, s);
            return k.failureMode ? c + sep + ennFm(k.failureMode, s) : c;
        }

const BE_CCF_MARK = '\u001E';

function beIsCCFKey(k) { return typeof k === 'string' && k.charAt(0) === BE_CCF_MARK; }

function beIsFMKey(k) { return typeof k === 'string' && !beIsCCFKey(k) && k.includes(BE_FM_SEP); }

const CCF_ALPHA_DEFAULTS = {
            ccfAlpha2_1: '0.98',  ccfAlpha2_2: '0.02',
            ccfAlpha3_1: '0.985', ccfAlpha3_2: '0.01',  ccfAlpha3_3: '0.005',
            ccfAlpha4_1: '0.983', ccfAlpha4_2: '0.01',  ccfAlpha4_3: '0.004', ccfAlpha4_4: '0.003'
        };

const BE_DESC_LOWER_WORDS = ['A', 'An', 'The', 'This', 'That', 'These', 'Those', 'Its', 'Their',
            'Each', 'Every', 'Any', 'All', 'Both', 'Either', 'Neither', 'One', 'No', 'Some'];

const SYS_SUBSYS_KEYWORD = 'SUBSYS';

function beFMKey(sscName, modeName) { return String(sscName) + BE_FM_SEP + String(modeName); }

function beJoinDesc(sscPart, fmPart) {
            const a = String(sscPart || '').trim(), b0 = String(fmPart || '').trim();
            if (!a || !b0) return a || b0;
            const m = b0.match(/^(\S+)(.*)$/s);
            const b = m && BE_DESC_LOWER_WORDS.includes(m[1]) ? m[1].toLowerCase() + m[2] : b0;
            return a.replace(/[.,;:\s]+$/, '') + ', ' + b;
        }

function qaStableStringify(v) {
            if (v === undefined) return 'null';
            if (v === null || typeof v !== 'object') return JSON.stringify(v);
            if (Array.isArray(v)) return '[' + v.map(qaStableStringify).join(',') + ']';
            return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + qaStableStringify(v[k])).join(',') + '}';
        }

function sysFindByName(systems, id) {
            const key = String(id || '').trim().toUpperCase();
            if (!key) return null;
            return (systems || []).find(s => (s.acronym || '').trim().toUpperCase() === key) || null;
        }

function sysReferencedSystems(sysId, systems, tokensOverride) {
            const list = systems || [];
            const seen = new Set();
            const order = [];
            const walk = (id, tokens) => {
                sysSubsysRefs(tokens).forEach(nm => {
                    const s = sysFindByName(list, nm);
                    if (!s || s.id === sysId || seen.has(s.id)) return;
                    seen.add(s.id); order.push(s);
                    walk(s.id, s.systemLogic);
                });
            };
            const root = list.find(s => s.id === sysId);
            walk(sysId, tokensOverride || (root ? root.systemLogic : []));
            return order;
        }

function sysSubsysRefs(tokens) {
            const out = [];
            const t = tokens || [];
            for (let i = 0; i < t.length; i++) {
                if (t[i].type === 'keyword' && t[i].value === SYS_SUBSYS_KEYWORD && t[i + 1] && t[i + 1].value === '(' && t[i + 2] && t[i + 2].type !== 'eol') {
                    const nm = String(t[i + 2].value || '').trim();
                    if (nm && !out.includes(nm)) out.push(nm);
                }
            }
            return out;
        }

function sysSscSignature(ssc) {
            const { id, qa, _ccfScope, ...rest } = ssc || {};
            return qaStableStringify(rest);
        }

function sysResolveSscfm(tokens) {
            const t = tokens || [], out = [];
            for (let i = 0; i < t.length; i++) {
                if (t[i].type === 'keyword' && t[i].value === 'SSCFM' && t[i + 1] && t[i + 1].value === '(' && t[i + 2] && t[i + 3] && t[i + 4] && t[i + 4].value === ')') {
                    const a = String(t[i + 2].value || '').trim(), b = String(t[i + 3].value || '').trim();
                    out.push({ type: 'ssc_fm', value: 'SSCFM(' + a + ', ' + b + ')', sscName: a, fmPart: b, deletable: true });
                    i += 4;
                } else out.push(t[i]);
            }
            return out;
        }

function sysExpandSubsystemTokens(tokens, systems, normalize, stack, problems, done) {
            const norm = normalize || (x => x);
            const seen = done || new Set();   // 1.9.28: the subsystems already expanded in this script (each is defined once, under its own name)
            const st = stack || [];
            const probs = problems || [];
            const src = norm(tokens || []);
            const prelude = [];
            const out = [];
            const eol = () => ({ type: 'eol', value: ';', deletable: true });
            for (let i = 0; i < src.length; i++) {
                const t = src[i];
                const isCall = t.type === 'keyword' && t.value === SYS_SUBSYS_KEYWORD && src[i + 1] && src[i + 1].value === '(' && src[i + 2] && src[i + 2].type !== 'eol' && src[i + 3] && src[i + 3].value === ')';
                if (!isCall) { out.push(t); continue; }
                const rawName = String(src[i + 2].value || '').trim();
                const sub = sysFindByName(systems, rawName);
                i += 3;
                if (!sub) { probs.push('SUBSYS(' + rawName + '): no system with that ID is in the project.'); out.push({ type: 'text', value: rawName, deletable: true }); continue; }
                if (st.includes(sub.id)) { probs.push('SUBSYS(' + rawName + '): circular reference.'); out.push({ type: 'text', value: rawName, deletable: true }); continue; }
                const NAME = (sub.acronym || rawName).trim().toUpperCase();
                const MODS = seen.mods || (seen.mods = new Map());   // 1.9.70 / HOWITWORKS 0.12.3: system ID -> the module that holds it
                if (seen.has(NAME)) { out.push({ type: 'module_ref', value: MODS.get(NAME) || NAME, deletable: true, subsys: true }); continue; }   // 1.9.28: already defined: a reference
                seen.add(NAME);
                const inner = sysExpandSubsystemTokens(sub.systemLogic, systems, normalize, [...st, sub.id], probs, seen);
                const MOD = NAME; MODS.set(NAME, MOD);   // 1.9.71: the system keeps its name; its module is marked (subsysModule), see the parser
                // Split into lines, rename, and convert SYSTEM WORKS lines
                const lines = []; let cur = [];
                inner.forEach(tok => { if (tok.type === 'eol') { lines.push(cur); cur = []; } else cur.push(tok); });
                if (cur.length) lines.push(cur);
                const worksLines = [];
                // Modules defined inside the subsystem. A script may refer to one by its bare name
                // (SYSTEM WORKS = PRACS1;) as well as [PRACS1]; both get the NAME- prefix, or the bare
                // reference would be left pointing at nothing (or at the injected module itself).
                const innerModules = new Set(inner.filter(tok => tok.type === 'module_def').map(tok => String(tok.value).trim().toUpperCase()));
                lines.forEach(line => {
                    if (!line.length || line[0].type === 'comment') return;
                    const renamed = line.map((tok, k) => {
                        if (tok.subsys) return tok;   // 1.9.28: a nested subsystem keeps its own name
                        if (tok.type === 'module_def' || tok.type === 'module_ref') return { ...tok, value: NAME + '-' + tok.value.trim() };
                        if (tok.type === 'variable') return { ...tok, value: NAME + '-' + tok.value };
                        if (['text', 'identifier', 'unknown'].includes(tok.type) && innerModules.has(String(tok.value).trim().toUpperCase())
                            && !(k >= 2 && line[k - 1].value === '(' && line[k - 2].value === 'SSCFM'))
                            return { type: 'module_ref', value: NAME + '-' + String(tok.value).trim(), deletable: true };
                        return tok;
                    });
                    if (renamed[0].type === 'keyword' && renamed[0].value === 'SYSTEM WORKS =') { worksLines.push(renamed.slice(1).map(tk => ({ ...tk, subsys: true }))); return; }
                    prelude.push(...renamed.map(tk => ({ ...tk, subsys: true })), { ...eol(), subsys: true });
                });
                if (worksLines.length === 0) {
                    probs.push('SUBSYS(' + rawName + '): that system has no SYSTEM WORKS = expression.');
                    out.push({ type: 'text', value: rawName, deletable: true });
                    continue;
                }
                if (worksLines.length === 1) {
                    prelude.push({ type: 'module_def', value: MOD, deletable: true, subsys: true, subsysModule: true }, ...worksLines[0], { ...eol(), subsys: true });
                } else {
                    const parts = [];
                    worksLines.forEach((wl, k) => {
                        const mn = NAME + '-W' + (k + 1);
                        prelude.push({ type: 'module_def', value: mn, deletable: true, subsys: true }, ...wl, { ...eol(), subsys: true });
                        if (k > 0) parts.push({ type: 'keyword', value: 'OR', deletable: true, subsys: true });
                        parts.push({ type: 'module_ref', value: mn, deletable: true, subsys: true });
                    });
                    prelude.push({ type: 'module_def', value: MOD, deletable: true, subsys: true, subsysModule: true }, ...parts, { ...eol(), subsys: true });
                }
                out.push({ type: 'module_ref', value: MOD, deletable: true, subsys: true });
            }
            return prelude.length ? [...prelude, ...out] : out;
        }

function sysEffectiveSscs(sys, systems, sscsOverride, tokensOverride) {
            const own = sscsOverride || (sys ? sys.sscsInSystem : []) || [];
            const byName = new Map();
            const conflicts = [];
            own.forEach(s => byName.set(s.name.toUpperCase(), { ssc: s, from: sys ? sys.name : '' }));
            sysReferencedSystems(sys ? sys.id : null, systems, tokensOverride).forEach(sub => {
                (sub.sscsInSystem || []).forEach(s => {
                    const k = s.name.toUpperCase();
                    const have = byName.get(k);
                    // 1.8.9: an SSC from a subsystem carries its system (_ccfScope), so CCF groups never mix systems
                    if (!have) { byName.set(k, { ssc: { ...s, _ccfScope: sub.name }, from: sub.name }); return; }
                    if (sysSscSignature(have.ssc) !== sysSscSignature(s)) conflicts.push({ name: s.name, kept: have.from, dropped: sub.name });
                });
            });
            // 1.8.46: Project Elements are known in every script. The same ID on a system SSC is a clash (reported, system's kept).
            (sysProjectElements || []).forEach(s => {
                const k = String(s.name || '').toUpperCase();
                if (!k) return;
                const have = byName.get(k);
                if (!have) byName.set(k, { ssc: { ...s, scope: 'project', ccf: { use: 'none' } }, from: 'Project' });
                else conflicts.push({ name: s.name, kept: have.from, dropped: 'Project Elements', project: true });
            });
            return { sscs: Array.from(byName.values()).map(x => x.ssc), conflicts };
        }

function sysFailedNames(tokens) {
            const out = [];
            const t = tokens || [];
            for (let i = 0; i < t.length; i++) {
                if (t[i].type === 'keyword' && t[i].value === 'FAILED' && t[i + 1] && t[i + 1].value === '(') {
                    let j = i + 2;
                    while (j < t.length && t[j].value !== ')' && t[j].type !== 'eol') {
                        if (t[j].type === 'keyword' && t[j].value === 'SSCFM' && t[j + 1] && t[j + 1].value === '(' && t[j + 4] && t[j + 4].value === ')') {
                            out.push(String(t[j + 2].value).trim() + '.' + String(t[j + 3].value).trim());
                            j += 5; continue;
                        }
                        if (t[j].type !== 'keyword' && t[j].type !== 'comment') out.push(String(t[j].value).trim());
                        j++;
                    }
                    i = j;
                }
            }
            return [...new Set(out.filter(Boolean))];
        }

// 0.12.2: CCFMODEL(m) in a system's How the System Works script: the CCF treatment of the system's SSCs that have
// no CCF setting of their own (an SSC's or failure mode's own setting still wins). m: "none", "beta factor",
// "alpha factor" (or beta / alpha), or "project" (the project setting, as without the statement). The factors are the project's.
function sysCcfModelName(raw) {
    const k = String(raw == null ? '' : raw).replace(/["'“”‘’{}]/g, '').toLowerCase().replace(/[\s_\-]+/g, '');
    if (k === 'none') return 'none';
    if (k === 'beta' || k === 'betafactor') return 'beta';
    if (k === 'alpha' || k === 'alphafactor') return 'alpha';
    if (k === 'project' || k === 'projectsetting' || k === 'inherit') return 'project';
    return null;
}
function sysCcfModelArgs(tokens) {
    const out = [], t = tokens || []; let line = 1;
    for (let i = 0; i < t.length; i++) {
        if (t[i].type === 'eol') { line++; continue; }
        if (t[i].type !== 'keyword' || t[i].value !== 'CCFMODEL') continue;
        let raw = null, j = i + 1;
        if (t[j] && t[j].value === '(') {
            const parts = []; j++;
            while (j < t.length && t[j].value !== ')' && t[j].type !== 'eol') { parts.push(String(t[j].value)); j++; }
            if (t[j] && t[j].value === ')') raw = parts.join(' ').trim();
        }
        out.push({ line, raw, model: raw === null ? null : sysCcfModelName(raw) });
    }
    return out;
}
function sysCcfModelOf(tokens) {
    let m = null; sysCcfModelArgs(tokens).forEach(a => { if (a.model) m = a.model; });
    return m === 'project' ? null : m;
}
function sysApplyCcfModel(sscs, model, settings) {
    const s = settings || {}, proj = (s.ccfModel === 'beta' || s.ccfModel === 'alpha') ? s.ccfModel : 'none';
    if ((model !== 'none' && model !== 'beta' && model !== 'alpha') || model === proj) return sscs;   // nothing to change
    let c;
    if (model === 'none') c = { use: 'none', fromScript: 'CCFMODEL' };
    else {
        const b = parseFloat(s.ccfBetaFactor);
        c = { use: 'custom', model, beta: (s.ccfBetaFactor !== undefined && s.ccfBetaFactor !== '' && !isNaN(b)) ? String(s.ccfBetaFactor) : '0.02', fromScript: 'CCFMODEL' };
        for (const m of [2, 3, 4]) for (let k = 1; k <= m; k++) { const key = 'ccfAlpha' + m + '_' + k; if (s[key] !== undefined && s[key] !== '') c[key] = s[key]; }
    }
    return (sscs || []).map(x => (!x || (x.ccf && (x.ccf.use === 'none' || x.ccf.use === 'custom'))) ? x : { ...x, ccf: { ...c } });
}

function sysApplyFailed(sscs, names) {
            if (!names || !names.length) return sscs;
            const list = sscs || [];
            const whole = new Set(), byFm = {};
            names.forEach(n => {
                const u = n.toUpperCase(), dot = u.indexOf('.');
                if (dot > 0 && list.some(s => (s.name || '').toUpperCase() === u.slice(0, dot))) (byFm[u.slice(0, dot)] = byFm[u.slice(0, dot)] || new Set()).add(u.slice(dot + 1));
                else whole.add(u);
            });
            const certain = (fm) => ({ ...fm, applicable: true, probabilityType: 'probability', failureModel: '0', failedOverride: true,
                data: { ...(fm.data || {}), mean: '1', distribution_type: '', distribution_shape_parameter: '', distribution_scale_parameter: '' } });
            return list.map(s => {
                const u = (s.name || '').toUpperCase();
                if (whole.has(u)) return { ...s, failureModes: (s.failureModes || []).map(fm => fm.applicable === false ? fm : certain(fm)) };
                if (byFm[u]) return { ...s, failureModes: (s.failureModes || []).map(fm => byFm[u].has(String(fm.mode || '').toUpperCase()) ? certain(fm) : fm) };
                return s;
            });
        }

// 1.9.16: fire damage. A basic event marked withFire (an SSC's FIRE failure mode, its failure given the fire) is ANDed with
// the fire events that reach the SSC (one, or an OR of several). Applied wherever an SSC is expanded into its failure modes.
function sysFireAndTree(node, bed) {
    if (!node || typeof node !== 'object' || !bed) return node;
    if (node.type === 'BASIC') {
        const d = bed[node.label]; if (!d || !Array.isArray(d.withFire) || !d.withFire.length) return node;
        const leaf = (k, i) => ({ id: node.id + '_f' + i, type: 'BASIC', label: k, description: (bed[k] && bed[k].description) || '', probability: bed[k] ? bed[k].probability : 0 });
        const srcs = d.withFire.filter(k => bed[k]).map(leaf);
        if (!srcs.length) return { ...node, probability: 0 };   // no fire reaches it in this model
        const fires = srcs.length === 1 ? srcs[0] : { id: node.id + '_fires', type: 'OR', label: node.label + ' fires', description: 'The fires that reach ' + (d.parentSSC || node.label), children: srcs };
        return { id: node.id + '_inFire', type: 'AND', label: node.label + ' in the fire', description: (d.parentSSC || node.label) + ' fails in a fire that reaches it', fireAnd: true, children: [node, fires] };
    }
    if (node.children && !node.fireAnd) { const M = arguments[2] || new Map(); if (M.has(node)) return M.get(node); const o = { ...node, children: [] }; M.set(node, o); o.children = node.children.map(c => sysFireAndTree(c, bed, M)); return o; }   // 1.9.28: memoized (DAG)
    return node;
}
function sysResolveOneMode(node, basicEventData, memo) {
            if (!node || typeof node !== 'object') return node;
            if (memo && memo.has(node)) return memo.get(node);   // 1.9.28: a shared (DAG) node once
            if (!memo && node.children) { memo = new Map(); }
            if (node.type === 'BASIC' || node.type === 'BASIC_NOT' || node.type === 'NOT') {
                const lab = String(node.label || '');
                const neg = lab.startsWith('NOT-'), base = neg ? lab.slice(4) : lab;
                const one = basicEventData && basicEventData[base] && basicEventData[base].singleMode;
                return one ? { ...node, label: (neg ? 'NOT-' : '') + one } : node;
            }
            if (!node.children) return node;
            const outN = { ...node, children: [] }; memo.set(node, outN); outN.children = node.children.map(c => sysResolveOneMode(c, basicEventData, memo)); return outN;
        }

function normalizeBracketTokens(tokenArray) {
                const result = [];
                let i = 0;
                while (i < tokenArray.length) {
                    const tok = tokenArray[i];
                    // Look for '[' keyword token
                    if (tok.type === 'keyword' && tok.value === '[') {
                        // Collect name tokens until ']'
                        const nameParts = [];
                        let j = i + 1;
                        while (j < tokenArray.length && !(tokenArray[j].type === 'keyword' && tokenArray[j].value === ']') && tokenArray[j].type !== 'eol') {
                            nameParts.push(tokenArray[j].value);
                            j++;
                        }
                        if (j < tokenArray.length && tokenArray[j].type === 'keyword' && tokenArray[j].value === ']') {
                            const moduleName = nameParts.join('').trim();
                            if (moduleName) {
                                // Check if '=' follows the ']'
                                let k = j + 1;
                                while (k < tokenArray.length && tokenArray[k].type === 'keyword' && tokenArray[k].value === ' ') k++;
                                const hasEq = k < tokenArray.length && tokenArray[k].type === 'keyword' && tokenArray[k].value === '=';
                                if (hasEq) {
                                    result.push({ type: 'module_def', value: moduleName, deletable: tok.deletable });
                                    i = k + 1; // skip past '='
                                    continue;
                                } else {
                                    result.push({ type: 'module_ref', value: moduleName, deletable: tok.deletable });
                                    i = j + 1; // skip past ']'
                                    continue;
                                }
                            }
                        }
                    }
                    result.push(tok);
                    i++;
                }
                return result;
            }

function sysEngineProb(model, params) { const r = KUREAS_QUANT.evaluateEvent({ model, params }); return r.p === null ? 0 : r.p; }

function sysRunProb(rate, t, units, length) { return sysEngineProb('run', { lambda: rate, missionTime: t, units: units || 'h', length }); }

function sysStandbyProb(rate, interval) { return sysEngineProb('standby', { lambda: rate, testInterval: interval }); }

function sysRepairProb(rate, tau, t) { return sysEngineProb('repair', { lambda: rate, repairTime: tau, missionTime: t }); }

function sysDemandProb(p, n) { return sysEngineProb('demand', { p, demands: n }); }

function sysFmModelProb(fm) {
            // 1.8.5: KUREAS-QUANT (evaluateEvent); the guards are SYS's: null when the model's parameters are incomplete
            const model = String(fm.failureModel || '0');
            const lam = parseFloat(fm.lambda) || 0, mt = parseFloat(fm.missionTime) || 0, ii = parseFloat(fm.inspInterval) || 0, tau = parseFloat(fm.tauRepair) || 0;
            const dp = parseFloat(fm.demandProb), dN = parseFloat(fm.demandN) || 1;
            if (model === '1' && !isNaN(dp) && dp >= 0 && dN >= 1) return sysDemandProb(dp, dN);
            if (model === '2' && lam > 0 && mt > 0) return sysRunProb(lam, mt);
            if (model === '3' && lam > 0 && ii > 0) return sysStandbyProb(lam, ii);
            if (model === '4' && lam > 0 && mt > 0 && tau > 0) return sysRepairProb(lam, tau, mt);
            if (model === '6') return sparhCalc(fm.sparh).total;
            return null;
        }

function sysFmPointProb(fm, settings) {
            // 1.8.5: the single point-value rule of KUREAS-SYS (failure analysis, report, compare, export, editors),
            // computed through KUREAS-QUANT. Qualitative levels from the settings; screened 0; logic flag T = 1,
            // F and I = 0; FM1-FM4 and SPAR-H by their model (sysFmModelProb), otherwise the mean with its units
            // (d: probability; h, y: rate over fm.timeToOperate, default 24 h; hft: rate per hour-foot over the pipe length).
            if (fm.probabilityType === 'qualitative') {
                const lv = fm.qualitativeLevel || 'medium';
                return parseFloat(lv === 'low' ? (settings?.qualitativeProbLow || '1E-5') : lv === 'high' ? (settings?.qualitativeProbHigh || '1E-1') : (settings?.qualitativeProbMedium || '1E-3'));
            }
            if (fm.probabilityType === 'screened') return 0;
            const model = String(fm.failureModel || '0');
            if (model === '5') { const f = fm.logicFlag || 'T'; return f === 'F' || f === 'I' ? 0 : 1; }
            const p = sysFmModelProb(fm);
            if (p !== null && model !== '0') return p;
            const u = fm.data?.units, r = parseFloat(fm.data?.mean || 0), t = fm.timeToOperate || 24;
            if (isNaN(r)) return 0;
            if (u === 'd') return r;
            if (u === 'h' || u === 'y') return sysRunProb(r, t, u);
            if (u === 'hft') { const L = fm.pipeLength || 0; return L > 0 ? sysRunProb(r, t, 'hft', L) : 0; }
            return r > 0 ? r : 0;
        }

const SPARH_NHEP = KUREAS_QUANT.SPARH_NHEP;

const SPARH_PSFS = KUREAS_QUANT.SPARH_PSFS;

const SPARH_DEP_LEVELS = KUREAS_QUANT.SPARH_DEP_LEVELS;

const SPARH_DEP_TABLE = KUREAS_QUANT.SPARH_DEP_TABLE;

function sparhDefault() { return KUREAS_QUANT.sparhDefault(); }

function sparhNormalize(v) { return KUREAS_QUANT.sparhNormalize(v); }

function sparhCalc(v) { return KUREAS_QUANT.sparhCalc(v); }

// ── component-level parser functions (closure inputs: systems, activeSystemId) ──

function parseSystemWorksExpressionCore(tokens, systemName) {
                // Normalize: collapse [ keyword + name + ] keyword sequences into module tokens
                tokens = sysResolveSscfm(normalizeBracketTokens(tokens));
                // Extract variables first (old style with =)
                const variables = {};
                let i = 0;
                while (i < tokens.length) {
                    if (tokens[i].type === 'variable') {
                        const varName = tokens[i].value;
                        const varTokens = [];
                        i++;
                        while (i < tokens.length && tokens[i].type !== 'eol') {
                            varTokens.push(tokens[i]);
                            i++;
                        }
                        variables[varName] = varTokens;
                    }
                    i++;
                }
                
                // Extract modules (new style with [name] =)
                const modules = {};
                i = 0;
                while (i < tokens.length) {
                    if (tokens[i].type === 'module_def') {
                        const moduleName = tokens[i].value.trim();
                        const subsysModule = !!tokens[i].subsysModule;   // 1.9.71: holds a SUBSYS system
                        const moduleTokens = [];
                        i++;
                        while (i < tokens.length && tokens[i].type !== 'eol') {
                            moduleTokens.push(tokens[i]);
                            i++;
                        }
                        modules[moduleName.toUpperCase()] = {
                            name: moduleName,
                            tokens: moduleTokens,
                            subsysModule
                        };
                    }
                    i++;
                }

                // Collect IS TRUE/FALSE state assignments (house events)
                const houseEvents = {};   // elementName -> 'TRUE' | 'FALSE'
                const ifThenRules = [];   // IF ... THEN rules were retired from HtSW; kept empty for the translate* signatures
                
                i = 0;
                while (i < tokens.length) {
                    // Standalone: <element> IS TRUE / <element> IS FALSE
                    if (tokens[i].value === 'IS TRUE' || tokens[i].value === 'IS FALSE') {
                        // Find the element before IS TRUE/FALSE on the same line
                        // Walk back to find last non-eol token before this
                        let elemIdx = i - 1;
                        while (elemIdx >= 0 && tokens[elemIdx].type === 'eol') elemIdx--;
                        if (elemIdx >= 0) {
                            const elemName = tokens[elemIdx].value;
                            houseEvents[elemName.toUpperCase()] = tokens[i].value === 'IS TRUE' ? 'TRUE' : 'FALSE';
                        }
                    }
                    
                    i++;
                }

                // Find all SYSTEM WORKS = expressions
                const systemWorksExpressions = [];
                i = 0;
                while (i < tokens.length) {
                    if (tokens[i].value === 'SYSTEM WORKS =') {
                        const exprTokens = [];
                        i++;
                        while (i < tokens.length && tokens[i].type !== 'eol') {
                            exprTokens.push(tokens[i]);
                            i++;
                        }
                        systemWorksExpressions.push(exprTokens);
                    }
                    i++;
                }

                if (systemWorksExpressions.length === 0) {
                    return null;
                }

                let gateCounter = 1;
                const gates = [];
                
                const supercompMap = {};
                
                // Process modules first to create their gates
                const moduleGates = {};
                for (const [moduleName, moduleData] of Object.entries(modules)) {
                    const result = translateWorksToFailure(moduleData.tokens, variables, gateCounter, gates, modules, moduleGates, supercompMap, houseEvents, ifThenRules);
                    gateCounter = result.nextGateId;
                    
                    const moduleGateName = moduleData.name;
                    if (result.isGate) {
                        const lastGate = gates[gates.length - 1];
                        if (lastGate) {
                            lastGate.label = moduleGateName;
                            lastGate.id = moduleGateName.toLowerCase().replace(/[^a-z0-9]/g, '-');
                            moduleGates[moduleName] = lastGate.label;
                        }
                    } else if (result.items && result.items.length > 0) {
                        const gateType = result.items.length === 1 ? 'OR' : 'OR';
                        gates.push({
                            id: moduleGateName.toLowerCase().replace(/[^a-z0-9]/g, '-'),
                            label: moduleGateName,
                            type: gateType,
                            children: result.items
                        });
                        moduleGates[moduleName] = moduleGateName;
                    }
                }

                // ── Apply standalone RELIES ON lines ────────────────────────────────────
                // Syntax: <module_ref|ssc> RELIES ON <dependency>
                // Semantics: subject fails if its own logic fails OR if the dependency fails.
                {
                    let ri = 0;
                    while (ri < tokens.length) {
                        if (tokens[ri].value === 'RELIES ON') {
                            // Find start of this line (after previous eol or beginning)
                            let lineStart = ri - 1;
                            while (lineStart > 0 && tokens[lineStart - 1].type !== 'eol') lineStart--;
                            const subjectTokens = tokens.slice(lineStart, ri);
                            // Dependency: tokens after RELIES ON until eol
                            let lineEnd = ri + 1;
                            while (lineEnd < tokens.length && tokens[lineEnd].type !== 'eol') lineEnd++;
                            const depTokens = tokens.slice(ri + 1, lineEnd);

                            const subjectNameToken = subjectTokens.find(t =>
                                t.type === 'module_ref' || t.type === 'ssc' || t.type === 'identifier' || t.type === 'text' || t.type === 'unknown'
                            );
                            if (subjectNameToken) {
                                const subjectKey = subjectNameToken.value.toUpperCase();
                                const existingGateName = moduleGates[subjectKey];
                                if (existingGateName) {
                                    const depResult = translateWorksToFailure(depTokens, variables, gateCounter, gates, modules, moduleGates, supercompMap, houseEvents, ifThenRules);
                                    gateCounter = depResult.nextGateId;
                                    const depChildren = [];
                                    if (depResult.isGate) depChildren.push(depResult.gateName);
                                    else if (depResult.items) depChildren.push(...depResult.items);
                                    if (depChildren.length > 0) {
                                        const existingGate = gates.find(g => g.label === existingGateName);
                                        if (existingGate) {
                                            const innerGateName = `${existingGateName}-SELF`;
                                            const wrappedGateName = `${existingGateName}-RELY`;
                                            existingGate.label = innerGateName;
                                            existingGate.id = innerGateName.toLowerCase().replace(/[^a-z0-9]/g, '-');
                                            moduleGates[subjectKey] = wrappedGateName;
                                            gates.push({
                                                id: wrappedGateName.toLowerCase().replace(/[^a-z0-9]/g, '-'),
                                                label: wrappedGateName,
                                                type: 'OR',
                                                children: [innerGateName, ...depChildren]
                                            });
                                        }
                                    }
                                } else {
                                    const subResult = translateWorksToFailure(subjectTokens, variables, gateCounter, gates, modules, moduleGates, supercompMap, houseEvents, ifThenRules);
                                    gateCounter = subResult.nextGateId;
                                    const depResult = translateWorksToFailure(depTokens, variables, gateCounter, gates, modules, moduleGates, supercompMap, houseEvents, ifThenRules);
                                    gateCounter = depResult.nextGateId;
                                    const children = [];
                                    if (subResult.isGate) children.push(subResult.gateName);
                                    else if (subResult.items) children.push(...subResult.items);
                                    if (depResult.isGate) children.push(depResult.gateName);
                                    else if (depResult.items) children.push(...depResult.items);
                                    if (children.length > 1) {
                                        const gn = `GATE-${gateCounter++}`;
                                        gates.push({ id: gn.toLowerCase(), label: gn, type: 'OR', children });
                                        moduleGates[subjectKey] = gn;
                                        // Modules are built before RELIES ON lines are applied, so any module that
                                        // already uses the subject still has the plain event: point it at the new gate
                                        // too (otherwise the dependency is silently lost inside modules).
                                        gates.forEach(g => {
                                            if (g.label === gn || !Array.isArray(g.children)) return;
                                            g.children = g.children.map(ch => (typeof ch === 'string' && ch.toUpperCase() === subjectKey) ? gn : ch);
                                        });
                                    }
                                }
                            }
                        }
                        ri++;
                    }
                }
                // STEP 1: Create top gate
                let topNode;
                if (systemWorksExpressions.length > 1) {
                    const topChildren = [];
                    const childNames = []; // Track names for descriptive gate labels
                    for (let idx = 0; idx < systemWorksExpressions.length; idx++) {
                        const result = translateWorksToFailure(systemWorksExpressions[idx], variables, gateCounter, gates, modules, moduleGates, supercompMap, houseEvents, ifThenRules);
                        gateCounter = result.nextGateId;
                        
                        if (result.isGate) {
                            topChildren.push(result.gateName);
                            childNames.push(result.gateName);
                        } else if (result.items && result.items.length > 0) {
                            topChildren.push(...result.items);
                            childNames.push(...result.items);
                        }
                    }
                    topNode = {
                        id: 'top',
                        label: `${(systemName || 'System').replace(/\s+/g, '_')}_Fails`,
                        type: 'AND',
                        children: topChildren
                    };
                } else {
                    const result = translateWorksToFailure(systemWorksExpressions[0], variables, gateCounter, gates, modules, moduleGates, supercompMap, houseEvents, ifThenRules);
                    
                    if (result.isGate) {
                        // If the result is a single gate, check if we can subsume it
                        const childGate = gates.find(g => g.label === result.gateName);
                        if (childGate && childGate.type === 'OR') {
                            // Subsume the child OR gate into the top OR gate
                            topNode = {
                                id: 'top',
                                label: `${(systemName || 'System').replace(/\s+/g, '_')}_Fails`,
                                type: 'OR',
                                children: childGate.children
                            };
                            // Remove the subsumed gate
                            const gateIdx = gates.indexOf(childGate);
                            if (gateIdx >= 0) gates.splice(gateIdx, 1);
                        } else {
                            topNode = {
                                id: 'top',
                                label: `${(systemName || 'System').replace(/\s+/g, '_')}_Fails`,
                                type: 'OR',
                                children: [result.gateName]
                            };
                        }
                    } else {
                        topNode = {
                            id: 'top',
                            label: `${(systemName || 'System').replace(/\s+/g, '_')}_Fails`,
                            type: result.gateType || 'OR',
                            children: result.items || []
                        };
                    }
                }

                // Convert to tree structure
                return buildFailureTree(topNode, gates);
            }

function translateWorksToFailure(tokens, variables, startGateId, gates, modules = {}, moduleGates = {}, supercompMap = {}, houseEvents = {}, ifThenRules = []) { // supercompMap kept as empty arg for compat
                // Expand variables and replace module references with gate references
                const expandedTokens = [];
                let localGateCounter = startGateId;
                
                for (const token of tokens) {
                    if (token.type === 'variable' && variables[token.value]) {
                        expandedTokens.push(...variables[token.value]);
                    } else if (token.type === 'module_ref') {
                        const moduleKey = token.value.trim().toUpperCase();
                        if (moduleGates[moduleKey]) {
                            expandedTokens.push({ type: 'gateRef', value: moduleGates[moduleKey] });
                        } else {
                            expandedTokens.push({ type: 'text', value: token.value });
                        }
                    } else if (token.type === 'supercomp') {
                        // supercomp token no longer used — treat as text
                        expandedTokens.push({ type: 'text', value: token.value });
                    } else if ((token.type === 'identifier' || token.type === 'text' || token.type === 'unknown' || token.type === 'ssc') && 
                               moduleGates[token.value.toUpperCase()] && !(modules[token.value.toUpperCase()] && modules[token.value.toUpperCase()].subsysModule)) {   // 1.9.71: a SUBSYS system is reached by SUBSYS only
                        expandedTokens.push({ type: 'gateRef', value: moduleGates[token.value.toUpperCase()] });
                    } else if ((token.type === 'identifier' || token.type === 'text' || token.type === 'unknown' || token.type === 'ssc') &&
                               modules[String(token.value).toUpperCase()] && modules[String(token.value).toUpperCase()].subsysModule) {
                        expandedTokens.push({ ...token, value: '' + token.value });   // 1.9.71: the SSC, not the system of the same name
                    } else if (token.type === 'ssc_fm') {
                        // SSCFM(SSC, FM): resolve to the specific failure-mode event key
                        const fmKey = beFMKey(token.sscName, token.fmPart.replace(/\s+/g, '_'));
                        expandedTokens.push({ type: 'text', value: fmKey });
                    } else {
                        expandedTokens.push(token);
                    }
                }

                // ── Handle ALLWORK(A, B, ...) → AND gate shortcut ───────────────────────
                // ── Handle ANYWORK(A, B, ...) → OR gate shortcut ────────────────────────
                for (const [kwName, gateType] of [['ALLWORK', 'AND'], ['ANYWORK', 'OR']]) {
                    let kwIdx;
                    while ((kwIdx = expandedTokens.findIndex(t => t.value === kwName)) >= 0) {
                        const openIdx = expandedTokens.findIndex((t, i) => i > kwIdx && t.value === '(');
                        if (openIdx < 0) break;
                        let depth = 0, closeIdx = -1;
                        for (let ci = openIdx; ci < expandedTokens.length; ci++) {
                            if (expandedTokens[ci].value === '(') depth++;
                            else if (expandedTokens[ci].value === ')') { depth--; if (depth === 0) { closeIdx = ci; break; } }
                        }
                        if (closeIdx < 0) break;
                        const innerTokens = expandedTokens.slice(openIdx + 1, closeIdx).filter(t =>
                            t.type === 'ssc' || t.type === 'ssc_fm' || t.type === 'text' || t.type === 'identifier' ||
                            t.type === 'unknown' || t.type === 'gateRef' || t.type === 'boundary'
                        );
                        if (innerTokens.length === 0) break;
                        // Build replacement: ( item1 AND/OR item2 AND/OR ... )
                        const replacement = [{ type: 'keyword', value: '(' }];
                        innerTokens.forEach((t, idx) => {
                            if (idx > 0) replacement.push({ type: 'keyword', value: gateType });
                            replacement.push(t);
                        });
                        replacement.push({ type: 'keyword', value: ')' });
                        expandedTokens.splice(kwIdx, closeIdx - kwIdx + 1, ...replacement);
                    }
                }

                // ── Handle COMBINE(N, A, B, ...) → N-of-M voting gate ───────────────────
                // Token stream: COMBINE ( <number> <item1> <item2> ... )
                // In failure space: N-of-M working → fails when (M-N+1) or more fail → (M-N+1)/M gate
                // 1.8.28: NOT NOT cancels (SYS-HTSW-008)
                for (let ni = 0; ni + 1 < expandedTokens.length; ) {
                    if (expandedTokens[ni].value === 'NOT' && expandedTokens[ni + 1].value === 'NOT') expandedTokens.splice(ni, 2); else ni++;
                }
                // 1.8.28: a COMBINE inside another COMBINE becomes its own N-of-M gate, innermost first (SYS-HTSW-088)
                // 0.12.5: so does every COMBINE, in place: the AND / OR, parentheses, UNLESS, WHEN and RELIES ON around it stay (a COMBINE
                // that shared a statement with them lost them all: COMBINE(2, A, B, C) OR D was solved as COMBINE(...) AND D)
                let combineTop = null;   // the gate of the last COMBINE that is not inside another one
                for (;;) {
                    const spanOf = (ci) => { const o = expandedTokens.findIndex((t, i) => i > ci && t.value === '('); if (o < 0) return null;
                        let d = 0; for (let j = o; j < expandedTokens.length; j++) { if (expandedTokens[j].value === '(') d++; else if (expandedTokens[j].value === ')') { d--; if (d === 0) return [o, j]; } } return null; };
                    const combos = expandedTokens.map((t, i) => t.value === 'COMBINE' ? i : -1).filter(i => i >= 0);
                    const nested = combos.find(ci => { const sp = spanOf(ci); if (!sp) return false;
                        const inner = expandedTokens.slice(sp[0] + 1, sp[1]);
                        return !inner.some(t => t.value === 'COMBINE'); });
                    if (nested === undefined) break;
                    const inOther = combos.some(co => { if (co === nested) return false; const s2 = spanOf(co); return s2 && s2[0] < nested && nested < s2[1]; });
                    const [o, c] = spanOf(nested);
                    const inner = expandedTokens.slice(o + 1, c);
                    const nTok = inner.find(t => t.type === 'number');
                    const k = nTok ? parseInt(nTok.value, 10) : 1;
                    const items = inner.filter(t => t !== nTok && (t.type === 'ssc' || t.type === 'text' || t.type === 'identifier' || t.type === 'unknown' || t.type === 'gateRef' || t.type === 'boundary')).map(t => t.value);
                    if (!items.length || k < 1 || k > items.length) break;
                    // gate names as before: COMBINE_<k>OF<m>_N<counter> inside another COMBINE, COMBINE_<k>OF<m>_<letter> otherwise
                    const combineLetterSuffix = (n) => { let s = '', x = n; do { s = String.fromCharCode(65 + (x % 26)) + s; x = Math.floor(x / 26) - 1; } while (x >= 0); return s; };
                    const gateName = inOther ? 'COMBINE_' + k + 'OF' + items.length + '_N' + localGateCounter : 'COMBINE_' + k + 'OF' + items.length + '_' + combineLetterSuffix(localGateCounter - 1);
                    localGateCounter++;
                    if (!inOther) combineTop = gateName;
                    gates.push({ id: gateName.toLowerCase().replace(/[^a-z0-9]/g, '-'), label: gateName, type: (items.length - k + 1) + '/' + items.length, children: items });
                    expandedTokens.splice(nested, c - nested + 1, { type: 'gateRef', value: gateName });
                }
                // a statement that is only a COMBINE: its gate
                if (combineTop && expandedTokens.length === 1 && expandedTokens[0].type === 'gateRef' && expandedTokens[0].value === combineTop) return { isGate: true, gateName: combineTop, nextGateId: localGateCounter };

                // ── Handle UNLESS: split on UNLESS keyword ──────────────────────────────
                // SYSTEM WORKS = <expr> UNLESS <condition>
                // Failure: (expr fails) OR (condition holds → house event TRUE)
                const unlessIdx = expandedTokens.findIndex(t => t.value === 'UNLESS');
                if (unlessIdx >= 0) {
                    const baseTokens = expandedTokens.slice(0, unlessIdx);
                    const condTokens = expandedTokens.slice(unlessIdx + 1);
                    
                    // Build failure gate for base expression
                    const baseResult = translateWorksToFailure(baseTokens, variables, localGateCounter, gates, modules, moduleGates, supercompMap, houseEvents, ifThenRules);
                    localGateCounter = baseResult.nextGateId;
                    
                    // Build condition subtree: condition holding causes failure
                    // Condition element in success space → its failure in failure space is NOT-condition
                    // But UNLESS condition means: if condition is TRUE, system fails
                    // So in failure space: condition being TRUE (it works) is a failure path
                    // We represent this as a house event or as the element itself (it failing = condition true)
                    const condResult = translateConditionToFailure(condTokens, variables, localGateCounter, gates, modules, moduleGates, supercompMap, houseEvents, ifThenRules, 'holds');
                    localGateCounter = condResult.nextGateId;
                    
                    // OR gate: system fails if base fails OR condition holds
                    const baseChild = baseResult.isGate ? baseResult.gateName : (baseResult.items && baseResult.items.length === 1 ? baseResult.items[0] : null);
                    const condChild = condResult.isGate ? condResult.gateName : (condResult.items && condResult.items.length === 1 ? condResult.items[0] : null);
                    
                    const children = [];
                    if (baseResult.isGate) children.push(baseResult.gateName);
                    else if (baseResult.items) children.push(...baseResult.items);
                    if (condResult.isGate) children.push(condResult.gateName);
                    else if (condResult.items) children.push(...condResult.items);
                    
                    if (children.length > 1) {
                        const gateName = `GATE-${localGateCounter}`;
                        localGateCounter++;
                        gates.push({ id: gateName.toLowerCase(), label: gateName, type: 'OR', children });
                        return { isGate: true, gateName, nextGateId: localGateCounter };
                    } else if (children.length === 1) {
                        return { isGate: false, items: children, nextGateId: localGateCounter };
                    }
                }

                // ── Handle WHEN: split on WHEN keyword ─────────────────────────────────
                // SYSTEM WORKS = <expr> WHEN <condition>
                // System only works when condition holds.
                // Failure: (expr fails) OR (condition does NOT hold → condition-failure event)
                const whenIdx = expandedTokens.findIndex(t => t.value === 'WHEN');
                if (whenIdx >= 0) {
                    const baseTokens = expandedTokens.slice(0, whenIdx);
                    const condTokens = expandedTokens.slice(whenIdx + 1);
                    
                    const baseResult = translateWorksToFailure(baseTokens, variables, localGateCounter, gates, modules, moduleGates, supercompMap, houseEvents, ifThenRules);
                    localGateCounter = baseResult.nextGateId;
                    
                    // WHEN condition: condition NOT holding is a failure path
                    // = condition element failing (normal failure space translation)
                    const condResult = translateConditionToFailure(condTokens, variables, localGateCounter, gates, modules, moduleGates, supercompMap, houseEvents, ifThenRules, 'fails');
                    localGateCounter = condResult.nextGateId;
                    
                    const children = [];
                    if (baseResult.isGate) children.push(baseResult.gateName);
                    else if (baseResult.items) children.push(...baseResult.items);
                    if (condResult.isGate) children.push(condResult.gateName);
                    else if (condResult.items) children.push(...condResult.items);
                    
                    if (children.length > 1) {
                        const gateName = `GATE-${localGateCounter}`;
                        localGateCounter++;
                        gates.push({ id: gateName.toLowerCase(), label: gateName, type: 'OR', children });
                        return { isGate: true, gateName, nextGateId: localGateCounter };
                    } else if (children.length === 1) {
                        return { isGate: false, items: children, nextGateId: localGateCounter };
                    }
                }

                // ── Handle RELIES ON: expand dependencies ───────────────────────────────
                // <element> RELIES ON <dependency>
                // If dependency fails, element fails.  Add dependency as extra OR child.
                const reliesOnIdx = expandedTokens.findIndex(t => t.value === 'RELIES ON');
                if (reliesOnIdx >= 0) {
                    // Everything before RELIES ON: the element(s) that rely
                    // Everything after RELIES ON: the dependency
                    // In failure space: OR gate of (elements fail) OR (dependency fails)
                    const subjectTokens = expandedTokens.slice(0, reliesOnIdx);
                    const depTokens = expandedTokens.slice(reliesOnIdx + 1);
                    
                    const subResult = translateWorksToFailure(subjectTokens, variables, localGateCounter, gates, modules, moduleGates, supercompMap, houseEvents, ifThenRules);
                    localGateCounter = subResult.nextGateId;
                    
                    const depResult = translateWorksToFailure(depTokens, variables, localGateCounter, gates, modules, moduleGates, supercompMap, houseEvents, ifThenRules);
                    localGateCounter = depResult.nextGateId;
                    
                    const children = [];
                    if (subResult.isGate) children.push(subResult.gateName);
                    else if (subResult.items) children.push(...subResult.items);
                    if (depResult.isGate) children.push(depResult.gateName);
                    else if (depResult.items) children.push(...depResult.items);
                    
                    if (children.length > 1) {
                        const gateName = `GATE-${localGateCounter}`;
                        localGateCounter++;
                        gates.push({ id: gateName.toLowerCase(), label: gateName, type: 'OR', children });
                        return { isGate: true, gateName, nextGateId: localGateCounter };
                    }
                    return { isGate: false, items: children, nextGateId: localGateCounter };
                }

                // ── Handle NOT: wrap next token/group in a NOT node ─────────────────────
                // NOT is handled inside processParentheses / OR/AND split by tagging tokens
                // We pre-process NOT here: replace NOT <element> with a notRef token
                const notProcessed = [];
                for (let ni = 0; ni < expandedTokens.length; ni++) {
                    if (expandedTokens[ni].value === 'NOT') {
                        // Next substantive token becomes a NOT-wrapped reference
                        ni++;
                        if (ni < expandedTokens.length) {
                            const nextTok = expandedTokens[ni];
                            if (nextTok.value === '(') {
                                // NOT ( expr ) — find matching paren, collect inner tokens
                                let depth = 1;
                                let j = ni + 1;
                                while (j < expandedTokens.length && depth > 0) {
                                    if (expandedTokens[j].value === '(') depth++;
                                    else if (expandedTokens[j].value === ')') depth--;
                                    j++;
                                }
                                const innerTokens = expandedTokens.slice(ni + 1, j - 1);
                                // Apply De Morgan's law directly in success space:
                                //   NOT(A AND B AND C) fails when all of A,B,C hold
                                //     → AND gate of complement events NOT-A, NOT-B, NOT-C
                                //   NOT(A OR B OR C) fails when any of A,B,C holds
                                //     → OR gate of complement events NOT-A, NOT-B, NOT-C
                                // This avoids double-converting through translateWorksToFailure,
                                // which would wrongly turn the inner expression into failure space
                                // before negating it (producing the wrong gate type and leaving
                                // unresolvable GATE references in cut sets).
                                // 1.8.29 (SYS-HTSW-007): De Morgan in success space — NOT (X OR Y) is (NOT-X AND NOT-Y),
                                // NOT (X AND Y) is (NOT-X OR NOT-Y); each term is bracketed so AND still binds before OR, a
                                // NOT inside the group cancels; the result is translated like any success expression.
                                const complementTok = (t) => {
                                    const v = String(t.value);
                                    if (v.startsWith('NOT-')) return { type: 'gateRef', value: v.slice(4) };
                                    const ng = 'NOT-' + v;
                                    if (!gates.find(g => g.label === ng)) gates.push({ id: ng.toLowerCase().replace(/[^a-z0-9]/g, '-'), label: ng, type: 'NOT', children: [v], isNotGate: true });
                                    return { type: 'gateRef', value: ng };
                                };
                                const closeOf = (tks, o) => { let d = 0; for (let e = o; e < tks.length; e++) { if (tks[e].value === '(') d++; if (tks[e].value === ')') { d--; if (d === 0) return e; } } return tks.length - 1; };
                                const deMorgan = (tks) => {
                                    const terms = [[]]; let d = 0;
                                    for (const t of tks) { if (t.value === '(') d++; if (t.value === ')') d--; if (d === 0 && t.value === 'OR') terms.push([]); else terms[terms.length - 1].push(t); }
                                    const out = [];
                                    terms.forEach((term, ti) => {
                                        if (ti) out.push({ type: 'keyword', value: 'AND' });
                                        out.push({ type: 'keyword', value: '(' });
                                        for (let q = 0; q < term.length; q++) {
                                            const t = term[q];
                                            if (t.value === '(') { const e = closeOf(term, q); out.push({ type: 'keyword', value: '(' }, ...deMorgan(term.slice(q + 1, e)), { type: 'keyword', value: ')' }); q = e; continue; }
                                            if (t.value === 'AND') { out.push({ ...t, value: 'OR' }); continue; }
                                            if (t.value === 'NOT') {   // NOT inside the negated group cancels
                                                const nx = term[q + 1]; if (!nx) continue;
                                                if (nx.value === '(') { const e = closeOf(term, q + 1); out.push({ type: 'keyword', value: '(' }, ...term.slice(q + 2, e), { type: 'keyword', value: ')' }); q = e; }
                                                else { out.push(nx); q++; }
                                                continue;
                                            }
                                            if (t.value === 'WORKS' || t.value === 'FAILS') continue;
                                            out.push(complementTok(t));
                                        }
                                        out.push({ type: 'keyword', value: ')' });
                                    });
                                    return out;
                                };
                                notProcessed.push({ type: 'keyword', value: '(' }, ...deMorgan(innerTokens), { type: 'keyword', value: ')' });
                                ni = j - 1;
                                continue;
                                const negResult = negateSuccessExpr(innerTokens, localGateCounter, gates);   // (1.8.28 and earlier)
                                localGateCounter = negResult.nextGateId;
                                if (negResult.isGate) {
                                    notProcessed.push({ type: 'gateRef', value: negResult.gateName });
                                } else if (negResult.items && negResult.items.length === 1) {
                                    notProcessed.push({ type: 'gateRef', value: negResult.items[0] });
                                } else if (negResult.items && negResult.items.length > 1) {
                                    // Multiple complement leaves — wrap in AND gate
                                    const wrapName = `NOT-GROUP-${localGateCounter}`;
                                    localGateCounter++;
                                    gates.push({ id: wrapName.toLowerCase().replace(/[^a-z0-9]/g, '-'), label: wrapName, type: 'AND', children: negResult.items });
                                    notProcessed.push({ type: 'gateRef', value: wrapName });
                                }
                                ni = j - 1;
                            } else {
                                // NOT <single-element>: create a NOT node wrapping this element
                                const elemName = nextTok.value;
                                const notGateName = `NOT-${elemName}`;
                                // Only add if not already in gates
                                if (!gates.find(g => g.label === notGateName)) {
                                    gates.push({ id: notGateName.toLowerCase().replace(/[^a-z0-9]/g, '-'), label: notGateName, type: 'NOT', children: [elemName], isNotGate: true });
                                }
                                notProcessed.push({ type: 'gateRef', value: notGateName });
                            }
                        }
                    } else {
                        notProcessed.push(expandedTokens[ni]);
                    }
                }

                // ── Check for voting gate: [number][variable|list][WORKS|FAILS] ─────────
                // WORKS: k-of-n must work → (n-k+1)-of-n failure (existing logic)
                // FAILS: k-of-n must fail → k-of-n AND gate
                {
                    const tks = notProcessed;
                    if (tks.length >= 2 && tks[0].type === 'number') {
                        const k = parseInt(tks[0].value);
                        const items = [];
                        let stateKeyword = null;
                        
                        // Collect items from variable or sequential SSCs
                        if (tks[1].type === 'variable' && variables[tks[1].value]) {
                            for (const t of variables[tks[1].value]) {
                                if (t.type === 'ssc' || 
                                    t.type === 'text' || t.type === 'identifier' || t.type === 'unknown') {
                                    items.push(t.value);
                                }
                            }
                            stateKeyword = tks[2] ? tks[2].value : 'WORKS';
                        } else if (tks[1].type === 'ssc' || tks[1].type === 'text' || tks[1].type === 'identifier') {
                            items.push(tks[1].value);
                            stateKeyword = tks[2] ? tks[2].value : 'WORKS';
                        }
                        
                        if (items.length > 0 && (stateKeyword === 'WORKS' || stateKeyword === 'FAILS')) {
                            const n = items.length;
                            let gateType, gateName;
                            
                            if (stateKeyword === 'WORKS') {
                                // k-of-n must work → system fails when (n-k+1) or more fail
                                const x = n - k + 1;
                                gateName = `GATE-${localGateCounter}`;
                                localGateCounter++;
                                gates.push({ id: gateName.toLowerCase(), label: gateName, type: `${x}/${n}`, children: items });
                            } else {
                                // FAILS: k-of-n must fail → AND gate of k items failing
                                // If k === n, all must fail → regular AND
                                // If k < n, k-of-n failure gate
                                gateName = `GATE-${localGateCounter}`;
                                localGateCounter++;
                                if (k === n) {
                                    gates.push({ id: gateName.toLowerCase(), label: gateName, type: 'AND', children: items });
                                } else {
                                    gates.push({ id: gateName.toLowerCase(), label: gateName, type: `${k}/${n}`, children: items });
                                }
                            }
                            
                            return { isGate: true, gateName, nextGateId: localGateCounter };
                        }
                    }
                }

                // ── Handle standalone WORKS/FAILS suffix on a single element ────────────
                // e.g.  "SSC-1 FAILS"  →  treat SSC-1 as a basic failure event (normal)
                // e.g.  "SSC-1 WORKS"  →  in a consequence/condition context: wrap as NOT
                //   In SYSTEM WORKS = context, a lone element is already a failure event.
                //   A lone "X FAILS" is equivalent to just "X" in failure space.
                //   A lone "X WORKS" in failure space is a NOT gate (X working = it doesn't fail).
                {
                    // Strip trailing WORKS/FAILS keywords to get the base element list
                    const stripped = notProcessed.filter(t => t.value !== 'WORKS' && t.value !== 'FAILS' && t.value !== 'IS TRUE' && t.value !== 'IS FALSE' && t.value !== 'IS');
                    
                    // Check if there's a WORKS keyword at the end (standalone, not voting)
                    const hasWorksAtEnd = notProcessed.length > 0 && notProcessed[notProcessed.length - 1].value === 'WORKS';
                    
                    if (hasWorksAtEnd && stripped.length === 1) {
                        // Single element WORKS → in failure space, this element working is a failure preventer
                        // Represent as NOT gate around the element
                        const elemName = stripped[0].value;
                        const notGateName = `NOT-${elemName}`;
                        if (!gates.find(g => g.label === notGateName)) {
                            gates.push({ id: notGateName.toLowerCase().replace(/[^a-z0-9]/g, '-'), label: notGateName, type: 'NOT', children: [elemName], isNotGate: true });
                        }
                        return { isGate: true, gateName: notGateName, nextGateId: localGateCounter };
                    }
                    
                    // For FAILS suffix or no suffix — proceed with stripped tokens to AND/OR parsing
                    return parseWithOrPrecedence(stripped, localGateCounter, gates);
                }
            }

function buildFailureTree(topNode, gates) {
                const tree = {
                    id: topNode.id,
                    label: topNode.label,
                    type: topNode.type,
                    children: []
                };

                for (const child of topNode.children) {
                    if (typeof child === 'string') {
                        const gate = (typeof sysGateByLabel === 'function') ? sysGateByLabel(gates, child) : gates.find(g => g.label === child);
                        if (gate) {
                            tree.children.push(buildGateNode(gate, gates));
                        } else {
                            tree.children.push({
                                id: child.toLowerCase().replace(/[^a-z0-9]/g, '-'),
                                label: child,
                                type: 'BASIC',
                                children: []
                            });
                        }
                    } else {
                        tree.children.push({
                            id: `item-${Math.random()}`,
                            label: String(child),
                            type: 'BASIC',
                            children: []
                        });
                    }
                }

                return tree;
            }

function parseWithOrPrecedence(tokens, startGateId, gates) {
                let gateCounter = startGateId || 1;
                
                // First, handle any parenthesized sub-expressions by recursively processing them
                const processedTokens = processParentheses(tokens, gateCounter, gates);
                gateCounter = processedTokens.nextGateId || gateCounter;
                const flatTokens = processedTokens.tokens;
                
                // 1.8.29: AND binds before OR (Specification KUREAS-HOWITWORKS D-3): the success expression is first split at
                // OR; each OR term (an AND term) fails as before; the system fails only when every OR term fails (AND gate).
                const orTerms = splitByOperator(flatTokens, 'OR');
                if (orTerms.length > 1) {
                    const termItems = [];
                    for (const term of orTerms) {
                        const r = parseWithOrPrecedence(term, gateCounter, gates);
                        gateCounter = r.nextGateId || gateCounter + 1;
                        if (r.isGate) termItems.push(r.gateName);
                        else if (r.items && r.items.length === 1) termItems.push(r.items[0]);
                        else if (r.items && r.items.length > 1) {   // an AND term given as items: its failure is an OR of them
                            const og = 'GATE-OR-' + gateCounter; gateCounter++;
                            gates.push({ id: og.toLowerCase(), label: og, type: 'OR', children: r.items }); termItems.push(og);
                        }
                    }
                    let gname = termItems.slice(0, 3).map(x => String(x).replace(/[^a-zA-Z0-9_]/g, '_')).join('_AND_') + (termItems.length > 3 ? '_AND_' + (termItems.length - 3) + '_more' : '');
                    let u = gname, sfx = 1; while (gates.find(g => g.label === u)) { u = gname + '_' + sfx; sfx++; }
                    gates.push({ id: u.toLowerCase().replace(/[^a-z0-9_]/g, '-'), label: u, type: 'AND', children: termItems });
                    return { isGate: true, gateName: u, nextGateId: gateCounter + 1 };
                }
                // Now split by AND (an OR term: its operands joined by AND)
                const andGroups = splitByOperator(flatTokens, 'AND');
                
                if (andGroups.length > 1) {
                    // Multiple AND groups: A AND B AND C
                    // Process each group for OR operators
                    const processedItems = [];
                    
                    for (const group of andGroups) {
                        const result = processOrGroup(group, gateCounter, gates);
                        if (result.isGate) {
                            processedItems.push(result.gateName);
                            gateCounter = result.nextGateId || gateCounter + 1;
                        } else if (result.items && result.items.length > 0) {
                            processedItems.push(...result.items);
                        }
                    }
                    
                    // In success space: A AND B means both must work
                    // In failure space: A' OR B' means either can fail
                    // This is an OR gate - we'll let the top level handle subsumption
                    // Create descriptive name from children
                    const nameItems = processedItems.slice(0, 3).map(item => 
                        String(item).replace(/[^a-zA-Z0-9_]/g, '_')
                    );
                    let mainGateName;
                    if (processedItems.length <= 3) {
                        mainGateName = nameItems.join('_OR_');
                    } else {
                        mainGateName = nameItems.join('_OR_') + `_OR_${processedItems.length - 3}_more`;
                    }
                    
                    // Ensure unique
                    let uniqueName = mainGateName;
                    let suffix = 1;
                    while (gates.find(g => g.label === uniqueName)) {
                        uniqueName = `${mainGateName}_${suffix}`;
                        suffix++;
                    }
                    
                    gates.push({
                        id: uniqueName.toLowerCase().replace(/[^a-z0-9_]/g, '-'),
                        label: uniqueName,
                        type: 'OR',
                        children: processedItems
                    });
                    
                    return {
                        isGate: true,
                        gateName: uniqueName,
                        nextGateId: gateCounter + 1
                    };
                } else {
                    // No AND, just process OR
                    return processOrGroup(flatTokens, gateCounter, gates);
                }
            }

function translateConditionToFailure(condTokens, variables, startGateId, gates, modules, moduleGates, supercompMap, houseEvents, ifThenRules, mode) {
                let localGateCounter = startGateId;
                
                // Strip WORKS/FAILS keywords
                const elemTokens = condTokens.filter(t => t.value !== 'WORKS' && t.value !== 'FAILS');
                const hasWorksKw = condTokens.some(t => t.value === 'WORKS');
                const hasFailsKw = condTokens.some(t => t.value === 'FAILS');
                
                if (elemTokens.length === 0) return { isGate: false, items: [], nextGateId: localGateCounter };
                
                if (mode === 'holds') {
                    // UNLESS condition: condition being present (working/true) causes failure
                    // In failure space: represent as a house event with probability 1 IF condition holds
                    // Simplification: treat condition element as a HOUSE event (present = failure path)
                    // If condition is X WORKS, X working causes failure → NOT-X fails (X working is a failure initiator)
                    // We represent this as a special house/conditional event node
                    if (hasWorksKw) {
                        // The condition "X WORKS" triggering system failure → NOT gate (X working is bad)
                        const elemName = elemTokens.map(t => t.value).join(' ');
                        const notGateName = `NOT-${elemName}`;
                        if (!gates.find(g => g.label === notGateName)) {
                            gates.push({ id: notGateName.toLowerCase().replace(/[^a-z0-9]/g, '-'), label: notGateName, type: 'NOT', children: [elemName], isNotGate: true });
                        }
                        return { isGate: true, gateName: notGateName, nextGateId: localGateCounter };
                    } else {
                        // UNLESS X FAILS or UNLESS X: X itself failing is an extra cause.
                        // 1.8.28: the condition holds as written (SYS-HTSW-019): "(X AND Y)" holds when X and Y both hold. The
                        // success-to-failure translation swaps AND and OR, so the condition is handed over with them mirrored
                        // and each top-level term bracketed (AND still binds before OR in the condition as written).
                        const mirror = (tks) => {
                            const terms = [[]]; let d = 0;
                            for (const t of tks) { if (t.value === '(') d++; if (t.value === ')') d--; if (d === 0 && t.value === 'OR') terms.push([]); else terms[terms.length - 1].push(t); }
                            const out = [];
                            terms.forEach((term, ti) => {
                                if (ti) out.push({ type: 'keyword', value: 'AND' });
                                out.push({ type: 'keyword', value: '(' });
                                for (let j = 0; j < term.length; j++) {
                                    const t = term[j];
                                    if (t.value === '(') { let dd = 0, e = j; for (; e < term.length; e++) { if (term[e].value === '(') dd++; if (term[e].value === ')') { dd--; if (dd === 0) break; } }
                                        out.push(t, ...mirror(term.slice(j + 1, e)), term[e]); j = e; continue; }
                                    out.push(t.value === 'AND' ? { ...t, value: 'OR' } : t);
                                }
                                out.push({ type: 'keyword', value: ')' });
                            });
                            return out;
                        };
                        const hasOp = elemTokens.some(t => t.value === 'AND' || t.value === 'OR');
                        return translateWorksToFailure(hasOp ? mirror(elemTokens) : elemTokens, variables, localGateCounter, gates, modules, moduleGates, supercompMap, houseEvents, ifThenRules);
                    }
                } else {
                    // WHEN condition: condition NOT holding causes failure
                    // Normal failure-space translation of the condition element
                    return translateWorksToFailure(elemTokens, variables, localGateCounter, gates, modules, moduleGates, supercompMap, houseEvents, ifThenRules);
                }
            }

function negateSuccessExpr(tokens, startGateId, gates) {
                let gateCounter = startGateId || 1;

                // Helper: wrap a single leaf name as a complement event.
                // Returns the complement event name string.
                function complementLeaf(name) {
                    if (name.startsWith('NOT-')) return name.slice(4); // double-NOT cancels
                    const cName = 'NOT-' + name;
                    // Register as a NOT gate leaf so the tree renderer and cut-set
                    // generator both recognise it.
                    if (!gates.find(g => g.label === cName)) {
                        gates.push({
                            id: cName.toLowerCase().replace(/[^a-z0-9]/g, '-'),
                            label: cName,
                            type: 'NOT',
                            children: [name],
                            isNotGate: true
                        });
                    }
                    return cName;
                }

                // Flatten any parenthesised sub-expressions first, recursing into them.
                // After this pass every token is either a keyword (AND/OR) or a leaf name.
                const flat = [];
                let i = 0;
                while (i < tokens.length) {
                    const tok = tokens[i];
                    if (tok.value === '(') {
                        let depth = 1, j = i + 1;
                        while (j < tokens.length && depth > 0) {
                            if (tokens[j].value === '(') depth++;
                            else if (tokens[j].value === ')') depth--;
                            j++;
                        }
                        const inner = tokens.slice(i + 1, j - 1);
                        // Recurse: negate the inner group
                        const sub = negateSuccessExpr(inner, gateCounter, gates);
                        gateCounter = sub.nextGateId;
                        if (sub.isGate) {
                            flat.push({ type: 'gateRef', value: sub.gateName });
                        } else if (sub.items) {
                            sub.items.forEach(it => flat.push({ type: 'gateRef', value: it }));
                        }
                        i = j;
                    } else if (tok.value === 'NOT') {
                        // NOT inside the expr — double negation: NOT(NOT(x)) = x
                        i++;
                        if (i < tokens.length) {
                            if (tokens[i].value === '(') {
                                // NOT( inner ) inside the already-negated expr — double-negate
                                let depth = 1, j = i + 1;
                                while (j < tokens.length && depth > 0) {
                                    if (tokens[j].value === '(') depth++;
                                    else if (tokens[j].value === ')') depth--;
                                    j++;
                                }
                                const inner = tokens.slice(i + 1, j - 1);
                                // translateWorksToFailure handles the inner as failure space
                                const sub = negateSuccessExpr(inner, gateCounter, gates);
                                gateCounter = sub.nextGateId;
                                // Un-negate: the items are already complements; just pass through
                                // as plain leaves (double NOT cancels).
                                if (sub.isGate) {
                                    flat.push({ type: 'gateRef', value: sub.gateName });
                                } else if (sub.items) {
                                    sub.items.forEach(it => {
                                        // Strip one layer of NOT- if present (double-NOT cancels)
                                        const plain = it.startsWith('NOT-') ? it.slice(4) : complementLeaf(it);
                                        flat.push({ type: 'gateRef', value: plain });
                                    });
                                }
                                i = j;
                            } else {
                                // NOT single — double-negate = plain event
                                const name = tokens[i].value;
                                const plain = name.startsWith('NOT-') ? name.slice(4) : name;
                                flat.push({ type: 'gateRef', value: plain });
                                i++;
                            }
                        }
                    } else if (tok.value === 'AND' || tok.value === 'OR') {
                        flat.push(tok);
                        i++;
                    } else if (tok.type === 'ssc' ||
                               tok.type === 'text' || tok.type === 'gateRef' ||
                               tok.type === 'identifier' || tok.type === 'unknown' ||
                               tok.type === 'keyword' /* catchall */) {
                        // Leaf — complement it
                        const cName = complementLeaf(tok.value);
                        flat.push({ type: 'gateRef', value: cName });
                        i++;
                    } else {
                        i++;
                    }
                }

                // Now split flat by AND vs OR to determine gate type.
                // In the negated expression the AND/OR operators are PRESERVED
                // (De Morgan already flipped AND↔OR via the recursive complement at each leaf;
                // the top-level operator here was in the original success expression).
                // Actually De Morgan: NOT(A AND B) = NOT-A OR NOT-B  → split by AND → OR gate
                //                    NOT(A OR  B) = NOT-A AND NOT-B → split by OR  → AND gate
                const andParts = [];
                let cur = [];
                for (const t of flat) {
                    if (t.value === 'AND') { andParts.push(cur); cur = []; }
                    else cur.push(t);
                }
                andParts.push(cur);

                const orParts = [];
                let cur2 = [];
                for (const t of flat) {
                    if (t.value === 'OR') { orParts.push(cur2); cur2 = []; }
                    else cur2.push(t);
                }
                orParts.push(cur2);

                const hasAnd = andParts.length > 1;
                const hasOr  = orParts.length  > 1;

                // Collect leaf names (gateRef values) from a group of flat tokens
                const leafNames = (group) => group
                    .filter(t => t.type === 'gateRef' || (t.type !== undefined && t.value && t.value !== 'AND' && t.value !== 'OR'))
                    .map(t => t.value);

                if (!hasAnd && !hasOr) {
                    // Single leaf (already complemented above)
                    const names = leafNames(flat);
                    return { isGate: false, items: names, nextGateId: gateCounter };
                }

                if (hasAnd && !hasOr) {
                    // Original was AND → De Morgan gives OR of complements
                    const children = andParts.flatMap(leafNames);
                    const gName = children.slice(0,3).join('_OR_') + (children.length > 3 ? `_OR_${children.length-3}_more` : '');
                    let unique = gName; let sfx = 1;
                    while (gates.find(g => g.label === unique)) unique = gName + '_' + (sfx++);
                    gates.push({ id: unique.toLowerCase().replace(/[^a-z0-9_]/g,'-'), label: unique, type: 'OR', children });
                    return { isGate: true, gateName: unique, nextGateId: gateCounter };
                }

                if (hasOr && !hasAnd) {
                    // Original was OR → De Morgan gives AND of complements
                    const children = orParts.flatMap(leafNames);
                    const gName = children.slice(0,3).join('_AND_') + (children.length > 3 ? `_AND_${children.length-3}_more` : '');
                    let unique = gName; let sfx = 1;
                    while (gates.find(g => g.label === unique)) unique = gName + '_' + (sfx++);
                    gates.push({ id: unique.toLowerCase().replace(/[^a-z0-9_]/g,'-'), label: unique, type: 'AND', children });
                    return { isGate: true, gateName: unique, nextGateId: gateCounter };
                }

                // Mixed AND and OR — build a composite gate using AND precedence
                // (same approach as parseWithOrPrecedence but inverted: AND → OR, OR → AND)
                // Split by OR first (higher precedence in the complement), yielding AND-groups
                const orGroups = [];
                let og = [];
                for (const t of flat) {
                    if (t.value === 'OR') { orGroups.push(og); og = []; }
                    else og.push(t);
                }
                orGroups.push(og);

                const andGroupChildren = orGroups.map(group => {
                    const names = leafNames(group.filter(t => t.value !== 'AND'));
                    if (names.length === 1) return names[0];
                    // Sub-AND group → OR gate (De Morgan)
                    const subName = names.slice(0,3).join('_AND_') + (names.length > 3 ? `_more` : '');
                    let uName = subName; let s = 1;
                    while (gates.find(g => g.label === uName)) uName = subName + '_' + (s++);
                    gates.push({ id: uName.toLowerCase().replace(/[^a-z0-9_]/g,'-'), label: uName, type: 'AND', children: names });
                    gateCounter++;
                    return uName;
                });

                const topName = andGroupChildren.slice(0,3).join('_OR_') + (andGroupChildren.length > 3 ? `_more` : '');
                let uTop = topName; let st = 1;
                while (gates.find(g => g.label === uTop)) uTop = topName + '_' + (st++);
                gates.push({ id: uTop.toLowerCase().replace(/[^a-z0-9_]/g,'-'), label: uTop, type: 'OR', children: andGroupChildren });
                return { isGate: true, gateName: uTop, nextGateId: gateCounter };
            }

var sysDagBuild = null;   // 1.9.28: set by compileSystem: gate nodes are shared (a DAG), not copied per reference
const sysGateIdx = new WeakMap();
function sysGateByLabel(allGates, label) { let m = sysGateIdx.get(allGates); if (!m || m.n !== allGates.length) { m = new Map(); m.n = allGates.length; for (const g of allGates) if (!m.has(g.label)) m.set(g.label, g); sysGateIdx.set(allGates, m); } return m.get(label); }
function buildGateNode(gate, allGates) {
                if (sysDagBuild) { const hit = sysDagBuild.get(gate); if (hit) return hit; }
                const node = {
                    id: gate.id,
                    label: gate.label,
                    type: gate.type,
                    children: [],
                    isNotGate: gate.isNotGate || false
                };
                if (sysDagBuild) sysDagBuild.set(gate, node);

                for (const child of gate.children) {
                    if (typeof child === 'string' && child.charCodeAt(0) === 2) {   // 1.9.71: an SSC named like a SUBSYS system
                        node.children.push({ id: child.slice(1).toLowerCase().replace(/[^a-z0-9]/g, '-'), label: child.slice(1), type: gate.type === 'NOT' ? 'BASIC_NOT' : 'BASIC', children: [] });
                    } else if (typeof child === 'string') {
                        const childGate = sysGateByLabel(allGates, child);
                        if (childGate) {
                            node.children.push(buildGateNode(childGate, allGates));
                        } else {
                            node.children.push({
                                id: child.toLowerCase().replace(/[^a-z0-9]/g, '-'),
                                label: child,
                                type: gate.type === 'NOT' ? 'BASIC_NOT' : 'BASIC',
                                children: []
                            });
                        }
                    } else {
                        node.children.push({
                            id: `item-${Math.random()}`,
                            label: String(child),
                            type: 'BASIC',
                            children: []
                        });
                    }
                }

                return node;
            }

function processParentheses(tokens, startGateId, gates) {
                let gateCounter = startGateId;
                const result = [];
                let i = 0;
                
                while (i < tokens.length) {
                    const token = tokens[i];
                    
                    if (token.value === '(') {
                        // Find matching closing parenthesis
                        let depth = 1;
                        let j = i + 1;
                        while (j < tokens.length && depth > 0) {
                            if (tokens[j].value === '(') depth++;
                            else if (tokens[j].value === ')') depth--;
                            j++;
                        }
                        
                        // Extract tokens inside parentheses
                        const innerTokens = tokens.slice(i + 1, j - 1);
                        
                        // Recursively process the inner expression
                        const innerResult = parseWithOrPrecedence(innerTokens, gateCounter, gates);
                        gateCounter = innerResult.nextGateId;
                        
                        if (innerResult.isGate) {
                            // Add a reference token to the gate
                            result.push({ type: 'gateRef', value: innerResult.gateName });
                        } else if (innerResult.items && innerResult.items.length > 0) {
                            // Add the items as tokens
                            innerResult.items.forEach(item => {
                                result.push({ type: 'ssc', value: item });
                            });
                        }
                        
                        i = j; // Skip past the closing parenthesis
                    } else if (token.value === ')') {
                        // Unmatched closing paren - skip
                        i++;
                    } else {
                        result.push(token);
                        i++;
                    }
                }
                
                return { tokens: result, nextGateId: gateCounter };
            }

function splitByOperator(tokens, operator) {
                const groups = [];
                let currentGroup = [];
                
                for (const token of tokens) {
                    if (token.value === operator) {
                        if (currentGroup.length > 0) {
                            groups.push(currentGroup);
                            currentGroup = [];
                        }
                    } else {
                        currentGroup.push(token);
                    }
                }
                
                if (currentGroup.length > 0) {
                    groups.push(currentGroup);
                }
                
                return groups.length > 0 ? groups : [tokens];
            }

function processOrGroup(tokens, startGateId, gates) {
                // Split by OR
                const orGroups = splitByOperator(tokens, 'OR');
                
                if (orGroups.length > 1) {
                    // Multiple OR groups: A OR B OR C
                    // In success space: A OR B means either can work
                    // In failure space: A' AND B' means both must fail
                    const items = [];
                    for (const group of orGroups) {
                        for (const token of group) {
                            // Accept SSC, text, identifier, unknown, or gateRef token types
                            if (token.type === 'ssc' || 
                                token.type === 'text' || token.type === 'identifier' || 
                                token.type === 'unknown' || token.type === 'gateRef') {
                                items.push(token.value);
                            }
                        }
                    }
                    
                    // Create descriptive gate name from children: Child1_AND_Child2_AND_Child3
                    // Limit to first 3 children to avoid overly long names
                    const nameItems = items.slice(0, 3).map(item => 
                        String(item).replace(/[^a-zA-Z0-9_]/g, '_')
                    );
                    let gateName;
                    if (items.length <= 3) {
                        gateName = nameItems.join('_AND_');
                    } else {
                        gateName = nameItems.join('_AND_') + `_AND_${items.length - 3}_more`;
                    }
                    
                    // Ensure gate name is unique
                    let uniqueName = gateName;
                    let suffix = 1;
                    while (gates.find(g => g.label === uniqueName)) {
                        uniqueName = `${gateName}_${suffix}`;
                        suffix++;
                    }
                    
                    gates.push({
                        id: uniqueName.toLowerCase().replace(/[^a-z0-9_]/g, '-'),
                        label: uniqueName,
                        type: 'AND',
                        children: items
                    });
                    
                    return {
                        isGate: true,
                        gateName: uniqueName,
                        nextGateId: (startGateId || 0) + 1
                    };
                } else {
                    // No OR, collect SSCs and gate references
                    const items = [];
                    for (const token of tokens) {
                        // Accept SSC, text, identifier, unknown, or gateRef token types
                        if (token.type === 'ssc' || 
                            token.type === 'text' || token.type === 'identifier' || 
                            token.type === 'unknown' || token.type === 'gateRef') {
                            items.push(token.value);
                        }
                    }
                    
                    return {
                        isGate: false,
                        items: items,
                        nextGateId: startGateId || 1   // no gate created; keep the counter (was missing, gave "GATE-NaN")
                    };
                }
            }

function parseSystemWorksExpression(tokens, systemName) {
                return parseSystemWorksExpressionCore(sysExpandSubsystemTokens(tokens, systems, normalizeBracketTokens, [activeSystemId]), systemName);
            }

// ── From KUREAS-SYS FailureAnalysisModal, verbatim ──
function buildBasicEventData(sscsInSystem, settings, systemLogic) {
                    const data = {};
                    
                    // Helper to get probability from a failure mode
                    const getFailureModeProbability = (fm) => fm.probabilityType === 'screened' ? { prob: 0, isLinked: false, isScreened: true } : { prob: sysFmPointProb(fm, settings), isLinked: false }   /* 1.8.5: sysFmPointProb (KUREAS-QUANT) */;
                    
                    for (const ssc of sscsInSystem) {
                        if (ssc.failureModes && ssc.failureModes.length > 0) {
                            const applicableModes = ssc.failureModes.filter(fm => 
                                fm.applicable !== false && fm.probabilityType !== 'screened'
                            );
                            
                            if (applicableModes.length === 0) continue;
                            
                            // Helper to build combined description: SSC description + FM description
                            // Do NOT include SSC name or label - only use actual descriptions
                            const buildFMDescription = (sscDesc, fmDesc) => {
                                let sscPart = (sscDesc || '').trim();
                                // Remove trailing period from SSC description
                                if (sscPart.endsWith('.')) sscPart = sscPart.slice(0, -1);
                                const fmPart = (fmDesc || '').trim();
                                if (sscPart && fmPart) return beJoinDesc(sscPart, fmPart);
                                return sscPart || fmPart || '';
                            };
                            
                            // If SSC has multiple applicable failure modes, create separate entries for each
                            // The SSC itself becomes OR of its failure modes
                            if (applicableModes.length >= 1) {   // every failure mode is its own basic event, SSC<sep>FM, even when it is the only one
                                // Create unique keys using SSC name and failure mode name
                                const fmKeys = applicableModes.map((fm, idx) => {
                                    // Use failure mode name, sanitized to be a valid key
                                    const modeName = (fm.mode || `FM${idx + 1}`).replace(/\s+/g, '_');
                                    return beFMKey(ssc.name, modeName);
                                });
                                
                                // Add entry for SSC that indicates it has children
                                data[ssc.name] = {
                                    probability: null, // Will be computed from OR of children
                                    description: ssc.description || '',
                                    hasMultipleModes: true,
                                    failureModeNames: fmKeys,
                                    singleMode: fmKeys.length === 1 ? fmKeys[0] : undefined
                                };
                                
                                // Add individual failure mode entries
                                applicableModes.forEach((fm, idx) => {
                                    const fmKey = fmKeys[idx];
                                    const probResult = getFailureModeProbability(fm);
                                    // Only use ssc.description (not label/name) and fm.data.description (not mode name)
                                    const combinedDesc = buildFMDescription(ssc.description, fm.data?.description);
                                    
                                    data[fmKey] = {
                                        probability: probResult.prob,
                                        description: combinedDesc,
                                        parentSSC: ssc.name,
                                        probabilityType: fm.probabilityType,
                                        qualitativeLevel: fm.qualitativeLevel,
                                        failureModel: fm.failureModel || '0',
                                        distType: fm.data?.distribution_type || 'CNI',
                                        distShape: fm.data?.distribution_shape_parameter,
                                        distScale: fm.data?.distribution_scale_parameter,
                                        distMean: fm.data?.mean,
                                        fmLambda: fm.lambda,
                                        fmMissionTime: fm.missionTime,
                                        fmInspInterval: fm.inspInterval,
                                        fmDemandProb: fm.demandProb,
                                        fmDemandN: fm.demandN,
                                        fmTauRepair: fm.tauRepair,
                                        fmUnits: fm.data?.units,
                                        fmPipeLength: fm.pipeLength,
                                        fmTimeToOperate: fm.timeToOperate,
                                        failedOverride: !!fm.failedOverride
                                    };
                                });
                            } else {
                                // Single failure mode - treat SSC as single basic event
                                const fm = applicableModes[0];
                                const probResult = getFailureModeProbability(fm);
                                // Use same combined format: SSC description + FM description
                                const combinedDesc = buildFMDescription(ssc.description, fm.data?.description);
                                
                                data[ssc.name] = {
                                    probability: probResult.prob,
                                    description: combinedDesc,
                                    linkedResolved: probResult.linkedResolved,
                                    probabilityType: fm.probabilityType,
                                    qualitativeLevel: fm.qualitativeLevel,
                                    failureModel: fm.failureModel || '0',
                                    distType: fm.data?.distribution_type || 'CNI',
                                    distShape: fm.data?.distribution_shape_parameter,
                                    distScale: fm.data?.distribution_scale_parameter,
                                    distMean: fm.data?.mean,
                                    fmLambda: fm.lambda,
                                    fmMissionTime: fm.missionTime,
                                    fmInspInterval: fm.inspInterval,
                                    fmDemandProb: fm.demandProb,
                                    fmDemandN: fm.demandN,
                                    fmTauRepair: fm.tauRepair,
                                    fmUnits: fm.data?.units,
                                    fmPipeLength: fm.pipeLength,
                                    fmTimeToOperate: fm.timeToOperate,
                                    failedOverride: !!fm.failedOverride
                                };
                            }
                        }
                    }
                    
                    // Inject house events from IS TRUE / IS FALSE lines into basicEventData
                    let scanIdx = 0;
                    while (scanIdx < systemLogic.length) {
                        const tok = systemLogic[scanIdx];
                        
                        // Standalone: <element> IS TRUE / <element> IS FALSE
                        if (tok.value === 'IS TRUE' || tok.value === 'IS FALSE') {
                            // The element is the token immediately before on this line
                            let elemIdx = scanIdx - 1;
                            while (elemIdx >= 0 && systemLogic[elemIdx].type === 'eol') elemIdx--;
                            if (elemIdx >= 0) {
                                const elemName = systemLogic[elemIdx].value;
                                const prob = tok.value === 'IS TRUE' ? 1.0 : 0.0;
                                data[elemName] = {
                                    probability: prob,
                                    description: `House event: ${tok.value}`,
                                    isHouseEvent: true,
                                    houseState: tok.value === 'IS TRUE' ? 'TRUE' : 'FALSE'
                                };
                            }
                        }
                        
                        scanIdx++;
                    }
                    
                    return (typeof sysAddFireAliases === 'function' ? sysAddFireAliases : (d) => d)(typeof sysAddEarthquakeEvent === 'function' ? sysAddEarthquakeEvent(data, sscsInSystem, settings) : data, sscsInSystem);   /* 0.12.1: KUREAS-SYS only */   /* 1.8.92: fire */   // 1.8.90: P_EARTHQUAKE
}
function expandMultiModeSscsIn(tree, basicEventData, sscsInSystem) {
                            const done = new Set();   // 1.9.28: a shared (DAG) node is expanded once
                            const expandMultiModeSscs = (node) => {
                                if (node.type !== 'BASIC' && node.children && done.has(node)) return node;
                                if (node.type === 'BASIC') {
                                    if (beIsFMKey(node.label)) {
                                        const fmData = basicEventData[node.label];
                                        if (fmData) node.probability = fmData.probability;
                                        return node;
                                    }
                                    const eventData = basicEventData[node.label];
                                    if (eventData && eventData.hasMultipleModes && eventData.failureModeNames) {
                                        // Replace this basic event with an OR gate of failure modes
                                        const ssc = sscsInSystem.find(s => s.name === node.label);
                                        return {
                                            id: node.id || `or_${node.label}`,
                                            type: 'OR',
                                            label: `${node.label} fails`,
                                            description: ssc?.description || '',
                                            children: eventData.failureModeNames.map((fmName, idx) => ({
                                                id: `${node.label}_fm${idx}`,
                                                type: 'BASIC',
                                                label: fmName,
                                                description: basicEventData[fmName]?.description || '',
                                                probability: basicEventData[fmName]?.probability || 0
                                            }))
                                        };
                                    }
                                    // Add probability for single-mode SSCs
                                    if (eventData) {
                                        node.probability = eventData.probability;
                                    }
                                    return node;
                                }
                                if (node.children) {
                                    done.add(node);
                                    node.children = node.children.map(expandMultiModeSscs);
                                }
                                return node;
                            };
    return sysFireAndTree(expandMultiModeSscs(tree), basicEventData);   // 1.9.16
}

// ── Analysis inputs, as KUREAS-SYS assembles them (SUBSYS, effective SSCs, FAILED) ──
function analysisInputs(project, systemId) {
    systems = project.systems || []; activeSystemId = systemId;
    sysProjectElements = project.projectElements || [];   // 1.8.46: events that belong to no system
    const sys = systems.find(s => s.id === systemId);
    if (!sys) throw new Error('No system ' + systemId);
    const logic = sysExpandSubsystemTokens(sys.systemLogic || [], systems, normalizeBracketTokens, [systemId], []);
    const eff = sysEffectiveSscs(sys, systems, sys.sscsInSystem || [], sys.systemLogic || []);
    const failedNames = sysFailedNames(logic);
    const settings = project.projectSettings || {};
    const sscs = typeof sysApplyAnalysis === 'function' ? sysApplyAnalysis(sysApplyFailed(eff.sscs, failedNames), sysSeismicG(logic, settings), settings) : sysApplyFailed(eff.sscs, failedNames);   // 1.8.88; HOWITWORKS 0.12.1: the seismic, fire and 3D-length modes are KUREAS-SYS functions (a module without them, KUREAS-SEQ, uses the failure modes as they are)
    const ccfModel = sysCcfModelOf(sys.systemLogic || []);   // 0.12.2: the system's own script (not an injected subsystem's)
    return { sys, sscs: sysApplyCcfModel(sscs, ccfModel, settings), failedNames, logic, ccfModel };
}

// ── SYS failure tree → KUREAS-QUANT model ──
// AND/OR → AND/OR; "k/n" → KOFN; BASIC → event; BASIC_NOT and NOT → complemented literal (a gate
// when the label is an SSC with several failure modes); a gate without children → no inputs (FALSE).
// House events (IS TRUE / IS FALSE) → TRUE / FALSE flags. Event names are SYS's internal keys.
function toEngineModel(tree, bed, sscs, settings) {
    const gates = {}, events = {}; let n = 0; const warnings = [];
    const sscOf = new Map((sscs || []).map(s => [s.name, s]));
    const sscGate = (label) => { const id = 'SSC:' + label; if (!gates[id]) gates[id] = { type: 'OR', inputs: bed[label].failureModeNames.slice(), name: label + ' fails' }; return id; };
    const literal = (label) => (bed[label] && bed[label].hasMultipleModes && bed[label].probability === null && bed[label].failureModeNames) ? sscGate(label) : label;
    const seenNode = new Map();   // 1.9.28: a shared (DAG) node is one gate
    const visit = (node, isTop) => {
        const t = node.type;
        if (t === 'BASIC') return literal(node.label);
        if (!isTop && seenNode.has(node)) return seenNode.get(node);
        if (t === 'BASIC_NOT' || t === 'NOT') { const l = String(node.label); return '/' + literal(l.startsWith('NOT-') ? l.slice(4) : l); }   // SYS labels the complemented literal NOT-<event>
        const id = isTop ? 'TOP' : 'G' + (++n);
        if (!isTop && t !== 'BASIC_NOT' && t !== 'NOT') seenNode.set(node, id);
        const kids = (node.children || []).map(c => visit(c, false));
        let g;
        if (t === 'AND' || t === 'OR') g = { type: t, inputs: kids };
        else if (t && t.includes('/')) { const m = t.match(/(\d+)\/(\d+)/); g = m ? { type: 'KOFN', k: parseInt(m[1], 10), inputs: kids } : { type: 'OR', inputs: [] }; if (!m) warnings.push('Unknown gate type ' + t); }
        else { g = { type: 'OR', inputs: [] }; warnings.push('Unknown node type ' + t + ' (' + node.label + ')'); }
        g.name = node.label || id; gates[id] = g; return id;
    };
    visit(tree, true);
    // 1.8.90: with "Include probability of earthquake", each seismic failure (SEIS) is ANDed with the one earthquake event P_EARTHQUAKE.
    // The basic-event data carries P_EARTHQUAKE and the marks (withEarthquake) from sysAddEarthquakeEvent, so this also works in the solver worker.
    if (typeof sysAddEarthquakeEvent === 'function') sysAddEarthquakeEvent(bed, sscs, settings);
    if (bed.P_EARTHQUAKE) {
        const eqKeys = new Set(Object.keys(bed).filter(k => k !== 'P_EARTHQUAKE' && bed[k] && bed[k].withEarthquake));
        const wrap = (key) => { const id = 'EQ:' + key; if (!gates[id]) gates[id] = { type: 'AND', inputs: [key, 'P_EARTHQUAKE'], name: key + ' in the earthquake' }; return id; };
        for (const g of Object.values(gates)) if (Array.isArray(g.inputs)) g.inputs = g.inputs.map(x => {
            if (typeof x !== 'string') return x;
            if (eqKeys.has(x)) return wrap(x);
            if (x.startsWith('/') && eqKeys.has(x.slice(1))) warnings.push('NOT ' + x.slice(1) + ': the complemented seismic event is not ANDed with P_EARTHQUAKE');
            return x;
        });
    }
    // 1.9.16: fire damage: an SSC's FIRE event is ANDed with the fire events that reach it (unless the tree has done it)
    { const fk = new Set(Object.keys(bed).filter(k => bed[k] && Array.isArray(bed[k].withFire) && bed[k].withFire.length));
      if (fk.size) {
        const wrapF = (key) => { const id = 'FIRE:' + key; if (gates[id]) return id; const srcs = bed[key].withFire.filter(k => bed[k]);
            if (!srcs.length) { warnings.push(key + ': no fire that reaches it is in the model, so it cannot occur'); gates[id] = { type: 'OR', inputs: [], name: key + ' in the fire' }; return id; }
            let fires = srcs[0]; if (srcs.length > 1) { fires = 'FIRES:' + key; gates[fires] = { type: 'OR', inputs: srcs.slice(), name: key + ' fires' }; }
            gates[id] = { type: 'AND', inputs: [key, fires], name: key + ' in the fire' }; return id; };
        for (const g of Object.values(gates).slice()) if (Array.isArray(g.inputs) && !(g.type === 'AND' && fk.has(g.inputs[0]) && g.name === g.inputs[0] + ' in the fire'))
            g.inputs = g.inputs.map(x => typeof x === 'string' && fk.has(x) ? wrapF(x) : x);
      } }
    for (const [key, d] of Object.entries(bed)) {
        if (!d || d.probability === null || d.probability === undefined) continue;
        if (d.isHouseEvent) { events[key] = { model: d.houseState === 'TRUE' ? 'true' : 'false', tags: { house: true } }; continue; }
        const ssc = sscOf.get(d.parentSSC || (beIsFMKey(key) ? key.slice(0, key.indexOf(BE_FM_SEP)) : key));
        // FM5 logic flag: TRUE / FALSE / IGNORE in the logic (not an event at probability 1 or 0), as KUREAS-FTL reads it
        const want = beIsFMKey(key) ? key.slice(key.indexOf(BE_FM_SEP) + BE_FM_SEP.length) : '';
        const fm = ssc && (ssc.failureModes || []).find((f, i) => (f.mode || 'FM' + (i + 1)).replace(/\s+/g, '_') === want);
        if (String(d.failureModel || (fm && fm.failureModel) || '0') === '5') {   // the event data or, when it does not say, the failure mode itself
            const flag = String((fm && fm.logicFlag) || (d.probability > 0 ? 'T' : 'F')).toUpperCase();
            events[key] = { model: flag === 'T' ? 'true' : flag === 'I' ? 'ignore' : 'false', tags: { logicFlag: flag } };
            continue;
        }
        const mode = beIsFMKey(key) ? key.slice(key.indexOf(BE_FM_SEP) + BE_FM_SEP.length) : '';
        events[key] = { model: 'prob', params: { p: d.probability }, tags: { component: d.parentSSC || key, failureMode: mode || undefined, componentType: ssc ? ssc.label : undefined, ccfScope: ssc ? (ssc._ccfScope || '') : '' }, description: d.description };
        { const fc = ccfSettingFrom(fm && fm.ccf), sc = ccfSettingFrom(ssc && ssc.ccf);   // 0.6.0: per-SSC / per-failure-mode CCF
          if (fc || sc) events[key].ccf = Object.assign({}, fc || { use: 'inherit' }, sc ? { ssc: sc } : {}); }
        if (d.noCcf) events[key].ccf = { use: 'none' };   // 1.8.92: a fire or leak event (fire damage takes the fire's own event) never joins a CCF group
    }
    return { model: { gates, events }, target: 'TOP', warnings };
}
// Project settings → KUREAS-QUANT options (truncation, CCF model and factors).
// 0.6.0: a CCF setting of an SSC or failure mode (ssc.ccf / fm.ccf) for KUREAS-QUANT: 'inherit' (the next level) gives
// nothing, 'none' excludes, 'custom' has its own model (beta, or alpha with factors under the project's key names).
function ccfAlphaFrom(c) {
    const alpha = {};
    for (const m of [2, 3, 4]) { alpha[m] = []; for (let k = 1; k <= m; k++) { const key = 'ccfAlpha' + m + '_' + k; const v = parseFloat(c && c[key] !== undefined && c[key] !== '' ? c[key] : CCF_ALPHA_DEFAULTS[key]); alpha[m].push(isNaN(v) || v < 0 ? 0 : v); } }
    return alpha;
}
function ccfSettingFrom(c) {
    const use = c && c.use;
    if (use === 'none') return { use: 'none' };
    if (use !== 'custom') return null;
    const b = parseFloat(c.beta);
    return c.model === 'alpha' ? { use: 'custom', model: 'alpha', alpha: ccfAlphaFrom(c) } : { use: 'custom', model: 'beta', beta: isNaN(b) ? 0.02 : b };
}
function hasCcfCustom(sscs) {
    return (sscs || []).some(s => (s && s.ccf && s.ccf.use === 'custom') || ((s && s.failureModes) || []).some(f => f && f.ccf && f.ccf.use === 'custom'));
}
function engineOptions(settings, sscs) {
    const s = settings || {}; const o = {};
    const tr = parseFloat(s.cutSetTruncation); if (s.cutSetTruncation && s.cutSetTruncation !== 'none' && tr > 0) o.truncation = tr;
    if (s.ccfModel === 'beta' || s.ccfModel === 'alpha') {
        const b = parseFloat(s.ccfBetaFactor);
        const alpha = {}; for (const m of [2, 3, 4]) { alpha[m] = []; for (let k = 1; k <= m; k++) { const key = 'ccfAlpha' + m + '_' + k; const v = parseFloat(s[key] !== undefined && s[key] !== '' ? s[key] : CCF_ALPHA_DEFAULTS[key]); alpha[m].push(isNaN(v) || v < 0 ? 0 : v); } }
        o.ccf = { model: s.ccfModel, beta: s.ccfBetaFactor !== '' && s.ccfBetaFactor !== undefined && !isNaN(b) ? b : 0.02, alpha, separator: '_' };
    } else if (hasCcfCustom(sscs)) o.ccf = { model: 'none', separator: '_' };   // 0.6.0: custom settings only (named as SYS names CCF)
    return o;
}
function compileSystem(project, systemId) {
    const settings = project.projectSettings || {};
    const inp = analysisInputs(project, systemId);
    const bed = buildBasicEventData(inp.sscs, settings, inp.sys.systemLogic || []);
    let tree;
    sysDagBuild = new Map();   // 1.9.28: the subsystems are shared modules: build a DAG, from the one expansion analysisInputs made
    try { tree = parseSystemWorksExpressionCore(inp.logic, inp.sys.name); } finally { sysDagBuild = null; }
    tree = expandMultiModeSscsIn(sysResolveOneMode(tree, bed), bed, inp.sscs);
    const m = toEngineModel(tree, bed, inp.sscs, settings);
    return { system: inp.sys, tree, bed, sscs: inp.sscs, failedNames: inp.failedNames, model: m.model, target: m.target, options: sysCcfNaming(engineOptions(settings, inp.sscs)), warnings: m.warnings };
}
// displayName (0.5.0): an event's name as KUREAS-SYS writes it in its exports (KNOW_FTL, toFTLName): full names
// (SSC + separator + mode, CCF names likewise) or, with compact, the Event Naming Nomenclature names
// (ennCompactName); spaces as underscores. Used by KUREAS-SEQ.
// SYS's CCF naming hook (from sysEngineCutSets, verbatim): CCF events get SYS's internal keys (beCCFKey), so
// beOutName / ennCompactName name them as KUREAS-SYS does (0.5.0).
const sysCcfNaming = (opts) => {
    if (opts && opts.ccf) opts.ccf.makeName = (p) => {
        const head = p.dup ? p.head + BE_TAG_SEP + '#' + p.dup : p.head;
        if (p.model === 'beta') return beCCFKey(head, p.fm);
        const tag = p.sfx.every(x => x.length === 1) ? p.sfx.join('') : p.sfx.join(BE_TAG_SEP);
        return beCCFKey(head + BE_TAG_SEP + (p.useTag ? tag : p.k + 'OF' + p.m + BE_TAG_SEP + p.tail), p.fm);
    };
    return opts;
};
const displayName = (key, settings, compact, members) => (compact ? ennCompactName(key, settings || {}, members) : beOutName(key, settings || {})).replace(/\s+/g, '_');
// 0.7.0: the SAPHIRE event-data helpers are KUREAS-SAPHIRE's (the rules are defined once); kept here for callers of 0.6.0.
const SAPHIRE = () => { const g = typeof globalThis !== 'undefined' ? globalThis : {}; if (g.KUREAS_SAPHIRE) return g.KUREAS_SAPHIRE; if (typeof require === 'function') return require('./kureas-saphire.js'); throw new Error('KUREAS-HOWITWORKS: KUREAS-SAPHIRE is not loaded'); };
// ── HtFW (0.8.0): KUREAS-SEQ's event-tree language, verbatim, in its own scope ──
const HTFW = (function () {
const NODE_TYPES = {
            INITIATING_EVENT: 'initiatingEvent',
            FUNCTION: 'function',
            TRANSITION: 'transition',
            END_STATE: 'endState',
            TRANSFER: 'transfer'
        };

function seqGraftTransfers(pol, resolve, outcomeFor) {
            if (!pol || !pol.nodes || !pol.nodes.some(n => n.type === NODE_TYPES.TRANSFER)) return { pol, metadata: {} };
            const nodes = pol.nodes.slice(), conns = (pol.connections || []).slice(), metadata = {};
            let k = 0;
            pol.nodes.filter(n => n.type === NODE_TYPES.TRANSFER).forEach(T => {
                const t = resolve(T.transferTarget || T.label);
                if (!t || !t.pol || !t.pol.nodes) return;
                const tie = t.pol.nodes.find(n => n.type === NODE_TYPES.INITIATING_EVENT);
                if (!tie) return;
                k++; const pre = 'TR' + k + '_';
                t.pol.nodes.forEach(n => { if (n.id === tie.id) return;
                    const c = Object.assign({}, n, { id: pre + n.id });
                    // an end state the target has not classified takes the outcome saved for that end state elsewhere
                    if (n.type === NODE_TYPES.END_STATE && (!n.outcome || n.outcome === 'unanalyzed') && outcomeFor) { const o = outcomeFor(n.label); if (o) c.outcome = o; }
                    nodes.push(c); });
                (t.pol.connections || []).forEach(c => { if (c.from !== tie.id) conns.push(Object.assign({}, c, { from: pre + c.from, to: pre + c.to })); });
                const firsts = (t.pol.connections || []).filter(c => c.from === tie.id);
                conns.filter(c => c.to === T.id).forEach(e => firsts.forEach(f => conns.push(Object.assign({}, e, { to: pre + f.to }))));
                for (let i = conns.length - 1; i >= 0; i--) if (conns[i].to === T.id || conns[i].from === T.id) conns.splice(i, 1);
                const at = nodes.findIndex(n => n.id === T.id); if (at >= 0) nodes.splice(at, 1);
                Object.entries(t.nodeMetadata || {}).forEach(([key, v]) => { metadata[pre + key] = v; if (/^ES_/.test(key) && metadata[key] === undefined) metadata[key] = v; });   // by the grafted node's id, and by end-state name
            });
            return { pol: Object.assign({}, pol, { nodes, connections: conns }), metadata };
        }

function htfwBlockCommentMask(lines) {
            let inBlock = false;
            return lines.map(raw => {
                const n = (String(raw).match(/'''/g) || []).length;
                const isComment = inBlock || n > 0;
                if (n % 2 === 1) inBlock = !inBlock;
                return isComment;
            });
        }

function stripHtfwBlockComments(script) {
            const lines = String(script || '').split('\n');
            const mask = htfwBlockCommentMask(lines);
            return lines.map((l, i) => mask[i] ? '#' : l).join('\n');
        }

const htfwScriptToPol = (ieName, rawScript, projectModules, nodeMetadata, endStateOutcomes, ieDescription) => {
            if (!rawScript || !ieName) return null;
            let graph;
            try {
                graph = parseHTFWScript(ieName, rawScript, projectModules);
            } catch(e) {
                return null;
            }
            if (!graph || graph.nodes.size <= 1) return null;

            const modById = {};
            (projectModules || []).forEach(m => { modById[m.id] = m; });

            const nodes = [];
            const connections = [];

            // Collect the IDs of FAILED-type nodes so we can skip them and their edges.
            // FAILED() is a quantification modifier only — it has no place in the event tree graphic.
            const failedNodeIds = new Set();
            graph.nodes.forEach(node => { if (node.type === 'failed') failedNodeIds.add(node.id); });

            graph.nodes.forEach(node => {
                // Skip FAILED() modifier nodes — they are not event tree elements.
                if (node.type === 'failed') return;

                const meta       = (nodeMetadata || {})[node.id] || {};
                const modForNode = node.fromModule && node.moduleId ? modById[node.moduleId] : null;
                const displayName = seqElementValue(node, modForNode, meta, 'name');   // 1.2.8: path-specific first
                // For the IE node, prefer the IE-level description provided by the caller
                // over any node-metadata description.
                const description = node.type === 'ie'
                    ? (ieDescription || meta.description || '')
                    : seqElementValue(node, modForNode, meta, 'description');
                // Carry KNOW_FTL filename so the cut set generator can resolve the loaded system
                // even when the displayed label differs from the system's projectName.
                const knowFtlFileName = seqElementValue(node, modForNode, meta, 'knowFtlFileName');   // 1.2.8: a path-specific file first
                // Carry the underlying module/raw name (used as another lookup key)
                const moduleRawName = modForNode ? modForNode.name : node.label;

                let type;
                if (node.type === 'ie')       type = NODE_TYPES.INITIATING_EVENT;
                else if (node.type === 'function') type = NODE_TYPES.FUNCTION;
                else if (node.type === 'transfer') type = NODE_TYPES.TRANSFER;
                else                           type = NODE_TYPES.END_STATE;

                nodes.push({
                    id:          node.id,
                    label:       displayName,
                    description: description,
                    type:        type,
                    transferTarget: node.type === 'transfer' ? node.transferTarget : undefined,
                    knowFtlFileName: knowFtlFileName || undefined,
                    moduleRawName:   moduleRawName || undefined,
                    distribution:    node.distribution || undefined,
                    // carry outcome so HowFacilityFailsModal can colour end states
                    // For module end-states the outcome lives on the module object; fall back to
                    // endStateOutcomes (inline HtFW nodes) and then to 'unanalyzed'.
                    outcome:     type === NODE_TYPES.END_STATE
                        ? ((endStateOutcomes || {})[node.id]
                            || (modForNode?.type === 'endstate' ? modForNode.outcome : undefined)
                            || 'unanalyzed')
                        : undefined
                });
            });

            graph.edges.forEach(e => {
                // Skip any edge that touches a FAILED() modifier node.
                if (failedNodeIds.has(e.from) || failedNodeIds.has(e.to)) return;
                connections.push({ from: e.from, to: e.to, label: e.label || '' });
            });

            return { nodes, connections, id: 'htfw_' + ieName, label: ieName };
        };

function seqEventTreeStructure(pol) {
            if (!pol || !pol.nodes) return null;
            const byId = {};
            pol.nodes.forEach(n => { byId[n.id] = n; });
            const out = {};
            (pol.connections || []).forEach(c => { (out[c.from] = out[c.from] || []).push(c); });
            const ie = pol.nodes.find(n => n.type === NODE_TYPES.INITIATING_EVENT);
            if (!ie) return null;
            const nameOf = (n) => n.moduleRawName || n.label || n.id;
            const teByName = new Map();          // one column per top event name
            const teList = [];
            const seqs = [];
            const walk = (id, path, visited) => {
                if (visited.has(id)) return;
                const n = byId[id]; if (!n) return;
                const v2 = new Set(visited); v2.add(id);
                const kids = out[id] || [];
                if (n.type === NODE_TYPES.END_STATE || n.type === NODE_TYPES.TRANSFER) {
                    seqs.push({ path, endState: nameOf(n), isTransfer: n.type === NODE_TYPES.TRANSFER,
                                transferTarget: n.transferTarget || nameOf(n), label: n.label, description: n.description || '' });
                    return;
                }
                if (kids.length === 0) return;
                if (n.type === NODE_TYPES.FUNCTION) {
                    const nm = nameOf(n);
                    if (!teByName.has(nm)) {
                        const te = { name: nm, label: n.label, description: n.description || '', firstDepth: path.length, distribution: n.distribution || null,   // 1.3.2
                                     keys: { knowFtlFileName: n.knowFtlFileName, moduleRawName: n.moduleRawName, label: n.label } };
                        teByName.set(nm, te); teList.push(te);
                    }
                    kids.forEach(c => walk(c.to, [...path, { te: nm, branch: String(c.label || '').toUpperCase(), keys: { knowFtlFileName: n.knowFtlFileName, moduleRawName: n.moduleRawName, label: n.label } }], v2));   // 1.3.1: the step's system
                } else {
                    kids.forEach(c => walk(c.to, path, v2));
                }
            };
            walk(ie.id, [], new Set());
            // Column order: the latest position at which a top event is questioned (as in HtFF)
            const maxPos = new Map();
            seqs.forEach(sq => {
                const seen = [];
                sq.path.forEach(p => { if (!seen.includes(p.te)) seen.push(p.te); });
                seen.forEach((nm, i) => maxPos.set(nm, Math.max(maxPos.has(nm) ? maxPos.get(nm) : -1, i)));
            });
            const tops = [...teList].sort((a, b) => (maxPos.get(a.name) - maxPos.get(b.name)) || (a.firstDepth - b.firstDepth));
            const col = new Map(tops.map((t, i) => [t.name, i]));
            const isWorks = (b) => b === 'WORKS' || b === 'YES' || b === 'SUCCESS' || b === 'OK' || b === 'PASS' || b === '';
            seqs.forEach(sq => {
                sq.decisions = tops.map(() => 0);   // 0 not questioned, 1 success, -1 failure
                sq.stepKeys = tops.map(() => null);   // 1.3.1: the node keys where each top is questioned on this sequence
                sq.path.forEach(p => { const k = col.get(p.te); if (sq.decisions[k] === 0) { sq.decisions[k] = isWorks(p.branch) ? 1 : -1; sq.stepKeys[k] = p.keys || null; } });
            });
            const rank = (d) => d === 1 ? 0 : d === 0 ? 1 : 2;
            seqs.sort((a, b) => { for (let k = 0; k < tops.length; k++) { const r = rank(a.decisions[k]) - rank(b.decisions[k]); if (r) return r; } return 0; });
            return { ie: nameOf(ie), ieLabel: ie.label, ieDescription: ie.description || '', tops, sequences: seqs };
        }

function seqElementValue(n, mod, meta, field) {
            const own = meta ? meta[field] : undefined;
            if (own !== undefined && own !== null && String(own).trim() !== '') return own;
            if (mod) return field === 'name' ? (mod.displayName || mod.name) : (mod[field] || '');
            return field === 'name' ? n.label : '';
        }

const parseHTFWScript = (ieName, rawScript, projectModules) => {
            const nodes = new Map();  // id -> { id, label, type }
            const edges = [];         // { from, to, label }
            const edgeSet = new Set(); // deduplicate
            const failedEventsByEndState = { '__global__': new Set() };
            const pendingDist = {};   // label -> distribution object (for BETA/CNI statements)

            // Build a lookup map from module name → module object
            const modulesByName = {};
            (projectModules || []).forEach(m => { modulesByName[m.name] = m; });

            const addNode = (id, label, type) => {
                if (!nodes.has(id)) {
                    const mod = modulesByName[label];
                    const dist = pendingDist[label] || null;
                    nodes.set(id, {
                        id,
                        label,
                        type: mod ? (mod.type === 'endstate' ? 'endstate' : 'function') : type,
                        fromModule: !!mod,
                        moduleId: mod ? mod.id : undefined,
                        ...(dist ? { distribution: dist } : {})
                    });
                } else if (pendingDist[label]) {
                    // Apply distribution retroactively if node was created before the dist statement
                    const existing = nodes.get(id);
                    if (!existing.distribution) existing.distribution = pendingDist[label];
                }
            };
            const addEdge = (from, to, label) => {
                const key = `${from}|${to}|${label}`;
                if (!edgeSet.has(key)) { edgeSet.add(key); edges.push({ from, to, label }); }
            };

            const safeId = (s) => s.replace(/[^a-zA-Z0-9_]/g, '_');
            const ieId = safeId(ieName || 'IE');
            addNode(ieId, ieName || 'IE', 'ie');

            // Strip FACILITY WORKS(...) = header line
            const bodyLines = stripHtfwBlockComments(rawScript)
                .split('\n')
                .map(l => l.trim())
                .filter(l => l && !l.startsWith('#') && !l.toUpperCase().startsWith('FACILITY WORKS')
                    // SEISMIC(...) declares an IE-specific failure mode; it adds no node or arc. (NewFM(...), its retired
                    // form, is skipped too, so an unconverted line never becomes part of the tree.)
                    && !/^(SEISMIC|NewFM)\s*\(/i.test(l)
                    // 0.13.0: the hazard lines of KUREAS-SEQ (SEISMIC NONE / GROUP, FIRE AT / IN, LEAK) add no node or arc either
                    && !/^(SEISMIC\s+(NONE|GROUP)\b|FIRE\s+(AT|IN)\s|LEAK\s)/i.test(l));

            // Track which condition nodes have been connected from the IE already
            // so we can chain YES arcs in order.
            // Helper: parse a FAILED(...) argument list into trimmed event names
            const parseFailedArgs = (argsStr) =>
                argsStr.split(',').map(s => s.trim()).filter(Boolean);

            // For each statement:
            bodyLines.forEach(line => {
                // Remove trailing semicolon
                const stmt = line.replace(/;$/, '').trim();

                // ── Standalone FAILED(X, Y, ...) ──────────────────────────────
                // All events are collected into ONE grouped node connected from the IE.
                const standaloneFailMatch = stmt.match(/^FAILED\s*\((.+)\)$/i);
                if (standaloneFailMatch) {
                    const evNames = parseFailedArgs(standaloneFailMatch[1]);
                    evNames.forEach(evName => failedEventsByEndState['__global__'].add(evName));
                    // Upsert a single grouped node; append any new names to its label.
                    const gId = 'FAIL___global__';
                    if (nodes.has(gId)) {
                        const existing = nodes.get(gId);
                        const existingNames = existing.label.split(', ');
                        evNames.forEach(n => { if (!existingNames.includes(n)) existingNames.push(n); });
                        existing.label = existingNames.join(', ');
                    } else {
                        nodes.set(gId, { id: gId, label: evNames.join(', '), type: 'failed' });
                        addEdge(ieId, gId, 'FAILED');
                    }
                    return;
                }

                // ── IF(...) THEN FAILED(X,Y) AND ENDSTATE(...) ────────────────
                // All events for this end-state are collected into ONE grouped node.
                const ifFailEndMatch = stmt.match(/^IF\s*\((.+?)\)\s*THEN\s*FAILED\s*\((.+?)\)\s*AND\s*ENDSTATE\s*\((.+?)\)$/i);
                if (ifFailEndMatch) {
                    const condList     = ifFailEndMatch[1].trim();
                    const failArgs     = ifFailEndMatch[2].trim();
                    const endStateName = ifFailEndMatch[3].trim();
                    const esId = 'ES_' + safeId(endStateName);
                    addNode(esId, endStateName, 'endstate');

                    const evNames = parseFailedArgs(failArgs);
                    if (!failedEventsByEndState[esId]) failedEventsByEndState[esId] = new Set();
                    evNames.forEach(evName => failedEventsByEndState[esId].add(evName));
                    // Upsert a single grouped node per end-state; append new names if needed.
                    const gId = 'FAIL_' + esId;
                    if (nodes.has(gId)) {
                        const existing = nodes.get(gId);
                        const existingNames = existing.label.split(', ');
                        evNames.forEach(n => { if (!existingNames.includes(n)) existingNames.push(n); });
                        existing.label = existingNames.join(', ');
                    } else {
                        nodes.set(gId, { id: gId, label: evNames.join(', '), type: 'failed' });
                        addEdge(gId, esId, 'FAILED');
                    }

                    // Build condition chain with path-aware IDs (same logic as standard IF/THEN)
                    const terms2 = condList.split(/\bAND\b/i).map(t => t.trim());
                    const orderedConds2 = terms2.map(term => {
                        const nm = term.match(/^NOT\s+(.+)$/i);
                        return nm ? { name: nm[1].trim(), polarity: 'FAILS' } : { name: term, polarity: 'WORKS' };
                    });
                    if (orderedConds2.length > 0) {
                        let pathKey2 = ieId;
                        let prevId2  = ieId;
                        orderedConds2.forEach(({ name, polarity }, idx) => {
                            const isFirst = idx === 0;
                            const isLast  = idx === orderedConds2.length - 1;
                            const cId = pathKey2 + '__' + safeId(name);
                            addNode(cId, name, 'function');
                            if (isFirst) {
                                addEdge(ieId, cId, 'WORKS');
                            } else {
                                addEdge(prevId2, cId, orderedConds2[idx - 1].polarity);
                            }
                            if (isLast) {
                                addEdge(cId, esId, polarity);
                            }
                            pathKey2 = pathKey2 + '__' + safeId(name) + '_' + polarity;
                            prevId2  = cId;
                        });
                    }
                    return;
                }

                // ── IF(...) THEN TRANSFER(ie_name) ────────────────────────────
                const ifTransferMatch = stmt.match(/^IF\s*\((.+?)\)\s*THEN\s*TRANSFER\s*\((.+?)\)$/i);
                if (ifTransferMatch) {
                    const condList3     = ifTransferMatch[1].trim();
                    const transferName  = ifTransferMatch[2].trim();
                    const trId = 'TR_' + safeId(transferName);
                    if (!nodes.has(trId)) {
                        nodes.set(trId, { id: trId, label: transferName, type: 'transfer', transferTarget: transferName });
                    }

                    const terms3 = condList3.split(/\bAND\b/i).map(t => t.trim());
                    const orderedConds3 = terms3.map(term => {
                        const nm = term.match(/^NOT\s+(.+)$/i);
                        return nm ? { name: nm[1].trim(), polarity: 'FAILS' } : { name: term, polarity: 'WORKS' };
                    });
                    if (orderedConds3.length > 0) {
                        let pathKey3 = ieId;
                        let prevId3  = ieId;
                        orderedConds3.forEach(({ name, polarity }, idx) => {
                            const isFirst = idx === 0;
                            const isLast  = idx === orderedConds3.length - 1;
                            const cId = pathKey3 + '__' + safeId(name);
                            addNode(cId, name, 'function');
                            if (isFirst) {
                                addEdge(ieId, cId, 'WORKS');
                            } else {
                                addEdge(prevId3, cId, orderedConds3[idx - 1].polarity);
                            }
                            if (isLast) {
                                addEdge(cId, trId, polarity);
                            }
                            pathKey3 = pathKey3 + '__' + safeId(name) + '_' + polarity;
                            prevId3  = cId;
                        });
                    }
                    return;
                }

                // ── Distribution assignment: NAME = BETA(a, b) or NAME = CNI(mean) ──
                const distMatch = stmt.match(/^(.+?)\s*=\s*(BETA|CNI)\s*\((.+)\)$/i);
                if (distMatch) {
                    const sysName  = distMatch[1].trim();
                    const distType = distMatch[2].toUpperCase();
                    const args     = distMatch[3].split(',').map(s => s.trim());
                    let distShape, distScale, distMean;
                    if (distType === 'BETA') {
                        distShape = parseFloat(args[0]);
                        distScale = parseFloat(args[1]);
                        // Mean of Beta(alpha, beta) = alpha / (alpha + beta)
                        distMean  = distShape / (distShape + distScale);
                    } else { // CNI
                        distMean  = parseFloat(args[0]);
                        distShape = 0.5;
                        distScale = 0.5 * (1 - distMean) / distMean;
                    }
                    const distStr = distType === 'BETA'
                        ? `BETA(${args[0]}, ${args[1]})`
                        : `CNI(${args[0]})`;
                    // Store distribution on all nodes with this label (already created)
                    nodes.forEach(n => {
                        if (n.label === sysName) {
                            n.distribution = { type: distType, shape: distShape, scale: distScale, mean: distMean, str: distStr };
                        }
                    });
                    // Store for nodes not yet created
                    pendingDist[sysName] = { type: distType, shape: distShape, scale: distScale, mean: distMean, str: distStr };
                    return;
                }

                // ── Standard IF(...) THEN ENDSTATE(...) ───────────────────────
                const ifMatch = stmt.match(/^IF\s*\((.+?)\)\s*THEN\s*ENDSTATE\s*\((.+?)\)$/i);
                if (!ifMatch) return;

                const condList = ifMatch[1].trim();
                const endStateName = ifMatch[2].trim();
                const esId = 'ES_' + safeId(endStateName);
                addNode(esId, endStateName, 'endstate');

                // Parse condition list: split by AND (case-insensitive).
                // Preserve original order so the chain is walked left-to-right.
                const terms = condList.split(/\bAND\b/i).map(t => t.trim());

                // Build an ordered list of { name, polarity: 'WORKS'|'FAILS' }
                const orderedConds = terms.map(term => {
                    const notMatch = term.match(/^NOT\s+(.+)$/i);
                    return notMatch
                        ? { name: notMatch[1].trim(), polarity: 'FAILS' }
                        : { name: term, polarity: 'WORKS' };
                });

                if (orderedConds.length === 0) return;

                // Walk the chain building path-unique IDs.
                //
                // Node ID = ancestorPathKey + '__' + safeId(name)
                // where ancestorPathKey encodes ALL ancestors AND their polarities.
                // This guarantees that "B asked after A=WORKS" and "B asked after A=FAILS"
                // become distinct diagram nodes, giving true event-tree branching.
                //
                // Edge from parent to current node carries the PARENT'S polarity
                // (i.e., "parent resolved WORKS/FAILS, so now we ask current").
                // Exception: the first node's incoming edge from IE is always WORKS
                // (the IE fires, and we start asking questions).
                // The last node's outgoing edge to the end-state carries ITS OWN polarity.

                // pathKey accumulates the full ancestry path (name + polarity at each step)
                let pathKey = ieId;
                let prevId  = ieId;

                orderedConds.forEach(({ name, polarity }, idx) => {
                    const isFirst = idx === 0;
                    const isLast  = idx === orderedConds.length - 1;

                    // Include name AND polarity in pathKey so WORKS-branch and FAILS-branch
                    // produce distinct pathKeys for any subsequent children.
                    const cId = pathKey + '__' + safeId(name);
                    addNode(cId, name, 'function');

                    // Arc from parent to this node:
                    if (isFirst) {
                        // IE fires → always ask first question (WORKS arc from IE)
                        addEdge(ieId, cId, 'WORKS');
                    } else {
                        // Parent resolved with its polarity → now ask this question
                        const parentPolarity = orderedConds[idx - 1].polarity;
                        addEdge(prevId, cId, parentPolarity);
                    }

                    if (isLast) {
                        // This node resolves with its own polarity → end state
                        addEdge(cId, esId, polarity);
                    }

                    // Advance path: include polarity so WORKS/FAILS branches diverge
                    pathKey = pathKey + '__' + safeId(name) + '_' + polarity;
                    prevId  = cId;
                });
            });

            // Apply any pending distributions to nodes that were created before the dist statement
            nodes.forEach(n => {
                if (!n.distribution && pendingDist[n.label]) {
                    n.distribution = pendingDist[n.label];
                }
            });

            return { nodes, edges, failedEventsByEndState };
        };


return { NODE_TYPES, parseHTFWScript, htfwScriptToPol, seqEventTreeStructure, seqGraftTransfers, seqElementValue, stripHtfwBlockComments, htfwBlockCommentMask };
})();
// ── Knowledge tags (0.9.0): Specification Section 8, for HtSW and HtFW scripts alike ──
const KNOWLEDGE = (function () {
// KUREAS-HOWITWORKS knowledge tags — the maintained source (0.9.0). Specification KUREAS-HOWITWORKS, Section 8 (Draft 0.5):
// tags 8.1 and syntax 8.2, cross-reference 8.5 (data below, from the specification's tables), open items 8.6.
// One reader for HtSW and HtFW scripts: `# @tag [key|verify] [PERSON-ID] [YYYY-MM-DD] text`, or with braces for a text
// over several comment lines: `# @tag … { text` … `# more text }` (0.9.1; \{ \} for literal braces). From 0.10.0 the braces
// enclose everything that belongs to the tag: its text (comment lines) and the statements it covers (statement lines). A tag line belongs to the
// statement directly below it; a tag after a statement on the same line belongs to that statement. The lines of a
// triple-quote block comment are read as comment lines (1.8.36). From 0.12.0 tags nest: a tag written inside another
// tag's text is its child (id / parent / depth), on one line, over comment lines or in a triple-quote block.
const KNOWLEDGE_TAGS = [
 {
  "tag": "assumption",
  "records": "a modelling assumption for the statement",
  "example": "# @assumption The suction tank is full at the start of the event.",
  "usedIn": "assumptions table; RA-S-1.4 / RA-S-1.1 documentation cross-reference",
  "person": false,
  "date": false,
  "qualifiers": [
   "key",
   "verify"
  ]
 },
 {
  "tag": "basis",
  "records": "the engineering basis for the logic or a success criterion",
  "example": "# @basis 2 of 3 pumps per TH analysis TH-005, case 3.",
  "usedIn": "success criteria and basis tables",
  "person": false,
  "date": false,
  "qualifiers": []
 },
 {
  "tag": "source",
  "records": "a document the statement relies on (project document source ID)",
  "example": "# @source DOC-012",
  "usedIn": "references; provenance",
  "person": false,
  "date": false,
  "qualifiers": []
 },
 {
  "tag": "expert",
  "records": "a person whose knowledge the statement records (People list ID)",
  "example": "# @expert JDOE Pump C is normally in standby.",
  "usedIn": "knowledge sources table; provenance",
  "person": true,
  "date": false,
  "qualifiers": []
 },
 {
  "tag": "interview",
  "records": "a conversation with plant or design staff: person, date, what was learned",
  "example": "# @interview JDOE 2026-09-12 Confirmed MOV-S fails as-is on loss of power.",
  "usedIn": "interviews table (systems analysis documentation)",
  "person": true,
  "date": true,
  "qualifiers": []
 },
 {
  "tag": "walkdown",
  "records": "a plant or design walkdown observation: who, date, what was seen",
  "example": "# @walkdown CSMITH 2026-08-30 Pumps A and B share one room; flooding impact noted.",
  "usedIn": "walkdowns table",
  "person": true,
  "date": true,
  "qualifiers": []
 },
 {
  "tag": "modeler",
  "records": "the analyst who built or changed the statement: who, date, what was done (1.8.59)",
  "example": "# @modeler CSMITH 2026-10-06 Loop B logic rebuilt from the revised P&ID.",
  "usedIn": "modelers table; model development history",
  "person": true,
  "date": true,
  "qualifiers": []
 },
 {
  "tag": "uncertainty",
  "records": "a key source of model uncertainty tied to the statement",
  "example": "# @uncertainty Pump C recovery credit depends on operator timing.",
  "usedIn": "sources of uncertainty table (RA-S-1.4 / RA-S-1.1 requirement)",
  "person": false,
  "date": false,
  "qualifiers": [
   "key"
  ]
 },
 {
  "tag": "conservatism",
  "records": "a deliberate conservative simplification",
  "example": "# @conservatism Room cooling not credited.",
  "usedIn": "conservatisms table; sensitivity candidates",
  "person": false,
  "date": false,
  "qualifiers": []
 },
 {
  "tag": "input",
  "records": "a design input the statement depends on, with where it comes from",
  "example": "# @input Pump rated flow 150 gpm; DOC-031 Table 2.",
  "usedIn": "design inputs table",
  "person": false,
  "date": false,
  "qualifiers": []
 },
 {
  "tag": "boundary",
  "records": "where the modelled system or function starts and stops",
  "example": "# @boundary Ends at the RCS injection nozzle; nozzle itself in the RCS model.",
  "usedIn": "system boundary description",
  "person": false,
  "date": false,
  "qualifiers": []
 },
 {
  "tag": "exclusion",
  "records": "a component, failure mode or dependency deliberately left out, and why",
  "example": "# @exclusion MOV-S spurious closure excluded: power removed, valve locked open.",
  "usedIn": "exclusions/screening table",
  "person": false,
  "date": false,
  "qualifiers": []
 },
 {
  "tag": "note",
  "records": "an explanation shown with the statement",
  "example": "# @note Bypass valve is locked closed in normal operation.",
  "usedIn": "diagrams, detailed reports",
  "person": false,
  "date": false,
  "qualifiers": []
 },
 {
  "tag": "open",
  "records": "an unresolved question or action on the statement; **blocks QA locking** (Section 8.6)",
  "example": "# @open JDOE 2026-09-25 Confirm FB alignment time with operations.",
  "usedIn": "Model QA Report open items; Check Script warning",
  "person": true,
  "date": true,
  "qualifiers": []
 },
 {
  "tag": "resolved",
  "records": "how an open item was closed: who, when, the resolution; replaces the `@open` line and keeps the record",
  "example": "# @resolved JDOE 2026-09-28 Operations confirm 12 min; HtFW unchanged.",
  "usedIn": "Model QA Report resolution history",
  "person": true,
  "date": true,
  "qualifiers": []
 },
 {
  "tag": "review",
  "records": "a review of the statement: reviewer, date, outcome",
  "example": "# @review RJONES 2026-09-20 Accepted.",
  "usedIn": "Model QA Report; review history",
  "person": true,
  "date": true,
  "qualifiers": []
 },
 {
  "tag": "requirement",
  "records": "the standard requirement the statement addresses",
  "example": "# @requirement SY-C1(f)",
  "usedIn": "standard cross-reference tables",
  "person": false,
  "date": false,
  "qualifiers": []
 }
];
const KNOWLEDGE_XREF = [
 {
  "tags": [
   "assumption"
  ],
  "qualifiers": [
   "verify"
  ],
  "label": "@assumption (verify)",
  "nqa1": "Requirement 3, design analyses: assumptions documented, and those that must be verified as the work proceeds identified",
  "asme": "every element's documentation requirements: assumptions"
 },
 {
  "tags": [
   "assumption",
   "uncertainty"
  ],
  "qualifiers": [
   "key"
  ],
  "label": "@assumption key, @uncertainty (key)",
  "nqa1": "—",
  "asme": "every element: sources of model uncertainty and related assumptions (for systems analysis, SY-C3); quantification: key assumptions and key sources of uncertainty"
 },
 {
  "tags": [
   "basis"
  ],
  "qualifiers": [],
  "label": "@basis",
  "nqa1": "Requirement 3: design analysis method and basis",
  "asme": "success criteria documentation (basis, e.g. thermal-hydraulic analyses); SY-C1 items on success criteria"
 },
 {
  "tags": [
   "input"
  ],
  "qualifiers": [],
  "label": "@input",
  "nqa1": "Requirement 3: design inputs identified, documented, with their sources",
  "asme": "plant/design information used; data sources"
 },
 {
  "tags": [
   "source"
  ],
  "qualifiers": [],
  "label": "@source",
  "nqa1": "Requirement 3 (inputs and sources); Requirement 6 (document control); Requirement 17 (records)",
  "asme": "references and data sources in every element"
 },
 {
  "tags": [
   "boundary"
  ],
  "qualifiers": [],
  "label": "@boundary",
  "nqa1": "Requirement 3: definition of the analysis scope",
  "asme": "SY-C1 items on system boundary and scope"
 },
 {
  "tags": [
   "exclusion"
  ],
  "qualifiers": [],
  "label": "@exclusion",
  "nqa1": "Requirement 3: justification of analysis limits",
  "asme": "basis for excluding components, failure modes, dependencies or initiators (screening)"
 },
 {
  "tags": [
   "interview",
   "walkdown"
  ],
  "qualifiers": [],
  "label": "@interview, @walkdown",
  "nqa1": "Requirement 17: records of the information obtained",
  "asme": "confirmation that the model reflects the design and operation (systems analysis, HRA, initiating events, flooding) through walkdowns and interviews with plant or design staff"
 },
 {
  "tags": [
   "modeler"
  ],
  "qualifiers": [],
  "label": "@modeler",
  "nqa1": "Requirement 2 (qualified personnel, via the People record); Requirement 3 (design analyses identify who performed them); Requirement 17 (records)",
  "asme": "documentation of the analysis: who performed it and when"
 },
 {
  "tags": [
   "expert"
  ],
  "qualifiers": [],
  "label": "@expert",
  "nqa1": "Requirement 17 (records); Requirement 2 (qualification, via the People record)",
  "asme": "use of expert judgment: who, what, how elicited"
 },
 {
  "tags": [
   "conservatism"
  ],
  "qualifiers": [],
  "label": "@conservatism",
  "nqa1": "—",
  "asme": "realism of the analysis and capability category; candidates for sensitivity studies"
 },
 {
  "tags": [
   "open"
  ],
  "qualifiers": [],
  "label": "@open",
  "nqa1": "Requirement 16: conditions adverse to quality identified and tracked; Requirement 3: assumptions needing verification",
  "asme": "PRA configuration control and tracking of open items and peer review findings"
 },
 {
  "tags": [
   "resolved"
  ],
  "qualifiers": [],
  "label": "@resolved",
  "nqa1": "Requirement 16: resolution recorded; Requirement 17: records",
  "asme": "resolution of findings and open items"
 },
 {
  "tags": [
   "review"
  ],
  "qualifiers": [],
  "label": "@review",
  "nqa1": "Requirement 3: design verification by a qualified reviewer independent of the originator, documented",
  "asme": "peer review and review of model changes (configuration control)"
 },
 {
  "tags": [
   "requirement"
  ],
  "qualifiers": [],
  "label": "@requirement",
  "nqa1": "—",
  "asme": "cross-reference from the model to each supporting requirement (e.g. SY-C1(f))"
 },
 {
  "tags": [],
  "qualifiers": [],
  "label": "People list",
  "nqa1": "Requirement 2 (qualification records); Requirement 17",
  "asme": "peer review team and analyst qualifications"
 }
];
const KNOWLEDGE_TAG_MAP = Object.fromEntries(KNOWLEDGE_TAGS.map(t => [t.tag, t]));
// Report table titles, one per tag (Specification 8.4: the reports' tables are built from the tags)
const KNOWLEDGE_TAG_TITLES = { assumption: 'Assumptions', basis: 'Bases', source: 'Sources', expert: 'Expert knowledge', interview: 'Interviews',
    walkdown: 'Walkdowns', modeler: 'Modelers', uncertainty: 'Sources of model uncertainty', conservatism: 'Conservatisms', input: 'Design inputs', boundary: 'Boundaries',
    exclusion: 'Exclusions', note: 'Notes', open: 'Open items', resolved: 'Resolved items', review: 'Reviews', requirement: 'Requirements addressed' };
function knowledgeNearestTag(t) {
    let best = null, bd = 99;
    const dist = (a, b) => { const m = a.length, n = b.length, D = Array.from({ length: m + 1 }, (_, i) => [i].concat(Array(n).fill(0)));
        for (let j = 1; j <= n; j++) D[0][j] = j;
        for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        return D[m][n]; };
    KNOWLEDGE_TAGS.forEach(k => { const x = dist(t, k.tag); if (x < bd) { bd = x; best = k.tag; } });
    return bd <= 3 ? best : null;
}
// parseKnowledgeTags(script, { people: [ids] | null, sources: [ids] | null }) ->
//   { tags: [{ id, parent, depth, tag, qualifiers, person, date, text, line, endLine, raw, statementLine, statement,
//              statements: [{ line, text }], scoped (the statements were inside the braces) }],
//     diagnostics: [{ line, severity, message }] }
// 0.10.0 (Curtis): braces enclose everything that belongs to a tag — its text (the comment lines) and the statements it
// covers (the statement lines): `# @tag … {` … `# }`. A braced tag with no statements inside, or a tag without braces,
// belongs to the next statement. Blocks may nest; a statement is covered by every block around it.
// 0.12.0 (Curtis): tags nest. A tag written inside another tag's text is that tag's child, in any layout: on one line
// (`# @assumption { text @source { DOC } }`), over comment lines, or in a ''' block. A tag that starts a comment line
// may be written without braces; a tag inside a line always has them (`@tag [key|verify] [PERSON] [date] { … }`).
// Each tag has an id (order of appearance), its parent's id (null at the top level) and its depth. A child with no
// statements of its own takes its parent's statements. Text beside a child belongs to the parent.
function parseKnowledgeTags(script, opts) {
    const o = opts || {}, people = o.people ? new Set(o.people.map(String)) : null, sources = o.sources ? new Set(o.sources.map(String)) : null;
    const contributors = o.contributors ? new Set(o.contributors.map(String)) : null;   // 0.11.0: the element's contributors (IDs and initials)
    const lines = String(script || '').split(/\r?\n/);
    const tags = [], diagnostics = [], pending = [], stack = [];
    const kidsOf = new Map();   // tag -> its child tags
    let seq = 0, rawLine = '';   // rawLine: the line being read, kept with each tag that starts on it
    const TQ = "'''";
    const blockMask = (() => { let inBlock = false; return lines.map(raw => { const n = String(raw).split(TQ).length - 1; const c = inBlock || n > 0; if (n % 2 === 1) inBlock = !inBlock; return c; }); })();
    const unescape = (s) => s.replace(/\\([{}])/g, '$1');
    const openAt = (s) => { for (let k = 0; k < s.length; k++) { if (s[k] === '\\') { k++; continue; } if (s[k] === '{') return k; } return -1; };
    // A tag inside a line: @tag, up to four head words (qualifiers, person, date), then its {
    const INLINE = /@([A-Za-z_]+)((?:[ \t]+[^\s{}@]+){0,4})[ \t]*\{/y;
    const inlineAt = (s, k) => { if (s[k] !== '@' || (k > 0 && !/[\s{]/.test(s[k - 1]))) return null; INLINE.lastIndex = k; return INLINE.exec(s); };
    const firstInline = (s) => { for (let k = 0; k < s.length; k++) { if (s[k] === '\\') { k++; continue; } const m = inlineAt(s, k); if (m) return { at: k, brace: k + m[0].length - 1 }; } return null; };
    const readHead = (tagName, head, braced, lineNo) => {
        const name = tagName.toLowerCase(), spec = KNOWLEDGE_TAG_MAP[name];
        if (!spec) { const near = knowledgeNearestTag(name);
            diagnostics.push({ line: lineNo, severity: 'warning', message: 'Unknown tag @' + tagName + (near ? ' (did you mean @' + near + '?)' : '') + '.' }); return null; }
        const toks = String(head || '').trim().split(/\s+/).filter(Boolean);
        const qualifiers = [];
        while (toks.length && spec.qualifiers.includes(toks[0].toLowerCase())) qualifiers.push(toks.shift().toLowerCase());
        let person = null, date = null;
        if (spec.person && toks.length && /^[A-Z][A-Z0-9_-]*$/.test(toks[0])) person = toks.shift();
        if (toks.length && /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(toks[0])) {
            const dt = toks.shift(), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dt);
            let ok = false;
            if (m) { const y = +m[1], mo = +m[2], da = +m[3], D = new Date(Date.UTC(y, mo - 1, da)); ok = D.getUTCFullYear() === y && D.getUTCMonth() === mo - 1 && D.getUTCDate() === da; }
            if (ok) date = dt; else diagnostics.push({ line: lineNo, severity: 'warning', message: '@' + name + ': malformed date "' + dt + '" (write YYYY-MM-DD).' });
        }
        if (braced && toks.length) diagnostics.push({ line: lineNo, severity: 'warning', message: '@' + name + ': "' + toks.join(' ') + '" before { is not a qualifier, person or date (put the text inside the braces).' });
        return { tag: name, qualifiers, person, date, text: null, line: lineNo, parts: [], statements: [], braced, headText: braced ? '' : unescape(toks.join(' ')) };
    };
    const finish = (t) => {
        if (!t.endLine) t.endLine = t.line;
        if (!t.text) diagnostics.push({ line: t.line, severity: 'warning', message: '@' + t.tag + ' has no text.' });
        if (t.person && people && !people.has(t.person)) diagnostics.push({ line: t.line, severity: 'warning', message: '@' + t.tag + ': person ' + t.person + ' is not in the project People list.' });
        if (t.tag === 'review' && t.person && contributors) {   // 0.11.0: independence at the element level (Curtis)
            t.independent = !contributors.has(t.person);
            if (!t.independent) diagnostics.push({ line: t.line, severity: 'warning', message: '@review: ' + t.person + ' contributed to this element, so the review is not independent (NQA-1 Requirement 3: verification by someone other than the originator).' });
        }
        if (t.tag === 'source' && sources) { const first = String(t.text || '').split(/\s+/)[0]; if (first && !sources.has(first)) diagnostics.push({ line: t.line, severity: 'warning', message: '@source: document ' + first + ' is not a project document source.' }); }
        return t;
    };
    const joinText = (parts) => unescape(parts.map(x => x.trim()).filter((x, k, a) => x || (k > 0 && k < a.length - 1)).join('\n')).trim();
    // the statements of a tag, passed on to the children that have none of their own
    const assign = (t, line, text, stmts) => {
        t.statementLine = line; t.statement = text; t.statements = stmts;
        (kidsOf.get(t) || []).forEach(k => { if (k.inherits) assign(k, line, text, stmts.map(x => ({ line: x.line, text: x.text }))); });
    };
    // a tag starts: its id, and its parent (the tag whose text it is written in)
    const begin = (t) => {
        let p = null; for (let k = stack.length - 1; k >= 0 && !p; k--) if (!stack[k].unknown) p = stack[k];
        t.id = ++seq; t.raw = rawLine; t.parent = p ? p.id : null; t.depth = p ? p.depth + 1 : 0;
        if (p) { if (!kidsOf.has(p)) kidsOf.set(p, []); kidsOf.get(p).push(t); }
        return t;
    };
    // this line's text of a block (the pieces around its children, joined)
    const flushLine = (b) => { if (b.cur) { b.parts.push(b.cur.map(x => x.trim()).filter(Boolean).join(' ')); b.cur = null; } };
    // a block closes: its text; its statements, else its parent's (a child), else the next statement
    const close = (b, lineNo) => {
        flushLine(b);
        if (b.unknown) return;
        b.text = b.braced ? joinText(b.parts) : [b.headText, joinText(b.parts)].filter(Boolean).join(' ');
        b.endLine = lineNo;
        finish(b);
        if (b.statements.length) { if (b.braced && lineNo > b.line) b.scoped = true; assign(b, b.statements[0].line, b.statements[0].text, b.statements); tags.push(b); }
        else if (b.parent !== null) { b.inherits = true; b.statementLine = null; b.statement = null; tags.push(b); }
        else pending.push(b);
    };
    // the text of one comment (a # line, a line of a ''' block, or the comment after a statement) from position 0:
    // pieces of text go to the innermost open block; @tag … { opens a child; } closes the innermost braced block
    const scan = (txt, lineNo, structural) => {
        let piece = '', k = 0, last = null;
        const put = (always) => {
            const top = stack[stack.length - 1];
            if (top) { if (always || piece.trim()) { if (!top.cur) top.cur = []; top.cur.push(piece); } }
            else if (piece.trim() && last) diagnostics.push({ line: lineNo, severity: 'warning', message: '@' + last.tag + ': text after } is ignored.' });
            piece = '';
        };
        while (k < txt.length) {
            const ch = txt[k];
            if (ch === '\\' && k + 1 < txt.length) { piece += ch + txt[k + 1]; k += 2; continue; }
            if (ch === '}' && stack.some(b => b.braced)) {
                put(true); structural = true;
                let b; do { b = stack.pop(); close(b, lineNo); } while (!b.braced);   // a tag without braces ends with the block around it
                last = b; k++; continue;
            }
            const m = stack.length ? inlineAt(txt, k) : null;
            if (m) {
                put(false); structural = true;
                const t = readHead(m[1], m[2], true, lineNo);
                stack.push(t ? begin(t) : { unknown: true, braced: true, tag: m[1], line: lineNo, parts: [], statements: [] });
                k += m[0].length; continue;
            }
            piece += ch; k++;
        }
        put(!structural);
    };
    // one comment: s starts with #; own = the statement it follows on its line (null for a comment line)
    const comment = (s, lineNo, own) => {
        const lead = /^#\s*@([A-Za-z_]+)(?=\s|\{|$)(.*)$/.exec(s);   // a tag name ends at a space, { or the line's end
        let rest = s.replace(/^#\s?/, '');
        if (lead) {
            const r = lead[2], ob = openAt(r), inl = firstInline(r);
            const braced = ob >= 0 && !(inl && inl.brace === ob);       // the first { is the tag's own, not a child's
            const headEnd = braced ? ob : inl ? inl.at : r.length;
            let t = readHead(lead[1], r.slice(0, headEnd), braced, lineNo);
            if (!t && !braced) return;                                  // an unknown tag without braces: the line is skipped
            t = t ? begin(t) : { unknown: true, braced: true, tag: lead[1], line: lineNo, parts: [], statements: [] };
            if (own) t.statements.push({ line: lineNo, text: own });    // a tag after a statement covers it
            stack.push(t);
            rest = r.slice(braced ? ob + 1 : headEnd);
        } else if (!stack.length) return;                               // outside braces: a general comment
        scan(rest, lineNo, !!lead);
        stack.forEach(flushLine);
        while (stack.length && !stack[stack.length - 1].braced) close(stack.pop(), lineNo);   // tags without braces end with their line
    };
    for (let i = 0; i < lines.length; i++) {
        const lineNo = i + 1;
        let s = lines[i].trim();
        if (blockMask[i]) {   // 1.8.36 (Curtis): a ''' block is a comment, so its tags count: each line is read as a # comment line
            s = s.split(TQ).join('').trim();
            if (s && !s.startsWith('#')) s = '# ' + s;
        }
        if (!s) continue;
        rawLine = s;
        if (s.startsWith('#')) { comment(s, lineNo, null); continue; }
        // a statement, possibly with a trailing tag or a closing }
        const hash = s.indexOf('#');
        const statement = (hash >= 0 ? s.slice(0, hash) : s).trim();
        const tail = hash >= 0 ? s.slice(hash) : '';
        stack.forEach(b => b.statements.push({ line: lineNo, text: statement }));   // covered by every open block
        pending.forEach(t => { assign(t, lineNo, statement, [{ line: lineNo, text: statement }]); tags.push(t); });
        pending.length = 0;
        if (tail) comment(tail, lineNo, statement);
    }
    while (stack.length) { const b = stack.pop(); if (!b.unknown) diagnostics.push({ line: b.line, severity: 'warning', message: '@' + b.tag + ': { is not closed before the end of the script (end it with # }).' }); close(b, lines.length); }
    pending.forEach(t => { assign(t, null, null, []); tags.push(t); });   // after the last statement: the script itself
    tags.forEach(t => { delete t.parts; delete t.cur; delete t.braced; delete t.headText; delete t.inherits; });
    tags.sort((a, b) => (a.line - b.line) || (a.id - b.id));
    return { tags, diagnostics };
}
// knowledgeLineKinds(script) -> per line: 'open' / 'tag' (an @open / other tag's own lines: its head and text),
// 'open-scope' / 'tag-scope' (a statement inside its braces), or null
function knowledgeLineKinds(script) {
    const lines = String(script || '').split(/\r?\n/), kinds = new Array(lines.length).fill(null);
    const rank = { 'open': 4, 'tag': 3, 'open-scope': 2, 'tag-scope': 1 };
    const put = (i, k) => { if (!kinds[i] || rank[k] > rank[kinds[i]]) kinds[i] = k; };
    parseKnowledgeTags(script).tags.forEach(t => {
        const own = t.tag === 'open' ? 'open' : 'tag', scope = t.tag === 'open' ? 'open-scope' : 'tag-scope';
        const covered = new Set(t.scoped ? (t.statements || []).map(x => x.line) : []);   // only statements inside the braces
        for (let l = t.line; l <= (t.endLine || t.line); l++) put(l - 1, covered.has(l) && l !== t.line ? scope : own);
    });
    return kinds;
}
// knowledgeTables(items) — the tags of several scripts for reports (Specification 8.4): items [{ location, script, contributors? }] ->
//   { rows: [{ location, tag, qualifiers, person, date, text, line, depth, parentTag, parentText, statements, xref }], byTag: { tag: rows }, open: rows }
function knowledgeTables(items, opts) {
    const rows = [];
    (items || []).forEach(it => { const list = parseKnowledgeTags(it.script || '', Object.assign({}, opts || {}, it.contributors ? { contributors: it.contributors } : {})).tags;
        const byId = new Map(list.map(t => [t.id, t]));
        list.forEach(t => { const p = t.parent !== null ? byId.get(t.parent) : null; rows.push({   // 0.12.0: parentTag / parentText = the tag this one is nested in
            location: it.location, tag: t.tag, qualifiers: t.qualifiers, person: t.person, date: t.date, text: t.text, line: t.line, independent: t.independent,
            depth: t.depth, parentTag: p ? p.tag : null, parentText: p ? p.text : null,
            statements: (t.statements || []).map(x => x.text), xref: knowledgeXref(t.tag, t.qualifiers) }); }); });
    const byTag = {}; rows.forEach(r => { (byTag[r.tag] = byTag[r.tag] || []).push(r); });
    return { rows, byTag, open: byTag.open || [] };
}
// openItems(script, opts) -> the @open tags (the items that block QA locking, Section 8.6)
function openItems(script, opts) { return parseKnowledgeTags(script, opts).tags.filter(t => t.tag === 'open'); }
// knowledgeXref(tag, qualifiers) -> the cross-reference rows that name the tag
function knowledgeXref(tag, qualifiers) {
    const q = new Set(qualifiers || []);
    return KNOWLEDGE_XREF.filter(r => r.tags.includes(tag) && (!r.qualifiers.length || r.tags.length > 1 || r.qualifiers.some(x => q.has(x))));
}

return { KNOWLEDGE_TAGS, KNOWLEDGE_XREF, KNOWLEDGE_TAG_TITLES, parseKnowledgeTags, openItems, knowledgeXref, knowledgeLineKinds, knowledgeTables };
})();
return { version: VERSION, knowledge: KNOWLEDGE, htfw: HTFW, htfwScriptToPol: HTFW.htfwScriptToPol, seqEventTreeStructure: HTFW.seqEventTreeStructure, compileSystem, analysisInputs, ccfModelOf: sysCcfModelOf, ccfModelArgs: sysCcfModelArgs, ccfModelName: sysCcfModelName, applyCcfModel: sysApplyCcfModel, buildBasicEventData, toEngineModel, engineOptions, sparhCalc, BE_FM_SEP, displayName, sysReferencedSystems,
    saphireUncertainty: (fm) => SAPHIRE().saphireUncertainty(fm), saphireRateFields: (fm) => SAPHIRE().saphireRateFields(fm), saphireFdT: (fm) => SAPHIRE().saphireFdT(fm) };
}
const KUREAS_HOWITWORKS = KUREAS_HOWITWORKS_FACTORY();
// KUREAS script reference (SYS 1.9.114, SEQ 1.4.88): a movable, resizable window with every keyword of the How the System Works
// (HtSW) or How the Facility Works (HtFW) script, examples and a find box. Plain DOM, so it opens over any part of the page.
//   KUREAS_SCRIPTREF.open('HTSW' | 'HTFW')
window.KUREAS_SCRIPTREF = (function () {
  var D = {};
  // ---------------------------------------------------------------- HtSW (KUREAS-SYS)
  D.HTSW = {
    title: 'How the System Works — Script Reference',
    intro: 'The How the System Works (HtSW) script says how the system succeeds. How the System Fails turns it into a fault tree and cut sets. Statements use SSC IDs, failure-mode IDs and system IDs; Check Script reads the script as SYS will.',
    sections: [
      { name: 'Writing the script', items: [
        { k: ';', syn: 'statement;', d: 'Every statement ends with a semicolon. A long statement may continue on the next line when the line ends with (or the next line starts with) a joining word such as AND or OR.', ex: 'SYSTEM WORKS = PUMP-A\n    AND VALVE-1;' },
        { k: 'IDs', syn: 'SSC-ID   SSCFM(SSC-ID, FM-ID)   SUBSYS(SYSTEM-ID)', d: 'Scripts name SSCs by their ID (letters, digits, - and _), one failure mode by SSCFM(), and another system by SUBSYS(). Names that are not SSCs of the system are reported by Check Script, which offers to create them. Project Elements (Library) can be used by ID in every system.', ex: 'SYSTEM WORKS = MDP-A AND SSCFM(EDG-1, FTR);' },
        { k: '#', syn: '# comment', d: 'A comment line (or the end of a line after #). Comment lines are marked with a green band; blank lines and indentation are kept.', ex: '# Train A: the motor-driven pump\n[TRAIN-A] = MDP-A AND MOV-A;' },
        { k: "'''", syn: "''' … '''", d: "A block comment: a line starting with ''' opens it and the next line containing ''' closes it. A one-line ''' note ''' also works. Check Script reports a block that is never closed.", ex: "'''\nAuxiliary feedwater, two trains.\nSuccess: one train delivers flow to one steam generator.\n'''" }
      ] },
      { name: 'Success logic', items: [
        { k: 'SYSTEM WORKS =', syn: 'SYSTEM WORKS = expression;', d: 'Defines how the system succeeds. Every script has one SYSTEM WORKS statement; the fault tree is its complement.', ex: 'SYSTEM WORKS = PUMP-A AND VALVE-1;' },
        { k: 'AND', syn: 'a AND b', d: 'Both must work (in failure space: the system fails when either fails).', ex: 'SYSTEM WORKS = PUMP-1 AND PUMP-2 AND PUMP-3;' },
        { k: 'OR', syn: 'a OR b', d: 'At least one must work (in failure space: the system fails only when all fail).', ex: 'SYSTEM WORKS = PUMP-1 OR PUMP-2 OR PUMP-3;' },
        { k: 'NOT', syn: 'NOT a', d: 'The complement of the element or group that follows: NOT X works when X is failed. Use it for an element whose working defeats the system, such as a valve that must stay shut.', ex: 'SYSTEM WORKS = PUMP-A AND NOT ISOLATION-CLOSED;' },
        { k: '( )', syn: '( expression )', d: 'Groups an expression so it is evaluated first. Check Script reports unbalanced parentheses.', ex: 'SYSTEM WORKS = (PUMP-A OR PUMP-B) AND (MOV-1 OR MOV-2);' },
        { k: '[ ]', syn: '[NAME] = expression;   … [NAME] …', d: 'A module: a named expression defined once and used elsewhere by its name in brackets. Modules keep the fault tree readable and can be the subject of RELIES ON.', ex: '[TRAIN-A] = MDP-A AND MOV-A;\n[TRAIN-B] = MDP-B AND MOV-B;\nSYSTEM WORKS = [TRAIN-A] OR [TRAIN-B];' },
        { k: 'ALLWORK', syn: 'ALLWORK(a b c)', d: 'Shortcut for an AND of the listed items: all must work. Equivalent to (a AND b AND c).', ex: 'SYSTEM WORKS = ALLWORK(PUMP-A VALVE-1 VALVE-2);' },
        { k: 'ANYWORK', syn: 'ANYWORK(a b c)', d: 'Shortcut for an OR of the listed items: at least one must work. Equivalent to (a OR b OR c).', ex: '[PUMPS] = ANYWORK(PUMP-A PUMP-B PUMP-C);' },
        { k: 'COMBINE', syn: 'COMBINE(N, a, b, c, …)', d: 'An N-of-M voting gate: N of the M listed items must work (the group fails when more than M−N fail). Items may be SSCs, modules, SSCFM() or SUBSYS(). In SAPHIRE logic it becomes COMBINE_X N/M.', ex: 'SYSTEM WORKS = COMBINE(2, PUMP-A, PUMP-B, PUMP-C, PUMP-D);' },
        { k: 'TRUE / FALSE', syn: 'TRUE   FALSE', d: 'Constants for house events: TRUE has probability 1.0 (always occurs), FALSE 0.0 (never occurs). Used after IS.', ex: 'SUMMER-ALIGNMENT IS TRUE;' }
      ] },
      { name: 'Conditions and dependencies', items: [
        { k: 'RELIES ON', syn: 'subject RELIES ON dependency;', d: 'A dependency: the subject (an SSC, a module or a list) also fails when what it relies on fails. The dependency may be an SSC, a module, SUBSYS() or an expression.', ex: '[PUMPS] = ANYWORK(PUMP-A PUMP-B);\n[PUMPS] RELIES ON EDG-1;\nPUMP-A RELIES ON SUBSYS(AC_POWER);' },
        { k: 'UNLESS', syn: 'SYSTEM WORKS = expression UNLESS condition;', d: 'Adds a cause of failure: the system fails if the base expression fails OR the UNLESS condition holds.', ex: 'SYSTEM WORKS = PUMP-A AND PUMP-B UNLESS BYPASS WORKS;' },
        { k: 'WHEN', syn: 'SYSTEM WORKS = expression WHEN condition;', d: 'A condition the system needs: it works only when the condition holds, so it fails if the base expression fails OR the WHEN condition does not hold.', ex: 'SYSTEM WORKS = PUMP-A WHEN POWER-AVAILABLE;' },
        { k: 'WORKS', syn: 'element WORKS', d: 'Asserts that an element is in the working state, mostly in an UNLESS or WHEN condition.', ex: 'SYSTEM WORKS = MDP-A UNLESS RECIRC-VALVE WORKS;' },
        { k: 'FAILS', syn: 'element FAILS', d: 'Asserts that an element is in the failed state.', ex: 'SYSTEM WORKS = MDP-A WHEN MOV-DRAIN FAILS;' },
        { k: 'IS TRUE / IS FALSE', syn: 'element IS TRUE;   element IS FALSE;', d: 'A house event: the element is set to probability 1.0 (IS TRUE) or 0.0 (IS FALSE) in this system. Use it for an alignment or a mode that is or is not present.', ex: 'TRAIN-B-IN-MAINT IS FALSE;\nSYSTEM WORKS = (MDP-A OR MDP-B) AND NOT TRAIN-B-IN-MAINT;' }
      ] },
      { name: 'Other systems and failure modes', items: [
        { k: 'SUBSYS', syn: 'SUBSYS(SYSTEM-ID)', d: 'Injects another system of the project as a shared subsystem, by its ID in the System List. Its SYSTEM WORKS logic becomes the module [ID], its modules are prefixed ID-, and its SSCs join this analysis (this system wins an SSC name clash). Support systems are carried this way.', ex: 'SYSTEM WORKS = SUBSYS(AC_POWER) AND (PUMP-1 OR PUMP-2);' },
        { k: 'SSCFM', syn: 'SSCFM(SSC-ID, FM-ID)', d: 'One failure mode of an SSC, by the IDs shown in the SSC editor. It can be used anywhere an SSC can, including inside COMBINE() and FAILED(). Without it, an SSC stands for all of its failure modes.', ex: 'SYSTEM WORKS = SSCFM(EDG-1, FTS) AND SSCFM(EDG-1, FTR);' }
      ] },
      { name: 'Analysis settings (one per line)', items: [
        { k: 'FAILED', syn: 'FAILED(name, name, …);', d: 'A what-if: the listed SSCs (all of their failure modes) or SSCFM(SSC, FM) are taken as failed, probability 1.0, in How the System Fails and Compare — as FAILED() in KUREAS-SEQ. The cut sets are unchanged, only their probabilities; the SSC data is not changed.', ex: '# What-if: the diesel fails to start\nFAILED(SSCFM(EDG-1, FTS));' },
        { k: 'CCFMODEL', syn: 'CCFMODEL("none" | "beta factor" | "alpha factor" | "project");', d: 'How common-cause failure is treated for this system’s SSCs that have no CCF setting of their own (an SSC or failure mode with its own setting keeps it). Beta and alpha use the project factors; "project" is the project setting, as without the line.', ex: 'CCFMODEL("beta factor");' },
        { k: 'SEISMIC', syn: 'SEISMIC(a);', d: 'The ground motion the system is analyzed at, a in g (peak ground acceleration). With the seismic fragility model on (Library › Special Failure Modes), every SSC with a fragility gets a SEISMIC failure mode at P = Φ(ln(a / Am) / βc). Without this line the project seismic g-level applies.', ex: 'SEISMIC(0.3);' }
      ] }
    ],
    examples: [
      { t: 'One of two pumps', s: "'''\nOne of two pumps delivers flow.\n'''\nSYSTEM WORKS = PUMP-A OR PUMP-B;" },
      { t: 'Two trains in series parts, one of two trains needed', s: "[TRAIN-A] = MDP-A AND CV-A AND MOV-A;\n[TRAIN-B] = MDP-B AND CV-B AND MOV-B;\n# The common suction line is needed by both trains\nSYSTEM WORKS = TANK-SUCT AND ([TRAIN-A] OR [TRAIN-B]);" },
      { t: 'Two of four pumps (voting)', s: "# @basis 2 of 4 pumps per the thermal-hydraulic analysis\nSYSTEM WORKS = COMBINE(2, PUMP-A, PUMP-B, PUMP-C, PUMP-D) AND HX-1;" },
      { t: 'Pumps that need the diesel', s: "'''\nAuxiliary feedwater: one of two pumps and the discharge valve.\nThe pumps need the diesel generator.\n'''\n[PUMPS] = ANYWORK(PUMP-A PUMP-B);\n[PUMPS] RELIES ON EDG-1;\nSYSTEM WORKS = [PUMPS] AND VALVE-1;" },
      { t: 'A support system as a subsystem', s: "# AC power is its own system in the System List (ID AC_POWER)\n[TRAIN-A] = MDP-A AND MOV-A;\n[TRAIN-B] = MDP-B AND MOV-B;\n[TRAIN-A] RELIES ON SUBSYS(AC_POWER);\n[TRAIN-B] RELIES ON SUBSYS(AC_POWER);\nSYSTEM WORKS = [TRAIN-A] OR [TRAIN-B];" },
      { t: 'A failure cause', s: "# The system fails if the bypass valve opens\nSYSTEM WORKS = (PUMP-A OR PUMP-B) UNLESS BYPASS-VALVE WORKS;" },
      { t: 'A condition the system needs', s: "# The pumps need instrument air to keep the discharge valves open\nSYSTEM WORKS = (PUMP-A OR PUMP-B) WHEN INSTR-AIR WORKS;" },
      { t: 'House event for an alignment', s: "# Train B is out for maintenance in this configuration\nTRAIN-B-OOS IS TRUE;\nSYSTEM WORKS = MDP-A OR (MDP-B AND NOT TRAIN-B-OOS);" },
      { t: 'One failure mode only', s: "# Only the fails-to-run mode of the diesel matters after the first hour\nSYSTEM WORKS = SSCFM(EDG-1, FTR) OR SSCFM(EDG-2, FTR);" },
      { t: 'What-if: a component out of service', s: "SYSTEM WORKS = PUMP-A OR PUMP-B;\n# What-if: pump A is out of service\nFAILED(PUMP-A);" },
      { t: 'CCF and a seismic level for this system', s: "CCFMODEL(\"alpha factor\");\nSEISMIC(0.5);\nSYSTEM WORKS = COMBINE(2, PUMP-A, PUMP-B, PUMP-C);" },
      { t: 'Knowledge tags with braces', s: "# @assumption key { Trains A and B are identical:\n#   same pump model and vendor.\n[TRAIN-A] = MDP-A;\n[TRAIN-B] = MDP-B;\n# }\n# @source { DOC-012 }\nSYSTEM WORKS = [TRAIN-A] OR [TRAIN-B];\n# @open JDOE 2026-10-05 { Confirm the suction alignment. }" }
    ]
  };
  // ---------------------------------------------------------------- HtFW (KUREAS-SEQ)
  D.HTFW = {
    title: 'How the Facility Works — Script Reference',
    intro: 'The How the Facility Works (HtFW) script of an initiating event says, for each combination of top events, which end state the facility reaches. A top event named alone works; NOT X means it fails. KUREAS-SEQ builds the event tree and the sequences from the script. The Project Facility Script holds lines every initiating event uses (each IE can switch lines off).',
    sections: [
      { name: 'Writing the script', items: [
        { k: ';', syn: 'statement;', d: 'Every statement ends with a semicolon, one statement per line.', ex: 'IF(SSD_M1) THEN ENDSTATE(OK);' },
        { k: 'Names', syn: 'TOP-EVENT   END-STATE   IE', d: 'Top events are the systems (or elements) of the event tree, end states are the outcomes, and TRANSFER names another initiating event. Names are letters, digits, - and _.', ex: 'IF(RPS AND NOT SDC) THEN ENDSTATE(CD);' },
        { k: '#', syn: '# comment', d: 'A comment line (or the end of a line after #).', ex: '# Loss of offsite power, module 1' },
        { k: "'''", syn: "''' … '''", d: "A block comment: a line starting with ''' opens it and the next line containing ''' closes it. A one-line ''' note ''' also works.", ex: "'''\nSequences of the LOOP initiating event.\n'''" }
      ] },
      { name: 'Sequences', items: [
        { k: 'IF … THEN ENDSTATE', syn: 'IF(cond AND cond …) THEN ENDSTATE(name);', d: 'A sequence: when the conditions hold, the facility reaches the end state. Conditions are joined with AND, in event-tree order; X means top event X works, NOT X means it fails.', ex: 'IF(SSD_M1 AND NOT SSD_M2 AND NOT SSD_M3) THEN ENDSTATE(FD2P);' },
        { k: 'AND', syn: 'cond AND cond', d: 'Joins the conditions of a sequence. The order of the conditions is the order of the top events across the event tree.', ex: 'IF(RPS AND DHR AND NOT CONT) THEN ENDSTATE(REL-1);' },
        { k: 'NOT', syn: 'NOT X', d: 'Top event X fails on this sequence (the lower branch). Without NOT, X works (the upper branch).', ex: 'IF(NOT RPS) THEN ENDSTATE(ATWS);' },
        { k: 'IF … THEN FAILED … AND ENDSTATE', syn: 'IF(cond) THEN FAILED(X, Y) AND ENDSTATE(name);', d: 'A sequence on which events X, Y are also failed (probability 1.0), for example the SSCs a scenario damages on that path only.', ex: 'IF(RPS AND NOT DHR) THEN FAILED(PUMP-A) AND ENDSTATE(CD);' },
        { k: 'IF … THEN TRANSFER', syn: 'IF(cond) THEN TRANSFER(ie);', d: 'The sequence continues in the event tree of another initiating event, which takes over from here.', ex: 'IF(NOT FEEDWATER) THEN TRANSFER(LOFW);' },
        { k: 'ENDSTATE', syn: 'ENDSTATE(name)', d: 'The end state a sequence reaches (OK, core damage, a release category …). End states are listed with their consequences in KUREAS-SEQ.', ex: 'IF(RPS AND DHR) THEN ENDSTATE(OK);' },
        { k: 'FAILED', syn: 'FAILED(X, Y, …);', d: 'On its own line: the listed events are failed (probability 1.0) on every sequence of this initiating event, for example equipment the initiator itself disables.', ex: 'FAILED(OSP_ELECT_BUS_FTOP);' }
      ] },
      { name: 'Top-event probabilities', items: [
        { k: 'BETA', syn: 'TOP-EVENT = BETA(alpha, beta);', d: 'Gives a top event a beta distribution instead of its system model (mean alpha / (alpha + beta)).', ex: 'OPERATOR_RECOVERY = BETA(0.5, 49.5);' },
        { k: 'CNI', syn: 'TOP-EVENT = CNI(mean);', d: 'A constrained non-informative distribution with the given mean (beta with alpha 0.5).', ex: 'CONT_ISOL = CNI(1E-3);' }
      ] },
      { name: 'Seismic initiating events', items: [
        { k: 'SEISMIC( )', syn: 'SEISMIC(look_for_BE, new_event, Am, betaC);', d: 'An IE-specific seismic failure: basic event look_for_BE gets a seismic failure new_event (one per hazard level, new_event_L1 …) with median capacity Am (g) and composite uncertainty betaC. It overrides the SYS fragility of that basic event for this IE. (NewFM() is retired.)', ex: 'SEISMIC(MDP-A_FTR, MDP-A_EQ, 0.9, 0.45);' },
        { k: 'SEISMIC NONE FOR', syn: 'SEISMIC NONE FOR ssc, SYSTEM sys, …;', d: 'SSCs (patterns allowed) or whole systems that get no seismic failure for this initiating event.', ex: 'SEISMIC NONE FOR TANK-*, SYSTEM FIRE_PROTECTION;' },
        { k: 'SEISMIC GROUP', syn: 'SEISMIC GROUP NAME = ssc, ssc, …;', d: 'Correlates the seismic failures of the listed SSCs (patterns allowed) for this initiating event: they fail together, one event per group and level (EQ_NAME_Lk).', ex: 'SEISMIC GROUP PUMPS = MDP-A, MDP-B, MDP-C;' }
      ] },
      { name: 'Fire and leak initiating events', items: [
        { k: 'FIRE AT', syn: 'FIRE AT ssc [ZOI r M];', d: 'This IE is a fire at the source SSC: the SSCs with a fire fragility in its zone of influence (from the 3D model) fail through the fire’s damage event. ZOI overrides the radius for this IE; the frequency can come from KUREAS-SYS.', ex: 'FIRE AT RPS_M1_PLC_PRES_A;\nFIRE AT TGS_PIPE_PIPE-S_1 ZOI 5 M;' },
        { k: 'FIRE IN', syn: 'FIRE IN room;', d: 'This IE is a fire in the room: the room fire’s targets fail through its damage event.', ex: 'FIRE IN ICR_M1;' },
        { k: 'LEAK', syn: 'LEAK name [SIZE s] [SEGMENT k];', d: 'This IE is a leak of a KUREAS-SYS LEAKRATE: its size (SMALL, LARGE …) and segment of the part pick the scenario; the targets of its effect (spray, flood, fire) fail through the leak’s damage event.', ex: 'LEAK LR-1 SIZE LARGE SEGMENT 2;' }
      ] }
    ],
    examples: [
      { t: 'Three-module shutdown (Aalo style)', s: "'''\nLoss of offsite power: the three modules shut down on their own.\n'''\nFAILED(OSP_ELECT_BUS_FTOP);\nIF(SSD_M1 AND SSD_M2 AND SSD_M3) THEN ENDSTATE(OK);\nIF(SSD_M1 AND SSD_M2 AND NOT SSD_M3) THEN ENDSTATE(FD1P);\nIF(SSD_M1 AND NOT SSD_M2 AND NOT SSD_M3) THEN ENDSTATE(FD2P);\nIF(NOT SSD_M1 AND NOT SSD_M2 AND NOT SSD_M3) THEN ENDSTATE(FD3P);" },
      { t: 'Trip, heat removal, containment', s: "IF(RPS AND DHR) THEN ENDSTATE(OK);\nIF(RPS AND NOT DHR AND CONT) THEN ENDSTATE(CD);\nIF(RPS AND NOT DHR AND NOT CONT) THEN ENDSTATE(LER);\nIF(NOT RPS) THEN ENDSTATE(ATWS);" },
      { t: 'A transfer to another IE', s: "IF(FEEDWATER) THEN ENDSTATE(OK);\nIF(NOT FEEDWATER) THEN TRANSFER(LOFW);" },
      { t: 'Equipment failed on one path', s: "IF(RPS AND DHR) THEN ENDSTATE(OK);\nIF(RPS AND NOT DHR) THEN FAILED(PUMP-A, PUMP-B) AND ENDSTATE(CD);" },
      { t: 'An operator action with a distribution', s: "OPERATOR_RECOVERY = BETA(0.5, 49.5);\nIF(DHR) THEN ENDSTATE(OK);\nIF(NOT DHR AND OPERATOR_RECOVERY) THEN ENDSTATE(OK);\nIF(NOT DHR AND NOT OPERATOR_RECOVERY) THEN ENDSTATE(CD);" },
      { t: 'A seismic initiating event', s: "# Seismic failures come from the KUREAS-SYS fragilities; tanks are rugged\nSEISMIC NONE FOR TANK-*;\nSEISMIC GROUP PUMPS = MDP-A, MDP-B;\nSEISMIC(EDG-1_FTS, EDG-1_EQ, 0.7, 0.4);\nIF(SSD_M1 AND DHR) THEN ENDSTATE(OK);\nIF(SSD_M1 AND NOT DHR) THEN ENDSTATE(CD);\nIF(NOT SSD_M1) THEN ENDSTATE(CD);" },
      { t: 'A fire initiating event', s: "# The fire at the PLC cabinet damages the SSCs in its zone of influence\nFIRE AT RPS_M1_PLC_PRES_A ZOI 3 M;\nIF(SSD_M1) THEN ENDSTATE(OK);\nIF(NOT SSD_M1) THEN ENDSTATE(FD1P);" },
      { t: 'A sodium leak initiating event', s: "LEAK LR-1 SIZE SMALL;\nIF(DHR AND SSD_M1) THEN ENDSTATE(OK);\nIF(NOT DHR) THEN ENDSTATE(CD);" },
      { t: 'Knowledge tags', s: "# @basis { Success criteria from TH-005, case 3. }\n# @assumption key { Offsite power is not recovered within 24 h.\nFAILED(OSP_ELECT_BUS_FTOP);\n# }\nIF(SSD_M1) THEN ENDSTATE(OK);\nIF(NOT SSD_M1) THEN ENDSTATE(FD1P);\n# @open JDOE 2026-10-05 { Confirm the end state of FD1P with the consequence analysis. }" }
    ]
  };
  function tagSection(kind) {
    var T = []; try { T = (typeof KUREAS_HOWITWORKS !== 'undefined' && KUREAS_HOWITWORKS.knowledge && KUREAS_HOWITWORKS.knowledge.KNOWLEDGE_TAGS) || (typeof KNOWLEDGE_TAGS !== 'undefined' ? KNOWLEDGE_TAGS : []); } catch (e) { T = []; }
    var items = [
      { k: '@tag', syn: '# @tag [key|verify] [PERSON] [YYYY-MM-DD] text', d: 'A knowledge tag records why the script is written as it is. It applies to the statement below it, or to the statement it follows on the same line. Name people by their People-list ID or initials and documents by their source ID (SRC-…).', ex: '# @basis 2 of 3 pumps per TH analysis TH-005, case 3.\n' + (kind === 'HTFW' ? 'IF(DHR) THEN ENDSTATE(OK);' : 'SYSTEM WORKS = COMBINE(2, P-A, P-B, P-C);') },
      { k: '{ } braces', syn: '# @tag { text ↵ statements ↵ # }', d: 'Braces hold everything that belongs to a tag: its text (comment lines) and the statements it covers. Close them with # }. Tags nest: a tag inside another tag’s text belongs to it, and a tag inside a line always has braces. The reports name the tag a nested record sits under.', ex: '# @assumption { Rate is 5E-5/hr. @source { DOC-012 } }' },
      { k: '@open / @resolved', syn: '# @open PERSON DATE { question }   # @resolved PERSON DATE { how }', d: 'An open item blocks locking (QA) until it is resolved (@resolved: who, when, how) or removed. A @review by someone who contributed to the model is reported as not independent. The Quality Assurance Report lists open items; the Detailed Technical Report lists the knowledge records with the NQA-1 and ASME/ANS requirements they support.', ex: '# @open JDOE 2026-10-05 { Confirm the suction alignment. }' }
    ];
    (T || []).forEach(function (x) {
      if (!x || !x.tag) return;
      var syn = '# @' + x.tag + (x.qualifiers && x.qualifiers.length ? ' [' + x.qualifiers.join('|') + ']' : '') + (x.person ? ' PERSON' : '') + (x.date ? ' YYYY-MM-DD' : '') + ' text';
      items.push({ k: '@' + x.tag, syn: syn, d: 'Records ' + x.records + '. Used in: ' + x.usedIn + '.', ex: x.example || '' });
    });
    return { name: 'Knowledge tags', items: items };
  }

  var CSS = '#kp-sref{position:fixed;z-index:100000;background:#fff;color:#111827;border:1px solid #94a3b8;border-radius:10px;box-shadow:0 18px 50px rgba(15,23,42,.35);display:flex;flex-direction:column;resize:both;overflow:hidden;min-width:420px;min-height:260px;font:13px/1.45 system-ui,-apple-system,Segoe UI,sans-serif}'
    + '#kp-sref .h{display:flex;align-items:center;gap:8px;padding:8px 10px;background:#1e3a5f;color:#fff;cursor:move;user-select:none}'
    + '#kp-sref .h b{flex:1;font-size:14px}#kp-sref .h button{background:transparent;border:0;color:#fff;font-size:18px;cursor:pointer;line-height:1}'
    + '#kp-sref .bar{display:flex;align-items:center;gap:8px;padding:6px 10px;border-bottom:1px solid #e2e8f0;background:#f8fafc}'
    + '#kp-sref .bar input{flex:1;padding:4px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:13px}#kp-sref .bar .n{font-size:12px;color:#475569;white-space:nowrap}'
    + '#kp-sref .bar button{font-size:12px;padding:3px 8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;cursor:pointer}'
    + '#kp-sref .b{flex:1;display:flex;min-height:0}#kp-sref nav{width:170px;flex-shrink:0;overflow:auto;border-right:1px solid #e2e8f0;padding:6px 0;background:#f8fafc}'
    + '#kp-sref nav a{display:block;padding:3px 10px;color:#1d4ed8;text-decoration:none;font-size:12.5px;cursor:pointer}#kp-sref nav a:hover{background:#e0e7ff}#kp-sref nav a.dim{color:#94a3b8}'
    + '#kp-sref .c{flex:1;overflow:auto;padding:8px 14px 20px}#kp-sref h3{font-size:14px;margin:14px 0 6px;color:#1e3a5f;border-bottom:1px solid #e2e8f0;padding-bottom:2px}'
    + '#kp-sref .e{padding:6px 0;border-bottom:1px dashed #e5e7eb}#kp-sref .k{font-weight:700;color:#1d4ed8;font-family:ui-monospace,Consolas,monospace}'
    + '#kp-sref .syn{font-family:ui-monospace,Consolas,monospace;font-size:12px;color:#334155;margin-left:8px;white-space:pre-wrap}#kp-sref .d{margin:2px 0;color:#374151}'
    + '#kp-sref pre{position:relative;margin:4px 0 0;padding:6px 8px;background:#f1f5f9;border-radius:6px;font:12px/1.4 ui-monospace,Consolas,monospace;white-space:pre-wrap}'
    + '#kp-sref pre button{position:absolute;top:3px;right:4px;font-size:11px;padding:1px 6px;border:1px solid #cbd5e1;border-radius:4px;background:#fff;cursor:pointer;opacity:.75}'
    + '#kp-sref .intro{color:#475569;margin:4px 0 6px}#kp-sref mark{background:#fde047;padding:0}#kp-sref mark.cur{background:#f97316;color:#fff}#kp-sref .none{color:#94a3b8;padding:20px 0}';

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function copy(text, btn) {
    var done = function () { if (btn) { btn.textContent = 'Copied'; setTimeout(function () { btn.textContent = 'Copy'; }, 1200); } };
    try { navigator.clipboard.writeText(text).then(done, function () { fallback(); }); } catch (e) { fallback(); }
    function fallback() { var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) { /* no clipboard */ } ta.remove(); done(); }
  }
  function open(kind) {
    kind = kind === 'HTFW' ? 'HTFW' : 'HTSW';
    var R = D[kind], old = document.getElementById('kp-sref');
    if (old) { if (old.getAttribute('data-kind') === kind) { old.querySelector('input').focus(); return; } old.remove(); }
    if (!document.getElementById('kp-sref-css')) { var st = document.createElement('style'); st.id = 'kp-sref-css'; st.textContent = CSS; document.head.appendChild(st); }
    var secs = R.sections.concat([tagSection(kind), { name: 'Example scripts', items: R.examples.map(function (x) { return { k: x.t, ex: x.s, example: true }; }) }]);
    var w = Math.min(860, window.innerWidth - 40), hgt = Math.min(640, window.innerHeight - 40), pos = null;
    try { pos = JSON.parse(localStorage.getItem('KUREAS_SCRIPTREF_pos') || 'null'); } catch (e) { pos = null; }
    var el = document.createElement('div'); el.id = 'kp-sref'; el.setAttribute('data-kind', kind);
    var L = pos && pos.w ? pos : { x: Math.max(10, window.innerWidth - w - 30), y: 60, w: w, h: hgt };
    L.x = Math.max(0, Math.min(L.x, window.innerWidth - 200)); L.y = Math.max(0, Math.min(L.y, window.innerHeight - 80));
    el.style.left = L.x + 'px'; el.style.top = L.y + 'px'; el.style.width = Math.min(L.w, window.innerWidth) + 'px'; el.style.height = Math.min(L.h, window.innerHeight) + 'px';
    var body = '';
    secs.forEach(function (s, si) {
      body += '<h3 id="kp-sref-s' + si + '" data-sec="' + si + '">' + esc(s.name) + '</h3>';
      s.items.forEach(function (it) {
        body += '<div class="e" data-sec="' + si + '"><div><span class="k">' + esc(it.k) + '</span>' + (it.syn ? '<span class="syn">' + esc(it.syn) + '</span>' : '') + '</div>'
          + (it.d ? '<div class="d">' + esc(it.d) + '</div>' : '') + (it.ex ? '<pre>' + esc(it.ex) + '<button type="button" data-copy="1">Copy</button></pre>' : '') + '</div>';
      });
    });
    el.innerHTML = '<div class="h"><b>' + esc(R.title) + '</b><button type="button" title="Close (Esc)" data-close="1">×</button></div>'
      + '<div class="bar"><input type="search" placeholder="Find a keyword, word or example…" aria-label="Find"><span class="n"></span><button type="button" data-prev="1" title="Previous match (Shift+Enter)">▲</button><button type="button" data-next="1" title="Next match (Enter)">▼</button></div>'
      + '<div class="b"><nav>' + secs.map(function (s, si) { return '<a data-go="' + si + '">' + esc(s.name) + '</a>'; }).join('') + '</nav><div class="c"><div class="intro">' + esc(R.intro) + '</div>' + body + '<div class="none" style="display:none">Nothing matches.</div></div></div>';
    document.body.appendChild(el);
    var c = el.querySelector('.c'), inp = el.querySelector('input'), cnt = el.querySelector('.n');
    var exText = {}; el.querySelectorAll('pre').forEach(function (p, i) { exText[i] = p.firstChild ? p.firstChild.textContent : ''; p.setAttribute('data-i', i); });
    var save = function () { try { localStorage.setItem('KUREAS_SCRIPTREF_pos', JSON.stringify({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight })); } catch (e) { /* no storage */ } };
    // move by the title bar
    el.querySelector('.h').addEventListener('mousedown', function (e) {
      if (e.target.closest('button')) return; e.preventDefault();
      var sx = e.clientX - el.offsetLeft, sy = e.clientY - el.offsetTop;
      var mv = function (ev) { el.style.left = Math.max(0, Math.min(window.innerWidth - 120, ev.clientX - sx)) + 'px'; el.style.top = Math.max(0, Math.min(window.innerHeight - 40, ev.clientY - sy)) + 'px'; };
      var up = function () { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); save(); };
      document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
    });
    el.addEventListener('mouseup', save);
    var close = function () { el.remove(); document.removeEventListener('keydown', onKey, true); };
    var onKey = function (e) { if (e.key === 'Escape' && document.getElementById('kp-sref') === el) { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    el.addEventListener('click', function (e) {
      var b = e.target.closest('button,a'); if (!b) return;
      if (b.getAttribute('data-close')) close();
      else if (b.getAttribute('data-copy')) { var p = b.closest('pre'); copy(exText[p.getAttribute('data-i')] || '', b); }
      else if (b.getAttribute('data-go') != null) { var h = el.querySelector('#kp-sref-s' + b.getAttribute('data-go')); if (h) c.scrollTop = h.offsetTop - c.offsetTop - 4; }
      else if (b.getAttribute('data-next')) step(1);
      else if (b.getAttribute('data-prev')) step(-1);
    });
    // find: entries that match stay, the words are marked, Enter steps through the marks
    var marks = [], cur = -1;
    var unmark = function () { el.querySelectorAll('.c mark').forEach(function (m) { var t = document.createTextNode(m.textContent); m.parentNode.replaceChild(t, m); }); el.querySelectorAll('.c .e, .c h3').forEach(function (n) { n.normalize(); }); };
    var markIn = function (node, q) {
      var walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, { acceptNode: function (n) { return n.parentNode.tagName === 'BUTTON' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } }), list = [], n;
      while ((n = walker.nextNode())) list.push(n);
      list.forEach(function (tn) {
        var s = tn.nodeValue, lo = s.toLowerCase(), i = lo.indexOf(q); if (i < 0) return;
        var frag = document.createDocumentFragment(), at = 0;
        while (i >= 0) { frag.appendChild(document.createTextNode(s.slice(at, i))); var m = document.createElement('mark'); m.textContent = s.slice(i, i + q.length); frag.appendChild(m); at = i + q.length; i = lo.indexOf(q, at); }
        frag.appendChild(document.createTextNode(s.slice(at))); tn.parentNode.replaceChild(frag, tn);
      });
    };
    var step = function (d) {
      if (!marks.length) return; if (cur >= 0 && marks[cur]) marks[cur].classList.remove('cur');
      cur = (cur + d + marks.length) % marks.length; marks[cur].classList.add('cur');
      var m = marks[cur], top = m.getBoundingClientRect().top - c.getBoundingClientRect().top + c.scrollTop; c.scrollTop = Math.max(0, top - c.clientHeight / 3);
      cnt.textContent = (cur + 1) + ' of ' + marks.length;
    };
    var find = function () {
      unmark(); var q = inp.value.trim().toLowerCase(); marks = []; cur = -1;
      var secHit = {};
      el.querySelectorAll('.c .e').forEach(function (e) { var hit = !q || e.textContent.replace(/Copy$/, '').toLowerCase().indexOf(q) >= 0; e.style.display = hit ? '' : 'none'; if (hit) secHit[e.getAttribute('data-sec')] = 1; });
      el.querySelectorAll('.c h3').forEach(function (h) { var s = h.getAttribute('data-sec'); h.style.display = !q || secHit[s] || h.textContent.toLowerCase().indexOf(q) >= 0 ? '' : 'none'; });
      el.querySelectorAll('nav a').forEach(function (a) { a.classList.toggle('dim', !!q && !secHit[a.getAttribute('data-go')]); });
      el.querySelector('.intro').style.display = q ? 'none' : '';
      el.querySelector('.none').style.display = q && !Object.keys(secHit).length ? '' : 'none';
      if (q) { el.querySelectorAll('.c .e').forEach(function (e) { if (e.style.display !== 'none') markIn(e, q); }); marks = Array.prototype.slice.call(el.querySelectorAll('.c mark')); }
      cnt.textContent = q ? (marks.length ? marks.length + ' match' + (marks.length === 1 ? '' : 'es') : 'no matches') : '';
      if (marks.length) step(1); else c.scrollTop = 0;
    };
    var tm = null; inp.addEventListener('input', function () { clearTimeout(tm); tm = setTimeout(find, 120); });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(tm); if (!marks.length) find(); else step(e.shiftKey ? -1 : 1); } });
    setTimeout(function () { inp.focus(); }, 0);
    return el;
  }
  return { open: open, data: D };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = KUREAS_HOWITWORKS;
/* KUREAS-HOWITWORKS END */
