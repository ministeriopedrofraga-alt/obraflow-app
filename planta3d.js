/* ==========================================================================
   OBRAFLOW — PLANTA 3D INTERATIVA ATRELADA AO CONTROLE DE SPOOLS E SUPORTES
   Baseado em Three.js r128 (InstancedMesh + OrbitControls + OSNAP + Clashes)
   Vincula trechos/componentes 3D a spools/suportes com marcação direta no 3D.
   ========================================================================== */

(function () {
  const LINKS_STORE_KEY = 'obraflow_planta3d_links_v1';
  const LINKS_META_KEY = 'spool_3d_links_v1';
  const ACTIVE_PLANT_KEY = 'obraflow_planta3d_active_plant_v1';

  const PLANTS = [
    {
      id: 'dh-07',
      dh: 'DH 07',
      level: 'terreo',
      label: '⬇️ Térreo (De Baixo) — DH 07 · Fan Walls, RMUs & Máquinas (Modelo BIM 3D)',
      url: 'assets/plantas/dh-07.json',
      type: 'json'
    },
    {
      id: 'dh-04-cobertura',
      dh: 'DH 04',
      level: 'cobertura',
      label: '⬆️ Cobertura (De Cima) — DH 04 Completa · 4 DWGs Unificados (TAGs 1100–1599)',
      url: 'assets/plantas/dh-04-cobertura.json?v=2',
      type: 'json'
    }
  ];

  const STATUS_META = {
    'not-started': { label: 'Pendente', icon: '⚪', hex: 0x94a3b8, css: '#64748b', bg: '#f1f5f9' },
    received: { label: 'Recebido', icon: '🟡', hex: 0x0284c7, css: '#0284c7', bg: '#e0f2fe' },
    installed: { label: 'Instalado', icon: '🟢', hex: 0x10b981, css: '#059669', bg: '#dcfce7' },
    rejected: { label: 'Reprovado', icon: '🔴', hex: 0xdc2626, css: '#dc2626', bg: '#fee2e2' },
    returned: { label: 'Devolvido', icon: '↩️', hex: 0xea580c, css: '#ea580c', bg: '#ffedd5' }
  };

  const KINDS = {
    parede: ['Parede', 0, 3, 0.15],
    pilar: ['Pilar', 0, 3.8, 0.3],
    viga: ['Viga', 3.3, 0.5, 0.2],
    duto: ['Duto', 2.8, 0.4, 0.5],
    tubo: ['Tubulação', 2.6, 0.15, 0.15],
    calha: ['Eletrocalha', 3.15, 0.1, 0.3],
    equip: ['Equipamento', 0, 1.8, 0.8],
    outro: ['Linha no piso', 0, 0.02, 0.02],
    anot: ['Anotação (oculta)', 0, 0.02, 0.02]
  };

  const RULES = [
    ['anot', /COTA|DIM|TEXT|HACH|HATCH|EIXO|GRID|MOBIL|LEGEND|CARIMBO|SELO|NOTA|NOTE|DEFPOINT|VIEWPORT|VPORT|IDEN|HDLN|ANNO/],
    ['duto', /DUTO|DUCT|HVAC|INSUF|RETORNO|EXAUST|AR.?COND|GRELHA|DIFUS/],
    ['tubo', /TUB|PIPE|HIDR|AGUA|CHW|DRENO|INCEND|SPK|SPRINK|ESGOT|GAS|REFRIG|FRIGO|CNDT|CONDUIT/],
    ['calha', /ELET|CALHA|LEITO|TRAY|CABO|PERFIL/],
    ['viga', /VIGA|BEAM/],
    ['pilar', /PILAR|COLUN|COLUMN|COLS/],
    ['equip', /EQUIP|EQPM|MAQ|FANCOIL|FAN.?COIL|CRAC|CRAH|CHILLER|BOMBA|PUMP|QUADRO|RACK/],
    ['parede', /PAREDE|WALL|ALVEN|DRYWALL|DIVIS/]
  ];

  const DISC = {
    A: ['Arquitetura', '#c9b99a'],
    S: ['Estrutura', '#8f8a82'],
    M: ['Mecânica', '#4fb3e8'],
    P: ['Hidráulica', '#1d7a46'],
    E: ['Elétrica', '#e0a800'],
    I: ['Interiores', '#b98cff'],
    O: ['Outros', '#6f8aa3']
  };

  const PAL = {
    parede: 0xc9d3dc, pilar: 0x8fa3b5, viga: 0x9b8f80, duto: 0x4fb3e8,
    tubo: 0x1d7a46, calha: 0xffd23f, equip: 0xb98cff, outro: 0x6f8aa3, anot: 0x555555
  };

  const CATN = {
    valv_borb: 'Válvula borboleta', valv_esf: 'Válvula esfera', filtro: 'Filtro Y',
    cambota: 'Junta flexível de borracha', mano: 'Manômetro', termo: 'Termômetro',
    acopl: 'Acoplamento ranhurado', uniao: 'União', flange: 'Flange',
    curva: 'Curva / cotovelo', tee: 'Tê', luva: 'Meia-luva', suporte: 'Suporte'
  };

  const PART = {
    steel: [0x9ea7b0, 0.35, 0.85], orange: [0xe8731a, 0.45, 0.2], iron: [0x3b4a5a, 0.5, 0.35],
    red: [0xc8102e, 0.4, 0.2], brass: [0xc9a227, 0.3, 0.75], rubber: [0x1f2326, 0.85, 0],
    white: [0xf1f1ee, 0.4, 0.1], chrome: [0xd7dde2, 0.15, 1], galv: [0xaab3bb, 0.4, 0.8],
    glass: [0xbfe3f2, 0.1, 0.1]
  };

  const SN = {
    end: ['Extremidade', 'sq'], corner: ['Canto', 'sq'], mid: ['Ponto médio', 'tri'],
    int: ['Interseção', 'x'], axis: ['Eixo do tubo', 'ci'], gtop: ['Geratriz superior', 'ci'],
    gbot: ['Geratriz inferior', 'ci'], free: ['Ponto livre', 'pl']
  };
  const BIAS = { end: 0, corner: 0, axis: 1, gtop: 1, gbot: 1, int: 2, mid: 4 };
  const GLY = {
    sq: '<rect x="3" y="3" width="14" height="14"/>',
    tri: '<path d="M10 2 18 17H2Z"/>',
    x: '<path d="M3 3 17 17M17 3 3 17"/>',
    ci: '<circle cx="10" cy="10" r="7"/>',
    pl: '<path d="M10 3v14M3 10h14"/>'
  };
  const HUE = ['vermelho', 'laranja', 'amarelo', 'verde', 'ciano', 'azul', 'roxo', 'magenta'];

  const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = (v, d = 2) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const guessKind = n => {
    const u = String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    for (const [k, r] of RULES) if (r.test(u)) return k;
    return 'outro';
  };
  const discOf = (name, kind) => {
    const m = /^([ASMPEI])[-_ ]/i.exec(name || '');
    if (m) return m[1].toUpperCase();
    return { parede: 'A', pilar: 'S', viga: 'S', duto: 'M', equip: 'M', tubo: 'P', calha: 'E' }[kind] || 'O';
  };
  const mkLayer = (name, color, kind) => {
    const K = KINDS[kind] || KINDS.outro;
    return { name, color, kind, base: K[1], h: K[2], w: K[3], vis: kind !== 'anot', n: 0, disc: discOf(name, kind) };
  };

  /* ================= Carregamento dinâmico de bibliotecas ================= */
  let libsPromise = null;
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) return resolve();
      const s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`Falha ao carregar ${src}`));
      document.head.appendChild(s);
    });
  }

  async function ensureLibs() {
    if (window.THREE && window.THREE.OrbitControls) return;
    if (!libsPromise) {
      libsPromise = (async () => {
        await loadScript('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js');
        await loadScript('https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js');
        try {
          await loadScript('https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/environments/RoomEnvironment.js');
        } catch (e) { /* opcional */ }
        try {
          await loadScript('https://cdn.jsdelivr.net/npm/dxf-parser@1.1.2/dist/dxf-parser.js');
        } catch (e) { /* opcional */ }
      })();
    }
    try {
      await libsPromise;
    } catch (err) {
      libsPromise = null;
      throw err;
    }
  }

  /* ================= Persistência de Vínculos (Local + Supabase) ================= */
  let linksMap = {};
  let linksSyncTimer = null;
  let linksLoadedRemote = false;

  function normalizeTag(raw) {
    return String(raw || '').trim().toUpperCase().replace(/\s+/g, ' ');
  }

  function linkKey(plantId, targetType, tagKey) {
    return `${plantId}::${targetType}::TAG::${normalizeTag(tagKey)}`;
  }

  function legacyLinkKey(plantId, targetType, targetId) {
    return `${plantId}::${targetType}::${targetId}`;
  }

  function loadLinksLocal() {
    try {
      const raw = localStorage.getItem(LINKS_STORE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      linksMap = parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      linksMap = {};
    }
  }

  function saveLinksLocal() {
    try {
      localStorage.setItem(LINKS_STORE_KEY, JSON.stringify(linksMap));
    } catch (e) {
      console.warn('Planta3D: falha ao salvar vínculos no localStorage', e);
    }
  }

  function mergeLinks(localObj, remoteObj) {
    const merged = Object.assign({}, remoteObj || {});
    Object.entries(localObj || {}).forEach(([k, v]) => {
      if (!v) return;
      const r = merged[k];
      if (!r || String(v.updatedAt || '') >= String(r.updatedAt || '')) {
        merged[k] = v;
      }
    });
    // Remove vínculos vazios marcados como removidos
    return merged;
  }

  async function pullLinksRemote() {
    if (typeof supabaseRestRequest !== 'function' || navigator.onLine === false) return;
    try {
      const rows = await supabaseRestRequest(`app_metadata?key=eq.${LINKS_META_KEY}&select=value`, {
        method: 'GET',
        queueOffline: false,
        timeoutMs: 12000
      });
      const remoteVal = Array.isArray(rows) && rows[0]?.value?.links ? rows[0].value.links : null;
      if (remoteVal && typeof remoteVal === 'object') {
        linksMap = mergeLinks(linksMap, remoteVal);
        saveLinksLocal();
        linksLoadedRemote = true;
      }
    } catch (e) {
      console.warn('Planta3D: não foi possível buscar vínculos remotos:', e);
    }
  }

  function scheduleLinksRemoteSync() {
    saveLinksLocal();
    if (linksSyncTimer) clearTimeout(linksSyncTimer);
    linksSyncTimer = setTimeout(async () => {
      linksSyncTimer = null;
      if (typeof supabaseRestRequest !== 'function' || navigator.onLine === false) return;
      try {
        const rows = await supabaseRestRequest(`app_metadata?key=eq.${LINKS_META_KEY}&select=value`, {
          method: 'GET',
          queueOffline: false,
          timeoutMs: 12000
        });
        const remoteVal = Array.isArray(rows) && rows[0]?.value?.links ? rows[0].value.links : {};
        linksMap = mergeLinks(linksMap, remoteVal);
        saveLinksLocal();
        const payload = {
          updatedAt: new Date().toISOString(),
          updatedBy: window.currentUser?.name || 'Operador',
          links: linksMap,
          version: 1
        };
        await supabaseRestRequest('app_metadata?on_conflict=key', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates' },
          body: JSON.stringify({ key: LINKS_META_KEY, value: payload }),
          queueOffline: false,
          timeoutMs: 15000
        });
      } catch (e) {
        console.warn('Planta3D: falha ao sincronizar vínculos no Supabase:', e);
      }
    }, 900);
  }

  loadLinksLocal();

  let autoTagLinks = []; // Vínculos automáticos extraídos dos textos vetoriais de PDFs carregados no 3D

  function getActiveLinksForPlant(plantId) {
    const out = [];
    const seenTags = new Set();
    Object.values(linksMap).forEach(entry => {
      if (!entry || entry.deleted || entry.plantId !== plantId) return;
      if ((entry.segIds && entry.segIds.length) || (entry.itemIds && entry.itemIds.length)) {
        out.push(entry);
        const tk = normalizeTag(entry.tagKey || entry.tag || '');
        if (tk) seenTags.add(tk);
      }
    });
    for (const autoEntry of autoTagLinks) {
      if (autoEntry.plantId !== plantId) continue;
      const tk = normalizeTag(autoEntry.tagKey || autoEntry.tag || '');
      if (tk && seenTags.has(tk)) continue;
      out.push(autoEntry);
    }
    return out;
  }

  function ensureSpoolForTag3D(tagText, dhCode = getPlantDh(), sectorHint = '') {
    const existing = findTarget('spool', tagText);
    if (existing) return existing;
    if (typeof spoolDb === 'undefined' || !Array.isArray(spoolDb)) return null;
    const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(dhCode) : dhCode;
    const areaVal = sectorHint || S.name || 'Planta 3D';
    const item = {
      id: 'sp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      number: String(tagText).trim(),
      part: '',
      dh: dhNorm,
      area: areaVal,
      sectorName: areaVal,
      diameter: '',
      lengthMeters: null,
      status: 'not-started',
      notes: `Cadastrado via Planta 3D (${dhNorm})`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    spoolDb.push(item);
    if (typeof spoolSaveAll === 'function') spoolSaveAll();
    return item;
  }

  function getPlantDh(plantId = activePlantId) {
    return (PLANTS.find(p => p.id === plantId) || PLANTS[0])?.dh || 'DH 07';
  }

  function resolveTargetForLink(entry) {
    if (!entry) return null;
    const list = entry.targetType === 'support' ? getSupportsList() : getSpoolsList();
    const tagKey = normalizeTag(entry.tagKey || entry.tag || '');
    const prefDh = entry.dh || getPlantDh(entry.plantId);
    if (tagKey) {
      const sameTag = list.filter(item => normalizeTag(item.number) === tagKey);
      if (sameTag.length) {
        const sameDh = sameTag.find(item => getTargetDh(item) === prefDh);
        return sameDh || sameTag[0];
      }
    }
    if (entry.targetId) {
      return list.find(item => item.id === entry.targetId) || null;
    }
    return null;
  }

  function getTagKeyFromTargetRef(targetType, targetIdOrTag) {
    const item = findTarget(targetType, targetIdOrTag);
    if (item && item.number) return normalizeTag(item.number);
    return normalizeTag(targetIdOrTag);
  }

  function getLinkForTarget(plantId, targetType, targetIdOrTag) {
    const tagKey = getTagKeyFromTargetRef(targetType, targetIdOrTag);
    if (tagKey) {
      const byTag = linksMap[linkKey(plantId, targetType, tagKey)];
      if (byTag && !byTag.deleted && ((byTag.segIds && byTag.segIds.length) || (byTag.itemIds && byTag.itemIds.length))) {
        return byTag;
      }
    }
    const legacy = linksMap[legacyLinkKey(plantId, targetType, targetIdOrTag)];
    if (legacy && !legacy.deleted && ((legacy.segIds && legacy.segIds.length) || (legacy.itemIds && legacy.itemIds.length))) {
      return legacy;
    }
    return null;
  }

  function getAnyLinkForTarget(targetType, targetIdOrTag) {
    const tagKey = getTagKeyFromTargetRef(targetType, targetIdOrTag);
    for (const entry of Object.values(linksMap)) {
      if (!entry || entry.deleted) continue;
      if (entry.targetType !== targetType) continue;
      if (!((entry.segIds && entry.segIds.length) || (entry.itemIds && entry.itemIds.length))) continue;
      if (tagKey && normalizeTag(entry.tagKey || entry.tag || '') === tagKey) return entry;
      if (entry.targetId === targetIdOrTag) return entry;
    }
    return null;
  }

  function setTargetLink(plantId, targetType, targetIdOrTag, segIds, itemIds, explicitTag = '') {
    const item = findTarget(targetType, targetIdOrTag);
    const rawTag = String(explicitTag || item?.number || targetIdOrTag || '').trim();
    const tagKey = normalizeTag(rawTag);
    if (!tagKey) return;
    const k = linkKey(plantId, targetType, tagKey);
    const cleanSegs = Array.from(new Set((segIds || []).map(Number).filter(Number.isFinite)));
    const cleanItems = Array.from(new Set((itemIds || []).map(Number).filter(Number.isFinite)));
    const now = new Date().toISOString();
    const user = window.currentUser?.name || 'Operador';
    const dh = item ? getTargetDh(item) : getPlantDh(plantId);
    const resolvedId = item ? item.id : (targetIdOrTag || '');
    // Limpa chave legada se existir
    const oldKey = legacyLinkKey(plantId, targetType, resolvedId);
    if (oldKey !== k && linksMap[oldKey]) {
      linksMap[oldKey] = { ...linksMap[oldKey], segIds: [], itemIds: [], deleted: true, updatedAt: now, updatedBy: user };
    }
    if (!cleanSegs.length && !cleanItems.length) {
      linksMap[k] = { plantId, targetType, tag: rawTag, tagKey, dh, targetId: resolvedId, segIds: [], itemIds: [], deleted: true, updatedAt: now, updatedBy: user };
    } else {
      linksMap[k] = { plantId, targetType, tag: rawTag, tagKey, dh, targetId: resolvedId, segIds: cleanSegs, itemIds: cleanItems, deleted: false, updatedAt: now, updatedBy: user };
    }
    scheduleLinksRemoteSync();
  }

  /* ================= Acesso aos dados de Spools e Suportes ================= */
  function getSpoolsList() {
    return typeof spoolDb !== 'undefined' && Array.isArray(spoolDb) ? spoolDb : [];
  }
  function getSupportsList() {
    return typeof spoolSupportDb !== 'undefined' && Array.isArray(spoolSupportDb) ? spoolSupportDb : [];
  }
  function findTarget(targetType, targetIdOrTag) {
    const list = targetType === 'support' ? getSupportsList() : getSpoolsList();
    if (!targetIdOrTag) return null;
    const byId = list.find(item => item.id === targetIdOrTag);
    if (byId) return byId;
    const tk = normalizeTag(targetIdOrTag);
    const prefDh = getPlantDh(activePlantId);
    const sameTag = list.filter(item => normalizeTag(item.number) === tk);
    if (!sameTag.length) return null;
    return sameTag.find(item => getTargetDh(item) === prefDh) || sameTag[0];
  }
  function getTargetDh(item) {
    if (!item) return '';
    return typeof normalizeDh === 'function' ? normalizeDh(item.dh) : String(item.dh || '');
  }
  function getTargetSector(item) {
    if (!item) return '';
    return typeof spoolSectorDisplayName === 'function' ? spoolSectorDisplayName(item) : (item.sectorName || item.area || '');
  }
  function getTargetLength(item) {
    if (!item) return null;
    return typeof spoolLengthMeters === 'function' ? spoolLengthMeters(item) : (Number(item.lengthMeters) || null);
  }

  /* ================= Estado da instância do visualizador 3D ================= */
  let mounted = false;
  let rootEl = null;
  let animId = 0;
  let ro = null;
  let keyHandler = null;

  const storedPlantId = localStorage.getItem(ACTIVE_PLANT_KEY);
  let activePlantId = (PLANTS.find(p => p.id === storedPlantId) || (storedPlantId === 'dh-04-terreo' ? PLANTS[1] : PLANTS[0])).id;
  let pendingFocus = null; // { targetType, targetId }

  // Estado da cena Three.js
  let R = null, scene = null, cam = null, ctl = null, sun = null;
  let group = null, hl = null, meas = null, floor = null, marks = null, rub = null;
  let boxGeo, ballGeo, markGeo, cylGeo, cylLoGeo, rodGeo, cylX, cylY, cylZ, hexX, sphGeo, BOXEDGE;
  let EDGEMAT, PLANMAT, HLMAT, HLE, clip = [], ray, ndc, v3;
  let MAT = {}, IM = {};
  let disposables = [], pick = [], pulse = null;
  let xray = false, panMode = false;
  let S = { layers: [], segs: [], mode: null, unit: 1, img: null, tex: null, name: '', items: [], names: [], segName: new Map(), showItems: true };
  let B = { cx: 0, cy: 0, d: 20, w: 20, hh: 20 }, CEIL = 4;
  let CL = [];
  let M = { on: false, a: null, list: [] };
  let SNON = { end: 1, mid: 1, int: 1, axis: 1 };
  let SG = new Map(), SLONG = [], SCELL = 1, SNAP = null, rafSnap = 0, lastEv = null;

  // Estado operacional de integração com Spools
  let uiTab = 'spools'; // 'spools' | 'clashes' | 'layers'
  let colorByStatus = true;
  let onlyLinked = false;
  let showTagLabels = true;
  let showMachineClosures = true;
  let machineClosurePoints = [];
  let closureFocusIdx = 0;
  let isFullscreen = false;
  let panelCollapsed = false;
  let markMode = false; // Modo "Marcar direto no 3D"
  let markStatus = 'installed';
  let linkMode = false; // Modo "Vincular trechos ao spool/suporte ativo"
  let activeTarget = null; // { targetType: 'spool'|'support', targetId: string, tag?: string }
  let selectedEntity = null; // { kind: 'seg'|'item', index: number }
  let tagLabelNodes = []; // mantido para compatibilidade
  let tagMeshGroup = null;
  let tagTexCache = new Map();
  let tagPlaneGeo = null;

  // Filtros do painel lateral de spools
  let sideKind = 'spool'; // 'spool' | 'support'
  let sideDh = 'DH 07';
  let sideStatus = 'all';
  let sideLinkFilter = 'all'; // 'all' | 'linked' | 'unlinked'
  let sideSearch = '';

  // Índices rápidos segIdx -> linkEntry, itemIdx -> linkEntry
  let segLinkIndex = new Map();
  let itemLinkIndex = new Map();

  function rebuildLinkIndices() {
    segLinkIndex = new Map();
    itemLinkIndex = new Map();
    const list = getActiveLinksForPlant(activePlantId);
    for (const entry of list) {
      for (const sId of entry.segIds || []) segLinkIndex.set(sId, entry);
      for (const iId of entry.itemIds || []) itemLinkIndex.set(iId, entry);
    }
  }

  function $(id) {
    return rootEl ? rootEl.querySelector('#' + id) : null;
  }

  function setMsg(text) {
    const el = $('p3dMsg');
    if (el) el.textContent = text;
  }

  function setBusy(text) {
    const el = $('p3dBusy');
    if (!el) return;
    if (text) {
      el.textContent = text;
      el.style.display = 'grid';
    } else {
      el.style.display = 'none';
    }
  }

  function wx(x) { return (x - B.cx) * S.unit; }
  function wz(y) { return -(y - B.cy) * S.unit; }

  function calcBounds() {
    let a = 1e18, b = 1e18, c = -1e18, d = -1e18;
    for (const s of S.segs) {
      if (s[0] < a) a = s[0]; if (s[2] < a) a = s[2];
      if (s[1] < b) b = s[1]; if (s[3] < b) b = s[3];
      if (s[0] > c) c = s[0]; if (s[2] > c) c = s[2];
      if (s[1] > d) d = s[1]; if (s[3] > d) d = s[3];
    }
    if (a > c) { a = 0; b = 0; c = 20; d = 20; }
    B = { cx: (a + c) / 2, cy: (b + d) / 2, d: Math.max(c - a, d - b, 1), w: c - a, hh: d - b };
  }

  function segBox(i) {
    const s = S.segs[i], L = S.layers[s[4]], k = S.unit;
    const x1 = wx(s[0]), z1 = wz(s[1]), x2 = wx(s[2]), z2 = wz(s[3]);
    const len = Math.hypot(x2 - x1, z2 - z1);
    const w = s[5] ? s[5] * k : L.w;
    return {
      x: (x1 + x2) / 2,
      z: (z1 + z2) / 2,
      a: Math.atan2(-(z2 - z1), x2 - x1),
      len,
      w,
      h: L.kind === 'tubo' ? w : L.h,
      y: L.kind === 'tubo' ? L.base + w / 2 : L.base + L.h / 2
    };
  }

  function topOf(L, s) {
    return L.kind === 'tubo' ? L.base + (s[5] ? s[5] * S.unit : L.w) : L.base + L.h;
  }

  function itemGeo(j) {
    const it = S.items[j];
    if (!it) return null;
    const gi = it[4], k = S.unit;
    if (gi < 0 || !S.segs[gi]) return null;
    const sg = S.segs[gi], L = S.layers[sg[4]];
    const x1 = wx(sg[0]), z1 = wz(sg[1]), x2 = wx(sg[2]), z2 = wz(sg[3]);
    const d = Math.max(0.04, sg[5] ? sg[5] * k : L.w);
    return { L, d, a: Math.atan2(-(z2 - z1), x2 - x1), x: wx(it[2]), z: wz(it[3]), y: L.base + d / 2 };
  }

  function getMat(kind, color, extraKey = '', overrideOpts = null) {
    const t = xray && (kind === 'parede' || kind === 'pilar' || kind === 'viga' || kind === 'equip');
    const key = `${kind}_${color}_${t}_${extraKey}`;
    if (MAT[key]) return MAT[key];
    const P = {
      parede: { color: 0xe4ded3, roughness: 0.9, metalness: 0 },
      pilar: { color: 0xa8a39b, roughness: 0.95, metalness: 0 },
      viga: { color: 0xa8a39b, roughness: 0.95, metalness: 0 },
      duto: { color: 0xb3bcc5, roughness: 0.28, metalness: 0.9 },
      calha: { color: 0xbfc6cd, roughness: 0.38, metalness: 0.85 },
      tubo: { color, roughness: 0.36, metalness: 0.22 },
      equip: { color: 0xe3e6ea, roughness: 0.42, metalness: 0.35 },
      cap: { color: 0x4a5563, roughness: 0.5, metalness: 0.4 },
      rod: { color: 0x7f868e, roughness: 0.45, metalness: 0.85 },
      flange: { color: 0xa3abb3, roughness: 0.32, metalness: 0.9 }
    }[kind] || { color, roughness: 0.7, metalness: 0.1 };
    const opts = Object.assign({}, P, {
      transparent: t,
      opacity: t ? 0.12 : 1,
      depthWrite: !t,
      envMapIntensity: P.metalness > 0.5 ? 1 : 0.45
    }, overrideOpts || {});
    return (MAT[key] = new THREE.MeshStandardMaterial(opts));
  }

  function imat(c, r, m) {
    const key = `${c}_${r}_${m}`;
    return IM[key] || (IM[key] = new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, envMapIntensity: m > 0.5 ? 1 : 0.5 }));
  }

  function getStatusColorForSeg(segIdx) {
    const link = segLinkIndex.get(segIdx);
    if (!link) return null;
    const target = resolveTargetForLink(link);
    if (!target || !target.status || target.status === 'not-started') return null;
    return STATUS_META[target.status] || null;
  }

  function getStatusColorForItem(itemIdx) {
    const link = itemLinkIndex.get(itemIdx);
    if (!link) return null;
    const target = resolveTargetForLink(link);
    if (!target || !target.status || target.status === 'not-started') return null;
    return STATUS_META[target.status] || null;
  }

  /* ================= Construção da Geometria 3D ================= */
  function buildSceneGeometry() {
    if (!group || !scene) return;
    rebuildLinkIndices();

    for (const g of disposables) g.dispose();
    disposables = [];
    group.clear();
    pick = [];

    const k = S.unit;
    const q = new THREE.Quaternion();
    const Y = new THREE.Vector3(0, 1, 0);
    const P = new THREE.Vector3();
    const Sc = new THREE.Vector3();
    const by = S.layers.map(() => []);
    S.segs.forEach((s, i) => { if (by[s[4]]) by[s[4]].push(i); });

    CEIL = 0;
    S.layers.forEach(L => {
      if (L.vis && L.kind !== 'anot' && L.kind !== 'outro') {
        CEIL = Math.max(CEIL, L.base + (L.kind === 'tubo' ? L.w : L.h));
      }
    });
    CEIL = Math.max(CEIL + 0.35, 1);

    const edges = [];
    const img = S.mode === 'img';

    const batch = (geo, m, list, o = {}) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, m, list.length);
      list.forEach((Mtx, idx) => im.setMatrixAt(idx, Mtx));
      im.castShadow = o.sh !== false;
      im.receiveShadow = true;
      if (list.ids) {
        im.userData.ids = list.ids;
        pick.push(im);
      }
      group.add(im);
    };

    let cur = -1;
    const put = (list, x, y, z, a, sx, sy, sz, edge) => {
      q.setFromAxisAngle(Y, a);
      P.set(x, y, z);
      Sc.set(sx, sy, sz);
      const Mtx = new THREE.Matrix4().compose(P, q, Sc);
      list.push(Mtx);
      if (list.ids) list.ids.push(cur);
      if (edge) {
        for (let j = 0; j < BOXEDGE.length; j += 3) {
          v3.set(BOXEDGE[j], BOXEDGE[j + 1], BOXEDGE[j + 2]).applyMatrix4(Mtx);
          edges.push(v3.x, v3.y, v3.z);
        }
      }
    };

    const L0 = () => { const a = []; a.ids = []; return a; };

    // Listas separadas para trechos coloridos por status de spool
    const statusBuckets = {};
    const statusBucket = (geoType, statusHex) => {
      const key = `${geoType}|${statusHex}`;
      if (!statusBuckets[key]) {
        const list = L0();
        list.geoType = geoType;
        list.hex = statusHex;
        statusBuckets[key] = list;
      }
      return statusBuckets[key];
    };

    S.layers.forEach((L, li) => {
      if (!L.vis || !by[li].length) return;
      const body = L0(), lo = L0(), side = L0(), cap = [], fl = [], rods = [], jt = [];
      const jset = new Set();
      const pipeEnds = [];
      const detail = by[li].length < 20000 && !img;
      const ed = !img && by[li].length < 40000;

      for (const i of by[li]) {
        cur = i;
        const s = S.segs[i];
        if (L.kind === 'outro' && !img) continue;
        const x1 = wx(s[0]), z1 = wz(s[1]), x2 = wx(s[2]), z2 = wz(s[3]);
        const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
        if (len < 1e-6) continue;
        const a = Math.atan2(-dz, dx), ux = dx / len, uz = dz / len, nx = -uz, nz = ux;
        const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;

        if (img) {
          const stMetaImg = colorByStatus ? getStatusColorForSeg(i) : null;
          if (onlyLinked && L.kind === 'tubo' && !stMetaImg) continue;
          const dImg = Math.max(0.14, Math.min(0.30, (s[5] ? s[5] * k * 1.4 : L.w)));
          const yImg = L.base + dImg / 2;
          const drawLenImg = Math.max(len, dImg) + dImg * 0.25;
          if (stMetaImg) {
            put(statusBucket('cyl', stMetaImg.hex), cx, yImg, cz, a, drawLenImg, dImg * 1.12, dImg * 1.12);
          } else {
            put(body, cx, yImg, cz, a, drawLenImg, dImg, dImg);
          }
          // Curvas / juntas esféricas nas pontas dos tubos 3D
          for (const [px, pz] of [[x1, z1], [x2, z2]]) {
            const key = Math.round(px * 25) + ',' + Math.round(pz * 25);
            if (!jset.has(key)) {
              jset.add(key);
              put(jt, px, yImg, pz, 0, dImg * 1.12, dImg * 1.12, dImg * 1.12);
            }
          }
          // Flanges / acoplamentos e colunas metálicas até o piso (dá volume e leitura 3D real!)
          if (len >= 1.2) {
            const stepSup = 4.2;
            const nSup = Math.min(40, Math.max(1, Math.floor(len / stepSup)));
            for (let j = 0; j <= nSup; j++) {
              const t = nSup ? j / nSup : 0.5;
              const sx = x1 + dx * t, sz = z1 + dz * t;
              put(fl, sx, yImg, sz, a, 0.05, dImg * 1.32, dImg * 1.32);
              const colH = Math.max(0.2, yImg - dImg * 0.5);
              put(rods, sx, colH / 2, sz, 0, 0.045, colH, 0.045);
            }
          }
          pipeEnds.push({ x: x1, z: z1, ux: -ux, uz: -uz, y: yImg, d: dImg, big: true, stHex: stMetaImg ? stMetaImg.hex : null, segIdx: i });
          pipeEnds.push({ x: x2, z: z2, ux: ux, uz: uz, y: yImg, d: dImg, big: true, stHex: stMetaImg ? stMetaImg.hex : null, segIdx: i });
          continue;
        }

        const stMeta = colorByStatus ? getStatusColorForSeg(i) : null;
        if (onlyLinked && L.kind === 'tubo' && !stMeta) continue;

        const w = s[5] ? s[5] * k : L.w, h = L.h, b = L.base;
        const along = (step, fn) => {
          if (!detail) return;
          const n = Math.min(200, Math.floor(len / step));
          for (let j = 0; j <= n; j++) {
            const t = n ? j / n : 0.5;
            fn(x1 + dx * t, z1 + dz * t);
          }
        };
        const hang = (x, z, topY, off) => {
          if (CEIL - topY < 0.05) return;
          for (const o of off) put(rods, x + nx * o, (topY + CEIL) / 2, z + nz * o, 0, 0.012, CEIL - topY, 0.012);
        };

        if (L.kind === 'tubo') {
          const d = w, big = d >= 0.08;
          if (len < 0.008) continue;
          const drawLen = len + Math.min(d * 0.22, 0.03);
          if (stMeta) {
            const targetList = statusBucket(big ? 'cyl' : 'cylLo', stMeta.hex);
            put(targetList, cx, b + d / 2, cz, a, drawLen, d * 1.06, d * 1.06);
          } else {
            put(big ? body : lo, cx, b + d / 2, cz, a, drawLen, d, d);
          }
          // Juntas esféricas nas conexões/curvas (fechamento suave sem degrau em joelhos e cotovelos)
          if (detail && big && len >= 0.04) {
            for (const [px, pz] of [[x1, z1], [x2, z2]]) {
              const key = Math.round(px * 50) + ',' + Math.round(pz * 50);
              if (!jset.has(key)) {
                jset.add(key);
                put(jt, px, b + d / 2, pz, 0, d * 1.01, d * 1.01, d * 1.01);
              }
            }
          }
          if (big && len >= 0.6) {
            along(3, (x, z) => {
              if (b >= 0.8 && b <= 2.2) {
                // Cobertura: pilares/cavaletes metálicos apoiados na laje (y = 0 até fundo do tubo)
                put(rods, x, b / 2, z, 0, 0.036, b, 0.036);
              } else {
                hang(x, z, b + d, [0]);
              }
              put(fl, x, b + d / 2, z, a, 0.03, d * 1.18, d * 1.18);
            });
          }
          pipeEnds.push({ x: x1, z: z1, ux: -ux, uz: -uz, y: b + d / 2, d, big, stHex: stMeta ? stMeta.hex : null, segIdx: i });
          pipeEnds.push({ x: x2, z: z2, ux: ux, uz: uz, y: b + d / 2, d, big, stHex: stMeta ? stMeta.hex : null, segIdx: i });
        } else if (L.kind === 'duto') {
          if (stMeta) {
            put(statusBucket('box', stMeta.hex), cx, b + h / 2, cz, a, len, h, w, ed);
          } else {
            put(body, cx, b + h / 2, cz, a, len, h, w, ed);
          }
          along(1.2, (x, z) => put(fl, x, b + h / 2, z, a, 0.035, h + 0.05, w + 0.05));
          along(1.5, (x, z) => hang(x, z, b + h, [w / 2 + 0.03, -w / 2 - 0.03]));
        } else if (L.kind === 'calha') {
          put(body, cx, b + 0.006, cz, a, len, 0.012, w);
          for (const o of [w / 2, -w / 2]) put(side, cx + nx * o, b + h / 2, cz + nz * o, a, len, h, 0.012);
          along(1.5, (x, z) => hang(x, z, b + h, [w / 2 + 0.02, -w / 2 - 0.02]));
        } else if (L.kind === 'equip') {
          put(body, cx, b + h / 2, cz, a, len, h, w, ed);
          put(cap, cx, b + h - 0.025, cz, a, len + 0.004, 0.05, w + 0.004);
        } else {
          put(body, cx, b + h / 2, cz, a, L.kind === 'parede' ? len + w : len, h, w, ed);
        }
      }

      // Fecha automaticamente vãos colineares curtos (<= 0.65m) entre pontas abertas de tubos (válvulas/uniões/niples)
      if (L.kind === 'tubo' && pipeEnds.length > 1) {
        const cellSz = 0.70;
        const grid = new Map();
        pipeEnds.forEach((p, idx) => {
          const gx = Math.floor(p.x / cellSz), gz = Math.floor(p.z / cellSz);
          const key = gx + ',' + gz;
          let arr = grid.get(key);
          if (!arr) grid.set(key, arr = []);
          arr.push(idx);
        });
        const usedEnd = new Uint8Array(pipeEnds.length);
        for (let aIdx = 0; aIdx < pipeEnds.length; aIdx++) {
          if (usedEnd[aIdx]) continue;
          const A = pipeEnds[aIdx];
          const gx = Math.floor(A.x / cellSz), gz = Math.floor(A.z / cellSz);
          let bestIdx = -1, bestDist = 0.65;
          for (let ox = -1; ox <= 1; ox++) {
            for (let oz = -1; oz <= 1; oz++) {
              const candList = grid.get((gx + ox) + ',' + (gz + oz));
              if (!candList) continue;
              for (const bIdx of candList) {
                if (bIdx <= aIdx || usedEnd[bIdx]) continue;
                const B2 = pipeEnds[bIdx];
                if (A.segIdx === B2.segIdx) continue;
                if (Math.abs(A.y - B2.y) > 0.14) continue;
                const vx = B2.x - A.x, vz = B2.z - A.z;
                const dist = Math.hypot(vx, vz);
                if (dist < 0.015 || dist >= bestDist) continue;
                const dirX = vx / dist, dirZ = vz / dist;
                const dotA = A.ux * dirX + A.uz * dirZ;
                const dotB = B2.ux * (-dirX) + B2.uz * (-dirZ);
                if (dotA > 0.90 && dotB > 0.90) {
                  bestDist = dist;
                  bestIdx = bIdx;
                }
              }
            }
          }
          if (bestIdx >= 0) {
            usedEnd[aIdx] = 1;
            usedEnd[bestIdx] = 1;
            const B2 = pipeEnds[bestIdx];
            const dBridge = Math.min(A.d, B2.d);
            const ang = Math.atan2(-(B2.z - A.z), B2.x - A.x);
            cur = A.segIdx;
            if (A.stHex != null) {
              put(statusBucket(A.big ? 'cyl' : 'cylLo', A.stHex), (A.x + B2.x) / 2, (A.y + B2.y) / 2, (A.z + B2.z) / 2, ang, bestDist + 0.025, dBridge * 1.04, dBridge * 1.04);
            } else {
              put(A.big ? body : lo, (A.x + B2.x) / 2, (A.y + B2.y) / 2, (A.z + B2.z) / 2, ang, bestDist + 0.025, dBridge, dBridge);
            }
          }
        }
      }

      const kd = ['parede', 'pilar', 'viga', 'duto', 'calha', 'tubo', 'equip'].includes(L.kind) ? L.kind : 'outro';
      // Mantém cores hidráulicas vivas (AAG azul / RAG magenta / verde) e destaca spools marcados com a cor do status
      const bodyMat = getMat(kd, L.color);

      batch(L.kind === 'tubo' ? cylGeo : boxGeo, bodyMat, body);
      batch(boxGeo, getMat(kd, L.color), side);
      batch(cylLoGeo, bodyMat, lo, { sh: false });
      batch(boxGeo, getMat('cap', 0), cap);
      batch(L.kind === 'tubo' ? cylGeo : boxGeo, getMat(L.kind === 'tubo' ? 'tubo' : 'flange', L.color), fl, { sh: false });
      batch(ballGeo, bodyMat, jt, { sh: false });
      batch(rodGeo, getMat('rod', 0), rods, { sh: false });
    });

    // Renderiza os trechos vinculados com a cor exata do status do Spool
    Object.values(statusBuckets).forEach(list => {
      const geo = list.geoType === 'cyl' ? cylGeo : list.geoType === 'cylLo' ? cylLoGeo : boxGeo;
      const m = getMat('tubo', list.hex, 'status', { roughness: 0.3, metalness: 0.15, emissive: list.hex, emissiveIntensity: 0.14 });
      batch(geo, m, list, { sh: list.geoType !== 'cylLo' });
    });

    if (S.items && S.items.length && S.showItems !== false && !img) {
      buildItems(batch, CEIL);
    }

    if (showMachineClosures && !img) {
      buildMachineClosures(batch);
    } else {
      machineClosurePoints = [];
    }

    if (edges.length && !xray) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(edges, 3));
      disposables.push(g);
      group.add(new THREE.LineSegments(g, EDGEMAT));
    }

    // Laje e planta no piso
    const d = B.d * k;
    if (floor) scene.remove(floor);
    floor = new THREE.Group();
    const pw = (img ? S.img.W : B.w) * k;
    const ph = (img ? S.img.H : B.hh) * k;
    const sl = new THREE.Mesh(
      new THREE.BoxGeometry(pw + 2, 0.25, ph + 2),
      new THREE.MeshStandardMaterial({ color: 0xc9ccce, roughness: 0.95, envMapIntensity: 0.4 })
    );
    sl.position.y = -0.126;
    sl.receiveShadow = true;
    floor.add(sl);
    disposables.push(sl.geometry);

    if (img && S.tex) {
      const pl = new THREE.Mesh(
        new THREE.PlaneGeometry(pw, ph),
        new THREE.MeshStandardMaterial({ map: S.tex, roughness: 1, envMapIntensity: 0.6 })
      );
      pl.rotation.x = -Math.PI / 2;
      pl.position.y = 0.002;
      pl.receiveShadow = true;
      floor.add(pl);
    } else {
      const pos = [];
      for (const s of S.segs) {
        const L = S.layers[s[4]];
        if (!L || !L.vis) continue;
        pos.push(wx(s[0]), 0.004, wz(s[1]), wx(s[2]), 0.004, wz(s[3]));
      }
      if (pos.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        disposables.push(g);
        floor.add(new THREE.LineSegments(g, PLANMAT));
      }
    }
    scene.add(floor);

    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -d * 0.75;
    sc.right = sc.top = d * 0.75;
    sc.near = 0.1;
    sc.far = d * 4;
    sc.updateProjectionMatrix();
    sun.position.set(d * 0.45, d * 1.2, d * 0.35);
    sun.target.position.set(0, 0, 0);

    applyCut();
    computeClashes();
    renderDiscs();
    buildSnapIndex();
    rebuildTagLabels();
  }

  function clearTagLabels() {
    for (const n of tagLabelNodes) {
      if (n.el && n.el.remove) n.el.remove();
    }
    tagLabelNodes = [];
    if (tagMeshGroup) {
      if (scene) scene.remove(tagMeshGroup);
      tagMeshGroup.traverse(obj => {
        if (obj.material) obj.material.dispose();
      });
      tagMeshGroup = null;
    }
  }

  function getPipeTagTexture(tagText, borderCss) {
    const key = tagText + '|' + borderCss;
    if (tagTexCache.has(key)) return tagTexCache.get(key);
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 96;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);

    // Placa limpa colada no tubo com borda colorida pelo status
    const r = 18;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.strokeStyle = borderCss || '#10b981';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(r + 4, 4);
    ctx.lineTo(c.width - r - 4, 4);
    ctx.quadraticCurveTo(c.width - 4, 4, c.width - 4, r + 4);
    ctx.lineTo(c.width - 4, c.height - r - 4);
    ctx.quadraticCurveTo(c.width - 4, c.height - 4, c.width - r - 4, c.height - 4);
    ctx.lineTo(r + 4, c.height - 4);
    ctx.quadraticCurveTo(4, c.height - 4, 4, c.height - r - 4);
    ctx.lineTo(4, r + 4);
    ctx.quadraticCurveTo(4, 4, r + 4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Indicador de cor do status + número da TAG
    ctx.fillStyle = borderCss || '#10b981';
    ctx.beginPath();
    ctx.arc(34, c.height / 2, 12, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 48px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = String(tagText).slice(0, 8);
    ctx.fillText(label, c.width / 2 + 14, c.height / 2 + 2);

    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    if (R) tex.anisotropy = Math.min(4, R.capabilities.getMaxAnisotropy());
    tagTexCache.set(key, tex);
    return tex;
  }

  function rebuildTagLabels() {
    clearTagLabels();
    if (!scene || !showTagLabels) return;
    const links = getActiveLinksForPlant(activePlantId);
    if (!links.length) return;

    if (!tagPlaneGeo) tagPlaneGeo = new THREE.PlaneGeometry(1, 1);
    tagMeshGroup = new THREE.Group();
    const placedPos = [];

    for (const entry of links) {
      let bestSeg = null;
      for (const i of entry.segIds || []) {
        if (!S.segs[i]) continue;
        const b = segBox(i);
        if (!bestSeg || b.len > bestSeg.len) bestSeg = b;
      }

      let px = 0, py = 0, pz = 0, ang = 0, pipeW = 0.22;
      if (bestSeg) {
        px = entry.anchorPos ? entry.anchorPos.x : bestSeg.x;
        pz = entry.anchorPos ? entry.anchorPos.z : bestSeg.z;
        py = bestSeg.y + bestSeg.h * 0.5 + 0.018;
        ang = bestSeg.a;
        pipeW = Math.max(0.14, bestSeg.w);
      } else if (entry.itemIds && entry.itemIds.length) {
        const G = itemGeo(entry.itemIds[0]);
        if (!G) continue;
        px = G.x; py = G.y + G.d * 0.6 + 0.02; pz = G.z; ang = G.a; pipeW = Math.max(0.14, G.d);
      } else {
        continue;
      }

      // Evita sobreposição física de duas placas no mesmo ponto do tubo
      const tooClose = placedPos.some(p => Math.hypot(p.x - px, p.z - pz) < 0.45 && Math.abs(p.y - py) < 0.25);
      if (tooClose) continue;
      placedPos.push({ x: px, y: py, z: pz });

      // Normaliza ângulo para o texto nunca ficar invertido
      while (ang > Math.PI / 2) ang -= Math.PI;
      while (ang < -Math.PI / 2) ang += Math.PI;

      const item = resolveTargetForLink(entry);
      const st = item ? (STATUS_META[item.status] || STATUS_META['not-started']) : STATUS_META['not-started'];
      const tagText = item?.number || entry.tag || entry.tagKey || entry.targetId;

      const tex = getPipeTagTexture(tagText, st.css);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        clippingPlanes: clip
      });
      const mesh = new THREE.Mesh(tagPlaneGeo, mat);
      const hTag = Math.max(0.20, Math.min(0.42, pipeW * 1.25));
      const wTag = hTag * (256 / 96);
      mesh.scale.set(wTag, hTag, 1);
      mesh.position.set(px, py, pz);
      mesh.rotation.order = 'YXZ';
      mesh.rotation.y = ang;
      mesh.rotation.x = -Math.PI / 2;
      mesh.renderOrder = 6;
      tagMeshGroup.add(mesh);
    }

    scene.add(tagMeshGroup);
  }

  function placeTagLabels() {
    // TAGs agora são placas 3D estampadas diretamente sobre os tubos (sem flutuar na tela)
  }

  function buildItems(batch, ceil) {
    const lists = {};
    const qa = new THREE.Quaternion(), qz = new THREE.Quaternion();
    const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
    const P = new THREE.Vector3(), Sc = new THREE.Vector3();
    const L = (g, m) => {
      const key = g + '|' + m;
      if (!lists[key]) { lists[key] = []; lists[key].ids = []; lists[key].g = g; lists[key].m = m; }
      return lists[key];
    };
    const GE = { cylX, cylY, cylZ, hexX, sph: sphGeo, box: boxGeo };
    let G, cur, curStatusMat = null;

    const part = (g, m, lx, ly, lz, sx, sy, sz, zr = 0) => {
      const c = Math.cos(G.a), s = Math.sin(G.a);
      P.set(G.x + lx * c + lz * s, G.y + ly, G.z - lx * s + lz * c);
      qa.setFromAxisAngle(Y, G.a);
      if (zr) { qz.setFromAxisAngle(Z, zr); qa.multiply(qz); }
      Sc.set(sx, sy, sz);
      const matKey = curStatusMat ? curStatusMat : m;
      const l = L(g, matKey);
      l.push(new THREE.Matrix4().compose(P, qa, Sc));
      l.ids.push(-(cur + 1));
    };

    S.items.forEach((it, j) => {
      G = itemGeo(j);
      if (!G || !G.L.vis) return;
      const stMeta = colorByStatus ? getStatusColorForItem(j) : null;
      if (onlyLinked && !stMeta) return;
      curStatusMat = stMeta ? 'stat' + stMeta.hex : null;
      cur = j;
      const d = Math.max(G.d, 0.065), c = it[0];
      if (c === 'flange') part('cylX', 'steel', 0, 0, 0, Math.max(0.02, 0.12 * d), 1.9 * d, 1.9 * d);
      else if (c === 'acopl') { part('cylX', 'orange', 0, 0, 0, 0.34 * d, 1.32 * d, 1.32 * d); part('box', 'orange', 0, 0, 0.72 * d, 0.18 * d, 0.18 * d, 0.22 * d); part('box', 'orange', 0, 0, -0.72 * d, 0.18 * d, 0.18 * d, 0.22 * d); }
      else if (c === 'uniao') part('hexX', 'galv', 0, 0, 0, 0.55 * d, 1.55 * d, 1.55 * d);
      else if (c === 'curva' || c === 'tee') part('sph', 'pipe' + G.L.color, 0, 0, 0, 1.22 * d, 1.22 * d, 1.22 * d);
      else if (c === 'luva') part('cylY', 'steel', 0, d * 0.5 + 0.25 * d, 0, 0.45 * d, 0.5 * d, 0.45 * d);
      else if (c === 'cambota') { part('sph', 'rubber', 0, 0, 0, 1.15 * d, 1.6 * d, 1.6 * d); for (const s of [-0.62, 0.62]) part('cylX', 'steel', s * d, 0, 0, 0.1 * d, 1.9 * d, 1.9 * d); }
      else if (c === 'valv_borb') { part('cylX', 'iron', 0, 0, 0, 0.38 * d, 1.65 * d, 1.65 * d); part('cylY', 'iron', 0, 0.82 * d + 0.28 * d, 0, 0.24 * d, 0.56 * d, 0.24 * d); part('box', 'iron', 0, 1.4 * d, 0, 0.36 * d, 0.12 * d, 0.36 * d); part('box', 'red', 0.75 * d, 1.5 * d, 0, 1.9 * d, Math.max(0.014, 0.07 * d), Math.max(0.022, 0.12 * d)); }
      else if (c === 'valv_esf') { part('sph', 'brass', 0, 0, 0, 1.45 * d, 1.45 * d, 1.45 * d); for (const s of [-0.75, 0.75]) part('hexX', 'brass', s * d, 0, 0, 0.42 * d, 1.2 * d, 1.2 * d); part('cylY', 'chrome', 0, 0.7 * d + 0.45 * d, 0, Math.max(0.016, 0.13 * d), 0.9 * d, Math.max(0.016, 0.13 * d)); part('box', 'red', 0.9 * d, 1.62 * d, 0, 2.2 * d, Math.max(0.014, 0.08 * d), Math.max(0.022, 0.16 * d)); }
      else if (c === 'filtro') { part('cylX', 'iron', 0, 0, 0, 2.1 * d, 1.35 * d, 1.35 * d); part('cylX', 'iron', 0.38 * d, -0.6 * d, 0, 1.5 * d, 1.05 * d, 1.05 * d, -Math.PI / 4); part('cylX', 'steel', 0.95 * d, -1.12 * d, 0, 0.18 * d, 1.3 * d, 1.3 * d, -Math.PI / 4); for (const s of [-1.1, 1.1]) part('cylX', 'steel', s * d, 0, 0, 0.14 * d, 1.95 * d, 1.95 * d); }
      else if (c === 'mano') { const h = d / 2; part('cylY', 'chrome', 0, h + 0.06, 0, 0.018, 0.12, 0.018); part('cylZ', 'chrome', 0, h + 0.17, 0, 0.108, 0.108, 0.035); part('cylZ', 'white', 0, h + 0.17, 0, 0.094, 0.094, 0.038); }
      else if (c === 'termo') { const h = d / 2; part('cylY', 'chrome', 0, h + 0.05, 0, 0.02, 0.1, 0.02); part('box', 'galv', 0, h + 0.19, 0, 0.035, 0.18, 0.035); part('box', 'glass', 0, h + 0.19, 0.018, 0.012, 0.13, 0.004); }
      else if (c === 'suporte') {
        const half = Math.max(0.2, Math.min(0.6, (it[5] || 600) * S.unit / 2)), yb = -d / 2 - 0.025;
        part('box', 'galv', 0, yb, 0, 0.042, 0.042, half * 2);
        const topY = G.y + yb, hh = ceil - topY;
        if (hh > 0.05) for (const s of [-1, 1]) part('cylY', 'galv', 0, yb + hh / 2, s * (half - 0.03), 0.012, hh, 0.012);
      }
    });

    for (const l of Object.values(lists)) {
      let m;
      if (l.m.startsWith('stat')) {
        const hex = parseInt(l.m.slice(4), 10);
        m = getMat('tubo', hex, 'itemstat', { roughness: 0.3, metalness: 0.15, emissive: hex, emissiveIntensity: 0.16 });
      } else if (l.m.startsWith('pipe')) {
        m = getMat('tubo', parseInt(l.m.slice(4), 10));
      } else {
        m = imat(...PART[l.m]);
      }
      batch(GE[l.g], m, l, { sh: false });
    }
  }

  /* ================= Fechamento Típico 3D das Máquinas (Fan Wall / CRAH) ================= */
  function buildMachineClosures(batch) {
    machineClosurePoints = [];
    const k = S.unit;
    if (!S.segs || !S.segs.length) return;

    // 1) Coleta caixas de equipamentos (M-EQPM / kind === 'equip')
    const equips = [];
    S.segs.forEach((s, idx) => {
      const L = S.layers[s[4]];
      if (!L || !L.vis || L.kind !== 'equip') return;
      const x1 = wx(s[0]), z1 = wz(s[1]), x2 = wx(s[2]), z2 = wz(s[3]);
      const dx = x2 - x1, dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.3) return;
      const w = Math.max(0.35, s[5] ? s[5] * k : L.w);
      const topY = L.base + L.h;
      const a = -Math.atan2(dz, dx);
      equips.push({
        idx,
        cx: (x1 + x2) / 2,
        cz: (z1 + z2) / 2,
        halfL: len / 2,
        halfW: w / 2,
        cosA: Math.cos(a),
        sinA: Math.sin(a),
        topY,
        baseY: L.base
      });
    });
    if (!equips.length) return;

    // 2) Coleta terminais aéreos de tubulação hidráulica (segmentos e curvas/válvulas)
    const dropSources = [];
    S.segs.forEach((s, segIdx) => {
      const L = S.layers[s[4]];
      if (!L || !L.vis || L.kind !== 'tubo') return;
      if (!(/^P-/i.test(L.name) || L.disc === 'P')) return;
      const d = s[5] ? s[5] * k : L.w;
      if (d < 0.025 || d > 0.40) return;
      const y = L.base + d / 2;
      if (y < 2.02) return;
      const x1 = wx(s[0]), z1 = wz(s[1]), x2 = wx(s[2]), z2 = wz(s[3]);
      const len = Math.hypot(x2 - x1, z2 - z1);
      if (len < 0.06) return;
      const stMeta = colorByStatus ? getStatusColorForSeg(segIdx) : null;
      dropSources.push({ x: x1, y, z: z1, d, refId: segIdx, stHex: stMeta ? stMeta.hex : null, prio: 1 });
      dropSources.push({ x: x2, y, z: z2, d, refId: segIdx, stHex: stMeta ? stMeta.hex : null, prio: 1 });
    });

    if (S.items && S.items.length) {
      S.items.forEach((it, j) => {
        const cat = it[0];
        if (!['curva', 'valv_borb', 'valv_esf', 'flange', 'acopl', 'filtro', 'tee'].includes(cat)) return;
        const G = itemGeo(j);
        if (!G || !G.L || !G.L.vis || G.y < 2.02) return;
        if (!(/^P-/i.test(G.L.name) || G.L.disc === 'P')) return;
        const stMeta = colorByStatus ? getStatusColorForItem(j) : null;
        dropSources.push({
          x: G.x, y: G.y, z: G.z,
          d: Math.max(0.06, Math.min(0.16, G.d)),
          refId: -(j + 1),
          stHex: stMeta ? stMeta.hex : null,
          prio: (cat === 'curva' || cat === 'valv_borb') ? 3 : 2
        });
      });
    }
    if (!dropSources.length) return;

    const lists = {};
    const L = (g, m) => {
      const key = g + '|' + m;
      if (!lists[key]) { lists[key] = []; lists[key].ids = []; lists[key].g = g; lists[key].m = m; }
      return lists[key];
    };
    const GE = { cylX, cylY, cylZ, sph: sphGeo, box: boxGeo };
    const qId = new THREE.Quaternion();
    const Y = new THREE.Vector3(0, 1, 0);
    const qa = new THREE.Quaternion();
    const P = new THREE.Vector3(), Sc = new THREE.Vector3();

    const addPart = (g, m, x, y, z, sx, sy, sz, rotY, refId) => {
      P.set(x, y, z);
      if (rotY) qa.setFromAxisAngle(Y, rotY);
      else qa.copy(qId);
      Sc.set(sx, sy, sz);
      const l = L(g, m);
      l.push(new THREE.Matrix4().compose(P, qa, Sc));
      l.ids.push(refId);
    };

    // 3) Para TODAS as máquinas, gera o fechamento típico completo (AAG Alimentação + RAG Retorno)
    for (const eq of equips) {
      const cands = [];
      for (const src of dropSources) {
        if (src.y <= eq.topY + 0.05 || src.y > eq.topY + 2.6) continue;
        const rx = src.x - eq.cx;
        const rz = src.z - eq.cz;
        const lu = rx * eq.cosA - rz * eq.sinA;
        const lv = rx * eq.sinA + rz * eq.cosA;
        if (Math.abs(lu) <= eq.halfL + 0.90 && Math.abs(lv) <= eq.halfW + 1.65) {
          const distCenter = Math.hypot(lu / Math.max(eq.halfL, 0.4), lv / Math.max(eq.halfW, 0.4));
          cands.push({ src, lu, lv, distCenter });
        }
      }
      if (!cands.length) continue;

      cands.sort((a, b) => (b.src.prio - a.src.prio) || (a.distCenter - b.distCenter));
      const chosen = [];
      for (const c of cands) {
        if (chosen.length >= 2) break;
        const tooClose = chosen.some(o => Math.hypot(o.src.x - c.src.x, o.src.z - c.src.z) < 0.18);
        if (!tooClose) chosen.push(c);
      }
      // Garante sempre o par completo AAG + RAG em cada máquina
      if (chosen.length === 1) {
        const c0 = chosen[0];
        const shiftU = c0.lu >= 0 ? -0.26 : 0.26;
        const sx = c0.src.x + shiftU * eq.cosA;
        const sz = c0.src.z - shiftU * eq.sinA;
        chosen.push({
          src: { ...c0.src, x: sx, z: sz },
          lu: c0.lu + shiftU,
          lv: c0.lv,
          distCenter: c0.distCenter
        });
      }

      machineClosurePoints.push(new THREE.Vector3(eq.cx, eq.topY + 0.35, eq.cz));

      chosen.forEach((c, idx) => {
        const src = c.src;
        const isAag = idx % 2 === 0;
        const d = Math.max(0.065, Math.min(0.12, src.d));
        const matKey = src.stHex != null ? ('stat' + src.stHex) : (isAag ? 'aag' : 'rag');

        // Ponto de entrada no topo da máquina (espaçado limpo para AAG e RAG não colidirem)
        const desiredLu = Math.max(-eq.halfL + 0.18, Math.min(eq.halfL - 0.18, c.lu));
        const desiredLv = Math.max(-eq.halfW + 0.16, Math.min(eq.halfW - 0.16, c.lv));
        const tx = eq.cx + desiredLu * eq.cosA + desiredLv * eq.sinA;
        const tz = eq.cz - desiredLu * eq.sinA + desiredLv * eq.cosA;
        const horizDist = Math.hypot(tx - src.x, tz - src.z);

        // Tê / Cotovelo 90° no ramal aéreo
        addPart('sph', matKey, src.x, src.y, src.z, d * 1.28, d * 1.28, d * 1.28, 0, src.refId);

        let dropX = src.x, dropZ = src.z;
        // Ramal horizontal de fechamento da parede/corredor até a vertical da máquina
        if (horizDist > 0.06) {
          const rotY = -Math.atan2(tz - src.z, tx - src.x);
          addPart('cylX', matKey, (src.x + tx) / 2, src.y, (src.z + tz) / 2, horizDist, d, d, rotY, src.refId);
          // Acoplamento ranhurado no trecho horizontal
          addPart('cylX', 'orange', (src.x + tx) / 2, src.y, (src.z + tz) / 2, 0.045, d * 1.32, d * 1.32, rotY, src.refId);
          addPart('sph', matKey, tx, src.y, tz, d * 1.28, d * 1.28, d * 1.28, 0, src.refId);
          dropX = tx;
          dropZ = tz;
        }

        // Prumada vertical descendo até a boca da máquina
        const dropTop = src.y;
        const dropBot = eq.topY - 0.02;
        const dropH = Math.max(0.14, dropTop - dropBot);
        addPart('cylY', matKey, dropX, (dropTop + dropBot) / 2, dropZ, d, dropH, d, 0, src.refId);

        // Acoplamento ranhurado superior + Flange na entrada da máquina
        addPart('cylY', 'orange', dropX, dropTop - Math.min(0.10, dropH * 0.2), dropZ, d * 1.35, 0.042, d * 1.35, 0, src.refId);
        addPart('cylY', 'steel', dropX, eq.topY + 0.025, dropZ, d * 1.9, 0.035, d * 1.9, 0, src.refId);

        // Conjunto típico de fechamento na prumada:
        // - Válvula de bloqueio com manopla vermelha
        // - Na AAG (azul): Filtro Y (corpo ferro + copo inclinado)
        // - Na RAG (magenta): Válvula de balanceamento (bronze) + Manômetro
        if (dropH > 0.28) {
          const vy = dropBot + dropH * 0.56;
          addPart('cylY', 'iron', dropX, vy, dropZ, d * 1.55, 0.075, d * 1.55, 0, src.refId);
          addPart('box', 'red', dropX + d * 1.0, vy, dropZ, d * 1.6, 0.022, 0.036, 0, src.refId);

          const vy2 = dropBot + dropH * 0.28;
          if (isAag) {
            // Filtro Y na alimentação (AAG)
            addPart('cylY', 'iron', dropX, vy2, dropZ, d * 1.38, 0.12, d * 1.38, 0, src.refId);
            addPart('box', 'steel', dropX - d * 0.65, vy2 - 0.04, dropZ, d * 0.9, 0.07, d * 0.9, 0, src.refId);
          } else {
            // Válvula de balanceamento + Manômetro no retorno (RAG)
            addPart('cylY', 'brass', dropX, vy2, dropZ, d * 1.42, 0.095, d * 1.42, 0, src.refId);
            addPart('cylZ', 'white', dropX + d * 0.85, vy2 + 0.05, dropZ, 0.085, 0.085, 0.03, 0, src.refId);
          }
        }
      });
    }

    // 4) Submete lotes instanciados para o WebGL
    const customMats = {
      aag: getMat('tubo', 0x0284c7, 'closure_aag', { roughness: 0.32, metalness: 0.25 }),
      rag: getMat('tubo', 0xdb2777, 'closure_rag', { roughness: 0.32, metalness: 0.25 })
    };
    for (const l of Object.values(lists)) {
      let m;
      if (l.m.startsWith('stat')) {
        const hex = parseInt(l.m.slice(4), 10);
        m = getMat('tubo', hex, 'itemstat', { roughness: 0.3, metalness: 0.15, emissive: hex, emissiveIntensity: 0.16 });
      } else if (customMats[l.m]) {
        m = customMats[l.m];
      } else {
        m = imat(...PART[l.m]);
      }
      batch(GE[l.g], m, l, { sh: false });
    }
  }

  function focusNextMachineClosure() {
    if (!machineClosurePoints.length || !cam || !ctl) {
      setMsg('Nenhum fechamento de máquina encontrado na planta atual.');
      return;
    }
    const pt = machineClosurePoints[closureFocusIdx % machineClosurePoints.length];
    closureFocusIdx = (closureFocusIdx + 1) % machineClosurePoints.length;
    ctl.target.copy(pt);
    cam.position.set(pt.x + 2.6, pt.y + 1.5, pt.z + 2.8);
    setMsg(`Fechamento da máquina ${closureFocusIdx === 0 ? machineClosurePoints.length : closureFocusIdx} de ${machineClosurePoints.length} (Azul = AAG · Magenta = RAG).`);
  }

  /* ================= Câmera & Caixa de Corte ================= */
  function fitCamera(v = 'iso') {
    if (!cam || !ctl) return;
    const d = B.d * S.unit;
    const t = new THREE.Vector3(0, CEIL * 0.35, 0);
    ctl.target.copy(t);
    const P = {
      iso: [d * 0.55, d * 0.5, d * 0.7],
      top: [0, d * 1.15, 0.001],
      front: [0, CEIL * 0.6, d * 1.1],
      side: [d * 1.1, CEIL * 0.6, 0]
    }[v] || [d * 0.55, d * 0.5, d * 0.7];
    cam.position.set(t.x + P[0], t.y + P[1], t.z + P[2]);
    cam.near = Math.max(0.02, d / 5000);
    cam.far = d * 20;
    cam.updateProjectionMatrix();
    rootEl.querySelectorAll('[data-p3d-v]').forEach(b => b.classList.toggle('on', b.dataset.p3dV === v));
  }

  function applyCut() {
    const cutPanel = $('p3dCut');
    if (!cutPanel || !clip.length) return;
    const on = !cutPanel.hidden;
    const v = id => +($(id)?.value || 0) / 1000;
    const hw = B.w * S.unit / 2, hh = B.hh * S.unit / 2;
    const topY = v('p3dCh') * CEIL;
    const x0 = -hw + v('p3dCx0') * 2 * hw, x1 = -hw + v('p3dCx1') * 2 * hw;
    const y0 = -hh + v('p3dCy0') * 2 * hh, y1 = -hh + v('p3dCy1') * 2 * hh;
    clip[0].constant = on ? topY : 1e9;
    clip[1].constant = on ? -x0 : 1e9;
    clip[2].constant = on ? x1 : 1e9;
    clip[3].normal.set(0, 0, 1); clip[3].constant = on ? y1 : 1e9;
    clip[4].normal.set(0, 0, -1); clip[4].constant = on ? -y0 : 1e9;
    if ($('p3dOch')) $('p3dOch').textContent = nf(topY, 2) + ' m';
    if ($('p3dOcx0')) $('p3dOcx0').textContent = nf(x0 + hw, 1) + ' m';
    if ($('p3dOcx1')) $('p3dOcx1').textContent = nf(x1 + hw, 1) + ' m';
    if ($('p3dOcy0')) $('p3dOcy0').textContent = nf(y0 + hh, 1) + ' m';
    if ($('p3dOcy1')) $('p3dOcy1').textContent = nf(y1 + hh, 1) + ' m';
  }

  function inCut(p) {
    return clip.every(c => c.distanceToPoint(p) >= -1e-3);
  }

  /* ================= Interferências ================= */
  function segInter(a, b) {
    const d1x = a[2] - a[0], d1y = a[3] - a[1], d2x = b[2] - b[0], d2y = b[3] - b[1];
    const den = d1x * d2y - d1y * d2x;
    if (Math.abs(den) < 1e-12) return null;
    const t = ((b[0] - a[0]) * d2y - (b[1] - a[1]) * d2x) / den;
    const u = ((b[0] - a[0]) * d1y - (b[1] - a[1]) * d1x) / den;
    return (t >= 0 && t <= 1 && u >= 0 && u <= 1) ? [a[0] + t * d1x, a[1] + t * d1y] : null;
  }

  const MEP = new Set(['tubo', 'duto', 'calha']);
  function computeClashes() {
    if (marks) { scene.remove(marks); marks = null; }
    CL = [];
    const copyBtn = $('p3dCopyClashes');
    const csum = $('p3dCsum');
    const clist = $('p3dClist');
    if (copyBtn) copyBtn.hidden = true;
    if (!csum || !clist) return;
    if (S.mode === 'img') {
      csum.innerHTML = '<p class="p3d-note">Em imagem ou PDF o sistema gera volumes visuais, mas não calcula interferências automáticas. Use JSON ou DXF.</p>';
      clist.innerHTML = '';
      return;
    }
    const act = S.layers.map(L => L.vis && L.kind !== 'anot' && L.kind !== 'outro');
    const cs = B.d / 80, H = new Map();
    S.segs.forEach((s, i) => {
      if (!act[s[4]]) return;
      const x0 = Math.floor(Math.min(s[0], s[2]) / cs), x1 = Math.floor(Math.max(s[0], s[2]) / cs);
      const y0 = Math.floor(Math.min(s[1], s[3]) / cs), y1 = Math.floor(Math.max(s[1], s[3]) / cs);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4000) return;
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const key = x + ',' + y;
        let a = H.get(key);
        if (!a) H.set(key, a = []);
        a.push(i);
      }
    });
    const seen = new Set();
    for (const arr of H.values()) {
      for (let p = 0; p < arr.length; p++) {
        for (let r = p + 1; r < arr.length; r++) {
          const i = arr[p], j = arr[r], a = S.segs[i], b = S.segs[j];
          if (a[4] === b[4]) continue;
          const A = S.layers[a[4]], C = S.layers[b[4]];
          if (!MEP.has(A.kind) && !MEP.has(C.kind)) continue;
          const ta = topOf(A, a), tc = topOf(C, b);
          if (!(A.base < tc && C.base < ta)) continue;
          const key = i < j ? i + '_' + j : j + '_' + i;
          if (seen.has(key)) continue;
          seen.add(key);
          const pt = segInter(a, b);
          if (!pt) continue;
          const z = (Math.max(A.base, C.base) + Math.min(ta, tc)) / 2;
          const lk = [A.name, C.name].sort().join(' × ');
          CL.push({ x: pt[0], y: pt[1], z, lk, i, j, pen: A.kind === 'parede' || C.kind === 'parede' });
          if (CL.length > 5000) break;
        }
        if (CL.length > 5000) break;
      }
      if (CL.length > 5000) break;
    }

    const g = {};
    for (const c of CL) { (g[c.lk] = g[c.lk] || { n: 0, pen: c.pen }).n++; }
    const hard = CL.filter(c => !c.pen).length;
    if (copyBtn) copyBtn.hidden = !CL.length;
    const tabBadge = $('p3dClashCount');
    if (tabBadge) tabBadge.textContent = hard;
    csum.innerHTML = CL.length
      ? `<div class="p3d-big">${hard}</div><p class="p3d-note">cruzamentos MEP na mesma faixa de altura (+ ${CL.length - hard} passagens em parede). Clique para ir até a ocorrência.</p>`
      : '<p class="p3d-note">Nenhum cruzamento de instalações na mesma faixa de altura.</p>';
    clist.innerHTML = Object.entries(g)
      .sort((a, b) => a[1].pen - b[1].pen || b[1].n - a[1].n)
      .slice(0, 80)
      .map(([k, v]) => `<button type="button" class="p3d-cl" data-k="${escHtml(k)}"><span>${escHtml(k)}${v.pen ? ' <span class="p3d-tag">(passagem)</span>' : ''}</span><b>${v.n}</b></button>`)
      .join('');

    if (CL.length) {
      const mm = new THREE.InstancedMesh(markGeo, new THREE.MeshBasicMaterial({ color: 0xff5a00, transparent: true, opacity: 0.85 }), CL.length);
      const mtx = new THREE.Matrix4();
      CL.forEach((c, idx) => {
        mtx.makeScale(0.1, 0.1, 0.1);
        mtx.setPosition(wx(c.x), c.z, wz(c.y));
        mm.setMatrixAt(idx, mtx);
      });
      marks = mm;
      scene.add(mm);
    }
  }

  /* ================= Destaque & Foco na Câmera ================= */
  function highlightEntities(segIds = [], itemIds = [], focusPoint = null) {
    if (!hl) return;
    hl.clear();
    pulse = null;
    for (const i of segIds || []) {
      if (!S.segs[i]) continue;
      const b = segBox(i);
      const isTubo = S.layers[S.segs[i][4]]?.kind === 'tubo';
      const m = new THREE.Mesh(isTubo ? cylGeo : boxGeo, HLMAT);
      m.position.set(b.x, b.y, b.z);
      m.rotation.y = b.a;
      m.scale.set(Math.max(b.len, 0.05) + 0.03, b.h + 0.03, b.w + 0.03);
      m.renderOrder = 9;
      hl.add(m);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo), HLE);
      e.position.copy(m.position);
      e.rotation.copy(m.rotation);
      e.scale.copy(m.scale);
      e.renderOrder = 10;
      hl.add(e);
    }
    for (const j of itemIds || []) {
      const G = itemGeo(j);
      if (!G) continue;
      const sz = G.d * 2.4;
      const m = new THREE.Mesh(boxGeo, HLMAT);
      m.position.set(G.x, G.y + G.d * 0.3, G.z);
      m.rotation.y = G.a;
      m.scale.set(sz, sz, sz);
      m.renderOrder = 9;
      hl.add(m);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo), HLE);
      e.position.copy(m.position);
      e.rotation.copy(m.rotation);
      e.scale.copy(m.scale);
      e.renderOrder = 10;
      hl.add(e);
    }
    if (focusPoint) {
      const s = new THREE.Mesh(markGeo, new THREE.MeshBasicMaterial({ color: 0xff3d00, depthTest: false }));
      s.scale.setScalar(0.14);
      s.renderOrder = 11;
      const g = new THREE.Group();
      g.position.copy(focusPoint);
      g.add(s);
      hl.add(g);
      pulse = g;
    }
  }

  function flyToLink(linkEntry) {
    if (!linkEntry || !cam || !ctl) return;
    const pts = [];
    for (const i of linkEntry.segIds || []) {
      if (!S.segs[i]) continue;
      const b = segBox(i);
      pts.push(new THREE.Vector3(b.x, b.y, b.z));
    }
    for (const j of linkEntry.itemIds || []) {
      const G = itemGeo(j);
      if (G) pts.push(new THREE.Vector3(G.x, G.y, G.z));
    }
    if (!pts.length && linkEntry.anchorPos) pts.push(linkEntry.anchorPos.clone());
    if (!pts.length) return;
    const center = new THREE.Vector3();
    pts.forEach(p => center.add(p));
    center.divideScalar(pts.length);
    let maxDist = 2.5;
    pts.forEach(p => { maxDist = Math.max(maxDist, p.distanceTo(center) * 2.2); });
    const dist = Math.min(Math.max(maxDist, 3.2), 18);
    ctl.target.copy(center);
    cam.position.set(center.x + dist * 0.7, center.y + dist * 0.55, center.z + dist * 0.7);
    highlightEntities(linkEntry.segIds, linkEntry.itemIds, center);
  }

  /* ================= Ações de Status Direto no 3D ================= */
  function applyStatusToTarget(targetType, targetId, newStatus) {
    if (targetType === 'support') {
      if (typeof spoolSetAssetStatus === 'function') {
        spoolSetAssetStatus('support', targetId, newStatus);
      }
      return;
    }
    if (newStatus === 'rejected') {
      if (typeof spoolPromptRejectItem === 'function') spoolPromptRejectItem(targetId);
      return;
    }
    if (newStatus === 'returned') {
      if (typeof spoolPromptReturnItem === 'function') spoolPromptReturnItem(targetId);
      return;
    }
    if (typeof spoolSetItemStatus === 'function') {
      spoolSetItemStatus(targetId, newStatus);
    }
  }

  function toggleEntityInActiveTarget(kind, index) {
    if (!activeTarget) return;
    const targetKey = activeTarget.tag || activeTarget.targetId;
    const existing = getLinkForTarget(activePlantId, activeTarget.targetType, targetKey);
    const segIds = existing ? [...(existing.segIds || [])] : [];
    const itemIds = existing ? [...(existing.itemIds || [])] : [];

    // Remove de outro alvo caso este segmento já estivesse vinculado em outro spool
    const prevOwner = kind === 'seg' ? segLinkIndex.get(index) : itemLinkIndex.get(index);
    const activeTagNorm = getTagKeyFromTargetRef(activeTarget.targetType, targetKey);
    const prevTagNorm = prevOwner ? normalizeTag(prevOwner.tagKey || prevOwner.tag || prevOwner.targetId) : '';
    if (prevOwner && (prevTagNorm !== activeTagNorm || prevOwner.targetType !== activeTarget.targetType)) {
      const pSegs = (prevOwner.segIds || []).filter(id => !(kind === 'seg' && id === index));
      const pItems = (prevOwner.itemIds || []).filter(id => !(kind === 'item' && id === index));
      setTargetLink(activePlantId, prevOwner.targetType, prevOwner.tag || prevOwner.targetId, pSegs, pItems, prevOwner.tag || '');
    }

    let added = false;
    if (kind === 'seg') {
      const pos = segIds.indexOf(index);
      if (pos >= 0) segIds.splice(pos, 1);
      else { segIds.push(index); added = true; }
    } else {
      const pos = itemIds.indexOf(index);
      if (pos >= 0) itemIds.splice(pos, 1);
      else { itemIds.push(index); added = true; }
    }

    setTargetLink(activePlantId, activeTarget.targetType, activeTarget.targetId, segIds, itemIds, activeTarget.tag || '');
    buildSceneGeometry();
    const updatedLink = getLinkForTarget(activePlantId, activeTarget.targetType, targetKey);
    if (updatedLink) highlightEntities(updatedLink.segIds, updatedLink.itemIds);
    else hl.clear();

    const target = findTarget(activeTarget.targetType, targetKey);
    const tag = target ? target.number : (activeTarget.tag || activeTarget.targetId);
    setMsg(`${added ? 'Vinculado' : 'Removido'} ${kind === 'seg' ? 'trecho' : 'componente'} ${added ? 'na TAG' : 'da TAG'} ${tag} (${segIds.length} trechos · ${itemIds.length} comp.).`);
    renderSpoolsSideList();
    if (updatedLink) showLinkedTargetCard(updatedLink);
  }

  function calcLinkLengthMeters(linkEntry) {
    if (!linkEntry || !linkEntry.segIds) return 0;
    let total = 0;
    for (const i of linkEntry.segIds) {
      if (S.segs[i]) total += segBox(i).len;
    }
    return total;
  }

  function showLinkedTargetCard(linkEntry) {
    const infoEl = $('p3dInfo');
    if (!infoEl || !linkEntry) return;
    const item = resolveTargetForLink(linkEntry);
    const tagLabel = item?.number || linkEntry.tag || linkEntry.tagKey || linkEntry.targetId;
    const st = item ? (STATUS_META[item.status] || STATUS_META['not-started']) : STATUS_META['not-started'];
    const isSup = linkEntry.targetType === 'support';
    const planLen = item ? getTargetLength(item) : null;
    const len3d = calcLinkLengthMeters(linkEntry);

    infoEl.innerHTML = `
      <div class="p3d-card-head">
        <div>
          <span class="p3d-badge" style="background:${st.bg};color:${st.css};border-color:${st.css}44;">${item ? `${st.icon} ${st.label}` : '🏷️ TAG aguardando planilha'}</span>
          <h3>${isSup ? '🧰' : '🧵'} TAG ${escHtml(tagLabel)}${item?.part ? ` <small>(${escHtml(item.part)})</small>` : ''}</h3>
        </div>
        <button type="button" class="p3d-x" id="p3dIx" aria-label="Fechar">×</button>
      </div>
      <dl class="p3d-dl">
        <dt>DH / Setor</dt><dd>${escHtml(item ? getTargetDh(item) : (linkEntry.dh || getPlantDh()))} · ${escHtml(item ? getTargetSector(item) : (linkEntry.sector || 'Não importado ainda'))}</dd>
        ${item?.diameter ? `<dt>Diâmetro</dt><dd>${escHtml(item.diameter)}</dd>` : ''}
        <dt>Comprimento</dt><dd>${planLen !== null ? nf(planLen, 2) + ' m (planilha)' : '—'}${len3d > 0 ? ` · ${nf(len3d, 2)} m (3D)` : ''}</dd>
        <dt>Peças no 3D</dt><dd>${(linkEntry.segIds || []).length} trecho(s) · ${(linkEntry.itemIds || []).length} comp.</dd>
      </dl>
      <div class="p3d-status-grid">
        <button type="button" class="p3d-st-btn ${item?.status === 'installed' ? 'active-green' : ''}" data-p3d-st="installed">🟢 Instalado</button>
        <button type="button" class="p3d-st-btn ${item?.status === 'received' ? 'active-blue' : ''}" data-p3d-st="received">🟡 Recebido</button>
        <button type="button" class="p3d-st-btn ${item?.status === 'rejected' ? 'active-red' : ''}" data-p3d-st="rejected">🔴 Reprovar</button>
        <button type="button" class="p3d-st-btn ${item?.status === 'returned' ? 'active-orange' : ''}" data-p3d-st="returned">↩️ Devolver</button>
        <button type="button" class="p3d-st-btn ${item?.status === 'not-started' ? 'active-gray' : ''}" data-p3d-st="not-started" style="grid-column:1/-1;">⚪ Voltar para Pendente</button>
      </div>
      ${!item ? `<p class="p3d-note" style="margin-top:4px;">Ao clicar em um status acima, a TAG <b>${escHtml(tagLabel)}</b> será cadastrada automaticamente no Controle de Spools.</p>` : ''}
      <div class="p3d-card-actions">
        ${item && !isSup ? `<button type="button" class="p3d-mini" id="p3dOpenModal">📝 Ficha / Obs</button>` : ''}
        <button type="button" class="p3d-mini" id="p3dEditLink">🔗 Editar vínculo</button>
        ${!linkEntry.isAuto ? `<button type="button" class="p3d-mini danger" id="p3dClearLink">Desvincular</button>` : ''}
      </div>
    `;
    infoEl.hidden = false;

    $('p3dIx').onclick = () => { infoEl.hidden = true; hl.clear(); pulse = null; };
    infoEl.querySelectorAll('[data-p3d-st]').forEach(btn => {
      btn.onclick = () => {
        const targetItem = item || ensureSpoolForTag3D(tagLabel, linkEntry.dh || getPlantDh(), linkEntry.sector || '');
        if (targetItem) applyStatusToTarget(linkEntry.targetType, targetItem.id, btn.dataset.p3dSt);
      };
    });
    const openBtn = $('p3dOpenModal');
    if (openBtn && item) openBtn.onclick = () => { if (typeof spoolOpenQuickActionModal === 'function') spoolOpenQuickActionModal(item.id); };
    $('p3dEditLink').onclick = () => {
      startLinkingTarget(linkEntry.targetType, item ? item.id : tagLabel, tagLabel);
    };
    const clearBtn = $('p3dClearLink');
    if (clearBtn) {
      clearBtn.onclick = () => {
        if (!confirm(`Desvincular TAG ${tagLabel} da planta 3D? O spool continua salvo normalmente na lista.`)) return;
        setTargetLink(activePlantId, linkEntry.targetType, item ? item.id : tagLabel, [], [], tagLabel);
        infoEl.hidden = true;
        hl.clear();
        buildSceneGeometry();
        renderSpoolsSideList();
        setMsg(`Vínculo removido da TAG ${tagLabel}.`);
      };
    }
  }

  function showUnlinkedSegCard(i) {
    const infoEl = $('p3dInfo');
    if (!infoEl || !S.segs[i]) return;
    selectedEntity = { kind: 'seg', index: i };
    const s = S.segs[i], L = S.layers[s[4]], b = segBox(i);
    const nClashes = CL.filter(c => c.i === i || c.j === i).length;
    const dim = L.kind === 'tubo'
      ? ['Diâmetro', nf(b.w * 1000, 0) + ' mm' + (s[5] ? ' (medido)' : ' (padrão)')]
      : ['Largura', nf(b.w * 1000, 0) + ' mm'];
    const fam = S.segName && S.segName.get(i) != null ? S.names[S.segName.get(i)] : '';

    infoEl.innerHTML = `
      <div class="p3d-card-head">
        <div>
          <span class="p3d-badge">Sem vínculo com Spool</span>
          <h3>${escHtml(fam ? fam.replace(/[-_][A-Z]?\d{5,}.*$/, '') : L.name)}</h3>
        </div>
        <button type="button" class="p3d-x" id="p3dIx" aria-label="Fechar">×</button>
      </div>
      <dl class="p3d-dl">
        ${fam ? `<dt>Família</dt><dd>${escHtml(fam)}</dd><dt>Camada</dt><dd>${escHtml(L.name)}</dd>` : ''}
        <dt>Disciplina</dt><dd>${DISC[L.disc]?.[0] || 'Outros'}</dd>
        <dt>Tipo</dt><dd>${KINDS[L.kind]?.[0] || L.kind}</dd>
        <dt>Comprimento</dt><dd>${nf(b.len, 2)} m</dd>
        <dt>${dim[0]}</dt><dd>${dim[1]}</dd>
        <dt>Fundo / topo</dt><dd>${nf(L.base, 2)} / ${nf(topOf(L, s), 2)} m</dd>
        <dt>Interferências</dt><dd>${nClashes}</dd>
      </dl>
      <div class="p3d-card-actions">
        <button type="button" class="p3d-mini primary" id="p3dQuickLink">🔗 Vincular a um Spool</button>
        <button type="button" class="p3d-mini" id="p3dIso1">Isolar camada</button>
        <button type="button" class="p3d-mini" id="p3dHide1">Ocultar</button>
      </div>
    `;
    infoEl.hidden = false;
    $('p3dIx').onclick = () => { infoEl.hidden = true; hl.clear(); pulse = null; };
    $('p3dQuickLink').onclick = () => openQuickLinkModal('seg', i);
    $('p3dIso1').onclick = () => { S.layers.forEach(l => l.vis = l === L); renderLayersPanel(); buildSceneGeometry(); };
    $('p3dHide1').onclick = () => { L.vis = false; infoEl.hidden = true; hl.clear(); renderLayersPanel(); buildSceneGeometry(); };
  }

  function showUnlinkedItemCard(j) {
    const infoEl = $('p3dInfo');
    if (!infoEl || !S.items[j]) return;
    selectedEntity = { kind: 'item', index: j };
    const it = S.items[j], G = itemGeo(j);
    if (!G) return;
    const n = S.names[it[1]] || '';
    const dn = /DN\s?(\d+)/i.exec(n);
    const isSuporte = it[0] === 'suporte';

    infoEl.innerHTML = `
      <div class="p3d-card-head">
        <div>
          <span class="p3d-badge">${isSuporte ? 'Suporte 3D sem vínculo' : 'Componente sem vínculo'}</span>
          <h3>${escHtml(CATN[it[0]] || 'Componente')}</h3>
        </div>
        <button type="button" class="p3d-x" id="p3dIx" aria-label="Fechar">×</button>
      </div>
      <p class="p3d-fam">${escHtml(n)}</p>
      <dl class="p3d-dl">
        ${dn ? `<dt>Diâmetro nominal</dt><dd>DN${dn[1]}</dd>` : ''}
        <dt>Tubo (Ø medido)</dt><dd>${nf(G.d * 1000, 0)} mm</dd>
        <dt>Camada</dt><dd>${escHtml(G.L.name)}</dd>
        <dt>Altura do eixo</dt><dd>${nf(G.y, 2)} m</dd>
      </dl>
      <div class="p3d-card-actions">
        <button type="button" class="p3d-mini primary" id="p3dQuickLink">🔗 Vincular a ${isSuporte ? 'Suporte / Spool' : 'Spool'}</button>
      </div>
    `;
    infoEl.hidden = false;
    $('p3dIx').onclick = () => { infoEl.hidden = true; hl.clear(); pulse = null; };
    $('p3dQuickLink').onclick = () => openQuickLinkModal('item', j, isSuporte ? 'support' : 'spool');
  }

  function openQuickLinkModal(entityKind, entityIndex, defaultType = 'spool') {
    if (typeof modal !== 'function') return;
    const plant = PLANTS.find(p => p.id === activePlantId);
    const dhPref = plant?.dh || 'DH 07';

    const renderOptions = (type, q = '') => {
      const list = type === 'support' ? getSupportsList() : getSpoolsList();
      const term = q.trim().toLowerCase();
      const filtered = list
        .filter(item => {
          if (!term) return true;
          return String(item.number || '').toLowerCase().includes(term)
            || getTargetSector(item).toLowerCase().includes(term)
            || getTargetDh(item).toLowerCase().includes(term);
        })
        .sort((a, b) => {
          const aDh = getTargetDh(a) === dhPref ? 0 : 1;
          const bDh = getTargetDh(b) === dhPref ? 0 : 1;
          if (aDh !== bDh) return aDh - bDh;
          return String(a.number || '').localeCompare(String(b.number || ''), 'pt-BR', { numeric: true });
        })
        .slice(0, 60);

      if (!filtered.length) {
        return '<p style="color:#64748b;font-size:13px;padding:12px 0;">Nenhum registro encontrado. Importe ou cadastre spools/suportes na aba principal.</p>';
      }
      return filtered.map(item => {
        const st = STATUS_META[item.status] || STATUS_META['not-started'];
        const existing = getLinkForTarget(activePlantId, type, item.id);
        return `
          <button type="button" class="p3d-pick-row" data-pick-type="${type}" data-pick-id="${escHtml(item.id)}">
            <div>
              <strong>${st.icon} ${escHtml(item.number)}${item.part ? ` (${escHtml(item.part)})` : ''}</strong>
              <small>${escHtml(getTargetDh(item))} · ${escHtml(getTargetSector(item))}${item.diameter ? ` · Ø ${escHtml(item.diameter)}` : ''}</small>
            </div>
            <span class="p3d-tag">${existing ? `📍 ${(existing.segIds || []).length + (existing.itemIds || []).length} pç` : 'Vincular'}</span>
          </button>`;
      }).join('');
    };

    modal(`
      <div style="background:#fff;color:#0f172a;padding:18px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <div>
            <h3 style="margin:0;font-size:17px;">🏷️ Vincular peça 3D pelo Número da TAG</h3>
            <small style="color:#64748b;">O vínculo fica gravado na TAG (mantém mesmo se reimportar a planilha). ${escHtml(dhPref)} aparece primeiro.</small>
          </div>
          <button type="button" class="icon-button" onclick="closeModal()">✕</button>
        </div>
        <div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
          <select id="p3dModalType" style="width:130px;padding:8px;border-radius:8px;border:1px solid #cbd5e1;">
            <option value="spool" ${defaultType === 'spool' ? 'selected' : ''}>🧵 Spool</option>
            <option value="support" ${defaultType === 'support' ? 'selected' : ''}>🧰 Suporte</option>
          </select>
          <input type="search" id="p3dModalSearch" placeholder="Digite o nº da TAG (ex: SP-01) ou busque..." style="flex:1;min-width:180px;padding:8px 10px;border-radius:8px;border:1px solid #cbd5e1;">
          <button type="button" class="button button-green compact" id="p3dModalBindTyped" title="Vincular diretamente à TAG digitada">🔗 Vincular TAG</button>
        </div>
        <div id="p3dModalList" style="max-height:340px;overflow:auto;display:grid;gap:6px;">
          ${renderOptions(defaultType, '')}
        </div>
      </div>
    `, 'modal-medium');

    const typeSel = document.getElementById('p3dModalType');
    const searchInp = document.getElementById('p3dModalSearch');
    const listBox = document.getElementById('p3dModalList');
    const bindTypedBtn = document.getElementById('p3dModalBindTyped');

    const bindRows = () => {
      listBox.querySelectorAll('[data-pick-id]').forEach(btn => {
        btn.onclick = () => {
          const tType = btn.dataset.pickType;
          const tId = btn.dataset.pickId;
          const found = findTarget(tType, tId);
          activeTarget = { targetType: tType, targetId: tId, tag: found?.number || tId };
          toggleEntityInActiveTarget(entityKind, entityIndex);
          if (typeof closeModal === 'function') closeModal();
        };
      });
    };
    bindRows();

    const bindDirectTag = () => {
      const typed = String(searchInp.value || '').trim();
      if (!typed) {
        if (typeof toast === 'function') toast('Digite o número da TAG para vincular.', true);
        return;
      }
      const tType = typeSel.value;
      const found = findTarget(tType, typed);
      activeTarget = { targetType: tType, targetId: found ? found.id : typed, tag: found ? found.number : typed };
      toggleEntityInActiveTarget(entityKind, entityIndex);
      if (typeof closeModal === 'function') closeModal();
    };
    if (bindTypedBtn) bindTypedBtn.onclick = bindDirectTag;
    searchInp.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); bindDirectTag(); }
    });

    const updateList = () => {
      listBox.innerHTML = renderOptions(typeSel.value, searchInp.value);
      bindRows();
    };
    typeSel.onchange = updateList;
    searchInp.oninput = updateList;
    setTimeout(() => searchInp?.focus(), 40);
  }

  function startLinkingTarget(targetType, targetId, explicitTag = '') {
    const item = findTarget(targetType, targetId);
    const tag = explicitTag || item?.number || targetId;
    activeTarget = { targetType, targetId: item ? item.id : targetId, tag };
    linkMode = true;
    markMode = false;
    if (M.on) toggleMeasureMode();
    updateToolbarStates();
    const existing = getLinkForTarget(activePlantId, targetType, tag);
    if (existing) highlightEntities(existing.segIds, existing.itemIds);
    else hl.clear();
    setMsg(`Modo Vincular ativo para TAG ${tag}: clique nos tubos ou componentes no 3D para adicionar/remover.`);
    renderSpoolsSideList();
  }

  /* ================= Medição 3D com OSNAP ================= */
  function buildSnapIndex() {
    SG = new Map();
    SLONG = [];
    SCELL = 1 / S.unit;
    S.segs.forEach((s, i) => {
      const L = S.layers[s[4]];
      if (!L || !L.vis || L.kind === 'anot') return;
      const x0 = Math.floor(Math.min(s[0], s[2]) / SCELL), x1 = Math.floor(Math.max(s[0], s[2]) / SCELL);
      const y0 = Math.floor(Math.min(s[1], s[3]) / SCELL), y1 = Math.floor(Math.max(s[1], s[3]) / SCELL);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) { SLONG.push(i); return; }
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const key = x + ',' + y;
        let a = SG.get(key);
        if (!a) SG.set(key, a = []);
        a.push(i);
      }
    });
  }

  function dPS(px, py, s) {
    const dx = s[2] - s[0], dy = s[3] - s[1], l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - s[0]) * dx + (py - s[1]) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - s[0] - t * dx, py - s[1] - t * dy);
  }

  function nearSegs(px, py, r) {
    const out = new Set();
    const x0 = Math.floor((px - r) / SCELL), x1 = Math.floor((px + r) / SCELL);
    const y0 = Math.floor((py - r) / SCELL), y1 = Math.floor((py + r) / SCELL);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const a = SG.get(x + ',' + y);
      if (a) for (const i of a) out.add(i);
    }
    for (const i of SLONG) out.add(i);
    return [...out].map(i => [i, dPS(px, py, S.segs[i])]).filter(v => v[1] <= r).sort((a, b) => a[1] - b[1]).slice(0, 250);
  }

  const grpOf = t => t === 'corner' ? 'end' : (t === 'gtop' || t === 'gbot') ? 'axis' : t;
  const toW = (x, y, h) => new THREE.Vector3(wx(x), h, wz(y));

  function snapCands(i, C, floorOnly) {
    const s = S.segs[i], L = S.layers[s[4]];
    C.push({ p: toW(s[0], s[1], 0), t: 'end' }, { p: toW(s[2], s[3], 0), t: 'end' }, { p: toW((s[0] + s[2]) / 2, (s[1] + s[3]) / 2, 0), t: 'mid' });
    if (floorOnly || L.kind === 'outro' || S.mode === 'img') return;
    const b = segBox(i), c = Math.cos(b.a), sn = Math.sin(b.a);
    const P = (lx, ly, lz) => new THREE.Vector3(b.x + lx * c + lz * sn, b.y + ly, b.z - lx * sn + lz * c);
    if (L.kind === 'tubo') {
      const l = b.len / 2, r = b.w / 2;
      for (const lx of [-l, l]) C.push({ p: P(lx, 0, 0), t: 'axis' }, { p: P(lx, r, 0), t: 'gtop' }, { p: P(lx, -r, 0), t: 'gbot' });
      C.push({ p: P(0, 0, 0), t: 'mid' }, { p: P(0, r, 0), t: 'gtop' }, { p: P(0, -r, 0), t: 'gbot' });
      return;
    }
    const l = (L.kind === 'parede' ? b.len + b.w : b.len) / 2, h = b.h / 2, w = b.w / 2;
    for (const lx of [-l, l]) for (const ly of [-h, h]) for (const lz of [-w, w]) C.push({ p: P(lx, ly, lz), t: 'corner' });
    for (const ly of [-h, h]) {
      for (const lz of [-w, w]) C.push({ p: P(0, ly, lz), t: 'mid' });
      for (const lx of [-l, l]) C.push({ p: P(lx, ly, 0), t: 'mid' });
    }
  }

  function snapAt(cx, cy) {
    const r = R.domElement.getBoundingClientRect();
    const mx = cx - r.left, my = cy - r.top;
    ndc.set(mx / r.width * 2 - 1, -my / r.height * 2 + 1);
    ray.setFromCamera(ndc, cam);
    const hs = ray.intersectObjects(pick.concat(floor ? floor.children.filter(o => o.isMesh) : []), false).filter(h => inCut(h.point));
    let P = hs[0] ? hs[0].point.clone() : null;
    if (!P) {
      const t = -ray.ray.origin.y / ray.ray.direction.y;
      if (t > 0) P = ray.ray.origin.clone().addScaledVector(ray.ray.direction, t);
    }
    if (!P) return null;
    const hd = hs[0] ? hs[0].distance : 1e9;
    const mpp = 2 * cam.position.distanceTo(P) * Math.tan(cam.fov * Math.PI / 360) / r.height;
    const rr = (mpp * 20 + 1) / S.unit;
    const px = P.x / S.unit + B.cx, py = -P.z / S.unit + B.cy;
    const near = nearSegs(px, py, rr), C = [];
    near.forEach(([i], n) => snapCands(i, C, n > 120));
    if (SNON.int) {
      const fl = near.slice(0, 70).map(v => S.segs[v[0]]);
      for (let a = 0; a < fl.length; a++) for (let b = a + 1; b < fl.length; b++) {
        const q = segInter(fl[a], fl[b]);
        if (q) C.push({ p: toW(q[0], q[1], 0), t: 'int' });
      }
    }
    let best = null, bs = 1e9;
    for (const c of C) {
      if (!SNON[grpOf(c.t)] || !inCut(c.p)) continue;
      v3.copy(c.p).project(cam);
      if (v3.z > 1) continue;
      const sx = (v3.x + 1) / 2 * r.width, sy = (1 - v3.y) / 2 * r.height;
      const d = Math.hypot(sx - mx, sy - my);
      if (d > 16) continue;
      const sc = d + BIAS[c.t] + (cam.position.distanceTo(c.p) > hd + 0.3 ? 6 : 0);
      if (sc < bs) { bs = sc; best = c; }
    }
    return best ? { p: best.p.clone(), t: best.t } : { p: P, t: 'free' };
  }

  function applyOrto(p, on) {
    if (!on || !M.a) return p;
    const d = p.clone().sub(M.a);
    const ax = Math.abs(d.x), ay = Math.abs(d.y), az = Math.abs(d.z);
    const q = M.a.clone();
    if (ax >= ay && ax >= az) q.x = p.x;
    else if (az >= ay) q.z = p.z;
    else q.y = p.y;
    return q;
  }

  function showSnap(s) {
    const g = $('p3dSnapg');
    if (!g) return;
    if (!s) { g.hidden = true; return; }
    const r = R.domElement.getBoundingClientRect();
    v3.copy(s.p).project(cam);
    g.style.left = ((v3.x + 1) / 2 * r.width) + 'px';
    g.style.top = ((1 - v3.y) / 2 * r.height) + 'px';
    g.innerHTML = `<svg viewBox="0 0 20 20" width="20" height="20">${GLY[SN[s.t][1]]}</svg><span>${SN[s.t][0]}${s.o ? ' · Orto' : ''}</span>`;
    g.hidden = false;
  }

  function writeMeasureRes(a, b, live) {
    const el = $('p3dMres');
    if (!el) return;
    const d = b.clone().sub(a);
    el.innerHTML = `<dl class="p3d-dl"><dt>Distância</dt><dd><b>${nf(a.distanceTo(b), 3)} m</b></dd><dt>ΔX (L–O)</dt><dd>${nf(Math.abs(d.x), 3)} m</dd><dt>ΔY (N–S)</dt><dd>${nf(Math.abs(d.z), 3)} m</dd><dt>ΔZ (altura)</dt><dd>${nf(Math.abs(d.y), 3)} m</dd><dt>Em planta</dt><dd>${nf(Math.hypot(d.x, d.z), 3)} m</dd></dl>${live ? '<p class="p3d-note">Toque no segundo ponto.</p>' : ''}`;
  }

  function addMeasurePoint(s) {
    const p = s.p;
    const view = $('p3dView');
    const dot = pt => {
      const m = new THREE.Mesh(markGeo, new THREE.MeshBasicMaterial({ color: 0xff5a00, depthTest: false }));
      m.position.copy(pt);
      m.scale.setScalar(0.035);
      m.renderOrder = 12;
      meas.add(m);
    };
    if (!M.a) {
      M.a = p.clone();
      dot(p);
      setMsg('Primeiro ponto: ' + SN[s.t][0].toLowerCase() + '. Toque no segundo ponto (Shift ou Orto trava o eixo).');
      return;
    }
    const b = p.clone(), a = M.a;
    dot(b);
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: 0xff5a00, depthTest: false }));
    l.renderOrder = 12;
    meas.add(l);
    const el = document.createElement('div');
    el.className = 'p3d-mlab';
    el.textContent = nf(a.distanceTo(b), 3) + ' m';
    view.appendChild(el);
    M.list.push({ a: a.clone(), b, el });
    writeMeasureRes(a, b, false);
    M.a = null;
    rub.visible = false;
    setMsg(`Distância ${nf(a.distanceTo(b), 3)} m.`);
  }

  function clearMeasures() {
    if (meas) meas.clear();
    for (const m of M.list) m.el.remove();
    M.list = [];
    M.a = null;
    if (rub) rub.visible = false;
    const el = $('p3dMres');
    if (el) el.innerHTML = '<p class="p3d-note">Passe o mouse sobre a peça e clique no primeiro ponto.</p>';
  }

  function placeMeasureLabels() {
    const view = $('p3dView');
    if (!view || !cam) return;
    const w = view.clientWidth, h = view.clientHeight;
    for (const m of M.list) {
      v3.copy(m.a).add(m.b).multiplyScalar(0.5).project(cam);
      m.el.style.left = ((v3.x + 1) / 2 * w) + 'px';
      m.el.style.top = ((1 - v3.y) / 2 * h) + 'px';
      m.el.hidden = v3.z > 1;
    }
    const sg = $('p3dSnapg');
    if (SNAP && sg && !sg.hidden) {
      v3.copy(SNAP.p).project(cam);
      sg.style.left = ((v3.x + 1) / 2 * w) + 'px';
      sg.style.top = ((1 - v3.y) / 2 * h) + 'px';
    }
  }

  function toggleMeasureMode() {
    M.on = !M.on;
    if (M.on) {
      markMode = false;
      linkMode = false;
      if ($('p3dCut')) $('p3dCut').hidden = true;
      clearMeasures();
      setMsg('Medir: passe o mouse para capturar extremidades, cantos, interseções e eixo dos tubos.');
    } else {
      clearMeasures();
      if ($('p3dSnapg')) $('p3dSnapg').hidden = true;
      setMsg('Medição encerrada.');
    }
    updateToolbarStates();
  }

  /* ================= Painéis Laterais ================= */
  function renderDiscs() {
    const el = $('p3dDisc');
    if (!el) return;
    const c = {};
    S.layers.forEach(L => {
      if (L.kind === 'anot') return;
      const d = c[L.disc] = c[L.disc] || { n: 0, v: 0 };
      d.n += L.n;
      if (L.vis) d.v++;
    });
    const ic = S.items && S.items.length
      ? `<button type="button" class="p3d-chip${S.showItems === false ? ' off' : ''}" data-d="_items"><i style="background:#c8102e"></i>Válvulas/conexões <span class="p3d-tag">${S.items.length.toLocaleString('pt-BR')}</span></button>`
      : '';
    el.innerHTML = ic + Object.entries(c)
      .map(([k, v]) => {
        const dm = DISC[k] || DISC.O;
        return `<button type="button" class="p3d-chip${v.v ? '' : ' off'}" data-d="${k}"><i style="background:${dm[1]}"></i>${dm[0]} <span class="p3d-tag">${v.n.toLocaleString('pt-BR')}</span></button>`;
      })
      .join('');
  }

  function renderLayersPanel() {
    const el = $('p3dLayers');
    if (!el) return;
    const f = ($('p3dLayerSearch')?.value || '').toUpperCase();
    el.innerHTML = S.layers.map((L, i) => {
      if (f && !L.name.toUpperCase().includes(f)) return '';
      return `<details class="p3d-lay"><summary>
        <input type="checkbox" data-v="${i}" ${L.vis ? 'checked' : ''} aria-label="Mostrar ${escHtml(L.name)}">
        <span class="p3d-sw" style="background:#${L.color.toString(16).padStart(6, '0')}"></span>
        <span class="p3d-nm">${escHtml(L.name)}</span>
        <span class="p3d-tag">${KINDS[L.kind][0]} · ${L.n.toLocaleString('pt-BR')}</span>
      </summary>
      <div class="p3d-ed">
        <select data-k="${i}">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${k === L.kind ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>
        <label>Fundo (m)<input type="number" step="0.05" data-f="base" data-i="${i}" value="${L.base}"></label>
        <label>Altura (m)<input type="number" step="0.05" data-f="h" data-i="${i}" value="${L.h}"></label>
        <label>${L.kind === 'tubo' ? 'Diâm. (m)' : 'Larg. (m)'}<input type="number" step="0.01" data-f="w" data-i="${i}" value="${L.w}"></label>
      </div></details>`;
    }).join('');
  }

  function renderSpoolsSideList() {
    const container = $('p3dSpoolList');
    const summaryEl = $('p3dSpoolSummary');
    const linkBanner = $('p3dLinkBanner');
    if (!container || !summaryEl) return;

    const source = sideKind === 'support' ? getSupportsList() : getSpoolsList();
    const dhSet = Array.from(new Set(source.map(getTargetDh).filter(Boolean))).sort();
    const dhSel = $('p3dSideDh');
    if (dhSel) {
      const currentVal = sideDh;
      dhSel.innerHTML = `<option value="ALL">Todos os DHs (${source.length})</option>` +
        dhSet.map(dh => `<option value="${escHtml(dh)}" ${dh === currentVal ? 'selected' : ''}>${escHtml(dh)}</option>`).join('');
      if (currentVal !== 'ALL' && !dhSet.includes(currentVal)) {
        dhSel.innerHTML += `<option value="${escHtml(currentVal)}" selected>${escHtml(currentVal)} (0 cadastrados)</option>`;
      }
    }

    const baseList = source.filter(item => sideDh === 'ALL' || getTargetDh(item) === sideDh);
    const linkedCount = baseList.filter(item => !!getLinkForTarget(activePlantId, sideKind, item.id)).length;
    const installedCount = baseList.filter(item => item.status === 'installed').length;
    const pct = baseList.length ? Math.round((installedCount / baseList.length) * 100) : 0;

    summaryEl.innerHTML = `
      <div class="p3d-kpi"><span>Total (${escHtml(sideDh === 'ALL' ? 'Todos' : sideDh)})</span><strong>${baseList.length}</strong></div>
      <div class="p3d-kpi"><span>🟢 Instalados</span><strong>${installedCount} (${pct}%)</strong></div>
      <div class="p3d-kpi"><span>📍 No 3D</span><strong>${linkedCount}</strong></div>
    `;

    if (linkBanner) {
      if (linkMode && activeTarget) {
        const tItem = findTarget(activeTarget.targetType, activeTarget.targetId);
        const tLink = getLinkForTarget(activePlantId, activeTarget.targetType, activeTarget.targetId);
        const len3d = calcLinkLengthMeters(tLink);
        const planLen = getTargetLength(tItem);
        linkBanner.hidden = false;
        linkBanner.innerHTML = `
          <div>
            <strong>🔗 Vinculando: ${escHtml(tItem ? tItem.number : activeTarget.targetId)}</strong>
            <small>Clique nos tubos/componentes no 3D · ${(tLink?.segIds || []).length} trechos · ${(tLink?.itemIds || []).length} comp.${len3d > 0 ? ` · 3D: ${nf(len3d, 2)} m` : ''}${planLen !== null ? ` / Planilha: ${nf(planLen, 2)} m` : ''}</small>
          </div>
          <button type="button" class="p3d-mini primary" id="p3dStopLink">Concluir</button>
        `;
        const stopBtn = $('p3dStopLink');
        if (stopBtn) stopBtn.onclick = () => {
          linkMode = false;
          updateToolbarStates();
          renderSpoolsSideList();
          setMsg('Modo de vínculo encerrado.');
        };
      } else {
        linkBanner.hidden = true;
      }
    }

    const term = sideSearch.trim().toLowerCase();
    const filtered = baseList.filter(item => {
      if (sideStatus !== 'all' && item.status !== sideStatus) return false;
      const isLinked = !!getLinkForTarget(activePlantId, sideKind, item.id);
      if (sideLinkFilter === 'linked' && !isLinked) return false;
      if (sideLinkFilter === 'unlinked' && isLinked) return false;
      if (term) {
        const hay = `${item.number || ''} ${item.part || ''} ${getTargetSector(item)} ${item.subArea || ''} ${item.diameter || ''}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    }).sort((a, b) => String(a.number || '').localeCompare(String(b.number || ''), 'pt-BR', { numeric: true }));

    if (!filtered.length) {
      container.innerHTML = `<div class="p3d-empty">Nenhum ${sideKind === 'support' ? 'suporte' : 'spool'} encontrado com os filtros atuais.${sideDh !== 'ALL' ? ` <button type="button" class="p3d-link-btn" id="p3dShowAllDh">Ver todos os DHs</button>` : ''}</div>`;
      const showAllBtn = $('p3dShowAllDh');
      if (showAllBtn) showAllBtn.onclick = () => { sideDh = 'ALL'; renderSpoolsSideList(); };
      return;
    }

    const visible = filtered.slice(0, 120);
    container.innerHTML = visible.map(item => {
      const st = STATUS_META[item.status] || STATUS_META['not-started'];
      const link = getLinkForTarget(activePlantId, sideKind, item.id);
      const count3d = link ? (link.segIds?.length || 0) + (link.itemIds?.length || 0) : 0;
      const isActive = activeTarget && activeTarget.targetType === sideKind && activeTarget.targetId === item.id;
      const len = getTargetLength(item);

      return `
        <div class="p3d-sp-row ${isActive ? 'is-active' : ''}" data-sp-id="${escHtml(item.id)}">
          <div class="p3d-sp-main" data-act="focus">
            <div class="p3d-sp-top">
              <span class="p3d-dot" style="background:${st.css}" title="${st.label}"></span>
              <strong class="p3d-sp-tag">${escHtml(item.number)}${item.part ? ` <small>${escHtml(item.part)}</small>` : ''}</strong>
              ${count3d ? `<span class="p3d-3d-pill">📍 3D (${count3d})</span>` : '<span class="p3d-3d-pill muted">Sem 3D</span>'}
            </div>
            <div class="p3d-sp-meta">
              ${escHtml(getTargetDh(item))} · ${escHtml(getTargetSector(item))}${item.diameter ? ` · Ø ${escHtml(item.diameter)}` : ''}${len !== null ? ` · ${nf(len, 2)} m` : ''}
            </div>
          </div>
          <div class="p3d-sp-btns">
            <button type="button" class="p3d-ic-btn ${item.status === 'installed' ? 'on-green' : ''}" data-act="installed" title="Marcar Instalado">🟢</button>
            <button type="button" class="p3d-ic-btn ${item.status === 'received' ? 'on-blue' : ''}" data-act="received" title="Marcar Recebido">🟡</button>
            <button type="button" class="p3d-ic-btn ${isActive && linkMode ? 'on-link' : ''}" data-act="link" title="Vincular trechos no 3D">🔗</button>
          </div>
        </div>
      `;
    }).join('') + (filtered.length > visible.length ? `<p class="p3d-note" style="padding:8px 2px;">Mostrando ${visible.length} de ${filtered.length}. Use a busca para refinar.</p>` : '');

    container.querySelectorAll('.p3d-sp-row').forEach(row => {
      const id = row.dataset.spId;
      row.querySelector('[data-act="focus"]').onclick = () => {
        activeTarget = { targetType: sideKind, targetId: id };
        const link = getLinkForTarget(activePlantId, sideKind, id);
        if (link) {
          flyToLink(link);
          showLinkedTargetCard(link);
        } else {
          startLinkingTarget(sideKind, id);
        }
        renderSpoolsSideList();
      };
      row.querySelector('[data-act="installed"]').onclick = e => {
        e.stopPropagation();
        const curItem = findTarget(sideKind, id);
        applyStatusToTarget(sideKind, id, curItem?.status === 'installed' ? 'not-started' : 'installed');
      };
      row.querySelector('[data-act="received"]').onclick = e => {
        e.stopPropagation();
        const curItem = findTarget(sideKind, id);
        applyStatusToTarget(sideKind, id, curItem?.status === 'received' ? 'not-started' : 'received');
      };
      row.querySelector('[data-act="link"]').onclick = e => {
        e.stopPropagation();
        if (linkMode && activeTarget?.targetId === id && activeTarget?.targetType === sideKind) {
          linkMode = false;
          updateToolbarStates();
          renderSpoolsSideList();
        } else {
          startLinkingTarget(sideKind, id);
        }
      };
    });
  }

  function updateToolbarStates() {
    if (!rootEl) return;
    rootEl.classList.toggle('is-fullscreen', isFullscreen);
    rootEl.classList.toggle('panel-collapsed', panelCollapsed);
    const view = $('p3dView');
    if (view) {
      view.classList.toggle('measure', M.on);
      view.classList.toggle('mark-mode', markMode || linkMode);
    }
    $('p3dBpan')?.classList.toggle('on', panMode);
    $('p3dBxr')?.classList.toggle('on', xray);
    $('p3dBcut')?.classList.toggle('on', $('p3dCut') ? !$('p3dCut').hidden : false);
    $('p3dBmeas')?.classList.toggle('on', M.on);
    if ($('p3dMpanel')) $('p3dMpanel').hidden = !M.on;
    $('p3dBstatus')?.classList.toggle('on', colorByStatus);
    $('p3dBtags')?.classList.toggle('on', showTagLabels);
    $('p3dBclosures')?.classList.toggle('on', showMachineClosures);
    $('p3dBonlyLinked')?.classList.toggle('on', onlyLinked);
    $('p3dBmark')?.classList.toggle('on', markMode);
    const fsBtn = $('p3dFullscreen');
    if (fsBtn) {
      fsBtn.classList.toggle('on', isFullscreen);
      fsBtn.textContent = isFullscreen ? '✕ Sair tela cheia' : '⛶ Tela cheia';
    }
    const panelBtn = $('p3dTogglePanel');
    if (panelBtn) {
      panelBtn.textContent = panelCollapsed ? '▶ Mostrar painel' : '◀ Ocultar painel';
    }
    const markBar = $('p3dMarkBar');
    if (markBar) markBar.hidden = !markMode;
  }

  /* ================= Carregamento de Arquivos (JSON / DXF / PDF / Imagem) ================= */
  function finishLoad(note) {
    S.layers.forEach(l => l.n = 0);
    S.segs.forEach(s => { if (S.layers[s[4]]) S.layers[s[4]].n++; });
    const used = S.layers.filter(l => l.n).length;
    const projEl = $('p3dProj');
    if (projEl) {
      projEl.innerHTML = `<b>${escHtml(S.name || 'Planta')}</b> · ${S.segs.length.toLocaleString('pt-BR')} trechos${S.items?.length ? ` · ${S.items.length.toLocaleString('pt-BR')} comp.` : ''} · ${used} camadas · ${nf(B.w * S.unit, 1)} × ${nf(B.hh * S.unit, 1)} m`;
    }
    hl.clear();
    if ($('p3dInfo')) $('p3dInfo').hidden = true;
    clearMeasures();
    renderLayersPanel();
    buildSceneGeometry();
    fitCamera('iso');
    renderSpoolsSideList();
    setMsg(note);

    if (pendingFocus) {
      const f = pendingFocus;
      pendingFocus = null;
      focusTargetNow(f.targetType, f.targetId);
    }
  }

  function loadProjectData(o) {
    autoTagLinks = [];
    S = {
      layers: (o.layers || []).map(l => Object.assign(mkLayer(l.name, l.color, l.kind), { base: l.base, h: l.h, w: l.w })),
      segs: o.segs || [],
      mode: 'dxf',
      unit: o.unit || 0.001,
      img: null,
      tex: null,
      name: o.name || 'Projeto 3D',
      items: o.items || [],
      names: o.names || [],
      segName: new Map(o.segName || []),
      showItems: true
    };
    if ($('p3dUnit')) $('p3dUnit').value = String(S.unit);
    if ($('p3dUnitOpt')) $('p3dUnitOpt').hidden = false;
    if ($('p3dImgOpt')) $('p3dImgOpt').hidden = true;
    calcBounds();
    if (Array.isArray(o.tags) && o.tags.length) {
      buildAutoTagLinksFromCadTags(o.tags);
    }
    finishLoad(autoTagLinks.length
      ? `Planta 3D BIM pronta com ${autoTagLinks.length} TAGs carregadas do CAD! Ative "🎨 Marcar no 3D" ou clique em qualquer TAG.`
      : 'Planta 3D pronta. Clique em qualquer tubo/válvula para marcar status ou vincular a um spool.');
  }

  function closestPointOnSeg(px, py, s) {
    const dx = s[2] - s[0], dy = s[3] - s[1], l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - s[0]) * dx + (py - s[1]) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const cx = s[0] + t * dx, cy = s[1] + t * dy;
    return { x: cx, y: cy, dist: Math.hypot(px - cx, py - cy) };
  }

  function buildAutoTagLinksFromCadTags(cadTags) {
    autoTagLinks = [];
    if (!Array.isArray(cadTags) || !cadTags.length) return;
    const dhCode = getPlantDh(activePlantId);
    const k = S.unit;
    const maxRadiusCad = 3.0 / k; // 3,0 metros em unidades CAD (mm)

    const pipeSegs = [];
    S.segs.forEach((s, i) => {
      const L = S.layers[s[4]];
      if (!L || L.kind !== 'tubo') return;
      const d = s[5] ? s[5] * k : L.w;
      pipeSegs.push({ i, s, d, y: L.base + d / 2 });
    });

    const grouped = new Map();
    for (const entry of cadTags) {
      const tagStr = String(entry[0] || '').trim();
      const tx = Number(entry[1]), ty = Number(entry[2]);
      const sector = String(entry[3] || '');
      if (!tagStr || !Number.isFinite(tx) || !Number.isFinite(ty)) continue;

      const near = [];
      for (const ps of pipeSegs) {
        const cp = closestPointOnSeg(tx, ty, ps.s);
        if (cp.dist <= maxRadiusCad) near.push({ ps, cp });
      }
      if (!near.length) continue; // Não cria etiqueta flutuando longe dos tubos

      near.sort((a, b) => a.cp.dist - b.cp.dist);
      const best = near[0];
      const bestSegs = near.slice(0, 4).map(n => n.ps.i);
      const anchorPos = new THREE.Vector3(wx(best.cp.x), best.ps.y + Math.max(0.18, best.ps.d * 0.75), wz(best.cp.y));

      const tk = normalizeTag(tagStr);
      if (!grouped.has(tk)) {
        grouped.set(tk, {
          plantId: activePlantId,
          targetType: 'spool',
          tag: tagStr,
          tagKey: tk,
          dh: dhCode,
          sector,
          targetId: tagStr,
          segIds: bestSegs,
          itemIds: [],
          anchorPos,
          isAuto: true
        });
      } else {
        const ex = grouped.get(tk);
        for (const sid of bestSegs) if (!ex.segIds.includes(sid)) ex.segIds.push(sid);
      }
    }
    autoTagLinks = Array.from(grouped.values());
  }

  function loadDXF(text, name) {
    if (!window.DxfParser) throw new Error('Leitor DXF não carregou.');
    autoTagLinks = [];
    const dxf = new window.DxfParser().parseSync(text);
    S = { layers: [], segs: [], mode: 'dxf', unit: 1, img: null, tex: null, name, items: [], names: [], segName: new Map(), showItems: true };
    const lmap = new Map();
    const L = n => {
      if (!lmap.has(n)) {
        const k = guessKind(n);
        lmap.set(n, S.layers.length);
        S.layers.push(mkLayer(n, PAL[k], k));
      }
      return lmap.get(n);
    };
    const add = (a, b, ln) => S.segs.push([a.x, a.y, b.x, b.y, L(ln)]);
    const tf = (p, T) => { const x = p.x * T.sx, y = p.y * T.sy, c = Math.cos(T.r), s = Math.sin(T.r); return { x: T.x + x * c - y * s, y: T.y + x * s + y * c }; };
    const comp = (T, U) => { const p = tf({ x: U.x, y: U.y }, T); return { x: p.x, y: p.y, r: T.r + U.r, sx: T.sx * U.sx, sy: T.sy * U.sy }; };
    function walk(ents, T, inh, depth) {
      for (const e of ents || []) {
        let ln = e.layer || '0';
        if (ln === '0' && inh) ln = inh;
        if (S.segs.length > 500000) return;
        if (e.inPaperSpace) continue;
        if (e.type === 'LINE' && e.vertices) add(tf(e.vertices[0], T), tf(e.vertices[1], T), ln);
        else if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.vertices) {
          const v = e.vertices;
          for (let i = 1; i < v.length; i++) add(tf(v[i - 1], T), tf(v[i], T), ln);
          if (e.shape && v.length > 2) add(tf(v[v.length - 1], T), tf(v[0], T), ln);
        } else if (e.type === 'CIRCLE' || e.type === 'ARC') {
          const c = e.center, r = e.radius;
          let a0 = e.type === 'ARC' ? e.startAngle : 0, a1 = e.type === 'ARC' ? e.endAngle : Math.PI * 2;
          if (a1 < a0) a1 += Math.PI * 2;
          const n = Math.max(6, Math.ceil((a1 - a0) / (Math.PI / 12)));
          let p = null;
          for (let i = 0; i <= n; i++) {
            const a = a0 + (a1 - a0) * i / n;
            const q = tf({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) }, T);
            if (p) add(p, q, ln);
            p = q;
          }
        } else if (e.type === 'INSERT' && depth < 5 && dxf.blocks && dxf.blocks[e.name]) {
          const bk = dxf.blocks[e.name], bp = bk.position || { x: 0, y: 0 };
          const T2 = comp(T, { x: e.position.x, y: e.position.y, r: (e.rotation || 0) * Math.PI / 180, sx: e.xScale || 1, sy: e.yScale || 1 });
          walk(bk.entities, comp(T2, { x: -bp.x, y: -bp.y, r: 0, sx: 1, sy: 1 }), ln, depth + 1);
        }
      }
    }
    walk(dxf.entities, { x: 0, y: 0, r: 0, sx: 1, sy: 1 }, null, 0);
    if (!S.segs.length) throw new Error('O DXF não tem geometria legível.');
    calcBounds();
    const iu = dxf.header && dxf.header.$INSUNITS;
    S.unit = ({ 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1 })[iu] || (B.d > 2000 ? 0.001 : B.d > 200 ? 0.01 : 1);
    if ($('p3dUnit')) $('p3dUnit').value = String(S.unit);
    if ($('p3dUnitOpt')) $('p3dUnitOpt').hidden = false;
    if ($('p3dImgOpt')) $('p3dImgOpt').hidden = true;
    finishLoad(`DXF carregado (${S.segs.length.toLocaleString('pt-BR')} trechos).`);
  }

  function buildAutoTagLinksFromPdfTags(pdfTags) {
    autoTagLinks = [];
    if (!Array.isArray(pdfTags) || !pdfTags.length || !S.img) return;
    const W = S.img.W, H = S.img.H;
    const dhCode = getPlantDh(activePlantId);
    const k = S.unit;
    const searchRadiusPx = Math.max(24, Math.min(W, H) * 0.045);

    // Pré-indexa apenas segmentos de tubulação colorida
    const pipeSegs = [];
    S.segs.forEach((s, i) => {
      const L = S.layers[s[4]];
      if (!L || L.kind !== 'tubo') return;
      pipeSegs.push({ i, s, mx: (s[0] + s[2]) / 2, my: (s[1] + s[3]) / 2, y: L.base + (s[5] ? s[5] * k : L.w) / 2 });
    });

    const grouped = new Map();
    for (const pt of pdfTags) {
      const px = pt.xPct * W;
      const py = (1 - pt.yPct) * H;
      // Encontra os trechos de tubo mais próximos desta TAG
      const near = [];
      for (const ps of pipeSegs) {
        const dist = dPS(px, py, ps.s);
        if (dist <= searchRadiusPx) near.push({ i: ps.i, dist, y: ps.y });
      }
      near.sort((a, b) => a.dist - b.dist);
      const bestSegs = near.slice(0, 3).map(n => n.i);
      const yAnchor = near.length ? (near[0].y + 0.28) : 2.85;
      const anchorPos = new THREE.Vector3(wx(px), yAnchor, wz(py));

      const tk = normalizeTag(pt.tag);
      if (!grouped.has(tk)) {
        grouped.set(tk, {
          plantId: activePlantId,
          targetType: 'spool',
          tag: pt.tag,
          tagKey: tk,
          dh: dhCode,
          targetId: pt.tag,
          segIds: bestSegs,
          itemIds: [],
          anchorPos,
          isAuto: true
        });
      } else {
        const ex = grouped.get(tk);
        for (const sid of bestSegs) if (!ex.segIds.includes(sid)) ex.segIds.push(sid);
      }
    }
    autoTagLinks = Array.from(grouped.values());
  }

  async function extractPdfTagsFor3D(pg, vp, tagRanges) {
    const out = [];
    try {
      const tc = await pg.getTextContent();
      const seen = [];
      const isValidTag = (txt) => {
        if (!/^\d{4}$/.test(txt)) return false;
        const n = parseInt(txt, 10);
        if (n >= 2020 && n <= 2035) return false;
        if (Array.isArray(tagRanges) && tagRanges.length) {
          return tagRanges.some(([min, max]) => n >= min && n <= max);
        }
        return n >= 100 && n <= 9999;
      };
      for (const item of tc.items || []) {
        const raw = String(item.str || '').trim();
        if (!raw) continue;
        const tx = window.pdfjsLib.Util.transform(vp.transform, item.transform);
        const x = tx[4], y = tx[5];
        const fontH = Math.hypot(tx[2], tx[3]) || 10;
        const wPx = (item.width || 10) * (vp.scale || 1);
        const xPct = (x + wPx * 0.5) / vp.width;
        const yPct = (y - fontH * 0.35) / vp.height;
        if (xPct < 0.01 || xPct > 0.99 || yPct < 0.01 || yPct > 0.99) continue;
        if (xPct > 0.80 && yPct > 0.84) continue; // Ignora carimbo
        for (const tok of raw.split(/\s+/)) {
          const clean = tok.replace(/[^0-9]/g, '');
          if (!isValidTag(clean)) continue;
          if (seen.some(p => p.tag === clean && Math.hypot(p.xPct - xPct, p.yPct - yPct) < 0.012)) continue;
          seen.push({ tag: clean, xPct, yPct });
          out.push({ tag: clean, xPct, yPct });
        }
      }
    } catch (e) {
      console.warn('Planta3D: aviso ao extrair TAGs do PDF:', e);
    }
    return out;
  }

  async function renderCroppedPdfRegion(url, crop, tagRanges, maxSide = 2200) {
    const pdf = await window.pdfjsLib.getDocument(url).promise;
    const pg = await pdf.getPage(1);
    const v0 = pg.getViewport({ scale: 1 });
    const [cx, cy, cw, ch] = crop || [0, 0, 1, 1];
    const scale = maxSide / Math.max(v0.width * cw, v0.height * ch);
    const vp = pg.getViewport({ scale });

    const outW = Math.max(64, Math.round(vp.width * cw));
    const outH = Math.max(64, Math.round(vp.height * ch));
    const c = document.createElement('canvas');
    c.width = outW;
    c.height = outH;
    const ctx = c.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);

    // Renderiza apenas a janela recortada da planta (sem carimbo e sem cortes laterais!)
    await pg.render({
      canvasContext: ctx,
      viewport: vp,
      transform: [1, 0, 0, 1, -vp.width * cx, -vp.height * cy]
    }).promise;

    let allTags = await extractPdfTagsFor3D(pg, vp, tagRanges);
    if (!allTags.length && tagRanges) {
      allTags = await extractPdfTagsFor3D(pg, vp, null);
    }
    const croppedTags = [];
    for (const t of allTags) {
      if (t.xPct < cx || t.xPct > cx + cw || t.yPct < cy || t.yPct > cy + ch) continue;
      croppedTags.push({
        tag: t.tag,
        xPct: (t.xPct - cx) / cw,
        yPct: (t.yPct - cy) / ch
      });
    }
    return { canvas: c, tags: croppedTags };
  }

  async function loadCompositePdfPlant(plant) {
    const parts = plant.parts || [];
    if (!parts.length) return;
    const tileW = 1100, tileH = 820, gap = 36, pad = 28;
    const cols = 2, rows = Math.ceil(parts.length / 2);
    const totalW = pad * 2 + cols * tileW + (cols - 1) * gap;
    const totalH = pad * 2 + rows * tileH + (rows - 1) * gap;

    const comp = document.createElement('canvas');
    comp.width = totalW;
    comp.height = totalH;
    const ctx = comp.getContext('2d', { alpha: false });
    ctx.fillStyle = '#eef2f6';
    ctx.fillRect(0, 0, totalW, totalH);

    const allTags = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      setBusy(`Montando Cobertura 3D (${i + 1}/${parts.length}): ${part.title}…`);
      const res = await renderCroppedPdfRegion(part.url, part.crop, part.tagRanges, 1400);
      const col = part.grid ? part.grid[0] : (i % 2);
      const row = part.grid ? part.grid[1] : Math.floor(i / 2);
      const ox = pad + col * (tileW + gap);
      const oy = pad + row * (tileH + gap);

      // Fundo branco limpo do quadrante da planta
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(ox, oy, tileW, tileH);

      // Encaixa a planta recortada preservando proporção
      const headerH = 34;
      const availW = tileW - 16, availH = tileH - headerH - 12;
      const sc = Math.min(availW / res.canvas.width, availH / res.canvas.height);
      const dw = res.canvas.width * sc;
      const dh = res.canvas.height * sc;
      const dx = ox + (tileW - dw) / 2;
      const dy = oy + headerH + (availH - dh) / 2;
      ctx.drawImage(res.canvas, dx, dy, dw, dh);

      // Cabeçalho limpo do setor no piso
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(ox, oy, tileW, headerH);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText(part.title, ox + 14, oy + 22);

      // Converte TAGs do quadrante para coordenadas globais do canvas composto
      for (const t of res.tags) {
        allTags.push({
          tag: t.tag,
          xPct: (dx + t.xPct * dw) / totalW,
          yPct: (dy + t.yPct * dh) / totalH
        });
      }
    }
    loadImageCanvas(comp, plant.label, allTags);
  }

  async function loadPdfPageTo3D(pg, name, tagRanges = null) {
    const v0 = pg.getViewport({ scale: 1 });
    const vp = pg.getViewport({ scale: 2400 / Math.max(v0.width, v0.height) });
    const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: x, viewport: vp }).promise;
    const pdfTags = await extractPdfTagsFor3D(pg, vp, tagRanges);
    loadImageCanvas(c, name, pdfTags);
  }

  function loadImageCanvas(canvas, name, pdfTags = []) {
    autoTagLinks = [];
    const max = 1600, sc = Math.min(1, max / Math.max(canvas.width, canvas.height));
    const W = Math.round(canvas.width * sc), H = Math.round(canvas.height * sc);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.drawImage(canvas, 0, 0, W, H);
    const ts = Math.min(1, 4096 / Math.max(canvas.width, canvas.height));
    const tc = document.createElement('canvas'); tc.width = Math.round(canvas.width * ts); tc.height = Math.round(canvas.height * ts);
    const tx = tc.getContext('2d'); tx.fillStyle = '#fff'; tx.fillRect(0, 0, tc.width, tc.height); tx.drawImage(canvas, 0, 0, tc.width, tc.height);
    const tex = new THREE.CanvasTexture(tc);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = R.capabilities.getMaxAnisotropy();
    S = { layers: [], segs: [], mode: 'img', unit: 1, img: { W, H }, tex, name, items: [], names: [], segName: new Map(), showItems: true };
    const d = x.getImageData(0, 0, W, H).data, gi = {};
    // Classifica APENAS tubulações coloridas (ignora preto/cinza de arquitetura/carimbo para não gerar blocos cinzas feios!)
    const grp = (r, g, b) => {
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx - mn;
      if (sat < 55 || mx < 65) return null; // Ignora preto, cinza e fundo branco
      let h;
      if (mx === r) h = ((g - b) / sat + 6) % 6;
      else if (mx === g) h = (b - r) / sat + 2;
      else h = (r - g) / sat + 4;
      const deg = (h * 60 + 360) % 360;
      if (deg >= 270 || deg < 25) return 'rag'; // Magenta / Rosa / Vermelho = RAG Retorno
      if (deg >= 175 && deg < 270) return 'aag'; // Azul / Ciano = AAG Alimentação
      if (deg >= 80 && deg < 175) return 'ramal'; // Verde = Ramais / Tubulação
      return null;
    };
    const lay = k => {
      if (gi[k] == null) {
        gi[k] = S.layers.length;
        let L;
        if (k === 'rag') {
          L = mkLayer('Tubulação RAG (Retorno)', 0xdb2777, 'tubo');
          L.base = 2.95; L.h = 0.22; L.w = 0.22; L.disc = 'P';
        } else if (k === 'aag') {
          L = mkLayer('Tubulação AAG (Alimentação)', 0x0284c7, 'tubo');
          L.base = 2.55; L.h = 0.22; L.w = 0.22; L.disc = 'P';
        } else {
          L = mkLayer('Tubulação Ramal', 0x10b981, 'tubo');
          L.base = 2.25; L.h = 0.16; L.w = 0.16; L.disc = 'P';
        }
        S.layers.push(L);
      }
      return gi[k];
    };
    const G = new Array(W * H);
    for (let i = 0; i < W * H; i++) G[i] = grp(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    const minL = Math.max(12, Math.round(Math.max(W, H) / 115));
    function scan(nA, nB, at, hz) {
      const open = new Map();
      const close = o => {
        const t = Math.min(10, Math.max(3, o.n)), cc = (o.b0 + o.b1) / 2;
        if (hz) S.segs.push([o.a0, H - cc, o.a1, H - cc, lay(o.g), t]);
        else S.segs.push([cc, H - o.a0, cc, H - o.a1, lay(o.g), t]);
      };
      for (let b = 0; b < nB; b++) {
        let run = null, r0 = 0;
        const seen = new Set();
        for (let a = 0; a <= nA; a++) {
          const g = a < nA ? G[at(a, b)] : null;
          if (g !== run) {
            if (run && a - r0 >= minL) {
              const key = run + '|' + (r0 >> 1) + '|' + (a >> 1), o = open.get(key);
              if (o && o.b1 === b - 1) { o.b1 = b; o.n++; }
              else { if (o) close(o); open.set(key, { g: run, a0: r0, a1: a, b0: b, b1: b, n: 1 }); }
              seen.add(key);
            }
            run = g; r0 = a;
          }
        }
        for (const [k, o] of open) if (!seen.has(k)) { close(o); open.delete(k); }
      }
      for (const o of open.values()) close(o);
    }
    scan(W, H, (a, b) => b * W + a, true);
    scan(H, W, (a, b) => a * W + b, false);
    if ($('p3dImgOpt')) $('p3dImgOpt').hidden = false;
    if ($('p3dUnitOpt')) $('p3dUnitOpt').hidden = true;
    S.unit = (+($('p3dImgW')?.value) || 55) / W;
    B = { cx: W / 2, cy: H / 2, d: Math.max(W, H), w: W, hh: H };
    buildAutoTagLinksFromPdfTags(pdfTags);
    finishLoad(autoTagLinks.length
      ? `Planta 3D pronta com ${autoTagLinks.length} TAGs no 3D! Ative "🎨 Marcar no 3D" para colorir direto nos tubos/TAGs.`
      : 'Planta 3D carregada.');
  }

  let lastExportableData = null;
  const uploadedPlantsCache = new Map(); // id -> { id, dh, label, data }

  function registerUploadedPlant(id, label, data, dh = 'DH 04') {
    uploadedPlantsCache.set(id, { id, dh, label, data });
    if (!PLANTS.some(p => p.id === id)) {
      PLANTS.push({ id, dh, level: 'custom', label: '📂 ' + label, type: 'memory' });
    }
    const sel = $('p3dPlantSelect');
    if (sel) {
      let opt = sel.querySelector(`option[value="${CSS.escape(id)}"]`);
      if (!opt) {
        opt = document.createElement('option');
        opt.value = id;
        sel.appendChild(opt);
      }
      opt.textContent = '📂 ' + label;
      sel.value = id;
    }
  }

  async function handleFileUpload(fileOrFiles) {
    const files = (fileOrFiles instanceof FileList || Array.isArray(fileOrFiles))
      ? Array.from(fileOrFiles)
      : (fileOrFiles ? [fileOrFiles] : []);
    if (!files.length) return;
    const dwgFiles = files.filter(f => f.name.toLowerCase().endsWith('.dwg'));
    const file = files[0];
    const n = file.name.toLowerCase();
    setBusy('Lendo ' + (dwgFiles.length > 1 ? `${dwgFiles.length} arquivos DWG` : file.name) + '…');
    await new Promise(r => setTimeout(r, 30));
    try {
      if (dwgFiles.length) {
        const mod = await import('./dwg-converter.js?v=2');
        const converted = await mod.convertDwgFilesTo3D(dwgFiles, msg => setBusy(msg));
        activePlantId = 'custom-' + dwgFiles[0].name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const dhGuess = /04\b|1\.04|3\.04/i.test(dwgFiles[0].name) ? 'DH 04' : (/07\b|1\.07|3\.07/i.test(dwgFiles[0].name) ? 'DH 07' : sideDh);
        registerUploadedPlant(activePlantId, converted.name || dwgFiles[0].name, converted, dhGuess);
        sideDh = dhGuess;
        lastExportableData = converted;
        if ($('p3dSaveJson')) $('p3dSaveJson').hidden = false;
        loadProjectData(converted);
        setMsg(`DWG adicionado à lista e aberto em 3D! (${converted.segs.length.toLocaleString('pt-BR')} trechos · ${converted.items.length} comp. · ${converted.tags.length} TAGs).`);
        return;
      }
      if (n.endsWith('.json')) {
        const parsed = JSON.parse(await file.text());
        activePlantId = 'custom-' + n.replace(/[^a-z0-9]+/g, '-');
        registerUploadedPlant(activePlantId, parsed.name || file.name, parsed, sideDh);
        lastExportableData = parsed;
        if ($('p3dSaveJson')) $('p3dSaveJson').hidden = false;
        loadProjectData(parsed);
      } else if (n.endsWith('.dxf')) {
        activePlantId = 'custom-' + n.replace(/[^a-z0-9]+/g, '-');
        lastExportableData = null;
        if ($('p3dSaveJson')) $('p3dSaveJson').hidden = true;
        loadDXF(await file.text(), file.name);
      } else if (n.endsWith('.pdf')) {
        if (!window.pdfjsLib) throw new Error('Leitor de PDF não disponível.');
        const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
        const pg = await pdf.getPage(1);
        activePlantId = 'custom-' + n.replace(/[^a-z0-9]+/g, '-');
        lastExportableData = null;
        if ($('p3dSaveJson')) $('p3dSaveJson').hidden = true;
        await loadPdfPageTo3D(pg, file.name, null);
      } else {
        const im = new Image();
        im.src = URL.createObjectURL(file);
        await im.decode();
        const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
        c.getContext('2d').drawImage(im, 0, 0);
        activePlantId = 'custom-' + n.replace(/[^a-z0-9]+/g, '-');
        lastExportableData = null;
        if ($('p3dSaveJson')) $('p3dSaveJson').hidden = true;
        loadImageCanvas(c, file.name);
      }
    } catch (e) {
      setMsg('⚠ ' + (e.message || e));
    } finally {
      setBusy('');
    }
  }

  async function loadBuiltInPlant(plantId) {
    const plant = PLANTS.find(p => p.id === plantId) || PLANTS[0];
    activePlantId = plant.id;
    sideDh = plant.dh;
    localStorage.setItem(ACTIVE_PLANT_KEY, plant.id);
    setBusy(`Carregando ${plant.label}…`);
    try {
      if (plant.type === 'memory' && uploadedPlantsCache.has(plant.id)) {
        const entry = uploadedPlantsCache.get(plant.id);
        lastExportableData = entry.data;
        if ($('p3dSaveJson')) $('p3dSaveJson').hidden = false;
        loadProjectData(entry.data);
        return;
      }
      if (plant.type === 'pdf-composite') {
        if (!window.pdfjsLib) throw new Error('Leitor de PDF (pdf.js) não disponível.');
        await loadCompositePdfPlant(plant);
      } else if (plant.type === 'pdf-crop') {
        if (!window.pdfjsLib) throw new Error('Leitor de PDF (pdf.js) não disponível.');
        const res = await renderCroppedPdfRegion(plant.url, plant.crop, plant.tagRanges || null, 2200);
        loadImageCanvas(res.canvas, plant.label, res.tags);
      } else if (plant.type === 'pdf') {
        if (!window.pdfjsLib) throw new Error('Leitor de PDF (pdf.js) não disponível.');
        const pdf = await window.pdfjsLib.getDocument(plant.url).promise;
        const pg = await pdf.getPage(1);
        await loadPdfPageTo3D(pg, plant.label, plant.tagRanges || null);
      } else {
        let resp = null;
        const absUrl = new URL(plant.url, window.location.href).href;
        if (typeof caches !== 'undefined') {
          try {
            const pCache = await caches.open('datacenter-omnia-projetos-v2');
            resp = await pCache.match(absUrl) || await caches.match(absUrl);
          } catch (_) { }
        }
        if (!resp) {
          resp = await fetch(absUrl);
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          if (typeof caches !== 'undefined' && resp.status === 200) {
            caches.open('datacenter-omnia-projetos-v2').then(c => c.put(absUrl, resp.clone())).catch(() => { });
          }
        }
        const data = await resp.json();
        loadProjectData(data);
      }
    } catch (e) {
      setMsg('⚠ Não foi possível carregar a planta do servidor: ' + (e.message || e));
    } finally {
      setBusy('');
    }
  }

  /* ================= Inicialização do Motor Three.js ================= */
  function initThreeEngine() {
    const view = $('p3dView');
    if (!view) return;

    MAT = {};
    IM = {};
    disposables = [];
    pick = [];

    R = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    R.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    R.setClearColor(0, 0);
    R.outputEncoding = THREE.sRGBEncoding;
    R.toneMapping = THREE.ACESFilmicToneMapping;
    R.toneMappingExposure = 0.85;
    R.shadowMap.enabled = true;
    R.shadowMap.type = THREE.PCFSoftShadowMap;
    view.prepend(R.domElement);

    scene = new THREE.Scene();
    if (THREE.RoomEnvironment) {
      const pm = new THREE.PMREMGenerator(R);
      scene.environment = pm.fromScene(new THREE.RoomEnvironment(), 0.04).texture;
    }

    cam = new THREE.PerspectiveCamera(45, 1, 0.05, 5000);
    ctl = new THREE.OrbitControls(cam, R.domElement);
    ctl.enableDamping = true;
    ctl.dampingFactor = 0.12;
    ctl.enableZoom = true;
    ctl.zoomSpeed = 1.35;
    ctl.minDistance = 0.25;
    ctl.maxDistance = 600;
    ctl.screenSpacePanning = true;
    ctl.maxPolarAngle = Math.PI * 0.495;
    R.domElement.addEventListener('wheel', e => { e.preventDefault(); }, { passive: false });

    const setNav = pan => {
      ctl.mouseButtons = {
        LEFT: pan ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.PAN,
        RIGHT: pan ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN
      };
      ctl.touches = {
        ONE: pan ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN
      };
    };
    setNav(panMode);

    scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa0a6, 0.4));
    sun = new THREE.DirectionalLight(0xfff3e0, 1.25);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    scene.add(sun, sun.target);
    const fill = new THREE.DirectionalLight(0xdbe8ff, 0.25);
    fill.position.set(-1, 0.6, -0.8);
    scene.add(fill);

    group = new THREE.Group();
    hl = new THREE.Group();
    meas = new THREE.Group();
    scene.add(group, hl, meas);

    boxGeo = new THREE.BoxGeometry(1, 1, 1);
    ballGeo = new THREE.SphereGeometry(0.5, 12, 8);
    markGeo = new THREE.SphereGeometry(1, 16, 12);
    cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 20); cylGeo.rotateZ(Math.PI / 2);
    cylLoGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 7); cylLoGeo.rotateZ(Math.PI / 2);
    rodGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 6);
    cylX = new THREE.CylinderGeometry(0.5, 0.5, 1, 22); cylX.rotateZ(Math.PI / 2);
    cylY = new THREE.CylinderGeometry(0.5, 0.5, 1, 16);
    cylZ = new THREE.CylinderGeometry(0.5, 0.5, 1, 22); cylZ.rotateX(Math.PI / 2);
    hexX = new THREE.CylinderGeometry(0.5, 0.5, 1, 6); hexX.rotateZ(Math.PI / 2);
    sphGeo = new THREE.SphereGeometry(0.5, 20, 14);
    BOXEDGE = Array.from(new THREE.EdgesGeometry(boxGeo).attributes.position.array);

    EDGEMAT = new THREE.LineBasicMaterial({ color: 0x2b333d, transparent: true, opacity: 0.55 });
    PLANMAT = new THREE.LineBasicMaterial({ color: 0x3a434e, transparent: true, opacity: 0.8 });
    HLMAT = new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.48, depthTest: false });
    HLE = new THREE.LineBasicMaterial({ color: 0xff5a00, depthTest: false });

    clip = [
      new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e9),
      new THREE.Plane(new THREE.Vector3(1, 0, 0), 1e9),
      new THREE.Plane(new THREE.Vector3(-1, 0, 0), 1e9),
      new THREE.Plane(new THREE.Vector3(0, 0, -1), 1e9),
      new THREE.Plane(new THREE.Vector3(0, 0, 1), 1e9)
    ];
    R.clippingPlanes = clip;

    ray = new THREE.Raycaster();
    ndc = new THREE.Vector2();
    v3 = new THREE.Vector3();

    rub = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineDashedMaterial({ color: 0xff5a00, dashSize: 0.15, gapSize: 0.08, depthTest: false })
    );
    rub.renderOrder = 12;
    rub.visible = false;
    rub.frustumCulled = false;
    scene.add(rub);

    ro = new ResizeObserver(() => {
      if (!view || !R || !cam) return;
      const w = Math.max(view.clientWidth, 100), h = Math.max(view.clientHeight, 100);
      R.setSize(w, h, false);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    });
    ro.observe(view);

    const hitAt = e => {
      const r = R.domElement.getBoundingClientRect();
      ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
      ray.setFromCamera(ndc, cam);
      const hs = ray.intersectObjects(pick.concat(floor ? floor.children.filter(o => o.isMesh) : []), false).filter(h => inCut(h.point));
      return hs[0] || null;
    };

    let down = null;
    R.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
    R.domElement.addEventListener('pointerup', e => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      if (M.on) {
        let sn = snapAt(e.clientX, e.clientY);
        if (!sn) return;
        if (M.a && ($('p3dOrto')?.checked || e.shiftKey)) sn = { p: applyOrto(sn.p, true), t: sn.t };
        SNAP = sn;
        showSnap(sn);
        addMeasurePoint(sn);
        return;
      }

      const h = hitAt(e);
      if (h && h.object.userData.ids && h.instanceId != null) {
        const rawId = h.object.userData.ids[h.instanceId];
        const kind = rawId < 0 ? 'item' : 'seg';
        const idx = rawId < 0 ? (-rawId - 1) : rawId;

        // 1. Modo Vincular ativo: adiciona/remove este trecho no spool selecionado
        if (linkMode && activeTarget) {
          toggleEntityInActiveTarget(kind, idx);
          return;
        }

        const existingLink = kind === 'seg' ? segLinkIndex.get(idx) : itemLinkIndex.get(idx);

        // 2. Modo Marcar Direto no 3D ativo: aplica status imediatamente (cadastra TAG automaticamente se necessário)
        if (markMode) {
          if (existingLink) {
            const tagText = existingLink.tag || existingLink.tagKey || existingLink.targetId;
            const resolved = resolveTargetForLink(existingLink) || ensureSpoolForTag3D(tagText, existingLink.dh || getPlantDh(), existingLink.sector || '');
            highlightEntities(existingLink.segIds, existingLink.itemIds);
            if (resolved) {
              applyStatusToTarget(existingLink.targetType, resolved.id, markStatus);
            }
            showLinkedTargetCard(existingLink);
          } else {
            if (kind === 'seg') highlightEntities([idx], []);
            else highlightEntities([], [idx]);
            openQuickLinkModal(kind, idx, kind === 'item' && S.items[idx]?.[0] === 'suporte' ? 'support' : 'spool');
          }
          return;
        }

        // 3. Seleção normal: mostra ficha do spool vinculado ou ficha técnica da peça
        if (existingLink) {
          const resolved = resolveTargetForLink(existingLink);
          activeTarget = {
            targetType: existingLink.targetType,
            targetId: resolved ? resolved.id : (existingLink.tagKey || existingLink.targetId),
            tag: resolved ? resolved.number : (existingLink.tag || existingLink.tagKey)
          };
          highlightEntities(existingLink.segIds, existingLink.itemIds);
          showLinkedTargetCard(existingLink);
          renderSpoolsSideList();
        } else if (kind === 'item') {
          highlightEntities([], [idx]);
          showUnlinkedItemCard(idx);
        } else {
          highlightEntities([idx], []);
          showUnlinkedSegCard(idx);
        }
      } else {
        hl.clear();
        pulse = null;
        if ($('p3dInfo')) $('p3dInfo').hidden = true;
      }
    });

    const liveSnap = () => {
      rafSnap = 0;
      if (!M.on || !lastEv) return;
      const e = lastEv;
      let s = snapAt(e.clientX, e.clientY);
      if (s && M.a) {
        const on = $('p3dOrto')?.checked || e.shiftKey;
        const q = applyOrto(s.p, on);
        if (on) s = { p: q, t: s.t, o: 1 };
      }
      SNAP = s;
      showSnap(s);
      if (M.a && s) {
        const g = rub.geometry.attributes.position;
        g.setXYZ(0, M.a.x, M.a.y, M.a.z);
        g.setXYZ(1, s.p.x, s.p.y, s.p.z);
        g.needsUpdate = true;
        rub.computeLineDistances();
        rub.visible = true;
        writeMeasureRes(M.a, s.p, true);
      }
    };
    R.domElement.addEventListener('pointermove', e => {
      if (!M.on || e.buttons) return;
      lastEv = e;
      if (!rafSnap) rafSnap = requestAnimationFrame(liveSnap);
    });
    R.domElement.addEventListener('pointerleave', () => {
      if ($('p3dSnapg')) $('p3dSnapg').hidden = true;
    });

    // Botão Pan precisa acessar setNav
    const bpan = $('p3dBpan');
    if (bpan) {
      bpan.onclick = () => {
        panMode = !panMode;
        setNav(panMode);
        updateToolbarStates();
        setMsg(panMode ? 'Mover: arraste com o botão esquerdo (ou 1 dedo).' : 'Girar: arraste com o botão esquerdo.');
      };
    }

    const loop = t => {
      if (!mounted) return;
      animId = requestAnimationFrame(loop);
      ctl.update();
      if (pulse) {
        const sc = 1 + 0.25 * Math.sin(t / 180);
        pulse.scale.setScalar(sc);
      }
      if (M.on || M.list.length) placeMeasureLabels();
      if (showTagLabels && tagLabelNodes.length) placeTagLabels();
      R.render(scene, cam);
    };
    animId = requestAnimationFrame(loop);
  }

  function bindUIEvents() {
    rootEl.querySelectorAll('[data-p3d-v]').forEach(b => { b.onclick = () => fitCamera(b.dataset.p3dV); });
    if ($('p3dBfit')) $('p3dBfit').onclick = () => fitCamera('iso');
    if ($('p3dBxr')) $('p3dBxr').onclick = () => { xray = !xray; updateToolbarStates(); buildSceneGeometry(); };

    if ($('p3dBcut')) {
      $('p3dBcut').onclick = () => {
        if (M.on) toggleMeasureMode();
        const cutEl = $('p3dCut');
        cutEl.hidden = !cutEl.hidden;
        updateToolbarStates();
        applyCut();
      };
    }
    ['p3dCh', 'p3dCx0', 'p3dCx1', 'p3dCy0', 'p3dCy1'].forEach(id => {
      const el = $(id);
      if (el) el.oninput = applyCut;
    });
    if ($('p3dCutReset')) {
      $('p3dCutReset').onclick = () => {
        $('p3dCh').value = 1000; $('p3dCx0').value = 0; $('p3dCx1').value = 1000;
        $('p3dCy0').value = 0; $('p3dCy1').value = 1000;
        applyCut();
      };
    }

    if ($('p3dBmeas')) $('p3dBmeas').onclick = toggleMeasureMode;
    if ($('p3dMclear')) $('p3dMclear').onclick = clearMeasures;
    rootEl.querySelectorAll('[data-sn]').forEach(c => {
      c.onchange = () => { SNON[c.dataset.sn] = c.checked ? 1 : 0; };
    });

    if ($('p3dBstatus')) {
      $('p3dBstatus').onclick = () => {
        colorByStatus = !colorByStatus;
        updateToolbarStates();
        buildSceneGeometry();
        setMsg(colorByStatus ? 'Coloração por status dos spools ativada.' : 'Cores originais das camadas ativadas.');
      };
    }

    if ($('p3dBtags')) {
      $('p3dBtags').onclick = () => {
        showTagLabels = !showTagLabels;
        updateToolbarStates();
        rebuildTagLabels();
      };
    }

    if ($('p3dBclosures')) {
      $('p3dBclosures').onclick = () => {
        showMachineClosures = !showMachineClosures;
        updateToolbarStates();
        buildSceneGeometry();
        setMsg(showMachineClosures
          ? `Fechamentos 3D das máquinas ativados (${machineClosurePoints.length} máquinas conectadas).`
          : 'Fechamentos 3D das máquinas ocultados.');
      };
    }

    if ($('p3dBfocusClosure')) {
      $('p3dBfocusClosure').onclick = () => {
        if (!showMachineClosures) {
          showMachineClosures = true;
          updateToolbarStates();
          buildSceneGeometry();
        }
        focusNextMachineClosure();
      };
    }

    if ($('p3dFullscreen')) {
      $('p3dFullscreen').onclick = () => {
        isFullscreen = !isFullscreen;
        document.body.classList.toggle('p3d-no-scroll', isFullscreen);
        updateToolbarStates();
        setTimeout(() => {
          const view = $('p3dView');
          if (view && R && cam) {
            const w = Math.max(view.clientWidth, 100), h = Math.max(view.clientHeight, 100);
            R.setSize(w, h, false);
            cam.aspect = w / h;
            cam.updateProjectionMatrix();
          }
        }, 40);
      };
    }

    if ($('p3dTogglePanel')) {
      $('p3dTogglePanel').onclick = () => {
        panelCollapsed = !panelCollapsed;
        updateToolbarStates();
        setTimeout(() => {
          const view = $('p3dView');
          if (view && R && cam) {
            const w = Math.max(view.clientWidth, 100), h = Math.max(view.clientHeight, 100);
            R.setSize(w, h, false);
            cam.aspect = w / h;
            cam.updateProjectionMatrix();
          }
        }, 40);
      };
    }

    if ($('p3dBonlyLinked')) {
      $('p3dBonlyLinked').onclick = () => {
        onlyLinked = !onlyLinked;
        updateToolbarStates();
        buildSceneGeometry();
      };
    }

    if ($('p3dBmark')) {
      $('p3dBmark').onclick = () => {
        markMode = !markMode;
        if (markMode) {
          linkMode = false;
          if (M.on) toggleMeasureMode();
          colorByStatus = true;
          buildSceneGeometry();
          const st = STATUS_META[markStatus];
          setMsg(`Modo Marcar no 3D ativo (${st.icon} ${st.label}): clique em qualquer tubo vinculado para marcar.`);
        } else {
          setMsg('Modo Marcar no 3D desativado.');
        }
        updateToolbarStates();
        renderSpoolsSideList();
      };
    }

    rootEl.querySelectorAll('[data-mark-st]').forEach(btn => {
      btn.onclick = () => {
        markStatus = btn.dataset.markSt;
        rootEl.querySelectorAll('[data-mark-st]').forEach(b => b.classList.toggle('on', b.dataset.markSt === markStatus));
        const st = STATUS_META[markStatus];
        setMsg(`Pincel 3D: ${st.icon} ${st.label}. Clique nos tubos vinculados para aplicar.`);
      };
    });

    // Abas do painel lateral
    rootEl.querySelectorAll('[data-p3d-tab]').forEach(btn => {
      btn.onclick = () => {
        uiTab = btn.dataset.p3dTab;
        rootEl.querySelectorAll('[data-p3d-tab]').forEach(b => b.classList.toggle('active', b.dataset.p3dTab === uiTab));
        rootEl.querySelectorAll('[data-p3d-pane]').forEach(p => { p.hidden = p.dataset.p3dPane !== uiTab; });
      };
    });

    // Filtros da aba Spools
    if ($('p3dSideKind')) $('p3dSideKind').onchange = e => { sideKind = e.target.value; renderSpoolsSideList(); };
    if ($('p3dSideDh')) $('p3dSideDh').onchange = e => { sideDh = e.target.value; renderSpoolsSideList(); };
    if ($('p3dSideStatus')) $('p3dSideStatus').onchange = e => { sideStatus = e.target.value; renderSpoolsSideList(); };
    if ($('p3dSideLink')) $('p3dSideLink').onchange = e => { sideLinkFilter = e.target.value; renderSpoolsSideList(); };
    if ($('p3dSideSearch')) $('p3dSideSearch').oninput = e => { sideSearch = e.target.value; renderSpoolsSideList(); };

    // Seletor de planta & upload
    if ($('p3dPlantSelect')) {
      $('p3dPlantSelect').onchange = e => loadBuiltInPlant(e.target.value);
    }
    if ($('p3dQuickTerreo')) {
      $('p3dQuickTerreo').onclick = () => {
        if ($('p3dPlantSelect')) $('p3dPlantSelect').value = 'dh-07';
        loadBuiltInPlant('dh-07');
      };
    }
    if ($('p3dQuickCob')) {
      $('p3dQuickCob').onclick = () => {
        if ($('p3dPlantSelect')) $('p3dPlantSelect').value = 'dh-04-cobertura';
        loadBuiltInPlant('dh-04-cobertura');
      };
    }
    if ($('p3dOpenFile')) $('p3dOpenFile').onclick = () => $('p3dFile')?.click();
    if ($('p3dSaveJson')) {
      $('p3dSaveJson').onclick = () => {
        if (!lastExportableData) return;
        const blob = new Blob([JSON.stringify(lastExportableData)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = (lastExportableData.name || 'planta-3d').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      };
    }
    if ($('p3dFile')) {
      $('p3dFile').onchange = e => {
        if (e.target.files?.length) handleFileUpload(e.target.files);
        e.target.value = '';
      };
    }

    const view = $('p3dView');
    if (view) {
      ['dragenter', 'dragover'].forEach(t => view.addEventListener(t, e => { e.preventDefault(); view.classList.add('over'); }));
      ['dragleave', 'drop'].forEach(t => view.addEventListener(t, e => { e.preventDefault(); view.classList.remove('over'); }));
      view.addEventListener('drop', e => {
        e.preventDefault();
        if (e.dataTransfer?.files?.length) handleFileUpload(e.dataTransfer.files);
      });
    }

    // Disciplinas, Camadas e Interferências
    if ($('p3dDisc')) {
      $('p3dDisc').addEventListener('click', e => {
        const b = e.target.closest('.p3d-chip');
        if (!b) return;
        const d = b.dataset.d;
        if (d === '_items') { S.showItems = S.showItems === false; renderDiscs(); buildSceneGeometry(); return; }
        const on = S.layers.some(L => L.disc === d && L.vis && L.kind !== 'anot');
        S.layers.forEach(L => { if (L.disc === d && L.kind !== 'anot') L.vis = !on; });
        renderLayersPanel();
        buildSceneGeometry();
      });
    }

    if ($('p3dLayerSearch')) $('p3dLayerSearch').oninput = renderLayersPanel;
    if ($('p3dLayers')) {
      $('p3dLayers').addEventListener('change', e => {
        const t = e.target;
        if (t.dataset.v != null && t.type === 'checkbox') S.layers[+t.dataset.v].vis = t.checked;
        else if (t.dataset.k) {
          const L = S.layers[+t.dataset.k], K = KINDS[t.value];
          L.kind = t.value;
          [, L.base, L.h, L.w] = K;
          L.vis = t.value !== 'anot';
          renderLayersPanel();
        } else if (t.dataset.f) {
          S.layers[+t.dataset.i][t.dataset.f] = Math.max(0, +t.value || 0);
        }
        hl.clear();
        if ($('p3dInfo')) $('p3dInfo').hidden = true;
        buildSceneGeometry();
      });
      $('p3dLayers').addEventListener('click', e => { if (e.target.matches('input[type=checkbox]')) e.stopPropagation(); });
    }
    if ($('p3dShowAll')) {
      $('p3dShowAll').onclick = () => {
        S.layers.forEach(L => { L.vis = L.kind !== 'anot'; });
        renderLayersPanel();
        buildSceneGeometry();
      };
    }

    if ($('p3dClist')) {
      $('p3dClist').addEventListener('click', e => {
        const b = e.target.closest('.p3d-cl');
        if (!b) return;
        const lk = b.dataset.k, list = CL.filter(c => c.lk === lk);
        const n = +(b.dataset.i || 0), c = list[n % list.length];
        b.dataset.i = n + 1;
        const p = new THREE.Vector3(wx(c.x), c.z, wz(c.y));
        ctl.target.copy(p);
        cam.position.set(p.x + 3.5, p.y + 2.6, p.z + 3.5);
        highlightEntities([c.i, c.j], [], p);
        setMsg(`${lk}: ocorrência ${(n % list.length) + 1} de ${list.length}, altura ${nf(c.z, 2)} m.`);
      });
    }

    if ($('p3dCopyClashes')) {
      $('p3dCopyClashes').onclick = async () => {
        const txt = ['Camada A;Camada B;Tipo;X (m);Y (m);Altura (m)']
          .concat(CL.map(c => {
            const [a, b] = c.lk.split(' × ');
            return [a, b, c.pen ? 'Passagem por parede' : 'Cruzamento', nf(wx(c.x) + B.w * S.unit / 2, 2), nf(-wz(c.y) + B.hh * S.unit / 2, 2), nf(c.z, 2)].join(';');
          })).join('\n');
        try {
          await navigator.clipboard.writeText(txt);
          setMsg(`Relatório copiado (${CL.length} linhas).`);
        } catch (err) {
          setMsg('Navegador bloqueou a cópia automática.');
        }
      };
    }

    if ($('p3dUnit')) $('p3dUnit').onchange = () => { S.unit = +$('p3dUnit').value; buildSceneGeometry(); fitCamera('iso'); };
    if ($('p3dImgW')) $('p3dImgW').onchange = () => { if (S.img) { S.unit = (+$('p3dImgW').value || 40) / S.img.W; buildSceneGeometry(); fitCamera('iso'); } };

    keyHandler = e => {
      if (!mounted || !document.getElementById('planta3dShell')) return;
      if (e.target && e.target.matches && e.target.matches('input,select,textarea')) return;
      if (e.key === 'Escape') {
        hl.clear();
        pulse = null;
        if ($('p3dInfo')) $('p3dInfo').hidden = true;
        if (linkMode) { linkMode = false; updateToolbarStates(); renderSpoolsSideList(); }
        else if (markMode) { markMode = false; updateToolbarStates(); }
        else if (M.on && M.a) { M.a = null; rub.visible = false; setMsg('Ponto cancelado.'); }
        else if (M.on) toggleMeasureMode();
        else if (isFullscreen) { isFullscreen = false; document.body.classList.remove('p3d-no-scroll'); updateToolbarStates(); }
      } else if (e.key === 'F8' && M.on) {
        e.preventDefault();
        const o = $('p3dOrto');
        if (o) { o.checked = !o.checked; setMsg('Orto ' + (o.checked ? 'ligado' : 'desligado')); }
      } else if (e.key === 'f' || e.key === 'F') {
        fitCamera('iso');
      }
    };
    window.addEventListener('keydown', keyHandler);
  }

  function focusTargetNow(targetType, targetId) {
    sideKind = targetType;
    if ($('p3dSideKind')) $('p3dSideKind').value = targetType;
    const item = findTarget(targetType, targetId);
    if (item) {
      sideDh = getTargetDh(item) || sideDh;
    }
    activeTarget = { targetType, targetId };
    uiTab = 'spools';
    rootEl?.querySelectorAll('[data-p3d-tab]').forEach(b => b.classList.toggle('active', b.dataset.p3dTab === 'spools'));
    rootEl?.querySelectorAll('[data-p3d-pane]').forEach(p => { p.hidden = p.dataset.p3dPane !== 'spools'; });

    const link = getLinkForTarget(activePlantId, targetType, targetId);
    if (link) {
      flyToLink(link);
      showLinkedTargetCard(link);
    } else {
      startLinkingTarget(targetType, targetId);
    }
    renderSpoolsSideList();
  }

  /* ================= API Pública ================= */
  function unmount() {
    mounted = false;
    isFullscreen = false;
    document.body.classList.remove('p3d-no-scroll');
    clearTagLabels();
    if (animId) { cancelAnimationFrame(animId); animId = 0; }
    if (ro) { ro.disconnect(); ro = null; }
    if (keyHandler) { window.removeEventListener('keydown', keyHandler); keyHandler = null; }
    if (R) {
      try { R.dispose(); } catch (e) { }
      R = null;
    }
    rootEl = null;
  }

  async function mount(containerEl) {
    if (!containerEl) return;
    unmount();

    const plant = PLANTS.find(p => p.id === activePlantId) || PLANTS[0];
    sideDh = plant.dh;

    containerEl.innerHTML = `
      <div id="planta3dShell" class="p3d-shell">
        <div class="p3d-topbar">
          <div class="p3d-top-left">
            <button type="button" class="p3d-top-btn" id="p3dQuickTerreo" title="Alternar Vista de Baixo (Térreo DH 07 / DH 04)">⬇️ De Baixo (Térreo)</button>
            <button type="button" class="p3d-top-btn" id="p3dQuickCob" title="Abrir Vista de Cima (Cobertura Unificada DH 04)">⬆️ De Cima (Cobertura)</button>
            <select id="p3dPlantSelect" class="p3d-select" aria-label="Selecionar planta 3D">
              ${PLANTS.map(p => `<option value="${escHtml(p.id)}" ${p.id === plant.id ? 'selected' : ''}>${escHtml(p.label)}</option>`).join('')}
            </select>
            <span id="p3dProj" class="p3d-proj">Carregando planta 3D…</span>
          </div>
          <div class="p3d-top-right">
            <button type="button" class="p3d-top-btn" id="p3dTogglePanel" title="Expandir ou recolher o painel lateral">◀ Ocultar painel</button>
            <button type="button" class="p3d-top-btn primary" id="p3dFullscreen" title="Abrir a planta 3D em tela cheia">⛶ Tela cheia</button>
            <button type="button" class="p3d-top-btn" id="p3dSaveJson" hidden title="Baixar o modelo 3D convertido em arquivo JSON leve">💾 Baixar JSON 3D</button>
            <button type="button" class="p3d-top-btn" id="p3dOpenFile" title="Abrir 1 ou vários DWG, DXF, PDF ou JSON direto no 3D">📂 Abrir DWG / DXF / PDF / JSON</button>
            <input type="file" id="p3dFile" accept=".dwg,.dxf,.pdf,.json,.png,.jpg,.jpeg,.webp" multiple hidden>
          </div>
        </div>

        <div class="p3d-main">
          <section id="p3dView" class="p3d-view">
            <div class="p3d-bar">
              <div class="p3d-grp">
                <button type="button" data-p3d-v="iso" class="on">Iso</button>
                <button type="button" data-p3d-v="top">Topo</button>
                <button type="button" data-p3d-v="front">Frente</button>
                <button type="button" data-p3d-v="side">Lateral</button>
                <button type="button" id="p3dBfit">Centralizar</button>
              </div>
              <div class="p3d-grp">
                <button type="button" id="p3dBmark" title="Clicar no tubo/válvula 3D para marcar status direto">🎨 Marcar no 3D</button>
                <button type="button" id="p3dBstatus" class="on" title="Colorir tubos pelo status dos spools">Status</button>
                <button type="button" id="p3dBtags" class="on" title="Mostrar etiquetas com o número da TAG no 3D">🏷️ TAGs</button>
                <button type="button" id="p3dBclosures" class="on" title="Mostrar prumadas de fechamento AAG/RAG conectando nas máquinas">🔧 Fechamentos</button>
                <button type="button" id="p3dBfocusClosure" title="Focar câmera no fechamento de uma máquina">🎯 Ver Fechamento</button>
                <button type="button" id="p3dBonlyLinked" title="Mostrar apenas trechos vinculados a spools">Só vinculados</button>
              </div>
              <div class="p3d-grp">
                <button type="button" id="p3dBpan">Mover</button>
                <button type="button" id="p3dBxr">Raio-X</button>
                <button type="button" id="p3dBcut">Corte</button>
                <button type="button" id="p3dBmeas">Medir</button>
              </div>
            </div>

            <div id="p3dMarkBar" class="p3d-mark-bar" hidden>
              <span>Pincel de status (clique na peça 3D):</span>
              <button type="button" data-mark-st="installed" class="on">🟢 Instalado</button>
              <button type="button" data-mark-st="received">🟡 Recebido</button>
              <button type="button" data-mark-st="rejected">🔴 Reprovar</button>
              <button type="button" data-mark-st="returned">↩️ Devolver</button>
              <button type="button" data-mark-st="not-started">⚪ Pendente</button>
            </div>

            <div id="p3dCut" class="p3d-float" hidden>
              <b>Caixa de corte</b>
              <label>Altura<input type="range" id="p3dCh" min="0" max="1000" value="1000"><output id="p3dOch"></output></label>
              <label>Oeste<input type="range" id="p3dCx0" min="0" max="1000" value="0"><output id="p3dOcx0"></output></label>
              <label>Leste<input type="range" id="p3dCx1" min="0" max="1000" value="1000"><output id="p3dOcx1"></output></label>
              <label>Sul<input type="range" id="p3dCy0" min="0" max="1000" value="0"><output id="p3dOcy0"></output></label>
              <label>Norte<input type="range" id="p3dCy1" min="0" max="1000" value="1000"><output id="p3dOcy1"></output></label>
              <button type="button" class="p3d-mini" id="p3dCutReset">Restaurar</button>
            </div>

            <div id="p3dMpanel" class="p3d-float" hidden>
              <b>Medir (OSNAP)</b>
              <div id="p3dMres"></div>
              <div class="p3d-sn">
                <label><input type="checkbox" data-sn="end" checked>Extremidade</label>
                <label><input type="checkbox" data-sn="mid" checked>Ponto médio</label>
                <label><input type="checkbox" data-sn="int" checked>Interseção</label>
                <label><input type="checkbox" data-sn="axis" checked>Eixo tubo</label>
              </div>
              <label class="p3d-or"><input type="checkbox" id="p3dOrto">Orto (F8 ou Shift)</label>
              <button type="button" class="p3d-mini" id="p3dMclear">Limpar medidas</button>
            </div>

            <div id="p3dInfo" class="p3d-float p3d-info" hidden></div>
            <div id="p3dSnapg" class="p3d-snapg" hidden></div>
            <div id="p3dDrop" class="p3d-drop">Solte a planta (.json, .dxf, .pdf ou imagem)</div>
            <div id="p3dBusy" class="p3d-busy">Carregando motor 3D…</div>
            <div id="p3dMsg" class="p3d-msg">Iniciando visualizador 3D…</div>
          </section>

          <aside class="p3d-aside">
            <div class="p3d-tabs">
              <button type="button" class="active" data-p3d-tab="spools">🧵 Spools</button>
              <button type="button" data-p3d-tab="clashes">⚠️ Interferências <span id="p3dClashCount">0</span></button>
              <button type="button" data-p3d-tab="layers">📐 Camadas</button>
            </div>

            <div class="p3d-pane" data-p3d-pane="spools">
              <div id="p3dSpoolSummary" class="p3d-kpis"></div>
              <div id="p3dLinkBanner" class="p3d-link-banner" hidden></div>
              <div class="p3d-filters">
                <select id="p3dSideKind">
                  <option value="spool" selected>🧵 Spools</option>
                  <option value="support">🧰 Suportes</option>
                </select>
                <select id="p3dSideDh"></select>
                <select id="p3dSideStatus">
                  <option value="all">Todos status</option>
                  <option value="not-started">⚪ Pendente</option>
                  <option value="received">🟡 Recebido</option>
                  <option value="installed">🟢 Instalado</option>
                  <option value="rejected">🔴 Reprovado</option>
                  <option value="returned">↩️ Devolvido</option>
                </select>
                <select id="p3dSideLink">
                  <option value="all">Todos (3D)</option>
                  <option value="linked">📍 Vinculados</option>
                  <option value="unlinked">Sem vínculo</option>
                </select>
                <input type="search" id="p3dSideSearch" placeholder="Buscar TAG, setor ou diâmetro…" style="grid-column:1/-1;">
              </div>
              <div id="p3dSpoolList" class="p3d-sp-list"></div>
            </div>

            <div class="p3d-pane" data-p3d-pane="clashes" hidden>
              <div class="p3d-pane-head">
                <strong>Interferências MEP</strong>
                <button type="button" class="p3d-link-btn" id="p3dCopyClashes" hidden>Copiar Excel</button>
              </div>
              <div id="p3dCsum"></div>
              <div id="p3dClist"></div>
            </div>

            <div class="p3d-pane" data-p3d-pane="layers" hidden>
              <div class="p3d-pane-head"><strong>Disciplinas</strong></div>
              <div id="p3dDisc" class="p3d-chips"></div>
              <div class="p3d-pane-head" style="margin-top:12px;">
                <strong>Camadas</strong>
                <button type="button" class="p3d-link-btn" id="p3dShowAll">Mostrar todas</button>
              </div>
              <div id="p3dImgOpt" class="p3d-row" hidden><label>Largura real (m) <input type="number" id="p3dImgW" value="40" min="1" step="1"></label></div>
              <div id="p3dUnitOpt" class="p3d-row" hidden><label>Unidade <select id="p3dUnit"><option value="0.001">mm</option><option value="0.01">cm</option><option value="1">m</option></select></label></div>
              <input type="search" id="p3dLayerSearch" placeholder="Filtrar camadas…" style="margin-bottom:8px;">
              <div id="p3dLayers"></div>
            </div>
          </aside>
        </div>
      </div>
    `;

    rootEl = document.getElementById('planta3dShell');
    mounted = true;
    setBusy('Carregando motor 3D…');

    try {
      await ensureLibs();
      if (!mounted) return;
      initThreeEngine();
      bindUIEvents();
      updateToolbarStates();
      if (!linksLoadedRemote) {
        pullLinksRemote().then(() => {
          if (mounted) {
            buildSceneGeometry();
            renderSpoolsSideList();
          }
        });
      }
      await loadBuiltInPlant(plant.id);
    } catch (err) {
      setBusy('');
      setMsg('⚠ ' + (err.message || 'Não foi possível iniciar o motor 3D. Verifique sua conexão.'));
    }
  }

  function refreshFromSpools() {
    if (!mounted || !document.getElementById('planta3dShell')) return;
    buildSceneGeometry();
    renderSpoolsSideList();
    if (activeTarget) {
      const link = getLinkForTarget(activePlantId, activeTarget.targetType, activeTarget.targetId);
      if (link && $('p3dInfo') && !$('p3dInfo').hidden) {
        showLinkedTargetCard(link);
      }
    }
  }

  function openAndFocus(targetType, targetId) {
    pendingFocus = { targetType, targetId };
    localStorage.setItem('obraflow_proj_mode_v1', '3d');
    if (typeof spoolSelectControlView === 'function') {
      if (typeof spoolControlView !== 'undefined' && spoolControlView === 'planta3d') {
        if (mounted && document.getElementById('planta3dShell')) {
          pendingFocus = null;
          focusTargetNow(targetType, targetId);
        } else if (window.ProjetosVistas && window.ProjetosVistas.isMounted()) {
          window.ProjetosVistas.setMode('3d');
        } else {
          spoolSelectControlView('planta3d');
        }
      } else {
        spoolSelectControlView('planta3d');
      }
    }
  }

  window.Planta3D = {
    mount,
    unmount,
    refreshFromSpools,
    openAndFocus,
    hasLink: (targetType, targetId) => !!getAnyLinkForTarget(targetType, targetId),
    getPlants: () => PLANTS.slice(),
    isMounted: () => mounted && !!document.getElementById('planta3dShell')
  };
})();

