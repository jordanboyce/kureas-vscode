/* KUREAS-FTDRAW (KUREAS-SYS 1.8.71): the fault tree graphics engine of KUREAS-FTL 1.7.28 - layout (calculateLayout,
   getTreeBounds) and drawing (drawTree, drawNode, drawEdge, drawBETable, getNodeColor) - copied unchanged apart from:
   (0) 1.8.72: the report figure pager is included as well (ftlPlanTreeParts, ftlRenderPlannedParts, ftlDrawPart);
   (1) formatProbability defers to the caller's formatter, so probabilities read as elsewhere in KUREAS-SYS;
   (2) a NOT gate may carry its own header text (node._hdr): a SYS NOT gate has one input, FTL labels it "NOT OR".
   Everything is private to this block; KUREAS-SYS uses KUREAS_FTDRAW.sysStyle / fromSysTree / draw / toCanvas / hit. */
const KUREAS_FTDRAW=(function(){
let csHighlight=null;let _fmtProb=null;const FTL_RENDER={_drawing:false,fn:null};const REPORT_DEFAULT_PAGE={size:{width:12240,height:15840},margin:{top:1440,right:1440,bottom:1440,left:1440,header:720,footer:720}};
function getFontSizeMultiplier(setting){switch(setting){case'very-small':return 0.65;case'small':return 0.8;case'large':return 1.2;case'very-large':return 1.45;default:return 1.0;}}// Get node size multiplier based on setting
function getNodeSizeMultiplier(setting){switch(setting){case'small':return 0.8;case'large':return 1.2;default:return 1.0;}}// Get font family based on setting
function getFontFamily(setting){if(setting==='serif'){return'Georgia, serif';}else if(setting==='monospace'){return'Courier New, monospace';}else{return'Arial, sans-serif';}}// Get tree spacing multiplier based on setting
function getTreeSpacingMultiplier(setting){switch(setting){case'small':return 0.85;case'large':return 1.5;default:return 1.0;// medium
}}// Get background style based on setting
function getBackgroundStyle(setting){switch(setting){case'dark':return{backgroundColor:'#000000',color:'#ffffff'};case'light':return{backgroundColor:'#ffffff',color:'#000000'};case'grid':return{backgroundColor:'#ffffff',backgroundImage:'linear-gradient(#add8e6 1px, transparent 1px), linear-gradient(90deg, #add8e6 1px, transparent 1px)',backgroundSize:'20px 20px',color:'#000000'};case'engineering':return{backgroundColor:'#e3fce3',backgroundImage:'linear-gradient(#7CA37C 1px, transparent 1px), linear-gradient(90deg, #7CA37C 1px, transparent 1px)',backgroundSize:'20px 20px',color:'#000000'};default:return{backgroundColor:'#ffffff',color:'#000000'};}}// Format probability in scientific notation
function formatProbability(prob,digits){if(_fmtProb)return _fmtProb(prob,digits);if(!prob||prob===0)return'0.0E+0';const exponent=Math.floor(Math.log10(Math.abs(prob)));const mantissa=prob/Math.pow(10,exponent);if(digits==='0'){return`${Math.round(mantissa)}.E${exponent>=0?'+':''}${exponent}`;}else if(digits==='1'){return`${mantissa.toFixed(1)}E${exponent>=0?'+':''}${exponent}`;}else if(digits==='2'){return`${mantissa.toFixed(2)}E${exponent>=0?'+':''}${exponent}`;}return'';}
function calculateLayout(node,nodeMultiplier=1,spacingMultiplier=1,layoutMode='compact',stackEvents=false){const nodeWidth=160*nodeMultiplier;const nodeHeight=80*nodeMultiplier;const levelHeight=150*nodeMultiplier*spacingMultiplier;/* Minimal gap between siblings (just enough to see separation) */const minGap=5*nodeMultiplier*spacingMultiplier;
/* Stacked basic events (setting): a gate's basic events (two or more) form one column below it, one event under
   the next, joined by a trunk line on the column's left (drawn by drawEdge). The column takes the place of the
   first of those events among the gate's children; gates and transfers keep their places. */
const trunkPad=26*nodeMultiplier;const stackStep=nodeHeight+14*nodeMultiplier*spacingMultiplier;const sMode=stackEvents===true?'on':(stackEvents||'off');/* 'In Table': a gate's basic events are rows of one box as wide as a gate box */const tblHead=16*nodeMultiplier,tblRow=26*nodeMultiplier;const tblH=k=>tblHead+k*tblRow+4*nodeMultiplier;
const clear=n=>{if(!n)return;n._kids=null;n._stacked=false;n._inTable=null;(n.children||[]).forEach(clear);};clear(node);
const kidsOf=n=>{if(n._kids)return n._kids;const ch=n.children||[];let kids=ch;if(sMode==='on'||sMode==='table'){const evs=ch.filter(c=>c&&c.type==='EVENT'&&!(c.children&&c.children.length));if(evs.length>=(sMode==='table'?1:2)){kids=[];let put=false;ch.forEach(c=>{if(evs.indexOf(c)>=0){if(!put){kids.push(sMode==='table'?{_table:evs}:{_stack:evs});put=true;}}else kids.push(c);});}}n._kids=kids;return kids;};
const stackLevels=k=>Math.max(1,Math.ceil(((k-1)*stackStep+nodeHeight)/levelHeight));
const tblLevels=k=>1+Math.ceil(Math.max(0,tblH(k)-nodeHeight)/levelHeight);const placeTable=(p,x,y)=>{const tbl={x,top:y-nodeHeight/2,h:tblH(p._table.length),rowH:tblRow,headH:tblHead,events:p._table,head:p._table[0]};p._table.forEach((e,i)=>{e.x=x;e.y=tbl.top+tblHead+(i+0.5)*tblRow;e._inTable=tbl;e._kids=[];});};const placeStack=(p,x,y)=>{p._stack.forEach((e,i)=>{e.x=x+trunkPad/2;e.y=y+i*stackStep;e._stacked=true;e._kids=[];});};
/* Compact layout (default): siblings are packed level by level instead of by whole-subtree width. Each subtree
   keeps its left and right contour (outermost node edges at every depth below it); the next sibling moves right
   only as far as needed to clear the previous siblings at the depths they share, and a parent is centred over its
   first and last child. A short branch next to a wide one (e.g. a transfer beside an N-of-M gate with many inputs)
   then sits beside that gate instead of beyond the far edge of its inputs. */
if(layoutMode!=='classic'){const lay=n=>{if(n._table){const h=nodeWidth/2,L=[],R=[];for(let d=0;d<tblLevels(n._table.length);d++){L.push(-h);R.push(h);}return{l:L,r:R};}if(n._stack){const h=(nodeWidth+trunkPad)/2,L=[],R=[];for(let d=0;d<stackLevels(n._stack.length);d++){L.push(-h);R.push(h);}return{l:L,r:R};}const h=nodeWidth/2;const kids=kidsOf(n);if(!kids.length){n._off=[];return{l:[-h],r:[h]};}const cs=kids.map(lay);const offs=[0];const accL=cs[0].l.slice(),accR=cs[0].r.slice();for(let k=1;k<kids.length;k++){const c=cs[k];let sh=-Infinity;const m=Math.min(accR.length,c.l.length);for(let d=0;d<m;d++)sh=Math.max(sh,accR[d]-c.l[d]+minGap);offs.push(sh);for(let d=0;d<c.l.length;d++){const L=c.l[d]+sh,R=c.r[d]+sh;if(d<accL.length){if(L<accL[d])accL[d]=L;if(R>accR[d])accR[d]=R;}else{accL.push(L);accR.push(R);}}}const mid=(offs[0]+offs[offs.length-1])/2;n._off=offs.map(o=>o-mid);return{l:[-h].concat(accL.map(v=>v-mid)),r:[h].concat(accR.map(v=>v-mid))};};lay(node);const place=(n,x,y)=>{if(n._table){placeTable(n,x,y);return;}if(n._stack){placeStack(n,x,y);return;}n.x=x;n.y=y;(n._kids||[]).forEach((c,k)=>place(c,x+n._off[k],y+levelHeight));};place(node,0,0);return;}
/* Classic layout: each child gets the full width of its subtree */
const widthOf=n=>{if(n._table)return n._w=nodeWidth;if(n._stack)return n._w=nodeWidth+trunkPad;const kids=kidsOf(n);if(!kids.length)return n._w=nodeWidth;let t=0;kids.forEach((c,i)=>{t+=widthOf(c);if(i<kids.length-1)t+=minGap;});return n._w=Math.max(t,nodeWidth);};widthOf(node);
const assign=(n,x,y)=>{if(n._table){placeTable(n,x,y);return;}if(n._stack){placeStack(n,x,y);return;}n.x=x;n.y=y;const kids=n._kids||[];if(!kids.length)return;let t=0;kids.forEach((c,i)=>{t+=c._w;if(i<kids.length-1)t+=minGap;});let cx=x-t/2;kids.forEach((c,i)=>{assign(c,cx+c._w/2,y+levelHeight);cx+=c._w;if(i<kids.length-1)cx+=minGap;});};assign(node,0,0);}// Get bounding box of tree for auto-fit
function getTreeBounds(node,nodeMultiplier=1){let minX=Infinity,maxX=-Infinity;let minY=Infinity,maxY=-Infinity;const nodeWidth=160*nodeMultiplier;const nodeHeight=80*nodeMultiplier;function traverse(node){if(!node)return;minX=Math.min(minX,node.x-nodeWidth/2);maxX=Math.max(maxX,node.x+nodeWidth/2);minY=Math.min(minY,node.y-nodeHeight/2);maxY=Math.max(maxY,node.y+nodeHeight/2);if(node.children){node.children.forEach(child=>traverse(child));}}traverse(node);return{minX,maxX,minY,maxY,width:maxX-minX,height:maxY-minY};}
function getLineThicknessMultiplier(setting){if(setting==='double')return 2;if(setting==='triple')return 3;return 1;// single (default)
}function drawTree(ctx,node,descriptions,project,expandedTransNodes,settings,fontMultiplier,nodeMultiplier,fontFamily,selectedNodeName,findText,dragHoverGate){if(!node)return;if(node._inTable){if(node._inTable.head===node)drawBETable(ctx,node._inTable,descriptions,project,expandedTransNodes,settings,fontMultiplier,nodeMultiplier,fontFamily,selectedNodeName,findText);return;}// Draw edges first (so they appear behind nodes)
if(node.children&&node.children.length>0){node.children.forEach(child=>{if(child._inTable){if(child._inTable.head===child)drawEdge(ctx,node,{name:'',type:'OR',x:child._inTable.x,y:child._inTable.top+40*nodeMultiplier,children:[]},expandedTransNodes,settings,nodeMultiplier);return;}drawEdge(ctx,node,child,expandedTransNodes,settings,nodeMultiplier);});}// Draw node
drawNode(ctx,node,descriptions,project,expandedTransNodes,settings,fontMultiplier,nodeMultiplier,fontFamily,selectedNodeName,findText,dragHoverGate);// Draw children
if(node.children&&node.children.length>0){node.children.forEach(child=>{drawTree(ctx,child,descriptions,project,expandedTransNodes,settings,fontMultiplier,nodeMultiplier,fontFamily,selectedNodeName,findText,dragHoverGate);});}}/* Basic events 'In Table': one box as wide as a gate box, a header band, then one compact row per event:
   name and probability on the first line, the description (and mission time) on the second. */
function drawBETable(ctx,tbl,descriptions,project,expandedTransNodes,settings,fontMultiplier,nodeMultiplier,fontFamily,selectedNodeName,findText){const nm=nodeMultiplier,W=160*nm,x0=tbl.x-W/2,y0=tbl.top,H=tbl.h;const colors=getNodeColor('EVENT',tbl.head,project,expandedTransNodes,settings);const ltMult=getLineThicknessMultiplier(settings&&settings.lineThickness);const r=5;ctx.save();ctx.setLineDash([]);ctx.beginPath();ctx.moveTo(x0+r,y0);ctx.lineTo(x0+W-r,y0);ctx.quadraticCurveTo(x0+W,y0,x0+W,y0+r);ctx.lineTo(x0+W,y0+H-r);ctx.quadraticCurveTo(x0+W,y0+H,x0+W-r,y0+H);ctx.lineTo(x0+r,y0+H);ctx.quadraticCurveTo(x0,y0+H,x0,y0+H-r);ctx.lineTo(x0,y0+r);ctx.quadraticCurveTo(x0,y0,x0+r,y0);ctx.closePath();ctx.fillStyle=colors.fill;ctx.fill();
 /* header band */const hi=ltMult;ctx.fillStyle=settings&&settings.colorMode==='single-color'?ftlSingleColors(settings).header:'rgba(0,0,0,0.1)';ctx.fillRect(x0+hi,y0+hi,W-2*hi,tbl.headH-hi);ctx.fillStyle='black';ctx.font=`bold ${10*fontMultiplier}px ${fontFamily}`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('BASIC EVENTS ('+tbl.events.length+')',tbl.x,y0+tbl.headH/2);
 const ei=descriptions.eventInfo||{};const fit=(t,max)=>{t=String(t||'');if(ctx.measureText(t).width<=max)return t;while(t.length>1&&ctx.measureText(t+'\u2026').width>max)t=t.slice(0,-1);return t+'\u2026';};
 tbl.events.forEach((e,i)=>{const ry=y0+tbl.headH+i*tbl.rowH;const comp=String(e.name).charAt(0)==='/';const base=comp?e.name.slice(1):e.name;
  const hl=(selectedNodeName&&e.name===selectedNodeName)||(!FTL_RENDER._drawing&&csHighlight&&csHighlight.has(base))||(findText&&findText.trim()&&e.name.toLowerCase().includes(findText.trim().toLowerCase()));
  if(hl){ctx.fillStyle=selectedNodeName&&e.name===selectedNodeName?'#fde68a':'#fef08a';ctx.fillRect(x0+hi,ry,W-2*hi,tbl.rowH);}
  if(i>0){ctx.strokeStyle='rgba(0,0,0,0.15)';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x0+4*nm,ry);ctx.lineTo(x0+W-4*nm,ry);ctx.stroke();}
  const d=ei[base]||{};let p=d.Calc_Prob!=null?d.Calc_Prob:d.Prob;if(p!=null&&comp)p=1-p;const pTxt=settings.showProbability!=='hide'&&p!=null&&!isNaN(p)?formatProbability(p,settings.showProbability):'';
  const l1=ry+tbl.rowH*0.32,l2=ry+tbl.rowH*0.74;ctx.textBaseline='middle';ctx.font=`bold ${9.5*fontMultiplier}px ${fontFamily}`;ctx.textAlign='right';ctx.fillStyle=comp?'#dc2626':'black';if(pTxt)ctx.fillText(pTxt,x0+W-4*nm,l1);const pW=pTxt?ctx.measureText(pTxt).width+6*nm:0;
  ctx.textAlign='left';const nameMax=W-8*nm-pW;if(comp){ctx.fillStyle='#dc2626';ctx.fillText('/',x0+4*nm,l1);const sw=ctx.measureText('/').width;ctx.fillStyle='black';ctx.fillText(fit(base,nameMax-sw),x0+4*nm+sw,l1);}else{ctx.fillStyle='black';ctx.fillText(fit(base,nameMax),x0+4*nm,l1);}
  const desc=descriptions.lookupEvent?descriptions.lookupEvent(base):(descriptions.events||{})[base];const mt=parseFloat(d.MissionTime!=null?d.MissionTime:d.Mission);const l2t=(settings.showMissionTime==='yes'&&mt>0?'MT '+(+mt.toPrecision(4))+' hr \u00b7 ':'')+(desc||'');if(l2t){ctx.font=`${8*fontMultiplier}px ${fontFamily}`;ctx.fillStyle='#374151';ctx.fillText(fit(l2t,W-8*nm),x0+4*nm,l2);}});
 ctx.beginPath();ctx.moveTo(x0+r,y0);ctx.lineTo(x0+W-r,y0);ctx.quadraticCurveTo(x0+W,y0,x0+W,y0+r);ctx.lineTo(x0+W,y0+H-r);ctx.quadraticCurveTo(x0+W,y0+H,x0+W-r,y0+H);ctx.lineTo(x0+r,y0+H);ctx.quadraticCurveTo(x0,y0+H,x0,y0+H-r);ctx.lineTo(x0,y0+r);ctx.quadraticCurveTo(x0,y0,x0+r,y0);ctx.closePath();ctx.strokeStyle=colors.stroke;ctx.lineWidth=2*ltMult;ctx.stroke();ctx.restore();}
function drawNode(ctx,node,descriptions,project,expandedTransNodes,settings,fontMultiplier,nodeMultiplier,fontFamily,selectedNodeName,findText,dragHoverGate){const colors=getNodeColor(node.type,node,project,expandedTransNodes,settings);const ltMult=getLineThicknessMultiplier(settings?.lineThickness);const nodeWidth=160*nodeMultiplier;const nodeHeight=80*nodeMultiplier;const isSelected=selectedNodeName&&node.name===selectedNodeName;const _csHL=!isSelected&&!FTL_RENDER._drawing&&!!csHighlight&&node.type==='EVENT'&&csHighlight.has(String(node.name).replace(/^\//,''));/* event of the cut set picked in the Cut Sets window */// Draw highlight glow ring behind selected node
if(isSelected||_csHL){const glowColor=isSelected?'#f59e0b':'#eab308';// amber (selected) / yellow (cut set)
const glowSize=8*nodeMultiplier;ctx.save();ctx.shadowColor=glowColor;ctx.shadowBlur=18*nodeMultiplier;ctx.strokeStyle=glowColor;ctx.lineWidth=3*nodeMultiplier*ltMult;const isTransGateCheck=node.type==='TRAN'||node.transferTo;const isEvent=node.type==='EVENT';if(isTransGateCheck){const h=62*nodeMultiplier,w=76*nodeMultiplier;ctx.beginPath();ctx.moveTo(node.x,(node.y-9*nodeMultiplier)+h/2+glowSize);ctx.lineTo(node.x-w/2-glowSize,(node.y-9*nodeMultiplier)-h/2-glowSize);ctx.lineTo(node.x+w/2+glowSize,(node.y-9*nodeMultiplier)-h/2-glowSize);ctx.closePath();}else if(isEvent){ctx.beginPath();ctx.ellipse(node.x,node.y,nodeWidth/2+glowSize,nodeHeight/2+glowSize,0,0,Math.PI*2);}else{const r=6*nodeMultiplier;const x=node.x-nodeWidth/2-glowSize,y=node.y-nodeHeight/2-glowSize;const w2=nodeWidth+glowSize*2,h2=nodeHeight+glowSize*2;ctx.beginPath();ctx.moveTo(x+r,y);ctx.lineTo(x+w2-r,y);ctx.arcTo(x+w2,y,x+w2,y+r,r);ctx.lineTo(x+w2,y+h2-r);ctx.arcTo(x+w2,y+h2,x+w2-r,y+h2,r);ctx.lineTo(x+r,y+h2);ctx.arcTo(x,y+h2,x,y+h2-r,r);ctx.lineTo(x,y+r);ctx.arcTo(x,y,x+r,y,r);ctx.closePath();}ctx.stroke();ctx.restore();}// Drag-drop hover highlight — green ring on gate being hovered during drag
if(dragHoverGate&&node.name===dragHoverGate&&node.type!=='EVENT'){const dghColor='#22c55e';const dghSize=10*nodeMultiplier;ctx.save();ctx.shadowColor=dghColor;ctx.shadowBlur=22*nodeMultiplier;ctx.strokeStyle=dghColor;ctx.lineWidth=3*nodeMultiplier*getLineThicknessMultiplier(settings?.lineThickness);const isTransGH=node.type==='TRAN'||node.transferTo;if(isTransGH){const hh=62*nodeMultiplier,wh=76*nodeMultiplier;ctx.beginPath();ctx.moveTo(node.x,(node.y-9*nodeMultiplier)+hh/2+dghSize);ctx.lineTo(node.x-wh/2-dghSize,(node.y-9*nodeMultiplier)-hh/2-dghSize);ctx.lineTo(node.x+wh/2+dghSize,(node.y-9*nodeMultiplier)-hh/2-dghSize);ctx.closePath();}else{const r2=6*nodeMultiplier,x2=node.x-160*nodeMultiplier/2-dghSize,y2=node.y-80*nodeMultiplier/2-dghSize;const w2=160*nodeMultiplier+dghSize*2,h2=80*nodeMultiplier+dghSize*2;ctx.beginPath();ctx.moveTo(x2+r2,y2);ctx.lineTo(x2+w2-r2,y2);ctx.arcTo(x2+w2,y2,x2+w2,y2+r2,r2);ctx.lineTo(x2+w2,y2+h2-r2);ctx.arcTo(x2+w2,y2+h2,x2+w2-r2,y2+h2,r2);ctx.lineTo(x2+r2,y2+h2);ctx.arcTo(x2,y2+h2,x2,y2+h2-r2,r2);ctx.lineTo(x2,y2+r2);ctx.arcTo(x2,y2,x2+r2,y2,r2);ctx.closePath();}ctx.stroke();ctx.restore();}// Draw find-match highlight ring (cyan) behind matched node
const _findMatch=findText&&findText.trim().length>0&&node.name.toLowerCase().includes(findText.trim().toLowerCase());if(_findMatch){const glowColor='#f59e0b';// amber (same as selection)
const glowSize=10*nodeMultiplier;ctx.save();ctx.shadowColor=glowColor;ctx.shadowBlur=22*nodeMultiplier;ctx.strokeStyle=glowColor;ctx.lineWidth=3.5*nodeMultiplier*ltMult;const isTranM=node.type==='TRAN'||node.transferTo;const isEvtM=node.type==='EVENT';if(isTranM){const h=62*nodeMultiplier,w=76*nodeMultiplier;ctx.beginPath();ctx.moveTo(node.x,(node.y-9*nodeMultiplier)+h/2+glowSize);ctx.lineTo(node.x-w/2-glowSize,(node.y-9*nodeMultiplier)-h/2-glowSize);ctx.lineTo(node.x+w/2+glowSize,(node.y-9*nodeMultiplier)-h/2-glowSize);ctx.closePath();}else if(isEvtM){ctx.beginPath();ctx.ellipse(node.x,node.y,nodeWidth/2+glowSize,nodeHeight/2+glowSize,0,0,Math.PI*2);}else{const r=6*nodeMultiplier;const x=node.x-nodeWidth/2-glowSize,y=node.y-nodeHeight/2-glowSize;const w2=nodeWidth+glowSize*2,h2=nodeHeight+glowSize*2;ctx.beginPath();ctx.moveTo(x+r,y);ctx.lineTo(x+w2-r,y);ctx.arcTo(x+w2,y,x+w2,y+r,r);ctx.lineTo(x+w2,y+h2-r);ctx.arcTo(x+w2,y+h2,x+w2-r,y+h2,r);ctx.lineTo(x+r,y+h2);ctx.arcTo(x,y+h2,x,y+h2-r,r);ctx.lineTo(x,y+r);ctx.arcTo(x,y,x+r,y,r);ctx.closePath();}ctx.stroke();ctx.restore();}// Check if this is a TRAN gate (transfer gate) - always draw as triangle if type is TRAN
const isTransGate=node.type==='TRAN'||node.transferTo;if(isTransGate){// Draw triangle for TRAN gates
// Point down when collapsed (default), point up when expanded
const height=62*nodeMultiplier;/* transfer triangle (was 75) */
const width=76*nodeMultiplier;/* (was 90) */
const ty=node.y-(40*nodeMultiplier-height/2);/* the triangle's top is level with the gate boxes on its level */const isExpanded=node.isExpanded||expandedTransNodes&&expandedTransNodes.has(`${node.name}_${node.transferTo}`);ctx.fillStyle=colors.fill;ctx.strokeStyle=colors.stroke;ctx.lineWidth=2*ltMult;ctx.beginPath();if(isExpanded){// Triangle pointing up (expanded state)
ctx.moveTo(node.x,ty-height/2);// Point at top
ctx.lineTo(node.x-width/2,ty+height/2);// Bottom left
ctx.lineTo(node.x+width/2,ty+height/2);// Bottom right
}else{// Triangle pointing down (collapsed state)
ctx.moveTo(node.x,ty+height/2);// Point at bottom
ctx.lineTo(node.x-width/2,ty-height/2);// Top left
ctx.lineTo(node.x+width/2,ty-height/2);// Top right
}ctx.closePath();ctx.fill();ctx.stroke();// Draw text in black - positioned higher in the triangle
ctx.fillStyle='black';const _pgx=!!node._xferLabel;/* page transfer in a report figure */const tranLabelSize=(_pgx?12:9)*fontMultiplier;ctx.font=`bold ${tranLabelSize}px ${fontFamily}`;ctx.textAlign='center';ctx.textBaseline='middle';// Position TRAN label higher (closer to top)
const labelOffset=_pgx?-height*0.38:isExpanded?-height/3:-height/4;ctx.fillText(node._xferLabel||'TRAN',node.x,ty+labelOffset);// Dynamically size transfer name to fit
const maxTransWidth=_pgx?width*0.66:width-10;let fontSize=(_pgx?11:9)*fontMultiplier;const _tw=_pgx?'bold ':'';ctx.font=`${_tw}${fontSize}px ${fontFamily}`;const transferName=node.transferTo||node.name;while(ctx.measureText(transferName).width>maxTransWidth&&fontSize>6*fontMultiplier){fontSize-=0.5;ctx.font=`${_tw}${fontSize}px ${fontFamily}`;}// Position transfer name higher (closer to TRAN label)
const nameOffset=_pgx?-height*0.17:isExpanded?-height/6:-height/12;ctx.fillText(transferName,node.x,ty+nameOffset);// Description of the gate the transfer points to (the top gate of that fault tree)
const _tranDesc=descriptions.lookupGate?(descriptions.lookupGate(transferName)||descriptions.lookupGate(node.name)):(descriptions.gates&&(descriptions.gates[transferName]||descriptions.gates[node.name]));if(_pgx&&node._xferGate){let gfs=11*fontMultiplier;ctx.font=`bold ${gfs}px ${fontFamily}`;while(ctx.measureText(node._xferGate).width>nodeWidth-6&&gfs>7*fontMultiplier){gfs-=0.5;ctx.font=`bold ${gfs}px ${fontFamily}`;}ctx.textBaseline='top';ctx.fillText(node._xferGate,node.x,ty+height/2+4);ctx.textBaseline='middle';}else if(_tranDesc){const dfs=9*fontMultiplier,lh=10*fontMultiplier;ctx.font=`${dfs}px ${fontFamily}`;const _all=wrapText(ctx,_tranDesc,nodeWidth-10);const _dl=_all.slice(0,2);if(_all.length>2)_dl[1]=_dl[1].substring(0,Math.max(0,_dl[1].length-3))+'...';const dy=ty+height/2+4;let bw=0;_dl.forEach(l=>{bw=Math.max(bw,ctx.measureText(l).width);});ctx.fillStyle='rgba(255,255,255,0.85)';ctx.fillRect(node.x-bw/2-3,dy-1,bw+6,_dl.length*lh+3);ctx.fillStyle='black';ctx.textBaseline='top';_dl.forEach((l,k)=>ctx.fillText(l,node.x,dy+k*lh));ctx.textBaseline='middle';}}else{// Draw shape based on node type
ctx.fillStyle=colors.fill;ctx.strokeStyle=colors.stroke;ctx.lineWidth=2*ltMult;if(node.temp)ctx.setLineDash([6*nodeMultiplier,4*nodeMultiplier]);const x=node.x-nodeWidth/2;const y=node.y-nodeHeight/2;const radius=5;if(node.type==='EVENT'){// Draw oval/ellipse for events
const radiusX=nodeWidth/2;const radiusY=nodeHeight/2;ctx.beginPath();ctx.ellipse(node.x,node.y,radiusX,radiusY,0,0,2*Math.PI);ctx.fill();ctx.stroke();ctx.setLineDash([]);}else{// Draw rounded rectangle for gates
ctx.beginPath();ctx.moveTo(x+radius,y);ctx.lineTo(x+nodeWidth-radius,y);ctx.quadraticCurveTo(x+nodeWidth,y,x+nodeWidth,y+radius);ctx.lineTo(x+nodeWidth,y+nodeHeight-radius);ctx.quadraticCurveTo(x+nodeWidth,y+nodeHeight,x+nodeWidth-radius,y+nodeHeight);ctx.lineTo(x+radius,y+nodeHeight);ctx.quadraticCurveTo(x,y+nodeHeight,x,y+nodeHeight-radius);ctx.lineTo(x,y+radius);ctx.quadraticCurveTo(x,y,x+radius,y);ctx.closePath();ctx.fill();ctx.stroke();ctx.setLineDash([]);// *** Draw symbol below OR/AND gates based on boxType setting ***
if(node.type==='OR'||node.type==='AND'||node.type==='NOT'||node.type==='NAND'||node.type==='VOTING'){const boxType=settings?.boxType||'circle';if(boxType==='circle'){// Option 2: Circle with +/- (current default behavior)
const circleRadius=11*nodeMultiplier;const circleY=y+nodeHeight+circleRadius;// Draw circle
ctx.beginPath();ctx.arc(node.x,circleY,circleRadius,0,2*Math.PI);ctx.fillStyle=settings&&settings.colorMode==='single-color'?colors.fill:'white';ctx.fill();ctx.strokeStyle=colors.stroke;ctx.lineWidth=2*ltMult;ctx.stroke();// Draw operator symbol
ctx.fillStyle='black';ctx.textAlign='center';ctx.textBaseline='middle';const symbolSize=17*fontMultiplier;ctx.font=`bold ${symbolSize}px ${fontFamily}`;if(node.type==='OR'){ctx.fillText('+',node.x,circleY);}else if(node.type==='AND'){ctx.fillText('\u00D7',node.x,circleY);}else if(node.type==='NOT'||node.type==='NAND'){// NOT OR shows "/+", NOT AND shows "/*"
ctx.font=`bold ${Math.round(symbolSize*0.75)}px ${fontFamily}`;ctx.fillText(node.type==='NAND'?'/*':'/+',node.x,circleY);}else if(node.type==='VOTING'){/* N-of-M: the N value in the circle, smaller when it has two or more digits */const _vt=String(node.votingN||1);ctx.font=`bold ${Math.round(symbolSize*(_vt.length>1?0.65:0.85))}px ${fontFamily}`;ctx.fillText(_vt,node.x,circleY);}}else if(boxType==='gate-symbol'){// Option 3: Fault tree gate symbols
const gateWidth=30*nodeMultiplier;const gateHeight=20*nodeMultiplier;const gateY=y+nodeHeight+2;const oY=gateY-5*nodeMultiplier,oH=gateHeight+5*nodeMultiplier;// OR-shaped symbols rise into the box as far as the AND arc does
ctx.fillStyle=settings&&settings.gateFill==='header'&&settings.colorMode==='single-color'?ftlSingleColors(settings).header:colors.fill;ctx.strokeStyle=colors.stroke;ctx.lineWidth=2*ltMult;if(node.type==='OR'){// Draw OR gate symbol (pointed top, concave bottom)
ctx.beginPath();// Start at bottom left
ctx.moveTo(node.x-gateWidth/2,gateY+gateHeight);// Concave bottom (curves inward)
ctx.quadraticCurveTo(node.x,gateY+gateHeight*0.55,node.x+gateWidth/2,gateY+gateHeight);// Right side going up
ctx.lineTo(node.x+gateWidth/2,oY+oH*0.75);// Rounded-pointy top (curves to point)
ctx.quadraticCurveTo(node.x+gateWidth/2,oY+oH*0.4,node.x,oY);ctx.quadraticCurveTo(node.x-gateWidth/2,oY+oH*0.4,node.x-gateWidth/2,oY+oH*0.75);// Left side going down
ctx.lineTo(node.x-gateWidth/2,gateY+gateHeight);ctx.fill();ctx.stroke();}else if(node.type==='AND'){// Draw AND gate symbol (box with rounded half-circle on top)
ctx.beginPath();// Start at bottom left of the box
ctx.moveTo(node.x-gateWidth/2,gateY+gateHeight);// Left side going up to where semicircle starts
ctx.lineTo(node.x-gateWidth/2,gateY+gateHeight/2);// Top semicircle (arc from left to right, counterclockwise)
ctx.arc(node.x,gateY+gateHeight/2,gateWidth/2,Math.PI,0,false);// Right side going down
ctx.lineTo(node.x+gateWidth/2,gateY+gateHeight);// Bottom edge
ctx.lineTo(node.x-gateWidth/2,gateY+gateHeight);ctx.fill();ctx.stroke();}else if(node.type==='NOT'){// NOT OR: OR gate shape with red slash
ctx.beginPath();ctx.moveTo(node.x-gateWidth/2,gateY+gateHeight);ctx.quadraticCurveTo(node.x,gateY+gateHeight*0.55,node.x+gateWidth/2,gateY+gateHeight);ctx.lineTo(node.x+gateWidth/2,oY+oH*0.75);ctx.quadraticCurveTo(node.x+gateWidth/2,oY+oH*0.4,node.x,oY);ctx.quadraticCurveTo(node.x-gateWidth/2,oY+oH*0.4,node.x-gateWidth/2,oY+oH*0.75);ctx.lineTo(node.x-gateWidth/2,gateY+gateHeight);ctx.fill();ctx.stroke();// Draw negation slash "/" — bold red
ctx.save();ctx.strokeStyle='white';ctx.lineWidth=5*nodeMultiplier*ltMult;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(node.x-gateWidth*0.25,gateY+gateHeight*0.75);ctx.lineTo(node.x+gateWidth*0.25,gateY+gateHeight*0.15);ctx.stroke();ctx.strokeStyle=settings&&settings.colorMode==='single-color'?colors.stroke:'#dc2626';ctx.lineWidth=3*nodeMultiplier*ltMult;ctx.beginPath();ctx.moveTo(node.x-gateWidth*0.25,gateY+gateHeight*0.75);ctx.lineTo(node.x+gateWidth*0.25,gateY+gateHeight*0.15);ctx.stroke();ctx.restore();}else if(node.type==='NAND'){// NOT AND: AND gate shape (D-shape with semicircle top) with red slash
ctx.beginPath();ctx.moveTo(node.x-gateWidth/2,gateY+gateHeight);ctx.lineTo(node.x-gateWidth/2,gateY+gateHeight/2);ctx.arc(node.x,gateY+gateHeight/2,gateWidth/2,Math.PI,0,false);ctx.lineTo(node.x+gateWidth/2,gateY+gateHeight);ctx.lineTo(node.x-gateWidth/2,gateY+gateHeight);ctx.fill();ctx.stroke();// Draw negation slash "/" — bold red
ctx.save();ctx.strokeStyle='white';ctx.lineWidth=5*nodeMultiplier*ltMult;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(node.x-gateWidth*0.25,gateY+gateHeight*0.9);ctx.lineTo(node.x+gateWidth*0.25,gateY+gateHeight*0.1);ctx.stroke();ctx.strokeStyle=settings&&settings.colorMode==='single-color'?colors.stroke:'#dc2626';ctx.lineWidth=3*nodeMultiplier*ltMult;ctx.beginPath();ctx.moveTo(node.x-gateWidth*0.25,gateY+gateHeight*0.9);ctx.lineTo(node.x+gateWidth*0.25,gateY+gateHeight*0.1);ctx.stroke();ctx.restore();}else if(node.type==='VOTING'){// N-of-M: OR gate shape with N value drawn inside
ctx.beginPath();ctx.moveTo(node.x-gateWidth/2,gateY+gateHeight);ctx.quadraticCurveTo(node.x,gateY+gateHeight*0.55,node.x+gateWidth/2,gateY+gateHeight);ctx.lineTo(node.x+gateWidth/2,oY+oH*0.75);ctx.quadraticCurveTo(node.x+gateWidth/2,oY+oH*0.4,node.x,oY);ctx.quadraticCurveTo(node.x-gateWidth/2,oY+oH*0.4,node.x-gateWidth/2,oY+oH*0.75);ctx.lineTo(node.x-gateWidth/2,gateY+gateHeight);ctx.fill();ctx.stroke();// Draw N value inside the gate
const _votN=node.votingN||1;ctx.fillStyle=settings&&settings.colorMode==='single-color'?colors.stroke:'white';ctx.font=`bold ${Math.round(14*nodeMultiplier)}px ${fontFamily}`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(_votN),node.x,oY+oH*0.55);}}// Option 1: box-only - don't draw anything (no else clause needed)
}}// Draw gate type header if applicable
if(node.type!=='EVENT'){const headerHeight=16*nodeMultiplier;ctx.fillStyle=settings&&settings.colorMode==='single-color'?ftlSingleColors(settings).header:'rgba(0,0,0,0.1)';{/* header band inside the outline: inset by half the outline width, top corners rounded like the box */const _in=ltMult,_r=Math.max(0,5-_in),_x=x+_in,_y=y+_in,_w=nodeWidth-2*_in,_h=headerHeight-_in;ctx.beginPath();ctx.moveTo(_x,_y+_h);ctx.lineTo(_x,_y+_r);ctx.quadraticCurveTo(_x,_y,_x+_r,_y);ctx.lineTo(_x+_w-_r,_y);ctx.quadraticCurveTo(_x+_w,_y,_x+_w,_y+_r);ctx.lineTo(_x+_w,_y+_h);ctx.closePath();ctx.fill();}ctx.fillStyle='black';const headerFontSize=11*fontMultiplier;// Increased from 10 to 11
ctx.font=`bold ${headerFontSize}px ${fontFamily}`;ctx.textBaseline='middle';// Align gate type text based on gate type
if(node.type==='OR'){ctx.textAlign='right';ctx.fillText(node.type,x+nodeWidth-5,y+headerHeight/2);}else if(node.type==='AND'){ctx.textAlign='left';ctx.fillText(node.type,x+5,y+headerHeight/2);}else{// Center align for all other gate types
ctx.textAlign='center';let gateLabel=node.type;if(node.type==='VOTING'){const n=node.votingN||1;const m=node.children&&node.children.length||'?';gateLabel=`${n}-of-${m}`;}else if(node.type==='TRAN'){gateLabel='TRAN';}else if(node.type==='NOT'){gateLabel=node._hdr||'NOT OR';}else if(node.type==='NAND'){gateLabel='NOT AND';}ctx.fillText(gateLabel,node.x,y+headerHeight/2);}}// Draw node name in black - shrink to fit
ctx.fillStyle='black';ctx.textAlign='center';ctx.textBaseline='middle';const nameY=node.type==='EVENT'?node.y-18:node.y+5;const _isComplementNode=node.type==='EVENT'&&node.name&&node.name.startsWith('/');const _compBaseName=_isComplementNode?node.name.slice(1):node.name;const _displayName=_isComplementNode?_compBaseName:node.name;// Dynamically size text to fit within node (measure display name, not "/name")
const maxNameWidth=nodeWidth-10;let fontSize=12*fontMultiplier;ctx.font=`bold ${fontSize}px ${fontFamily}`;while(ctx.measureText(_displayName).width>maxNameWidth&&fontSize>7*fontMultiplier){fontSize-=0.5;ctx.font=`bold ${fontSize}px ${fontFamily}`;}if(_isComplementNode){// Draw red "/" then name, centered together
const _slashW=ctx.measureText('/').width;const _nameW=ctx.measureText(_displayName).width;const _totalW=_slashW+_nameW;ctx.fillStyle='#dc2626';ctx.textAlign='left';ctx.fillText('/',node.x-_totalW/2,nameY);ctx.fillStyle='black';ctx.fillText(_displayName,node.x-_totalW/2+_slashW,nameY);ctx.textAlign='center';}else{ctx.fillText(_displayName,node.x,nameY);}// Draw description for events (allow 3 lines)
// For complement: look up base event description
const _evtDescBase=descriptions.lookupEvent?descriptions.lookupEvent(_compBaseName):descriptions.events&&descriptions.events[_compBaseName];const _evtDesc=_isComplementNode?_evtDescBase?'¬ '+_evtDescBase:'Complement of '+_compBaseName:_evtDescBase;if(node.type==='EVENT'&&_evtDesc){const description=_evtDesc;const descFontSize=10*fontMultiplier;// Increased from 9 to 10
ctx.font=`${descFontSize}px ${fontFamily}`;const lines=wrapText(ctx,description,nodeWidth-10);const lineHeight=11*fontMultiplier;// Increased from 10 to 11
let lastLineY=node.y+2;lines.slice(0,3).forEach((line,i)=>{let displayLine=line;if(i===2&&lines.length>3){displayLine=line.substring(0,Math.max(0,line.length-3))+'...';}lastLineY=node.y+2+i*lineHeight;ctx.fillText(displayLine,node.x,lastLineY);});// Draw probability / flag label
const _probNodeName=_isComplementNode?_compBaseName:node.name;const _baseEICanvas=descriptions.eventInfo&&descriptions.eventInfo[_probNodeName];const _isFlag=_baseEICanvas&&_baseEICanvas.FailureModel==='5';if(_isFlag){// Show True/False/Ignore label instead of probability
const _flagVal=_baseEICanvas.LogicFlag||'T';// Complement of Ignore → also Ignore
const _resolvedFlag=_isComplementNode&&_flagVal==='I'?'I':_isComplementNode&&_flagVal==='T'?'F':_isComplementNode&&_flagVal==='F'?'T':_flagVal;const _flagLabel={T:'True',F:'False',I:'Ignore'}[_resolvedFlag]||'True';const _flagColor=_resolvedFlag==='T'?'#dc2626'// TRUE → red (failure)
:_resolvedFlag==='F'?'#16a34a'// FALSE → green (not failed)
:'#6b7280';// IGNORE → gray
const probFontSize=12*fontMultiplier;ctx.font=`bold ${probFontSize}px ${fontFamily}`;ctx.fillStyle=_flagColor;ctx.fillText(_flagLabel,node.x,lastLineY+lineHeight+2);ctx.fillStyle='black';}else if(settings.showProbability!=='hide'&&_baseEICanvas){const _rawCalcProb=_baseEICanvas.Calc_Prob;const _displayCalcProb=_isComplementNode&&_rawCalcProb!=null?1-_rawCalcProb:_rawCalcProb;if(_displayCalcProb!=null){const _mt=parseFloat(_baseEICanvas.MissionTime!=null?_baseEICanvas.MissionTime:_baseEICanvas.Mission);const probText=formatProbability(_displayCalcProb,settings.showProbability)+(settings.showMissionTime==='yes'&&_mt>0?' (MT: '+(+_mt.toPrecision(4))+' hr)':'');let probFontSize=12*fontMultiplier;ctx.font=`bold ${probFontSize}px ${fontFamily}`;while(probFontSize>7&&ctx.measureText(probText).width>nodeWidth-18){probFontSize-=0.5;ctx.font=`bold ${probFontSize}px ${fontFamily}`;}/* shrink to fit when the mission time is added */ctx.fillStyle=_isComplementNode?'#dc2626':'black';ctx.fillText(probText,node.x,lastLineY+lineHeight+2);ctx.fillStyle='black';}}}else if(node.type!=='EVENT'){const _gateDesc=descriptions.lookupGate?descriptions.lookupGate(node.name):descriptions.gates[node.name];if(_gateDesc){// Draw description for gates (allow 2 lines)
const description=_gateDesc;const descFontSize=9*fontMultiplier;ctx.font=`${descFontSize}px ${fontFamily}`;const lines=wrapText(ctx,description,nodeWidth-10);const lineHeight=10*fontMultiplier;lines.slice(0,2).forEach((line,i)=>{let displayLine=line;if(i===1&&lines.length>2){displayLine=line.substring(0,Math.max(0,line.length-3))+'...';}ctx.fillText(displayLine,node.x,node.y+20+i*lineHeight);});}else if(node.description){const descFontSize=10*fontMultiplier;ctx.font=`${descFontSize}px ${fontFamily}`;ctx.fillText(node.description,node.x,node.y+5);}}}}function drawEdge(ctx,parent,child,expandedTransNodes,settings,nodeMultiplier){const ltMult=getLineThicknessMultiplier(settings?.lineThickness);ctx.strokeStyle=settings&&settings.colorMode==='single-color'?ftlSingleColors(settings).line:'#6b7280';// Darker gray
ctx.lineWidth=2*ltMult;// Calculate start and end points based on node types
const isParentTrans=parent.type==='TRAN'||parent.transferTo;const isChildTrans=child.type==='TRAN'||child.transferTo;// Check if parent is expanded (pointing up) or collapsed (pointing down)
const isParentExpanded=parent.isExpanded||expandedTransNodes&&parent.transferTo&&expandedTransNodes.has(`${parent.name}_${parent.transferTo}`);const isChildExpanded=child.isExpanded||expandedTransNodes&&child.transferTo&&expandedTransNodes.has(`${child.name}_${child.transferTo}`);// Apply node size multiplier to offsets
const rectOffset=40*nodeMultiplier;const tranOffset=30*nodeMultiplier;const nodeHeight=80*nodeMultiplier;let startY=parent.y+(isParentTrans?22*nodeMultiplier:rectOffset);let endY=child.y-rectOffset;/* transfer triangles are top-aligned with the gates: top at y-40, base at y+22 */// Adjust startY if parent is OR/AND gate with gate-symbol boxType
const boxType=settings?.boxType||'circle';if(boxType==='gate-symbol'&&(parent.type==='OR'||parent.type==='AND'||parent.type==='NOT'||parent.type==='NAND'||parent.type==='VOTING')){const gateHeight=20*nodeMultiplier;// Connect to bottom of gate symbol: nodeHeight/2 (to bottom of box) + 2 (gap) + gateHeight
startY=parent.y+nodeHeight/2+2+gateHeight-(parent.type==='AND'||parent.type==='NAND'?0:gateHeight*0.225);/* OR-shaped: start at notch apex */}// Set line style
ctx.strokeStyle=settings&&settings.colorMode==='single-color'?ftlSingleColors(settings).line:'#6b7280';// Darker gray
ctx.lineWidth=1.5*ltMult;// Set dash pattern based on arrows setting
// 'dotted' option means dotted lines with no arrows
if(settings.arrows==='dotted'){ctx.setLineDash([5,5]);// 5px dash, 5px gap
}else{ctx.setLineDash([]);// Solid line for both 'arrows' and 'no-arrows'
}// Draw line based on line style setting (curved or straight)
if(child._stacked){/* stacked basic event: drop, across to the trunk left of the column, down, then into the event's left side */const trunkX=child.x-80*nodeMultiplier-13*nodeMultiplier,sy=startY+14*nodeMultiplier,ex=child.x-80*nodeMultiplier;ctx.beginPath();ctx.moveTo(parent.x,startY);ctx.lineTo(parent.x,sy);ctx.lineTo(trunkX,sy);ctx.lineTo(trunkX,child.y);ctx.lineTo(ex,child.y);ctx.stroke();ctx.setLineDash([]);if(settings.arrows==='arrows'){const al=8;ctx.beginPath();ctx.moveTo(ex,child.y);ctx.lineTo(ex-al*Math.cos(-Math.PI/6),child.y-al*Math.sin(-Math.PI/6));ctx.moveTo(ex,child.y);ctx.lineTo(ex-al*Math.cos(Math.PI/6),child.y-al*Math.sin(Math.PI/6));ctx.stroke();}return;}ctx.beginPath();ctx.moveTo(parent.x,startY);if(settings.lineStyle==='over-down'){/* over and down: a short drop, across to the child's centre, then down */const drop=Math.min(14*nodeMultiplier,Math.max(0,(endY-startY)/3));ctx.lineTo(parent.x,startY+drop);ctx.lineTo(child.x,startY+drop);ctx.lineTo(child.x,endY);}else if(settings.lineStyle==='straight'){// Draw straight line
ctx.lineTo(child.x,endY);}else if(settings.lineStyle==='curved-up'){// Upward curved: control point above the start (parent side)
const bulge=Math.abs(endY-startY)*0.5;ctx.quadraticCurveTo(child.x,startY-bulge,child.x,endY);}else{// Downward curved (default): control point below midpoint, bowing toward child
const midY=(startY+endY)/2;ctx.quadraticCurveTo(parent.x,midY,child.x,endY);}ctx.stroke();// Reset line dash after drawing
ctx.setLineDash([]);// Draw arrowhead at end only if 'arrows' option is selected
// Not shown for 'no-arrows' or 'dotted'
if(settings.arrows==='arrows'){const arrowLength=8;let angle;if(settings.lineStyle==='over-down'){angle=Math.PI/2;/* last leg runs straight down */}else if(settings.lineStyle==='straight'){angle=Math.atan2(endY-startY,child.x-parent.x);}else if(settings.lineStyle==='curved-up'){const bulge=Math.abs(endY-startY)*0.5;angle=Math.atan2(endY-(startY-bulge),child.x-child.x+0.001);}else{const midY=(startY+endY)/2;angle=Math.atan2(endY-midY,child.x-parent.x);}ctx.beginPath();ctx.moveTo(child.x,endY);ctx.lineTo(child.x-arrowLength*Math.cos(angle-Math.PI/6),endY-arrowLength*Math.sin(angle-Math.PI/6));ctx.moveTo(child.x,endY);ctx.lineTo(child.x-arrowLength*Math.cos(angle+Math.PI/6),endY-arrowLength*Math.sin(angle+Math.PI/6));ctx.stroke();}}/* Single Color mode uses three colours from the chosen one: the lines (connectors, outlines and symbol
   strokes, the colour darkened), the gate header band (a medium tint) and the box shading (a light tint). */
function ftlSingleColors(settings){const hex=String(settings&&settings.singleColor||'#3b82f6').replace('#','');const c=[0,2,4].map(k=>parseInt(hex.substr(k,2),16)||0);const mix=(t,w)=>'rgb('+c.map(v=>Math.round(v+(t-v)*w)).join(', ')+')';return{line:mix(0,0.35),header:mix(255,0.45),fill:mix(255,0.82)};}
function getNodeColor(type,node,project,expandedTransNodes,settings){if(node&&node.temp)return{fill:'#f5d0fe',stroke:'#c026d3'};// Helper function to generate color variations from a base color
function generateColorVariations(baseColor){// Parse hex color
const hex=baseColor.replace('#','');const r=parseInt(hex.substr(0,2),16);const g=parseInt(hex.substr(2,2),16);const b=parseInt(hex.substr(4,2),16);// Generate variations by adjusting lightness
const variations={'OR':{fill:`rgb(${Math.min(255,r+30)}, ${Math.min(255,g+30)}, ${Math.min(255,b+30)})`,stroke:baseColor},'AND':{fill:baseColor,stroke:`rgb(${Math.max(0,r-40)}, ${Math.max(0,g-40)}, ${Math.max(0,b-40)})`},'DT':{fill:`rgb(${Math.min(255,r+50)}, ${Math.min(255,g+50)}, ${Math.min(255,b+50)})`,stroke:`rgb(${Math.max(0,r-20)}, ${Math.max(0,g-20)}, ${Math.max(0,b-20)})`},'VOTING':{fill:`rgb(${Math.min(255,r+40)}, ${Math.min(255,g+40)}, ${Math.min(255,b+40)})`,stroke:`rgb(${Math.max(0,r-30)}, ${Math.max(0,g-30)}, ${Math.max(0,b-30)})`},'NOT':{fill:`rgb(${Math.min(255,r+60)}, ${Math.min(255,g)}, ${Math.min(255,b+60)})`,stroke:`rgb(${Math.max(0,r+20)}, ${Math.max(0,g-30)}, ${Math.max(0,b+20)})`},'NAND':{fill:`rgb(${Math.min(255,r+20)}, ${Math.min(255,g)}, ${Math.min(255,b+80)})`,stroke:`rgb(${Math.max(0,r-10)}, ${Math.max(0,g-30)}, ${Math.max(0,b+40)})`},'TRAN':{fill:`rgb(${Math.max(0,r-30)}, ${Math.max(0,g-30)}, ${Math.max(0,b-30)})`,stroke:`rgb(${Math.max(0,r-60)}, ${Math.max(0,g-60)}, ${Math.max(0,b-60)})`},'TRAN_EXPANDED':{fill:`rgb(${Math.min(255,r+80)}, ${Math.min(255,g+80)}, ${Math.min(255,b+80)})`,stroke:`rgb(${Math.min(255,r+40)}, ${Math.min(255,g+40)}, ${Math.min(255,b+40)})`},'EVENT':{fill:`rgb(${Math.min(255,r+20)}, ${Math.min(255,g+20)}, ${Math.min(255,b+20)})`,stroke:`rgb(${Math.max(0,r-50)}, ${Math.max(0,g-50)}, ${Math.max(0,b-50)})`}};return variations;}// Single Color mode
if(settings&&settings.colorMode==='single-color'){const _sc=ftlSingleColors(settings);return{fill:_sc.fill,stroke:_sc.line};const baseColor=settings.singleColor||'#3b82f6';const variations=generateColorVariations(baseColor);// Check for expanded TRAN
if(node&&node.type==='TRAN'&&node.isExpanded){return variations['TRAN_EXPANDED'];}if(node&&node.transferTo){const nodeId=`${node.name}_${node.transferTo}`;if(expandedTransNodes&&expandedTransNodes.has(nodeId)){return variations['TRAN_EXPANDED'];}}// Check for N-of-M gates
if(type&&type.includes('/')){return variations['VOTING'];}// Return variation based on type
return variations[type]||variations['EVENT'];}// Grayscale mode - return gray for all nodes
if(settings&&settings.colorMode==='grayscale'){// Different shades of gray for different node types
if(node&&node.type==='TRAN'&&node.isExpanded){return{fill:'#d1d5db',stroke:'#9ca3af'};// Light gray for expanded TRAN
}if(node&&node.transferTo){const nodeId=`${node.name}_${node.transferTo}`;if(expandedTransNodes&&expandedTransNodes.has(nodeId)){return{fill:'#d1d5db',stroke:'#9ca3af'};// Light gray for expanded TRAN
}}return{fill:'#9ca3af',stroke:'#6b7280'};// Medium gray for all others
}// Color mode - original colors
const colors={'OR':{fill:'#f59e0b',stroke:'#d97706'},'AND':{fill:'#60a5fa',stroke:'#3b82f6'},'VOTING':{fill:'#f97316',stroke:'#ea580c'},// orange – N-of-M
'NOT':{fill:'#a78bfa',stroke:'#7c3aed'},// purple – NOT OR
'NAND':{fill:'#818cf8',stroke:'#4f46e5'},// indigo – NOT AND
'DT':{fill:'#ec4899',stroke:'#db2777'},'TRAN':{fill:'#9ca3af',stroke:'#6b7280'},'TRAN_EXPANDED':{fill:'#fbff11',stroke:'#e6ea0f'},'EVENT':{fill:'#73f3c9',stroke:'#059669'},'EVENT_COMPLEMENT':{fill:'#fca5a5',stroke:'#dc2626'},'EVENT_FLAG':{fill:'#e5e7eb',stroke:'#6b7280'}};// Check for N-of-M gates (X/Y format)
if(type&&type.includes('/')){return{fill:'#f97316',stroke:'#ea580c'};}// Check if this is an expanded TRAN node (show yellow) using isExpanded flag
if(node&&node.type==='TRAN'&&node.isExpanded){return colors['TRAN_EXPANDED'];}// Also check expandedTransNodes set as backup
if(node&&node.transferTo){const nodeId=`${node.name}_${node.transferTo}`;if(expandedTransNodes&&expandedTransNodes.has(nodeId)){return colors['TRAN_EXPANDED'];}}// For TRAN gates, try to determine color from referenced tree's top gate
if(type==='TRAN'&&node&&node.transferTo&&project&&project.faultTrees){// Find the referenced tree
const referencedTree=project.faultTrees.find(tree=>tree.treeName===node.transferTo||tree.rootNode.name===node.transferTo);if(referencedTree&&referencedTree.rootNode){const topGateType=referencedTree.rootNode.type;// Return the color for the top gate type
if(topGateType.includes('/')){return{fill:'#f97316',stroke:'#ea580c'};}return colors[topGateType]||colors['TRAN'];}// If referenced tree not found, keep gray
return colors['TRAN'];}// Complement events and logic flag events get special colors
if(type==='EVENT'&&node){const _isComp=node.name&&node.name.startsWith('/');const _lookupName=_isComp?node.name.slice(1):node.name;const _evtInfo=project&&project.eventInfo&&project.eventInfo[_lookupName];const _isFlag=_evtInfo&&_evtInfo.FailureModel==='5';if(_isFlag){const _rawFlag=_evtInfo.LogicFlag||'T';// Complement flips T↔F; Ignore stays Ignore
const _flag=_isComp?_rawFlag==='I'?'I':_rawFlag==='T'?'F':'T':_rawFlag;if(_flag==='T')return{fill:'#fca5a5',stroke:'#dc2626'};// reddish — TRUE = failure
if(_flag==='F')return{fill:'#86efac',stroke:'#16a34a'};// bright green — FALSE = not failed
return{fill:'#e5e7eb',stroke:'#6b7280'};// gray — Ignore
}if(_isComp)return colors['EVENT_COMPLEMENT'];}return colors[type]||colors['EVENT'];}function wrapText(ctx,text,maxWidth){const words=text.split(' ');const lines=[];let currentLine=words[0];for(let i=1;i<words.length;i++){const word=words[i];const width=ctx.measureText(currentLine+' '+word).width;if(width<maxWidth){currentLine+=' '+word;}else{lines.push(currentLine);currentLine=word;}}lines.push(currentLine);return lines;}

/* ---- report figure paging (KUREAS-FTL "Smart Page" / "Full Page Tree"), unchanged ---- */
function ftlPartLetters(k) { let t = ''; k += 1; while (k > 0) { const r = (k - 1) % 26; t = String.fromCharCode(97 + r) + t; k = Math.floor((k - 1) / 26); } return t; }
function ftlPlanTreeParts(rootNode, settings, targetPt, page, paging) {
  if (!rootNode) return null;
  const fm = getFontSizeMultiplier(settings.fontSize), nm = getNodeSizeMultiplier(settings.nodeSize), sm = getTreeSpacingMultiplier(settings.treeSpacing);
  const layoutMode = 'compact', stack = settings.stackEvents || 'off';
  const pt = Math.max(4, Math.min(30, parseFloat(targetPt) || 8));
  const R = 2 * (pt / 0.75) / (12 * fm);
  const pg = page || REPORT_DEFAULT_PAGE;
  const PW = Math.round((pg.size.width - pg.margin.left - pg.margin.right) / 15) * 2 / R;
  const PH = Math.round((pg.size.height - pg.margin.top - pg.margin.bottom) / 15 * 0.85) * 2 / R;
  const clone = n => JSON.parse(JSON.stringify(n));
  const measure = n => { const c = clone(n); calculateLayout(c, nm, sm, layoutMode, stack); const bb = getTreeBounds(c, nm); return { w: bb.width + 8 * nm, h: bb.height + (84 + 30) * nm }; };
  const fits = m => m.w <= PW && m.h <= PH;
  const tree = clone(rootNode);
  if (paging === 'full') {
    /* Full Page Tree: one figure; the drawing scale is reduced so the whole tree fits the usable page */
    const m = measure(tree);
    const f = fits(m) ? 1 : Math.min(PW / m.w, PH / m.h);
    return { parts: [{ root: tree, parent: -1 }], scale: R * f, stack, shrunk: f < 1, printPt: pt * f };
  }
  const cut = []; /* subtrees moved to parts of their own; placeholder._part indexes this list */
  const walk = n => {
    if (!n || !n.children || !n.children.length || n.type === 'TRAN') { if (n) n._m = null; return; }
    n.children.forEach(walk);
    let m = measure(n);
    while (!fits(m)) {
      let best = -1, bs = -1;
      n.children.forEach((c, i) => {
        if (c._part !== undefined || c.type === 'EVENT' || c.type === 'TRAN' || !c.children || !c.children.length) return;
        const cm = c._m || measure(c), sz = cm.w * cm.h;
        if (sz > bs) { bs = sz; best = i; }
      });
      if (best < 0) break; /* only basic events left: this part prints smaller than targetPt */
      const c = n.children[best];
      cut.push(c);
      n.children[best] = { name: c.name, type: 'TRAN', transferTo: c.name, _part: cut.length - 1, children: [] };
      m = measure(n);
    }
    n._m = m;
  };
  walk(tree);
  /* reading order: the top part, then each continuation in the order its transfer appears */
  const parts = [{ root: tree, parent: -1 }];
  const orderOf = {};
  const collect = (n, owner) => {
    if (!n) return;
    if (n._part !== undefined) { const k = parts.length; orderOf[n._part] = k; parts.push({ root: cut[n._part], parent: owner }); collect(cut[n._part], k); return; }
    (n.children || []).forEach(c => collect(c, owner));
  };
  collect(tree, 0);
  /* placeholders point at the reading-order index of the part they continue on */
  const fix = n => { if (!n) return; if (n._part !== undefined) { n._to = orderOf[n._part]; return; } (n.children || []).forEach(fix); };
  parts.forEach(p => fix(p.root));
  return { parts, scale: R, stack };
}
/* Draw the planned parts once their figure labels are known. labels[k] is the caption label of part k (e.g. 3b). */
function ftlRenderPlannedParts(plan, labels) {
  if (!plan || !FTL_RENDER.fn) return null;
  return plan.parts.map((p, k) => {
    const root = JSON.parse(JSON.stringify(p.root));
    const tag = n => { if (!n) return; if (n._to !== undefined) { n._xferLabel = 'TO'; n._xferGate = n.name; n.transferTo = 'Fig. ' + labels[n._to]; return; } (n.children || []).forEach(tag); };
    tag(root);
    const cv = FTL_RENDER.fn({ root, scale: plan.scale, stackEvents: plan.stack, fromLabel: p.parent >= 0 ? 'Fig. ' + labels[p.parent] : null });
    return cv ? { dataUrl: cv.toDataURL('image/png'), pxW: cv.width } : null;
  });
}

/* ftlDrawPart is a closure of the FTL tree canvas; here it is closed over one model and style instead. */
function makeDrawPart(settings,descriptions,project){const nodeMultiplier=getNodeSizeMultiplier(settings.nodeSize),spacingMultiplier=getTreeSpacingMultiplier(settings.treeSpacing),fontMultiplier=getFontSizeMultiplier(settings.fontSize),fontFamily=getFontFamily(settings.fontFamily);
const ftlDrawPart=opts=>{const pt=opts.root;const nm=nodeMultiplier;calculateLayout(pt,nm,spacingMultiplier,'compact',opts.stackEvents!=null?opts.stackEvents:(settings.stackEvents||'off'));const bb=getTreeBounds(pt,nm);const fromH=opts.fromLabel?80*nm:0;const padX=10*nm,padTop=20*nm+fromH,padBot=75*nm;const x0=bb.minX-padX,y0=bb.minY-padTop,W=bb.width+2*padX,H=bb.height+padTop+padBot;const sc=opts.scale||1;const cv=document.createElement('canvas');cv.width=Math.max(1,Math.ceil(W*sc));cv.height=Math.max(1,Math.ceil(H*sc));const g=cv.getContext('2d');g.fillStyle='#ffffff';g.fillRect(0,0,cv.width,cv.height);g.scale(sc,sc);g.translate(-x0,-y0);if(opts.fromLabel){const tri={name:pt.name,type:'TRAN',transferTo:opts.fromLabel,_xferLabel:'FROM',x:pt.x,y:pt.y-40*nm-44*nm,children:[]};g.strokeStyle=settings&&settings.colorMode==='single-color'?ftlSingleColors(settings).line:'#6b7280';g.lineWidth=1.5*getLineThicknessMultiplier(settings&&settings.lineThickness);g.beginPath();g.moveTo(pt.x,tri.y+22*nm);g.lineTo(pt.x,pt.y-40*nm);g.stroke();FTL_RENDER._drawing=true;try{drawNode(g,tri,descriptions,project,new Set(),settings,fontMultiplier,nodeMultiplier,fontFamily,null,'',null);}finally{FTL_RENDER._drawing=false;}}FTL_RENDER._drawing=true;try{drawTree(g,pt,descriptions,project,new Set(),settings,fontMultiplier,nodeMultiplier,fontFamily,null,'',null);}finally{FTL_RENDER._drawing=false;}/* trim the white margin so the figure runs to the edge of its drawing */try{const id=g.getImageData(0,0,cv.width,cv.height);const d=id&&id.data;if(d&&d.length===cv.width*cv.height*4){let mnx=cv.width,mny=cv.height,mxx=-1,mxy=-1;for(let yy=0;yy<cv.height;yy++){const row=yy*cv.width*4;for(let xx=0;xx<cv.width;xx++){const q=row+xx*4;if(d[q]<250||d[q+1]<250||d[q+2]<250){if(xx<mnx)mnx=xx;if(xx>mxx)mxx=xx;if(yy<mny)mny=yy;if(yy>mxy)mxy=yy;}}}if(mxx>=0){const m=Math.round(2*sc);mnx=Math.max(0,mnx-m);mny=Math.max(0,mny-m);mxx=Math.min(cv.width-1,mxx+m);mxy=Math.min(cv.height-1,mxy+m);const c2=document.createElement('canvas');c2.width=mxx-mnx+1;c2.height=mxy-mny+1;c2.getContext('2d').drawImage(cv,mnx,mny,c2.width,c2.height,0,0,c2.width,c2.height);return c2;}}}catch(e){}return cv;};
return ftlDrawPart;}
/* ---- KUREAS-SYS side ---- */
/* The fixed drawing style KUREAS-SYS uses (the names are the KUREAS-FTL Settings keys). */
function sysStyle(showProbability,singleColor,gateFill){return{
fontSize:'medium',          /* Font Size: Medium */
fontFamily:'sans-serif',    /* Font Family: Sans-serif */
nodeSize:'medium',          /* Node Size: Medium */
boxType:'gate-symbol',      /* Box Type: Fault Tree Symbol */
colorMode:'single-color',   /* Node Colors: Single Color ... */
singleColor:singleColor||'#b8c680',   /* ... this colour (1.9.99: or the one the view passes) */
background:'grid',          /* Background: Grid (blue) */
arrows:'arrows',            /* Connection Lines: Lines with Arrows */
lineStyle:'over-down',      /* Line Style: Over and Down */
lineThickness:'single',     /* Line Thickness: Single */
showMissionTime:'yes',      /* Show Mission Time: Yes */
stackEvents:'table',        /* Basic Events Below a Gate: In Table */
treeSpacing:'medium',       /* Tree Spacing: Medium */
showProbability:showProbability==null?'1':String(showProbability),
gateFill:gateFill||''};}   /* 1.9.99: 'header': the gate symbols take the colour of the box headers */
/* A KUREAS-SYS failure logic tree ({type: OR|AND|NOT|'K/N'|BASIC|BASIC_NOT, label, description, children}) as a
   KUREAS-FTL tree, laid out and ready to draw. nameOf gives the displayed basic event name. */
function fromSysTree(tree,basicEventData,style,nameOf){
if(!tree)return null;const bed=basicEventData||{};const nm=nameOf||(x=>x);const events={},gates={},eventInfo={};
const conv=n=>{const t=String(n.type||'');
if(t==='BASIC'||t==='BASIC_NOT'){const neg=t==='BASIC_NOT';const key=neg&&String(n.label||'').startsWith('NOT-')?n.label.slice(4):n.label;const disp=String(nm(key)||'');const ed=bed[key]||{};
events[disp]=n.description||ed.description||'';const m=String(ed.failureModel||'0');
const info={Calc_Prob:ed.probability!=null?ed.probability:(n.probability!=null?n.probability:null)};
if((m==='2'||m==='4')&&parseFloat(ed.fmMissionTime)>0)info.MissionTime=parseFloat(ed.fmMissionTime);
if(ed.isHouseEvent&&(ed.houseState==='TRUE'||ed.houseState==='FALSE')){info.FailureModel='5';info.LogicFlag=ed.houseState==='TRUE'?'T':'F';}
eventInfo[disp]=info;return{name:(neg?'/':'')+disp,type:'EVENT',children:[],_sysKey:key};}
const raw=String(n.label||'');const out={name:t==='NOT'&&raw.startsWith('NOT-')?raw.slice(4):raw,children:(n.children||[]).map(conv)};
if(t.indexOf('/')>=0){out.type='VOTING';out.votingN=parseInt(t,10)||1;}else if(t==='AND'){out.type='AND';}else if(t==='NOT'){out.type='NOT';out._hdr='NOT';}else{out.type='OR';}
if(n.description&&gates[out.name]===undefined)gates[out.name]=n.description;return out;};
const root=conv(tree);const nmul=getNodeSizeMultiplier(style.nodeSize);
calculateLayout(root,nmul,getTreeSpacingMultiplier(style.treeSpacing),'compact',style.stackEvents||'off');
const bb=getTreeBounds(root,nmul);const padX=30*nmul,padTop=20*nmul,padBot=75*nmul;
return{root,descriptions:{events,gates,eventInfo,lookupEvent:k=>events[k],lookupGate:k=>gates[k]},project:{eventInfo,faultTrees:[]},
bounds:{x:bb.minX-padX,y:bb.minY-padTop,w:bb.width+2*padX,h:bb.height+padTop+padBot}};}
/* Draw a model in the context's current transform. highlight: Set of displayed basic event names to mark. */
function draw(ctx,model,style,highlight,fmtProb){if(!model)return;csHighlight=highlight&&highlight.size?highlight:null;_fmtProb=fmtProb||null;
try{drawTree(ctx,model.root,model.descriptions,model.project,new Set(),style,getFontSizeMultiplier(style.fontSize),getNodeSizeMultiplier(style.nodeSize),getFontFamily(style.fontFamily),null,'',null);}
finally{csHighlight=null;_fmtProb=null;}}
/* The whole tree on a white canvas (reports). */
function toCanvas(model,style,scale,fmtProb){const b=model.bounds;let sc=scale||1;sc=Math.min(sc,8000/b.w,8000/b.h);
const cv=document.createElement('canvas');cv.width=Math.max(1,Math.ceil(b.w*sc));cv.height=Math.max(1,Math.ceil(b.h*sc));const g=cv.getContext('2d');
g.fillStyle='#ffffff';g.fillRect(0,0,cv.width,cv.height);g.scale(sc,sc);g.translate(-b.x,-b.y);draw(g,model,style,null,fmtProb);return cv;}
/* The basic event at a point of the drawing (tree coordinates), or null. */
function hit(model,style,x,y){if(!model)return null;const n=getNodeSizeMultiplier(style.nodeSize);let found=null;
const w=d=>{if(!d||found)return;if(d.type==='EVENT'){const t=d._inTable;if(t?(Math.abs(x-t.x)<=80*n&&Math.abs(y-d.y)<=t.rowH/2):(Math.abs(x-d.x)<=80*n&&Math.abs(y-d.y)<=40*n))found=d;}(d.children||[]).forEach(w);};
w(model.root);return found;}
/* 1.9.96: the gate at a point of the drawing and the keys of the basic events under it ({ name, keys }), or null. */
function hitGate(model,style,x,y){if(!model)return null;const n=getNodeSizeMultiplier(style.nodeSize);let found=null;
const w=d=>{if(!d||found)return;if(d.type!=='EVENT'&&Math.abs(x-d.x)<=80*n&&Math.abs(y-d.y)<=40*n)found=d;(d.children||[]).forEach(w);};
w(model.root);if(!found)return null;const keys=[];const c=d=>{if(d.type==='EVENT'){if(d._sysKey&&keys.indexOf(d._sysKey)<0)keys.push(d._sysKey);}(d.children||[]).forEach(c);};c(found);return{name:found.name,keys};}

/* A laid-out tree without its layout links (they are circular), ready to be planned. */
function plainTree(n){const o={name:n.name,type:n.type,children:(n.children||[]).map(plainTree)};if(n.votingN!==undefined)o.votingN=n.votingN;if(n._hdr)o._hdr=n._hdr;return o;}
/* Plan the report figure(s) of a model: paging 'smart' splits a tree too large to read at targetPt into parts joined
   by page transfers; 'full' keeps one figure, reduced to fit. page is a Word page ({size, margin} in twips). */
function planFigure(model,style,targetPt,page,paging){return model?ftlPlanTreeParts(plainTree(model.root),style,targetPt,page||REPORT_DEFAULT_PAGE,paging==='full'?'full':'smart'):null;}
/* Draw the planned parts; labels[k] is the figure label of part k. Returns [{dataUrl, pxW}]. */
function drawFigure(model,style,plan,labels,fmtProb){_fmtProb=fmtProb||null;csHighlight=null;FTL_RENDER.fn=makeDrawPart(style,model.descriptions,model.project);
try{return ftlRenderPlannedParts(plan,labels);}finally{FTL_RENDER.fn=null;_fmtProb=null;}}
return{sysStyle,fromSysTree,draw,toCanvas,hit,hitGate,planFigure,drawFigure,partLetters:ftlPartLetters,backgroundStyle:getBackgroundStyle};
})();
