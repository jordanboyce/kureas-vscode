# KUREAS + JADES for Visual Studio Code

**Let VS Code do the heavy lifting.**

A zero-dependency, 100% offline **Visual Studio Code extension and Model Context Protocol (MCP) workbench** built directly on top of the verbatim MIT-licensed [KUREAS](https://github.com/curtlsmith/KUREAS) and **JADES** calculation, compilation, and SAPHIRE file-format engines (by Curtis Lee Smith and Aalo Atomics, Inc.).

Zero math is rewritten. Instead of rebuilding a workspace filesystem, text editor, version control, and AI chat proxy inside a browser HTML file, this workbench plugs the verbatim KUREAS and JADES engines into VS Code, Git, and standard MCP tooling.

![KUREAS Fault Tree with CCF Path Tracing](docs/screenshots/02-ccf-cutset-trace.png)

---

## Highlights

- **Verbatim KUREAS & JADES engines (100% offline, SHA-256 verified):**
  - `kureas-quant` v1.3.0 (logic BDD + MCUB solver, minimal cut sets, CCF, importance measures, Monte Carlo uncertainty)
  - `kureas-howitworks` v0.13.0 (HtSW / HtFW compilers and QA knowledge tags)
  - `kureas-wise` (What-If Script Environment with hashed SQA Evaluation Records)
  - `kureas-saphire` v0.7.2 (SAPHIRE MAR-D export)
  - `jades/engine`, `jades/rules`, `jades/mard` v0.3.44 (full SAPHIRE MAR-D fault tree, event tree, and end-state solver supporting projects like `JADES-DEMO.zip` and `G-PWR`)
  - Built-in generic reliability database (`Three_Generic_Data_Sources.relDB`: EGG-SSRE-8875, NUREG-CR-5500, NRC-INL 2020)
- **Git-native PRA workspaces:** Unpack `.KNOW_PROJECT` into normal JSON + `.htsw` files for line-by-line Git diffs, PR reviews, and change history, while packing back losslessly to `.KNOW_PROJECT` for full compatibility with standalone browser KUREAS.
- **First-class editor support:** Syntax highlighting for `.htsw`, `.wise`, and SAPHIRE MAR-D (`.ftl`, `.etl`, `.bei`, `.bed`, `.ftc`, `.sqc`), live diagnostics (unbalanced parens, unknown SSCs, `@open` QA blockers, WISE parser checks), hover cards showing evaluated SSC probabilities, autocomplete, live `.htsw` save-sync, and inline CodeLens actions.
- **Interactive vector Fault Tree & Analysis Webview:** Dark VS Code theme + Light / Print report mode (+ Export SVG), distinct AND/OR/Basic Event/CCF symbols, compact leaf columns, subtree focusing with breadcrumbs, cut-set path tracing (including purple CCF coupling brackets across redundant trains), docked Properties Inspector with live TRUE/FALSE flag propagation, Importance Measures, What-If / Reliability Designer controls, and Monte Carlo uncertainty.
- **Bring-your-own-AI via MCP (`@kureas/mcp`):** Standard stdio JSON-RPC 2.0 MCP server with **14 tools**, **4 resources**, **4 prompts**, and a `--readonly` reviewer mode. Analysts use whichever AI subscription or approved air-gapped/local model they already have (GitHub Copilot, Claude Code, Codex, Cursor, Cline, or local Ollama/vLLM) with zero API keys stored inside KUREAS.

![Light / Print Subtree View and Properties Inspector](docs/screenshots/03-light-print-inspector.png)
![Architecture and MCP Overview](docs/screenshots/06-vscode-architecture-and-mcp.png)

---

## Quick Start (Zero `npm install` Required)

Requires **Node.js >= 20**. All packages are pure zero-dependency JavaScript.

```bash
# 1. Generate the demo workspace from bundled MIT fixtures (Three-module site + JADES-DEMO)
npm run unpack-demo

# 2. Run the full automated test suite (KUREAS core, JADES, MCP JSON-RPC, VS Code extension)
npm test

# 3. Build a standalone offline .vsix package (bundles @kureas/core + @kureas/mcp)
npm run package:vsix
```

### Option A: Install the offline `.vsix` directly in VS Code

```bash
code --install-extension dist/kureas-pra-0.1.0.vsix
```

Then open `sample-workspace/` (or any folder containing a `.KNOW_PROJECT`, `.KNOW_SYS`, or JADES `.zip` file) and click the **KUREAS PRA** icon in the Activity Bar.

### Option B: Debug / Develop live with F5

1. Open this repository in VS Code.
2. Press **F5** (*Launch KUREAS VS Code Extension (Demo Workspace)*).
3. In the Extension Development Host:
   - Open the **KUREAS PRA** Activity Bar to explore both **Three-module site** (`ECWS_M1`, `ECWS_M2`, `ECWS_M3`) and **JADES-DEMO** (`AFW`, `EPS`, `HPI`, `End State: CD`).
   - Click any system or JADES fault tree to open the interactive vector Fault Tree panel.
   - Open `scripts/systems/ECWS_M1.htsw` for syntax highlighting, SSC probability hovers, live diagnostics, and CodeLens.
   - Open `evaluations/ecws-what-if.wise` and click **Run WISE Evaluation** in the CodeLens.

---

## Bring Your Own AI Subscription (MCP Setup)

- **VS Code Copilot Agent Mode:** Auto-registered by the extension (`mcpServerDefinitionProvider`) or via `sample-workspace/.vscode/mcp.json`.
- **Claude Code:**
  ```bash
  claude mcp add kureas -- node /abs/path/to/kureas-vscode/packages/kureas-mcp/src/server.mjs --workspace /abs/path/to/your-project
  ```
- **Reviewer / Auditor Read-Only Mode:** Append `--readonly` to allow inspection, solving, what-if studies, and `dryRun: true` risk-delta previews while blocking all disk writes.
- **Air-Gapped / Local Models:** Connect Cline, Continue, or any MCP-compatible local agent backed by Ollama or vLLM to the exact same stdio server.

### MCP Tools Included (14)

- **Inspect & Validate:** `kureas_inspect_project`, `kureas_get_system`, `kureas_check_script`, `kureas_search_reldb`
- **Deterministic Solving & Analysis:** `kureas_solve_system`, `kureas_what_if`, `kureas_uncertainty`, `kureas_run_wise`, `kureas_saphire_export`
- **JADES / SAPHIRE MAR-D:** `jades_solve_fault_tree`, `jades_solve_end_state`
- **QA-Guarded Edits (`dryRun: true` before/after `deltaQ` preview, enforces `qa.locked`, logs to `activity.json`):** `kureas_update_htsw`, `kureas_upsert_ssc`, `kureas_set_failure_mode`

---

## Updating Upstream KUREAS / JADES Engines

To refresh the verbatim engines from a local clone of `https://github.com/curtlsmith/KUREAS` located at `../KUREAS`:

```bash
npm run extract
```

Provenance versions and SHA-256 hashes are written automatically to `packages/kureas-core/vendor/manifest.json`. See `THIRD-PARTY-NOTICES.md` and `LICENSE` for full MIT attribution.
