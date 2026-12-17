'use strict';
/**
 * VS Code language intelligence for KUREAS HtSW (.htsw) and WISE (.wise) scripts:
 *   - Live Diagnostics (syntax, unknown SSCs, undefined [MODULE]s, @open QA lock blockers)
 *   - Hover cards showing SSC description, component type, failure modes, and evaluated probability
 *   - Autocomplete for SSC names, HtSW operators, and WISE commands
 *   - CodeLens actions ("Solve with KUREAS-QUANT", "Open Fault Tree", "Run WISE Evaluation")
 */
const { resolveCore } = require('./resolveCore');
const core = resolveCore();
const { resolveContextForFile, fmtProb } = require('./workspaceProvider');

function registerLanguageSupport(vscode, context, systemsProvider) {
  const diagCollection = vscode.languages.createDiagnosticCollection('kureas');
  context.subscriptions.push(diagCollection);

  const validateDocument = (doc) => {
    if (!doc) return;
    if (doc.languageId === 'kureas-htsw') {
      const { system } = resolveContextForFile(doc.uri.fsPath, systemsProvider.getProjects());
      const sscs = (system && system.sscsInSystem) || [];
      const res = core.validateHtsw(doc.getText(), sscs);
      const vsDiags = res.diagnostics.map((d) => {
        const line = Math.max(0, (d.line || 1) - 1);
        const col = Math.max(0, (d.column || 1) - 1);
        const lineText = doc.lineAt(Math.min(line, doc.lineCount - 1)).text;
        const range = new vscode.Range(line, col, line, Math.max(col + 1, lineText.length));
        const sev =
          d.severity === 'error' ? vscode.DiagnosticSeverity.Error
          : d.severity === 'warning' ? vscode.DiagnosticSeverity.Warning
          : vscode.DiagnosticSeverity.Information;
        const diag = new vscode.Diagnostic(range, d.message, sev);
        diag.source = 'KUREAS-HOWITWORKS';
        diag.code = d.code;
        return diag;
      });
      diagCollection.set(doc.uri, vsDiags);
      return;
    }

    if (doc.languageId === 'kureas-wise') {
      const vsDiags = [];
      try {
        core.KUREAS_WISE.parse(doc.getText());
      } catch (err) {
        const line = Math.max(0, (err && err.wiseLine ? err.wiseLine : 1) - 1);
        const lineText = doc.lineAt(Math.min(line, doc.lineCount - 1)).text;
        const diag = new vscode.Diagnostic(
          new vscode.Range(line, 0, line, Math.max(1, lineText.length)),
          err.message || String(err),
          vscode.DiagnosticSeverity.Error
        );
        diag.source = 'KUREAS-WISE';
        vsDiags.push(diag);
      }
      diagCollection.set(doc.uri, vsDiags);
    }
  };

  // Validate open docs & subscribe to edits
  for (const doc of vscode.workspace.textDocuments) validateDocument(doc);
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(validateDocument),
    vscode.workspace.onDidChangeTextDocument((e) => validateDocument(e.document)),
    vscode.workspace.onDidCloseTextDocument((doc) => diagCollection.delete(doc.uri))
  );

  // Hover provider on .htsw: shows SSC metadata + failure modes + evaluated probabilities
  context.subscriptions.push(
    vscode.languages.registerHoverProvider('kureas-htsw', {
      provideHover(document, position) {
        const wordRange = document.getWordRangeAtPosition(position, /[A-Za-z0-9_.:-]+/);
        if (!wordRange) return null;
        const word = document.getText(wordRange);
        const { project, system } = resolveContextForFile(document.uri.fsPath, systemsProvider.getProjects());
        if (!system) return null;
        const ssc = (system.sscsInSystem || []).find((s) => s.name === word);
        if (!ssc) return null;

        // Compute exact failure mode probabilities via KUREAS-HOWITWORKS
        let bed = {};
        try {
          const solved = core.solveSystem(project, system.id, { includeImportance: false, maxCutSets: 1 });
          for (const ev of solved.basicEvents) bed[ev.display] = ev.probability;
        } catch {}

        const md = new vscode.MarkdownString();
        md.appendMarkdown(`### SSC: \`${ssc.name}\`\n`);
        if (ssc.description) md.appendMarkdown(`${ssc.description}\n\n`);
        md.appendMarkdown(`- **Type:** ${ssc.type || ssc.sscType || 'N/A'} (${ssc.componentType || 'N/A'})\n`);
        if (Array.isArray(ssc.failureModes) && ssc.failureModes.length > 0) {
          md.appendMarkdown(`\n**Failure Modes:**\n`);
          for (const fm of ssc.failureModes) {
            const mName = fm.mode || fm.name || 'Failure';
            const probKey = `${ssc.name}:${mName.replace(/\s+/g, '_')}`;
            const altKey = `${ssc.name}:${mName}`;
            const p = bed[probKey] ?? bed[altKey] ?? (fm.data && fm.data.mean);
            md.appendMarkdown(`- \`${mName}\` - prob: **${fmtProb(Number(p))}** (${fm.probabilityType || 'numeric'})\n`);
          }
        }
        return new vscode.Hover(md, wordRange);
      },
    })
  );

  // Completion provider for .htsw (real SSCs + keywords)
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider('kureas-htsw', {
      provideCompletionItems(document) {
        const items = [];
        const { system } = resolveContextForFile(document.uri.fsPath, systemsProvider.getProjects());
        for (const ssc of ((system && system.sscsInSystem) || [])) {
          const ci = new vscode.CompletionItem(ssc.name, vscode.CompletionItemKind.Variable);
          ci.detail = ssc.componentType || ssc.type || 'SSC';
          ci.documentation = ssc.description || '';
          items.push(ci);
        }
        for (const kw of ['SYSTEM WORKS =', 'COMBINE(', 'ALLWORK(', 'ANYWORK(', 'AND', 'OR', 'NOT', 'UNLESS', 'WHEN', 'RELIES ON', 'SUBSYS', 'CCFMODEL(', '@assumption { }', '@open { }', '@source { }']) {
          const ci = new vscode.CompletionItem(kw, vscode.CompletionItemKind.Keyword);
          ci.detail = 'KUREAS HtSW';
          items.push(ci);
        }
        return items;
      },
    })
  );

  // Completion provider for .wise (real system acronyms, SSCs, and WISE keywords)
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider('kureas-wise', {
      provideCompletionItems(document) {
        const items = [];
        const { project } = resolveContextForFile(document.uri.fsPath, systemsProvider.getProjects());
        if (project) {
          for (const sys of (project.systems || [])) {
            const label = sys.acronym || sys.name;
            const ci = new vscode.CompletionItem(label, vscode.CompletionItemKind.Module);
            ci.detail = `System: ${sys.name}`;
            items.push(ci);
            for (const ssc of (sys.sscsInSystem || [])) {
              const sci = new vscode.CompletionItem(ssc.name, vscode.CompletionItemKind.Variable);
              sci.detail = `SSC in ${label}`;
              items.push(sci);
            }
          }
        }
        for (const kw of ['EVALUATION "" SEED 1;', 'LET R0 = SOLVE SYSTEM ', 'WITH IMPORTANCE', 'WITH UNCERTAINTY', 'CASE "" {\n  FAIL ;\n  LET R1 = SOLVE SYSTEM ;\n}', 'PRINT ', 'TABLE ', 'PREVENT ', 'SCALE ', 'SET ']) {
          const ci = new vscode.CompletionItem(kw, vscode.CompletionItemKind.Keyword);
          ci.detail = 'KUREAS WISE';
          items.push(ci);
        }
        return items;
      },
    })
  );

  // CodeLens for .htsw and .wise
  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider('kureas-htsw', {
      provideCodeLenses(document) {
        const lenses = [];
        for (let i = 0; i < document.lineCount; i++) {
          if (/SYSTEM\s+WORKS\s*=/i.test(document.lineAt(i).text)) {
            const range = new vscode.Range(i, 0, i, 0);
            lenses.push(
              new vscode.CodeLens(range, {
                title: '$(play) Solve with KUREAS-QUANT',
                command: 'kureas.solveActive',
                arguments: [document.uri],
              }),
              new vscode.CodeLens(range, {
                title: '$(type-hierarchy-sub) Open Fault Tree & Reliability Designer',
                command: 'kureas.openFaultTree',
                arguments: [document.uri],
              })
            );
            break;
          }
        }
        return lenses;
      },
    })
  );

  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider('kureas-wise', {
      provideCodeLenses(document) {
        const lenses = [];
        for (let i = 0; i < document.lineCount; i++) {
          if (/^\s*EVALUATION\b/i.test(document.lineAt(i).text)) {
            const range = new vscode.Range(i, 0, i, 0);
            lenses.push(
              new vscode.CodeLens(range, {
                title: '$(run-all) Run WISE Evaluation (KUREAS-WISE)',
                command: 'kureas.runWiseScript',
                arguments: [document.uri],
              })
            );
            break;
          }
        }
        return lenses;
      },
    })
  );
}

module.exports = { registerLanguageSupport };
