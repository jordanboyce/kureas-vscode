'use strict';
/**
 * Interactive CAFTA-Style Fault Tree, Minimal Cut Sets, Importance Measures,
 * What-If (Reliability Designer), and Monte Carlo Uncertainty Webview Panel.
 *
 * 100% offline, crisp vector SVG rendering via media/cafta-ft.js, zero external CDNs.
 */
const crypto = require('node:crypto');
const { resolveCore } = require('./resolveCore');
const core = resolveCore();

function escapeJsonForHtml(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

function buildWebviewHtml({ caftaScriptUri, payload, cspSource = '' }) {
  const nonce = crypto.randomBytes(16).toString('hex');
  const dataJson = escapeJsonForHtml(payload);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspSource} data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}' ${cspSource};" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>KUREAS - ${payload.solve.system.name}</title>
  <style>
    :root {
      --bg: var(--vscode-editor-background, #0f172a);
      --fg: var(--vscode-editor-foreground, #e2e8f0);
      --panel: var(--vscode-sideBar-background, #161f33);
      --surface: #1e293b;
      --border: var(--vscode-panel-border, #2b3852);
      --accent: var(--vscode-button-background, #2563eb);
      --accent-fg: var(--vscode-button-foreground, #ffffff);
      --muted: #94a3b8;
      --mono: var(--vscode-editor-font-family, ui-monospace, Consolas, monospace);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      background: var(--bg);
      color: var(--fg);
      font-family: var(--vscode-font-family, system-ui, -apple-system, Segoe UI, sans-serif);
      font-size: 13px;
      display: flex;
      flex-direction: column;
      height: 100vh;
      overflow: hidden;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 14px;
      border-bottom: 1px solid var(--border);
      background: var(--panel);
      gap: 12px;
      flex-wrap: wrap;
    }
    .title-block h1 { margin: 0; font-size: 15px; font-weight: 600; color: #f8fafc; }
    .title-block .sub { font-size: 11px; color: var(--muted); margin-top: 2px; }
    .kpis { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .kpi {
      background: rgba(15, 23, 42, 0.65);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 4px 10px;
      min-width: 102px;
    }
    .kpi .label { font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
    .kpi .val { font-size: 14px; font-weight: 700; font-variant-numeric: tabular-nums; font-family: var(--mono); color: #f8fafc; }
    .kpi.flag-active { border-color: #f43f5e; background: rgba(244, 63, 94, 0.14); }
    .tabs {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 4px 14px 0;
      border-bottom: 1px solid var(--border);
      background: var(--panel);
    }
    .tab {
      background: transparent;
      color: var(--muted);
      border: none;
      border-bottom: 2px solid transparent;
      padding: 7px 11px;
      cursor: pointer;
      font-size: 12px;
      font-weight: 500;
      white-space: nowrap;
    }
    .tab:hover { color: #f8fafc; }
    .tab.active { color: #f8fafc; border-bottom-color: #38bdf8; }
    .tabs-spacer { flex: 1; }
    .btn {
      background: var(--accent);
      color: var(--accent-fg);
      border: none;
      border-radius: 5px;
      padding: 4px 10px;
      font-size: 11.5px;
      cursor: pointer;
      white-space: nowrap;
    }
    .btn.secondary {
      background: rgba(30, 41, 59, 0.75);
      color: var(--fg);
      border: 1px solid var(--border);
    }
    .btn.active-toggle {
      background: rgba(56, 189, 248, 0.22);
      color: #7dd3fc;
      border-color: #38bdf8;
    }
    .btn:hover { filter: brightness(1.1); }
    .pane { display: none; flex: 1; min-height: 0; overflow: hidden; }
    .pane.active { display: flex; }

    /* ---- CAFTA Fault Tree Workspace ---- */
    .ft-main { flex: 1; display: flex; flex-direction: column; min-width: 0; position: relative; }
    .ft-bar {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      background: var(--panel);
      border-bottom: 1px solid var(--border);
      flex-wrap: wrap;
    }
    .ft-bar .sep { width: 1px; height: 18px; background: var(--border); margin: 0 2px; }
    .ft-search {
      background: var(--bg);
      color: var(--fg);
      border: 1px solid var(--border);
      border-radius: 5px;
      padding: 4px 8px;
      font-size: 11.5px;
      width: 170px;
    }
    .ft-search:focus { outline: none; border-color: #38bdf8; }
    .zoom-badge { font-family: var(--mono); font-size: 11px; color: var(--muted); min-width: 40px; text-align: center; }
    .crumbs {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 4px 12px;
      font-size: 11px;
      background: rgba(15, 23, 42, 0.45);
      border-bottom: 1px solid var(--border);
      color: var(--muted);
      overflow-x: auto;
      white-space: nowrap;
    }
    .crumb-link { cursor: pointer; color: #7dd3fc; font-family: var(--mono); }
    .crumb-link:hover { text-decoration: underline; }
    .crumb-cur { color: #f8fafc; font-weight: 600; font-family: var(--mono); }
    .ft-stage { flex: 1; position: relative; overflow: hidden; }
    svg#ftSvg { width: 100%; height: 100%; display: block; cursor: grab; user-select: none; }
    svg#ftSvg:active { cursor: grabbing; }

    /* Active Cut Set / CCF Context Strip (docked cleanly below breadcrumbs, zero canvas overlap!) */
    .cs-banner {
      display: none;
      background: rgba(244, 63, 94, 0.12);
      border-bottom: 1px solid rgba(244, 63, 94, 0.55);
      padding: 6px 12px;
      font-size: 11.5px;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .cs-banner.show { display: flex; }
    .cs-banner.ccf {
      background: rgba(168, 85, 247, 0.14);
      border-bottom-color: rgba(168, 85, 247, 0.65);
    }

    /* Legend + Minimap floating overlays */
    .legend {
      position: absolute;
      bottom: 10px;
      right: 12px;
      background: rgba(15, 23, 42, 0.90);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 5px 10px;
      font-size: 10.5px;
      color: #cbd5e1;
      display: flex;
      gap: 11px;
      align-items: center;
      pointer-events: none;
    }
    .lg-item { display: inline-flex; align-items: center; gap: 4px; }
    .minimap {
      position: absolute;
      bottom: 10px;
      left: 12px;
      width: 158px;
      height: 94px;
      background: rgba(15, 23, 42, 0.88);
      border: 1px solid var(--border);
      border-radius: 6px;
      overflow: hidden;
      box-shadow: 0 3px 10px rgba(0, 0, 0, 0.35);
    }

    /* CAFTA Docked Inspector (bottom of tree pane when a node is selected) */
    .inspector {
      display: none;
      border-top: 1px solid var(--border);
      background: var(--panel);
      padding: 10px 14px 13px;
      gap: 14px;
      align-items: flex-start;
      flex-wrap: wrap;
    }
    .inspector.open { display: flex; }
    .insp-col { min-width: 170px; flex: 1; }
    .insp-title { font-family: var(--mono); font-weight: 700; font-size: 13px; color: #f8fafc; }
    .insp-sub { font-size: 11px; color: var(--muted); margin-top: 2px; }
    .insp-metrics { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 6px; font-family: var(--mono); font-size: 11.5px; }
    .insp-chip { background: var(--bg); border: 1px solid var(--border); border-radius: 4px; padding: 2px 7px; }
    .insp-actions { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }

    /* Right Collapsible Cut Sets Sidebar */
    .ft-side {
      width: 318px;
      border-left: 1px solid var(--border);
      background: var(--panel);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      transition: width 0.15s ease;
    }
    .ft-side.collapsed { width: 0; border-left: none; }
    .ft-side-head {
      padding: 8px 10px;
      border-bottom: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ft-side-head-row { display: flex; align-items: center; justify-content: space-between; }
    .ft-side-head h3 { margin: 0; font-size: 12px; font-weight: 600; color: #f8fafc; }
    .cs-filter-row { display: flex; gap: 5px; }
    .cs-filter {
      flex: 1;
      background: var(--bg);
      color: var(--fg);
      border: 1px solid var(--border);
      border-radius: 4px;
      padding: 4px 7px;
      font-size: 11px;
    }
    .cs-list { flex: 1; overflow-y: auto; padding: 6px; }
    .cs-item {
      padding: 7px 9px;
      border: 1px solid var(--border);
      border-radius: 6px;
      margin-bottom: 6px;
      cursor: pointer;
      background: rgba(15, 23, 42, 0.55);
      transition: border-color 0.12s, background 0.12s;
    }
    .cs-item:hover { border-color: #475569; background: rgba(30, 41, 59, 0.8); }
    .cs-item.selected { border-color: #f43f5e; background: rgba(244, 63, 94, 0.12); box-shadow: inset 3px 0 0 #f43f5e; }
    .cs-item.selected.ccf-cs { border-color: #a855f7; background: rgba(168, 85, 247, 0.14); box-shadow: inset 3px 0 0 #a855f7; }
    .cs-item .cs-meta { display: flex; justify-content: space-between; font-size: 10.5px; color: var(--muted); margin-bottom: 4px; font-family: var(--mono); }
    .cs-item .cs-ev { font-family: var(--mono); font-size: 11px; word-break: break-word; color: #e2e8f0; display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
    .ccf-pill {
      display: inline-block;
      background: rgba(168, 85, 247, 0.25);
      color: #d8b4fe;
      border: 1px solid rgba(168, 85, 247, 0.6);
      border-radius: 3px;
      padding: 0 4px;
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.03em;
    }

    /* Other tabs */
    .content-pad { padding: 14px; flex: 1; overflow: auto; flex-direction: column; gap: 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); }
    th { color: var(--muted); font-weight: 600; position: sticky; top: 0; background: var(--panel); }
    .mono { font-family: var(--mono); }
    .bar-bg { width: 130px; height: 8px; background: var(--border); border-radius: 4px; overflow: hidden; display: inline-block; vertical-align: middle; margin-right: 6px; }
    .bar-fill { height: 100%; background: #38bdf8; }
    .wi-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 10px; }
    .wi-card { border: 1px solid var(--border); border-radius: 6px; padding: 10px; background: var(--panel); }
    .wi-card .name { font-weight: 600; font-family: var(--mono); margin-bottom: 3px; }
    .wi-btns { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 8px; }
    .wi-btns button {
      background: var(--bg);
      color: var(--fg);
      border: 1px solid var(--border);
      border-radius: 4px;
      padding: 3px 7px;
      font-size: 11px;
      cursor: pointer;
    }
    .wi-btns button.active { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); }
    .banner {
      padding: 10px 14px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--panel);
      display: flex;
      gap: 18px;
      align-items: center;
      flex-wrap: wrap;
    }
    .delta-up { color: #fb7185; font-weight: 700; }
    .delta-down { color: #34d399; font-weight: 700; }
  </style>
</head>
<body>
  <div class="header">
    <div class="title-block">
      <h1>${payload.solve.system.name} ${payload.solve.system.acronym ? `(${payload.solve.system.acronym})` : ''}</h1>
      <div class="sub">KUREAS-QUANT v${payload.solve.engine.quant} | KUREAS-HOWITWORKS v${payload.solve.engine.howitworks} | Method: ${payload.solve.probability.exactMethod || payload.solve.probability.method || 'BDD'}</div>
    </div>
    <div class="kpis">
      <div class="kpi" id="kpiExactCard"><div class="label">Exact (BDD)</div><div class="val" id="kpiExact">-</div></div>
      <div class="kpi"><div class="label">MCUB</div><div class="val" id="kpiMcub">-</div></div>
      <div class="kpi"><div class="label">Cut Sets</div><div class="val" id="kpiCs">${payload.solve.totalCutSets}</div></div>
      <div class="kpi"><div class="label">SSCs</div><div class="val">${payload.solve.system.sscCount}</div></div>
    </div>
  </div>

  <div class="tabs">
    <button class="tab active" data-tab="ft">Fault Tree</button>
    <button class="tab" data-tab="imp">Cut Sets &amp; Importance</button>
    <button class="tab" data-tab="whatif">What-If / Reliability Designer</button>
    <button class="tab" data-tab="unc">Uncertainty (Monte Carlo)</button>
    <div class="tabs-spacer"></div>
    <button class="btn secondary" id="btnExportSvg" style="margin-bottom:4px;">Export SVG</button>
    <button class="btn secondary" id="btnExportSaphire" style="margin-bottom:4px;">Export SAPHIRE MAR-D</button>
  </div>

  <div class="pane active" id="pane-ft">
    <div class="ft-main">
      <div class="ft-bar">
        <input type="text" class="ft-search" id="ftSearch" placeholder="Find gate / event... (Ctrl+F)" />
        <span class="sep"></span>
        <button class="btn secondary" id="zoomOut" title="Zoom Out">-</button>
        <span class="zoom-badge" id="zoomPct">100%</span>
        <button class="btn secondary" id="zoomIn" title="Zoom In">+</button>
        <button class="btn secondary" id="zoomFit" title="Fit Tree to View">Fit</button>
        <button class="btn secondary" id="btnHome" title="Return to Top Event (Home)">Top</button>
        <span class="sep"></span>
        <button class="btn secondary" id="btnExpandAll">Expand All</button>
        <button class="btn secondary" id="btnCollapse2">Depth 2</button>
        <span class="sep"></span>
        <button class="btn secondary active-toggle" id="btnCompact" title="Merge redundant synthetic wrapper gates">Compact Logic</button>
        <button class="btn secondary active-toggle" id="btnHeat" title="Color basic events by Fussell-Vesely risk contribution">Risk Heat</button>
        <button class="btn secondary" id="btnOrient" title="Toggle Vertical / Horizontal layout">Horizontal</button>
        <button class="btn secondary" id="btnTheme" title="Toggle Dark / Light Print Canvas">Light / Print</button>
        <div style="flex:1;"></div>
        <button class="btn secondary" id="btnToggleSide" title="Toggle Minimal Cut Sets Drawer">Cut Sets ▸</button>
      </div>
      <div class="crumbs" id="ftCrumbs"></div>
      <div class="cs-banner" id="csBanner">
        <span id="csBannerText"></span>
        <button class="btn secondary" id="btnClearCs" style="padding:2px 8px;font-size:11px;">Clear Trace</button>
      </div>
      <div class="ft-stage">
        <svg id="ftSvg"></svg>
        <div class="minimap"><svg id="minimapSvg" width="156" height="92"></svg></div>
        <div class="legend">
          <span class="lg-item"><svg width="14" height="14" viewBox="0 0 18 18"><path d="M3 16 L3 8 A6 6 0 0 1 15 8 L15 16 Z" fill="rgba(56,189,248,0.25)" stroke="#38bdf8" stroke-width="1.6"/></svg>AND</span>
          <span class="lg-item"><svg width="14" height="14" viewBox="0 0 18 18"><path d="M9 2 C13 4,15 8,15 16 Q9 12 3 16 C3 8,5 4,9 2 Z" fill="rgba(245,158,11,0.25)" stroke="#f59e0b" stroke-width="1.6"/></svg>OR</span>
          <span class="lg-item"><svg width="14" height="14" viewBox="0 0 18 18"><circle cx="9" cy="9" r="6" fill="rgba(52,211,153,0.2)" stroke="#34d399" stroke-width="1.6"/></svg>Basic Event</span>
          <span class="lg-item"><svg width="14" height="14" viewBox="0 0 18 18"><circle cx="9" cy="9" r="7.5" fill="none" stroke="#c084fc" stroke-width="1.1" stroke-dasharray="2,1.5"/><circle cx="9" cy="9" r="5" fill="rgba(168,85,247,0.25)" stroke="#c084fc" stroke-width="1.4"/></svg>CCF Group</span>
          <span class="lg-item"><svg width="16" height="14" viewBox="0 0 18 14"><line x1="1" y1="7" x2="17" y2="7" stroke="#fb7185" stroke-width="2.6"/></svg>Active Cut Set</span>
        </div>
      </div>
      <div class="inspector" id="nodeInspector">
        <div class="insp-col">
          <div class="insp-title" id="inspTitle">-</div>
          <div class="insp-sub" id="inspDesc">-</div>
          <div class="insp-metrics" id="inspMetrics"></div>
        </div>
        <div class="insp-actions" id="inspActions"></div>
      </div>
    </div>

    <div class="ft-side" id="ftSide">
      <div class="ft-side-head">
        <div class="ft-side-head-row">
          <h3>Minimal Cut Sets (${payload.solve.totalCutSets})</h3>
          <span style="font-size:10px;color:var(--muted);">↑/↓ step · click trace</span>
        </div>
        <div class="cs-filter-row">
          <input type="text" class="cs-filter" id="csFilter" placeholder="Filter events or CCF..." />
          <button class="btn secondary" id="csCcfOnly" style="padding:3px 7px;font-size:10.5px;">CCF</button>
        </div>
      </div>
      <div class="cs-list" id="csList"></div>
    </div>
  </div>

  <div class="pane content-pad" id="pane-imp">
    <div>
      <h3 style="margin:0 0 8px;">Importance Measures</h3>
      <table id="impTable">
        <thead><tr><th>Basic Event</th><th>Prob</th><th>FV (Contribution)</th><th>RAW (RIR)</th><th>RRW (RRR)</th><th>Birnbaum</th></tr></thead>
        <tbody></tbody>
      </table>
    </div>
    <div>
      <h3 style="margin:0 0 8px;">Top Minimal Cut Sets</h3>
      <table id="csTable">
        <thead><tr><th>#</th><th>Order</th><th>Probability</th><th>%</th><th>Events</th></tr></thead>
        <tbody></tbody>
      </table>
    </div>
  </div>

  <div class="pane content-pad" id="pane-whatif">
    <div class="banner">
      <div><strong>Baseline Q:</strong> <span class="mono" id="wiBase">-</span></div>
      <div><strong>Scenario Q:</strong> <span class="mono" id="wiScen">-</span></div>
      <div><strong>Risk Ratio:</strong> <span class="mono" id="wiRatio">1.00x</span></div>
      <button class="btn secondary" id="wiReset">Reset All</button>
    </div>
    <div class="wi-grid" id="wiGrid"></div>
  </div>

  <div class="pane content-pad" id="pane-unc">
    <div class="banner">
      <label>Trials: <input type="number" id="uncTrials" value="2000" min="100" max="20000" step="500" style="width:80px;background:var(--bg);color:var(--fg);border:1px solid var(--border);padding:3px 6px;border-radius:4px;" /></label>
      <label>Seed: <input type="number" id="uncSeed" value="42" style="width:70px;background:var(--bg);color:var(--fg);border:1px solid var(--border);padding:3px 6px;border-radius:4px;" /></label>
      <button class="btn" id="btnRunUnc">Run Monte Carlo (KUREAS-QUANT)</button>
    </div>
    <div id="uncResult" style="color:var(--muted);">Click "Run Monte Carlo" to propagate basic event uncertainty distributions through the logic BDD.</div>
  </div>

  <script nonce="${nonce}" src="${caftaScriptUri}"></script>
  <script nonce="${nonce}">
    const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : { postMessage() {} };
    const PAYLOAD = ${dataJson};
    const SOLVE = PAYLOAD.solve;
    const fmt = KUREAS_CAFTA.fmtProb;

    document.getElementById('kpiExact').textContent = fmt(SOLVE.probability.exact ?? SOLVE.probability.value);
    document.getElementById('kpiMcub').textContent = fmt(SOLVE.probability.mcub);
    document.getElementById('wiBase').textContent = fmt(SOLVE.probability.value);
    document.getElementById('wiScen').textContent = fmt(SOLVE.probability.value);

    // Tabs
    document.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.pane').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById('pane-' + btn.dataset.tab).classList.add('active');
        if (btn.dataset.tab === 'ft') setTimeout(() => viewer.fitToView(), 20);
      });
    });

    // ---- Mount CAFTA SVG Viewer ----
    const ccfLookup = new Map((SOLVE.ccfGroups || []).map((g) => [g.key, g]));
    const inspector = document.getElementById('nodeInspector');
    let liveFlags = new Map(); // eventKey -> 'TRUE' | 'FALSE'

    function pushLiveFlagWhatIf() {
      const failSscs = [], screenSscs = [];
      for (const [k, v] of liveFlags.entries()) {
        const clean = KUREAS_CAFTA.cleanEventKey(k);
        if (v === 'TRUE') failSscs.push(clean);
        else if (v === 'FALSE') screenSscs.push(clean);
      }
      vscode.postMessage({ type: 'whatIf', source: 'flags', overrides: { failSscs, screenSscs, scaleEvents: {} } });
    }

    const viewer = KUREAS_CAFTA.createCaftaViewer({
      svg: document.getElementById('ftSvg'),
      minimapSvg: document.getElementById('minimapSvg'),
      payload: PAYLOAD,
      initialTheme: 'dark',
      onZoomChange(pct) {
        document.getElementById('zoomPct').textContent = pct + '%';
      },
      onBreadcrumbChange(crumbs) {
        const el = document.getElementById('ftCrumbs');
        el.innerHTML = '';
        crumbs.forEach((c, i) => {
          if (i > 0) {
            const sep = document.createElement('span');
            sep.textContent = ' / ';
            el.appendChild(sep);
          }
          const span = document.createElement('span');
          span.textContent = c.label;
          if (i < crumbs.length - 1) {
            span.className = 'crumb-link';
            span.addEventListener('click', () => viewer.focusNode(i === 0 ? null : c.id));
          } else {
            span.className = 'crumb-cur';
          }
          el.appendChild(span);
        });
      },
      onSelectNode(node, flagState) {
        if (!node) {
          inspector.classList.remove('open');
          return;
        }
        inspector.classList.add('open');
        document.getElementById('inspTitle').textContent = node.shortTitle + '  [' + (node.isLeaf ? 'Basic Event' : (node.votingLabel || node.type) + ' Gate') + ']';
        document.getElementById('inspDesc').textContent = node.description || (node.isLeaf ? 'Basic failure event' : node.children.length + ' inputs, ' + node.subtreeLeaves + ' basic events in subtree');

        const metrics = document.getElementById('inspMetrics');
        metrics.innerHTML = '';
        const addChip = (label, val) => {
          const d = document.createElement('span');
          d.className = 'insp-chip';
          d.textContent = label + ': ' + val;
          metrics.appendChild(d);
        };
        if (node.probability != null) addChip('Prob', fmt(node.probability));
        if (node.importance) {
          if (node.importance.fv != null) addChip('FV', (node.importance.fv * 100).toFixed(2) + '%');
          if (node.importance.raw != null) addChip('RAW', fmt(node.importance.raw));
          if (node.importance.rrw != null) addChip('RRW', fmt(node.importance.rrw));
          if (node.importance.birnbaum != null) addChip('Birnbaum', fmt(node.importance.birnbaum));
        }
        if (node.ccfGroups && node.ccfGroups.length > 0) {
          addChip('CCF Group', node.ccfGroups.map((g) => g.display + ' (' + g.model + '=' + g.multiplier + ')').join(', '));
        }
        if (flagState) addChip('Flag', flagState);

        const actions = document.getElementById('inspActions');
        actions.innerHTML = '';
        if (node.parent) {
          const bPar = document.createElement('button');
          bPar.className = 'btn secondary';
          bPar.textContent = '↑ Parent: ' + node.parent.shortTitle;
          bPar.addEventListener('click', () => viewer.jumpToNode(node.parent.id));
          actions.appendChild(bPar);
        }
        if (!node.isLeaf) {
          const bFoc = document.createElement('button');
          bFoc.className = 'btn';
          bFoc.textContent = 'Focus Subtree';
          bFoc.addEventListener('click', () => viewer.focusNode(node.id));
          actions.appendChild(bFoc);
        } else if (node.eventKey) {
          const curFlag = liveFlags.get(node.eventKey) || null;
          [
            { id: null, label: 'Normal' },
            { id: 'TRUE', label: 'Set TRUE (Fail)' },
            { id: 'FALSE', label: 'Set FALSE (Screen)' },
          ].forEach((opt) => {
            const b = document.createElement('button');
            b.className = 'btn secondary' + (curFlag === opt.id ? ' active-toggle' : '');
            b.textContent = opt.label;
            b.addEventListener('click', () => {
              if (!opt.id) liveFlags.delete(node.eventKey);
              else liveFlags.set(node.eventKey, opt.id);
              viewer.setFlag(node.eventKey, opt.id);
              pushLiveFlagWhatIf();
            });
            actions.appendChild(b);
          });
        }
      },
    });

    // Toolbar controls
    document.getElementById('zoomIn').addEventListener('click', () => viewer.zoomBy(1.2));
    document.getElementById('zoomOut').addEventListener('click', () => viewer.zoomBy(0.83));
    document.getElementById('zoomFit').addEventListener('click', () => viewer.fitToView());
    document.getElementById('btnHome').addEventListener('click', () => viewer.focusNode(null));
    document.getElementById('btnExpandAll').addEventListener('click', () => viewer.expandAll());
    document.getElementById('btnCollapse2').addEventListener('click', () => viewer.collapseAllDepth(2));

    document.getElementById('btnCompact').addEventListener('click', (e) => {
      const next = !viewer.state.compact;
      viewer.setCompact(next);
      e.target.classList.toggle('active-toggle', next);
    });
    document.getElementById('btnHeat').addEventListener('click', (e) => {
      const next = !viewer.state.riskHeat;
      viewer.setRiskHeat(next);
      e.target.classList.toggle('active-toggle', next);
    });
    document.getElementById('btnOrient').addEventListener('click', (e) => {
      const next = viewer.state.orientation === 'vertical' ? 'horizontal' : 'vertical';
      viewer.setOrientation(next);
      e.target.textContent = next === 'vertical' ? 'Horizontal' : 'Vertical';
      e.target.classList.toggle('active-toggle', next === 'horizontal');
    });
    document.getElementById('btnTheme').addEventListener('click', (e) => {
      const next = viewer.state.themeName === 'dark' ? 'light' : 'dark';
      viewer.setTheme(next);
      e.target.classList.toggle('active-toggle', next === 'light');
    });
    document.getElementById('btnToggleSide').addEventListener('click', (e) => {
      const side = document.getElementById('ftSide');
      const collapsed = side.classList.toggle('collapsed');
      e.target.textContent = collapsed ? '◂ Cut Sets' : 'Cut Sets ▸';
      setTimeout(() => viewer.fitToView(), 170);
    });

    // Search input + Ctrl+F / Home / Up-Down shortcuts
    const searchInput = document.getElementById('ftSearch');
    searchInput.addEventListener('input', () => viewer.search(searchInput.value));

    // Export buttons
    document.getElementById('btnExportSvg').addEventListener('click', () => {
      vscode.postMessage({ type: 'exportSvg', svg: viewer.exportStandaloneSvg() });
    });
    document.getElementById('btnExportSaphire').addEventListener('click', () => {
      vscode.postMessage({ type: 'exportSaphire' });
    });

    // ---- CAFTA Browse Mode: Minimal Cut Sets Sidebar ----
    const csList = document.getElementById('csList');
    const csFilterInput = document.getElementById('csFilter');
    const csBanner = document.getElementById('csBanner');
    const csBannerText = document.getElementById('csBannerText');
    let ccfOnly = false;
    let selectedCsIdx = -1;
    let visibleCsIndices = [];

    function selectCutSetByIndex(idx) {
      selectedCsIdx = idx;
      document.querySelectorAll('.cs-item').forEach((el) => {
        el.classList.toggle('selected', Number(el.dataset.idx) === idx);
      });
      if (idx < 0 || !SOLVE.cutSets[idx]) {
        csBanner.className = 'cs-banner';
        viewer.selectCutSet(null);
        return;
      }
      const cs = SOLVE.cutSets[idx];

      const ccfEvs = cs.events.filter((e) => e.isCcf);
      const evSummary = cs.events.map((e) => (e.complement ? '/' : '') + e.display).join(' * ');
      if (ccfEvs.length > 0) {
        const g = ccfLookup.get(ccfEvs[0].key);
        const membersTxt = g ? g.members.map((m) => m.display).join(' + ') : '';
        csBanner.className = 'cs-banner show ccf';
        csBannerText.innerHTML = '<span class="ccf-pill">CCF</span> <strong>Cut Set #' + (idx + 1) + '</strong> (' + fmt(cs.probability) + ', ' + (cs.contributionPct != null ? cs.contributionPct.toFixed(1) + '%' : '') + ') - Common-cause failure <strong>' + evSummary + '</strong> defeats redundant components: <span class="mono">' + membersTxt + '</span>';
      } else {
        csBanner.className = 'cs-banner show';
        csBannerText.innerHTML = '<strong>Cut Set #' + (idx + 1) + '</strong> (Order ' + cs.order + ', ' + fmt(cs.probability) + ', ' + (cs.contributionPct != null ? cs.contributionPct.toFixed(1) + '%' : '') + ') - <span class="mono">' + evSummary + '</span>';
      }
      // Run selectCutSet AFTER showing the docked banner so fitToActiveTrace measures the exact stage height!
      viewer.selectCutSet(cs);
    }

    document.getElementById('btnClearCs').addEventListener('click', () => selectCutSetByIndex(-1));

    function renderCutSetList() {
      const q = csFilterInput.value.trim().toLowerCase();
      csList.innerHTML = '';
      visibleCsIndices = [];
      SOLVE.cutSets.forEach((cs, idx) => {
        const hasCcf = cs.events.some((e) => e.isCcf);
        if (ccfOnly && !hasCcf) return;
        const evStr = cs.events.map((e) => e.display).join(' * ');
        if (q && !evStr.toLowerCase().includes(q) && !('order ' + cs.order).includes(q)) return;

        visibleCsIndices.push(idx);
        const div = document.createElement('div');
        div.className = 'cs-item' + (hasCcf ? ' ccf-cs' : '') + (selectedCsIdx === idx ? ' selected' : '');
        div.dataset.idx = String(idx);
        const chips = cs.events.map((e) => {
          const name = (e.complement ? '/' : '') + e.display;
          return e.isCcf ? '<span class="ccf-pill">CCF</span><span>' + name.replace(/^CCF:/, '') + '</span>' : '<span>' + name + '</span>';
        }).join('<span style="color:var(--muted);">·</span>');
        div.innerHTML =
          '<div class="cs-meta"><span>#' + (idx + 1) + ' (Order ' + cs.order + ')</span><span>' + fmt(cs.probability) + (cs.contributionPct != null ? ' (' + cs.contributionPct.toFixed(1) + '%)' : '') + '</span></div>' +
          '<div class="cs-ev">' + chips + '</div>';
        div.addEventListener('click', () => selectCutSetByIndex(selectedCsIdx === idx ? -1 : idx));
        csList.appendChild(div);
      });
    }

    csFilterInput.addEventListener('input', renderCutSetList);
    document.getElementById('csCcfOnly').addEventListener('click', (e) => {
      ccfOnly = !ccfOnly;
      e.target.classList.toggle('active-toggle', ccfOnly);
      renderCutSetList();
    });

    // Keyboard shortcuts: Ctrl+F focus search, Home -> Top, Up/Down -> step through Cut Sets
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchInput.focus();
        searchInput.select();
      } else if (e.key === 'Home' && document.activeElement.tagName !== 'INPUT') {
        viewer.focusNode(null);
      } else if (e.key === 'Escape') {
        selectCutSetByIndex(-1);
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && document.activeElement.tagName !== 'INPUT' && visibleCsIndices.length > 0) {
        e.preventDefault();
        const pos = visibleCsIndices.indexOf(selectedCsIdx);
        const nextPos = e.key === 'ArrowDown'
          ? (pos < 0 ? 0 : Math.min(visibleCsIndices.length - 1, pos + 1))
          : (pos <= 0 ? 0 : pos - 1);
        selectCutSetByIndex(visibleCsIndices[nextPos]);
        const el = csList.querySelector('[data-idx="' + visibleCsIndices[nextPos] + '"]');
        if (el) el.scrollIntoView({ block: 'nearest' });
      }
    });

    renderCutSetList();

    // ---- Cut Sets & Importance Tab Tables ----
    const csBody = document.querySelector('#csTable tbody');
    SOLVE.cutSets.forEach((cs, idx) => {
      const tr = document.createElement('tr');
      const evHtml = cs.events.map((e) => e.isCcf ? '<span class="ccf-pill">CCF</span> ' + e.display.replace(/^CCF:/, '') : (e.complement ? '/' : '') + e.display).join(' * ');
      tr.innerHTML = '<td>' + (idx + 1) + '</td><td>' + cs.order + '</td><td class="mono">' + fmt(cs.probability) + '</td><td>' + (cs.contributionPct != null ? cs.contributionPct.toFixed(2) + '%' : '-') + '</td><td class="mono">' + evHtml + '</td>';
      csBody.appendChild(tr);
    });

    const impBody = document.querySelector('#impTable tbody');
    const maxFv = Math.max(1e-12, ...SOLVE.importance.map((r) => r.fv || 0));
    SOLVE.importance.forEach((r) => {
      const pct = Math.min(100, Math.round(((r.fv || 0) / maxFv) * 100));
      const label = r.isCcf ? '<span class="ccf-pill">CCF</span> ' + r.display.replace(/^CCF:/, '') : r.display;
      const tr = document.createElement('tr');
      tr.innerHTML = '<td class="mono">' + label + '</td><td class="mono">' + fmt(r.probability) + '</td><td><span class="bar-bg"><span class="bar-fill" style="width:' + pct + '%"></span></span><span class="mono">' + fmt(r.fv) + '</span></td><td class="mono">' + fmt(r.raw) + '</td><td class="mono">' + fmt(r.rrw) + '</td><td class="mono">' + fmt(r.birnbaum) + '</td>';
      impBody.appendChild(tr);
    });

    // ---- What-If / Reliability Designer Tab ----
    const wiState = {};
    const wiGrid = document.getElementById('wiGrid');
    const modes = [
      { id: 'normal', label: 'Normal' },
      { id: 'scale:0.1', label: '0.1x' },
      { id: 'scale:0.5', label: '0.5x' },
      { id: 'scale:2', label: '2x' },
      { id: 'scale:10', label: '10x' },
      { id: 'fail', label: 'Fail (1.0)' },
      { id: 'screen', label: 'Screen (0)' },
    ];

    function sendWhatIf() {
      const failSscs = [], screenSscs = [], scaleEvents = {};
      for (const [name, mode] of Object.entries(wiState)) {
        if (mode === 'fail') failSscs.push(name);
        else if (mode === 'screen') screenSscs.push(name);
        else if (mode.startsWith('scale:')) scaleEvents[name] = Number(mode.slice(6));
      }
      vscode.postMessage({ type: 'whatIf', source: 'tab', overrides: { failSscs, screenSscs, scaleEvents } });
    }

    (PAYLOAD.sscs || []).forEach((ssc) => {
      wiState[ssc.name] = 'normal';
      const card = document.createElement('div');
      card.className = 'wi-card';
      card.innerHTML = '<div class="name">' + ssc.name + '</div><div style="font-size:11px;color:var(--muted);">' + (ssc.componentType || ssc.type || '') + '</div><div class="wi-btns"></div>';
      const btnRow = card.querySelector('.wi-btns');
      modes.forEach((m) => {
        const b = document.createElement('button');
        b.textContent = m.label;
        b.dataset.ssc = ssc.name;
        b.dataset.mode = m.id;
        if (m.id === 'normal') b.classList.add('active');
        b.addEventListener('click', () => {
          wiState[ssc.name] = m.id;
          btnRow.querySelectorAll('button').forEach((x) => x.classList.remove('active'));
          b.classList.add('active');
          sendWhatIf();
        });
        btnRow.appendChild(b);
      });
      wiGrid.appendChild(card);
    });

    document.getElementById('wiReset').addEventListener('click', () => {
      Object.keys(wiState).forEach((k) => { wiState[k] = 'normal'; });
      wiGrid.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.mode === 'normal'));
      sendWhatIf();
    });

    // ---- Monte Carlo Uncertainty ----
    document.getElementById('btnRunUnc').addEventListener('click', () => {
      const trials = Number(document.getElementById('uncTrials').value) || 2000;
      const seed = Number(document.getElementById('uncSeed').value) || 42;
      document.getElementById('uncResult').textContent = 'Running ' + trials + ' Monte Carlo trials via KUREAS-QUANT...';
      vscode.postMessage({ type: 'uncertainty', trials, seed });
    });

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg.type === 'whatIfResult') {
        const r = msg.data;
        if (msg.source === 'flags') {
          const exactEl = document.getElementById('kpiExact');
          const exactCard = document.getElementById('kpiExactCard');
          exactEl.textContent = fmt(r.scenario.probability.value);
          exactCard.classList.toggle('flag-active', liveFlags.size > 0);
          document.getElementById('kpiMcub').textContent = fmt(r.scenario.probability.mcub);
          document.getElementById('kpiCs').textContent = String(r.scenario.totalCutSets);
        } else {
          document.getElementById('wiBase').textContent = fmt(r.baseline.probability.value);
          document.getElementById('wiScen').textContent = fmt(r.scenario.probability.value);
          const ratioEl = document.getElementById('wiRatio');
          const ratio = r.ratio;
          ratioEl.textContent = ratio !== null ? ratio.toFixed(2) + 'x' : 'N/A';
          ratioEl.className = 'mono ' + (ratio > 1.001 ? 'delta-up' : ratio < 0.999 ? 'delta-down' : '');
        }
      }
      if (msg.type === 'uncertaintyResult') {
        const u = msg.data;
        const maxCount = Math.max(1, ...(u.histogram || []).map((b) => b.count));
        const bars = (u.histogram || []).map((b, i) => {
          const h = Math.max(2, Math.round((b.count / maxCount) * 140));
          const x = 10 + i * 32;
          return '<rect x="' + x + '" y="' + (155 - h) + '" width="26" height="' + h + '" rx="3" fill="#38bdf8" opacity="0.85"><title>' + fmt(b.low) + ' to ' + fmt(b.high) + ': ' + b.count + ' trials</title></rect>';
        }).join('');
        document.getElementById('uncResult').innerHTML =
          '<div class="kpis" style="margin-bottom:14px;">' +
          '<div class="kpi"><div class="label">Point</div><div class="val">' + fmt(u.point) + '</div></div>' +
          '<div class="kpi"><div class="label">Mean</div><div class="val">' + fmt(u.mean) + '</div></div>' +
          '<div class="kpi"><div class="label">P05</div><div class="val">' + fmt(u.p05) + '</div></div>' +
          '<div class="kpi"><div class="label">Median (P50)</div><div class="val">' + fmt(u.p50) + '</div></div>' +
          '<div class="kpi"><div class="label">P95</div><div class="val">' + fmt(u.p95) + '</div></div>' +
          '<div class="kpi"><div class="label">SD</div><div class="val">' + fmt(u.sd) + '</div></div>' +
          '</div>' +
          '<svg width="540" height="170" style="background:var(--panel);border:1px solid var(--border);border-radius:6px;">' + bars + '</svg>';
      }
    });

    window.addEventListener('resize', () => viewer.fitToView());
  </script>
</body>
</html>`;
}

/**
 * Open (or reveal) the Interactive CAFTA-Style Fault Tree & Analysis Panel for a system.
 */
function openFaultTreePanel(vscode, extensionUri, project, systemRef, onSolved) {
  const isJades = !!project.jades;
  const solved = isJades
    ? core.solveJadesFaultTree(project, systemRef, { includeCompiled: true, maxCutSets: 100 })
    : core.solveSystem(project, systemRef, { includeCompiled: true, maxCutSets: 100 });
  if (typeof onSolved === 'function') onSolved(solved);

  const sysObj = isJades ? null : core.findSystem(project, systemRef);
  const panel = vscode.window.createWebviewPanel(
    'kureasFaultTree',
    `${isJades ? 'JADES' : 'KUREAS'}: ${solved.system.acronym || solved.system.name}`,
    vscode.ViewColumn.Beside,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')],
    }
  );

  const caftaUri = panel.webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, 'media', 'cafta-ft.js')
  );

  panel.webview.html = buildWebviewHtml({
    caftaScriptUri: caftaUri.toString(),
    cspSource: panel.webview.cspSource,
    payload: {
      solve: { ...solved, _compiled: undefined },
      compiledTree: solved._compiled.tree,
      compiledBed: solved._compiled.bed,
      sscs: isJades
        ? solved.basicEvents.slice(0, 40).map((e) => ({ name: e.display, type: 'Basic Event', componentType: e.description || '' }))
        : (sysObj.sscsInSystem || []).map((s) => ({
            name: s.name,
            type: s.type || s.sscType || '',
            componentType: s.componentType || '',
          })),
    },
  });

  panel.webview.onDidReceiveMessage(async (msg) => {
    try {
      if (msg.type === 'whatIf') {
        if (isJades) {
          vscode.window.showInformationMessage('Interactive What-If overrides are currently enabled for KUREAS-SYS models (JADES change-set overrides coming next).');
          return;
        }
        const data = core.runWhatIf(project, sysObj.id, msg.overrides || {});
        panel.webview.postMessage({ type: 'whatIfResult', source: msg.source || 'tab', data });
      } else if (msg.type === 'uncertainty') {
        if (isJades) {
          vscode.window.showInformationMessage('Monte Carlo tab is currently wired to KUREAS-SYS models.');
          return;
        }
        const data = core.runUncertainty(project, sysObj.id, {
          trials: msg.trials,
          seed: msg.seed,
        });
        panel.webview.postMessage({ type: 'uncertaintyResult', data });
      } else if (msg.type === 'exportSvg') {
        const doc = await vscode.workspace.openTextDocument({
          language: 'xml',
          content: msg.svg || '',
        });
        await vscode.window.showTextDocument(doc, { preview: false, viewColumn: vscode.ViewColumn.One });
        vscode.window.setStatusBarMessage('Exported vector Fault Tree SVG', 4000);
      } else if (msg.type === 'exportSaphire') {
        if (isJades) {
          vscode.window.showInformationMessage('This project is already in SAPHIRE MAR-D format.');
          return;
        }
        const mard = core.exportSaphireMard(project, sysObj.id);
        for (const [fname, content] of Object.entries(mard.files)) {
          const doc = await vscode.workspace.openTextDocument({
            language: 'kureas-saphire',
            content,
          });
          await vscode.window.showTextDocument(doc, { preview: false, viewColumn: vscode.ViewColumn.One });
          vscode.window.setStatusBarMessage(`Exported SAPHIRE ${fname}`, 4000);
        }
      }
    } catch (err) {
      vscode.window.showErrorMessage(`KUREAS error: ${err.message}`);
    }
  });

  return { panel, solved };
}

module.exports = { buildWebviewHtml, openFaultTreePanel };
