(function (global) {
  'use strict';
  /**
   * KUREAS CAFTA-Style Interactive Vector SVG Fault Tree Engine
   * Zero dependencies, 100% offline.
   *
   * Key CAFTA-inspired design choices:
   *  - Crisp IEC/CAFTA vector symbology (flat-bottom Blue AND, curved Amber OR, K/N voting, NOT, true-circle Basic Events, Transfer Triangles)
   *  - Gate-type color always preserved on the symbol; active cut-set trace uses a crisp halo + thick bus edges
   *  - Smart compact layout: tighter cards (156px) + vertical leaf stacking for leaf-only gates (like CAFTA's staggered layout), keeping default fit readable (~65-85%)
   *  - Automatic simplification of redundant synthetic same-type wrapper gates (toggleable Compact vs Raw AST)
   *  - CAFTA Browse Mode: clicking a cut set traces the failure path to Top, draws a purple dashed CCF coupling arc between CCF members, and auto-fits the active path
   *  - Live TRUE / FALSE flag propagation directly on the tree + Risk Heat (FV) badge coloring
   *  - Per-gate expand/collapse (+/-), page-top subtree focusing with Breadcrumbs, Search/Find, Minimap, Vertical/Horizontal toggle, Dark & Light/Print themes, and Export SVG
   */

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const SEP = '\x1f';
  const CCF_PREFIX = '\x1e';

  function fmtProb(v) {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return 'N/A';
    const n = Number(v);
    if (n === 0) return '0';
    if (n === 1) return '1.000';
    return (Math.abs(n) < 1e-3 || Math.abs(n) >= 1e4) ? n.toExponential(3) : n.toPrecision(4);
  }

  function cleanEventKey(raw) {
    const s = String(raw || '');
    if (s.startsWith(CCF_PREFIX)) return 'CCF:' + s.slice(1).split(SEP).join(':');
    return s.split(SEP).join(':');
  }

  function splitLines(text, maxChars, maxLines) {
    const s = String(text || '').trim();
    if (!s) return [];
    const words = s.split(/\s+/);
    const lines = [];
    let cur = '';
    for (const w of words) {
      const next = cur ? cur + ' ' + w : w;
      if (next.length <= maxChars) {
        cur = next;
      } else {
        if (cur) lines.push(cur);
        cur = w.length > maxChars ? w.slice(0, maxChars - 1) + '…' : w;
        if (lines.length === maxLines - 1) break;
      }
    }
    if (cur && lines.length < maxLines) lines.push(cur);
    if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length + 2) {
      const last = lines[maxLines - 1];
      if (!last.endsWith('…')) lines[maxLines - 1] = last.slice(0, Math.max(1, maxChars - 1)) + '…';
    }
    return lines;
  }

  function isSyntheticWrapperLabel(label) {
    const s = String(label || '');
    return /_(OR|AND)_.*_more$/i.test(s) || (s.length > 32 && (/_OR_.*_OR_/i.test(s) || /_AND_.*_AND_/i.test(s)));
  }

  function normalizeType(rawType) {
    const t = String(rawType || 'OR').toUpperCase();
    if (t === 'BASIC' || t === 'EVENT') return 'BASIC';
    if (t === 'BASIC_NOT') return 'BASIC_NOT';
    if (t === 'AND') return 'AND';
    if (t === 'NOT') return 'NOT';
    if (t.includes('/')) return 'VOTING';
    return 'OR';
  }

  function buildModel(compiledTree, bed, solve, options) {
    const compact = options.compact !== false;
    const impByKey = new Map();
    const maxFv = Math.max(1e-12, ...((solve.importance || []).map((r) => r.fv || 0)));
    for (const r of (solve.importance || [])) impByKey.set(r.key, r);

    const probByKey = new Map();
    for (const ev of (solve.basicEvents || [])) probByKey.set(ev.key, ev.probability);

    const ccfByMember = new Map();
    for (const grp of (solve.ccfGroups || [])) {
      for (const m of (grp.members || [])) {
        if (!ccfByMember.has(m.key)) ccfByMember.set(m.key, []);
        ccfByMember.get(m.key).push(grp);
      }
    }

    let nextId = 1;
    const nodesById = new Map();

    function convert(raw, parent) {
      const type = normalizeType(raw.type);
      const isLeaf = type === 'BASIC' || type === 'BASIC_NOT';
      const rawLabel = String(raw.label || '');
      const key = isLeaf ? (type === 'BASIC_NOT' && rawLabel.startsWith('NOT-') ? rawLabel.slice(4) : rawLabel) : null;
      const bedInfo = key && bed ? bed[key] : null;

      let displayTitle = isLeaf ? cleanEventKey(key) : rawLabel.replace(/_/g, ' ');
      if (!isLeaf && isSyntheticWrapperLabel(rawLabel)) {
        displayTitle = `${type} Group (${(raw.children || []).length})`;
      }

      const description = raw.description || (bedInfo && bedInfo.description) || '';

      const node = {
        id: 'n' + (nextId++),
        parent,
        type,
        votingLabel: String(raw.type || '').includes('/') ? String(raw.type) : null,
        rawLabel,
        title: displayTitle,
        shortTitle: isLeaf ? cleanEventKey(key) : rawLabel,
        description,
        isLeaf,
        complement: type === 'BASIC_NOT',
        eventKey: key,
        probability: key ? (probByKey.has(key) ? probByKey.get(key) : (bedInfo ? bedInfo.probability : null)) : null,
        failureModel: bedInfo ? bedInfo.failureModel : null,
        missionTime: bedInfo && bedInfo.fmMissionTime ? bedInfo.fmMissionTime : null,
        isHouseEvent: !!(bedInfo && bedInfo.isHouseEvent),
        houseState: bedInfo ? bedInfo.houseState : null,
        importance: key ? (impByKey.get(key) || null) : null,
        ccfGroups: key ? (ccfByMember.get(key) || []) : [],
        children: [],
        subtreeLeaves: isLeaf ? 1 : 0,
        subtreeGates: isLeaf ? 0 : 1,
      };

      const rawChildren = Array.isArray(raw.children) ? raw.children : [];
      for (const ch of rawChildren) {
        if (
          compact &&
          !isLeaf &&
          rawChildren.length === 1 &&
          normalizeType(ch.type) === type &&
          isSyntheticWrapperLabel(ch.label) &&
          Array.isArray(ch.children) &&
          ch.children.length > 0
        ) {
          for (const grand of ch.children) {
            node.children.push(convert(grand, node));
          }
        } else {
          node.children.push(convert(ch, node));
        }
      }

      if (!isLeaf) {
        node.subtreeLeaves = node.children.reduce((s, c) => s + c.subtreeLeaves, 0);
        node.subtreeGates = 1 + node.children.reduce((s, c) => s + c.subtreeGates, 0);
        const childProbs = node.children.map((c) => c.probability).filter((p) => p !== null && p !== undefined);
        if (childProbs.length === node.children.length && childProbs.length > 0) {
          if (node.type === 'AND') node.probability = childProbs.reduce((a, b) => a * b, 1);
          else if (node.type === 'OR') node.probability = 1 - childProbs.reduce((a, b) => a * (1 - b), 1);
          else if (node.type === 'NOT') node.probability = 1 - childProbs[0];
        }
      }

      nodesById.set(node.id, node);
      return node;
    }

    const root = convert(compiledTree, null);
    if (solve && solve.probability && solve.probability.value !== null) {
      root.probability = solve.probability.value;
    }
    return { root, nodesById, maxFv };
  }

  function evaluateFlags(root, flags) {
    const states = new Map();
    function walk(node) {
      if (node.isLeaf) {
        let st = flags.get(node.eventKey) || null;
        if (!st && node.isHouseEvent) st = node.houseState === 'TRUE' ? 'TRUE' : node.houseState === 'FALSE' ? 'FALSE' : null;
        if (st && node.complement) st = st === 'TRUE' ? 'FALSE' : 'TRUE';
        states.set(node.id, st);
        return st;
      }
      const cStates = node.children.map(walk);
      let out = null;
      if (node.type === 'OR') {
        if (cStates.some((s) => s === 'TRUE')) out = 'TRUE';
        else if (cStates.length > 0 && cStates.every((s) => s === 'FALSE')) out = 'FALSE';
      } else if (node.type === 'AND') {
        if (cStates.some((s) => s === 'FALSE')) out = 'FALSE';
        else if (cStates.length > 0 && cStates.every((s) => s === 'TRUE')) out = 'TRUE';
      } else if (node.type === 'NOT' && cStates[0]) {
        out = cStates[0] === 'TRUE' ? 'FALSE' : 'TRUE';
      }
      states.set(node.id, out);
      return out;
    }
    walk(root);
    return states;
  }

  function traceCutSet(root, directKeys, ccfMemberKeys) {
    const activeNodes = new Set();
    const activeEdges = new Set();
    const ccfNodes = new Set();

    function walk(node) {
      if (node.isLeaf) {
        const isDirect = directKeys.has(node.eventKey);
        const isCcfMem = ccfMemberKeys.has(node.eventKey);
        if (isDirect || isCcfMem) {
          activeNodes.add(node.id);
          if (isCcfMem) ccfNodes.add(node.id);
          return true;
        }
        return false;
      }
      const hitChildren = [];
      for (const ch of node.children) {
        if (walk(ch)) hitChildren.push(ch);
      }
      if (hitChildren.length > 0) {
        activeNodes.add(node.id);
        for (const ch of hitChildren) activeEdges.add(node.id + '->' + ch.id);
        return true;
      }
      return false;
    }

    if (directKeys.size > 0 || ccfMemberKeys.size > 0) walk(root);
    return { activeNodes, activeEdges, ccfNodes };
  }

  /**
   * Smart CAFTA-style layout:
   *  - Vertical mode uses compact 160px cards AND stacks pure-leaf child clusters vertically on a clean left-bus
   *    (like CAFTA's automatic staggering!), shrinking horizontal width by ~45% so trees stay legible at 60-90% zoom!
   *  - Horizontal mode lays out left-to-right cleanly.
   */
  function layoutTree(root, collapsedIds, orientation) {
    const isHoriz = orientation === 'horizontal';
    const CARD_W = 160;
    const CARD_H_GATE = 68;
    const CARD_H_LEAF = 64;
    const SYM_H = 38;
    const H_GAP = isHoriz ? 56 : 20;
    const V_GAP = isHoriz ? 16 : 44;
    const STACK_LEAF_GAP = 14;
    const STACK_BUS_OFFSET = 20;

    const placed = [];
    const edges = [];

    function visibleChildren(n) {
      if (n.isLeaf || collapsedIds.has(n.id)) return [];
      return n.children;
    }

    // In vertical mode, if a gate has >=2 children and ALL of them are basic events,
    // stack them cleanly in a compact vertical bus column (just like CAFTA leaf columns!)
    function isStackedLeafGroup(n) {
      if (isHoriz) return false;
      const kids = visibleChildren(n);
      return kids.length >= 2 && kids.every((k) => k.isLeaf);
    }

    function measure(n) {
      const kids = visibleChildren(n);
      const w = CARD_W;
      const h = (n.isLeaf ? CARD_H_LEAF : CARD_H_GATE) + SYM_H;
      if (kids.length === 0) {
        n._span = isHoriz ? h : w;
        return n._span;
      }
      if (isStackedLeafGroup(n)) {
        // One stacked column of basic events takes only CARD_W + bus offset width!
        n._span = CARD_W + STACK_BUS_OFFSET;
        return n._span;
      }
      const gap = isHoriz ? V_GAP : H_GAP;
      let total = 0;
      for (let i = 0; i < kids.length; i++) {
        total += measure(kids[i]);
        if (i > 0) total += gap;
      }
      n._span = Math.max(isHoriz ? h : w, total);
      return n._span;
    }

    measure(root);

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    function track(rec) {
      if (rec.x < minX) minX = rec.x;
      if (rec.y < minY) minY = rec.y;
      if (rec.x + rec.w > maxX) maxX = rec.x + rec.w;
      if (rec.y + rec.h > maxY) maxY = rec.y + rec.h;
    }

    function assign(n, primaryPos, crossStart) {
      const kids = visibleChildren(n);
      const w = CARD_W;
      const cardH = n.isLeaf ? CARD_H_LEAF : CARD_H_GATE;
      const h = cardH + SYM_H;
      const crossCenter = crossStart + n._span / 2;

      const x = isHoriz ? primaryPos : crossCenter - w / 2;
      const y = isHoriz ? crossCenter - h / 2 : primaryPos;

      const rec = { node: n, x, y, w, h, cardH, symH: SYM_H, collapsed: !n.isLeaf && collapsedIds.has(n.id), stacked: false };
      n._rect = rec;
      placed.push(rec);
      track(rec);

      if (kids.length === 0) return;

      if (isStackedLeafGroup(n)) {
        // Place leaf children in a neat vertical column with a left feeder bus from the gate bottom
        const busX = x + 6;
        const leafX = busX + STACK_BUS_OFFSET;
        let curY = y + h + 24;
        for (const k of kids) {
          const lh = CARD_H_LEAF;
          const kRec = { node: k, x: leafX, y: curY, w: CARD_W, h: lh, cardH: lh, symH: 0, collapsed: false, stacked: true };
          k._rect = kRec;
          placed.push(kRec);
          track(kRec);
          edges.push({ from: rec, to: kRec, stacked: true, busX });
          curY += lh + STACK_LEAF_GAP;
        }
        return;
      }

      const gap = isHoriz ? V_GAP : H_GAP;
      const kidsTotal = kids.reduce((s, k) => s + k._span, 0) + gap * (kids.length - 1);
      let cursor = crossCenter - kidsTotal / 2;
      const nextPrimary = primaryPos + (isHoriz ? (w + H_GAP) : (h + V_GAP));
      for (const k of kids) {
        assign(k, nextPrimary, cursor);
        edges.push({ from: rec, to: k._rect, stacked: false });
        cursor += k._span + gap;
      }
    }

    assign(root, 0, 0);

    const pad = 42;
    return {
      placed,
      edges,
      bounds: {
        x: minX - pad,
        y: minY - pad,
        w: Math.max(200, (maxX - minX) + pad * 2),
        h: Math.max(200, (maxY - minY) + pad * 2),
      },
    };
  }

  function svgEl(tag, attrs, textContent) {
    const el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) el.setAttribute(k, String(v));
      }
    }
    if (textContent !== undefined && textContent !== null) el.textContent = String(textContent);
    return el;
  }

  /**
   * Draw classic IEC/CAFTA vector symbol.
   * Gate-type colors (Blue AND, Amber OR, Teal K/N, Purple NOT) are ALWAYS preserved on the symbol,
   * while active cut-set tracing adds an outer glow ring + thicker edges so gate type is never lost!
   */
  function drawSymbol(g, rec, theme, flagsState, isActive, isCcfHit, heatColor) {
    const n = rec.node;

    // Stacked leaf inside a vertical leaf column: draw the classic circle cleanly on the LEFT edge of the card!
    if (rec.stacked && n.isLeaf) {
      const cx = rec.x - 14;
      const cy = rec.y + rec.cardH / 2;
      const r = 10;
      const stroke = isCcfHit ? theme.ccfAccent : (heatColor || (n.ccfGroups.length ? theme.ccfAccent : theme.leafStroke));
      const fill = isCcfHit ? theme.ccfBg : isActive ? theme.activeBg : theme.leafFill;
      if (isActive || isCcfHit) {
        g.appendChild(svgEl('circle', { cx, cy, r: r + 4, fill: 'none', stroke: isCcfHit ? theme.ccfAccent : theme.activeEdge, 'stroke-width': 2.2, opacity: 0.9 }));
      } else if (n.ccfGroups.length > 0) {
        g.appendChild(svgEl('circle', { cx, cy, r: r + 3, fill: 'none', stroke: theme.ccfAccent, 'stroke-width': 1.2, 'stroke-dasharray': '3,2', opacity: 0.85 }));
      }
      g.appendChild(svgEl('circle', { cx, cy, r, fill, stroke, 'stroke-width': 1.8 }));
      const lbl = flagsState === 'TRUE' ? 'T' : flagsState === 'FALSE' ? 'F' : (n.ccfGroups.length ? 'C' : 'B');
      g.appendChild(svgEl('text', { x: cx, y: cy + 3.2, 'text-anchor': 'middle', fill: stroke, 'font-size': '8.5', 'font-weight': '800', 'font-family': 'var(--mono)' }, lbl));
      return;
    }

    const cx = rec.x + rec.w / 2;
    const topY = rec.y + rec.cardH;

    g.appendChild(svgEl('line', {
      x1: cx, y1: topY, x2: cx, y2: topY + 6,
      stroke: isActive ? theme.activeEdge : theme.line,
      'stroke-width': isActive ? 2.6 : 1.5,
    }));

    const sy = topY + 6;

    if (rec.collapsed) {
      const tri = `M ${cx} ${sy} L ${cx - 21} ${sy + 28} L ${cx + 21} ${sy + 28} Z`;
      g.appendChild(svgEl('path', {
        d: tri,
        fill: theme.transferFill,
        stroke: isActive ? theme.activeEdge : theme.transferStroke,
        'stroke-width': isActive ? 2.6 : 1.9,
        'stroke-linejoin': 'round',
      }));
      g.appendChild(svgEl('text', {
        x: cx, y: sy + 23,
        'text-anchor': 'middle',
        fill: theme.transferText,
        'font-size': '10',
        'font-weight': '700',
        'font-family': 'var(--mono)',
      }, '+' + n.subtreeLeaves));
      return;
    }

    if (n.isLeaf) {
      const cy = sy + 14;
      const r = 13;
      const stroke = isCcfHit ? theme.ccfAccent : (heatColor || (n.ccfGroups.length ? theme.ccfAccent : theme.leafStroke));
      const fill = isCcfHit ? theme.ccfBg : isActive ? theme.activeBg : theme.leafFill;

      if (isActive || isCcfHit) {
        g.appendChild(svgEl('circle', { cx, cy, r: r + 4.5, fill: 'none', stroke: isCcfHit ? theme.ccfAccent : theme.activeEdge, 'stroke-width': 2.2, opacity: 0.9 }));
      } else if (n.ccfGroups.length > 0) {
        g.appendChild(svgEl('circle', { cx, cy, r: r + 3.5, fill: 'none', stroke: theme.ccfAccent, 'stroke-width': 1.2, 'stroke-dasharray': '3,2', opacity: 0.85 }));
      }

      if (n.isHouseEvent) {
        const d = `M ${cx} ${sy} L ${cx + 14} ${sy + 10} L ${cx + 14} ${sy + 26} L ${cx - 14} ${sy + 26} L ${cx - 14} ${sy + 10} Z`;
        g.appendChild(svgEl('path', { d, fill, stroke, 'stroke-width': 1.9 }));
        g.appendChild(svgEl('text', { x: cx, y: sy + 21, 'text-anchor': 'middle', fill: stroke, 'font-size': '9.5', 'font-weight': '700' }, n.houseState === 'TRUE' ? 'T' : 'F'));
      } else {
        g.appendChild(svgEl('circle', { cx, cy, r, fill, stroke, 'stroke-width': 2 }));
        const innerLabel = flagsState === 'TRUE' ? 'T' : flagsState === 'FALSE' ? 'F' : (n.complement ? '¬' : (n.ccfGroups.length ? 'CCF' : 'BE'));
        g.appendChild(svgEl('text', {
          x: cx, y: cy + 3.5,
          'text-anchor': 'middle',
          fill: stroke,
          'font-size': innerLabel.length > 2 ? '8' : '9.5',
          'font-weight': '800',
          'font-family': 'var(--mono)',
        }, innerLabel));
      }
      return;
    }

    // Logic Gates: preserve gate-type fill & stroke ALWAYS; add active halo behind when on cut set path
    if (n.type === 'AND') {
      const d = `M ${cx - 18} ${sy + 29} L ${cx - 18} ${sy + 13} A 18 14 0 0 1 ${cx + 18} ${sy + 13} L ${cx + 18} ${sy + 29} Z`;
      if (isActive) g.appendChild(svgEl('path', { d, fill: 'none', stroke: theme.activeEdge, 'stroke-width': 6, opacity: 0.38, 'stroke-linejoin': 'round' }));
      g.appendChild(svgEl('path', { d, fill: theme.andFill, stroke: theme.andStroke, 'stroke-width': 2.2, 'stroke-linejoin': 'round' }));
      g.appendChild(svgEl('text', { x: cx, y: sy + 22, 'text-anchor': 'middle', fill: theme.andText, 'font-size': '10', 'font-weight': '800', 'font-family': 'var(--mono)' }, 'AND'));
    } else if (n.type === 'VOTING') {
      const d = `M ${cx} ${sy} C ${cx + 14} ${sy + 4}, ${cx + 19} ${sy + 14}, ${cx + 18} ${sy + 29} Q ${cx} ${sy + 22} ${cx - 18} ${sy + 29} C ${cx - 19} ${sy + 14}, ${cx - 14} ${sy + 4}, ${cx} ${sy} Z`;
      if (isActive) g.appendChild(svgEl('path', { d, fill: 'none', stroke: theme.activeEdge, 'stroke-width': 6, opacity: 0.38 }));
      g.appendChild(svgEl('path', { d, fill: theme.voteFill, stroke: theme.voteStroke, 'stroke-width': 2.2 }));
      g.appendChild(svgEl('text', { x: cx, y: sy + 20, 'text-anchor': 'middle', fill: theme.voteText, 'font-size': '9.5', 'font-weight': '800', 'font-family': 'var(--mono)' }, n.votingLabel || 'k/N'));
    } else if (n.type === 'NOT') {
      const d = `M ${cx - 15} ${sy} L ${cx + 15} ${sy} L ${cx} ${sy + 22} Z`;
      if (isActive) g.appendChild(svgEl('path', { d, fill: 'none', stroke: theme.activeEdge, 'stroke-width': 5.5, opacity: 0.38 }));
      g.appendChild(svgEl('path', { d, fill: theme.notFill, stroke: theme.notStroke, 'stroke-width': 2 }));
      g.appendChild(svgEl('circle', { cx, cy: sy + 26, r: 4, fill: theme.cardBg, stroke: theme.notStroke, 'stroke-width': 1.8 }));
    } else {
      const d = `M ${cx} ${sy} C ${cx + 13} ${sy + 3}, ${cx + 19} ${sy + 13}, ${cx + 18} ${sy + 30} Q ${cx} ${sy + 22} ${cx - 18} ${sy + 30} C ${cx - 19} ${sy + 13}, ${cx - 13} ${sy + 3}, ${cx} ${sy} Z`;
      if (isActive) g.appendChild(svgEl('path', { d, fill: 'none', stroke: theme.activeEdge, 'stroke-width': 6, opacity: 0.38, 'stroke-linejoin': 'round' }));
      g.appendChild(svgEl('path', { d, fill: theme.orFill, stroke: theme.orStroke, 'stroke-width': 2.2, 'stroke-linejoin': 'round' }));
      g.appendChild(svgEl('text', { x: cx, y: sy + 20, 'text-anchor': 'middle', fill: theme.orText, 'font-size': '10', 'font-weight': '800', 'font-family': 'var(--mono)' }, 'OR'));
    }
  }

  const THEMES = {
    dark: {
      canvasBg: '#0f172a',
      gridDot: 'rgba(148, 163, 184, 0.14)',
      cardBg: '#1e293b',
      cardBorder: '#334155',
      title: '#f8fafc',
      desc: '#94a3b8',
      muted: '#94a3b8',
      line: '#52627a',
      andFill: 'rgba(56, 189, 248, 0.22)',
      andStroke: '#38bdf8',
      andText: '#bae6fd',
      orFill: 'rgba(245, 158, 11, 0.20)',
      orStroke: '#f59e0b',
      orText: '#fde68a',
      voteFill: 'rgba(45, 212, 191, 0.20)',
      voteStroke: '#2dd4bf',
      voteText: '#99f6e4',
      notFill: 'rgba(192, 132, 252, 0.20)',
      notStroke: '#c084fc',
      leafFill: 'rgba(52, 211, 153, 0.16)',
      leafStroke: '#34d399',
      transferFill: 'rgba(148, 163, 184, 0.22)',
      transferStroke: '#cbd5e1',
      transferText: '#f8fafc',
      activeEdge: '#fb7185',
      activeBg: 'rgba(244, 63, 94, 0.14)',
      ccfAccent: '#c084fc',
      ccfBg: 'rgba(168, 85, 247, 0.22)',
      selectedStroke: '#38bdf8',
      flagTrue: '#ef4444',
      flagFalse: '#22c55e',
      pillBg: 'rgba(15, 23, 42, 0.80)',
    },
    light: {
      canvasBg: '#f8fafc',
      gridDot: 'rgba(100, 116, 139, 0.18)',
      cardBg: '#ffffff',
      cardBorder: '#cbd5e1',
      title: '#0f172a',
      desc: '#475569',
      muted: '#64748b',
      line: '#94a3b8',
      andFill: '#dbeafe',
      andStroke: '#2563eb',
      andText: '#1d4ed8',
      orFill: '#fef3c7',
      orStroke: '#d97706',
      orText: '#b45309',
      voteFill: '#ccfbf1',
      voteStroke: '#0d9488',
      voteText: '#0f766e',
      notFill: '#f3e8ff',
      notStroke: '#9333ea',
      leafFill: '#ecfdf5',
      leafStroke: '#059669',
      transferFill: '#e2e8f0',
      transferStroke: '#475569',
      transferText: '#1e293b',
      activeEdge: '#e11d48',
      activeBg: '#fff1f2',
      ccfAccent: '#7c3aed',
      ccfBg: '#f3e8ff',
      selectedStroke: '#2563eb',
      flagTrue: '#dc2626',
      flagFalse: '#16a34a',
      pillBg: '#f1f5f9',
    },
  };

  function riskHeatColor(fv, maxFv) {
    if (!fv || fv <= 0 || maxFv <= 0) return null;
    const ratio = Math.min(1, fv / maxFv);
    if (ratio >= 0.65) return '#f97316';
    if (ratio >= 0.30) return '#eab308';
    if (ratio >= 0.10) return '#84cc16';
    return '#10b981';
  }

  function createCaftaViewer(opts) {
    const svg = opts.svg;
    const minimapSvg = opts.minimapSvg;
    const payload = opts.payload;
    const onSelectNode = opts.onSelectNode || (() => {});
    const onBreadcrumbChange = opts.onBreadcrumbChange || (() => {});
    const onZoomChange = opts.onZoomChange || (() => {});

    const state = {
      themeName: opts.initialTheme || 'dark',
      orientation: 'vertical',
      compact: true,
      riskHeat: true,
      collapsedIds: new Set(),
      focusNodeId: null,
      selectedNodeId: null,
      searchMatches: new Set(),
      highlightDirectKeys: new Set(),
      highlightCcfKeys: new Set(),
      activeCcfLabel: '',
      flags: new Map(),
      view: { x: 0, y: 0, scale: 1 },
      model: null,
      layout: null,
    };

    function rebuildModel() {
      state.model = buildModel(payload.compiledTree, payload.compiledBed || {}, payload.solve, { compact: state.compact });
      if (state.focusNodeId && !state.model.nodesById.has(state.focusNodeId)) state.focusNodeId = null;
      if (state.selectedNodeId && !state.model.nodesById.has(state.selectedNodeId)) state.selectedNodeId = null;
    }

    function getPageRoot() {
      if (state.focusNodeId && state.model.nodesById.has(state.focusNodeId)) {
        return state.model.nodesById.get(state.focusNodeId);
      }
      return state.model.root;
    }

    function getBreadcrumbs() {
      const chain = [];
      let cur = getPageRoot();
      while (cur) {
        chain.unshift({ id: cur.id, label: cur.shortTitle || cur.title });
        cur = cur.parent;
      }
      return chain;
    }

    function expandAncestorsOf(node) {
      let p = node && node.parent;
      while (p) {
        state.collapsedIds.delete(p.id);
        p = p.parent;
      }
    }

    function render() {
      const theme = THEMES[state.themeName] || THEMES.dark;
      svg.style.backgroundColor = theme.canvasBg;

      const pageRoot = getPageRoot();
      const layout = layoutTree(pageRoot, state.collapsedIds, state.orientation);
      state.layout = layout;

      const hasCutSet = state.highlightDirectKeys.size > 0 || state.highlightCcfKeys.size > 0;
      const trace = traceCutSet(pageRoot, state.highlightDirectKeys, state.highlightCcfKeys);
      const flagStates = evaluateFlags(state.model.root, state.flags);

      while (svg.firstChild) svg.removeChild(svg.firstChild);

      const defs = svgEl('defs');
      const pat = svgEl('pattern', { id: 'caftaGrid', width: 24, height: 24, patternUnits: 'userSpaceOnUse' });
      pat.appendChild(svgEl('circle', { cx: 1.5, cy: 1.5, r: 1, fill: theme.gridDot }));
      defs.appendChild(pat);

      const filt = svgEl('filter', { id: 'cardShadow', x: '-10%', y: '-10%', width: '120%', height: '130%' });
      filt.appendChild(svgEl('feDropShadow', { dx: 0, dy: 2, stdDeviation: 3, 'flood-color': '#000', 'flood-opacity': state.themeName === 'dark' ? '0.35' : '0.10' }));
      defs.appendChild(filt);
      svg.appendChild(defs);

      svg.appendChild(svgEl('rect', { width: '100%', height: '100%', fill: 'url(#caftaGrid)' }));

      const vp = svgEl('g', {
        id: 'caftaViewport',
        transform: `translate(${state.view.x}, ${state.view.y}) scale(${state.view.scale})`,
      });
      svg.appendChild(vp);

      // 1. Orthogonal bus edges
      const edgeLayer = svgEl('g', { class: 'edges' });
      const activeEdgeLayer = svgEl('g', { class: 'edges-active' });
      vp.appendChild(edgeLayer);
      vp.appendChild(activeEdgeLayer);

      const isHoriz = state.orientation === 'horizontal';
      for (const e of layout.edges) {
        const edgeKey = e.from.node.id + '->' + e.to.node.id;
        const isActive = trace.activeEdges.has(edgeKey);
        const childFlag = flagStates.get(e.to.node.id);

        let d;
        if (e.stacked) {
          // Vertical feeder bus down from parent gate to stacked basic-event circle on the left of each leaf card
          const sx = e.from.x + e.from.w / 2;
          const sy = e.from.y + e.from.cardH + 34;
          const bx = e.busX - 10;
          const midY = sy + 12;
          const ty = e.to.y + e.to.cardH / 2;
          const tx = e.to.x - 24;
          d = `M ${sx} ${sy} L ${sx} ${midY} L ${bx} ${midY} L ${bx} ${ty} L ${tx} ${ty}`;
        } else if (isHoriz) {
          const x1 = e.from.x + e.from.w;
          const y1 = e.from.y + e.from.cardH / 2;
          const x2 = e.to.x;
          const y2 = e.to.y + e.to.cardH / 2;
          const mx = (x1 + x2) / 2;
          d = `M ${x1} ${y1} L ${mx} ${y1} L ${mx} ${y2} L ${x2} ${y2}`;
        } else {
          const x1 = e.from.x + e.from.w / 2;
          const y1 = e.from.y + e.from.cardH + 35;
          const x2 = e.to.x + e.to.w / 2;
          const y2 = e.to.y;
          const my = y1 + (y2 - y1) * 0.45;
          d = `M ${x1} ${y1} L ${x1} ${my} L ${x2} ${my} L ${x2} ${y2}`;
        }

        const strokeColor = isActive
          ? theme.activeEdge
          : childFlag === 'TRUE'
          ? theme.flagTrue
          : childFlag === 'FALSE'
          ? theme.flagFalse
          : theme.line;

        const pathEl = svgEl('path', {
          d,
          fill: 'none',
          stroke: strokeColor,
          'stroke-width': isActive ? 3.2 : childFlag ? 2.2 : 1.5,
          'stroke-linejoin': 'round',
          opacity: hasCutSet && !isActive ? 0.36 : 1,
        });
        (isActive ? activeEdgeLayer : edgeLayer).appendChild(pathEl);
      }

      // 2. Nodes
      const nodeLayer = svgEl('g', { class: 'nodes' });
      vp.appendChild(nodeLayer);

      const ccfHitRects = [];

      for (const rec of layout.placed) {
        const n = rec.node;
        const isActive = trace.activeNodes.has(n.id);
        const isCcfHit = trace.ccfNodes.has(n.id);
        const isSelected = state.selectedNodeId === n.id;
        const isSearchHit = state.searchMatches.has(n.id);
        const fState = flagStates.get(n.id);
        const dimmed = hasCutSet && !isActive;

        if (isCcfHit) ccfHitRects.push(rec);

        const fv = n.importance ? n.importance.fv : null;
        const heatCol = (state.riskHeat && n.isLeaf) ? riskHeatColor(fv, state.model.maxFv) : null;

        const g = svgEl('g', {
          class: 'ft-node',
          'data-node-id': n.id,
          style: `cursor:pointer; opacity:${dimmed ? 0.38 : 1};`,
        });

        // Semantic gate/event type color (always preserved!)
        const typeColor = n.isLeaf
          ? (heatCol || (n.ccfGroups.length ? theme.ccfAccent : theme.leafStroke))
          : n.type === 'AND'
          ? theme.andStroke
          : n.type === 'VOTING'
          ? theme.voteStroke
          : n.type === 'NOT'
          ? theme.notStroke
          : theme.orStroke;

        const borderColor = isSelected
          ? theme.selectedStroke
          : isSearchHit
          ? '#facc15'
          : isCcfHit
          ? theme.ccfAccent
          : isActive
          ? theme.activeEdge
          : fState === 'TRUE'
          ? theme.flagTrue
          : fState === 'FALSE'
          ? theme.flagFalse
          : theme.cardBorder;

        g.appendChild(svgEl('rect', {
          x: rec.x,
          y: rec.y,
          width: rec.w,
          height: rec.cardH,
          rx: 7,
          ry: 7,
          fill: isCcfHit ? theme.ccfBg : isActive ? theme.activeBg : theme.cardBg,
          stroke: borderColor,
          'stroke-width': (isSelected || isSearchHit || isActive || isCcfHit) ? 2.4 : 1.2,
          filter: 'url(#cardShadow)',
        }));

        // Top semantic accent bar always reflects gate/event type (blue=AND, amber=OR, green/heat=BE, purple=CCF)
        g.appendChild(svgEl('path', {
          d: `M ${rec.x + 7} ${rec.y} L ${rec.x + rec.w - 7} ${rec.y} Q ${rec.x + rec.w} ${rec.y} ${rec.x + rec.w} ${rec.y + 4} L ${rec.x} ${rec.y + 4} Q ${rec.x} ${rec.y} ${rec.x + 7} ${rec.y} Z`,
          fill: isCcfHit ? theme.ccfAccent : typeColor,
        }));

        // Monospace Title
        const maxTitleChars = 19;
        const titleTxt = n.title.length > maxTitleChars ? n.title.slice(0, maxTitleChars - 1) + '…' : n.title;
        g.appendChild(svgEl('text', {
          x: rec.x + 8,
          y: rec.y + 19,
          fill: theme.title,
          'font-size': '11',
          'font-weight': '700',
          'font-family': 'var(--mono)',
        }, titleTxt));

        if (fState) {
          const fw = 34;
          g.appendChild(svgEl('rect', {
            x: rec.x + rec.w - fw - 5, y: rec.y + 7, width: fw, height: 13, rx: 3,
            fill: fState === 'TRUE' ? theme.flagTrue : theme.flagFalse,
          }));
          g.appendChild(svgEl('text', {
            x: rec.x + rec.w - fw / 2 - 5, y: rec.y + 16.5, 'text-anchor': 'middle',
            fill: '#ffffff', 'font-size': '8', 'font-weight': '800', 'font-family': 'var(--mono)',
          }, fState));
        }

        // Wrapped Description (2 crisp lines)
        const descLines = splitLines(n.description || (n.isLeaf ? '' : `${n.children.length} inputs · ${n.subtreeLeaves} BE`), 23, 2);
        descLines.forEach((ln, idx) => {
          g.appendChild(svgEl('text', {
            x: rec.x + 8,
            y: rec.y + 32 + idx * 11.5,
            fill: theme.desc,
            'font-size': '9.3',
          }, ln));
        });

        // Bottom metadata row
        const botY = rec.y + rec.cardH - 7;
        if (n.probability !== null && n.probability !== undefined) {
          g.appendChild(svgEl('text', {
            x: rec.x + 8,
            y: botY,
            fill: isCcfHit ? theme.ccfAccent : typeColor,
            'font-size': '9.8',
            'font-weight': '700',
            'font-family': 'var(--mono)',
          }, (n === state.model.root ? 'Q=' : 'p=') + fmtProb(n.probability)));
        }

        if (n.isLeaf && fv !== null && fv > 0.001) {
          g.appendChild(svgEl('text', {
            x: rec.x + rec.w - 8,
            y: botY,
            'text-anchor': 'end',
            fill: heatCol || theme.muted,
            'font-size': '9',
            'font-weight': '700',
            'font-family': 'var(--mono)',
          }, `FV ${(fv * 100).toFixed(1)}%`));
        } else if (!n.isLeaf && n.children.length > 0) {
          const btnX = rec.x + rec.w - 22;
          const btnY = rec.y + rec.cardH - 19;
          const toggleG = svgEl('g', { class: 'toggle-collapse', 'data-toggle-id': n.id, style: 'cursor:pointer;' });
          toggleG.appendChild(svgEl('rect', {
            x: btnX, y: btnY, width: 16, height: 13, rx: 3,
            fill: theme.pillBg, stroke: theme.cardBorder, 'stroke-width': 1,
          }));
          toggleG.appendChild(svgEl('text', {
            x: btnX + 8, y: btnY + 10, 'text-anchor': 'middle',
            fill: theme.title, 'font-size': '10.5', 'font-weight': '700',
          }, rec.collapsed ? '+' : '−'));
          toggleG.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (state.collapsedIds.has(n.id)) state.collapsedIds.delete(n.id);
            else state.collapsedIds.add(n.id);
            render();
          });
          g.appendChild(toggleG);
        }

        drawSymbol(g, rec, theme, fState, isActive, isCcfHit, heatCol);

        const tip = [n.shortTitle, n.description, n.probability != null ? `Prob: ${fmtProb(n.probability)}` : ''].filter(Boolean).join('\n');
        g.appendChild(svgEl('title', null, tip));

        g.addEventListener('click', (ev) => {
          ev.stopPropagation();
          state.selectedNodeId = n.id;
          render();
          onSelectNode(n, flagStates.get(n.id));
        });
        g.addEventListener('dblclick', (ev) => {
          ev.stopPropagation();
          if (!n.isLeaf) {
            state.collapsedIds.delete(n.id);
            state.focusNodeId = n.id;
            render();
            fitToView();
            onBreadcrumbChange(getBreadcrumbs());
          }
        });

        nodeLayer.appendChild(g);
      }

      // 3. Draw vivid purple dashed CCF coupling arc connecting CCF member basic events cleanly below the tree!
      if (ccfHitRects.length >= 2) {
        ccfHitRects.sort((a, b) => a.x - b.x);
        const first = ccfHitRects[0];
        const last = ccfHitRects[ccfHitRects.length - 1];
        // For stacked leaves, route down cleanly from the CCF circle on the left edge (avoiding cards below)
        const x1 = first.stacked ? (first.x - 14) : (first.x + first.w / 2);
        const y1 = first.stacked ? (first.y + first.cardH / 2 + 12) : (first.y + first.cardH + 34);
        const x2 = last.stacked ? (last.x - 14) : (last.x + last.w / 2);
        const y2 = last.stacked ? (last.y + last.cardH / 2 + 12) : (last.y + last.cardH + 34);
        const treeBottom = layout.placed.reduce((m, r) => Math.max(m, r.y + r.h), Math.max(y1, y2));
        const arcY = treeBottom + 24;
        const ccfLayer = svgEl('g', { class: 'ccf-coupling' });
        ccfLayer.appendChild(svgEl('path', {
          d: `M ${x1} ${y1} L ${x1} ${arcY - 10} Q ${x1} ${arcY} ${x1 + 12} ${arcY} L ${x2 - 12} ${arcY} Q ${x2} ${arcY} ${x2} ${arcY - 10} L ${x2} ${y2}`,
          fill: 'none',
          stroke: theme.ccfAccent,
          'stroke-width': 2.2,
          'stroke-dasharray': '6,4',
        }));
        const pillText = state.activeCcfLabel || 'Common-Cause Failure';
        const pw = Math.max(116, pillText.length * 7.2 + 18);
        const mx = (x1 + x2) / 2;
        ccfLayer.appendChild(svgEl('rect', {
          x: mx - pw / 2, y: arcY - 11, width: pw, height: 22, rx: 11,
          fill: theme.canvasBg, stroke: theme.ccfAccent, 'stroke-width': 1.8,
        }));
        ccfLayer.appendChild(svgEl('text', {
          x: mx, y: arcY + 4, 'text-anchor': 'middle',
          fill: theme.ccfAccent, 'font-size': '10.5', 'font-weight': '800', 'font-family': 'var(--mono)',
        }, pillText));
        vp.appendChild(ccfLayer);
      }

      updateMinimap(layout, theme, trace);
      onBreadcrumbChange(getBreadcrumbs());
      onZoomChange(Math.round(state.view.scale * 100));
    }

    function updateMinimap(layout, theme, trace) {
      if (!minimapSvg) return;
      while (minimapSvg.firstChild) minimapSvg.removeChild(minimapSvg.firstChild);
      const b = layout.bounds;
      const mw = 156, mh = 92;
      const sc = Math.min((mw - 10) / Math.max(1, b.w), (mh - 10) / Math.max(1, b.h));
      const ox = (mw - b.w * sc) / 2 - b.x * sc;
      const oy = (mh - b.h * sc) / 2 - b.y * sc;

      for (const e of layout.edges) {
        const x1 = (e.from.x + e.from.w / 2) * sc + ox;
        const y1 = (e.from.y + e.from.cardH) * sc + oy;
        const x2 = (e.to.x + e.to.w / 2) * sc + ox;
        const y2 = e.to.y * sc + oy;
        minimapSvg.appendChild(svgEl('line', { x1, y1, x2, y2, stroke: theme.line, 'stroke-width': 0.8 }));
      }
      for (const rec of layout.placed) {
        const isActive = trace.activeNodes.has(rec.node.id);
        const isCcf = trace.ccfNodes.has(rec.node.id);
        minimapSvg.appendChild(svgEl('rect', {
          x: rec.x * sc + ox,
          y: rec.y * sc + oy,
          width: Math.max(2.5, rec.w * sc),
          height: Math.max(2.5, rec.cardH * sc),
          fill: isCcf ? theme.ccfAccent : isActive ? theme.activeEdge : (rec.node.isLeaf ? theme.leafStroke : (rec.node.type === 'AND' ? theme.andStroke : theme.orStroke)),
          opacity: isActive ? 1 : 0.72,
        }));
      }

      const rect = svg.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const vx = (-state.view.x / state.view.scale) * sc + ox;
        const vy = (-state.view.y / state.view.scale) * sc + oy;
        const vw = (rect.width / state.view.scale) * sc;
        const vh = (rect.height / state.view.scale) * sc;
        minimapSvg.appendChild(svgEl('rect', {
          x: vx, y: vy, width: Math.max(8, vw), height: Math.max(6, vh),
          fill: 'rgba(56, 189, 248, 0.14)',
          stroke: '#38bdf8',
          'stroke-width': 1.2,
          rx: 2,
        }));
      }
    }

    function applyTransform() {
      const vp = svg.querySelector('#caftaViewport');
      if (vp) vp.setAttribute('transform', `translate(${state.view.x}, ${state.view.y}) scale(${state.view.scale})`);
      if (state.layout) {
        const pageRoot = getPageRoot();
        const trace = traceCutSet(pageRoot, state.highlightDirectKeys, state.highlightCcfKeys);
        updateMinimap(state.layout, THEMES[state.themeName] || THEMES.dark, trace);
      }
      onZoomChange(Math.round(state.view.scale * 100));
    }

    function fitBox(b) {
      const rect = svg.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      const sx = (rect.width - 32) / Math.max(1, b.w);
      const sy = (rect.height - 44) / Math.max(1, b.h);
      state.view.scale = Math.min(1.15, Math.max(0.28, Math.min(sx, sy)));
      state.view.x = (rect.width - b.w * state.view.scale) / 2 - b.x * state.view.scale;
      state.view.y = 18 + Math.max(0, (rect.height - 44 - b.h * state.view.scale) / 2) - b.y * state.view.scale;
      applyTransform();
    }

    function fitToView() {
      if (!state.layout) return;
      fitBox(state.layout.bounds);
    }

    function fitToActiveTrace() {
      if (!state.layout) return;
      const trace = traceCutSet(getPageRoot(), state.highlightDirectKeys, state.highlightCcfKeys);
      const activeRects = state.layout.placed.filter((r) => trace.activeNodes.has(r.node.id));
      if (activeRects.length === 0) { fitToView(); return; }
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const r of activeRects) {
        if (r.x < minX) minX = r.x;
        if (r.y < minY) minY = r.y;
        if (r.x + r.w > maxX) maxX = r.x + r.w;
        if (r.y + r.h > maxY) maxY = r.y + r.h;
      }
      // Leave extra room below if CCF coupling bracket is drawn below the tree
      let extraBot = 28;
      if (trace.ccfNodes.size >= 2) {
        const treeBottom = state.layout.placed.reduce((m, r) => Math.max(m, r.y + r.h), maxY);
        extraBot = Math.max(48, (treeBottom - maxY) + 56);
      }
      fitBox({ x: minX - 48, y: minY - 36, w: (maxX - minX) + 96, h: (maxY - minY) + 48 + extraBot });
    }

    function panToNode(nodeId) {
      const node = state.model.nodesById.get(nodeId);
      if (!node) return;
      expandAncestorsOf(node);
      render();
      if (!node._rect) return;
      const rect = svg.getBoundingClientRect();
      const targetScale = Math.max(state.view.scale, 0.9);
      state.view.scale = targetScale;
      state.view.x = rect.width / 2 - (node._rect.x + node._rect.w / 2) * targetScale;
      state.view.y = rect.height / 2 - (node._rect.y + node._rect.h / 2) * targetScale;
      applyTransform();
    }

    let dragging = false, lastPt = null;
    svg.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      dragging = true;
      lastPt = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('mouseup', () => { dragging = false; });
    window.addEventListener('mousemove', (e) => {
      if (!dragging || !lastPt) return;
      state.view.x += e.clientX - lastPt.x;
      state.view.y += e.clientY - lastPt.y;
      lastPt = { x: e.clientX, y: e.clientY };
      applyTransform();
    });
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const rect = svg.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      state.view.x = mx - (mx - state.view.x) * factor;
      state.view.y = my - (my - state.view.y) * factor;
      state.view.scale = Math.max(0.15, Math.min(3.5, state.view.scale * factor));
      applyTransform();
    }, { passive: false });

    svg.addEventListener('click', () => {
      if (state.selectedNodeId) {
        state.selectedNodeId = null;
        render();
        onSelectNode(null, null);
      }
    });

    function exportStandaloneSvg() {
      const b = state.layout.bounds;
      const clone = svg.cloneNode(true);
      clone.setAttribute('xmlns', SVG_NS);
      clone.setAttribute('width', Math.ceil(b.w));
      clone.setAttribute('height', Math.ceil(b.h));
      clone.setAttribute('viewBox', `${b.x} ${b.y} ${b.w} ${b.h}`);
      const vp = clone.querySelector('#caftaViewport');
      if (vp) vp.setAttribute('transform', 'translate(0, 0) scale(1)');
      const styleEl = svgEl('style', null, 'text { font-family: system-ui, -apple-system, Segoe UI, sans-serif; } [font-family="var(--mono)"] { font-family: ui-monospace, Consolas, monospace; }');
      clone.insertBefore(styleEl, clone.firstChild);
      return '<?xml version="1.0" encoding="UTF-8"?>\n' + clone.outerHTML;
    }

    rebuildModel();
    render();
    fitToView();

    return {
      state,
      render,
      fitToView,
      fitToActiveTrace,
      zoomBy(factor) {
        const rect = svg.getBoundingClientRect();
        const mx = rect.width / 2, my = rect.height / 2;
        state.view.x = mx - (mx - state.view.x) * factor;
        state.view.y = my - (my - state.view.y) * factor;
        state.view.scale = Math.max(0.15, Math.min(3.5, state.view.scale * factor));
        applyTransform();
      },
      setTheme(t) { state.themeName = t; render(); },
      setOrientation(o) { state.orientation = o; render(); fitToView(); },
      setCompact(c) { state.compact = c; state.collapsedIds.clear(); rebuildModel(); render(); fitToView(); },
      setRiskHeat(h) { state.riskHeat = h; render(); },
      focusNode(id) {
        state.focusNodeId = id || null;
        if (id) state.collapsedIds.delete(id);
        render();
        fitToView();
      },
      collapseAllDepth(depth) {
        state.collapsedIds.clear();
        const walk = (n, d) => {
          if (!n.isLeaf && d >= depth) { state.collapsedIds.add(n.id); return; }
          n.children.forEach((c) => walk(c, d + 1));
        };
        walk(getPageRoot(), 0);
        render();
        fitToView();
      },
      expandAll() {
        state.collapsedIds.clear();
        render();
        fitToView();
      },
      selectCutSet(cs) {
        state.highlightDirectKeys = new Set();
        state.highlightCcfKeys = new Set();
        state.activeCcfLabel = '';
        if (cs) {
          for (const ev of (cs.events || [])) {
            if (ev.isCcf && Array.isArray(ev.ccfMembers) && ev.ccfMembers.length > 0) {
              state.activeCcfLabel = ev.display;
              for (const mk of ev.ccfMembers) state.highlightCcfKeys.add(mk);
            } else {
              state.highlightDirectKeys.add(ev.key);
            }
          }
          for (const n of state.model.nodesById.values()) {
            if (n.isLeaf && (state.highlightDirectKeys.has(n.eventKey) || state.highlightCcfKeys.has(n.eventKey))) {
              expandAncestorsOf(n);
            }
          }
        }
        render();
        if (cs) fitToActiveTrace();
        else fitToView();
      },
      search(query) {
        const q = String(query || '').trim().toLowerCase();
        state.searchMatches = new Set();
        if (!q) { render(); return []; }
        const hits = [];
        for (const n of state.model.nodesById.values()) {
          const hay = (n.shortTitle + ' ' + n.title + ' ' + n.description).toLowerCase();
          if (hay.includes(q)) {
            state.searchMatches.add(n.id);
            hits.push(n);
          }
        }
        if (hits.length > 0) {
          state.selectedNodeId = hits[0].id;
          panToNode(hits[0].id);
          onSelectNode(hits[0], evaluateFlags(state.model.root, state.flags).get(hits[0].id));
        } else {
          render();
        }
        return hits;
      },
      setFlag(eventKey, val) {
        if (!val) state.flags.delete(eventKey);
        else state.flags.set(eventKey, val);
        render();
        if (state.selectedNodeId) {
          const n = state.model.nodesById.get(state.selectedNodeId);
          if (n) onSelectNode(n, evaluateFlags(state.model.root, state.flags).get(n.id));
        }
      },
      clearFlags() { state.flags.clear(); render(); },
      jumpToNode(id) {
        const n = state.model.nodesById.get(id);
        if (!n) return;
        let cur = n;
        let inFocus = !state.focusNodeId;
        while (cur) {
          if (cur.id === state.focusNodeId) { inFocus = true; break; }
          cur = cur.parent;
        }
        if (!inFocus) state.focusNodeId = null;
        state.selectedNodeId = n.id;
        panToNode(n.id);
        onSelectNode(n, evaluateFlags(state.model.root, state.flags).get(n.id));
      },
      exportStandaloneSvg,
    };
  }

  global.KUREAS_CAFTA = { createCaftaViewer, fmtProb, cleanEventKey };
})(typeof window !== 'undefined' ? window : globalThis);
