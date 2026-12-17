'use strict';
/**
 * HtSW ("How the System Works") text <-> token array utilities and diagnostics.
 * Bridges KUREAS's token-based systemLogic JSON with human- and Git-friendly .htsw source files.
 */
const { KUREAS_HOWITWORKS } = require('./engines');

const KEYWORDS_MULTI = [
  'SYSTEM WORKS =',
  'RELIES ON',
  'IS TRUE',
  'IS FALSE',
  'ARE NOT IN',
  'ARE IN',
  'REQUIRES',
];

const KEYWORDS_SINGLE = new Set([
  'AND', 'OR', 'NOT', 'COMBINE', 'ALLWORK', 'ANYWORK', 'WORKS', 'FAILS',
  'UNLESS', 'WHEN', 'IF', 'THEN', 'ELSE', 'SUBSYS', 'CCFMODEL', 'SEISMIC',
  'FIRE', 'FLOOD', 'SPRAY', 'FAIL', 'SET', 'TRUE', 'FALSE', 'OF', 'IN',
]);

/**
 * Format a KUREAS systemLogic token array into clean, readable .htsw text.
 * @param {Array<{type: string, value: string}>} tokens
 * @returns {string}
 */
function tokensToHtswText(tokens) {
  if (!Array.isArray(tokens) || tokens.length === 0) return '';
  const lines = [];
  let current = [];

  const flush = (suffix = '') => {
    if (current.length === 0) return;
    const joined = formatLineTokens(current) + suffix;
    if (joined.trim().length > 0) {
      lines.push(joined.trimEnd());
    }
    current = [];
  };

  for (const tok of tokens) {
    if (!tok || tok.value === undefined) continue;
    const t = tok.type;
    const v = String(tok.value);
    if (t === 'eol') {
      flush(v === ';' ? ';' : '');
      continue;
    }
    if (t === 'comment' || t === 'knowledge') {
      if (current.length) flush('');
      lines.push(v);
      continue;
    }
    if (t === 'module_def') {
      if (current.length) flush('');
      current.push({ type: 'module_def', value: `[${v}] =` });
      continue;
    }
    if (t === 'variable') {
      if (current.length) flush('');
      current.push({ type: 'variable', value: `${v} =` });
      continue;
    }
    if (t === 'module' || t === 'module_ref') {
      current.push({ type: 'module', value: v.startsWith('[') ? v : `[${v}]` });
      continue;
    }
    current.push({ type: t, value: v });
  }
  if (current.length) flush('');
  return lines.join('\n') + '\n';
}

function formatLineTokens(lineTokens) {
  let out = '';
  for (let i = 0; i < lineTokens.length; i++) {
    const tok = lineTokens[i];
    const prev = i > 0 ? lineTokens[i - 1] : null;
    const v = tok.value;
    if (v === ',' || v === ')') {
      out += v;
    } else if (v === '(') {
      if (prev && !['COMBINE', 'ALLWORK', 'ANYWORK', 'CCFMODEL', 'SUBSYS'].includes(prev.value) && prev.value !== '(') {
        out += ' ';
      }
      out += '(';
    } else {
      if (out.length > 0 && !out.endsWith('(') && !out.endsWith(' ')) {
        out += ' ';
      }
      out += v;
    }
  }
  return out;
}

/**
 * Parse readable .htsw text back into KUREAS systemLogic tokens.
 * Recognizes module definitions `[NAME] = ...;`, `SYSTEM WORKS = ...;`,
 * comments (`# ...` or `// ...`), knowledge tags (`@assumption { ... }`),
 * SSC references, numbers, and keywords.
 *
 * @param {string} text
 * @param {Set<string>|string[]} [knownSscs]
 * @returns {Array<{type: string, value: string, deletable?: boolean, line?: number}>}
 */
