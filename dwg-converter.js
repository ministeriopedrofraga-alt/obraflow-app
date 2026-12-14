/* ==========================================================================
   OBRAFLOW — Conversor Nativo de DWG -> Modelo 3D BIM (Client-Side WebAssembly)
   Usa @mlightcad/libredwg-web em assets/vendor/libredwg/ sem limite de upload.
   ========================================================================== */

let libredwgPromise = null;
let DwgFileTypeRef = null;

async function getLibreDwg() {
  if (!libredwgPromise) {
    libredwgPromise = (async () => {
      const mod = await import('./assets/vendor/libredwg/dist/libredwg-web.js');
      DwgFileTypeRef = mod.Dwg_File_Type;
      return await mod.LibreDwg.create('./assets/vendor/libredwg/wasm');
    })();
  }
  return libredwgPromise;
}

function classifyItemCat(rawName) {
  const n = String(rawName || '').toUpperCase();
  if (!n || /GRID|EIXO|SETA|NORTH|NORTE|TAG|ANNO|SYMBOL|INDIC/.test(n)) return null;
  if (/FLANGE/.test(n)) return 'flange';
  if (/ACOPLAMENTO/.test(n)) return 'acopl';
  if (/UNIAO|UNIÃO/.test(n)) return 'uniao';
  if (/CURVA|JOELHO|COTOVELO/.test(n)) return 'curva';
  if (/TEE|TÊ/.test(n)) return 'tee';
  if (/LUVA/.test(n)) return 'luva';
  if (/CAMBOTA|JUNT/.test(n)) return 'cambota';
  if (/BORB|BUTTERFLY/.test(n)) return 'valv_borb';
  if (/ESF|BALL/.test(n)) return 'valv_esf';
  if (/FILTRO/.test(n)) return 'filtro';
  if (/MANO/.test(n)) return 'mano';
  if (/TERMO/.test(n)) return 'termo';
  if (/ST-\d|SUPORT/.test(n)) return 'suporte';
  return null;
}

function cleanBlockName(raw) {
  return String(raw || '')
    .replace(/-(?:PLANTA DE TUBOS|Heating Cooling).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function distPtSeg(px, py, s) {
  const dx = s[2] - s[0], dy = s[3] - s[1], l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - s[0]) * dx + (py - s[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - s[0] - t * dx, py - s[1] - t * dy);
}

function computeBlockLocalBBox(bk) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const touch = p => {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
  };
  for (const e of bk?.entities || []) {
    if (e.type === 'LINE') { touch(e.startPoint); touch(e.endPoint); }
    else if (e.vertices) e.vertices.forEach(touch);
    else if ((e.type === 'CIRCLE' || e.type === 'ARC') && e.center && Number.isFinite(e.radius)) {
      touch({ x: e.center.x - e.radius, y: e.center.y - e.radius });
      touch({ x: e.center.x + e.radius, y: e.center.y + e.radius });
    }
  }
  if (!Number.isFinite(minX)) return null;
  const w = maxX - minX, h = maxY - minY;
  // Ignora blocos muito pequenos (<25cm) ou gigantes (>12m, que são plantas/arquitetura inteira)
  if (Math.max(w, h) < 250 || Math.max(w, h) > 12000 || Math.min(w, h) < 150) return null;
  return { minX, maxX, minY, maxY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w, h };
}

function tfPoint(p, T) {
  const x = p.x * T.sx;
  const y = p.y * T.sy;
  const c = Math.cos(T.r), s = Math.sin(T.r);
  return { x: T.x + x * c - y * s, y: T.y + x * s + y * c };
}

function composeT(T, U) {
  const p = tfPoint({ x: U.x, y: U.y }, T);
  return { x: p.x, y: p.y, r: T.r + U.r, sx: T.sx * U.sx, sy: T.sy * U.sy };
}

function computeMainBBox(dbs) {
  // Usa clustering por células 35m x 35m para isolar apenas a planta principal (ignora cortes/elevações espalhados a centenas de metros)
  const pts = [];
  for (const db of dbs) {
    for (const e of db.entities || []) {
      if (!/^P-PIPE-CNTR/i.test(e.layer || '')) continue;
      const p = e.startPoint || (e.vertices && e.vertices[0]);
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) < 1e8 && Math.abs(p.y) < 1e8) {
        pts.push(p);
      }
    }
  }
  if (pts.length < 20) {
    for (const db of dbs) {
      for (const e of db.entities || []) {
        const p = e.startPoint || e.insertionPoint;
        if (p && Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) < 1e8 && Math.abs(p.y) < 1e8) {
          pts.push(p);
        }
      }
    }
  }
  if (!pts.length) return { minX: -1e9, maxX: 1e9, minY: -1e9, maxY: 1e9 };

  const CELL = 35000; // 35 metros
  const cells = new Map();
  for (const p of pts) {
    const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL);
    const k = cx + ',' + cy;
    let c = cells.get(k);
    if (!c) cells.set(k, c = { cx, cy, pts: [] });
    c.pts.push(p);
  }

  // Encontra o maior grupo conectado de células densas (planta principal)
  const visited = new Set();
  let bestClusterPts = [];
  for (const [k, cell] of cells) {
    if (visited.has(k)) continue;
    const q = [cell];
    visited.add(k);
    const clusterPts = [];
    while (q.length) {
      const cur = q.shift();
      for (const p of cur.pts) clusterPts.push(p);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const nk = (cur.cx + ox) + ',' + (cur.cy + oy);
          if (!visited.has(nk) && cells.has(nk)) {
            visited.add(nk);
            q.push(cells.get(nk));
          }
        }
      }
    }
    if (clusterPts.length > bestClusterPts.length) {
      bestClusterPts = clusterPts;
    }
  }

  const usePts = bestClusterPts.length ? bestClusterPts : pts;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of usePts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = 12000; // 12 metros de margem ao redor da planta principal
  return {
    minX: minX - pad,
    maxX: maxX + pad,
    minY: minY - pad,
    maxY: maxY + pad
  };
}

