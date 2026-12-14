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

          if (depth < 2 && blocks.has(bName) && !/ARROW|SETA|DIM|TITLE|CARIMBO|SELO|BORDER/i.test(bName)) {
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
            walk(bk.entities, T3, layer, depth + 1, !isEqpm && !isWall && !isCol);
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
          if (isPipeOutline && depth === 0 && inMain(p1.x, p1.y) && inMain(p2.x, p2.y)) {
            outlineLines.push([p1.x, p1.y, p2.x, p2.y]);
          }
          if (targetLay < 0) return;
          addSeg(p1.x, p1.y, p2.x, p2.y, targetLay, isPipe ? 180 : 0, isPipe, { fromCntr1 });
        };

        if (e.type === 'LINE' && e.startPoint && e.endPoint) {
          emit(tfPoint(e.startPoint, T), tfPoint(e.endPoint, T));
        } else if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE' || e.type === 'POLYLINE3D') && Array.isArray(e.vertices) && e.vertices.length > 1) {
          const vs = e.vertices;
          for (let i = 1; i < vs.length; i++) emit(tfPoint(vs[i - 1], T), tfPoint(vs[i], T));
          if ((e.flag & 1 || e.closed) && vs.length > 2) emit(tfPoint(vs[vs.length - 1], T), tfPoint(vs[0], T));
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

  // Calcula distância até tubo paralelo vizinho apenas para limitar diâmetro (sem alterar cor/altura do tubo!)
  const pipeGrid = new Map();
  const PCELL = 2000;
  for (const segIdx of pipeSegIndices) {
    const s = segs[segIdx];
    const mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2;
    const k = Math.floor(mx / PCELL) + ',' + Math.floor(my / PCELL);
    if (!pipeGrid.has(k)) pipeGrid.set(k, []);
    pipeGrid.get(k).push(segIdx);
  }

  const nearestParallelDist = new Map();
  for (const segIdx of pipeSegIndices) {
    const m = pipeMeta.get(segIdx);
    if (!m) continue;
    const gx = Math.floor(m.mx / PCELL), gy = Math.floor(m.my / PCELL);
    let bestPerp = 9999;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const cand = pipeGrid.get((gx + ox) + ',' + (gy + oy));
        if (!cand) continue;
        for (const nIdx of cand) {
          if (nIdx === segIdx) continue;
          const nm = pipeMeta.get(nIdx);
          if (!nm || Math.abs(m.ux * nm.ux + m.uy * nm.uy) <= 0.94) continue;
          const vx = nm.mx - m.mx, vy = nm.my - m.my;
          if (Math.abs(vx * m.ux + vy * m.uy) > Math.max(m.len, nm.len) * 0.6 + 600) continue;
          const perp = Math.abs(vx * (-m.uy) + vy * m.ux);
          if (perp >= 180 && perp <= 1800 && perp < bestPerp) bestPerp = perp;
        }
      }
    }
    if (bestPerp < 9999) nearestParallelDist.set(segIdx, bestPerp);
  }

  // Diâmetros reais via P-PIPE
  const outGrid = new Map();
  const OCELL = 600;
  outlineLines.forEach((l, idx) => {
    const mx = (l[0] + l[2]) / 2, my = (l[1] + l[3]) / 2;
    const k = Math.floor(mx / OCELL) + ',' + Math.floor(my / OCELL);
    if (!outGrid.has(k)) outGrid.set(k, []);
    outGrid.get(k).push(idx);
  });

  for (const segIdx of pipeSegIndices) {
    const s = segs[segIdx], m = pipeMeta.get(segIdx);
    if (!m || m.len < 20) continue;
    const gx = Math.floor(m.mx / OCELL), gy = Math.floor(m.my / OCELL);
    let minPerp = 9999;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const cand = outGrid.get((gx + ox) + ',' + (gy + oy));
        if (!cand) continue;
        for (const oi of cand) {
          const ol = outlineLines[oi];
          const odx = ol[2] - ol[0], ody = ol[3] - ol[1], olen = Math.hypot(odx, ody);
          if (olen < 20 || Math.abs((odx / olen) * m.ux + (ody / olen) * m.uy) < 0.94) continue;
          const omx = (ol[0] + ol[2]) / 2, omy = (ol[1] + ol[3]) / 2;
          const vx = omx - m.mx, vy = omy - m.my;
          if (Math.abs(vx * m.ux + vy * m.uy) > m.len * 0.65 + 400) continue;
          const perp = Math.abs(vx * (-m.uy) + vy * m.ux);
          if (perp >= 25 && perp <= 180 && perp < minPerp) minPerp = perp;
        }
      }
    }
    let dia = s[5] || 180;
    if (minPerp < 9999) dia = Math.max(65, Math.min(320, Math.round(minPerp * 2)));
    const neighPerp = nearestParallelDist.get(segIdx);
    if (neighPerp) dia = Math.min(dia, Math.max(65, Math.round(neighPerp * 0.65)));
    s[5] = dia;
  }

  // Vincula componentes 3D ao tubo mais próximo
  const items = [];
  for (const it of rawItems) {
    const gx = Math.floor(it.x / PCELL), gy = Math.floor(it.y / PCELL);
    let bestSeg = -1, bestDist = 1500;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const cand = pipeGrid.get((gx + ox) + ',' + (gy + oy));
        if (!cand) continue;
        for (const sIdx of cand) {
          const d = distPtSeg(it.x, it.y, segs[sIdx]);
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
    segs,
    names,
    segName: [],
    items,
    tags
  };
}