function htswTextToTokens(text, knownSscs) {
  const sscSet = new Set(Array.isArray(knownSscs) ? knownSscs : knownSscs || []);
  const tokens = [];
  const rawLines = String(text || '').split(/\r?\n/);

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
    const lineNo = lineIdx + 1;
    const raw = rawLines[lineIdx];
    const trimmed = raw.trim();
    if (!trimmed) continue;

    // Comments and knowledge tags
    if (trimmed.startsWith('#') || trimmed.startsWith('//')) {
      tokens.push({ type: 'comment', value: trimmed, deletable: true, line: lineNo });
      continue;
    }
    if (trimmed.startsWith('@')) {
      tokens.push({ type: 'knowledge', value: trimmed, deletable: true, line: lineNo });
      continue;
    }

    // Strip trailing inline comment outside quotes
    let work = trimmed;
    const hashIdx = work.indexOf('#');
    if (hashIdx >= 0) work = work.slice(0, hashIdx).trim();
    if (!work) continue;

    // Module definition: [NAME] = ...
    const modDefMatch = work.match(/^\[([^\]]+)\]\s*=\s*(.*)$/);
    if (modDefMatch) {
      tokens.push({ type: 'module_def', value: modDefMatch[1].trim(), deletable: true, line: lineNo });
      work = modDefMatch[2].trim();
    }

    let pos = 0;
    while (pos < work.length) {
      if (/\s/.test(work[pos])) { pos++; continue; }

      // Semicolon -> eol
      if (work[pos] === ';') {
        tokens.push({ type: 'eol', value: ';', deletable: true, line: lineNo });
        pos++;
        continue;
      }

      // Punctuation
      if ('(),'.includes(work[pos])) {
        tokens.push({ type: 'keyword', value: work[pos], deletable: true, line: lineNo });
        pos++;
        continue;
      }

      // Bracketed module reference [MOD]
      if (work[pos] === '[') {
        const end = work.indexOf(']', pos + 1);
        if (end > pos) {
          tokens.push({ type: 'module', value: work.slice(pos + 1, end).trim(), deletable: true, line: lineNo });
          pos = end + 1;
          continue;
        }
      }

      // Multi-word keywords
      const rest = work.slice(pos);
      const restUpper = rest.toUpperCase();
      let matchedMulti = null;
      for (const kw of KEYWORDS_MULTI) {
        if (restUpper.startsWith(kw)) {
          const after = rest[kw.length];
          if (!after || /[\s(;,)]/.test(after)) {
            matchedMulti = kw;
            break;
          }
        }
      }
      if (matchedMulti) {
        tokens.push({
          type: 'keyword',
          value: matchedMulti,
          deletable: matchedMulti !== 'SYSTEM WORKS =',
          line: lineNo,
        });
        pos += matchedMulti.length;
        continue;
      }

      // Word / identifier / number / SSC.failureMode
      const mWord = rest.match(/^[^\s(),;[\]]+/);
      if (mWord) {
        const word = mWord[0];
        const up = word.toUpperCase();
        if (/^[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/.test(word)) {
          tokens.push({ type: 'number', value: word, deletable: true, line: lineNo });
        } else if (KEYWORDS_SINGLE.has(up)) {
          tokens.push({ type: 'keyword', value: up, deletable: true, line: lineNo });
        } else if (sscSet.size === 0 || sscSet.has(word) || word.includes(':')) {
          tokens.push({ type: 'ssc', value: word, deletable: true, line: lineNo });
        } else {
          tokens.push({ type: 'ssc', value: word, deletable: true, line: lineNo });
        }
        pos += word.length;
        continue;
      }
      pos++;
    }

    // Ensure statement terminator if line had tokens and didn't end with ;
    const last = tokens[tokens.length - 1];
    if (last && last.type !== 'eol' && last.type !== 'comment' && last.type !== 'knowledge') {
      // Allow multi-line expressions only when unbalanced parens or trailing operator
      const openCount = tokens.filter((t) => t.value === '(').length;
      const closeCount = tokens.filter((t) => t.value === ')').length;
      if (openCount === closeCount && !['AND', 'OR', 'SYSTEM WORKS ='].includes(last.value)) {
        tokens.push({ type: 'eol', value: ';', deletable: true, line: lineNo });
      }
    }
  }

  return tokens;
}

/**
 * Validate an HtSW script against known SSCs and run KUREAS_HOWITWORKS knowledge-tag inspection.
 * Returns structured diagnostics suitable for VS Code Diagnostics or MCP tool responses.
 */