export async function convertDwgFilesTo3D(files, onProgress = () => {}) {
  const fileList = Array.from(files || []);
  if (!fileList.length) throw new Error('Nenhum arquivo DWG selecionado.');

  onProgress('Inicializando motor DWG WebAssembly…');
  const libredwg = await getLibreDwg();

  const parsedDbs = [];
  let hasWallsOrTerreo = false;
  for (let i = 0; i < fileList.length; i++) {
    const f = fileList[i];
    onProgress(`Lendo DWG (${i + 1}/${fileList.length}): ${f.name}…`);
    const buf = await f.arrayBuffer();
    const dwg = libredwg.dwg_read_data(buf, DwgFileTypeRef.DWG);
    if (!dwg) throw new Error(`Não foi possível ler o arquivo ${f.name}.`);
    const db = libredwg.convert(dwg);
    libredwg.dwg_free(dwg);
    parsedDbs.push({ name: f.name, db });
    if (/1\.0\d|terreo|térreo|fanwall|rmu/i.test(f.name)) hasWallsOrTerreo = true;
    for (const e of db.entities || []) {
      if (/^A-WALL/i.test(e.layer || '') || /FAN\s*WALL|CRAH/i.test(e.name || '')) {
        hasWallsOrTerreo = true;
        break;
      }
    }
  }

  onProgress('Calculando geometria 3D BIM, máquinas e TAGs…');
  const bbox = computeMainBBox(parsedDbs.map(x => x.db));
  const inMain = (x, y) => Number.isFinite(x) && Number.isFinite(y)
    && x >= bbox.minX && x <= bbox.maxX
    && y >= bbox.minY && y <= bbox.maxY;

  const layers = [];
  const layerIndexMap = new Map();
  const ensureLayer = (name, kind, base, h, w, color) => {
    if (!layerIndexMap.has(name)) {
      layerIndexMap.set(name, layers.length);
      layers.push({ name, kind, base, h, w, color });
    }
    return layerIndexMap.get(name);
  };

  const pipeBaseAag = hasWallsOrTerreo ? 2.60 : 1.25;
  const pipeBaseRag = hasWallsOrTerreo ? 2.60 : 1.25;
  const wallH = hasWallsOrTerreo ? 3.00 : 0.90;

  const LAY_FLOOR = ensureLayer('A-DETL (Planta Piso)', 'outro', 0, 0.02, 0.02, 0x6f8a93);
  const LAY_WALL  = ensureLayer('A-WALL (Paredes)', 'parede', 0, wallH, 0.18, 0xdbe2ea);
  const LAY_COLS  = ensureLayer('S-COLS (Pilares)', 'pilar', 0, wallH + 0.5, 0.35, 0x9aa5b1);
  const LAY_EQPM  = ensureLayer('M-EQPM (Máquinas)', 'equip', 0, 2.00, 0.95, 0xb98bff);
  // Cor hidráulica limpa padrão BIM (igual dh-07.json) — sem chutar azul/rosa no meio do mesmo tubo
  const LAY_PIPE  = ensureLayer('P-PIPE-CNTR (Hidráulica)', 'tubo', pipeBaseAag, 0.18, 0.18, 0x2ec486);

  const segs = [];
  const pipeSegIndices = [];
  const pipeMeta = new Map();
  const pipeDedupGrid = new Map();
  const PIPE_DEDUP_CELL = 500;
  const outlineLines = [];
  const floorDedup = new Set();
  const itemDedup = new Set();
  const names = [];
  const nameIdxMap = new Map();
  const rawItems = [];
  const tags = [];
  const tagDedup = new Set();

  const getNameIdx = n => {
    if (!nameIdxMap.has(n)) {
      nameIdxMap.set(n, names.length);
      names.push(n);
    }
    return nameIdxMap.get(n);
  };

  function isDuplicatePipe(x1, y1, x2, y2) {
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
    const ux = dx / len, uy = dy / len;
    const gx = Math.floor(mx / PIPE_DEDUP_CELL), gy = Math.floor(my / PIPE_DEDUP_CELL);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const list = pipeDedupGrid.get((gx + ox) + ',' + (gy + oy));
        if (!list) continue;
        for (const sIdx of list) {
          const s = segs[sIdx];
          const m = pipeMeta.get(sIdx);
          if (!m) continue;
          if (Math.abs(ux * m.ux + uy * m.uy) <= 0.96) continue;
          if (distPtSeg(x1, y1, s) <= 75 && distPtSeg(x2, y2, s) <= 75) return true;
        }
      }
    }
    return false;
  }

  function addSeg(x1, y1, x2, y2, layerIdx, widthMm = 0, isPipe = false, extraPipeInfo = null) {
    if (!inMain(x1, y1) && !inMain(x2, y2)) return -1;
    const rx1 = Math.round(x1), ry1 = Math.round(y1);
    const rx2 = Math.round(x2), ry2 = Math.round(y2);
    const len = Math.hypot(rx2 - rx1, ry2 - ry1);
    if (len < 15) return -1;

    if (isPipe) {
      if (isDuplicatePipe(rx1, ry1, rx2, ry2)) return -1;
      const idx = segs.length;
      segs.push([rx1, ry1, rx2, ry2, layerIdx, Math.round(widthMm)]);
      const mx = (rx1 + rx2) / 2, my = (ry1 + ry2) / 2;
      const ux = (rx2 - rx1) / len, uy = (ry2 - ry1) / len;
      pipeSegIndices.push(idx);
      pipeMeta.set(idx, { mx, my, ux, uy, len, fromCntr1: !!extraPipeInfo?.fromCntr1 });
      const seenCell = new Set();
      for (const [px, py] of [[rx1, ry1], [mx, my], [rx2, ry2]]) {
        const k = Math.floor(px / PIPE_DEDUP_CELL) + ',' + Math.floor(py / PIPE_DEDUP_CELL);
        if (seenCell.has(k)) continue;
        seenCell.add(k);
        if (!pipeDedupGrid.has(k)) pipeDedupGrid.set(k, []);
        pipeDedupGrid.get(k).push(idx);
      }
      return idx;
    }

    const qx1 = Math.round(rx1 / 20), qy1 = Math.round(ry1 / 20);
    const qx2 = Math.round(rx2 / 20), qy2 = Math.round(ry2 / 20);
    const fwd = (qx1 < qx2 || (qx1 === qx2 && qy1 <= qy2))
      ? `${qx1},${qy1},${qx2},${qy2},${layerIdx}`
      : `${qx2},${qy2},${qx1},${qy1},${layerIdx}`;
    if (floorDedup.has(fwd)) return -1;
    floorDedup.add(fwd);
    const idx = segs.length;
    segs.push(widthMm > 0 ? [rx1, ry1, rx2, ry2, layerIdx, Math.round(widthMm)] : [rx1, ry1, rx2, ry2, layerIdx]);
    return idx;
  }

  for (const { name: fileName, db } of parsedDbs) {
    const blocks = new Map();
    for (const b of db.tables?.BLOCK_RECORD?.entries || []) {
      if (b?.name) blocks.set(b.name, b);
    }
    const sectorLabel = fileName.replace(/\.dwg$/i, '');

    function walk(ents, T, inhLayer, depth, skipFloor) {
      for (const e of ents || []) {
        let layer = (e.layer && e.layer !== '0') ? e.layer : (inhLayer || '0');
        const isCntr = /^P-PIPE-CNTR/i.test(layer);
        const fromCntr1 = /^P-PIPE-CNTR-1/i.test(layer);
        const isPipeOutline = /^P-PIPE$/i.test(layer) || /^P-PIPE-[1-8]$/i.test(layer);
        const isWall = /^A-WALL|^I-WALL/i.test(layer);
        const isCol = /^S-COLS|^A-COLS/i.test(layer);
        const isEqpm = /^M-EQPM/i.test(layer) || /FAN\s*WALL|CRAH|Dog House/i.test(e.name || '');
        const isFloor = /^(A-DETL|S-GRID|A-DOOR|A-GLAZ|A-FLOR)/i.test(layer);

        if ((e.type === 'MTEXT' || e.type === 'TEXT') && depth === 0) {
          const pt = e.insertionPoint || e.startPoint;
          if (pt) {
            const wpt = tfPoint(pt, T);
            if (inMain(wpt.x, wpt.y)) {
              const matches = String(e.text || e.contents || '').match(/\b\d{4}\b/g) || [];
              for (const tok of matches) {
                const n = parseInt(tok, 10);
                if (n >= 2020 && n <= 2035) continue;
                if (n < 100) continue;
                const tk = `${tok}:${Math.round(wpt.x / 350)}:${Math.round(wpt.y / 350)}`;
                if (!tagDedup.has(tk)) {
                  tagDedup.add(tk);
                  tags.push([tok, Math.round(wpt.x), Math.round(wpt.y), sectorLabel]);
                }
              }
            }
          }
          continue;
        }

        if (e.type === 'INSERT') {
          const bName = e.name || '';
          const ipt = tfPoint(e.insertionPoint || { x: 0, y: 0 }, T);
          if (depth === 0 && !inMain(ipt.x, ipt.y)) continue;

          // Equipamentos Fan Wall / CRAH / CDU / Dog House: calcula o centro e dimensões REAIS do bloco CAD!
          const isEqpmBlock = /FAN\s*WALL|CRAH|CDU|CHILLER|BOMBA|PUMP|DOG\s*HOUSE/i.test(bName)
            || (/^M-EQPM/i.test(layer) && !/ARC|ESTRUT|GRID|FLOOR|ROOF/i.test(bName));
          if (depth <= 1 && isEqpmBlock && blocks.has(bName) && inMain(ipt.x, ipt.y)) {
            const bk = blocks.get(bName);
            const bb = computeBlockLocalBBox(bk);
            if (bb) {
              const bp = bk.basePoint || { x: 0, y: 0 };
              const T2 = composeT(T, {
                x: e.insertionPoint?.x || 0,
                y: e.insertionPoint?.y || 0,
                r: e.rotation || 0,
                sx: e.xScale || 1,
                sy: e.yScale || 1
              });
              const T3 = composeT(T2, { x: -bp.x, y: -bp.y, r: 0, sx: 1, sy: 1 });
              // Orienta o segmento 3D ao longo do eixo maior do bloco, com a largura exata do eixo menor
              const sx = Math.abs(T3.sx || 1), sy = Math.abs(T3.sy || 1);
              let p1, p2, widthMm;
              if (bb.w * sx >= bb.h * sy) {
                p1 = tfPoint({ x: bb.minX, y: bb.cy }, T3);
                p2 = tfPoint({ x: bb.maxX, y: bb.cy }, T3);
                widthMm = bb.h * sy;
              } else {
                p1 = tfPoint({ x: bb.cx, y: bb.minY }, T3);
                p2 = tfPoint({ x: bb.cx, y: bb.maxY }, T3);
                widthMm = bb.w * sx;
              }
              addSeg(p1.x, p1.y, p2.x, p2.y, LAY_EQPM, Math.max(250, Math.min(4500, widthMm)), false);
              continue;
            }
          }

          const cat = classifyItemCat(bName);
          if (cat && inMain(ipt.x, ipt.y)) {
            const ik = `${cat}:${Math.round(ipt.x / 60)}:${Math.round(ipt.y / 60)}`;
            if (!itemDedup.has(ik)) {
              itemDedup.add(ik);
              rawItems.push({ cat, nameIdx: getNameIdx(cleanBlockName(bName)), x: ipt.x, y: ipt.y, extraLen: cat === 'suporte' ? 600 : 0 });
            }
            continue;
          }

          if (depth < 4 && blocks.has(bName) && !/ARROW|SETA|DIM|TITLE|CARIMBO|SELO|BORDER/i.test(bName)) {
            const bk = blocks.get(bName);
            const bp = bk.basePoint || { x: 0, y: 0 };
            const T2 = composeT(T, {
              x: e.insertionPoint?.x || 0,
              y: e.insertionPoint?.y || 0,
              r: e.rotation || 0,
              sx: e.xScale || 1,
              sy: e.yScale || 1
            });
            const T3 = composeT(T2, { x: -bp.x, y: -bp.y, r: 0, sx: 1, sy: 1 });
            // Evita que símbolos 2D de válvulas/flanges inseridos no layer P-PIPE-CNTR virem tubos 3D gigantes!
            const bb = computeBlockLocalBBox(bk);
            const isSmallSymbol = !bb || (Math.max(bb.w * Math.abs(T3.sx || 1), bb.h * Math.abs(T3.sy || 1)) < 1200);
            const nextInhLayer = (isCntr && isSmallSymbol) ? 'A-DETL' : layer;
            walk(bk.entities, T3, nextInhLayer, depth + 1, !isEqpm && !isWall && !isCol && !isCntr);
          }
          continue;
        }

        if (e.type === 'HATCH' || e.type === 'VIEWPORT' || e.type === 'DIMENSION') continue;

        let targetLay = -1, isPipe = false;
        if (isCntr) { targetLay = LAY_PIPE; isPipe = true; }
        else if (isWall) targetLay = LAY_WALL;
        else if (isCol) targetLay = LAY_COLS;
        else if ((isFloor || isPipeOutline || isEqpm) && !skipFloor) targetLay = LAY_FLOOR;

        const emit = (p1, p2) => {
          if (isPipeOutline && depth <= 2 && inMain(p1.x, p1.y) && inMain(p2.x, p2.y)) {
            outlineLines.push([p1.x, p1.y, p2.x, p2.y]);
          }
          if (targetLay < 0) return;
          addSeg(p1.x, p1.y, p2.x, p2.y, targetLay, isPipe ? 180 : 0, isPipe, { fromCntr1 });
        };

        const emitPolyEdge = (v1, v2) => {
          const b = Number(v1?.bulge || 0);
          if (Math.abs(b) > 1e-4) {
            const dx = v2.x - v1.x, dy = v2.y - v1.y;
            const chord = Math.hypot(dx, dy);
            if (chord > 5) {
              const theta = 4 * Math.atan(b);
              const r = chord / (2 * Math.sin(Math.abs(theta) / 2));
              if (Number.isFinite(r) && r > 5 && r < 25000) {
                const mx = (v1.x + v2.x) / 2, my = (v1.y + v2.y) / 2;
                const sgn = b >= 0 ? 1 : -1;
                const h = Math.sqrt(Math.max(0, r * r - (chord * chord) / 4)) * (Math.abs(theta) > Math.PI ? -1 : 1) * sgn;
                const cx = mx - (dy / chord) * h;
                const cy = my + (dx / chord) * h;
                const a0 = Math.atan2(v1.y - cy, v1.x - cx);
                const steps = Math.min(12, Math.max(4, Math.ceil(Math.abs(theta) / (Math.PI / 8))));
                let prev = tfPoint(v1, T);
                for (let k = 1; k <= steps; k++) {
                  const ang = a0 + theta * (k / steps);
                  const pt = tfPoint({ x: cx + r * Math.cos(ang), y: cy + r * Math.sin(ang) }, T);
                  emit(prev, pt);
                  prev = pt;
                }
                return;
              }
            }
          }
          emit(tfPoint(v1, T), tfPoint(v2, T));
        };

        if (e.type === 'LINE' && e.startPoint && e.endPoint) {
          emit(tfPoint(e.startPoint, T), tfPoint(e.endPoint, T));
        } else if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE' || e.type === 'POLYLINE3D') && Array.isArray(e.vertices) && e.vertices.length > 1) {
          const vs = e.vertices;
          for (let i = 1; i < vs.length; i++) emitPolyEdge(vs[i - 1], vs[i]);
          if ((e.flag & 1 || e.closed) && vs.length > 2) emitPolyEdge(vs[vs.length - 1], vs[0]);
        } else if ((e.type === 'ARC' || e.type === 'CIRCLE') && e.center && e.radius > 15 && e.radius < 25000) {
          const a0 = e.type === 'ARC' ? (e.startAngle || 0) : 0;
          let a1 = e.type === 'ARC' ? (e.endAngle || Math.PI * 2) : Math.PI * 2;
          if (a1 < a0) a1 += Math.PI * 2;
          const n = Math.min(12, Math.max(6, Math.ceil((a1 - a0) / (Math.PI / 6))));
          let prev = null;
          for (let i = 0; i <= n; i++) {
            const ang = a0 + (a1 - a0) * (i / n);
            const pt = tfPoint({ x: e.center.x + e.radius * Math.cos(ang), y: e.center.y + e.radius * Math.sin(ang) }, T);
            if (prev) emit(prev, pt);
            prev = pt;
          }
        }
      }
    }

    walk(db.entities || [], { x: 0, y: 0, r: 0, sx: 1, sy: 1 }, '0', 0, false);
  }

  // ============================================================================
  // RECONSTRUÇÃO BIM FIEL DOS TUBOS:
  // 1) Remove marcas 2D de flange/válvula no layer P-PIPE-CNTR
  // 2) Calcula diâmetro real por par simétrico de contornos P-PIPE (com posse por tubo mais próximo)
  // 3) Suaviza diâmetro ao longo de trechos colineares contínuos
  // 4) Fecha vãos colineares (<=750mm), curvas tracejadas, cantos 90°/45° e derivações T
  // ============================================================================
  const otherSegs = [];
  let pipes = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (layers[s[4]] && layers[s[4]].kind === 'tubo') {
      const dx = s[2] - s[0], dy = s[3] - s[1], len = Math.hypot(dx, dy);
      if (len < 10) continue;
      pipes.push({
        x1: s[0], y1: s[1], x2: s[2], y2: s[3],
        layer: s[4], dia: s[5] || 180,
        len, ux: dx / len, uy: dy / len,
        mx: (s[0] + s[2]) / 2, my: (s[1] + s[3]) / 2,
        dead: false, measuredDia: 0
      });
    } else {
      otherSegs.push(s);
    }
  }

  const buildSegGrid = (list, cellSz = 1000) => {
    const g = new Map();
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p.dead) continue;
      const steps = Math.max(1, Math.ceil(p.len / (cellSz * 0.5)));
      const seen = new Set();
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const px = p.x1 + (p.x2 - p.x1) * t;
        const py = p.y1 + (p.y2 - p.y1) * t;
        const key = Math.floor(px / cellSz) + ',' + Math.floor(py / cellSz);
        if (seen.has(key)) continue;
        seen.add(key);
        let arr = g.get(key);
        if (!arr) g.set(key, arr = []);
        arr.push(i);
      }
    }
    return g;
  };

  const querySegGrid = (grid, x1, y1, x2, y2, cellSz = 1000) => {
    const minGx = Math.floor(Math.min(x1, x2) / cellSz) - 1;
    const maxGx = Math.floor(Math.max(x1, x2) / cellSz) + 1;
    const minGy = Math.floor(Math.min(y1, y2) / cellSz) - 1;
    const maxGy = Math.floor(Math.max(y1, y2) / cellSz) + 1;
    const out = new Set();
    for (let gx = minGx; gx <= maxGx; gx++) {
      for (let gy = minGy; gy <= maxGy; gy++) {
        const arr = grid.get(gx + ',' + gy);
        if (arr) for (const idx of arr) out.add(idx);
      }
    }
    return out;
  };

  // Stage A1: remove tiny flange edge ticks (<=45mm) parallel to a main pipe at flange offset
  const pGridA = buildSegGrid(pipes, 1000);
  for (let i = 0; i < pipes.length; i++) {
    const p = pipes[i];
    if (p.len > 45) continue;
    const cands = querySegGrid(pGridA, p.x1, p.y1, p.x2, p.y2, 1000);
    let touchesElbow = false, isFlangeTick = false;
    for (const j of cands) {
      if (j === i) continue;
      const q = pipes[j];
      const d1 = Math.min(Math.hypot(p.x1 - q.x1, p.y1 - q.y1), Math.hypot(p.x1 - q.x2, p.y1 - q.y2));
      const d2 = Math.min(Math.hypot(p.x2 - q.x1, p.y2 - q.y1), Math.hypot(p.x2 - q.x2, p.y2 - q.y2));
      const dot = Math.abs(p.ux * q.ux + p.uy * q.uy);
      if (q.len >= 300 && dot > 0.96) {
        const perp = Math.abs((p.mx - q.x1) * (-q.uy) + (p.my - q.y1) * q.ux);
        const along = (p.mx - q.x1) * q.ux + (p.my - q.y1) * q.uy;
        if (perp >= 50 && perp <= 350 && along >= -350 && along <= q.len + 350) isFlangeTick = true;
      }
      if (q.len >= 20 && Math.min(d1, d2) < 90 && dot > 0.35 && dot < 0.98) touchesElbow = true;
    }
    if ((isFlangeTick || p.len <= 22) && !touchesElbow) p.dead = true;
  }

  // Stage A2: remove perpendicular flange/valve crossbars (<=520mm) straddling a pipe with no continuation
  const pGridA2 = buildSegGrid(pipes, 1000);
  for (let i = 0; i < pipes.length; i++) {
    const p = pipes[i];
    if (p.dead || p.len > 520) continue;
    const cands = querySegGrid(pGridA2, p.x1, p.y1, p.x2, p.y2, 1000);
    let hasCont = false, straddles = false, hasTwin = false;
    for (const j of cands) {
      if (j === i) continue;
      const q = pipes[j];
      if (q.dead) continue;
      const dot = Math.abs(p.ux * q.ux + p.uy * q.uy);
      if (q.len >= 120 && dot > 0.85) {
        const d1 = distPtSeg(p.x1, p.y1, [q.x1, q.y1, q.x2, q.y2]);
        const d2 = distPtSeg(p.x2, p.y2, [q.x1, q.y1, q.x2, q.y2]);
        if (Math.min(d1, d2) <= 35 && Math.abs((p.mx - q.x1) * (-q.uy) + (p.my - q.y1) * q.ux) <= 35) hasCont = true;
      }
      if (q.len >= 450 && dot < 0.15) {
        const perpToQ = Math.abs((p.mx - q.x1) * (-q.uy) + (p.my - q.y1) * q.ux);
        const alongQ = (p.mx - q.x1) * q.ux + (p.my - q.y1) * q.uy;
        if (perpToQ <= 45 && alongQ >= -350 && alongQ <= q.len + 350) {
          const s1 = (p.x1 - q.x1) * (-q.uy) + (p.y1 - q.y1) * q.ux;
          const s2 = (p.x2 - q.x1) * (-q.uy) + (p.y2 - q.y1) * q.ux;
          if (s1 * s2 < 0) straddles = true;
        }
      }
      if (q.len <= 520 && q.len >= 120 && dot > 0.96) {
        const perp = Math.abs((p.mx - q.x1) * (-q.uy) + (p.my - q.y1) * q.ux);
        const along = Math.abs((p.mx - q.mx) * q.ux + (p.my - q.my) * q.uy);
        if (perp >= 15 && perp <= 220 && along <= 60) hasTwin = true;
      }
    }
    if (!hasCont && (straddles || hasTwin)) p.dead = true;
  }
  pipes = pipes.filter(p => !p.dead);

  // Stage B: Symmetric P-PIPE outline diameter measurement (each outline owned by closest parallel pipe)
  const cleanOutlines = [];
  for (const ol of outlineLines) {
    const dx = ol[2] - ol[0], dy = ol[3] - ol[1], len = Math.hypot(dx, dy);
    if (len >= 100) {
      cleanOutlines.push({ x1: ol[0], y1: ol[1], x2: ol[2], y2: ol[3], len, ux: dx / len, uy: dy / len, mx: (ol[0] + ol[2]) / 2, my: (ol[1] + ol[3]) / 2 });
    }
  }
  const OCELL = 1000;
  const outGrid = buildSegGrid(cleanOutlines, OCELL);
  const pGridOwn = buildSegGrid(pipes, OCELL);
  const outlineOwner = new Int32Array(cleanOutlines.length).fill(-1);
  for (let oi = 0; oi < cleanOutlines.length; oi++) {
    const l = cleanOutlines[oi];
    const cands = querySegGrid(pGridOwn, l.x1, l.y1, l.x2, l.y2, OCELL);
    let bestP = -1, bestPerp = 325;
    for (const pi of cands) {
      const p = pipes[pi];
      if (p.len < 80 || Math.abs(l.ux * p.ux + l.uy * p.uy) < 0.97) continue;
      const a1 = (l.x1 - p.x1) * p.ux + (l.y1 - p.y1) * p.uy;
      const a2 = (l.x2 - p.x1) * p.ux + (l.y2 - p.y1) * p.uy;
      const ov = Math.min(p.len, Math.max(a1, a2)) - Math.max(0, Math.min(a1, a2));
      if (ov < Math.min(120, Math.min(p.len, l.len) * 0.35)) continue;
      const perp = Math.abs((l.mx - p.x1) * (-p.uy) + (l.my - p.y1) * p.ux);
      if (perp >= 24 && perp < bestPerp) { bestPerp = perp; bestP = pi; }
    }
    outlineOwner[oi] = bestP;
  }

  for (let pi = 0; pi < pipes.length; pi++) {
    const p = pipes[pi];
    if (p.len < 80) continue;
    const cands = querySegGrid(outGrid, p.x1, p.y1, p.x2, p.y2, OCELL);
    const pos = [], neg = [];
    for (const oi of cands) {
      if (outlineOwner[oi] !== pi) continue;
      const l = cleanOutlines[oi];
      if (Math.abs(l.ux * p.ux + l.uy * p.uy) < 0.97) continue;
      const a1 = (l.x1 - p.x1) * p.ux + (l.y1 - p.y1) * p.uy;
      const a2 = (l.x2 - p.x1) * p.ux + (l.y2 - p.y1) * p.uy;
      const ov = Math.min(p.len, Math.max(a1, a2)) - Math.max(0, Math.min(a1, a2));
      if (ov < Math.min(120, p.len * 0.35)) continue;
      const perp = (l.mx - p.x1) * (-p.uy) + (l.my - p.y1) * p.ux;
      const absP = Math.abs(perp);
      if (absP < 24 || absP > 320) continue;
      if (perp > 0) pos.push({ r: absP, ov });
      else neg.push({ r: absP, ov });
    }
    let bestAvgR = Infinity, bestDia = 0, bestOv = 0;
    for (const a of pos) {
      for (const b of neg) {
        const avgR = (a.r + b.r) / 2;
        if (Math.abs(a.r - b.r) > Math.max(12, avgR * 0.08)) continue;
        const ov = Math.min(a.ov, b.ov);
        if (avgR < bestAvgR - 10 || (Math.abs(avgR - bestAvgR) <= 10 && ov > bestOv)) {
          bestAvgR = avgR; bestOv = ov; bestDia = Math.round(a.r + b.r);
        }
      }
    }
    if (bestDia >= 48 && bestDia <= 620) {
      p.measuredDia = bestDia;
      p.dia = bestDia;
    }
  }

  // Smooth diameters along collinear pipe runs
  const pGridB = buildSegGrid(pipes, 1200);
  const colAdj = pipes.map(() => []);
  for (let i = 0; i < pipes.length; i++) {
    const a = pipes[i];
    const cands = querySegGrid(pGridB, a.x1, a.y1, a.x2, a.y2, 1200);
    for (const j of cands) {
      if (j <= i) continue;
      const b = pipes[j];
      if (Math.abs(a.ux * b.ux + a.uy * b.uy) < 0.97) continue;
      if (Math.abs((b.mx - a.x1) * (-a.uy) + (b.my - a.y1) * a.ux) > 30) continue;
      const b1 = (b.x1 - a.x1) * a.ux + (b.y1 - a.y1) * a.uy;
      const b2 = (b.x2 - a.x1) * a.ux + (b.y2 - a.y1) * a.uy;
      const gap = Math.max(0, Math.max(-Math.max(b1, b2), Math.min(b1, b2) - a.len));
      if (gap <= 900) { colAdj[i].push(j); colAdj[j].push(i); }
    }
  }
  const visCol = new Uint8Array(pipes.length);
  for (let i = 0; i < pipes.length; i++) {
    if (visCol[i]) continue;
    const comp = [], q = [i];
    visCol[i] = 1;
    while (q.length) {
      const u = q.shift(); comp.push(u);
      for (const v of colAdj[u]) if (!visCol[v]) { visCol[v] = 1; q.push(v); }
    }
    const votes = new Map();
    for (const idx of comp) {
      const p = pipes[idx];
      if (p.measuredDia > 0) {
        const bk = Math.round(p.measuredDia / 15) * 15;
        const cur = votes.get(bk) || { w: 0, sum: 0 };
        cur.w += p.len; cur.sum += p.measuredDia * p.len;
        votes.set(bk, cur);
      }
    }
    if (votes.size > 0) {
      let bestW = -1, domDia = 180;
      for (const v of votes.values()) if (v.w > bestW) { bestW = v.w; domDia = Math.round(v.sum / v.w); }
      for (const idx of comp) {
        const p = pipes[idx];
        if (!p.measuredDia || (p.len < 1200 && Math.abs(p.dia - domDia) > 35)) p.dia = domDia;
      }
    }
  }
  for (let i = 0; i < pipes.length; i++) {
    const p = pipes[i];
    if (p.measuredDia > 0 || p.len > 400) continue;
    const cands = querySegGrid(pGridB, p.x1, p.y1, p.x2, p.y2, 1200);
    let bestD = 300, bestDia = 0;
    for (const j of cands) {
      if (j === i) continue;
      const q = pipes[j];
      if (q.len < 300) continue;
      const d = Math.min(distPtSeg(p.x1, p.y1, [q.x1, q.y1, q.x2, q.y2]), distPtSeg(p.x2, p.y2, [q.x1, q.y1, q.x2, q.y2]));
      if (d < bestD) { bestD = d; bestDia = q.dia; }
    }
    if (bestDia > 0) p.dia = bestDia;
  }

  // Stage C: Close collinear gaps (<=750mm), dashed elbow arcs, 90°/45° corners & T-junctions
  const collectEnds = list => {
    const ends = [];
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      ends.push({ x: p.x1, y: p.y1, ux: -p.ux, uy: -p.uy, idx: i, layer: p.layer, dia: p.dia, len: p.len });
      ends.push({ x: p.x2, y: p.y2, ux: p.ux, uy: p.uy, idx: i, layer: p.layer, dia: p.dia, len: p.len });
    }
    return ends;
  };
  const markConnected = (ends, list, tol) => {
    const used = new Uint8Array(ends.length);
    const g = buildSegGrid(list, 1000);
    for (let i = 0; i < ends.length; i++) {
      const e = ends[i];
      for (const j of querySegGrid(g, e.x, e.y, e.x, e.y, 1000)) {
        if (j === e.idx) continue;
        const q = list[j];
        if (distPtSeg(e.x, e.y, [q.x1, q.y1, q.x2, q.y2]) <= tol) { used[i] = 1; break; }
      }
    }
    return { used, g };
  };
  const pushBridge = (x1, y1, x2, y2, layer, dia) => {
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
    if (len < 10) return;
    pipes.push({
      x1: Math.round(x1), y1: Math.round(y1), x2: Math.round(x2), y2: Math.round(y2),
      layer, dia: Math.round(dia), len, ux: dx / len, uy: dy / len,
      mx: (x1 + x2) / 2, my: (y1 + y2) / 2
    });
  };

  // C1: Collinear gaps <= 750mm
  {
    const ends = collectEnds(pipes);
    const { used } = markConnected(ends, pipes, 15);
    for (let i = 0; i < ends.length; i++) {
      if (used[i]) continue;
      const A = ends[i];
      let bestJ = -1, bestDist = 750;
      for (let j = i + 1; j < ends.length; j++) {
        if (used[j] || ends[j].idx === A.idx) continue;
        const B = ends[j];
        const vx = B.x - A.x, vy = B.y - A.y, dist = Math.hypot(vx, vy);
        if (dist < 12 || dist >= bestDist) continue;
        const dx = vx / dist, dy = vy / dist;
        if (A.ux * dx + A.uy * dy > 0.94 && B.ux * (-dx) + B.uy * (-dy) > 0.94) {
          bestDist = dist; bestJ = j;
        }
      }
      if (bestJ >= 0) {
        used[i] = 1; used[bestJ] = 1;
        const B = ends[bestJ];
        pushBridge(A.x, A.y, B.x, B.y, A.layer, (A.dia + B.dia) / 2);
      }
    }
  }

  // C2: Dashed elbow arcs <= 200mm
  {
    const ends = collectEnds(pipes);
    const { used } = markConnected(ends, pipes, 15);
    for (let i = 0; i < ends.length; i++) {
      if (used[i] || ends[i].len > 220) continue;
      const A = ends[i];
      let bestJ = -1, bestDist = 200;
      for (let j = 0; j < ends.length; j++) {
        if (i === j || used[j] || ends[j].idx === A.idx) continue;
        const B = ends[j];
        const vx = B.x - A.x, vy = B.y - A.y, dist = Math.hypot(vx, vy);
        if (dist < 10 || dist >= bestDist) continue;
        const dx = vx / dist, dy = vy / dist;
        if (A.ux * dx + A.uy * dy > 0.65 && B.ux * (-dx) + B.uy * (-dy) > 0.65) {
          bestDist = dist; bestJ = j;
        }
      }
      if (bestJ >= 0) {
        used[i] = 1; used[bestJ] = 1;
        const B = ends[bestJ];
        pushBridge(A.x, A.y, B.x, B.y, B.len > A.len ? B.layer : A.layer, Math.max(A.dia, B.dia));
      }
    }
  }

  // C3: 90°/45° corners & T-junctions
  {
    const ends = collectEnds(pipes);
    const { used, g } = markConnected(ends, pipes, 20);
    for (let i = 0; i < ends.length; i++) {
      if (used[i] || ends[i].len < 150) continue;
      const A = ends[i];
      let bestJ = -1, bestCost = 900, bestPt = null;
      for (let j = i + 1; j < ends.length; j++) {
        if (used[j] || ends[j].idx === A.idx || ends[j].len < 150) continue;
        const B = ends[j];
        const det = A.ux * B.uy - A.uy * B.ux;
        if (Math.abs(det) < 0.45) continue;
        const rx = B.x - A.x, ry = B.y - A.y;
        const t = (rx * B.uy - ry * B.ux) / det;
        const s = (rx * A.uy - ry * A.ux) / det;
        if (t > 10 && t <= 480 && s > 10 && s <= 480 && t + s < bestCost) {
          bestCost = t + s; bestJ = j;
          bestPt = { x: A.x + t * A.ux, y: A.y + t * A.uy };
        }
      }
      if (bestJ >= 0 && bestPt) {
        used[i] = 1; used[bestJ] = 1;
        const B = ends[bestJ];
        const dia = (A.dia + B.dia) / 2;
        pushBridge(A.x, A.y, bestPt.x, bestPt.y, A.layer, dia);
        pushBridge(B.x, B.y, bestPt.x, bestPt.y, B.layer, dia);
      }
    }
    for (let i = 0; i < ends.length; i++) {
      if (used[i] || ends[i].len < 150) continue;
      const A = ends[i];
      const cands = querySegGrid(g, A.x, A.y, A.x + A.ux * 400, A.y + A.uy * 400, 1000);
      let bestT = 380, bestHit = null;
      for (const j of cands) {
        if (j === A.idx) continue;
        const q = pipes[j];
        const det = A.ux * q.uy - A.uy * q.ux;
        if (Math.abs(det) < 0.5) continue;
        const rx = q.x1 - A.x, ry = q.y1 - A.y;
        const t = (rx * q.uy - ry * q.ux) / det;
        const s = (rx * A.uy - ry * A.ux) / det;
        if (t > 12 && t < bestT && s >= -20 && s <= q.len + 20) {
          bestT = t;
          bestHit = { x: A.x + t * A.ux, y: A.y + t * A.uy };
        }
      }
      if (bestHit) {
        used[i] = 1;
        pushBridge(A.x, A.y, bestHit.x, bestHit.y, A.layer, A.dia);
      }
    }
  }

  // Reconstrói array final segs e vincula componentes 3D ao tubo mais próximo
  const finalSegs = [...otherSegs];
  const PCELL = 2000;
  const pipeGrid = new Map();
  for (const p of pipes) {
    const idx = finalSegs.length;
    finalSegs.push([Math.round(p.x1), Math.round(p.y1), Math.round(p.x2), Math.round(p.y2), p.layer, Math.round(p.dia)]);
    const seen = new Set();
    for (const [px, py] of [[p.x1, p.y1], [p.mx, p.my], [p.x2, p.y2]]) {
      const k = Math.floor(px / PCELL) + ',' + Math.floor(py / PCELL);
      if (seen.has(k)) continue;
      seen.add(k);
      if (!pipeGrid.has(k)) pipeGrid.set(k, []);
      pipeGrid.get(k).push(idx);
    }
  }

  const items = [];
  for (const it of rawItems) {
    const gx = Math.floor(it.x / PCELL), gy = Math.floor(it.y / PCELL);
    let bestSeg = -1, bestDist = 1500;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const cand = pipeGrid.get((gx + ox) + ',' + (gy + oy));
        if (!cand) continue;
        for (const sIdx of cand) {
          const d = distPtSeg(it.x, it.y, finalSegs[sIdx]);
          if (d < bestDist) { bestDist = d; bestSeg = sIdx; }
        }
      }
    }
    if (bestSeg >= 0) items.push([it.cat, it.nameIdx, Math.round(it.x), Math.round(it.y), bestSeg, it.extraLen]);
  }

  const friendlyName = (fn) => {
    const clean = fn.replace(/\.dwg$/i, '').replace(/\s*\(\d+\)\s*$/, '').trim();
    if (/0201-1\.04/i.test(clean)) return `DH 04 · Térreo — Corredor RMU/SLE & Fan Walls (${clean})`;
    if (/0202-1\.04/i.test(clean)) return `DH 04 · Térreo — Fan Walls 04A/04B (${clean})`;
    if (/0107-1\.04/i.test(clean)) return `DH 04 · Térreo — Planta Executiva (${clean})`;
    if (/0201-3\.04/i.test(clean)) return `DH 04 · Cobertura — Anel Principal (${clean})`;
    if (/0202-3\.04/i.test(clean)) return `DH 04 · Cobertura — Super Core (${clean})`;
    if (/0203-3\.04/i.test(clean)) return `DH 04 · Cobertura — Shafts Norte (${clean})`;
    if (/0204-3\.04/i.test(clean)) return `DH 04 · Cobertura — CAG Sul (${clean})`;
    return clean;
  };
  const baseTitle = fileList.length === 1
    ? friendlyName(fileList[0].name)
    : `${fileList.length} DWGs Unificados (${friendlyName(fileList[0].name)} + …)`;

  return {
    name: baseTitle,
    unit: 0.001,
    layers,
    segs: finalSegs,
    names,
    segName: [],
    items,
    tags
  };
}

