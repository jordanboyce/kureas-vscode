'use strict';
const vscode = require('vscode');
const path = require('node:path');
const fs = require('node:fs');
const { resolveCore, resolveMcpServerPath } = require('./resolveCore');
const core = resolveCore();
const {
  createSystemsTreeProvider,
  createCutSetsTreeProvider,
  resolveContextForFile,
  fmtProb,
} = require('./workspaceProvider');
const { registerLanguageSupport } = require('./languageSupport');
const { openFaultTreePanel } = require('./faultTreePanel');

function activate(context) {
  const output = vscode.window.createOutputChannel('KUREAS PRA');
  context.subscriptions.push(output);

  const systemsProvider = createSystemsTreeProvider(vscode);
  const cutSetsProvider = createCutSetsTreeProvider(vscode);

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider('kureas.systemsView', systemsProvider),
    vscode.window.registerTreeDataProvider('kureas.cutSetsView', cutSetsProvider)
  );

  registerLanguageSupport(vscode, context, systemsProvider);

  // Auto-sync .htsw edits back into model/SYS/systems/*.json on save (respects qa.locked!)
  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (doc.languageId !== 'kureas-htsw') return;
      const projects = systemsProvider.getProjects();
      const ctx = resolveContextForFile(doc.uri.fsPath, projects);
      if (!ctx.project || ctx.project.kind !== 'KNOW_PROJECT_DIR' || !ctx.system) return;
      try {
        const res = core.updateSystemHtsw(ctx.project.sourcePath, ctx.system.id, doc.getText(), {
          dryRun: false,
          actor: { psn: 'VSCODE', name: 'VS Code Editor', initials: 'VS' },
        });
        if (res.applied) {
          systemsProvider.reload();
          const q0 = fmtProb(res.impact.before.probability);
          const q1 = fmtProb(res.impact.after.probability);
          vscode.window.setStatusBarMessage(
            `KUREAS synced ${ctx.system.acronym || ctx.system.name}: Q ${q0} -> ${q1} (${res.impact.after.totalCutSets} cut sets)`,
            6000
          );
          output.appendLine(`[SYNC] ${doc.uri.fsPath} -> model/SYS/systems (${q0} -> ${q1})`);
        } else if (res.error) {
          vscode.window.showWarningMessage(`KUREAS HtSW sync skipped: ${res.error}`);
        }
      } catch (err) {
        vscode.window.showErrorMessage(`KUREAS HtSW sync blocked: ${err.message}`);
      }
    })
  );

  // Helper: pick or infer (project, system) from command arg or active editor
  async function pickTarget(arg) {
    if (arg && arg._project && arg._system) {
      return { project: arg._project, system: arg._system };
    }
    if (arg && arg.project && arg.system) {
      return { project: arg.project, system: arg.system };
    }
    const projects = systemsProvider.getProjects().length
      ? systemsProvider.getProjects()
      : systemsProvider.reload();

    const activePath = arg && arg.fsPath
      ? arg.fsPath
      : (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document.uri.fsPath);

    if (activePath) {
      const ctx = resolveContextForFile(activePath, projects);
      if (ctx.project && ctx.system) return ctx;
    }

    const choices = [];
    for (const p of projects) {
      for (const s of (p.systems || [])) {
        choices.push({
          label: `${s.acronym || s.name}`,
          description: `${p.name} (${(s.sscsInSystem || []).length} SSCs)`,
          project: p,
          system: s,
        });
      }
    }
    if (choices.length === 0) {
      vscode.window.showWarningMessage('No KUREAS systems found in this workspace.');
      return null;
    }
    if (choices.length === 1) return { project: choices[0].project, system: choices[0].system };
    const picked = await vscode.window.showQuickPick(choices, { placeHolder: 'Select a KUREAS system' });
    return picked ? { project: picked.project, system: picked.system } : null;
  }

  // Commands
  context.subscriptions.push(
    vscode.commands.registerCommand('kureas.refreshExplorer', () => {
      systemsProvider.reload();
    }),

    vscode.commands.registerCommand('kureas.openFaultTree', async (arg) => {
      if (arg && arg.project && arg.jadesFaultTree) {
        try {
          const { solved } = openFaultTreePanel(
            vscode,
            context.extensionUri,
            arg.project,
            arg.jadesFaultTree,
            (res) => cutSetsProvider.update(res)
          );
          output.appendLine(`[JADES FT] ${solved.system.acronym}: Q=${fmtProb(solved.probability.value)}, ${solved.totalCutSets} cut sets`);
        } catch (err) {
          vscode.window.showErrorMessage(`Failed to solve JADES fault tree: ${err.message}`);
        }
        return;
      }
      const target = await pickTarget(arg);
      if (!target) return;
      try {
        const { solved } = openFaultTreePanel(
          vscode,
          context.extensionUri,
          target.project,
          target.system.id,
          (res) => cutSetsProvider.update(res)
        );
        output.appendLine(
          `[SOLVE] ${solved.system.name}: Q=${fmtProb(solved.probability.value)} (MCUB=${fmtProb(solved.probability.mcub)}), ${solved.totalCutSets} cut sets`
        );
      } catch (err) {
        vscode.window.showErrorMessage(`Failed to solve system: ${err.message}`);
      }
    }),

    vscode.commands.registerCommand('kureas.solveActive', async (arg) => {
      if (arg && arg.project && arg.jadesEndState) {
        try {
          const es = core.solveJadesEndState(arg.project, arg.jadesEndState);
          output.show(true);
          output.appendLine('='.repeat(64));
          output.appendLine(`JADES v${es.engine.jades} | ${es.project} | End State: ${es.endState}`);
          output.appendLine(`  Value: ${fmtProb(es.quant.value)} | MCUB: ${fmtProb(es.quant.mcub)} | Sequences: ${es.sequenceCount} | Cut Sets: ${es.totalCutSets}`);
          for (const [i, cs] of es.cutSets.slice(0, 8).entries()) {
            output.appendLine(`    #${i + 1} p=${fmtProb(cs.probability)} (${cs.contributionPct != null ? cs.contributionPct.toFixed(1) + '%' : ''}) : ${cs.events.map((e) => (e.complement ? '/' : '') + e.display).join(' * ')}`);
          }
          vscode.window.showInformationMessage(`JADES End State ${es.endState}: ${fmtProb(es.quant.value)} (${es.totalCutSets} cut sets across ${es.sequenceCount} sequences)`);
        } catch (err) {
          vscode.window.showErrorMessage(`JADES end-state solve failed: ${err.message}`);
        }
        return;
      }
      const target = await pickTarget(arg);
      if (!target) return;
      try {
        const solved = core.solveSystem(target.project, target.system.id);
        cutSetsProvider.update(solved);
        output.show(true);
        output.appendLine('='.repeat(64));
        output.appendLine(`KUREAS-QUANT v${solved.engine.quant} | ${solved.system.name}`);
        output.appendLine(`  Exact (${solved.probability.exactMethod || solved.probability.method}): ${fmtProb(solved.probability.exact ?? solved.probability.value)}`);
        output.appendLine(`  MCUB: ${fmtProb(solved.probability.mcub)} | Cut Sets: ${solved.totalCutSets}`);
        output.appendLine('  Top 5 Cut Sets:');
        for (const [i, cs] of solved.cutSets.slice(0, 5).entries()) {
          output.appendLine(`    #${i + 1} p=${fmtProb(cs.probability)} (${cs.contributionPct != null ? cs.contributionPct.toFixed(1) + '%' : ''}) : ${cs.events.map((e) => e.display).join(' * ')}`);
        }
        vscode.window.showInformationMessage(
          `${solved.system.acronym || solved.system.name}: Q = ${fmtProb(solved.probability.value)} (${solved.totalCutSets} cut sets)`
        );
      } catch (err) {
        vscode.window.showErrorMessage(`KUREAS solve failed: ${err.message}`);
      }
    }),

    vscode.commands.registerCommand('kureas.runWiseScript', async (uriArg) => {
      const editor = vscode.window.activeTextEditor;
      const doc = uriArg ? await vscode.workspace.openTextDocument(uriArg) : (editor && editor.document);
      if (!doc) {
        vscode.window.showWarningMessage('Open a .wise script to run a WISE evaluation.');
        return;
      }
      const projects = systemsProvider.getProjects().length ? systemsProvider.getProjects() : systemsProvider.reload();
      const { project } = resolveContextForFile(doc.uri.fsPath, projects);
      if (!project) {
        vscode.window.showWarningMessage('No KUREAS project found in workspace for WISE evaluation.');
        return;
      }
      try {
        const res = await core.runWiseScript(project, doc.getText());
        const reportDoc = await vscode.workspace.openTextDocument({
          language: 'markdown',
          content: res.markdown,
        });
        await vscode.window.showTextDocument(reportDoc, { viewColumn: vscode.ViewColumn.Beside, preview: true });
        if (res.error) {
          vscode.window.showErrorMessage(`WISE error (line ${res.error.line}): ${res.error.message}`);
        }
      } catch (err) {
        vscode.window.showErrorMessage(`WISE run failed: ${err.message}`);
      }
    }),

    vscode.commands.registerCommand('kureas.unpackProject', async () => {
      const picked = await vscode.window.showOpenDialog({
        canSelectMany: false,
        filters: { 'KUREAS Project': ['KNOW_PROJECT', 'zip'] },
        openLabel: 'Select .KNOW_PROJECT to unpack',
      });
      if (!picked || !picked[0]) return;
      const destPicked = await vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        openLabel: 'Select target workspace folder',
      });
      if (!destPicked || !destPicked[0]) return;

      const info = core.unpackKnowProject(picked[0].fsPath, destPicked[0].fsPath);
      systemsProvider.reload();
      vscode.window.showInformationMessage(
        `Unpacked "${info.projectName}" (${info.writtenFiles} files, ${info.htswFiles.length} .htsw scripts) into ${info.targetDir}`
      );
    }),

    vscode.commands.registerCommand('kureas.packProject', async () => {
      const folders = vscode.workspace.workspaceFolders;
      if (!folders || !folders[0]) return;
      const root = folders[0].uri.fsPath;
      if (!fs.existsSync(path.join(root, 'manifest.json'))) {
        vscode.window.showWarningMessage('Current workspace root does not contain a KUREAS manifest.json.');
        return;
      }
      const saveUri = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(path.join(root, `${path.basename(root)}.KNOW_PROJECT`)),
        filters: { 'KUREAS Project': ['KNOW_PROJECT'] },
      });
      if (!saveUri) return;
      const info = core.packKnowProject(root, saveUri.fsPath);
      vscode.window.showInformationMessage(`Packed ${info.entryCount} entries to ${info.outZipPath}`);
    }),

    vscode.commands.registerCommand('kureas.exportSaphire', async (arg) => {
      const target = await pickTarget(arg);
      if (!target) return;
      const mard = core.exportSaphireMard(target.project, target.system.id);
      for (const [, content] of Object.entries(mard.files)) {
        const doc = await vscode.workspace.openTextDocument({ language: 'kureas-saphire', content });
        await vscode.window.showTextDocument(doc, { preview: false });
      }
    })
  );

  // Register MCP Server Definition Provider (VS Code 1.99+ Copilot Agent Mode & MCP clients)
  if (vscode.lm && typeof vscode.lm.registerMcpServerDefinitionProvider === 'function' && vscode.McpStdioServerDefinition) {
    const mcpServerScript = resolveMcpServerPath(context.extensionPath);
    if (fs.existsSync(mcpServerScript)) {
      context.subscriptions.push(
        vscode.lm.registerMcpServerDefinitionProvider('kureas.mcpServerProvider', {
          provideMcpServerDefinitions() {
            const ws = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0]
              ? vscode.workspace.workspaceFolders[0].uri.fsPath
              : '';
            const args = [mcpServerScript];
            if (ws) args.push('--workspace', ws);
            return [
              new vscode.McpStdioServerDefinition(
                'KUREAS PRA Engines',
                process.execPath,
                args
              ),
            ];
          },
        })
      );
      output.appendLine(`[MCP] Registered kureas-mcp server definition (${mcpServerScript})`);
    }
  }

  // Register @kureas Chat Participant (VS Code Chat API)
  if (vscode.chat && typeof vscode.chat.createChatParticipant === 'function') {
    const participant = vscode.chat.createChatParticipant('kureas.assistant', async (request, _chatCtx, stream) => {
      const projects = systemsProvider.getProjects().length ? systemsProvider.getProjects() : systemsProvider.reload();
      if (projects.length === 0) {
        stream.markdown('No KUREAS project found in the active workspace. Unpack a `.KNOW_PROJECT` or open a folder containing `.KNOW_SYS` files.');
        return;
      }
      const proj = projects[0];
      const cmd = request.command || 'inspect';
      const prompt = (request.prompt || '').trim();

      try {
        if (cmd === 'inspect') {
          const s = core.summarizeProject(proj);
          stream.markdown(`### ${s.name}\n- **Systems:** ${s.counts.systems} (${s.counts.totalSscs} SSCs)\n- **Hazards:** ${s.counts.hazards} | **BAYES:** ${s.counts.bayesComponents} | **SEQ:** ${s.counts.sequences}\n\n`);
          for (const sys of s.systems) {
            stream.markdown(`- \`${sys.acronym || sys.id}\` - ${sys.name} (${sys.sscCount} SSCs)\n`);
          }
          return;
        }

        if (cmd === 'solve') {
          const solved = core.solveSystem(proj, prompt || undefined);
          cutSetsProvider.update(solved);
          stream.markdown(
            `### Solved \`${solved.system.acronym || solved.system.name}\` (KUREAS-QUANT v${solved.engine.quant})\n` +
            `- **Exact (${solved.probability.exactMethod || solved.probability.method}):** \`${fmtProb(solved.probability.exact ?? solved.probability.value)}\`\n` +
            `- **MCUB:** \`${fmtProb(solved.probability.mcub)}\`\n` +
            `- **Minimal Cut Sets:** ${solved.totalCutSets}\n\n` +
            `| # | Probability | % | Cut Set |\n|---|---|---|---|\n` +
            solved.cutSets.slice(0, 8).map((c, i) => `| ${i + 1} | \`${fmtProb(c.probability)}\` | ${c.contributionPct != null ? c.contributionPct.toFixed(1) + '%' : ''} | \`${c.events.map((e) => e.display).join(' * ')}\` |`).join('\n')
          );
          return;
        }

        if (cmd === 'whatif') {
          const m = prompt.match(/^(\S+)\s+fail\s+(\S+)$/i) || prompt.match(/^fail\s+(\S+)$/i);
          const sysRef = m && m.length === 3 ? m[1] : undefined;
          const failTarget = m ? m[m.length - 1] : prompt;
          if (!failTarget) {
            stream.markdown('Usage: `@kureas /whatif ECWS_M1 fail MDP-A_M1`');
            return;
          }
          const wi = core.runWhatIf(proj, sysRef, { failSscs: [failTarget] });
          stream.markdown(
            `### What-If: Fail \`${failTarget}\` in \`${wi.system}\`\n` +
            `- **Baseline Q:** \`${fmtProb(wi.baseline.probability.value)}\`\n` +
            `- **Scenario Q:** \`${fmtProb(wi.scenario.probability.value)}\`\n` +
            `- **Risk Ratio:** **${wi.ratio != null ? wi.ratio.toFixed(2) + 'x' : 'N/A'}**\n`
          );
          return;
        }

        if (cmd === 'uncertainty') {
          const u = core.runUncertainty(proj, prompt || undefined, { trials: 2000, seed: 42 });
          stream.markdown(
            `### Uncertainty (${u.trials} Monte Carlo trials, seed ${u.seed}) - \`${u.system.acronym || u.system.name}\`\n` +
            `| Point | Mean | P05 | Median (P50) | P95 | SD |\n|---|---|---|---|---|---|\n` +
            `| \`${fmtProb(u.point)}\` | \`${fmtProb(u.mean)}\` | \`${fmtProb(u.p05)}\` | \`${fmtProb(u.p50)}\` | \`${fmtProb(u.p95)}\` | \`${fmtProb(u.sd)}\` |\n`
          );
          return;
        }
      } catch (err) {
        stream.markdown(`Error: ${err.message}`);
      }
    });
    context.subscriptions.push(participant);
  }

  output.appendLine('KUREAS PRA Workbench activated.');
}

function deactivate() {}

module.exports = { activate, deactivate };