function validateHtsw(text, sscs = [], modules = []) {
  const diagnostics = [];
  const lines = String(text || '').split(/\r?\n/);
  const knownSscNames = new Set((sscs || []).map((s) => s.name));
  const definedModules = new Set(modules || []);

  // Pass 1: collect module definitions in the script
  for (const line of lines) {
    const m = line.trim().match(/^\[([^\]]+)\]\s*=/);
    if (m) definedModules.add(m[1].trim());
  }

  // Pass 2: parenthesis balance, SYSTEM WORKS presence, unknown SSC/module refs
  let hasSystemWorks = false;
  let parenDepth = 0;
  let lastOpenLine = 1;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//') || trimmed.startsWith('@')) {
      continue;
    }

    if (/SYSTEM\s+WORKS\s*=/i.test(trimmed)) hasSystemWorks = true;

    for (let c = 0; c < raw.length; c++) {
      if (raw[c] === '#') break;
      if (raw[c] === '(') { parenDepth++; lastOpenLine = lineNo; }
      else if (raw[c] === ')') {
        parenDepth--;
        if (parenDepth < 0) {
          diagnostics.push({
            severity: 'error',
            line: lineNo,
            column: c + 1,
            code: 'htsw-unmatched-paren',
            message: 'Unmatched closing parenthesis ")"',
          });
          parenDepth = 0;
        }
      }
    }

    // Check module references
    const codeOnly = trimmed.replace(/^\[[^\]]+\]\s*=/, '').replace(/#.*$/, '');
    let modMatch;
    const modRe = /\[([^\]]+)\]/g;
    while ((modMatch = modRe.exec(codeOnly)) !== null) {
      const mName = modMatch[1].trim();
      if (!definedModules.has(mName)) {
        const col = raw.indexOf(`[${mName}]`) + 1;
        diagnostics.push({
          severity: 'warning',
          line: lineNo,
          column: Math.max(1, col),
          code: 'htsw-unknown-module',
          message: `Module [${mName}] is not defined in this script`,
        });
      }
    }

    // Check SSC references if we have a known SSC list
    if (knownSscNames.size > 0) {
      const tokens = htswTextToTokens(raw);
      for (const tok of tokens) {
        if (tok.type === 'ssc') {
          const baseName = tok.value.split(':')[0];
          if (!knownSscNames.has(baseName) && !definedModules.has(baseName)) {
            const col = raw.indexOf(tok.value) + 1;
            diagnostics.push({
              severity: 'warning',
              line: lineNo,
              column: Math.max(1, col),
              code: 'htsw-unknown-ssc',
              message: `Unknown SSC "${tok.value}" (not found in system SSC list)`,
            });
          }
        }
      }
    }
  }

  if (parenDepth > 0) {
    diagnostics.push({
      severity: 'error',
      line: lastOpenLine,
      column: 1,
      code: 'htsw-unclosed-paren',
      message: `${parenDepth} unclosed opening parenthesis "("`,
    });
  }

  if (!hasSystemWorks && String(text || '').trim().length > 0) {
    diagnostics.push({
      severity: 'warning',
      line: 1,
      column: 1,
      code: 'htsw-missing-system-works',
      message: 'Script does not contain a "SYSTEM WORKS =" top-level statement',
    });
  }

  // Pass 3: KUREAS_HOWITWORKS knowledge tags (@open blocks QA locking!)
  let knowledgeTags = [];
  if (KUREAS_HOWITWORKS.knowledge && typeof KUREAS_HOWITWORKS.knowledge.parseKnowledgeTags === 'function') {
    const parsed = KUREAS_HOWITWORKS.knowledge.parseKnowledgeTags(text || '');
    knowledgeTags = parsed.tags || [];
  }
  // Also catch standalone @open { ... } lines written outside comment blocks
  for (let i = 0; i < lines.length; i++) {
    const mOpen = lines[i].match(/@open\b(?:\s*\{([^}]*)\}|\s+(.*))?/i);
    if (mOpen && !knowledgeTags.some((t) => t.tag === 'open' && t.line === i + 1)) {
      knowledgeTags.push({ tag: 'open', line: i + 1, text: (mOpen[1] || mOpen[2] || '').trim() });
    }
  }
  for (const tag of knowledgeTags) {
    if (tag.tag === 'open') {
      diagnostics.push({
        severity: 'info',
        line: tag.line || 1,
        column: 1,
        code: 'kureas-qa-open',
        message: `Open QA item (@open) blocks QA verification lock: ${tag.text || ''}`,
      });
    }
  }

  return {
    valid: diagnostics.every((d) => d.severity !== 'error'),
    diagnostics,
    knowledgeTags,
    modules: [...definedModules],
  };
}

module.exports = {
  tokensToHtswText,
  htswTextToTokens,
  validateHtsw,
  KEYWORDS_MULTI,
  KEYWORDS_SINGLE,
};
