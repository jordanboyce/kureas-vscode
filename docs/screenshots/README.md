# Email-Ready Screenshots (KUREAS VS Code Extension & MCP Workbench)

All screenshots were captured directly from the live prototype running against `Three-module site example.KNOW_PROJECT` (`ECWS_M3`) using the verbatim `KUREAS-QUANT v1.3.0`, `KUREAS-HOWITWORKS v0.13.0`, and `KUREAS-WISE v0.1.9` engines.

| File | What it shows | Suggested email caption |
|---|---|---|
| `01-fault-tree-dark.png` | Dark VS Code theme Fault Tree overview for `ECWS_M3` (`Q = 0.001502`, 54 cut sets) | Native dark-theme vector Fault Tree viewer with distinct AND/OR/Basic Event/CCF symbols, compact leaf columns, Risk Heat overlay, and Minimal Cut Sets sidebar. |
| `02-ccf-cutset-trace.png` | Cut Set `#2 (CCF:MDP:FTS, 10.0%)` selected in Browse Mode | Clicking a CCF cut set highlights both redundant pumps (`MDP-A_M3:FTS` and `MDP-B_M3:FTS`), links them with a CCF coupling bracket, and traces the failure path up through the AND gate to the Top Event. |
| `03-light-print-inspector.png` | Light / Print mode focused on `TRAIN_A` subtree (`107%` zoom) with docked Properties Inspector | Subtree focusing with clickable Breadcrumbs, Light/Print report mode (+ Export SVG), and docked Properties Inspector with FV/RAW/RRW/Birnbaum and live TRUE/FALSE flag controls. |
| `04-importance-and-cutsets.png` | Cut Sets & Importance tab | Ranked Fussell-Vesely contribution bars, RAW/RIR, RRW/RRR, Birnbaum, and decoded CCF badges alongside the Minimal Cut Sets table. |
| `05-whatif-reliability-designer.png` | What-If / Reliability Designer tab (`EDG-A_M3` set to `Fail (1.0)`) | Interactive non-mutating What-If controls running live against `KUREAS-QUANT` (`0.001502 -> 0.03483`, 23.18x risk ratio). |
| `06-vscode-architecture-and-mcp.png` | High-level summary slide of VS Code IDE, Git-native `.KNOW_PROJECT`, headless `KUREAS-WISE`, and `@kureas/mcp` AI tools | Overview of how VS Code provides Git diffs, `.htsw`/`.wise`/`.ftl` language support, headless WISE evaluation, and standard MCP AI integration while reusing the exact KUREAS and JADES engines offline. |
